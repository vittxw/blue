// Leitura por IA na API da NVIDIA, com modelos reserva: tenta um por um, na ordem das Configurações,
// até um responder com um JSON válido. Erro, demora, limite ou resposta fora do formato = passa para o próximo.
import type { z } from 'zod';

const URL_NVIDIA = 'https://integrate.api.nvidia.com/v1';
// Leitura: desiste do modelo que fica SILENCIO ms sem mandar nada (travado ou na fila) e passa para o próximo;
// um modelo que está escrevendo pode ir até TOTAL ms. Teste de modelos: no máximo TESTE ms cada.
const LEITURA = { total: 240_000, silencio: 45_000 };
const TESTE = { total: 25_000, silencio: 25_000 };
type Limites = typeof LEITURA;

// Modelo que não existe na conta (404): a leitura pula por 10 min em vez de perder tempo com ele.
const FORA_DA_CONTA_MS = 10 * 60_000;
const foraDaConta = new Map<string, number>();

// Erro da NVIDIA em português, com o motivo que interessa.
function erroHttp(status: number, corpo: string) {
  const motivo = status === 404 ? 'não existe na sua conta da NVIDIA'
    : status === 401 || status === 403 ? 'a chave da NVIDIA foi recusada'
      : status === 429 ? 'limite de uso da NVIDIA (muitas chamadas agora)'
        : status >= 500 ? 'a NVIDIA está fora do ar para este modelo' : 'pedido recusado';
  return new Error(`${motivo} (HTTP ${status}${status === 404 || status === 401 || status === 403 ? '' : `: ${corpo.slice(0, 120)}`})`);
}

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

// Resposta ainda chegando: devolve só o que já está completo (objetos fechados), fechando o resto.
// Serve para mostrar na tela, ao vivo, os itens que a IA já escreveu. O resultado final continua sendo
// o JSON inteiro, conferido pelo esquema.
export function jsonParcial(resposta: string): unknown {
  let t = resposta;
  const abreThink = t.search(/<think>/i);
  if (abreThink >= 0) {
    const fecha = t.search(/<\/think>/i);
    if (fecha < 0) return null; // ainda pensando
    t = t.slice(0, abreThink) + t.slice(fecha + 8);
  }
  const ini = t.indexOf('{');
  if (ini < 0) return null;
  t = t.slice(ini);
  const pilha: string[] = [];
  let emTexto = false, escape = false, corte = -1, fechar = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (emTexto) { if (escape) escape = false; else if (ch === '\\') escape = true; else if (ch === '"') emTexto = false; continue; }
    if (ch === '"') emTexto = true;
    else if (ch === '{' || ch === '[') pilha.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') {
      pilha.pop();
      corte = i; fechar = [...pilha].reverse().join('');
      if (!pilha.length) break;
    }
  }
  if (corte < 0) return null;
  try { return JSON.parse(t.slice(0, corte + 1) + fechar); } catch { return null; }
}

// Lê a resposta em "streaming" (eventos SSE do padrão OpenAI), avisando o texto acumulado.
async function lerAosPoucos(r: Response, aoTexto: (acumulado: string) => void, chegou: () => void) {
  const leitor = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '', conteudo = '', raciocinio = '', fim: string | undefined;
  for (;;) {
    const { value, done } = await leitor.read();
    if (done) break;
    chegou();
    resto += value;
    const linhas = resto.split('\n');
    resto = linhas.pop() ?? '';
    let mudou = false;
    for (const l of linhas) {
      const d = l.trim();
      if (!d.startsWith('data:')) continue;
      const dado = d.slice(5).trim();
      if (dado === '[DONE]') continue;
      try {
        const j = JSON.parse(dado) as { choices?: { delta?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string | null }[] };
        const e = j.choices?.[0];
        if (e?.delta?.content) { conteudo += e.delta.content; mudou = true; }
        if (e?.delta?.reasoning_content) raciocinio += e.delta.reasoning_content;
        if (e?.finish_reason) fim = e.finish_reason;
      } catch { /* pedaço que não é JSON: ignora */ }
    }
    if (mudou) aoTexto(conteudo);
  }
  return { txt: conteudo || raciocinio, fim };
}

