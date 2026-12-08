// Pedidos: importar PDFs, lista compartilhada, buscar produtos de novo, criar orçamento, arquivar.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import { aEnviar, chaveItem, opcaoCondicao, pendencias, r2 } from '../../shared/regras';
import { dadosPedido, leituraArquivo, type DadosPedido, type EventoLeitura, type LeituraArquivo, type PedidoRegistro } from '../../shared/tipos';
import { casarPedidos, lembrar } from '../casamento';
import * as ca from '../contaazul/cliente';
import { envios, pedidos } from '../db/schema';
import { guardarArquivo } from '../lib/arquivos';
import { lerConfig, limitar, registrar, usuario, type Ambiente, type Ctx } from '../lib/contexto';
import type { Banco } from '../lib/db';
import { ErroHttp, falha } from '../lib/erros';
import { conferir } from '../leitura/conferencia';
import { agruparPorNumero, extrairPedidos, paraAoVivo } from '../leitura/pedidos';

const registro = (l: typeof pedidos.$inferSelect): PedidoRegistro => ({
  id: l.id, versao: l.versao, dados: l.dados as DadosPedido, atualizadoPor: l.atualizadoPor, atualizadoEm: l.atualizadoEm.toISOString(),
});
const hoje = () => new Date().toISOString().slice(0, 10);
const lerJson = (v: unknown) => { try { return JSON.parse(String(v ?? '')); } catch { return null; } };

async function enviosDoPedido(db: Banco, numeros: string[]) {
  if (!numeros.length) return [];
  return db.select().from(envios).where(and(inArray(envios.pedidoNumero, numeros.map((n) => n.toUpperCase())), eq(envios.status, 'ok'))).orderBy(asc(envios.criadoEm));
}

