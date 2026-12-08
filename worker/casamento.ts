// Procura no Conta Azul o cliente e cada produto do pedido. (Mesma lógica do site antigo.)
// Ordem: 1) o que você já confirmou antes (memória)  2) código / EAN  3) nome.
// Nome só casa sozinho quando é praticamente idêntico; parecido vira "confirmar".
import { inArray, sql } from 'drizzle-orm';
import type { ClienteCA, ProdutoCA, StatusCasamento } from '../shared/tipos';
import * as ca from './contaazul/cliente';
import { memoriaClientes, memoriaProdutos } from './db/schema';
import type { Banco } from './lib/db';

export type Casamento = { status: StatusCasamento; produto: ProdutoCA | null; candidatos: ProdutoCA[] };
export type CasamentoCliente = { status: StatusCasamento; cliente: ClienteCA | null; candidatos: ClienteCA[] };
type Memoria = { produtos: Map<string, { id: string; nome: string }>; clientes: Map<string, ClienteCA> };

// ---------- normalização ----------
const ABREV: Record<string, string> = { sorv: 'sorvete', sorvt: 'sorvete', choc: 'chocolate', chocol: 'chocolate', trad: 'tradicional', marshm: 'marshmallow', marsh: 'marshmallow', mor: 'morango', napol: 'napolitano', lt: 'l', ltr: 'l', litro: 'l', litros: 'l', pt: 'pote' };
const IGNORAR = new Set(['de', 'do', 'da', 'com', 'e', 'c', 'un', 'und', 'unid', 'cx', 'pote']);
export function tokens(s: string) {
  let t = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/(\d)[,.](\d)/g, '$1p$2') // 1,5 -> 1p5
    .replace(/(\d)\s+(l|lt|ml|kg|g|gr)\b/g, '$1$2') // 1p5 l -> 1p5l
    .replace(/(\d)(lt|ltr)\b/g, '$1l').replace(/(\d)gr\b/g, '$1g');
  return t.split(/[^a-z0-9]+/).filter(Boolean).map((w) => ABREV[w] || w).filter((w) => !IGNORAR.has(w));
}
export const chaveDesc = (s: string) => [...new Set(tokens(s))].sort().join(' ');
export const normCod = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '');

export function semelhanca(a: string, b: string) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let comum = 0; for (const w of A) if (B.has(w)) comum++;
  return (2 * comum) / (A.size + B.size);
}

// DUN-14 (código da caixa) -> EAN-13 da unidade
export function dunParaEan(cod: string) {
  const d = String(cod || '').replace(/\D/g, '');
  if (d.length !== 14) return null;
  const corpo = d.slice(1, 13);
  let soma = 0;
  for (let i = 0; i < 12; i++) soma += Number(corpo[i]) * (i % 2 ? 3 : 1);
  return corpo + ((10 - (soma % 10)) % 10);
}

// palavras que não diferenciam um produto do outro (marca, tipo, tamanho)
const GENERICAS = new Set(['sorvete', 'picole', 'acai', 'coop', 'bariloche', 'nobre', 'pote', 'caixa', 'premium', 'tradicional', 'zero', 'diet']);
let freqCatalogo: { de: ProdutoCA[] | null; mapa: Map<string, number> } = { de: null, mapa: new Map() };
function generica(w: string, catalogo: ProdutoCA[]) {
  if (GENERICAS.has(w) || /\d/.test(w)) return true;
  if (freqCatalogo.de !== catalogo) {
    const mapa = new Map<string, number>();
    for (const p of catalogo) for (const t of new Set(tokens(p.nome))) mapa.set(t, (mapa.get(t) || 0) + 1);
    freqCatalogo = { de: catalogo, mapa };
  }
  return catalogo.length >= 20 && (freqCatalogo.mapa.get(w) || 0) / catalogo.length > 0.25;
}

const AUTO = 0.95; // nome casa sozinho
const SUGERIR = 0.5; // abaixo disso nem sugere

export function casarProdutoLocal(item: { codigo: string; descricao: string }, catalogo: ProdutoCA[], memoria: Memoria): Casamento {
  // 1) memória
  const mem = (item.codigo && memoria.produtos.get(`C:${normCod(item.codigo)}`)) || memoria.produtos.get(`D:${chaveDesc(item.descricao)}`);
  if (mem) {
    const vivo = catalogo.find((p) => p.id === mem.id);
    if (vivo) return { status: 'memoria', produto: vivo, candidatos: [] };
  }
  // 2) código / EAN / DUN
  if (item.codigo) {
    const c = normCod(item.codigo);
    const ean = dunParaEan(item.codigo);
    const p = catalogo.find((x) => (x.codigo && normCod(x.codigo) === c) || (x.ean && (normCod(x.ean) === c || (ean && normCod(x.ean) === normCod(ean)))));
    if (p) return { status: 'codigo', produto: p, candidatos: [] };
  }
  // 3) nome
  const chave = chaveDesc(item.descricao);
  const distintas = tokens(item.descricao).filter((w) => !generica(w, catalogo)); // ex.: sabor
  const candidatos = catalogo
    .map((p) => ({ ...p, score: chaveDesc(p.nome) === chave ? 1 : semelhanca(item.descricao, p.nome) }))
    .filter((p) => p.score >= SUGERIR)
    .filter((p) => p.score === 1 || !distintas.length || tokens(p.nome).some((w) => distintas.includes(w)))
    .sort((a, b) => b.score - a.score).slice(0, 5);
  const [m1, m2] = candidatos;
  if (m1 && m1.score >= AUTO && !(m2 && m2.score >= AUTO)) return { status: 'nome', produto: m1, candidatos };
  return { status: candidatos.length ? 'sugestao' : 'nao_encontrado', produto: null, candidatos };
}

