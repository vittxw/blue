// Cliente da API do Conta Azul (https://developers.contaazul.com).
// - OAuth2 Authorization Code; access_token vale 1 h; o refresh_token MUDA a cada renovação (o anterior deixa de valer).
// - Limite: 600 chamadas/min e 10/s por conta; o 429 traz Retry-After.
// - 504: a operação pode ter sido concluída; antes de repetir uma criação, conferir se já existe.
import { eq, sql } from 'drizzle-orm';
import type { ClienteCA, ProdutoCA } from '../../shared/tipos';
import { contaAzulConexao } from '../db/schema';
import { cifrar, decifrar } from '../lib/cripto';
import type { Banco } from '../lib/db';
import { ErroHttp } from '../lib/erros';

const AUTH_URL = 'https://login.contaazul.com/#/oauth/authorize';
const TOKEN_URL = 'https://api-v2.contaazul.com/oauth/token';
const API = 'https://api-v2.contaazul.com';
const SCOPE = 'openid profile aws.cognito.signin.user.admin';
const MARGEM_MS = 2 * 60 * 1000; // renova 2 min antes de vencer

export const urlLogin = (env: Env, estado: string) => `${AUTH_URL}?${new URLSearchParams({
  response_type: 'code', client_id: env.CA_CLIENT_ID, redirect_uri: env.CA_REDIRECT_URI, state: estado, scope: SCOPE,
})}`;

type RespostaToken = { access_token: string; refresh_token?: string; expires_in?: number };

