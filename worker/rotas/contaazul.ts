// Conexão com o Conta Azul (só administradores conectam/desconectam) e busca de produtos/clientes.
import { and, eq, gt, lt } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import * as ca from '../contaazul/cliente';
import { oauthEstados } from '../db/schema';
import { tokenAleatorio } from '../lib/cripto';
import { exigirAdmin, registrar, usuario, type Ambiente, type Ctx } from '../lib/contexto';
import { falha } from '../lib/erros';

// Quando a URL de retorno é o próprio site, a conexão é automática; senão a pessoa cola o endereço.
const retornoProprio = (c: Ctx) => {
  try { return new URL(c.env.CA_REDIRECT_URI).origin === new URL(c.req.url).origin; } catch { return false; }
};

// estado: prova de que foi este admin quem abriu o login do Conta Azul. É obrigatório no retorno automático
// (um GET que qualquer link pode disparar); no colar manual (POST, já protegido contra outro site) pode faltar.
async function trocarCodigo(c: Ctx, code: string, estado: string | null, exigirEstado = false) {
  const u = exigirAdmin(c);
  if (exigirEstado && !estado) falha(400, 'Retorno do Conta Azul sem a identificação do login. Clique em "Abrir login do Conta Azul" de novo.');
  const db = c.var.db;
  await db.delete(oauthEstados).where(lt(oauthEstados.expiraEm, new Date()));
  if (estado) {
    const [e] = await db.delete(oauthEstados)
      .where(and(eq(oauthEstados.estado, estado), eq(oauthEstados.usuarioId, u.id), gt(oauthEstados.expiraEm, new Date())))
      .returning();
    if (!e) falha(400, 'Este login do Conta Azul expirou ou não foi aberto por você. Clique em "Abrir login do Conta Azul" de novo.');
  }
  await ca.conectarComCodigo(c.env, db, code, u.nome);
  await registrar(c, 'contaazul.conectado');
}

export const rotasContaAzul = new Hono<Ambiente>()
  .get('/conta-azul/status', async (c) => {
    usuario(c);
    return c.json({ ...(await ca.status(c.var.db)), configurado: !!(c.env.CA_CLIENT_ID && c.env.CA_CLIENT_SECRET), colarCodigo: !retornoProprio(c) });
  })

  .post('/conta-azul/entrar', async (c) => {
    const u = exigirAdmin(c);
    const estado = tokenAleatorio(24);
    await c.var.db.insert(oauthEstados).values({ estado, usuarioId: u.id, expiraEm: new Date(Date.now() + 10 * 60 * 1000) });
    return c.json({ url: ca.urlLogin(c.env, estado) });
  })

  // retorno automático (quando CA_REDIRECT_URI aponta para este site)
  .get('/conta-azul/retorno', async (c) => {
    const erro = c.req.query('error');
    if (erro) return c.redirect(`/conta-azul?erro=${encodeURIComponent(c.req.query('error_description') || erro)}`);
    try {
      await trocarCodigo(c, c.req.query('code') || '', c.req.query('state') || null, true);
      return c.redirect('/conta-azul?conectado=1');
    } catch (e) {
      return c.redirect(`/conta-azul?erro=${encodeURIComponent(e instanceof Error ? e.message : 'falha ao conectar')}`);
    }
  })

  // retorno manual: a pessoa cola o endereço com ?code=...
  .post('/conta-azul/codigo', async (c) => {
    const r = z.object({ texto: z.string().trim().min(1).max(4000) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Cole o endereço inteiro da barra do navegador.');
    let code: string | null = r.data!.texto, estado: string | null = null;
    try { const u = new URL(r.data!.texto); code = u.searchParams.get('code'); estado = u.searchParams.get('state'); } catch { /* colou só o código */ }
    if (!code) falha(400, 'Não achei o código no endereço colado. Copie o endereço inteiro da barra do navegador (ele tem "?code=...").');
    await trocarCodigo(c, code!, estado);
    return c.json({ ok: true });
  })

  .post('/conta-azul/desconectar', async (c) => {
    exigirAdmin(c);
    await ca.desconectar(c.var.db);
    await registrar(c, 'contaazul.desconectado');
    return c.json({ ok: true });
  })

  .get('/produtos', async (c) => {
    usuario(c);
    const q = String(c.req.query('q') || '').trim().slice(0, 100);
    if (q.length < 2) return c.json([]);
    return c.json(await ca.buscarProdutos(c.env, c.var.db, q));
  })

  .get('/clientes', async (c) => {
    usuario(c);
    const q = String(c.req.query('q') || '').trim().slice(0, 100);
    if (q.length < 2) return c.json([]);
    const doc = q.replace(/\D/g, '');
    return c.json(await ca.buscarClientes(c.env, c.var.db, doc.length === 11 || doc.length === 14 ? { documento: doc } : { nome: q }));
  });
