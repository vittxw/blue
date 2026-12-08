// Configurações, modelos de IA e registro de atividade (administradores).
import { desc, lt } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { configuracao } from '../../shared/tipos';
import { auditoria, configuracoes } from '../db/schema';
import { exigirAdmin, lerConfig, limitar, registrar, usuario, type Ambiente } from '../lib/contexto';
import { falha } from '../lib/erros';
import { listarModelos, testarModelos } from '../leitura/ia';
import { gravarSegredo, NOMES_SEGREDOS, situacaoSegredos } from '../lib/segredos';

export const rotasAdmin = new Hono<Ambiente>()
  .get('/config', async (c) => {
    usuario(c);
    return c.json({ ...(await lerConfig(c.var.db)), iaConfigurada: !!c.env.NVIDIA_API_KEY });
  })

  .put('/config', async (c) => {
    const u = exigirAdmin(c);
    const r = configuracao.safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, r.error!.issues[0]?.message || 'Configuração inválida.');
    const valor = { ...r.data!, modelosTexto: r.data!.modelosTexto.map((m) => m.trim()).filter(Boolean), modelosVisao: r.data!.modelosVisao.map((m) => m.trim()).filter(Boolean) };
    await c.var.db.insert(configuracoes).values({ chave: 'geral', valor, atualizadoPor: u.nome })
      .onConflictDoUpdate({ target: configuracoes.chave, set: { valor, atualizadoPor: u.nome, atualizadoEm: new Date() } });
    await registrar(c, 'config.alterada', null, valor);
    return c.json(valor);
  })

  // chaves de acesso coladas pela tela: a leitura só diz se estão configuradas (nunca o valor)
  .get('/config/segredos', async (c) => {
    exigirAdmin(c);
    return c.json({ podeGravar: !!c.env.CHAVE_CRIPTOGRAFIA, segredos: await situacaoSegredos(c.env, c.var.db) });
  })

  .put('/config/segredos', async (c) => {
    const u = exigirAdmin(c);
    await limitar(c, c.env.LIMITE_IA, `segredos:${u.id}`);
    const r = z.object({
      nome: z.enum(NOMES_SEGREDOS),
      // vazio/null = apagar; chave de verdade não tem espaço nem quebra de linha
      valor: z.string().trim().max(500).regex(/^\S*$/, 'A chave não pode ter espaços.').nullable(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, r.error!.issues[0]?.message || 'Dados inválidos.');
    const { nome, valor } = r.data!;
    if (!c.env.CHAVE_CRIPTOGRAFIA) falha(503, 'Falta a CHAVE_CRIPTOGRAFIA (no .env ou nos segredos do Worker): sem ela não dá para guardar chaves com segurança.');
    const situacao = await situacaoSegredos(c.env, c.var.db);
    if (situacao[nome].origem === 'cloudflare') falha(409, `${nome} está nos segredos da Cloudflare e vale mais que a tela. Troque por lá.`);
    await gravarSegredo(c.env, c.var.db, nome, valor || null, u.nome);
    await registrar(c, valor ? 'segredo.gravado' : 'segredo.apagado', nome); // sem o valor
    return c.json({ ok: true, segredos: await situacaoSegredos(c.env, c.var.db) });
  })

  .get('/ia/modelos', async (c) => {
    exigirAdmin(c);
    try { return c.json(await listarModelos(c.env)); } catch (e) { return falha(502, `Não consegui listar os modelos da NVIDIA: ${e instanceof Error ? e.message : e}`); }
  })

  .post('/ia/testar', async (c) => {
    const u = exigirAdmin(c);
    await limitar(c, c.env.LIMITE_IA, u.id);
    const r = z.object({ modelos: z.array(z.string().max(200)).min(1).max(20) }).safeParse(await c.req.json().catch(() => null));
    if (!r.success) falha(400, 'Informe os modelos.');
    return c.json(await testarModelos(c.env, r.data!.modelos));
  })

  .get('/atividade', async (c) => {
    exigirAdmin(c);
    const antes = Number(c.req.query('antes')) || 0;
    const l = await c.var.db.select().from(auditoria).where(antes ? lt(auditoria.id, antes) : undefined).orderBy(desc(auditoria.id)).limit(100);
    return c.json(l.map((a) => ({ ...a, criadoEm: a.criadoEm.toISOString() })));
  });
