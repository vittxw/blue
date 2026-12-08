// Login próprio: e-mail + senha. Sem cadastro aberto — quem cria contas é o administrador (rotas/usuarios.ts).
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { sessoes, tentativasLogin, usuarios } from '../db/schema';
import { conferirSenha, gerarHashSenha, sha256 } from '../lib/cripto';
import { COOKIE, criarSessao, encerrarSessao, limitar, registrar, usuario, type Ambiente } from '../lib/contexto';
import { falha } from '../lib/erros';
import { getCookie } from 'hono/cookie';

export const senhaForte = z.string().min(10, 'A senha precisa ter pelo menos 10 caracteres.').max(200);

const MAX_FALHAS = 5; // por e-mail + IP
const MAX_FALHAS_CONTA = 20; // por conta, somando todos os IPs
const BLOQUEIO_MS = 15 * 60 * 1000;
// hash de uma senha qualquer, para gastar o mesmo tempo quando o e-mail não existe
const HASH_FALSO = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

export const auth = new Hono<Ambiente>()
  .post('/auth/entrar', async (c) => {
    await limitar(c, c.env.LIMITE_IA, `login:${c.var.ip}`); // 20/min por IP
    const corpo = z.object({ email: z.string().trim().toLowerCase().email().max(200), senha: z.string().min(1).max(200) }).safeParse(await c.req.json().catch(() => null));
    if (!corpo.success) falha(400, 'Informe e-mail e senha.');
    const email = corpo.data!.email;
    const db = c.var.db;
    // dois contadores: este e-mail neste IP (5 erros) e a conta vinda de qualquer IP (20 erros),
    // para quem troca de IP não ficar chutando senha sem parar
    const contadores = [{ chave: `${email}|${c.var.ip}`, max: MAX_FALHAS }, { chave: `conta|${email}`, max: MAX_FALHAS_CONTA }];
    const atuais = await db.select().from(tentativasLogin).where(inArray(tentativasLogin.chave, contadores.map((k) => k.chave)));
    for (const t of atuais) {
      if (t.bloqueadoAte && t.bloqueadoAte > new Date()) {
        const min = Math.ceil((t.bloqueadoAte.getTime() - Date.now()) / 60000);
        falha(429, `Muitas tentativas erradas. Tente de novo em ${min} minuto(s) ou peça ao administrador para redefinir sua senha.`);
      }
    }

    const [u] = await db.select().from(usuarios).where(eq(usuarios.email, email));
    const ok = await conferirSenha(corpo.data!.senha, u?.senhaHash || HASH_FALSO);
    if (!u || !ok || !u.ativo) {
      for (const { chave, max } of contadores) {
        const t = atuais.find((x) => x.chave === chave);
        // erros antigos (mais de 15 min sem tentar) não contam mais
        const recente = t && Date.now() - t.atualizadoEm.getTime() < BLOQUEIO_MS;
        const falhas = (recente ? t.falhas : 0) + 1;
        const bloqueadoAte = falhas >= max ? new Date(Date.now() + BLOQUEIO_MS) : null;
        await db.insert(tentativasLogin).values({ chave, falhas: bloqueadoAte ? 0 : falhas, bloqueadoAte })
          .onConflictDoUpdate({ target: tentativasLogin.chave, set: { falhas: bloqueadoAte ? 0 : falhas, bloqueadoAte, atualizadoEm: sql`now()` } });
      }
      await registrar(c, 'login.falhou', email);
      falha(401, 'E-mail ou senha incorretos.');
    }
    await db.delete(tentativasLogin).where(inArray(tentativasLogin.chave, contadores.map((k) => k.chave)));
    await criarSessao(c, u!.id);
    await db.update(usuarios).set({ ultimoAcesso: new Date() }).where(eq(usuarios.id, u!.id));
    c.set('usuario', { id: u!.id, nome: u!.nome, email: u!.email, papel: u!.papel, trocarSenha: u!.trocarSenha });
    await registrar(c, 'login');
    return c.json({ ok: true, trocarSenha: u!.trocarSenha });
  })

  .post('/auth/sair', async (c) => {
    await registrar(c, 'logout');
    await encerrarSessao(c);
    return c.json({ ok: true });
  })

  .get('/eu', (c) => c.json(usuario(c)))

  .post('/auth/trocar-senha', async (c) => {
    const u = usuario(c);
    if (u.semLogin) falha(400, 'Sem login não há senha para trocar.');
    const corpo = z.object({ atual: z.string().max(200), nova: senhaForte }).safeParse(await c.req.json().catch(() => null));
    if (!corpo.success) falha(400, corpo.error!.issues[0]?.message || 'Dados inválidos.');
    const [l] = await c.var.db.select().from(usuarios).where(eq(usuarios.id, u.id));
    if (!(await conferirSenha(corpo.data!.atual, l.senhaHash))) falha(400, 'A senha atual está errada.');
    if (corpo.data!.atual === corpo.data!.nova) falha(400, 'A nova senha precisa ser diferente da atual.');
    await c.var.db.update(usuarios).set({ senhaHash: await gerarHashSenha(corpo.data!.nova), trocarSenha: false }).where(eq(usuarios.id, u.id));
    // derruba as outras sessões desta pessoa (a atual continua)
    const token = getCookie(c, COOKIE);
    if (token) await c.var.db.delete(sessoes).where(and(eq(sessoes.usuarioId, u.id), ne(sessoes.id, await sha256(token))));
    await registrar(c, 'senha.trocada');
    return c.json({ ok: true });
  });
