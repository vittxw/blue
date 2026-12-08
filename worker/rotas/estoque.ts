// Estoque: a API do Conta Azul só LÊ o saldo. A atualização é pelo "inventário via planilha" do próprio Conta Azul:
// o relatório é lido aqui, a planilha exportada do Conta Azul é preenchida no navegador e importada lá.
import { desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { leituraArquivo, relatorioEstoque, type ProdutoCA } from '../../shared/tipos';
import { casarItens, lembrar } from '../casamento';
import * as ca from '../contaazul/cliente';
import { estoqueConferencia, estoqueHistorico } from '../db/schema';
import { guardarArquivo } from '../lib/arquivos';
import { lerConfig, limitar, registrar, usuario, type Ambiente, type Ctx } from '../lib/contexto';
import { falha } from '../lib/erros';
import { lerRelatorioEstoque } from '../leitura/estoque';

// completa o saldo atual dos produtos encontrados (se a listagem não trouxe)
async function comSaldoAtual<T extends { casamento: { produto: ProdutoCA | null } }>(c: Ctx, itens: T[]) {
  const sem = itens.map((i) => i.casamento.produto).filter((p): p is ProdutoCA => !!p && p.estoque == null);
  if (!sem.length) return itens;
  const saldos = await ca.saldosAtuais(c.env, c.var.db, sem.map((p) => p.id));
  for (const p of sem) p.estoque = saldos.get(p.id) ?? null;
  return itens;
}

const itemCasar = z.object({ codigo: z.string().max(100), descricao: z.string().max(500) });

export const rotasEstoque = new Hono<Ambiente>()
  .get('/estoque/conferencia', async (c) => {
    usuario(c);
    const [l] = await c.var.db.select().from(estoqueConferencia).where(eq(estoqueConferencia.id, 1));
    return c.json({ versao: l?.versao ?? 0, relatorio: l?.relatorio ?? null, atualizadoPor: l?.atualizadoPor ?? null });
  })

  .put('/estoque/conferencia', async (c) => {
    const u = usuario(c);
    const r = z.object({ versao: z.number().int(), relatorio: relatorioEstoque.nullable() }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Conferência inválida.');
    const { versao, relatorio } = r.data!;
    await c.var.db.insert(estoqueConferencia).values({ id: 1, versao: 0 }).onConflictDoNothing();
    const [l] = await c.var.db.update(estoqueConferencia)
      .set({ relatorio, versao: sql`${estoqueConferencia.versao} + 1`, atualizadoPor: u.nome, atualizadoEm: new Date() })
      .where(sql`${estoqueConferencia.id} = 1 and ${estoqueConferencia.versao} = ${versao}`).returning();
    if (l) return c.json({ versao: l.versao });
    const [atual] = await c.var.db.select().from(estoqueConferencia).where(eq(estoqueConferencia.id, 1));
    return c.json({ erro: `${atual?.atualizadoPor || 'Outra pessoa'} alterou a conferência agora há pouco.`, conflito: true, atual: { versao: atual?.versao ?? 0, relatorio: atual?.relatorio ?? null } }, 409);
  })

  .post('/estoque/ler', async (c) => {
    const u = usuario(c);
    await limitar(c, c.env.LIMITE_IA, u.id);
    const form = await c.req.formData();
    const f = form.get('arquivo');
    let bruto: unknown = null;
    try { bruto = JSON.parse(String(form.get('leitura') ?? '')); } catch { /* inválido */ }
    const meta = leituraArquivo.safeParse(bruto);
    if (!(f instanceof File) || !meta.success) falha(400, 'Nenhum arquivo recebido.');
    await guardarArquivo(c, f as File, 'estoque', ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    const rel = await lerRelatorioEstoque(c.env, await lerConfig(c.var.db), meta.data!);
    const itens = await comSaldoAtual(c, await casarItens(c.env, c.var.db, rel.itens));
    await registrar(c, 'estoque.relatorio_lido', rel.arquivo, { itens: itens.length, modelo: rel.modelo });
    return c.json({ ...rel, itens });
  })

  .post('/estoque/casar', async (c) => {
    usuario(c);
    const r = z.object({ itens: z.array(itemCasar).max(2000) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Dados inválidos.');
    return c.json(await comSaldoAtual(c, await casarItens(c.env, c.var.db, r.data!.itens)));
  })

  // a planilha foi preenchida no navegador: registra no histórico e lembra os produtos
  .post('/estoque/planilha', async (c) => {
    const u = usuario(c);
    const r = z.object({
      relatorio: z.object({ data: z.string().nullable(), arquivo: z.string().max(300) }),
      itens: z.array(z.object({ idProduto: z.string().max(100), nome: z.string().max(500), quantidade: z.number(), estoqueAntes: z.number().nullable(), codigoPdf: z.string().max(100), descricaoPdf: z.string().max(500) })).min(1).max(2000),
      faltando: z.array(z.string().max(500)).max(2000),
    }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Dados inválidos.');
    const { relatorio, itens, faltando } = r.data!;
    await c.var.db.insert(estoqueHistorico).values({
      tipo: 'planilha', usuarioNome: u.nome, relatorioData: relatorio.data, arquivo: relatorio.arquivo,
      itens: itens.map((i) => ({ produto: i.nome, codigo: i.codigoPdf, antes: i.estoqueAntes, pedido: i.quantidade, depois: null, ok: null, erro: faltando.includes(i.nome) ? 'não estava na planilha exportada' : null })),
    });
    try {
      await lembrar(c.var.db, { itens: itens.filter((i) => !faltando.includes(i.nome)).map((i) => ({ idProduto: i.idProduto, nomeProduto: i.nome, codigoPdf: i.codigoPdf, descricaoPdf: i.descricaoPdf })) });
    } catch (e) { console.error('memória:', e); }
    await registrar(c, 'estoque.planilha_preenchida', relatorio.arquivo, { itens: itens.length, faltando: faltando.length });
    return c.json({ ok: true });
  })

  // confere no Conta Azul (só leitura) se o saldo ficou igual ao relatório
  .post('/estoque/conferir', async (c) => {
    usuario(c);
    const r = z.object({ itens: z.array(z.object({ idProduto: z.string().max(100), nome: z.string().max(500), quantidade: z.number() })).min(1).max(2000) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Dados inválidos.');
    const saldos = await ca.saldosAtuais(c.env, c.var.db, r.data!.itens.map((i) => i.idProduto));
    const out = r.data!.itens.map((i) => {
      const saldo = saldos.get(i.idProduto) ?? null;
      return { idProduto: i.idProduto, saldo, ok: saldo != null && Math.abs(saldo - i.quantidade) < 1e-6 };
    });
    // marca no histórico mais recente de planilha
    const [h] = await c.var.db.select().from(estoqueHistorico).where(eq(estoqueHistorico.tipo, 'planilha')).orderBy(desc(estoqueHistorico.criadoEm)).limit(1);
    if (h) {
      const linhas = h.itens as { produto: string; ok: boolean | null; depois: number | null; erro: string | null }[];
      for (const x of out) {
        const it = r.data!.itens.find((i) => i.idProduto === x.idProduto);
        const linha = linhas.find((l) => l.produto === it?.nome);
        if (linha) { linha.ok = x.ok; linha.depois = x.saldo; if (x.ok) linha.erro = null; else if (!linha.erro) linha.erro = `no Conta Azul está ${x.saldo ?? '?'}`; }
      }
      await c.var.db.update(estoqueHistorico).set({ itens: linhas, conferidoEm: new Date() }).where(eq(estoqueHistorico.id, h.id));
    }
    return c.json(out);
  })

  .get('/estoque/historico', async (c) => {
    usuario(c);
    const l = await c.var.db.select().from(estoqueHistorico).orderBy(desc(estoqueHistorico.criadoEm)).limit(200);
    return c.json(l.map((h) => ({ id: h.id, tipo: h.tipo, em: h.criadoEm.toISOString(), usuario: h.usuarioNome, relatorio: h.relatorioData, arquivo: h.arquivo, itens: h.itens, conferidoEm: h.conferidoEm?.toISOString() ?? null })));
  });
