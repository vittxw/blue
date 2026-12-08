// Contas da equipe (só administradores). Não existe cadastro aberto.
import { and, asc, count, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { sessoes, usuarios } from '../db/schema';
import { gerarHashSenha } from '../lib/cripto';
import { exigirAdmin, registrar, type Ambiente } from '../lib/contexto';
import { falha } from '../lib/erros';
import { senhaForte } from './auth';

const papel = z.enum(['admin', 'operador']);
const colunas = { id: usuarios.id, nome: usuarios.nome, email: usuarios.email, papel: usuarios.papel, ativo: usuarios.ativo, trocarSenha: usuarios.trocarSenha, criadoEm: usuarios.criadoEm, ultimoAcesso: usuarios.ultimoAcesso };

const erroDe = (r: { success: boolean; error?: z.ZodError }) => r.error?.issues[0]?.message || 'Dados inválidos.';

export const rotasUsuarios = new Hono<Ambiente>()
  .get('/usuarios', async (c) => {
    exigirAdmin(c);
    return c.json(await c.var.db.select(colunas).from(usuarios).orderBy(asc(usuarios.nome)));
  })

  .post('/usuarios', async (c) => {
    exigirAdmin(c);
    const r = z.object({ nome: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email().max(200), papel, senhaTemporaria: senhaForte })
      .safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, erroDe(r));
    const d = r.data!;
    const [existe] = await c.var.db.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.email, d.email));
    if (existe) falha(409, 'Já existe uma conta com este e-mail.');
    const [novo] = await c.var.db.insert(usuarios).values({ nome: d.nome, email: d.email, papel: d.papel, senhaHash: await gerarHashSenha(d.senhaTemporaria), trocarSenha: true }).returning(colunas);
    await registrar(c, 'usuario.criado', d.email, { papel: d.papel });
    return c.json(novo, 201);
  })

  .patch('/usuarios/:id', async (c) => {
    const eu = exigirAdmin(c);
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const r = z.object({ nome: z.string().trim().min(2).max(80).optional(), papel: papel.optional(), ativo: z.boolean().optional() }).safeParse(await c.req.json().catch(() => null));
    if (!id.success || !r.success) falha(400, 'Dados inválidos.');
    const d = r.data!;
    if (id.data === eu.id && (d.ativo === false || d.papel === 'operador')) falha(400, 'Você não pode desativar nem tirar o próprio acesso de administrador.');
    if (d.ativo === false || d.papel === 'operador') {
      // sempre sobra pelo menos um administrador ativo
      const [{ n }] = await c.var.db.select({ n: count() }).from(usuarios).where(and(eq(usuarios.papel, 'admin'), eq(usuarios.ativo, true), ne(usuarios.id, id.data!)));
      const [alvo] = await c.var.db.select({ papel: usuarios.papel }).from(usuarios).where(eq(usuarios.id, id.data!));
      if (alvo?.papel === 'admin' && n === 0) falha(400, 'Precisa sobrar pelo menos um administrador ativo.');
    }
    const [l] = await c.var.db.update(usuarios).set(d).where(eq(usuarios.id, id.data!)).returning(colunas);
    if (!l) falha(404, 'Usuário não encontrado.');
    if (d.ativo === false) await c.var.db.delete(sessoes).where(eq(sessoes.usuarioId, id.data!));
    await registrar(c, 'usuario.alterado', l.email, d);
    return c.json(l);
  })

  .post('/usuarios/:id/redefinir-senha', async (c) => {
    exigirAdmin(c);
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const r = z.object({ senhaTemporaria: senhaForte }).safeParse(await c.req.json().catch(() => null));
    if (!id.success || !r.success) falha(400, r.success ? 'Usuário inválido.' : erroDe(r));
    const [l] = await c.var.db.update(usuarios).set({ senhaHash: await gerarHashSenha(r.data!.senhaTemporaria), trocarSenha: true }).where(eq(usuarios.id, id.data!)).returning(colunas);
    if (!l) falha(404, 'Usuário não encontrado.');
    await c.var.db.delete(sessoes).where(eq(sessoes.usuarioId, id.data!)); // derruba as sessões abertas
    await registrar(c, 'usuario.senha_redefinida', l.email);
    return c.json({ ok: true });
  });
