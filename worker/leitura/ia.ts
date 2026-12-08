// Leitura por IA na API da NVIDIA, com modelos reserva: tenta um por um, na ordem das Configurações,
// até um responder com um JSON válido. Erro, demora, limite ou resposta fora do formato = passa para o próximo.
import type { z } from 'zod';

const URL_NVIDIA = 'https://integrate.api.nvidia.com/v1';
const TEMPO_POR_MODELO = 120_000;

export type Tentativa = { modelo: string; erro: string; ms: number };
export class ErroIA extends Error {
  constructor(mensagem: string, public tentativas: Tentativa[]) { super(mensagem); }
}

type Pergunta = { instrucoes: string; texto: string; imagens?: string[] };

// Tira raciocínio (<think>), cercas de código e texto em volta, e devolve o objeto JSON da resposta.
export function extrairJson(resposta: string): unknown {
  let t = resposta.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const cerca = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (cerca) t = cerca[1];
  const ini = t.indexOf('{'), fim = t.lastIndexOf('}');
  if (ini < 0 || fim <= ini) throw new Error('a resposta não tem JSON');
  return JSON.parse(t.slice(ini, fim + 1));
}

async function perguntarUm(env: Env, modelo: string, p: Pergunta) {
  const conteudo = p.imagens?.length
    ? [{ type: 'text', text: p.texto }, ...p.imagens.map((url) => ({ type: 'image_url', image_url: { url } }))]
    : p.texto;
  const r = await fetch(`${URL_NVIDIA}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(TEMPO_POR_MODELO),
    headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      model: modelo,
      temperature: 0,
      max_tokens: 16_384,
      messages: [{ role: 'system', content: p.instrucoes }, { role: 'user', content: conteudo }],
    }),
  });
  const corpo = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${corpo.slice(0, 200)}`);
  const j = JSON.parse(corpo) as { choices?: { message?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string }[] };
  const escolha = j.choices?.[0];
  const txt = escolha?.message?.content || escolha?.message?.reasoning_content || '';
  if (!txt) throw new Error('resposta vazia');
  if (escolha?.finish_reason === 'length') throw new Error('resposta cortada (arquivo grande demais para este modelo)');
  return txt;
}

export async function perguntarComReserva<T>(env: Env, modelos: string[], p: Pergunta, esquema: z.ZodType<T>) {
  if (!env.NVIDIA_API_KEY) throw new ErroIA('A chave da NVIDIA não está configurada (NVIDIA_API_KEY nos segredos do Worker na Cloudflare).', []);
  const tentativas: Tentativa[] = [];
  for (const modelo of modelos) {
    const t0 = Date.now();
    try {
      const json = extrairJson(await perguntarUm(env, modelo, p));
      const v = esquema.safeParse(json);
      if (!v.success) throw new Error(`JSON fora do formato: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return { dados: v.data, modelo, tentativas };
    } catch (e) {
      const erro = e instanceof Error ? (e.name === 'TimeoutError' ? 'demorou demais' : e.message) : String(e);
      tentativas.push({ modelo, erro: erro.slice(0, 300), ms: Date.now() - t0 });
      console.warn(`[ia] ${modelo} falhou: ${erro}`);
    }
  }
  throw new ErroIA(`Nenhum modelo de IA conseguiu ler (${tentativas.map((t) => `${t.modelo}: ${t.erro}`).join(' | ')})`, tentativas);
}

// Lista os modelos disponíveis na conta (para a tela de Configurações).
export async function listarModelos(env: Env) {
  const r = await fetch(`${URL_NVIDIA}/models`, { headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}` }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`NVIDIA respondeu ${r.status}`);
  const j = (await r.json()) as { data?: { id: string }[] };
  return (j.data || []).map((m) => m.id).sort();
}

// Pergunta curta a cada modelo, para ver quais estão respondendo agora.
export async function testarModelos(env: Env, modelos: string[]) {
  return Promise.all(modelos.map(async (modelo) => {
    const t0 = Date.now();
    try {
      const txt = await perguntarUm(env, modelo, { instrucoes: 'Responda só com JSON.', texto: 'Responda exatamente {"ok": true}' });
      extrairJson(txt);
      return { modelo, ok: true, ms: Date.now() - t0, erro: null };
    } catch (e) {
      return { modelo, ok: false, ms: Date.now() - t0, erro: e instanceof Error ? e.message.slice(0, 200) : String(e) };
    }
  }));
}