async function pedirToken(env: Env, params: Record<string, string>): Promise<RespostaToken> {
  if (!env.CA_CLIENT_ID || !env.CA_CLIENT_SECRET) throw new ErroHttp(503, 'O aplicativo do Conta Azul não está configurado: cadastre CA_CLIENT_ID e CA_CLIENT_SECRET nos segredos do Worker na Cloudflare.');
  let r: Response;
  try {
    r = await fetch(TOKEN_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Basic ${btoa(`${env.CA_CLIENT_ID}:${env.CA_CLIENT_SECRET}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });
  } catch (e) {
    throw new ErroHttp(502, `Não consegui falar com o Conta Azul (${e instanceof Error ? e.message : e}).`);
  }
  const txt = await r.text();
  if (!r.ok) {
    let dica = '';
    if (/access_revoked/.test(txt)) dica = ' O acesso foi revogado no Conta Azul: conecte de novo.';
    else if (/invalid_refresh_token/.test(txt)) dica = ' A conexão expirou: conecte de novo.';
    else if (/invalid_client/.test(txt)) dica = ' Confira CA_CLIENT_ID e CA_CLIENT_SECRET nos segredos do Worker na Cloudflare.';
    else if (/invalid_grant/.test(txt)) dica = ' O código expirou (vale 3 minutos) ou já foi usado: abra o login do Conta Azul de novo e cole o novo endereço logo em seguida.';
    else if (/redirect/i.test(txt)) dica = ' A CA_REDIRECT_URI precisa ser idêntica à cadastrada no portal do Conta Azul.';
    throw new ErroHttp(r.status === 400 || r.status === 401 ? 400 : 502, `Falha ao obter token do Conta Azul (${r.status}).${dica}`, { detalhe: txt.slice(0, 300) });
  }
  return JSON.parse(txt) as RespostaToken;
}

async function guardarTokens(env: Env, db: Banco, t: RespostaToken, refreshAnterior: string | null, por?: string) {
  const refresh = t.refresh_token || refreshAnterior;
  if (!refresh) throw new ErroHttp(502, 'O Conta Azul não devolveu o refresh_token.');
  const linha = {
    id: 1,
    accessCifrado: await cifrar(env, t.access_token),
    refreshCifrado: await cifrar(env, refresh),
    expiraEm: new Date(Date.now() + (t.expires_in || 3600) * 1000),
    erro: null,
    ...(por ? { conectadoPor: por, conectadoEm: new Date() } : {}),
  };
  await db.insert(contaAzulConexao).values(linha).onConflictDoUpdate({ target: contaAzulConexao.id, set: linha });
}

export async function conectarComCodigo(env: Env, db: Banco, code: string, por: string) {
  const t = await pedirToken(env, { grant_type: 'authorization_code', code, redirect_uri: env.CA_REDIRECT_URI });
  await guardarTokens(env, db, t, null, por);
}

export async function desconectar(db: Banco) {
  await db.delete(contaAzulConexao).where(eq(contaAzulConexao.id, 1));
}

export async function status(db: Banco) {
  const [c] = await db.select({ conectadoPor: contaAzulConexao.conectadoPor, conectadoEm: contaAzulConexao.conectadoEm, erro: contaAzulConexao.erro })
    .from(contaAzulConexao).where(eq(contaAzulConexao.id, 1));
  return c ? { conectado: !c.erro, ...c } : { conectado: false, conectadoPor: null, conectadoEm: null, erro: null };
}

async function tokenValido(env: Env, db: Banco, forcar = false): Promise<string> {
  const [c] = await db.select().from(contaAzulConexao).where(eq(contaAzulConexao.id, 1));
  if (!c || c.erro) throw new ErroHttp(503, c?.erro || 'Conta Azul não conectado. Um administrador precisa conectar em "Conta Azul".', { contaAzul: 'desconectado' });
  if (!forcar && c.expiraEm.getTime() - Date.now() > MARGEM_MS) return decifrar(env, c.accessCifrado);
  // Renovação com a linha travada: quem chegar depois espera e reaproveita o token novo.
  try {
    return await renovar(env, db, c.accessCifrado, forcar);
  } catch (e) {
    // fora da transação: senão a marca de erro seria desfeita junto com ela
    if (e instanceof ErroHttp && e.status === 400) {
      await db.update(contaAzulConexao).set({ erro: `Conexão com o Conta Azul perdida: ${e.message}` }).where(eq(contaAzulConexao.id, 1));
    }
    throw e;
  }
}

function renovar(env: Env, db: Banco, accessAnterior: string, forcar: boolean): Promise<string> {
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(contaAzulConexao).where(eq(contaAzulConexao.id, 1)).for('update');
    if (!l) throw new ErroHttp(503, 'Conta Azul não conectado.');
    if (l.erro) throw new ErroHttp(503, l.erro, { contaAzul: 'desconectado' });
    if (l.expiraEm.getTime() - Date.now() > MARGEM_MS && (!forcar || l.accessCifrado !== accessAnterior)) return decifrar(env, l.accessCifrado);
    const refresh = await decifrar(env, l.refreshCifrado);
    const t = await pedirToken(env, { grant_type: 'refresh_token', refresh_token: refresh });
    await guardarTokens(env, tx as unknown as Banco, t, refresh);
    return t.access_token;
  });
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Opcoes = { query?: Record<string, string | number | boolean | undefined>; body?: unknown };

export class ErroContaAzul extends ErroHttp {
  constructor(public statusCA: number, mensagem: string, public corpo: string) { super(statusCA === 401 ? 503 : 502, mensagem); }
}

export async function chamar<T = unknown>(env: Env, db: Banco, metodo: string, rota: string, opts: Opcoes = {}): Promise<T> {
  const url = new URL(API + rota);
  for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  let renovou = false;
  for (let tentativa = 0; ; tentativa++) {
    const token = await tokenValido(env, db, false);
    let r: Response;
    try {
      r = await fetch(url, {
        method: metodo,
        signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      if (metodo === 'GET' && tentativa < 2) { await espera(1000 * (tentativa + 1)); continue; }
      throw new ErroContaAzul(504, `O Conta Azul não respondeu (${e instanceof Error ? e.message : e}).`, '');
    }
    const txt = await r.text();
    if (r.ok) { if (!txt) return null as T; try { return JSON.parse(txt) as T; } catch { return txt as T; } }
    if (r.status === 401 && !renovou) { renovou = true; await tokenValido(env, db, true); continue; }
    if (r.status === 429 && tentativa < 3) { await espera(Math.min(Number(r.headers.get('Retry-After')) || 2, 10) * 1000); continue; }
    if ([502, 503].includes(r.status) && metodo === 'GET' && tentativa < 2) { await espera(1500 * (tentativa + 1)); continue; }
    let msg = txt;
    try { const j = JSON.parse(txt); msg = j.error_description || j.error || txt; } catch { /* texto puro */ }
    throw new ErroContaAzul(r.status, `Conta Azul respondeu ${r.status} em ${metodo} ${rota}: ${String(msg).slice(0, 400)}`, txt);
  }
}

// ---------- produtos e clientes ----------
type Lista<T> = { items?: T[]; itens?: T[]; data?: T[] } | T[];
const lista = <T>(r: Lista<T> | null): T[] => (Array.isArray(r) ? r : r?.items || r?.itens || r?.data || []);

type ProdutoBruto = Record<string, unknown> & { id: string; nome: string; estoque?: Record<string, unknown> };
export const saldoDe = (p: ProdutoBruto | null): number | null => {
  const v = (p?.estoque?.quantidade_disponivel ?? p?.saldo ?? p?.quantidade_disponivel) as number | string | null | undefined;
  return v == null || v === '' ? null : Number(v);
};
const mapProduto = (p: ProdutoBruto): ProdutoCA => ({
  id: p.id, nome: p.nome,
  codigo: String(p.codigo_sku || p.codigo || ''), ean: String(p.codigo_ean || p.ean || ''),
  estoque: saldoDe(p),
  valor: (p.valor_venda ?? p.estoque?.valor_venda ?? null) as number | null,
});
type PessoaBruta = { id?: string; uuid?: string; nome: string; documento?: string };
const mapCliente = (p: PessoaBruta): ClienteCA => ({ id: String(p.id || p.uuid), nome: p.nome, documento: String(p.documento || '').replace(/\D/g, '') });

export async function buscarProdutos(env: Env, db: Banco, termo: string) {
  const r = await chamar<Lista<ProdutoBruto>>(env, db, 'GET', '/v1/produtos', { query: { busca: termo, status: 'ATIVO', pagina: 1, tamanho_pagina: 20 } });
  return lista(r).map(mapProduto);
}

export async function listarTodosProdutos(env: Env, db: Banco) {
  const todos: ProdutoCA[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const l = lista(await chamar<Lista<ProdutoBruto>>(env, db, 'GET', '/v1/produtos', { query: { status: 'ATIVO', pagina, tamanho_pagina: 500 } }));
    todos.push(...l.map(mapProduto));
    if (l.length < 500) break;
  }
  return todos;
}

export async function listarTodosClientes(env: Env, db: Banco) {
  const todos: ClienteCA[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const l = lista(await chamar<Lista<PessoaBruta>>(env, db, 'GET', '/v1/pessoas', { query: { tipo_perfil: 'Cliente', pagina, tamanho_pagina: 500 } }));
    todos.push(...l.map(mapCliente));
    if (l.length < 500) break;
  }
  return todos;
}

export async function buscarClientes(env: Env, db: Banco, f: { documento?: string; nome?: string }) {
  const query: Opcoes['query'] = { tipo_perfil: 'Cliente', pagina: 1, tamanho_pagina: 20 };
  if (f.documento) query.documentos = f.documento; else query.busca = f.nome;
  return lista(await chamar<Lista<PessoaBruta>>(env, db, 'GET', '/v1/pessoas', { query })).map(mapCliente);
}

export const lerProduto = (env: Env, db: Banco, id: string) => chamar<ProdutoBruto>(env, db, 'GET', `/v1/produtos/${encodeURIComponent(id)}`);

// Saldo atual de vários produtos de uma vez: a listagem traz o saldo de todos em poucas chamadas
// (uma por produto era lenta e, para alguns produtos, o Conta Azul não devolve o detalhe).
// Só quem não veio na listagem (inativo) é lido um a um.
export async function saldosAtuais(env: Env, db: Banco, ids: string[]) {
  const mapa = new Map<string, number | null>();
  if (!ids.length) return mapa;
  for (const p of await listarTodosProdutos(env, db)) mapa.set(p.id, p.estoque);
  for (const id of new Set(ids)) {
    if (mapa.get(id) != null) continue;
    try { mapa.set(id, saldoDe(await lerProduto(env, db, id))); } catch (e) { console.error(`saldo do produto ${id}:`, e); mapa.set(id, null); }
  }
  return mapa;
}

// ---------- vendas ----------
export async function proximoNumero(env: Env, db: Banco) {
  const r = await chamar<unknown>(env, db, 'GET', '/v1/venda/proximo-numero');
  const n = Number(typeof r === 'object' && r !== null ? ((r as Record<string, unknown>).numero ?? (r as Record<string, unknown>).proximo_numero) : r);
  if (!Number.isFinite(n)) throw new ErroHttp(502, `Não consegui ler o próximo número de venda do Conta Azul: ${JSON.stringify(r).slice(0, 200)}`);
  return n;
}

// Procura uma venda pelo número (para confirmar se uma criação interrompida chegou a acontecer).
export async function vendaPorNumero(env: Env, db: Banco, numero: number) {
  const r = await chamar<{ itens?: { id: string; numero: number; total?: number }[] }>(env, db, 'GET', '/v1/venda/busca', { query: { numeros: numero, pagina: 1, tamanho_pagina: 10 } });
  return (r?.itens || []).find((v) => Number(v.numero) === numero) || null;
}

export type Venda = {
  id_cliente: string; numero: number; situacao: 'EM_ANDAMENTO'; data_venda: string; observacoes: string;
  id_vendedor?: string; id_categoria?: string;
  itens: { id: string; descricao: string; quantidade: number; valor: number }[];
  condicao_pagamento: { tipo_pagamento: string; opcao_condicao_pagamento: string; parcelas: { data_vencimento: string; valor: number; descricao: string }[] };
};

// Cria o orçamento. Se a resposta se perder (timeout/504), confere pelo número antes de dar erro.
export async function criarOrcamento(env: Env, db: Banco, venda: Venda) {
  try {
    const r = await chamar<{ id?: string; numero?: number }>(env, db, 'POST', '/v1/venda', { body: venda });
    return { id: r?.id ?? null, numero: r?.numero ?? venda.numero };
  } catch (e) {
    if (e instanceof ErroContaAzul && [500, 502, 503, 504].includes(e.statusCA)) {
      const existente = await vendaPorNumero(env, db, venda.numero).catch(() => null);
      if (existente) return { id: existente.id, numero: existente.numero };
    }
    throw e;
  }
}

// trava global do Postgres para criar orçamentos um por vez (evita dois com o mesmo número)
export const TRAVA_ORCAMENTOS = sql`select pg_advisory_xact_lock(724001)`;
