// Painel inicial: a tela principal do site antigo (marca, conexão, tipo de leitura, enviar PDFs, resumo dos pedidos)
// com o que faltava nele: o que precisa de atenção, números de orçamentos, gráfico por dia e o último estoque.
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, BarChart3, Boxes, CalendarCheck, CalendarDays, CheckCircle2, FileText, ListChecks, Plug, Receipt, Send, TrendingUp, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { completo, marcados, pendencias, pronto } from '../../shared/regras';
import type { PedidoRegistro } from '../../shared/tipos';
import { Aviso, Botao, Cartao, cx, Esqueleto, EsqueletoLinhas, ZonaArquivo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useConfig, useEu, usePedidos, useStatusCA } from '../lib/consultas';
import { entregar } from '../lib/entrega';
import { brl, dataBR, dataHora, plural } from '../lib/formato';

type Painel = {
  hoje: { n: number; total: number }; semana: { n: number; total: number }; mes: { n: number; total: number };
  porDia: { dia: string; n: number; total: number }[];
  ultimos: { pedido: string; numeroVenda: string | null; cliente: string | null; total: number | null; em: string; usuario: string | null }[];
};
type HistEstoque = { id: string; em: string; usuario: string | null; relatorio: string | null; arquivo: string | null; conferidoEm: string | null; itens: { ok: boolean | null }[] };

