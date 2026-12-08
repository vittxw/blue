// Peças pequenas reaproveitadas em todas as telas.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ROTULO, type StatusCasamento } from '../../shared/tipos';
import { api, mensagem } from '../lib/api';
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variante = 'primario' | 'secundario' | 'link' | 'perigo';
// estilos .botao em src/index.css
const VAR: Record<Variante, string> = {
  primario: 'botao botao-primario',
  secundario: 'botao',
  perigo: 'botao botao-perigo',
  link: 'inline-flex items-center gap-2 text-gelo hover:text-tinta hover:underline',
};
export function Botao({ variante = 'secundario', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante }) {
  return <button type="button" {...p}
    className={cx(VAR[variante], 'justify-center text-sm whitespace-nowrap disabled:pointer-events-none disabled:opacity-50', className)} />;
}

export const classeCampo = 'h-9 w-full rounded-lg border border-white/10 bg-[var(--elevado)] px-2.5 text-sm text-tinta outline-none transition-colors placeholder:text-slate-500 hover:border-white/20 focus:border-gelo focus:ring-2 focus:ring-gelo/25 disabled:cursor-not-allowed disabled:opacity-55 [&>option]:bg-[var(--elevado)]';

export function Rotulo({ titulo, children, className }: { titulo: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1', className)}>
      <span className="text-xs font-medium text-slate-600">{titulo}</span>
      {children}
    </label>
  );
}

export function Entrada({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(classeCampo, className)} />;
}

// número que aceita digitação parcial ("1," "", "0.") sem pular o cursor
export function EntradaNumero({ valor, aoMudar, className, vazio = false, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { valor: number | ''; aoMudar: (n: number | '') => void; vazio?: boolean }) {
  const [txt, setTxt] = useState(String(valor));
  useEffect(() => {
    setTxt((t) => ((t === '' && valor === '') || Number(t) === valor ? t : String(valor)));
  }, [valor]);
  return (
    <input
      type="number" inputMode="decimal" step="any" {...p} value={txt}
      onChange={(e) => { setTxt(e.target.value); aoMudar(e.target.value === '' ? (vazio ? '' : 0) : Number(e.target.value)); }}
      className={cx(classeCampo, 'text-right tabular-nums', className)}
    />
  );
}

export function Selecao({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(classeCampo, 'pr-8', className)} />;
}

// checkbox com o estado "alguns marcados"
export function Caixinha({ marcado, parcial, aoMudar, ...p }: { marcado: boolean; parcial?: boolean; aoMudar: (v: boolean) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'checked'>) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!parcial && !marcado; }, [parcial, marcado]);
  return <input ref={ref} type="checkbox" {...p} checked={marcado} onChange={(e) => aoMudar(e.target.checked)} className="size-4 cursor-pointer accent-marca-600 disabled:cursor-not-allowed" />;
}