// Lê os arquivos, casa com o Conta Azul e salva na lista. "avisar" recebe cada etapa (para a leitura ao vivo).
async function importarLidos(c: Ctx, nome: string, leituras: LeituraArquivo[], avisar: (e: EventoLeitura) => void = () => {}) {
  const cfg = await lerConfig(c.var.db);
  const avisos: string[] = [];
  const metodos = new Set<string>();
  const lidos = [];
  for (const [i, a] of leituras.entries()) {
    const r = await extrairPedidos(c.env, cfg, a, (e) => avisar({ arquivo: i, ...e }));
    for (const [p, conf] of conferir(r.pedidos, a)) p.conferencia = conf;
    metodos.add(r.metodo);
    if (r.aviso) avisos.push(`${a.nome}: ${r.aviso}`);
    if (!r.pedidos.length) avisos.push(`${a.nome}: nenhum pedido reconhecido neste arquivo.`);
    avisar({ t: 'lidos', arquivo: i, metodo: r.metodo, aviso: r.aviso, pedidos: paraAoVivo(r.pedidos) });
    lidos.push(...r.pedidos);
  }
  const agrupados = agruparPorNumero(lidos);
  avisar({ t: 'casando', pedidos: agrupados.length, itens: agrupados.reduce((n, p) => n + p.itens.length, 0) });
  // sem o Conta Azul (desconectado, conexão perdida) a leitura não se perde: salva sem procurar cliente e produtos
  let casados: Awaited<ReturnType<typeof casarPedidos<(typeof agrupados)[number]>>>;
  try { casados = await casarPedidos(c.env, c.var.db, agrupados); } catch (e) {
    if (!(e instanceof ErroHttp)) throw e;
    avisos.push(`Conta Azul: ${e.message} Os pedidos foram salvos sem procurar cliente e produtos. Depois de conectar, use "Buscar produtos de novo" em cada pedido.`);
    const nada = { status: 'nao_encontrado' as const, produto: null, candidatos: [] };
    casados = agrupados.map((p) => ({ ...p, casamentoCliente: { status: 'nao_encontrado' as const, cliente: null, candidatos: [] }, itens: p.itens.map((i) => ({ ...i, casamento: nada })) }));
  }
  const historico = await enviosDoPedido(c.var.db, casados.map((p) => p.numero).filter(Boolean));

  const salvos: PedidoRegistro[] = [];
  for (const p of casados) {
    const h = historico.filter((e) => e.pedidoNumero === p.numero.toUpperCase());
    const dados: DadosPedido = {
      numero: p.numero || '',
      arquivos: p.arquivos,
      data: p.data || hoje(),
      prazo: p.prazo ?? 0,
      totalPdf: p.totalPdf ?? null,
      tipoPagamento: cfg.tipoPagamentoPadrao,
      clientePdf: p.cliente,
      cliente: p.casamentoCliente.cliente,
      statusCliente: p.casamentoCliente.status,
      candidatosCliente: p.casamentoCliente.candidatos,
      envios: h.map((e) => ({ numeroVenda: e.numeroVenda || '', em: e.criadoEm.toISOString(), total: e.total, qtdItens: e.itensChaves.includes('*') ? null : e.itensChaves.length })),
      itens: p.itens.map((i) => {
        const k = chaveItem({ codigoPdf: i.codigo, descricaoPdf: i.descricao });
        const e = h.find((x) => x.itensChaves.includes('*') || x.itensChaves.includes(k));
        return {
          id: crypto.randomUUID(),
          enviadoNo: e ? { numeroVenda: e.numeroVenda || '', em: e.criadoEm.toISOString() } : null,
          selecionado: !e,
          codigo: i.codigo, descricao: i.descricao, quantidade: i.quantidade, valor: i.valor, embalagem: i.embalagem || '',
          caixas: i.caixas ?? null, precoCaixa: i.precoCaixa ?? null,
          codigoPdf: i.codigo, descricaoPdf: i.descricao,
          produto: i.casamento.produto, status: i.casamento.status, candidatos: i.casamento.candidatos, removido: false,
          alerta: i.alerta ?? null,
        };
      }),
      erroEnvio: null,
      conferencia: p.conferencia ? { totalDeclarado: p.conferencia.totalDeclarado, notas: p.conferencia.notas.slice(0, 20) } : null,
    };
    // substitui o pedido com o mesmo número que já está na lista
    const [existente] = p.numero
      ? await c.var.db.select({ id: pedidos.id }).from(pedidos).where(and(eq(pedidos.arquivado, false), sql`upper(${pedidos.numero}) = ${p.numero.toUpperCase()}`))
      : [];
    const [l] = existente
      ? await c.var.db.update(pedidos).set({ dados, numero: dados.numero, versao: sql`${pedidos.versao} + 1`, atualizadoPor: nome, atualizadoEm: new Date() }).where(eq(pedidos.id, existente.id)).returning()
      : await c.var.db.insert(pedidos).values({ numero: dados.numero, dados, criadoPor: nome, atualizadoPor: nome }).returning();
    salvos.push(registro(l));
    avisar({ t: 'salvo', pedido: registro(l) });
  }
  await registrar(c, 'pedidos.importados', leituras.map((a) => a.nome).join(', '), { pedidos: salvos.map((s) => s.dados.numero), metodo: [...metodos] });
  return { metodo: [...metodos].join(', '), avisos, pedidos: salvos };
}