export function Inicio() {
  const eu = useEu().data!;
  const navegar = useNavigate();
  const painel = useQuery({ queryKey: ['painel'], queryFn: () => api<Painel>('/api/painel'), refetchInterval: 60_000 });
  const estoque = useQuery({ queryKey: ['estoque-historico'], queryFn: () => api<HistEstoque[]>('/api/estoque/historico') });
  const conferencia = useQuery({ queryKey: ['estoque-conferencia'], queryFn: () => api<{ relatorio: { itens: unknown[] } | null }>('/api/estoque/conferencia') });
  const pedidos = usePedidos();
  const status = useStatusCA();
  const config = useConfig();

  const lista = pedidos.data || [];
  const prontos = lista.filter((p) => pronto(p.dados));
  const comPend = lista.filter((p) => !completo(p.dados) && marcados(p.dados).length && pendencias(p.dados).length);
  const parciais = lista.filter((p) => !completo(p.dados) && p.dados.itens.some((i) => i.enviadoNo));
  const enviados = lista.filter((p) => completo(p.dados));
  const comErro = lista.filter((p) => !completo(p.dados) && p.dados.erroEnvio);
  const atencao = [...comErro, ...comPend.filter((p) => !comErro.includes(p))];
  const p = painel.data;
  const ca = status.data;
  const ultimoEstoque = estoque.data?.[0];

  const soltarPedidos = (f: File[]) => { entregar('pedidos', f); navegar('/pedidos'); };
  const soltarEstoque = (f: File[]) => { entregar('estoque', f); navegar('/estoque'); };

  return (
    <div className="space-y-4">
      {/* cabeçalho: marcas, o que o sistema faz (o caminho do pedido) e os selos de conexão / leitura */}
      <section className="cabecalho-inicio superficie relative overflow-hidden rounded-2xl p-5 sm:p-7">
        <div className="relative flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
          <div className="min-w-0 max-w-xl">
            <div className="inline-flex items-center gap-3 rounded-full border border-tinta/[0.08] bg-[var(--elevado)]/70 py-1.5 pr-4 pl-2 shadow-[var(--sombra)] backdrop-blur">
              <img src="/marcas/logo-congelart.png" alt="Congelart Alimentos" className="dark:hidden h-7 w-auto" /><img src="/marcas/logo-congelart-clara.png" alt="Congelart Alimentos" className="hidden dark:block h-7 w-auto" />
              <span className="text-xs text-slate-400">×</span>
              <img src="/marcas/logo-romeiro.png" alt="Romeiro Soluções Empresariais" className="dark:hidden h-5 w-auto" /><img src="/marcas/logo-romeiro-clara.png" alt="Romeiro Soluções Empresariais" className="hidden dark:block h-5 w-auto" />
            </div>
            <h1 className="mt-5 text-2xl font-semibold tracking-tight text-tinta sm:text-3xl">Pedidos e orçamentos</h1>
            <p className="mt-1.5 text-sm leading-6 text-slate-600 sm:text-[15px]">Do PDF do pedido ao orçamento no Conta Azul, com o estoque em dia.</p>
          </div>

          {/* o caminho do pedido, em três passos */}
          <ol className="hidden items-center gap-2 self-center lg:flex" aria-label="Como funciona">
            <Passo icone={FileText} rotulo="PDF do pedido" />
            <Seta />
            <Passo icone={ListChecks} rotulo="Conferência" />
            <Seta />
            <Passo icone={Send} rotulo="Conta Azul" destaque />
          </ol>
        </div>

        <div className="relative mt-6 flex flex-wrap items-center gap-2 border-t border-tinta/[0.07] pt-4">
          <Selo cor={!ca ? 'neutro' : ca.conectado && !ca.erro ? 'ok' : 'ruim'}>
            {!ca ? (status.error ? 'Conta Azul sem resposta' : 'Verificando…') : ca.conectado && !ca.erro ? 'Conta Azul conectado' : 'Conta Azul desconectado'}
          </Selo>
          {config.data && <Selo cor="neutro" title={config.data.iaConfigurada ? 'Os PDFs são lidos pela IA da NVIDIA, com a leitura automática de reserva.' : 'Sem chave da NVIDIA: os PDFs são lidos pelo leitor automático.'}>
            leitura: {config.data.iaConfigurada ? 'IA' : 'automática'}
          </Selo>}
          {eu.semLogin && <Selo cor="atencao" title="Qualquer pessoa com o endereço entra. Ligue o login em EXIGIR_LOGIN.">login desligado</Selo>}
          {ca && !ca.conectado && ca.configurado && <Botao variante="primario" className="sm:ml-auto" onClick={() => navegar('/conta-azul')}><Plug className="size-4" /> Conectar ao Conta Azul</Botao>}
        </div>
      </section>

      {ca?.erro && <Aviso tipo="alerta">O Conta Azul pediu para conectar de novo: {ca.erro} <Link to="/conta-azul" className="font-medium underline">Ver conexão</Link></Aviso>}

      {/* enviar arquivos direto daqui, como no site antigo */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ZonaArquivo aceita="application/pdf" multiplo titulo="Arraste os PDFs dos pedidos aqui" detalhe="ou clique para escolher · abre em Pedidos já lendo" aoEscolher={soltarPedidos} />
        <ZonaArquivo aceita="image/*,application/pdf" titulo="Foto ou PDF do relatório de estoque" detalhe="arraste ou clique · no celular dá para tirar a foto na hora" aoEscolher={soltarEstoque} />
      </div>

      {/* resumo dos pedidos (mesma linha do site antigo) */}
      <Cartao>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          {pedidos.isLoading ? <div className="flex flex-wrap gap-5">{[0, 1, 2, 3, 4].map((k) => <Esqueleto key={k} className="h-4 w-28" />)}</div> : <div className="surge flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Contagem n={lista.length} rotulo="pedido(s) na tela" />
            <Contagem n={prontos.length} rotulo="pronto(s)" cor="text-emerald-700" />
            <Contagem n={comPend.length} rotulo="com pendência" cor={comPend.length ? 'text-amber-700' : undefined} />
            <Contagem n={parciais.length} rotulo="enviado(s) em parte" />
            <Contagem n={enviados.length} rotulo="enviado(s) por completo" />
          </div>}
          <Botao variante="primario" className="sm:ml-auto" onClick={() => navegar('/pedidos')}>
            {prontos.length ? `Criar ${plural(prontos.length, 'orçamento pronto', 'orçamentos prontos')}` : 'Ver pedidos'}
          </Botao>
        </div>

        {pedidos.error && <Aviso tipo="erro" className="mt-3">{mensagem(pedidos.error)}</Aviso>}
        {!!atencao.length && (
          <div className="mt-4 border-t border-tinta/10 pt-3">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-medium text-tinta"><AlertTriangle className="size-4 text-amber-700" /> Precisa de atenção</h2>
            <ul className="cascata divide-y divide-tinta/[0.06]">
              {atencao.slice(0, 6).map((x) => <LinhaAtencao key={x.id} p={x} />)}
            </ul>
            {atencao.length > 6 && <Link to="/pedidos" className="mt-1 inline-block text-xs text-gelo hover:underline">e mais {atencao.length - 6} em Pedidos</Link>}
          </div>
        )}
        {!atencao.length && lista.length > 0 && !pedidos.error && (
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-600"><CheckCircle2 className="size-4 text-emerald-700" /> Nenhum pedido com pendência</p>
        )}
      </Cartao>

      {/* números de orçamentos */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <Numero titulo="Orçamentos hoje" icone={CalendarCheck} n={p?.hoje.n} total={p?.hoje.total} />
        <Numero titulo="Últimos 7 dias" icone={CalendarDays} n={p?.semana.n} total={p?.semana.total} />
        <Numero titulo="Últimos 30 dias" icone={TrendingUp} n={p?.mes.n} total={p?.mes.total} />
      </div>
      {painel.error && <Aviso tipo="erro">{mensagem(painel.error)}</Aviso>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Cartao>
          <h2 className="flex items-center gap-2 text-sm font-medium text-tinta"><Chip icone={BarChart3} />Orçamentos por dia <span className="font-normal text-slate-500">· últimos 14 dias</span></h2>
          {p ? <GraficoDias porDia={p.porDia} /> : <Esqueleto className="mt-3 h-44 w-full" />}
        </Cartao>

        <div className="grid gap-4">
          <Cartao>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-medium text-tinta"><Chip icone={Receipt} />Últimos orçamentos</h2>
              <Link to="/historico" className="text-xs font-medium text-gelo hover:underline">Ver histórico</Link>
            </div>
            {!p ? <EsqueletoLinhas n={4} className="mt-3" /> : !p.ultimos.length ? <p className="mt-3 text-sm text-slate-600">Nenhum orçamento enviado ainda</p> : (
              <ul className="cascata mt-2 divide-y divide-tinta/[0.06]">
                {p.ultimos.map((u, k) => (
                  <li key={k} className="py-2 text-sm">
                    <div className="flex items-baseline gap-3">
                      <b className="font-mono font-medium text-tinta">nº {u.numeroVenda}</b>
                      <span className="min-w-0 flex-1 truncate text-slate-700">{u.cliente}</span>
                      <span className="tabular-nums text-slate-700">{u.total != null ? brl(u.total) : ''}</span>
                    </div>
                    <p className="text-xs text-slate-500">Pedido {u.pedido} · {dataHora(u.em)}{u.usuario ? ` · ${u.usuario}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>

          <Cartao>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-medium text-tinta"><Chip icone={Boxes} /> Estoque</h2>
              <Link to="/estoque" className="text-xs font-medium text-gelo hover:underline">Abrir estoque</Link>
            </div>
            {conferencia.data?.relatorio && (
              <p className="mt-2 text-sm text-amber-700">Há um relatório em conferência com {plural(conferencia.data.relatorio.itens.length, 'item', 'itens')}. <Link to="/estoque" className="underline">Continuar</Link></p>
            )}
            {estoque.isLoading ? <EsqueletoLinhas n={2} className="mt-3" /> : !ultimoEstoque ? (
              <p className="mt-2 text-sm text-slate-600">Nenhuma atualização de estoque feita ainda</p>
            ) : (
              <div className="mt-2 text-sm">
                <p className="text-slate-700">Última atualização: <b className="text-tinta">{dataHora(ultimoEstoque.em)}</b>{ultimoEstoque.usuario ? ` · ${ultimoEstoque.usuario}` : ''}</p>
                <p className="text-xs text-slate-500">
                  {ultimoEstoque.relatorio ? `relatório de ${dataBR(ultimoEstoque.relatorio)} · ` : ''}{plural(ultimoEstoque.itens.length, 'produto', 'produtos')}
                  {ultimoEstoque.conferidoEm
                    ? ` · conferido: ${ultimoEstoque.itens.filter((i) => i.ok).length} igual(is), ${ultimoEstoque.itens.filter((i) => i.ok === false).length} diferente(s)`
                    : ' · ainda não conferido no Conta Azul'}
                </p>
              </div>
            )}
          </Cartao>
        </div>
      </div>
    </div>
  );
}

function Selo({ cor, children, title }: { cor: 'ok' | 'ruim' | 'atencao' | 'neutro'; children: ReactNode; title?: string }) {
  const ponto = { ok: 'bg-emerald-400', ruim: 'bg-red-400', atencao: 'bg-amber-300', neutro: 'bg-marca-500' }[cor];
  return (
    <span title={title} className={cx('inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium', cor === 'neutro' ? 'border-marca-500/20 bg-marca-500/[0.07] text-gelo' : 'border-tinta/15 bg-[var(--elevado)] text-slate-700')}>
      <span className={cx('size-1.5 rounded-full', ponto)} />{children}
    </span>
  );
}

function Contagem({ n, rotulo, cor }: { n: number; rotulo: string; cor?: string }) {
  return <span className="text-slate-600"><b className={cx('text-base font-medium tabular-nums text-tinta', cor)}>{n}</b> {rotulo}</span>;
}

function LinhaAtencao({ p }: { p: PedidoRegistro }) {
  const pend = pendencias(p.dados);
  const cliente = p.dados.cliente?.nome || p.dados.clientePdf.nome || 'cliente não identificado';
  const texto = p.dados.erroEnvio || pend[0];
  return (
    <li>
      <Link to={`/pedidos#p-${p.id}`} className="group flex items-start gap-3 rounded-lg px-1 py-2 hover:bg-tinta/[0.05]">
        <FileText className={cx('mt-0.5 size-4 shrink-0', p.dados.erroEnvio ? 'text-red-700' : 'text-amber-700')} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-tinta"><b className="font-medium">Pedido <span className="font-mono">{p.dados.numero || 'sem nº'}</span></b> <span className="text-slate-600">· {cliente}</span></span>
          <span className="block truncate text-xs text-slate-500">{p.dados.erroEnvio ? 'Não enviou: ' : ''}{texto}{!p.dados.erroEnvio && pend.length > 1 ? ` (+${pend.length - 1})` : ''}</span>
        </span>
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-slate-400 transition-colors group-hover:text-gelo" />
      </Link>
    </li>
  );
}

// um passo do caminho do pedido, no cabeçalho
function Passo({ icone: Icone, rotulo, destaque }: { icone: LucideIcon; rotulo: string; destaque?: boolean }) {
  return (
    <li className="group flex flex-col items-center gap-2">
      <span className={cx('grid size-12 place-items-center rounded-2xl ring-1 transition-transform duration-300 group-hover:-translate-y-1',
        destaque ? 'bg-marca-500 text-white shadow-[0_8px_20px_-6px_rgb(47_107_255/0.6)] ring-marca-500' : 'bg-[var(--elevado)] text-gelo shadow-[var(--sombra)] ring-tinta/[0.08]')}>
        <Icone data-anima="pula" className="icone-vivo size-5" strokeWidth={1.75} />
      </span>
      <span className="text-xs font-medium text-slate-600">{rotulo}</span>
    </li>
  );
}
function Seta() {
  return <li aria-hidden className="seta-fluxo mb-6 h-px w-10 xl:w-16" />;
}

// ícone pequeno num quadradinho azul, ao lado dos títulos
function Chip({ icone: Icone }: { icone: LucideIcon }) {
  return <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-marca-500/10 text-gelo ring-1 ring-marca-500/15"><Icone className="size-4" strokeWidth={1.75} /></span>;
}

function Numero({ titulo, icone: Icone, n, total }: { titulo: string; icone: LucideIcon; n?: number; total?: number }) {
  return (
    <div className="group superficie realce min-w-0 rounded-xl p-3 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-marca-500/30 hover:shadow-[0_10px_24px_-10px_rgb(47_107_255/0.35)] sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium text-slate-600">{titulo}</p>
        <span className="hidden size-8 shrink-0 place-items-center rounded-lg bg-marca-500 text-white shadow-[0_4px_10px_-2px_rgb(47_107_255/0.5)] sm:grid">
          <Icone data-anima="pula" className="icone-vivo size-4" strokeWidth={2} />
        </span>
      </div>
      {n == null ? <><Esqueleto className="mt-3 h-7 w-12" /><Esqueleto className="mt-2 h-2.5 w-20" /></> : <>
        <p className="surge mt-2 text-2xl font-medium text-tinta tabular-nums sm:text-3xl">{n}</p>
        <p className="mt-1 truncate text-xs text-slate-600 tabular-nums">{total != null ? brl(total) : ' '}</p>
      </>}
    </div>
  );
}

// Uma série só (orçamentos por dia): barras finas com ponta arredondada, sem legenda (o título diz o que é),
// número só do dia sob o mouse/foco e tabela escondida para leitor de tela.
function GraficoDias({ porDia }: { porDia: Painel['porDia'] }) {
  const dias = ultimos14(porDia);
  const max = Math.max(1, ...dias.map((d) => d.n));
  const [foco, setFoco] = useState<number | null>(null);
  const atual = foco != null ? dias[foco] : null;
  const total = dias.reduce((s, d) => s + d.total, 0);
  const qtd = dias.reduce((s, d) => s + d.n, 0);
  if (!qtd) return <p className="mt-3 text-sm text-slate-600">Nenhum orçamento nesse período</p>;
  return (
    <div className="mt-3">
      <p className="h-5 text-xs text-slate-600 tabular-nums">
        {atual ? <><b className="text-tinta">{dataBR(atual.dia)}</b> · {plural(atual.n, 'orçamento', 'orçamentos')} · {brl(atual.total)}</>
          : <>{plural(qtd, 'orçamento', 'orçamentos')} · {brl(total)} no período</>}
      </p>
      <div className="relative mt-2 h-40" onMouseLeave={() => setFoco(null)}>
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
          {[0, 1, 2].map((k) => <span key={k} className="border-t border-tinta/[0.06]" />)}
        </div>
        <span className="absolute -top-1 right-0 font-mono text-[11px] text-slate-500 tabular-nums">{max}</span>
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {dias.map((d, k) => (
            <button key={d.dia} type="button" aria-label={`${dataBR(d.dia)}: ${d.n} orçamento(s), ${brl(d.total)}`}
              onMouseEnter={() => setFoco(k)} onFocus={() => setFoco(k)} onBlur={() => setFoco(null)}
              className="flex h-full flex-1 items-end outline-none">
              <span className={cx('barra-cresce w-full rounded-t-[4px] transition-colors', !d.n ? 'bg-tinta/10' : k === dias.length - 1 ? 'listrado bg-marca-500' : foco === k ? 'bg-marca-500/70' : 'bg-marca-500/30')}
                style={{ height: d.n ? `${Math.max(4, (d.n / max) * 100)}%` : '2px', animationDelay: `${k * 25}ms` }} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-slate-500 tabular-nums">
        <span>{dataBR(dias[0].dia).slice(0, 5)}</span><span>{dataBR(dias[7].dia).slice(0, 5)}</span><span>hoje</span>
      </div>
      <table className="sr-only">
        <caption>Orçamentos por dia, últimos 14 dias</caption>
        <tbody>{dias.map((d) => <tr key={d.dia}><td>{dataBR(d.dia)}</td><td>{d.n}</td><td>{brl(d.total)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// completa os dias sem orçamento (o servidor só manda os dias que tiveram)
function ultimos14(porDia: Painel['porDia']) {
  const mapa = new Map(porDia.map((d) => [d.dia, d]));
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }); // YYYY-MM-DD
  return Array.from({ length: 14 }, (_, k) => {
    const dia = fmt.format(new Date(Date.now() - (13 - k) * 86_400_000));
    return mapa.get(dia) ?? { dia, n: 0, total: 0 };
  });
}
