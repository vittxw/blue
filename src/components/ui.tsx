// Peças pequenas reaproveitadas em todas as telas.
import { Moon, Sun, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ROTULO, type StatusCasamento } from '../../shared/tipos';
import { api, mensagem } from '../lib/api';
import { trocarTema, useTema } from '../lib/tema';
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

export const classeCampo = 'h-9 w-full rounded-lg border border-tinta/10 bg-[var(--elevado)] px-2.5 text-sm text-tinta shadow-[var(--sombra)] outline-none transition-colors placeholder:text-slate-400 hover:border-tinta/25 focus:border-gelo focus:ring-2 focus:ring-gelo/25 disabled:cursor-not-allowed disabled:opacity-55 [&>option]:bg-[var(--elevado)]';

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
  codigo: 'bg-emerald-400/15 text-emerald-700 ring-emerald-600/25',
  nome: 'bg-emerald-400/15 text-emerald-700 ring-emerald-600/25',
  manual: 'bg-tinta/5 text-slate-700 ring-tinta/10',
  documento: 'bg-emerald-400/15 text-emerald-700 ring-emerald-600/25',
  sugestao: 'bg-sol/15 text-amber-700 ring-sol/30',
  nao_encontrado: 'bg-red-400/15 text-red-700 ring-red-600/25',
};
export function Etiqueta({ status, children, title }: { status?: StatusCasamento; children?: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', status ? COR_STATUS[status] : 'bg-tinta/10 text-slate-600 ring-tinta/15')}>{children ?? (status ? ROTULO[status] : '')}</span>;
}

type TipoSelo = 'ok' | 'atencao' | 'ruim' | 'neutro';
const COR_SELO: Record<TipoSelo, string> = {
  ok: 'bg-emerald-400/15 text-emerald-700 ring-emerald-600/30',
  atencao: 'bg-sol/15 text-amber-700 ring-sol/35',
  ruim: 'bg-red-400/15 text-red-700 ring-red-600/30',
  neutro: 'bg-tinta/10 text-slate-600 ring-tinta/20',
};
export function Selo({ tipo = 'neutro', children }: { tipo?: TipoSelo; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', COR_SELO[tipo])}>{children}</span>;
}

type TipoAviso = 'info' | 'alerta' | 'erro' | 'sucesso';
const COR_AVISO: Record<TipoAviso, string> = {
  info: 'border-marca-500/20 bg-[#f3f6ff] text-slate-700 dark:bg-[#121a2e]',
  alerta: 'border-sol/35 bg-[#fdf8ea] text-amber-800 dark:bg-[#221c0c]',
  erro: 'border-red-600/35 bg-[#fdf2f2] text-red-700 dark:bg-[#2a1416]',
  sucesso: 'border-emerald-600/35 bg-[#eefaf3] text-emerald-800 dark:bg-[#0f2219]',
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

// ---------- skeletons: o formato do que vai aparecer, enquanto carrega ----------
export function Esqueleto({ className }: { className?: string }) {
  return <span aria-hidden className={cx('esqueleto block h-3', className)} />;
}
// envolve os skeletons: anuncia "carregando" para leitor de tela e some com o resto da página
function Carregando_({ rotulo, children, className }: { rotulo: string; children: ReactNode; className?: string }) {
  return <div role="status" aria-label={rotulo} className={className}>{children}<span className="sr-only">{rotulo}</span></div>;
}
const larguras = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-2/5'];
export function EsqueletoLinhas({ n = 3, className }: { n?: number; className?: string }) {
  return (
    <Carregando_ rotulo="Carregando…" className={cx('space-y-2.5', className)}>
      {Array.from({ length: n }, (_, k) => <Esqueleto key={k} className={larguras[k % larguras.length]} />)}
    </Carregando_>
  );
}
export function EsqueletoTabela({ linhas = 6, colunas = 5, rotulo = 'Carregando a lista…' }: { linhas?: number; colunas?: number; rotulo?: string }) {
  return (
    <Carregando_ rotulo={rotulo} className="superficie overflow-hidden rounded-xl">
      <div className="flex gap-4 border-b border-slate-200 px-4 py-3">
        {Array.from({ length: colunas }, (_, c) => <Esqueleto key={c} className="h-2.5 flex-1 opacity-60" />)}
      </div>
      {Array.from({ length: linhas }, (_, l) => (
        <div key={l} className="flex gap-4 border-b border-slate-100 px-4 py-3.5 last:border-0">
          {Array.from({ length: colunas }, (_, c) => <Esqueleto key={c} className={cx('flex-1', (l + c) % 3 === 0 && 'max-w-[45%]')} />)}
        </div>
      ))}
    </Carregando_>
  );
}
// cartão de pedido: topo (nº, arquivo, selo), campos do cliente e algumas linhas de itens
export function EsqueletoPedidos({ n = 2 }: { n?: number }) {
  return (
    <Carregando_ rotulo="Carregando os pedidos…" className="space-y-4">
      {Array.from({ length: n }, (_, k) => (
        <div key={k} className="superficie rounded-xl p-5">
          <div className="flex items-center gap-3">
            <Esqueleto className="h-8 w-32" /><Esqueleto className="w-40" /><Esqueleto className="ml-auto h-6 w-28 rounded-full" />
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((c) => <div key={c} className={cx('space-y-2', c === 0 && 'sm:col-span-1')}><Esqueleto className="h-2.5 w-20 opacity-60" /><Esqueleto className="h-9 w-full" /></div>)}
          </div>
          <div className="mt-5 space-y-3">
            {[0, 1, 2].map((l) => <div key={l} className="flex gap-4"><Esqueleto className="w-4" /><Esqueleto className="w-14" /><Esqueleto className="flex-1" /><Esqueleto className="w-1/4" /><Esqueleto className="w-16" /></div>)}
          </div>
          <div className="mt-5 flex justify-end gap-2"><Esqueleto className="h-9 w-40" /><Esqueleto className="h-9 w-36" /></div>
        </div>
      ))}
    </Carregando_>
  );
}
export function EsqueletoFormulario({ campos = 4 }: { campos?: number }) {
  return (
    <Carregando_ rotulo="Carregando…" className="superficie space-y-5 rounded-xl p-5">
      {Array.from({ length: campos }, (_, k) => <div key={k} className="space-y-2"><Esqueleto className="h-2.5 w-32 opacity-60" /><Esqueleto className="h-9 w-full max-w-md" /></div>)}
      <Esqueleto className="h-9 w-28" />
    </Carregando_>
  );
}
export function EsqueletoCartoes({ n = 3, className }: { n?: number; className?: string }) {
  return (
    <Carregando_ rotulo="Carregando…" className={cx('grid gap-4', className)}>
      {Array.from({ length: n }, (_, k) => <div key={k} className="superficie space-y-3 rounded-xl p-5"><Esqueleto className="h-2.5 w-24 opacity-60" /><Esqueleto className="h-7 w-16" /><Esqueleto className="h-2.5 w-20" /></div>)}
    </Carregando_>
  );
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
export function ZonaArquivo({ aceita, multiplo, titulo, detalhe, aoEscolher, desativado, compacto }: { aceita: string; multiplo?: boolean; titulo: string; detalhe: string; aoEscolher: (f: File[]) => void; desativado?: boolean; compacto?: boolean }) {
  const [arrastando, setArrastando] = useState(false);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e) => { e.preventDefault(); setArrastando(false); if (!desativado) aoEscolher([...e.dataTransfer.files]); }}
      className={cx('group flex cursor-pointer rounded-xl border border-dashed transition-[border-color,background-color,box-shadow] duration-200',
        compacto ? 'flex-row items-center gap-3 px-4 py-3 text-left' : 'flex-col items-center justify-center gap-1 px-4 py-8 text-center sm:px-6',
        arrastando ? 'border-gelo bg-gelo/5 shadow-[0_0_0_4px_rgb(47_107_255/0.08)]' : 'border-marca-500/25 bg-[var(--cartao)] hover:border-marca-500/60 hover:bg-marca-500/[0.03]',
        desativado && 'pointer-events-none opacity-60')}
    >
      <input type="file" hidden accept={aceita} multiple={multiplo} disabled={desativado}
        onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) aoEscolher(f); }} />
      <span className={cx('grid shrink-0 place-items-center rounded-full ring-1 transition-colors', compacto ? 'size-9' : 'mb-2 size-10', arrastando ? 'bg-marca-500 text-white ring-marca-500' : 'bg-marca-500/[0.08] text-gelo ring-marca-500/15 group-hover:bg-marca-500 group-hover:text-white')}>
        <Upload data-anima="pula" className="icone-vivo size-[18px]" strokeWidth={1.75} />
      </span>
      <span className={cx('flex min-w-0 flex-col', !compacto && 'items-center gap-1')}>
        <strong className={cx('font-medium text-tinta', compacto ? 'text-sm' : 'text-[15px]')}>{titulo}</strong>
        <span className={cx('text-slate-600', compacto ? 'truncate text-xs' : 'text-sm')}>{detalhe}</span>
      </span>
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
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border border-tinta/10 bg-[var(--elevado)] py-1 text-[13px] text-tinta shadow-lg">
          {erro ? <div className="px-3 py-2 text-red-700">{erro}</div>
            : !lista!.length ? <div className="px-3 py-2 text-slate-500">Nada encontrado no Conta Azul</div>
              : lista!.map((x) => (
                <div key={x.id} onMouseDown={(e) => { e.preventDefault(); aoEscolher(x); setQ(''); setAberto(false); }}
                  className="cursor-pointer px-3 py-1.5 hover:bg-marca-500/[0.06]">{mostrar(x)}</div>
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
          className="rounded-md border border-tinta/10 bg-tinta/5 px-2 py-0.5 text-left text-xs text-slate-700 transition-colors hover:border-gelo/50 hover:bg-marca-500/[0.05] hover:text-gelo">{c.nome}</button>
      ))}
    </div>
  );
}

// sol/lua: troca entre claro e escuro
export function BotaoTema({ className }: { className?: string }) {
  const escuro = useTema() === 'escuro';
  const Icone = escuro ? Sun : Moon;
  return (
    <button type="button" onClick={trocarTema} aria-label={escuro ? 'Usar tema claro' : 'Usar tema escuro'} title={escuro ? 'Tema claro' : 'Tema escuro'}
      className={cx('group grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-tinta/[0.06] hover:text-gelo', className)}>
      <Icone key={String(escuro)} data-anima="gira" className="icone-vivo tema-entra size-4" strokeWidth={1.75} />
    </button>
  );
}

export { cx };