const COR_STATUS: Record<StatusCasamento, string> = {
  memoria: 'bg-gelo/10 text-gelo ring-gelo/20',
  codigo: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/25',
  nome: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/25',
  manual: 'bg-white/5 text-slate-700 ring-white/10',
  documento: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/25',
  sugestao: 'bg-sol/15 text-amber-200 ring-sol/30',
  nao_encontrado: 'bg-red-400/15 text-red-200 ring-red-300/25',
};
export function Etiqueta({ status, children, title }: { status?: StatusCasamento; children?: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', status ? COR_STATUS[status] : 'bg-white/10 text-white/80 ring-white/15')}>{children ?? (status ? ROTULO[status] : '')}</span>;
}

type TipoSelo = 'ok' | 'atencao' | 'ruim' | 'neutro';
const COR_SELO: Record<TipoSelo, string> = {
  ok: 'bg-emerald-400/15 text-emerald-200 ring-emerald-300/30',
  atencao: 'bg-sol/15 text-amber-200 ring-sol/35',
  ruim: 'bg-red-400/15 text-red-200 ring-red-300/30',
  neutro: 'bg-white/10 text-white/80 ring-white/20',
};
export function Selo({ tipo = 'neutro', children }: { tipo?: TipoSelo; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', COR_SELO[tipo])}>{children}</span>;
}

type TipoAviso = 'info' | 'alerta' | 'erro' | 'sucesso';
const COR_AVISO: Record<TipoAviso, string> = {
  info: 'border-white/15 bg-white/[0.07] text-slate-700',
  alerta: 'border-sol/35 bg-sol/[0.12] text-amber-100',
  erro: 'border-red-300/35 bg-red-500/[0.14] text-red-100',
  sucesso: 'border-emerald-300/35 bg-emerald-400/[0.12] text-emerald-100',
};
export function Aviso({ tipo = 'info', children, className }: { tipo?: TipoAviso; children: ReactNode; className?: string }) {
  return <div role={tipo === 'erro' ? 'alert' : undefined} className={cx('rounded-xl border px-4 py-3 text-sm leading-6 whitespace-pre-line', COR_AVISO[tipo], className)}>{children}</div>;
}

export function Giro({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} />;
}

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return <div className="flex items-center gap-2 p-6 text-sm text-slate-600"><Giro /> {texto}</div>;
}

export function Cartao({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('superficie rounded-xl p-5', className)}>{children}</section>;
}

export function Titulo({ titulo, descricao, acoes }: { titulo: string; descricao?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-medium text-tinta sm:text-2xl">{titulo}</h1>
        {descricao && <p className="mt-1 text-sm text-slate-600">{descricao}</p>}
      </div>
      {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

// área para arrastar arquivos ou clicar
export function ZonaArquivo({ aceita, multiplo, titulo, detalhe, aoEscolher, desativado }: { aceita: string; multiplo?: boolean; titulo: string; detalhe: string; aoEscolher: (f: File[]) => void; desativado?: boolean }) {
  const [arrastando, setArrastando] = useState(false);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e) => { e.preventDefault(); setArrastando(false); if (!desativado) aoEscolher([...e.dataTransfer.files]); }}
      className={cx('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-4 py-8 text-center transition-colors sm:px-6',
        arrastando ? 'border-gelo bg-gelo/5' : 'border-white/15 bg-[var(--cartao)] hover:border-white/30 hover:bg-white/[0.03]',
        desativado && 'pointer-events-none opacity-60')}
    >
      <input type="file" hidden accept={aceita} multiple={multiplo} disabled={desativado}
        onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) aoEscolher(f); }} />
      <strong className="text-[15px] font-medium text-tinta">{titulo}</strong>
      <span className="text-sm text-slate-600">{detalhe}</span>
    </label>
  );
}

// busca no Conta Azul (produtos ou clientes) com lista que abre embaixo
export function BuscaContaAzul<T extends { id: string }>({ url, placeholder, mostrar, aoEscolher, desativado }: { url: string; placeholder: string; mostrar: (x: T) => ReactNode; aoEscolher: (x: T) => void; desativado?: boolean }) {
  const [q, setQ] = useState('');
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<T[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setLista(null); setErro(null); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api<T[]>(`${url}?q=${encodeURIComponent(t)}`, { signal: ctrl.signal })
        .then((l) => { setLista(l); setErro(null); setAberto(true); })
        .catch((e) => { if ((e as Error).name !== 'AbortError') { setErro(mensagem(e)); setAberto(true); } });
    }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [q, url]);
  return (
    <div className="relative mt-1">
      <input type="search" value={q} placeholder={placeholder} disabled={desativado}
        onChange={(e) => setQ(e.target.value)} onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)}
        className={cx(classeCampo, 'h-8 text-[13px]')} />
      {aberto && (erro || lista) && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border border-white/10 bg-[var(--elevado)] py-1 text-[13px] text-tinta shadow-lg">
          {erro ? <div className="px-3 py-2 text-red-300">{erro}</div>
            : !lista!.length ? <div className="px-3 py-2 text-slate-500">Nada encontrado no Conta Azul</div>
              : lista!.map((x) => (
                <div key={x.id} onMouseDown={(e) => { e.preventDefault(); aoEscolher(x); setQ(''); setAberto(false); }}
                  className="cursor-pointer px-3 py-1.5 hover:bg-white/[0.06]">{mostrar(x)}</div>
              ))}
        </div>
      )}
    </div>
  );
}

export function Sugestoes<T extends { id: string; nome: string }>({ lista, aoEscolher, titulo }: { lista: T[]; aoEscolher: (x: T) => void; titulo?: (x: T) => string }) {
  if (!lista.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {lista.map((c) => (
        <button key={c.id} type="button" title={titulo?.(c)} onClick={() => aoEscolher(c)}
          className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-left text-xs text-slate-700 transition-colors hover:border-gelo/50 hover:text-tinta">{c.nome}</button>
      ))}
    </div>
  );
}

export { cx };
