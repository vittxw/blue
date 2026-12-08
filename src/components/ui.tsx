// Peças pequenas reaproveitadas em todas as telas.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ROTULO, type StatusCasamento } from '../../shared/tipos';
import { api, mensagem } from '../lib/api';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variante = 'primario' | 'secundario' | 'link' | 'perigo';
const VAR: Record<Variante, string> = {
  primario: 'bg-marca-600 text-white hover:bg-marca-700 shadow-sm',
  secundario: 'bg-white/90 text-tinta border border-slate-300/80 hover:bg-white hover:border-slate-400',
  link: 'text-marca-600 hover:text-marca-700 hover:underline px-0! py-0! h-auto!',
  perigo: 'bg-white text-red-700 border border-red-200 hover:bg-red-50',
};
export function Botao({ variante = 'secundario', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante }) {
  return <button type="button" {...p} className={cx('inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50', VAR[variante], className)} />;
}

export const classeCampo = 'h-9 w-full rounded-lg border border-slate-300/80 bg-white/95 px-2.5 text-sm text-tinta outline-none transition placeholder:text-slate-400 focus:border-marca-500 focus:ring-2 focus:ring-marca-200 disabled:bg-slate-100 disabled:text-slate-500';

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
  memoria: 'bg-sky-100 text-sky-800',
  codigo: 'bg-emerald-100 text-emerald-800',
  nome: 'bg-emerald-100 text-emerald-800',
  manual: 'bg-marca-100 text-marca-700',
  documento: 'bg-emerald-100 text-emerald-800',
  sugestao: 'bg-amber-100 text-amber-800',
  nao_encontrado: 'bg-red-100 text-red-800',
};
export function Etiqueta({ status, children, title }: { status?: StatusCasamento; children?: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium', status ? COR_STATUS[status] : 'bg-slate-100 text-slate-700')}>{children ?? (status ? ROTULO[status] : '')}</span>;
}

type TipoSelo = 'ok' | 'atencao' | 'ruim' | 'neutro';
const COR_SELO: Record<TipoSelo, string> = {
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  atencao: 'bg-amber-50 text-amber-800 ring-amber-200',
  ruim: 'bg-red-50 text-red-700 ring-red-200',
  neutro: 'bg-slate-50 text-slate-600 ring-slate-200',
};
export function Selo({ tipo = 'neutro', children }: { tipo?: TipoSelo; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', COR_SELO[tipo])}>{children}</span>;
}

type TipoAviso = 'info' | 'alerta' | 'erro' | 'sucesso';
const COR_AVISO: Record<TipoAviso, string> = {
  info: 'border-slate-200 bg-white/90 text-slate-700',
  alerta: 'border-amber-200 bg-amber-50/95 text-amber-900',
  erro: 'border-red-200 bg-red-50/95 text-red-800',
  sucesso: 'border-emerald-200 bg-emerald-50/95 text-emerald-900',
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
  return <section className={cx('vidro rounded-2xl p-5', className)}>{children}</section>;
}

export function Titulo({ titulo, descricao, acoes }: { titulo: string; descricao?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-tinta">{titulo}</h1>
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
      className={cx('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition',
        arrastando ? 'border-marca-500 bg-marca-50/95' : 'border-marca-200 bg-white/75 hover:border-marca-400 hover:bg-white/90',
        desativado && 'pointer-events-none opacity-60')}
    >
      <input type="file" hidden accept={aceita} multiple={multiplo} disabled={desativado}
        onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) aoEscolher(f); }} />
      <strong className="text-[15px] text-tinta">{titulo}</strong>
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
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-[13px] shadow-lg">
          {erro ? <div className="px-3 py-2 text-red-700">{erro}</div>
            : !lista!.length ? <div className="px-3 py-2 text-slate-500">Nada encontrado no Conta Azul</div>
              : lista!.map((x) => (
                <div key={x.id} onMouseDown={(e) => { e.preventDefault(); aoEscolher(x); setQ(''); setAberto(false); }}
                  className="cursor-pointer px-3 py-1.5 hover:bg-marca-50">{mostrar(x)}</div>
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
          className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-left text-xs text-amber-900 hover:border-amber-400 hover:bg-amber-100">{c.nome}</button>
      ))}
    </div>
  );
}

export { cx };