async function casarCliente(env: Env, db: Banco, cliente: { nome: string; documentos: string[] }, clientes: ClienteCA[], memoria: Memoria): Promise<CasamentoCliente> {
  for (const doc of cliente.documentos || []) {
    const mem = memoria.clientes.get(doc);
    if (mem) return { status: 'memoria', cliente: mem, candidatos: [] };
    let c = clientes.find((x) => x.documento === doc);
    if (!c && clientes.every((x) => !x.documento)) {
      // a listagem não trouxe documentos: pergunta direto pelo CNPJ/CPF
      const r = await ca.buscarClientes(env, db, { documento: doc }).catch(() => []);
      c = r.find((x) => x.documento === doc) || (r.length === 1 ? r[0] : undefined);
    }
    if (c) return { status: 'documento', cliente: c, candidatos: [] };
  }
  if (cliente.nome) {
    const r = clientes.map((c) => ({ ...c, score: semelhanca(cliente.nome, c.nome) }))
      .filter((c) => c.score >= 0.4).sort((a, b) => b.score - a.score).slice(0, 5);
    if (r.length) return { status: 'sugestao', cliente: null, candidatos: r };
  }
  return { status: 'nao_encontrado', cliente: null, candidatos: [] };
}

async function lerMemoria(db: Banco, chavesProduto: string[], documentos: string[]): Promise<Memoria> {
  const [ps, cs] = await Promise.all([
    chavesProduto.length ? db.select().from(memoriaProdutos).where(inArray(memoriaProdutos.chave, chavesProduto)) : [],
    documentos.length ? db.select().from(memoriaClientes).where(inArray(memoriaClientes.documento, documentos)) : [],
  ]);
  return {
    produtos: new Map(ps.map((p) => [p.chave, { id: p.produtoId, nome: p.produtoNome }])),
    clientes: new Map(cs.map((c) => [c.documento, { id: c.clienteId, nome: c.nome, documento: c.clienteDocumento }])),
  };
}
const chavesMemoria = (itens: { codigo: string; descricao: string }[]) =>
  itens.flatMap((i) => [...(i.codigo ? [`C:${normCod(i.codigo)}`] : []), `D:${chaveDesc(i.descricao)}`]);

// Catálogo inteiro de uma vez (em vez de uma busca por item), lido de novo a cada importação.
type PedidoParaCasar = { cliente: { nome: string; documentos: string[] }; itens: { codigo: string; descricao: string }[] };
export type PedidoCasado<P extends PedidoParaCasar> = Omit<P, 'itens'> & { casamentoCliente: CasamentoCliente; itens: (P['itens'][number] & { casamento: Casamento })[] };
export async function casarPedidos<P extends PedidoParaCasar>(env: Env, db: Banco, pedidos: P[]): Promise<PedidoCasado<P>[]> {
  const [produtos, clientes] = await Promise.all([ca.listarTodosProdutos(env, db), ca.listarTodosClientes(env, db)]);
  const memoria = await lerMemoria(db, chavesMemoria(pedidos.flatMap((p) => p.itens)), pedidos.flatMap((p) => p.cliente.documentos || []));
  const saida: PedidoCasado<P>[] = [];
  for (const p of pedidos) {
    const casamentoCliente = await casarCliente(env, db, p.cliente, clientes, memoria);
    saida.push({ ...p, casamentoCliente, itens: p.itens.map((i) => ({ ...i, casamento: casarProdutoLocal(i, produtos, memoria) })) });
  }
  return saida;
}

export async function casarItens<I extends { codigo: string; descricao: string }>(env: Env, db: Banco, itens: I[]) {
  const produtos = await ca.listarTodosProdutos(env, db);
  const memoria = await lerMemoria(db, chavesMemoria(itens), []);
  return itens.map((i) => ({ ...i, casamento: casarProdutoLocal(i, produtos, memoria) }));
}

// guarda o que foi confirmado, para casar sozinho na próxima vez
export async function lembrar(db: Banco, { documentos = [], cliente, itens = [] }: {
  documentos?: string[]; cliente?: ClienteCA | null; itens?: { idProduto?: string; nomeProduto?: string; codigoPdf?: string; descricaoPdf?: string }[];
}) {
  const clientes = cliente?.id ? [...new Set(documentos.filter(Boolean))].map((d) => ({ documento: d, clienteId: cliente.id, nome: cliente.nome, clienteDocumento: cliente.documento || d, atualizadoEm: new Date() })) : [];
  const produtos = new Map<string, { chave: string; produtoId: string; produtoNome: string; atualizadoEm: Date }>();
  for (const i of itens) {
    if (!i.idProduto) continue;
    const v = { produtoId: i.idProduto, produtoNome: i.nomeProduto || '', atualizadoEm: new Date() };
    if (i.codigoPdf) produtos.set(`C:${normCod(i.codigoPdf)}`, { chave: `C:${normCod(i.codigoPdf)}`, ...v });
    if (i.descricaoPdf) produtos.set(`D:${chaveDesc(i.descricaoPdf)}`, { chave: `D:${chaveDesc(i.descricaoPdf)}`, ...v });
  }
  if (clientes.length) await db.insert(memoriaClientes).values(clientes).onConflictDoUpdate({
    target: memoriaClientes.documento,
    set: { clienteId: sql`excluded.cliente_id`, nome: sql`excluded.nome`, clienteDocumento: sql`excluded.cliente_documento`, atualizadoEm: sql`now()` },
  });
  if (produtos.size) await db.insert(memoriaProdutos).values([...produtos.values()]).onConflictDoUpdate({
    target: memoriaProdutos.chave,
    set: { produtoId: sql`excluded.produto_id`, produtoNome: sql`excluded.produto_nome`, atualizadoEm: sql`now()` },
  });
}
