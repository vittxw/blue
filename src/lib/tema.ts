// Tema claro/escuro. O escuro é o padrão; a escolha fica salva no navegador.
// O index.html aplica a classe antes da página desenhar, para não piscar.
// Ao trocar, o tema novo se espalha num círculo a partir do botão (View Transitions; sem suporte, troca direto).
import { useSyncExternalStore, type MouseEvent } from 'react';

export type Tema = 'claro' | 'escuro';
const avisar = new Set<() => void>();
const atual = (): Tema => (document.documentElement.classList.contains('escuro') ? 'escuro' : 'claro');

function aplicar(novo: Tema) {
  document.documentElement.classList.toggle('escuro', novo === 'escuro');
  localStorage.setItem('tema', novo);
  avisar.forEach((f) => f());
}

export function trocarTema(e?: MouseEvent) {
  const novo: Tema = atual() === 'escuro' ? 'claro' : 'escuro';
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || quieto) return aplicar(novo);
  // centro do círculo: o botão clicado (ou o canto de cima, pelo teclado)
  const r = (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : 40, y = r ? r.top + r.height / 2 : 40;
  const raio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(() => aplicar(novo));
  t.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${raio}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
}

export function useTema() {
  return useSyncExternalStore((f) => { avisar.add(f); return () => avisar.delete(f); }, atual);
}
