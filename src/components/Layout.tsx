// Estrutura das telas internas: navegação à esquerda e o conteúdo.
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity, Boxes, ChevronsUpDown, FileText, History, House, KeyRound, LogOut, Menu, Plug, Search, Settings, ShieldPlus, UserRound, Users, X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { completo, pendencias } from '../../shared/regras';
import { DotRipple } from '../designs/dot-ripple';
import { StatusIsland } from '../designs/status-island';
import { avisar, foiMeu, limparAvisos, marcarLidos, useIlha } from '../lib/ilha';
import { ErrorCard } from '../designs/error-pages';
import { api, ErroApi, mensagem } from '../lib/api';
import { useEu, usePedidos, useStatusCA } from '../lib/consultas';
import { BotaoTema, cx, Esqueleto, EsqueletoCartoes, EsqueletoLinhas } from './ui';

// anima: o jeito que o ícone se mexe no hover (estilos .icone-vivo em src/index.css)
type Anima = 'pula' | 'folheia' | 'volta' | 'empilha' | 'balanca' | 'acena' | 'gira' | 'traca';
type Item = { para: string; rotulo: string; icone: LucideIcon; anima?: Anima; admin?: boolean };
const OPERACAO: Item[] = [
  { para: '/', rotulo: 'Início', icone: House, anima: 'pula' },
  { para: '/pedidos', rotulo: 'Pedidos', icone: FileText, anima: 'folheia' },
  { para: '/historico', rotulo: 'Histórico', icone: History, anima: 'volta' },
  { para: '/estoque', rotulo: 'Estoque', icone: Boxes, anima: 'empilha' },
];
const ADMINISTRACAO: Item[] = [
  { para: '/conta-azul', rotulo: 'Conta Azul', icone: Plug, anima: 'balanca' },
  { para: '/usuarios', rotulo: 'Usuários', icone: Users, anima: 'acena', admin: true },
  { para: '/configuracoes', rotulo: 'Configurações', icone: Settings, anima: 'gira' },
  { para: '/atividade', rotulo: 'Atividade', icone: Activity, anima: 'traca', admin: true },
];

// fundo do sistema todo: pontos azuis em ondas, bem suaves atrás dos cartões
export function FundoPontos() {
  return <div className="fundo-pontos" aria-hidden><DotRipple /></div>;
}

export function Layout() {
  const eu = useEu();
  const [menuAberto, setMenuAberto] = useState(false);
  const local = useLocation();
  useEffect(() => setMenuAberto(false), [local.pathname]);

  if (eu.error && !(eu.error instanceof ErroApi && eu.error.status === 401)) {
    return (
      <><FundoPontos />
        <div className="relative z-10 flex min-h-screen items-center justify-center p-4">
          <ErrorCard code={eu.error instanceof ErroApi && eu.error.status ? String(eu.error.status) : '500'} title="O servidor não respondeu" text={mensagem(eu.error)}
            actions={[{ label: 'Tentar de novo', href: '#', onClick: () => location.reload() }]} />
        </div>
      </>
    );
  }
  if (!eu.data) return (
    // estrutura do site em skeleton enquanto descobre quem está entrando
    <><FundoPontos />
      <div role="status" aria-label="Abrindo o sistema…" className="relative z-10 min-h-screen lg:pl-[264px]">
        <div className="fixed inset-y-0 left-0 hidden w-[264px] flex-col gap-3 bg-[var(--lateral)] p-4 lg:flex">
          <Esqueleto className="h-10 w-40" />
          <Esqueleto className="mt-4 h-2.5 w-16 opacity-60" />
          {[0, 1, 2, 3].map((k) => <Esqueleto key={k} className="h-8 w-full" />)}
          <Esqueleto className="mt-4 h-2.5 w-24 opacity-60" />
          {[0, 1, 2].map((k) => <Esqueleto key={k} className="h-8 w-full" />)}
        </div>
        <div className="mx-auto w-full max-w-[1440px] space-y-4 px-4 py-6 sm:px-6 lg:px-8 lg:pt-16">
          <Esqueleto className="h-7 w-56" />
          <EsqueletoCartoes n={3} className="sm:grid-cols-3" />
          <EsqueletoLinhas n={4} className="superficie rounded-xl p-5" />
        </div>
        <span className="sr-only">Abrindo o sistema…</span>
      </div>
    </>
  );
  return (
    <>
      <FundoPontos />
      <div className="relative z-10 min-h-screen lg:pl-[264px]">
        {/* topo no celular */}
        <div className="sticky top-0 z-30 flex items-center gap-3 h-14 border-b border-tinta/[0.08] bg-[var(--fundo)]/85 px-4 backdrop-blur lg:hidden">
          <button type="button" aria-label="Abrir menu" onClick={() => setMenuAberto(true)} className="rounded-lg p-2 text-tinta hover:bg-tinta/[0.08]"><Menu className="size-5" /></button>
          <img src="/marcas/logo-congelart.png" alt="" className="dark:hidden h-7 w-auto" /><img src="/marcas/logo-congelart-clara.png" alt="" className="hidden dark:block h-7 w-auto" />
          <span className="truncate text-sm font-medium text-tinta">Pedidos · Conta Azul</span>
          <BotaoTema className="ml-auto" />
        </div>
        {menuAberto && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setMenuAberto(false)} />}
        <aside className={cx('fixed inset-y-0 left-0 z-50 w-[264px] max-w-[85vw] transition-transform duration-300 ease-[var(--ease-padrao)] lg:translate-x-0', menuAberto ? 'translate-x-0' : '-translate-x-full')}>
          <Navegacao fechar={() => setMenuAberto(false)} />
        </aside>
        <IlhaStatus />
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:pt-16 lg:pb-8">
          {/* cada página entra com um deslize curto */}
          <div key={local.pathname} className="pagina-entra"><Outlet /></div>
        </main>
        <footer className="px-4 pb-6 text-center text-xs text-slate-500">Romeiro Soluções Empresariais</footer>
      </div>
    </>
  );
}

