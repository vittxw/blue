// Chaves de acesso que o administrador pode colar pela tela (Configurações), em vez de só por segredo da Cloudflare.
// Segurança:
// - ficam no banco cifradas com AES-GCM (CHAVE_CRIPTOGRAFIA, que continua sendo segredo da Cloudflare);
// - nunca voltam para o navegador: a tela só sabe se está configurada e de onde vem;
// - o segredo da Cloudflare, se existir, sempre vale mais (e aí a tela não deixa trocar);
// - só administrador grava, e cada troca vai para a Atividade (sem o valor).
import { eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import { configuracoes } from '../db/schema';
import type { Ambiente } from './contexto';
import type { Banco } from './db';
import { cifrar, decifrar } from './cripto';

export const NOMES_SEGREDOS = ['CA_CLIENT_ID', 'CA_CLIENT_SECRET', 'NVIDIA_API_KEY'] as const;
export type NomeSegredo = (typeof NOMES_SEGREDOS)[number];
type Guardado = { valor: string; por: string | null; em: string };
type Gravados = Partial<Record<NomeSegredo, Guardado>>;

const CHAVE = 'segredos';
const VALIDADE_MS = 60_000;
// cache por instância do Worker: evita ir ao banco em toda requisição
let cache: { ate: number; valores: Partial<Record<NomeSegredo, string>> } | null = null;
export const esquecerSegredos = () => { cache = null; };

// env completado com as chaves da tela -> env original (o que veio de verdade da Cloudflare)
const original = new WeakMap<object, Env>();
const naCloudflare = (env: Env, n: NomeSegredo) => !!(original.get(env) ?? env)[n];

export async function lerGravados(db: Banco): Promise<Gravados> {
  const [l] = await db.select().from(configuracoes).where(eq(configuracoes.chave, CHAVE));
  return (l?.valor as Gravados | undefined) ?? {};
}

export async function gravarSegredo(env: Env, db: Banco, nome: NomeSegredo, valor: string | null, por: string) {
  const atual = await lerGravados(db);
  if (valor) atual[nome] = { valor: await cifrar(env, valor), por, em: new Date().toISOString() };
  else delete atual[nome];
  await db.insert(configuracoes).values({ chave: CHAVE, valor: atual, atualizadoPor: por })
    .onConflictDoUpdate({ target: configuracoes.chave, set: { valor: atual, atualizadoPor: por, atualizadoEm: new Date() } });
  esquecerSegredos();
}

/** O que a tela pode saber: configurada ou não, de onde vem, quem gravou. Nunca o valor. */
export async function situacaoSegredos(env: Env, db: Banco) {
  const g = await lerGravados(db);
  return Object.fromEntries(NOMES_SEGREDOS.map((n) => [n, naCloudflare(env, n)
    ? { origem: 'cloudflare' as const, por: null, em: null }
    : g[n] ? { origem: 'site' as const, por: g[n]!.por, em: g[n]!.em } : { origem: null, por: null, em: null }]));
}

/** Completa o env com as chaves gravadas pela tela (só as que não estão na Cloudflare). */
export const aplicarSegredos: MiddlewareHandler<Ambiente> = async (c, next) => {
  const faltam = NOMES_SEGREDOS.filter((n) => !naCloudflare(c.env, n));
  if (faltam.length && c.env.CHAVE_CRIPTOGRAFIA) {
    try {
      if (!cache || cache.ate < Date.now()) {
        const g = await lerGravados(c.var.db);
        const valores: Partial<Record<NomeSegredo, string>> = {};
        for (const n of NOMES_SEGREDOS) if (g[n]) valores[n] = await decifrar(c.env, g[n]!.valor);
        cache = { ate: Date.now() + VALIDADE_MS, valores };
      }
      const extra = Object.fromEntries(faltam.filter((n) => cache!.valores[n]).map((n) => [n, cache!.valores[n]]));
      if (Object.keys(extra).length) {
        const completo = { ...c.env, ...extra };
        original.set(completo, c.env);
        c.env = completo;
      }
    } catch (e) {
      // banco fora do ar ou chave de criptografia trocada: segue sem as chaves da tela (a rota acusa o que faltar)
      console.error('segredos:', e instanceof Error ? e.message : e);
    }
  }
  await next();
};
