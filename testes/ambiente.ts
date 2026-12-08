// Ambiente dos testes de funcionalidade:
// - Postgres de verdade (embedded-postgres), com a migração do projeto aplicada
// - o servidor de verdade (worker/index.ts), chamado como o navegador chama
// - um Conta Azul falso que guarda tudo o que recebe (para conferir o que o sistema enviaria)
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import app from '../worker/index';

export type Produto = { id: string; nome: string; codigo: string; saldo: number; valor_venda: number };
export type Cliente = { id: string; nome: string; documento: string };
type Venda = { id: string; numero: number; corpo: Record<string, unknown> };

export function contaAzulFalso() {
  const ca = {
    produtos: [] as Produto[],
    clientes: [] as Cliente[],
    vendas: [] as Venda[],
    proximoNumero: 1000,
    tokensEmitidos: 0,
    tokenAtual: '',
    falharToken: false,
    perderRespostaDaProximaVenda: false,
    recusarVenda: null as null | { status: number; corpo: unknown },
    chamadas: [] as string[],
  };
  const json = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchFalso = async (entrada: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url);
    const metodo = (init.method || 'GET').toUpperCase();
    if (url.host !== 'api-v2.contaazul.com') throw new TypeError(`rede bloqueada no teste: ${url.href}`);
    ca.chamadas.push(`${metodo} ${url.pathname}`);

    if (url.pathname === '/oauth/token') {
      if (ca.falharToken) return json({ error: 'invalid_grant', error_description: 'invalid_refresh_token' }, 400);
      ca.tokensEmitidos++;
      ca.tokenAtual = `acc-${ca.tokensEmitidos}`;
      return json({ access_token: ca.tokenAtual, refresh_token: `ref-${ca.tokensEmitidos}`, expires_in: 3600 });
    }
    const auth = new Headers(init.headers).get('Authorization');
    if (auth !== `Bearer ${ca.tokenAtual}`) return json({ error: 'token inválido' }, 401);

    const q = url.searchParams;
    if (metodo === 'GET' && url.pathname === '/v1/produtos') {
      const busca = (q.get('busca') || '').toUpperCase();
      return json({ items: ca.produtos.filter((p) => !busca || p.nome.toUpperCase().includes(busca)) });
    }
    const umProduto = /^\/v1\/produtos\/(.+)$/.exec(url.pathname);
    if (metodo === 'GET' && umProduto) {
      const p = ca.produtos.find((x) => x.id === decodeURIComponent(umProduto[1]));
      return p ? json({ id: p.id, nome: p.nome, codigo_sku: p.codigo, estoque: { quantidade_disponivel: p.saldo } }) : json({ erro: 'não existe' }, 404);
    }
    if (metodo === 'GET' && url.pathname === '/v1/pessoas') {
      const doc = q.get('documentos'), busca = (q.get('busca') || '').toUpperCase();
      return json({ items: ca.clientes.filter((c) => (!doc || c.documento === doc) && (!busca || c.nome.toUpperCase().includes(busca))) });
    }
    if (metodo === 'GET' && url.pathname === '/v1/venda/proximo-numero') return json(ca.proximoNumero);
    if (metodo === 'GET' && url.pathname === '/v1/venda/busca') {
      const n = Number(q.get('numeros'));
      return json({ itens: ca.vendas.filter((v) => v.numero === n).map((v) => ({ id: v.id, numero: v.numero })) });
    }
    if (metodo === 'POST' && url.pathname === '/v1/venda') {
      if (ca.recusarVenda) return json(ca.recusarVenda.corpo, ca.recusarVenda.status);
      const corpo = JSON.parse(String(init.body)) as { numero: number };
      const venda = { id: `venda-${corpo.numero}`, numero: corpo.numero, corpo };
      ca.vendas.push(venda);
      ca.proximoNumero = corpo.numero + 1;
      if (ca.perderRespostaDaProximaVenda) { // o Conta Azul criou, mas a resposta não chegou
        ca.perderRespostaDaProximaVenda = false;
        throw new TypeError('conexão caiu');
      }
      return json({ id: venda.id, numero: venda.numero });
    }
    return json({ erro: `rota falsa não existe: ${metodo} ${url.pathname}` }, 404);
  };
  return { ca, fetchFalso };
}

// Postgres de verdade numa pasta temporária, com a migração do projeto
export async function subirBanco() {
  const pasta = mkdtempSync(join(tmpdir(), 'pedidos-teste-'));
  const porta = 15432 + Math.floor(Math.random() * 1000);
  const pg = new EmbeddedPostgres({ databaseDir: pasta, user: 'postgres', password: 'teste', port: porta, persistent: false, onLog: () => {}, onError: () => {} });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('pedidos');
  const url = `postgresql://postgres:teste@localhost:${porta}/pedidos`;
  const sql = postgres(url, { onnotice: () => {} });
  await sql.unsafe(readFileSync(resolve(__dirname, '../migrations/0000_inicial.sql'), 'utf8'));
  return {
    url, sql,
    async parar() { await sql.end(); await pg.stop(); try { rmSync(pasta, { recursive: true, force: true }); } catch { /* Windows às vezes segura o arquivo */ } },
  };
}

const sempre = { limit: async () => ({ success: true }) };
export function criarEnv(url: string, extra: Partial<Record<string, unknown>> = {}) {
  return {
    HYPERDRIVE: { connectionString: url },
    ARQUIVOS: { put: async () => null },
    LIMITE_GERAL: sempre,
    LIMITE_IA: sempre,
    CA_CLIENT_ID: 'cliente-teste',
    CA_CLIENT_SECRET: 'segredo-teste',
    CA_REDIRECT_URI: 'https://www.contaazul.com',
    NVIDIA_API_KEY: '',
    CHAVE_CRIPTOGRAFIA: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    EXIGIR_LOGIN: 'sim',
    ...extra,
  } as unknown as Env;
}

// Chama a API como o navegador: com a origem do site e o cookie da sessão
export function navegador(env: Env, cookieInicial = '') {
  let cookie = cookieInicial;
  return {
    get cookie() { return cookie; },
    sair() { cookie = ''; },
    async chamar<T = any>(metodo: string, rota: string, o: { corpo?: unknown; form?: FormData; origem?: string | null } = {}) { // eslint-disable-line @typescript-eslint/no-explicit-any
      const headers: Record<string, string> = {};
      if (o.origem !== null) headers.Origin = o.origem ?? 'http://localhost';
      if (cookie) headers.Cookie = cookie;
      if (o.corpo !== undefined) headers['Content-Type'] = 'application/json';
      const r = await app.request(`http://localhost${rota}`, { method: metodo, headers, body: o.form ?? (o.corpo !== undefined ? JSON.stringify(o.corpo) : undefined) }, env);
      const novo = r.headers.get('set-cookie');
      if (novo?.startsWith('__Host-sessao=')) cookie = novo.split(';')[0].endsWith('=') ? '' : novo.split(';')[0];
      const texto = await r.text();
      let json: T;
      try { json = JSON.parse(texto); } catch { json = texto as T; }
      return { status: r.status, json };
    },
  };
}