async function perguntarUm(env: Env, modelo: string, p: Pergunta, aoTexto?: (acumulado: string) => void, limites: Limites = LEITURA) {
  const conteudo = p.imagens?.length
    ? [{ type: 'text', text: p.texto }, ...p.imagens.map((url) => ({ type: 'image_url', image_url: { url } }))]
    : p.texto;
  const parar = new AbortController();
  let motivo = '';
  const cortar = (m: string) => { motivo = m; parar.abort(); };
  const total = setTimeout(() => cortar(`passou de ${limites.total / 1000} s sem terminar`), limites.total);
  let silencio = setTimeout(() => cortar(`ficou ${limites.silencio / 1000} s sem responder`), limites.silencio);
  const chegou = () => { clearTimeout(silencio); silencio = setTimeout(() => cortar(`parou de responder por ${limites.silencio / 1000} s`), limites.silencio); };
  try {
    const r = await fetch(`${URL_NVIDIA}/chat/completions`, {
      method: 'POST',
      signal: parar.signal,
      headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: 16_384,
        ...(aoTexto ? { stream: true } : {}),
        messages: [{ role: 'system', content: p.instrucoes }, { role: 'user', content: conteudo }],
      }),
    });
    chegou();
    if (!r.ok) {
      if (r.status === 404) foraDaConta.set(modelo, Date.now() + FORA_DA_CONTA_MS);
      throw erroHttp(r.status, await r.text());
    }
    // resposta em streaming (pedida pela leitura, ou mandada assim mesmo pelo modelo)
    if (r.body && /event-stream/i.test(r.headers.get('content-type') || '')) {
      const { txt, fim } = await lerAosPoucos(r, aoTexto ?? (() => {}), chegou);
      if (!txt) throw new Error('resposta vazia');
      if (fim === 'length') throw new Error('resposta cortada (arquivo grande demais para este modelo)');
      return txt;
    }
    const corpo = await r.text();
    const j = JSON.parse(corpo) as { choices?: { message?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string }[] };
    const escolha = j.choices?.[0];
    const txt = escolha?.message?.content || escolha?.message?.reasoning_content || '';
    if (!txt) throw new Error('resposta vazia');
    if (escolha?.finish_reason === 'length') throw new Error('resposta cortada (arquivo grande demais para este modelo)');
    return txt;
  } catch (e) {
    if (motivo) throw new Error(motivo);
    throw e;
  } finally { clearTimeout(total); clearTimeout(silencio); }
}

// Avisos da leitura para quem acompanha ao vivo (opcionais).
export type AoVivoIA = { tentando?: (modelo: string) => void; falhou?: (modelo: string, erro: string) => void; texto?: (acumulado: string) => void };

export async function perguntarComReserva<T>(env: Env, modelos: string[], p: Pergunta, esquema: z.ZodType<T>, aoVivo: AoVivoIA = {}) {
  if (!env.NVIDIA_API_KEY) throw new ErroIA('A chave da NVIDIA não está configurada (NVIDIA_API_KEY nos segredos do Worker na Cloudflare).', []);
  const tentativas: Tentativa[] = [];
  for (const modelo of modelos) {
    const t0 = Date.now();
    if ((foraDaConta.get(modelo) ?? 0) > t0) {
      const erro = 'pulado: não existe na sua conta da NVIDIA (deu 404 há pouco)';
      tentativas.push({ modelo, erro, ms: 0 });
      aoVivo.falhou?.(modelo, erro);
      continue;
    }
    aoVivo.tentando?.(modelo);
    try {
      // sempre em streaming: dá para ver que o modelo travou (sem mandar nada) e passar para o próximo
      const json = extrairJson(await perguntarUm(env, modelo, p, aoVivo.texto ?? (() => {})));
      const v = esquema.safeParse(json);
      if (!v.success) throw new Error(`JSON fora do formato: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return { dados: v.data, modelo, tentativas };
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      tentativas.push({ modelo, erro: erro.slice(0, 300), ms: Date.now() - t0 });
      aoVivo.falhou?.(modelo, erro.slice(0, 300));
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
      const txt = await perguntarUm(env, modelo, { instrucoes: 'Responda só com JSON.', texto: 'Responda exatamente {"ok": true}' }, undefined, TESTE);
      extrairJson(txt);
      foraDaConta.delete(modelo);
      return { modelo, ok: true, ms: Date.now() - t0, erro: null };
    } catch (e) {
      return { modelo, ok: false, ms: Date.now() - t0, erro: e instanceof Error ? e.message.slice(0, 200) : String(e) };
    }
  }));
}