// ilha de status no topo: em repouso mostra a conexão, os pedidos abertos e os avisos não lidos;
// ocupada mostra o que está rodando; clicando ela se abre na central de avisos.
function IlhaStatus() {
  const ilha = useIlha();
  const eu = useEu().data!;
  const status = useStatusCA();
  const pedidos = usePedidos();
  const navegar = useNavigate();
  const [aberta, setAberta] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [permissao, setPermissao] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));

  // vigia o que muda sozinho (outras pessoas, Conta Azul) e transforma em aviso
  const antes = useRef<{ pedidos: Map<string, Set<string>> | null; conectado: boolean | null }>({ pedidos: null, conectado: null });
  useEffect(() => {
    if (!pedidos.data) return;
    const agora = new Map(pedidos.data.map((p) => [p.id, new Set(p.dados.envios.map((e) => e.numeroVenda))]));
    const velho = antes.current.pedidos;
    antes.current.pedidos = agora;
    if (!velho) return; // primeira carga: nada é novidade
    for (const p of pedidos.data) {
      const quem = p.atualizadoPor && p.atualizadoPor !== eu.nome ? ` por ${p.atualizadoPor}` : '';
      const nome = p.dados.cliente?.nome || p.dados.clientePdf.nome || 'cliente sem nome';
      if (!velho.has(p.id)) {
        if (!foiMeu(p.id)) avisar({ tom: 'info', texto: `Pedido ${p.dados.numero} chegou`, detalhe: `${nome} · importado${quem}`, para: `/pedidos#p-${p.id}` });
        continue;
      }
      for (const n of agora.get(p.id)!) {
        if (!velho.get(p.id)!.has(n) && !foiMeu(n)) avisar({ tom: 'ok', texto: `Orçamento nº ${n} criado`, detalhe: `Pedido ${p.dados.numero} · ${nome}${quem}`, para: '/historico' });
      }
    }
  }, [pedidos.data, eu.nome]);
  useEffect(() => {
    if (!status.data) return;
    const c = status.data.conectado && !status.data.erro;
    const velho = antes.current.conectado;
    antes.current.conectado = c;
    if (velho === null || velho === c) return;
    if (c) avisar({ tom: 'ok', texto: 'Conta Azul conectado', detalhe: status.data.conectadoPor ? `por ${status.data.conectadoPor}` : undefined, para: '/conta-azul' });
    else avisar({ tom: 'erro', texto: 'Conta Azul desconectou', detalhe: status.data.erro || 'Os orçamentos não vão sair até conectar de novo.', para: '/conta-azul' });
  }, [status.data]);

  // fecha clicando fora ou com Esc; abrir marca tudo como lido
  useEffect(() => {
    if (!aberta) return;
    marcarLidos();
    const fora = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberta(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberta(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberta, ilha.avisos.length]);

  // não lidos também aparecem no título da aba
  const naoLidos = ilha.avisos.filter((a) => !a.lido).length;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = naoLidos ? `(${naoLidos}) ${base}` : base;
  }, [naoLidos]);

  const lista = pedidos.data || [];
  const abertos = lista.filter((p) => !completo(p.dados)).length;
  const comPendencia = lista.filter((p) => !completo(p.dados) && pendencias(p.dados).length).length;
  const ok = status.data?.conectado && !status.data.erro;
  const conexao = !status.data ? 'Conta Azul' : ok ? 'Conta Azul conectado' : 'Conta Azul desconectado';
  const ir = (para?: string) => { setAberta(false); if (para) navegar(para); };
  const pedirPermissao = async () => setPermissao(await Notification.requestPermission());

  return (
    <div ref={ref} className={cx('fixed left-1/2 top-16 z-30 flex -translate-x-1/2 flex-col items-center lg:left-[calc(50%+132px)] lg:top-3',
      ilha.estado === 'rest' && !naoLidos && !aberta && 'max-lg:hidden')}>
      <StatusIsland state={ilha.estado} time={ilha.tempo} tone={ilha.tom} aria-expanded={aberta} aria-label="Avisos" onClick={() => setAberta((v) => !v)}
        rest={<><span className={cx('size-2 rounded-full', !status.data ? 'bg-tinta/40' : ok ? 'bg-emerald-400' : 'bg-red-400')} />{conexao}
          <small>{naoLidos ? (naoLidos === 1 ? '1 aviso novo' : `${naoLidos} avisos novos`) : abertos === 1 ? '1 pedido aberto' : `${abertos} pedidos abertos`}</small></>}
        busy={ilha.estado === 'busy' ? ilha.texto : ''} done={ilha.estado === 'done' ? ilha.texto : ''} />

      <div className="ilha-painel" data-aberta={aberta ? '' : undefined} aria-hidden={!aberta}>
        <div className="grid grid-cols-3 gap-1.5 p-3 pb-2">
          <button type="button" tabIndex={aberta ? 0 : -1} onClick={() => ir('/conta-azul')} className="ilha-numero">
            <b className={ok ? 'text-emerald-700' : 'text-red-700'}>{!status.data ? '…' : ok ? 'ligado' : 'desligado'}</b><span>Conta Azul</span>
          </button>
          <button type="button" tabIndex={aberta ? 0 : -1} onClick={() => ir('/pedidos')} className="ilha-numero"><b>{abertos}</b><span>abertos</span></button>
          <button type="button" tabIndex={aberta ? 0 : -1} onClick={() => ir('/pedidos')} className="ilha-numero"><b className={comPendencia ? 'text-amber-700' : ''}>{comPendencia}</b><span>com pendência</span></button>
        </div>
        <div className="max-h-[min(55vh,360px)] overflow-y-auto px-1.5">
          {!ilha.avisos.length && <p className="px-3 py-6 text-center text-[13px] text-slate-600">Nenhum aviso por enquanto. Pedidos novos, orçamentos criados e problemas com o Conta Azul aparecem aqui.</p>}
          {ilha.avisos.map((a) => (
            <button key={a.id} type="button" tabIndex={aberta ? 0 : -1} onClick={() => ir(a.para)} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-tinta/[0.06]">
              <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', a.tom === 'ok' ? 'bg-emerald-400' : a.tom === 'erro' ? 'bg-red-400' : 'bg-gelo')} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-tinta">{a.texto}</span>
                {a.detalhe && <span className="block truncate text-xs text-slate-600">{a.detalhe}</span>}
              </span>
              <span className="mt-0.5 shrink-0 text-[11px] text-slate-600">{haQuanto(a.em)}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-tinta/10 px-3 py-2 text-xs">
          {permissao === 'default'
            ? <button type="button" tabIndex={aberta ? 0 : -1} onClick={pedirPermissao} className="text-gelo hover:text-tinta">Avisar também no computador</button>
            : <span className="text-slate-600">{permissao === 'granted' ? 'Avisos no computador ligados' : 'Avisos no computador bloqueados no navegador'}</span>}
          {!!ilha.avisos.length && <button type="button" tabIndex={aberta ? 0 : -1} onClick={limparAvisos} className="text-slate-600 hover:text-tinta">Limpar</button>}
        </div>
      </div>
    </div>
  );
}

function haQuanto(em: number) {
  const min = Math.round((Date.now() - em) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h` : new Date(em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function Navegacao({ fechar }: { fechar: () => void }) {
  const eu = useEu().data!;
  const pedidos = usePedidos();
  const status = useStatusCA();
  const admin = eu.papel === 'admin';
  const comPendencia = (pedidos.data || []).filter((p) => !completo(p.dados) && pendencias(p.dados).length).length;
  const abertos = (pedidos.data || []).filter((p) => !completo(p.dados)).length;
  const selo: Record<string, ReactNode> = {
    '/pedidos': abertos ? <span key={abertos} title={`${abertos} pedido(s) em aberto · ${comPendencia} com pendência`} className={cx('salta ml-auto rounded px-1.5 font-mono text-[11px] font-medium tabular-nums', comPendencia ? 'bg-sol text-black' : 'bg-marca-500/10 text-gelo')}>{abertos}</span> : null,
  };

  return (
    <nav className="flex h-full flex-col overflow-y-auto bg-[var(--lateral)] p-3 max-lg:border-r max-lg:border-tinta/[0.08]">
      <div className="flex items-center gap-1">
        <MenuMarca />
        <BotaoTema />
        <button type="button" onClick={fechar} aria-label="Fechar menu" className="rounded-lg p-2 text-slate-500 hover:bg-tinta/[0.08] lg:hidden"><X className="size-4" /></button>
      </div>
      <BuscaRapida />

      <Secao titulo="Operação">
        {OPERACAO.map((i) => <Link key={i.para} item={i} selo={selo[i.para]} />)}
      </Secao>
      <Secao titulo="Administração">
        {ADMINISTRACAO.filter((i) => !i.admin || admin).map((i) => <Link key={i.para} item={i} selo={i.para === '/conta-azul' && status.data && !status.data.conectado ? <span className="ml-auto size-2 rounded-full bg-red-500" title="Desconectado" /> : null} />)}
      </Secao>

      {/* cartão da conexão: neutro enquanto verifica, e "configurar" quando ainda faltam as chaves do aplicativo */}
      <div className="mt-auto superficie rounded-xl p-3">
        {status.isLoading ? (
          <div role="status" aria-label="Verificando Conta Azul…" className="space-y-2">
            <div className="flex items-center gap-2"><span className="size-2 rounded-full bg-tinta/30" /><Esqueleto className="h-3 w-36" /></div>
            <Esqueleto className="h-2.5 w-full" /><Esqueleto className="h-2.5 w-2/3" />
          </div>
        ) : (
          <div className="surge">
            <div className="flex items-center gap-2 text-[13px] font-medium text-tinta">
              <span className={cx('size-2 rounded-full', !status.data ? 'bg-tinta/30' : status.data.conectado ? 'bg-emerald-500' : 'bg-red-500')} />
              {!status.data ? 'Conta Azul sem resposta' : status.data.conectado ? 'Conta Azul conectado' : 'Conta Azul desconectado'}
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              {!status.data ? 'Não consegui ver a conexão agora; tento de novo em instantes.'
                : status.data.conectado ? `Conectado${status.data.conectadoPor ? ` por ${status.data.conectadoPor}` : ''}. Orçamentos e buscas funcionando.`
                : !status.data.configurado ? (admin ? 'Faltam CA_CLIENT_ID e CA_CLIENT_SECRET nos segredos da Cloudflare.' : 'Peça a um administrador para configurar.')
                : status.data.erro || (admin ? 'Conecte para importar pedidos e criar orçamentos.' : 'Peça a um administrador para conectar.')}
            </p>
            {status.data && status.data.configurado && !status.data.conectado && admin && (
              <NavLink to="/conta-azul" className="mt-3 inline-flex h-8 w-full items-center justify-center rounded-lg botao botao-primario h-8 text-xs">
                Conectar agora
              </NavLink>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="mt-6">
      <p className="px-2.5 pb-2 text-xs text-slate-500">{titulo}</p>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}

function Link({ item, selo }: { item: Item; selo?: ReactNode }) {
  const Icone = item.icone;
  return (
    <li>
      <NavLink to={item.para} end={item.para === '/'}
        className={({ isActive }) => cx('group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors',
          isActive ? 'relative bg-[var(--elevado)] font-medium text-tinta before:absolute before:inset-y-2 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-marca-500 shadow-[0_1px_2px_rgb(16_24_40/0.06)] ring-1 ring-tinta/[0.07]' : 'text-slate-600 hover:bg-tinta/[0.045] hover:text-tinta')}>
        <Icone data-anima={item.anima} className="icone-vivo size-4 shrink-0 text-slate-500 transition-colors group-hover:text-tinta group-aria-[current=page]:text-gelo" strokeWidth={1.75} />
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
        className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-tinta/[0.06]">
        <img src="/marcas/logo-congelart.png" alt="Congelart" className="dark:hidden h-8 w-auto shrink-0" /><img src="/marcas/logo-congelart-clara.png" alt="Congelart" className="hidden dark:block h-8 w-auto shrink-0" />
        <span className="min-w-0 flex-1 border-l border-tinta/10 pl-2.5 leading-tight">
          <span className="block truncate text-[13px] font-medium text-tinta" title={eu.nome}>{eu.nome}</span>
          <span className="block truncate text-[11px] text-slate-500">{eu.papel === 'admin' ? 'Administrador' : 'Operador'}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-slate-400" />
      </button>
      {aberto && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-tinta/10 bg-[var(--elevado)] py-1 text-sm shadow-lg shadow-black/[0.08]">
          <div className="border-b border-tinta/10 px-3 py-2">
            <p className="truncate font-medium text-tinta">{eu.nome}</p>
            <p className="truncate text-xs text-slate-500">{eu.semLogin ? 'Login desligado (temporário)' : eu.email}</p>
          </div>
          <button type="button" onClick={() => { setAberto(false); navegar('/minha-conta'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-tinta/[0.06]"><UserRound className="size-4" /> Minha conta</button>
          {eu.papel === 'admin' && (
            <button type="button" onClick={() => { setAberto(false); navegar('/usuarios?papel=admin'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-tinta/[0.06]"><ShieldPlus className="size-4" /> Criar administrador</button>
          )}
          {eu.semLogin ? (
            <button type="button" onClick={() => { setAberto(false); navegar('/entrar'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-tinta/[0.06]"><KeyRound className="size-4" /> Entrar com uma conta</button>
          ) : <>
            <button type="button" onClick={() => { setAberto(false); navegar('/minha-conta#senha'); }} className="flex w-full items-center gap-2 px-3 py-2 text-slate-700 hover:bg-tinta/[0.06]"><KeyRound className="size-4" /> Trocar senha</button>
            <button type="button" onClick={sair} className="flex w-full items-center gap-2 px-3 py-2 text-red-700 hover:bg-red-500/15"><LogOut className="size-4" /> Sair</button>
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
        className="h-9 w-full rounded-lg border border-tinta/10 bg-[var(--elevado)] pr-8 pl-8 text-sm text-tinta outline-none transition-colors placeholder:text-slate-500 focus:border-gelo focus:ring-2 focus:ring-gelo/25 [&::-webkit-search-cancel-button]:hidden" />
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-tinta/10 bg-tinta/[0.03] px-1.5 font-mono text-[11px] text-slate-500">/</kbd>
      {foco && q.trim() && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-80 overflow-auto rounded-xl border border-tinta/10 bg-[var(--elevado)] py-1 text-sm shadow-lg shadow-black/[0.08]">
          {!resultados.length && <p className="px-3 py-2 text-slate-500">Nada encontrado</p>}
          {resultados.map((r, k) => (
            <button key={r.chave} type="button" onMouseDown={(e) => { e.preventDefault(); ir(r.para); }} onMouseEnter={() => setAtivo(k)}
              className={cx('flex w-full items-baseline gap-2 px-3 py-1.5 text-left', k === ativo && 'bg-tinta/[0.06]')}>
              <span className="truncate text-tinta">{r.rotulo}</span>
              <span className="ml-auto shrink-0 truncate text-xs text-slate-500">{r.detalhe}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
