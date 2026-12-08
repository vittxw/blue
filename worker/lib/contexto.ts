import { and, eq, gt } from 'drizzle-orm';
import type { Context, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { CONFIG_PADRAO, configuracao, type Configuracao, type Eu } from '../../shared/tipos';
import { auditoria, configuracoes, sessoes, usuarios } from '../db/schema';
import { sha256, tokenAleatorio } from './cripto';
import type { Banco } from './db';
import { falha } from './erros';

export type Ambiente = { Bindings: Env; Variables: { db: Banco; usuario: Eu | null; ip: string; segurarBanco?: Promise<unknown> } };
export type Ctx = Context<Ambiente>;

export const COOKIE = '__Host-sessao';
const DURACAO_SESSAO_MS = 12 * 60 * 60 * 1000; // 12 h: um dia de trabalho

// Só o CF-Connecting-IP é confiável (o Cloudflare preenche e não deixa o cliente forjar).
export const ipDe = (c: Ctx) => c.req.header('CF-Connecting-IP') || 'local';

export async function criarSessao(c: Ctx, usuarioId: string) {
  const token = tokenAleatorio(32);
  const expiraEm = new Date(Date.now() + DURACAO_SESSAO_MS);
  await c.var.db.insert(sessoes).values({ id: await sha256(token), usuarioId, expiraEm, ip: c.var.ip, navegador: (c.req.header('User-Agent') || '').slice(0, 300) });
  setCookie(c, COOKIE, token, { path: '/', httpOnly: true, secure: true, sameSite: 'Lax', expires: expiraEm });
}

export async function encerrarSessao(c: Ctx) {
  const token = getCookie(c, COOKIE);
  if (token) await c.var.db.delete(sessoes).where(eq(sessoes.id, await sha256(token)));
  deleteCookie(c, COOKIE, { path: '/', secure: true });
}

// Só desliga o login com EXIGIR_LOGIN = "nao" explícito; sem a variável, o login é exigido.
export const loginObrigatorio = (env: Env) => (env as { EXIGIR_LOGIN?: string }).EXIGIR_LOGIN !== 'nao';
const EQUIPE: Eu = { id: '00000000-0000-0000-0000-000000000000', nome: 'Equipe', email: '', papel: 'admin', trocarSenha: false, semLogin: true };

// Lê a sessão do cookie (se houver) e coloca o usuário no contexto.
export async function carregarUsuario(c: Ctx, next: Next) {
  c.set('usuario', null);
  const token = getCookie(c, COOKIE);
  if (token && token.length < 100) {
    const [s] = await c.var.db
      .select({ id: usuarios.id, nome: usuarios.nome, email: usuarios.email, papel: usuarios.papel, trocarSenha: usuarios.trocarSenha })
      .from(sessoes).innerJoin(usuarios, eq(usuarios.id, sessoes.usuarioId))
      .where(and(eq(sessoes.id, await sha256(token)), gt(sessoes.expiraEm, new Date()), eq(usuarios.ativo, true)));
    if (s) c.set('usuario', s);
  }
  // Login desligado (temporário): quem não entrou usa a conta fixa "Equipe".
  if (!c.var.usuario && !loginObrigatorio(c.env)) c.set('usuario', EQUIPE);
  await next();
}

export const usuario = (c: Ctx): Eu => c.var.usuario ?? falha(401, 'Sessão expirada. Entre de novo.');
export function exigirAdmin(c: Ctx) {
  const u = usuario(c);
  if (u.papel !== 'admin') falha(403, 'Só administradores podem fazer isso.');
  return u;
}

export async function registrar(c: Ctx, acao: string, alvo?: string | null, detalhes?: unknown) {
  const u = c.var.usuario;
  try {
    await c.var.db.insert(auditoria).values({ usuarioId: u?.id ?? null, usuarioNome: u?.nome ?? null, acao, alvo: alvo ?? null, detalhes: detalhes ?? null, ip: c.var.ip });
  } catch (e) { console.error('auditoria:', e); }
}

export async function lerConfig(db: Banco): Promise<Configuracao> {
  const [l] = await db.select().from(configuracoes).where(eq(configuracoes.chave, 'geral'));
  const v = configuracao.safeParse({ ...CONFIG_PADRAO, ...(l?.valor as object | undefined) });
  return v.success ? v.data : CONFIG_PADRAO;
}

// Limite de requisições por usuário (ou por IP, antes do login).
export async function limitar(_c: Ctx, limite: RateLimit, chave: string) {
  const { success } = await limite.limit({ key: chave });
  if (!success) falha(429, 'Muitas requisições em pouco tempo. Espere alguns segundos e tente de novo.');
}
