// API do sistema (Cloudflare Worker). O front (React) é servido como arquivos estáticos pelo próprio Worker.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { abrirBanco } from './lib/db';
import { carregarUsuario, ipDe, limitar, type Ambiente } from './lib/contexto';
import { ErroHttp } from './lib/erros';
import { rotasAdmin } from './rotas/admin';
import { auth } from './rotas/auth';
import { rotasContaAzul } from './rotas/contaazul';
import { rotasEstoque } from './rotas/estoque';
import { rotasHistorico } from './rotas/historico';
import { rotasPedidos } from './rotas/pedidos';
import { rotasUsuarios } from './rotas/usuarios';

const app = new Hono<Ambiente>().basePath('/api');

app.use(secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
app.use(async (c, next) => { await next(); c.header('Cache-Control', 'no-store'); });
// CSRF: requisições que mudam algo precisam vir do próprio site
app.use(csrf({ origin: (origem, c) => origem === new URL(c.req.url).origin }));
app.use(bodyLimit({ maxSize: 60 * 1024 * 1024, onError: (c) => c.json({ erro: 'Arquivo grande demais (máx. 60 MB por envio).' }, 413) }));
app.use(async (c, next) => {
  c.set('ip', ipDe(c));
  c.set('db', abrirBanco(c.env));
  await next();
});
app.use(carregarUsuario);
app.use(async (c, next) => {
  await limitar(c, c.env.LIMITE_GERAL, c.var.usuario?.id ?? `ip:${c.var.ip}`);
  // quem precisa trocar a senha temporária só pode fazer isso (e sair)
  const u = c.var.usuario;
  if (u?.trocarSenha && !['/api/eu', '/api/auth/trocar-senha', '/api/auth/sair'].includes(c.req.path)) {
    return c.json({ erro: 'Troque sua senha temporária para continuar.', trocarSenha: true }, 403);
  }
  await next();
});

app.get('/saude', (c) => c.json({ ok: true }));
app.route('/', auth);
app.route('/', rotasUsuarios);
app.route('/', rotasPedidos);
app.route('/', rotasContaAzul);
app.route('/', rotasEstoque);
app.route('/', rotasHistorico);
app.route('/', rotasAdmin);

app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
app.onError((e, c) => {
  if (e instanceof ErroHttp) return c.json({ erro: e.message, ...e.extra }, e.status);
  console.error(e);
  return c.json({ erro: 'Erro interno. Tente de novo em instantes; se continuar, avise o administrador.' }, 500);
});

export default app;
