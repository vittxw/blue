// Histórico de orçamentos e backup (no mesmo formato do site antigo, para trazer os dados de lá).
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { dadosPedido } from '../../shared/tipos';
import { envios, memoriaClientes, memoriaProdutos, pedidos } from '../db/schema';
import { exigirAdmin, registrar, usuario, type Ambiente } from '../lib/contexto';
import { falha } from '../lib/erros';

type EnvioAntigo = { numeroVenda?: string | number; idVenda?: string | null; total?: number | null; em?: string; itens?: string[]; pedido?: string; cliente?: string; usuario?: string; itensNomes?: string[] };
// formato antigo, de antes do envio por item: o pedido inteiro = '*'
function historicoAntigo(e: EnvioAntigo & { envios?: EnvioAntigo[] }): EnvioAntigo[] {
  return e.envios || [{ numeroVenda: e.numeroVenda, idVenda: e.idVenda, total: e.total, em: e.em, itens: ['*'] }];
}

export const rotasHistorico = new Hono<Ambiente>()
  .get('/historico', async (c) => {
    usuario(c);
    const l = await c.var.db.select().from(envios).where(eq(envios.status, 'ok')).orderBy(desc(envios.criadoEm)).limit(5000);
    return c.json(l.map((e) => ({
      pedido: e.pedidoNumero, numeroVenda: e.numeroVenda, em: e.criadoEm.toISOString(), total: e.total, cliente: e.clienteNome || '', usuario: e.usuarioNome || '',
      itens: e.itensNomes.length ? e.itensNomes : e.itensChaves.includes('*') ? ['(pedido inteiro)'] : e.itensChaves.map((k) => (k.startsWith('C:') ? `cód. ${k.slice(2)}` : k.replace(/^D:/, '').toUpperCase())),
    })));
  })

  .get('/backup', async (c) => {
    exigirAdmin(c);
    const db = c.var.db;
    const [es, mp, mc, ps] = await Promise.all([
      db.select().from(envios).where(eq(envios.status, 'ok')).orderBy(envios.criadoEm),
      db.select().from(memoriaProdutos), db.select().from(memoriaClientes),
      db.select().from(pedidos).where(eq(pedidos.arquivado, false)),
    ]);
    const enviados: Record<string, { envios: EnvioAntigo[] }> = {};
    for (const e of es) (enviados[e.pedidoNumero] ||= { envios: [] }).envios.push({
      numeroVenda: e.numeroVenda ?? undefined, idVenda: e.idVenda, total: e.total, em: e.criadoEm.toISOString(), itens: e.itensChaves,
      pedido: e.pedidoNumero, cliente: e.clienteNome ?? '', usuario: e.usuarioNome ?? '', itensNomes: e.itensNomes,
    });
    await registrar(c, 'backup.baixado');
    c.header('Content-Disposition', `attachment; filename="backup-pedidos-contaazul-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json({
      tipo: 'backup-pedidos-contaazul', em: new Date().toISOString(), enviados,
      memoria: {
        produtos: Object.fromEntries(mp.map((m) => [m.chave, { id: m.produtoId, nome: m.produtoNome }])),
        clientes: Object.fromEntries(mc.map((m) => [m.documento, { id: m.clienteId, nome: m.nome, documento: m.clienteDocumento }])),
      },
      estado: { pedidos: ps.map((p) => ({ uid: p.id, ...(p.dados as object) })) },
    });
  })

  // junta com o que já existe, sem apagar nada (igual ao site antigo)
  .post('/backup', async (c) => {
    const u = exigirAdmin(c);
    const form = await c.req.formData();
    const f = form.get('arquivo');
    if (!(f instanceof File) || f.size > 50 * 1024 * 1024) falha(400, 'Envie o arquivo de backup (.json).');
    let b: { tipo?: string; enviados?: Record<string, EnvioAntigo & { envios?: EnvioAntigo[] }>; memoria?: { produtos?: Record<string, { id: string; nome?: string }>; clientes?: Record<string, { id: string; nome?: string; documento?: string }> }; estado?: { pedidos?: unknown[] } };
    try { b = JSON.parse(await (f as File).text()); } catch { return falha(400, 'Arquivo de backup inválido.'); }
    if (b.tipo !== 'backup-pedidos-contaazul') falha(400, 'Este arquivo não é um backup deste sistema.');
    const db = c.var.db;

    let orcamentos = 0;
    // o número do orçamento no Conta Azul é único: o que já está no histórico não entra de novo
    // (os orçamentos criados por este site têm outra chave de idempotência, então só a chave não basta)
    const jaTem = new Set((await db.select({ n: envios.numeroVenda }).from(envios).where(eq(envios.status, 'ok'))).map((x) => x.n));
    for (const [num, e] of Object.entries(b.enviados || {})) {
      for (const x of historicoAntigo(e)) {
        if (x.numeroVenda == null || jaTem.has(String(x.numeroVenda))) continue;
        jaTem.add(String(x.numeroVenda));
        const r = await db.insert(envios).values({
          chaveIdempotencia: `backup:${num.toUpperCase()}:${x.numeroVenda}`, pedidoNumero: num.toUpperCase(), status: 'ok',
          numeroVenda: String(x.numeroVenda), idVenda: x.idVenda ?? null, total: x.total ?? null,
          itensChaves: x.itens || ['*'], itensNomes: x.itensNomes || [], clienteNome: x.cliente || '', usuarioNome: x.usuario || '',
          criadoEm: x.em ? new Date(x.em) : new Date(),
        }).onConflictDoNothing().returning({ id: envios.id });
        orcamentos += r.length;
      }
    }

    const produtos = Object.entries(b.memoria?.produtos || {}).filter(([, v]) => v?.id).map(([chave, v]) => ({ chave: chave.slice(0, 600), produtoId: String(v.id), produtoNome: v.nome || '' }));
    for (let i = 0; i < produtos.length; i += 500) await db.insert(memoriaProdutos).values(produtos.slice(i, i + 500)).onConflictDoNothing();
    const clientes = Object.entries(b.memoria?.clientes || {}).filter(([, v]) => v?.id).map(([documento, v]) => ({ documento: documento.slice(0, 20), clienteId: String(v.id), nome: v.nome || '', clienteDocumento: v.documento || documento }));
    for (let i = 0; i < clientes.length; i += 500) await db.insert(memoriaClientes).values(clientes.slice(i, i + 500)).onConflictDoNothing();

    // lista de pedidos em andamento: só traz se a atual estiver vazia
    let lista = 0;
    const [{ n }] = await db.select({ n: count() }).from(pedidos).where(eq(pedidos.arquivado, false));
    if (n === 0) {
      for (const bruto of b.estado?.pedidos || []) {
        const p = bruto as { itens?: Record<string, unknown>[] } & Record<string, unknown>;
        const v = dadosPedido.safeParse({ envios: [], erroEnvio: null, ...p, itens: (p.itens || []).map((i) => ({ id: crypto.randomUUID(), embalagem: '', ...i })) });
        if (!v.success) continue;
        await db.insert(pedidos).values({ numero: v.data.numero, dados: v.data, criadoPor: u.nome, atualizadoPor: u.nome });
        lista++;
      }
    }
    await registrar(c, 'backup.restaurado', null, { orcamentos, produtos: produtos.length, lista });
    return c.json({ ok: true, lista, orcamentos, produtos: produtos.length });
  })

  // números para a página inicial
  .get('/painel', async (c) => {
    usuario(c);
    const db = c.var.db;
    const desde = (dias: number) => sql`now() - make_interval(days => ${dias})`;
    const [[hoje], [semana], [mes]] = await Promise.all([1, 7, 30].map((d) => db.select({ n: count(), total: sql<number>`coalesce(sum(${envios.total}), 0)::float` })
      .from(envios).where(and(eq(envios.status, 'ok'), sql`${envios.criadoEm} >= ${desde(d)}`))));
    const porDia = await db.select({ dia: sql<string>`to_char(${envios.criadoEm} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`, n: count(), total: sql<number>`coalesce(sum(${envios.total}), 0)::float` })
      .from(envios).where(and(eq(envios.status, 'ok'), sql`${envios.criadoEm} >= ${desde(14)}`))
      .groupBy(sql`1`).orderBy(sql`1`);
    const ultimos = await db.select().from(envios).where(eq(envios.status, 'ok')).orderBy(desc(envios.criadoEm)).limit(6);
    return c.json({
      hoje, semana, mes, porDia,
      ultimos: ultimos.map((e) => ({ pedido: e.pedidoNumero, numeroVenda: e.numeroVenda, cliente: e.clienteNome, total: e.total, em: e.criadoEm.toISOString(), usuario: e.usuarioNome })),
    });
  });
