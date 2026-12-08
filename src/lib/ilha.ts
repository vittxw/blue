// Ilha de status do topo: mostra o que está rodando agora (importando, criando orçamento...)
// e funciona como central de avisos (o que você fez, o que outras pessoas fizeram, Conta Azul caindo).
import { useSyncExternalStore } from 'react';
import type { EstadoIlha } from '../designs/status-island';

export type Tom = 'ok' | 'erro' | 'info';
export type Aviso = { id: string; tom: Tom; texto: string; detalhe?: string; para?: string; em: number; lido: boolean };
type Estado = { estado: EstadoIlha; texto: string; tom: Tom; tempo: number; avisos: Aviso[] };

const GUARDA = 'avisos-ilha';
const MAX = 30;
const lerGuardados = (): Aviso[] => {
  try { const a = JSON.parse(localStorage.getItem(GUARDA) || '[]'); return Array.isArray(a) ? a.slice(0, MAX) : []; } catch { return []; }
};

let atual: Estado = { estado: 'rest', texto: '', tom: 'ok', tempo: 2600, avisos: lerGuardados() };
let ocupados = 0;
let mostrando = false;
const fila: Aviso[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
const ouvintes = new Set<() => void>();
const mudar = (n: Partial<Estado>) => {
  atual = { ...atual, ...n };
  if (n.avisos) try { localStorage.setItem(GUARDA, JSON.stringify(n.avisos)); } catch { /* sem espaço: segue só na memória */ }
  ouvintes.forEach((f) => f());
};

// mostra os avisos da fila um de cada vez (só quando nada está rodando)
function proximo() {
  if (ocupados > 0) return;
  const a = fila.shift();
  if (!a) { mostrando = false; mudar({ estado: 'rest' }); return; }
  mostrando = true;
  mudar({ estado: 'done', texto: a.texto, tom: a.tom });
  clearTimeout(timer);
  timer = setTimeout(proximo, a.tom === 'erro' ? 6000 : 4000);
}

/** Registra um aviso: aparece na ilha, fica na lista e, com a aba escondida, vira notificação do computador. */
export function avisar(a: { tom?: Tom; texto: string; detalhe?: string; para?: string }) {
  const novo: Aviso = { id: crypto.randomUUID(), tom: a.tom ?? 'info', texto: a.texto, detalhe: a.detalhe, para: a.para, em: Date.now(), lido: false };
  mudar({ avisos: [novo, ...atual.avisos].slice(0, MAX) });
  fila.push(novo);
  if (!mostrando) proximo();
  if (typeof document !== 'undefined' && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(novo.texto, { body: novo.detalhe, icon: '/marcas/logo-congelart-clara.png', tag: novo.id }); } catch { /* alguns celulares só aceitam via service worker */ }
  }
}

export const marcarLidos = () => { if (atual.avisos.some((a) => !a.lido)) mudar({ avisos: atual.avisos.map((a) => ({ ...a, lido: true })) }); };
export const limparAvisos = () => mudar({ avisos: [] });

type Fim = { texto: string; detalhe?: string; para?: string };
/** Mostra "ocupado" na ilha enquanto a tarefa roda; no fim vira aviso de pronto (ou de erro). */
export async function naIlha<T>(texto: string, tarefa: () => Promise<T>, op: {
  pronto?: (r: T) => Fim | string | null;
  erro?: (e: unknown) => Fim | null;
  tempo?: number;
} = {}): Promise<T> {
  clearTimeout(timer);
  ocupados++;
  mudar({ estado: 'busy', texto, tempo: op.tempo ?? 2600 });
  const terminar = () => { if (--ocupados === 0) { mostrando = false; proximo(); } };
  try {
    const r = await tarefa();
    const fim = op.pronto?.(r);
    if (fim) avisarSemMostrar({ tom: 'ok', ...(typeof fim === 'string' ? { texto: fim } : fim) });
    terminar();
    return r;
  } catch (e) {
    const fim = op.erro?.(e);
    if (fim) avisarSemMostrar({ tom: 'erro', ...fim });
    terminar();
    throw e;
  }
}
// durante uma tarefa o aviso só entra na fila; ele aparece quando a tarefa termina
function avisarSemMostrar(a: { tom: Tom } & Fim) {
  mostrando = true;
  avisar(a);
}

// o que esta tela mesma fez (para não avisar duas vezes quando a atualização automática trouxer de volta)
const meus = new Set<string>();
export const foiMeu = (chave: string) => meus.has(chave);
export const marcarMeu = (chave: string) => { meus.add(chave); };

export const useIlha = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => atual);
