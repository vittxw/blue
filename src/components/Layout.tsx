// Estrutura das telas internas: onda de fundo + navegação à esquerda (vidro claro sobre a onda).
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity, Boxes, ChevronsUpDown, FileText, History, House, KeyRound, LogOut, Menu, Plug, Search, Settings, UserRound, Users, X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { completo, pendencias } from '../../shared/regras';
import { DitherWave } from '../designs/dither-wave';
import { ErrorCard } from '../designs/error-pages';
import { api, ErroApi, mensagem } from '../lib/api';
import { useEu, usePedidos, useStatusCA } from '../lib/consultas';
import { Carregando, cx } from './ui';

type Item = { para: string; rotulo: string; icone: LucideIcon; admin?: boolean };
const OPERACAO: Item[] = [
  { para: '/', rotulo: 'Início', icone: House },
  { para: '/pedidos', rotulo: 'Pedidos', icone: FileText },
  { para: '/historico', rotulo: 'Histórico', icone: History },
  { para: '/estoque', rotulo: 'Estoque', icone: Boxes },
];
const ADMINISTRACAO: Item[] = [
  { para: '/conta-azul', rotulo: 'Conta Azul', icone: Plug },
  { para: '/usuarios', rotulo: 'Usuários', icone: Users, admin: true },
  { para: '/configuracoes', rotulo: 'Configurações', icone: Settings },
  { para: '/atividade', rotulo: 'Atividade', icone: Activity, admin: true },
];

export function FundoOnda() {
  return <div className="fundo-onda"><DitherWave /></div>;
}

export function Layout() {
  const eu = useEu();
  const [menuAberto, setMenuAberto] = useState(false);
  const local = useLocation();
  useEffect(() => setMenuAberto(false), [local.pathname]);

  if (eu.error && !(eu.error instanceof ErroApi && eu.error.status === 401)) {
    return (
      <><FundoOnda />
        <div className="relative z-10 flex min-h-screen items-center justify-center p-4">
          <ErrorCard code={eu.error instanceof ErroApi && eu.error.status ? String(eu.error.status) : '500'} title="O servidor não respondeu" text={mensagem(eu.error)}
            actions={[{ label: 'Tentar de novo', href: '#', onClick: () => location.reload() }]} />
        </div>
      </>
    );
  }
  if (!eu.data) return <><FundoOnda /><div className="relative z-10"><Carregando /></div></>;
  return (
    <>
      <FundoOnda />
      <div className="relative z-10 min-h-screen lg:pl-[272px]">
        {/* topo no celular */}
        <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-white/60 bg-white/70 px-4 py-2.5 backdrop-blur lg:hidden">
          <button type="button" aria-label="Abrir menu" onClick={() => setMenuAberto(true)} className="rounded-lg p-1.5 text-tinta hover:bg-white"><Menu className="size-5" /></button>
          <img src="/marcas/logo-congelart.png" alt="" className="h-7 w-auto" />
          <span className="text-sm font-semibold text-tinta">Pedidos · Conta Azul</span>
        </div>
        {menuAberto && <div className="fixed inset-0 z-40 bg-tinta/30 backdrop-blur-[2px] lg:hidden" onClick={() => setMenuAberto(false)} />}
        <aside className={cx('fixed inset-y-0 left-0 z-50 w-[272px] p-3 transition-transform lg:translate-x-0', menuAberto ? 'translate-x-0' : '-translate-x-full')}>
          <Navegacao fechar={() => setMenuAberto(false)} />
        </aside>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </>
  );
}

