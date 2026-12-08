// Tema claro/escuro: a escolha fica no navegador; sem escolha, segue o computador.
// O index.html aplica a classe antes da página desenhar, para não piscar.
import { useSyncExternalStore } from 'react';

export type Tema = 'claro' | 'escuro';
const avisar = new Set<() => void>();
const atual = (): Tema => (document.documentElement.classList.contains('escuro') ? 'escuro' : 'claro');

export function trocarTema() {
  const novo: Tema = atual() === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.classList.toggle('escuro', novo === 'escuro');
  localStorage.setItem('tema', novo);
  avisar.forEach((f) => f());
}

export function useTema() {
  return useSyncExternalStore((f) => { avisar.add(f); return () => avisar.delete(f); }, atual);
}