export const rotasPedidos = new Hono<Ambiente>()
  .get('/pedidos', async (c) => {
    usuario(c);
    const l = await c.var.db.select().from(pedidos).where(eq(pedidos.arquivado, false)).orderBy(asc(pedidos.criadoEm));
    return c.json(l.map(registro));
  })

  // ---------- importar PDFs ----------
  // ?aoVivo=1: responde uma linha JSON por etapa (formato, IA lendo, pedidos lidos, salvos), para a tela
  // mostrar a leitura acontecendo. Sem isso, responde tudo no fim, como sempre.
  .post('/pedidos/importar', async (c) => {
    const u = usuario(c);
    await limitar(c, c.env.LIMITE_IA, u.id);
    const form = await c.req.formData();
    const arquivos = form.getAll('arquivos').filter((f): f is File => f instanceof File);
    const meta = z.array(leituraArquivo).max(20).safeParse(lerJson(form.get('leituras')));
    if (!meta.success || !meta.data.length) falha(400, 'Nenhum PDF recebido.');
    if (arquivos.length !== meta.data!.length) falha(400, 'Envio incompleto: tente de novo.');
    for (const f of arquivos) await guardarArquivo(c, f, 'pedido', ['application/pdf']);

    if (c.req.query('aoVivo') !== '1') return c.json(await importarLidos(c, u.nome, meta.data!));

    let terminou!: () => void;
    c.set('segurarBanco', new Promise<void>((ok) => { terminou = ok; }));
    c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
    return stream(c, async (s) => {
      const enviar = (e: EventoLeitura) => s.write(JSON.stringify(e) + '\n');
      try {
        const r = await importarLidos(c, u.nome, meta.data!, (e) => { void enviar(e); });
        await enviar({ t: 'fim', ...r });
      } catch (e) {
        console.error('importar ao vivo:', e);
        await enviar({ t: 'erro', erro: e instanceof ErroHttp ? e.message : 'Erro interno ao ler os PDFs. Tente de novo.' });
      } finally { terminou(); }
    }, async (e, s) => { console.error('importar ao vivo:', e); terminou(); await s.close(); });
  })

  // ---------- salvar alterações feitas na tela (com controle de versão) ----------
  .put('/pedidos/:id', async (c) => {
    const u = usuario(c);
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const r = z.object({ versao: z.number().int(), dados: dadosPedido }).safeParse(await c.req.json().catch(() => null));
    if (!id.success || !r.success) falha(400, 'Dados do pedido inválidos.');
    const [l] = await c.var.db.update(pedidos)
      .set({ dados: r.data!.dados, numero: r.data!.dados.numero, versao: sql`${pedidos.versao} + 1`, atualizadoPor: u.nome, atualizadoEm: new Date() })
      .where(and(eq(pedidos.id, id.data!), eq(pedidos.versao, r.data!.versao), eq(pedidos.arquivado, false))).returning();
    if (l) return c.json(registro(l));
    const [atual] = await c.var.db.select().from(pedidos).where(eq(pedidos.id, id.data!));
    if (!atual || atual.arquivado) falha(404, 'Este pedido saiu da lista.');
    return c.json({ erro: `${atual.atualizadoPor || 'Outra pessoa'} alterou este pedido agora há pouco.`, conflito: true, atual: registro(atual) }, 409);
  })

  // ---------- buscar produtos/cliente de novo (ex.: depois de cadastrar no Conta Azul) ----------
  .post('/pedidos/casar', async (c) => {
    usuario(c);
    const r = z.object({
      cliente: z.object({ nome: z.string().max(500), documentos: z.array(z.string().max(20)).max(10) }),
      itens: z.array(z.object({ codigo: z.string().max(100), descricao: z.string().max(500) })).max(500),
    }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Dados inválidos.');
    const [p] = await casarPedidos(c.env, c.var.db, [r.data!]);
    return c.json({ casamentoCliente: p.casamentoCliente, itens: p.itens.map((i) => ({ casamento: i.casamento })) });
  })

  // ---------- criar orçamento no Conta Azul ----------
  .post('/pedidos/:id/enviar', async (c) => {
    const u = usuario(c);
    await limitar(c, c.env.LIMITE_GERAL, `enviar:${u.id}`);
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const r = z.object({ chave: z.string().min(16).max(100), forcar: z.boolean(), itensIds: z.array(z.string().max(40)).min(1).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!id.success || !r.success) falha(400, 'Pedido de envio inválido.');
    const resultado = await enviarPedido(c, id.data!, r.data!);
    await registrar(c, resultado.repetido ? 'orcamento.repetido_ignorado' : 'orcamento.criado', resultado.pedido.dados.numero, { numeroVenda: resultado.numeroVenda, total: resultado.total });
    return c.json(resultado);
  })

  // ---------- tirar da tela os pedidos já enviados por completo ----------
  .post('/pedidos/arquivar', async (c) => {
    const u = usuario(c);
    const r = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Dados inválidos.');
    await c.var.db.update(pedidos).set({ arquivado: true, atualizadoPor: u.nome, atualizadoEm: new Date() }).where(inArray(pedidos.id, r.data!.ids));
    await registrar(c, 'pedidos.arquivados', null, { quantidade: r.data!.ids.length });
    return c.json({ ok: true });
  });

// Cria o orçamento. Tudo acontece com a trava global do Postgres: um envio por vez no sistema inteiro.
// Idempotência: a "chave" é gerada pela tela a cada clique em "Criar orçamento" e reaproveitada se o envio for repetido
// (internet caiu, clique duplo...). A mesma chave nunca cria dois orçamentos.
async function enviarPedido(c: Ctx, pedidoId: string, req: { chave: string; forcar: boolean; itensIds: string[] }) {
  const u = usuario(c);
  const db = c.var.db; // conexão fora da transação: grava o "processando" mesmo se a transação desfizer
  const cfg = await lerConfig(db);

  return db.transaction(async (tx) => {
    await tx.execute(ca.TRAVA_ORCAMENTOS);
    const [p] = await tx.select().from(pedidos).where(eq(pedidos.id, pedidoId)).for('update');
    if (!p || p.arquivado) falha(404, 'Este pedido saiu da lista.');
    const dados = structuredClone(p!.dados as DadosPedido);

    const aplicar = async (numeroVenda: string, total: number, ids: string[]) => {
      const marca = { numeroVenda, em: new Date().toISOString() };
      for (const i of dados.itens) if (ids.includes(i.id)) { i.enviadoNo = marca; i.selecionado = false; }
      dados.envios.push({ ...marca, total, qtdItens: ids.length });
      aEnviar(dados).forEach((i) => (i.selecionado = true)); // o que sobrou fica marcado para o próximo orçamento
      dados.erroEnvio = null;
      const [l] = await tx.update(pedidos).set({ dados, versao: sql`${pedidos.versao} + 1`, atualizadoPor: u.nome, atualizadoEm: new Date() }).where(eq(pedidos.id, pedidoId)).returning();
      return registro(l);
    };

    // 1) esta mesma chave já foi usada?
    const [anterior] = await tx.select().from(envios).where(eq(envios.chaveIdempotencia, req.chave));
    if (anterior?.status === 'ok') {
      // o orçamento já existe; se os itens ainda não estão marcados como enviados (resposta perdida), marca agora
      const faltaMarcar = dados.itens.some((i) => anterior.itensIds.includes(i.id) && !i.enviadoNo);
      const pedido = faltaMarcar ? await aplicar(anterior.numeroVenda!, anterior.total ?? 0, anterior.itensIds) : registro(p!);
      return { ok: true, repetido: true, numeroVenda: anterior.numeroVenda!, total: anterior.total ?? 0, pedido };
    }
    if (anterior?.status === 'processando' && anterior.numeroVenda) {
      // envio interrompido: confere no Conta Azul se o orçamento chegou a ser criado
      const v = await ca.vendaPorNumero(c.env, db, Number(anterior.numeroVenda));
      if (v) {
        await db.update(envios).set({ status: 'ok', idVenda: v.id }).where(eq(envios.id, anterior.id));
        return { ok: true, repetido: true, numeroVenda: anterior.numeroVenda, total: anterior.total ?? 0, pedido: await aplicar(anterior.numeroVenda, anterior.total ?? 0, anterior.itensIds) };
      }
    }

    // 2) mesmas regras da tela
    for (const i of dados.itens) i.selecionado = req.itensIds.includes(i.id) && !i.enviadoNo && !i.removido;
    const itens = dados.itens.filter((i) => i.selecionado);
    if (!itens.length) falha(400, 'Nenhum item marcado para este orçamento (talvez já tenham sido enviados).');
    const pend = pendencias(dados);
    if (pend.length) falha(400, pend.join('\n'));

    // 3) itens que já estão em outro orçamento
    const chaves = itens.map((i) => chaveItem(i));
    const hist = await tx.select().from(envios).where(and(eq(envios.pedidoNumero, dados.numero.toUpperCase()), eq(envios.status, 'ok')));
    const repetidos = hist.filter((e) => e.itensChaves.includes('*') || e.itensChaves.some((k) => chaves.includes(k)));
    if (repetidos.length && !req.forcar) {
      throw new ErroHttp(409, `Item(ns) do pedido ${dados.numero} já estão no(s) orçamento(s) nº ${repetidos.map((e) => e.numeroVenda).join(', ')}.`, { duplicado: true });
    }

    // 4) monta e cria
    const total = r2(itens.reduce((s, i) => s + Number(i.quantidade) * Number(i.valor), 0));
    const venc = new Date(`${dados.data}T12:00:00`); venc.setDate(venc.getDate() + (Number(dados.prazo) || 0));
    const totalItensPedido = dados.itens.filter((i) => !i.removido).length;
    const numero = await ca.proximoNumero(c.env, db);
    const venda: ca.Venda = {
      id_cliente: dados.cliente!.id,
      numero,
      situacao: 'EM_ANDAMENTO',
      data_venda: dados.data,
      observacoes: `Pedido nº ${dados.numero}`
        + (itens.length < totalItensPedido ? ` — envio parcial: ${itens.length} de ${totalItensPedido} itens` : '')
        + (dados.arquivos.length ? ` (importado de ${dados.arquivos.join(', ')})` : ''),
      itens: itens.map((i) => ({ id: i.produto!.id, descricao: i.produto!.nome || i.descricao, quantidade: Number(i.quantidade), valor: r2(Number(i.valor)) })),
      condicao_pagamento: {
        tipo_pagamento: dados.tipoPagamento,
        opcao_condicao_pagamento: opcaoCondicao(Number(dados.prazo) || 0),
        parcelas: [{ data_vencimento: venc.toISOString().slice(0, 10), valor: total, descricao: 'Parcela 1' }],
      },
    };
    if (cfg.idVendedor) venda.id_vendedor = cfg.idVendedor;
    if (cfg.idCategoria) venda.id_categoria = cfg.idCategoria;

    const registroEnvio = {
      pedidoId, pedidoNumero: dados.numero.toUpperCase(), status: 'processando' as const, numeroVenda: String(numero), total,
      itensChaves: chaves, itensIds: itens.map((i) => i.id), itensNomes: itens.map((i) => `${i.quantidade}× ${i.produto?.nome || i.descricao}`),
      clienteNome: dados.cliente?.nome || '', usuarioId: u.id, usuarioNome: u.nome, erro: null,
    };
    const [env] = anterior
      ? await db.update(envios).set(registroEnvio).where(eq(envios.id, anterior.id)).returning({ id: envios.id })
      : await db.insert(envios).values({ chaveIdempotencia: req.chave, ...registroEnvio }).returning({ id: envios.id });

    let criado: { id: string | null; numero: number };
    try {
      criado = await ca.criarOrcamento(c.env, db, venda);
    } catch (e) {
      await db.update(envios).set({ status: 'erro', erro: e instanceof Error ? e.message.slice(0, 1000) : String(e) }).where(eq(envios.id, env.id));
      throw e;
    }
    const numeroVenda = String(criado.numero);
    await db.update(envios).set({ status: 'ok', numeroVenda, idVenda: criado.id }).where(eq(envios.id, env.id));
    const pedidoAtualizado = await aplicar(numeroVenda, total, registroEnvio.itensIds);
    try {
      // conexão separada: um erro aqui não pode desfazer a marcação dos itens (o orçamento já foi criado)
      await lembrar(db, { documentos: dados.clientePdf.documentos, cliente: dados.cliente, itens: itens.map((i) => ({ idProduto: i.produto?.id, nomeProduto: i.produto?.nome, codigoPdf: i.codigoPdf, descricaoPdf: i.descricaoPdf })) });
    } catch (e) { console.error('memória:', e); }
    return { ok: true, repetido: false, numeroVenda, total, pedido: pedidoAtualizado };
  });
}