function Navegacao({ fechar }: { fechar: () => void }) {
  const eu = useEu().data!;
  const pedidos = usePedidos();
  const status = useStatusCA();
  const admin = eu.papel === 'admin';
  const comPendencia = (pedidos.data || []).filter((p) => !completo(p.dados) && pendencias(p.dados).length).length;
  const abertos = (pedidos.data || []).filter((p) => !completo(p.dados)).length;
  const selo: Record<string, ReactNode> = {
    '/pedidos': abertos ? <span title={`${abertos} pedido(s) em aberto · ${comPendencia} com pendência`} className={cx('ml-auto rounded-md px-1.5 py-px text-[11px] font-semibold tabular-nums', comPendencia ? 'bg-sol/25 text-amber-900' : 'bg-marca-100 text-marca-700')}>{abertos}</span> : null,
  };

  return (
    <nav className="flex h-full flex-col rounded-2xl border border-white/70 bg-white/72 p-3 shadow-[0_8px_30px_-12px_rgb(15_27_45/0.25)] backdrop-blur-xl">
      <div className="flex items-center gap-1">
        <MenuMarca />
        <button type="button" onClick={fechar} aria-label="Fechar menu" className="rounded-lg p-1.5 text-slate-500 hover:bg-white lg:hidden"><X className="size-4" /></button>
      </div>
      <BuscaRapida />

      <Secao titulo="Operação">
        {OPERACAO.map((i) => <Link key={i.para} item={i} selo={selo[i.para]} />)}
      </Secao>
      <Secao titulo="Administração">
        {ADMINISTRACAO.filter((i) => !i.admin || admin).map((i) => <Link key={i.para} item={i} selo={i.para === '/conta-azul' && status.data && !status.data.conectado ? <span className="ml-auto size-2 rounded-full bg-red-500" title="Desconectado" /> : null} />)}
      </Secao>

      <div className="mt-auto rounded-xl border border-marca-100 bg-gradient-to-b from-marca-50/90 to-white/90 p-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-tinta">
          <span className={cx('size-2 rounded-full', status.data?.conectado ? 'bg-emerald-500' : 'bg-red-500')} />
          {status.isLoading ? 'Verificando Conta Azul…' : status.data?.conectado ? 'Conta Azul conectado' : 'Conta Azul desconectado'}
        </div>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          {status.data?.conectado
            ? `Conectado${status.data.conectadoPor ? ` por ${status.data.conectadoPor}` : ''}. Orçamentos e buscas funcionando.`
            : status.data?.erro || (admin ? 'Conecte para importar pedidos e criar orçamentos.' : 'Peça a um administrador para conectar.')}
        </p>
        {!status.data?.conectado && admin && (
          <NavLink to="/conta-azul" className="mt-2 inline-flex h-8 w-full items-center justify-center rounded-lg bg-marca-600 text-xs font-medium text-white hover:bg-marca-700">Conectar agora</NavLink>
        )}
      </div>
    </nav>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="mt-4">
      <p className="px-2.5 pb-1 text-xs font-medium text-slate-500">{titulo}</p>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}

function Link({ item, selo }: { item: Item; selo?: ReactNode }) {
  const Icone = item.icone;
  return (
    <li>
      <NavLink to={item.para} end={item.para === '/'}
        className={({ isActive }) => cx('flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition',
          isActive ? 'bg-white text-marca-700 font-medium shadow-sm ring-1 ring-marca-100' : 'text-slate-700 hover:bg-white/70 hover:text-tinta')}>
        <Icone className="size-4 shrink-0 opacity-80" />
        <span>{item.rotulo}</span>
        {selo}
      </NavLink>
    </li>
  );
}

// marca no topo, com o menu da conta
function MenuMarca() {
  const eu = useEu().data!;
  const [aberto, setAberto] = useState(false);
  const navegar = useNavigate();
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);
  const sair = async () => {
    await api('/api/auth/sair', { method: 'POST' }).catch(() => {});
    qc.clear();
    navegar('/entrar', { replace: true });
  };
  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}
        className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-white/80">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-slate-200/70">
          <img src="/marcas/logo-congelart.png" alt="" className="h-6 w-auto" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-tinta">Congelart</span>
          <span className="block truncate text-xs text-slate-500">{eu.nome} · {eu.papel === 'admin' ? 'administrador' : 'operador'}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-slate-400" />
      </button>
      {aberto && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl">
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="truncate font-medium text-tinta">{eu.nome}</p>
            <p className="truncate text-xs text-slate-500">{eu.semLogin ? 'Login desligado (temporário)' : eu.email}</p>
          </div>
          <button type="button" onClick={() => { setAberto(false); navegar('/minha-conta'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50"><UserRound className="size-4" /> Minha conta</button>
          {eu.semLogin ? (
            <button type="button" onClick={() => { setAberto(false); navegar('/entrar'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50"><KeyRound className="size-4" /> Entrar com uma conta</button>
          ) : <>
            <button type="button" onClick={() => { setAberto(false); navegar('/minha-conta#senha'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50"><KeyRound className="size-4" /> Trocar senha</button>
            <button type="button" onClick={sair} className="flex w-full items-center gap-2 px-3 py-2 text-red-700 hover:bg-red-50"><LogOut className="size-4" /> Sair</button>
          </>}
        </div>
      )}
    </div>
  );
}

// busca rápida: tecla "/" foca; procura telas e pedidos da lista
function BuscaRapida() {
  const eu = useEu().data!;
  const pedidos = usePedidos();
  const [q, setQ] = useState('');
  const [foco, setFoco] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const navegar = useNavigate();

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(alvo.tagName) && !alvo.isContentEditable) { e.preventDefault(); ref.current?.focus(); }
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, []);

  const resultados = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const telas = [...OPERACAO, ...ADMINISTRACAO, { para: '/minha-conta', rotulo: 'Minha conta', icone: UserRound }]
      .filter((i) => (!('admin' in i) || !i.admin || eu.papel === 'admin') && i.rotulo.toLowerCase().includes(t))
      .map((i) => ({ chave: i.para, rotulo: i.rotulo, detalhe: 'tela', para: i.para }));
    const ped = (pedidos.data || [])
      .filter((p) => [p.dados.numero, p.dados.cliente?.nome, p.dados.clientePdf.nome].join(' ').toLowerCase().includes(t))
      .slice(0, 8)
      .map((p) => ({ chave: p.id, rotulo: `Pedido ${p.dados.numero || '(sem nº)'}`, detalhe: p.dados.cliente?.nome || p.dados.clientePdf.nome || '', para: `/pedidos#p-${p.id}` }));
    return [...telas, ...ped];
  }, [q, pedidos.data, eu.papel]);

  const ir = (para: string) => { setQ(''); ref.current?.blur(); navegar(para); };

  return (
    <div className="relative mt-3">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
      <input ref={ref} type="search" value={q} placeholder="Buscar" aria-label="Buscar telas e pedidos"
        onChange={(e) => { setQ(e.target.value); setAtivo(0); }}
        onFocus={() => setFoco(true)} onBlur={() => setTimeout(() => setFoco(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo((a) => Math.min(a + 1, resultados.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && resultados[ativo]) ir(resultados[ativo].para);
          if (e.key === 'Escape') { setQ(''); ref.current?.blur(); }
        }}
        className="h-9 w-full rounded-lg border border-slate-200/80 bg-white/80 pr-8 pl-8 text-sm text-tinta outline-none placeholder:text-slate-500 focus:border-marca-400 focus:bg-white focus:ring-2 focus:ring-marca-100 [&::-webkit-search-cancel-button]:hidden" />
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-500">/</kbd>
      {foco && q.trim() && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl">
          {!resultados.length && <p className="px-3 py-2 text-slate-500">Nada encontrado.</p>}
          {resultados.map((r, k) => (
            <button key={r.chave} type="button" onMouseDown={(e) => { e.preventDefault(); ir(r.para); }} onMouseEnter={() => setAtivo(k)}
              className={cx('flex w-full items-baseline gap-2 px-3 py-1.5 text-left', k === ativo && 'bg-marca-50')}>
              <span className="truncate text-tinta">{r.rotulo}</span>
              <span className="ml-auto shrink-0 truncate text-xs text-slate-500">{r.detalhe}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
