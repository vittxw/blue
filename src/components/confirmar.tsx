// Janela de confirmação/pergunta (no lugar do confirm()/prompt() do navegador).
import { useEffect, useRef, useState } from 'react';
import { Botao, Entrada } from './ui';

type Pedido = { titulo: string; texto?: string; ok?: string; cancelar?: string; perigo?: boolean; campo?: { rotulo: string; tipo?: string; minimo?: number }; resolver: (v: string | null) => void };
let abrir: ((p: Pedido) => void) | null = null;

export function confirmar(o: Omit<Pedido, 'resolver' | 'campo'>): Promise<boolean> {
  return new Promise((resolver) => abrir ? abrir({ ...o, resolver: (v) => resolver(v !== null) }) : resolver(window.confirm(`${o.titulo}\n\n${o.texto || ''}`)));
}
export function perguntar(o: Omit<Pedido, 'resolver'> & { campo: NonNullable<Pedido['campo']> }): Promise<string | null> {
  return new Promise((resolver) => abrir ? abrir({ ...o, resolver }) : resolver(window.prompt(o.titulo)));
}

export function Confirmacoes() {
  const [p, setP] = useState<Pedido | null>(null);
  const [valor, setValor] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { abrir = (x) => { setValor(''); setP(x); }; return () => { abrir = null; }; }, []);
  useEffect(() => { if (p) ref.current?.showModal(); else ref.current?.close(); }, [p]);
  const fechar = (v: string | null) => { p?.resolver(v); setP(null); };
  const invalido = !!p?.campo && valor.length < (p.campo.minimo ?? 1);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); fechar(null); }}
      className="m-auto w-[min(92vw,440px)] rounded-2xl border border-[var(--linha)] bg-[var(--elevado)] p-0 text-tinta shadow-lg shadow-black/[0.08] backdrop:bg-black/30 backdrop:backdrop-blur-[2px]">
      {p && (
        <form method="dialog" className="p-5" onSubmit={(e) => { e.preventDefault(); if (!invalido) fechar(p.campo ? valor : ''); }}>
          <h2 className="text-base font-medium">{p.titulo}</h2>
          {p.texto && <p className="mt-2 text-sm leading-6 whitespace-pre-line text-slate-600">{p.texto}</p>}
          {p.campo && (
            <label className="mt-4 flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-600">{p.campo.rotulo}</span>
              <Entrada autoFocus type={p.campo.tipo || 'text'} value={valor} onChange={(e) => setValor(e.target.value)} />
              {p.campo.minimo && <span className="text-xs text-slate-500">Pelo menos {p.campo.minimo} caracteres</span>}
            </label>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Botao onClick={() => fechar(null)}>{p.cancelar || 'Cancelar'}</Botao>
            <Botao type="submit" variante={p.perigo ? 'perigo' : 'primario'} disabled={invalido} autoFocus={!p.campo}>{p.ok || 'Confirmar'}</Botao>
          </div>
        </form>
      )}
    </dialog>
  );
}
