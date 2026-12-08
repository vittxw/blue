// Chamadas à API do próprio site. Erros viram ErroApi com a mensagem do servidor.
export class ErroApi extends Error {
  constructor(public status: number, mensagem: string, public dados: Record<string, unknown> = {}) { super(mensagem); }
}

export async function api<T = unknown>(url: string, opts: { method?: string; corpo?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: opts.method || (opts.corpo !== undefined || opts.form ? 'POST' : 'GET'),
      credentials: 'same-origin',
      headers: opts.corpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.form ?? (opts.corpo !== undefined ? JSON.stringify(opts.corpo) : undefined),
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet e tente de novo.');
  }
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.status === 401 && !url.startsWith('/api/auth/entrar')) {
    if (location.pathname !== '/entrar') location.assign(`/entrar?voltar=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ErroApi(401, String(j.erro || 'Sessão expirada.'), j);
  }
  if (r.status === 403 && j.trocarSenha && location.pathname !== '/trocar-senha') {
    location.assign('/trocar-senha');
  }
  if (!r.ok) throw new ErroApi(r.status, String(j.erro || `Erro ${r.status}`), j);
  return j as T;
}

export const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Resposta ao vivo: uma linha JSON por evento (ex.: importar PDFs com ?aoVivo=1).
// Erro antes de começar (400, 401, 429…) chega como resposta normal e vira ErroApi, como em api().
export async function apiAoVivo<E>(url: string, form: FormData, aoEvento: (e: E) => void): Promise<void> {
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', credentials: 'same-origin', body: form });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet e tente de novo.');
  }
  if (!r.ok || !r.body || !/ndjson/.test(r.headers.get('content-type') || '')) {
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.status === 401 && location.pathname !== '/entrar') location.assign(`/entrar?voltar=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ErroApi(r.status, String(j.erro || `Erro ${r.status}`), j);
  }
  const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  try {
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      resto += value;
      const linhas = resto.split('\n');
      resto = linhas.pop() ?? '';
      for (const l of linhas) if (l.trim()) aoEvento(JSON.parse(l) as E);
    }
  } catch (e) {
    if (e instanceof SyntaxError) throw new ErroApi(500, 'Resposta do servidor veio quebrada.');
    throw new ErroApi(0, 'A conexão caiu no meio da leitura. Os pedidos que já tinham sido salvos aparecem na lista.');
  }
  if (resto.trim()) aoEvento(JSON.parse(resto) as E);
}
