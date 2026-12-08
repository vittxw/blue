// Painel da leitura ao vivo: à esquerda a folha do PDF (com a faixa de leitura e as linhas que viraram item),
// à direita as etapas e a tabela se enchendo com o que já foi lido. Tudo vem de dados reais:
// o preview e as posições do próprio PDF, e os eventos que o servidor manda enquanto lê.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PedidoAoVivo, PedidoRegistro } from '../../shared/tipos';
import '../designs/leitura.css';
import { acharLinhas, type ArquivoAoVivo, type EstadoLeitura } from '../lib/leituraAoVivo';
import { brl } from '../lib/formato';
import { Aviso, Botao, Etiqueta, cx } from './ui';

const ATRASO_MAX = 1400; // ms: itens que chegam juntos aparecem em sequência, sem passar disso
const atraso = (k: number, n: number) => (n <= 1 ? 0 : Math.round((Math.min(k, n - 1) * ATRASO_MAX) / Math.max(n - 1, 28)));

export function LeituraAoVivo({ estado, aoFechar }: { estado: EstadoLeitura; aoFechar: () => void }) {
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [foco, setFoco] = useState<string | null>(null); // "pedido:item" com o mouse em cima
  const agora = useAgora(estado.fim == null);
  const ver = escolhido ?? estado.atual;
  const arq = estado.arquivos[ver];
  const terminou = estado.fase === 'pronto' || estado.fase === 'erro';

  // itens de todos os pedidos deste arquivo, na ordem, para achar a linha de cada um no PDF
  const itensArq = useMemo(() => (arq?.pedidos ?? []).flatMap((p, pi) => p.itens.map((i, ii) => ({ ...i, chave: `${pi}:${ii}` }))), [arq?.pedidos]);
  const posicoes = useMemo(() => (arq ? acharLinhas(itensArq, arq.previews) : []), [arq, itensArq]);
  const marcas = useMemo(() => {
    const m = new Map<string, { pagina: number; linha: number; ordem: number; alerta: boolean }>();
    itensArq.forEach((it, k) => { const p = posicoes[k]; if (p) m.set(it.chave, { pagina: p[0], linha: p[1], ordem: k, alerta: !!it.alerta }); });
    return m;
  }, [itensArq, posicoes]);

  const salvosPorNumero = useMemo(() => new Map(estado.salvos.map((s) => [s.dados.numero.toUpperCase(), s])), [estado.salvos]);
  const totalItens = estado.arquivos.reduce((n, a) => n + a.pedidos.reduce((m, p) => m + p.itens.length, 0), 0);
  const totalPedidos = estado.arquivos.reduce((n, a) => n + a.pedidos.length, 0);
  const segundos = Math.max(0, ((estado.fim ?? agora) - estado.inicio) / 1000);

  return (
    <section className="superficie surge mt-4 overflow-hidden rounded-xl" aria-live="polite" aria-busy={!terminou}>
      <Etapas estado={estado} />

      <div className="grid gap-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* folha */}
        <div className="border-b border-slate-200 bg-slate-100/60 p-3 lg:border-r lg:border-b-0">
          {estado.arquivos.length > 1 && (
            <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
              {estado.arquivos.map((a, k) => (
                <button key={k} type="button" onClick={() => setEscolhido(k === estado.atual && !terminou ? null : k)}
                  className={cx('flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs ring-1 ring-inset transition',
                    k === ver ? 'bg-[var(--elevado)] text-tinta ring-gelo/50' : 'text-slate-600 ring-slate-300 hover:bg-[var(--elevado)]')}>
                  <PontoArquivo a={a} atual={k === estado.atual && !terminou} />
                  <span className="max-w-40 truncate">{a.nome}</span>
                </button>
              ))}
            </div>
          )}
          {arq && <Folha arq={arq} analisando={!terminou && !arq.definitivo} marcas={marcas} foco={foco} setFoco={setFoco} />}
        </div>

        {/* o que foi lido */}
        <div className="min-w-0 p-4">
          {arq && <Situacao arq={arq} />}
          <div className="mt-3 flex flex-col gap-4">
            {arq?.pedidos.map((p, pi) => (
              <TabelaPedido key={pi} p={p} pi={pi} salvo={salvosPorNumero.get(p.numero.toUpperCase())} escrevendo={!arq.definitivo && pi === arq.pedidos.length - 1}
                definitivo={arq.definitivo} foco={foco} setFoco={setFoco} marcas={marcas} />
            ))}
            {arq && !arq.pedidos.length && !arq.definitivo && arq.etapa === 'ia' && (
              <p className="lv-cursor text-sm text-slate-500">A IA está lendo o documento</p>
            )}
            {arq?.definitivo && !arq.pedidos.length && <Aviso tipo="alerta">Nenhum pedido reconhecido neste arquivo.</Aviso>}
          </div>
        </div>
      </div>

      {/* rodapé */}
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3 text-sm">
        {estado.fase === 'erro'
          ? <span className="text-red-700">{estado.erro}</span>
          : <span className="text-slate-600">
            <b className="text-tinta tabular-nums">{totalPedidos}</b> pedido(s) · <b className="text-tinta tabular-nums">{totalItens}</b> item(ns)
            {estado.fase === 'pronto' && <> · salvos na lista</>}
            {estado.casando && estado.fase === 'casando' && <> · procurando {estado.casando.itens} produto(s) no Conta Azul…</>}
          </span>}
        <span className="text-xs text-slate-500 tabular-nums">{segundos.toFixed(1).replace('.', ',')} s</span>
        <Botao className="ml-auto" variante={terminou ? 'primario' : 'secundario'} onClick={aoFechar} disabled={!terminou}>
          {terminou ? 'Fechar' : 'Lendo…'}
        </Botao>
      </div>
    </section>
  );
}

function useAgora(ligado: boolean) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ligado) return;
    const t = setInterval(() => setAgora(Date.now()), 100);
    return () => clearInterval(t);
  }, [ligado]);
  return agora;
}

const ETAPAS = ['Abrir o PDF', 'Analisar', 'Conferir', 'Conta Azul', 'Salvar'] as const;
function Etapas({ estado }: { estado: EstadoLeitura }) {
  const atual = estado.fase === 'lendo' ? 0 : estado.fase === 'enviando' || estado.fase === 'analisando' ? 1 : estado.fase === 'casando' ? (estado.salvos.length ? 4 : 3) : 5;
  const algumConferido = estado.arquivos.some((a) => a.definitivo);
  return (
    <ol className="flex gap-4 overflow-x-auto border-b border-slate-200 px-4 py-3 text-xs">
      {ETAPAS.map((nome, k) => {
        const feito = k < atual || (k === 2 && algumConferido && atual >= 1 && estado.fase !== 'erro' && atual > 1);
        const erro = estado.fase === 'erro' && k === Math.min(atual, 4);
        return <li key={nome} className="lv-etapa" data-estado={erro ? 'erro' : feito ? 'feito' : k === atual ? 'agora' : 'depois'}><i>{erro ? '!' : '✓'}</i>{nome}</li>;
      })}
    </ol>
  );
}

function PontoArquivo({ a, atual }: { a: ArquivoAoVivo; atual: boolean }) {
  if (a.definitivo) return <span className={cx('size-2 rounded-full', a.pedidos.length ? 'bg-emerald-500' : 'bg-amber-500')} />;
  return <span className={cx('size-2 rounded-full', atual ? 'animate-pulse bg-gelo' : 'bg-slate-300')} />;
}

function Folha({ arq, analisando, marcas, foco, setFoco }: {
  arq: ArquivoAoVivo; analisando: boolean;
  marcas: Map<string, { pagina: number; linha: number; ordem: number; alerta: boolean }>;
  foco: string | null; setFoco: (k: string | null) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const n = marcas.size;
  // acompanha a última linha marcada (sem rolar a página inteira)
  useEffect(() => {
    const el = caixa.current;
    if (!el || !n) return;
    const ultima = [...el.querySelectorAll<HTMLElement>('.lv-marca')].sort((a, b) => Number(b.dataset.ordem) - Number(a.dataset.ordem))[0];
    if (!ultima) return;
    const topo = ultima.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (topo < el.scrollTop || topo > el.scrollTop + el.clientHeight - 40) el.scrollTo({ top: Math.max(0, topo - el.clientHeight / 3), behavior: 'smooth' });
  }, [n]);
  // mouse na linha da tabela: mostra a linha no PDF
  useEffect(() => {
    const el = caixa.current;
    const alvo = foco ? el?.querySelector<HTMLElement>(`.lv-marca[data-chave="${foco}"]`) : null;
    if (!el || !alvo) return;
    const topo = alvo.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (topo < el.scrollTop || topo > el.scrollTop + el.clientHeight - 30) el.scrollTo({ top: Math.max(0, topo - el.clientHeight / 2), behavior: 'smooth' });
  }, [foco]);

  const porPagina = useMemo(() => {
    const m = new Map<number, [string, { linha: number; ordem: number; alerta: boolean }][]>();
    for (const [k, v] of marcas) m.set(v.pagina, [...(m.get(v.pagina) || []), [k, v]]);
    return m;
  }, [marcas]);

  if (!arq.previews.length) {
    return (
      <div className="lv-folha grid aspect-[1/1.3] place-items-center text-sm text-slate-500">
        {analisando && <div className="lv-feixe" />}
        <span>{arq.paginasTotal ? `Lendo página ${arq.paginasLidas} de ${arq.paginasTotal}…` : 'Abrindo o PDF…'}</span>
      </div>
    );
  }
  return (
    <div ref={caixa} className="relative max-h-[min(70vh,640px)] overflow-y-auto pr-1">
      <div className="flex flex-col gap-3">
        {arq.previews.map((pg, k) => (
          <div key={k} className="lv-folha" style={{ aspectRatio: `1 / ${pg.proporcao}` }}>
            <img src={pg.imagem} alt={`Página ${k + 1} de ${arq.nome}`} />
            {(porPagina.get(k) || []).map(([chave, m]) => {
              const l = pg.linhas[m.linha];
              return (
                <span key={chave} className="lv-marca" data-chave={chave} data-ordem={m.ordem} data-alerta={m.alerta || undefined} data-foco={foco === chave || undefined}
                  onMouseEnter={() => setFoco(chave)} onMouseLeave={() => setFoco(null)}
                  style={{ left: `${l.x * 100 - 0.6}%`, top: `${l.y * 100 - 0.3}%`, width: `${l.w * 100 + 1.2}%`, height: `${l.h * 100 + 0.6}%`, animationDelay: `${atraso(m.ordem, marcas.size)}ms` }} />
              );
            })}
            {analisando && <div className="lv-feixe" style={{ animationDelay: `${k * -0.7}s` }} />}
          </div>
        ))}
        {arq.paginasTotal > arq.previews.length && <p className="text-center text-xs text-slate-500">+ {arq.paginasTotal - arq.previews.length} página(s) lidas sem preview</p>}
      </div>
    </div>
  );
}

function Situacao({ arq }: { arq: ArquivoAoVivo }) {
  const texto = arq.etapa === 'abrindo' ? 'Abrindo o PDF no navegador…'
    : arq.etapa === 'texto' ? `Lendo o texto da página ${arq.paginasLidas} de ${arq.paginasTotal}…`
      : arq.etapa === 'esperando' ? 'Enviando para análise…'
        : arq.etapa === 'formato' ? `Modelo conhecido: ${arq.formato} — leitura exata, sem IA`
          : arq.etapa === 'ia' ? `${arq.escaneado ? 'PDF escaneado: a IA está lendo as imagens das páginas' : 'A IA está lendo o texto do PDF'} (${arq.modelo})`
            : arq.metodo === 'regras' ? 'Lido pelo leitor automático (a IA não respondeu)'
              : arq.metodo?.startsWith('IA') ? `Lido pela ${arq.metodo}` : arq.metodo ? `Lido: ${arq.metodo}` : 'Lido';
  return (
    <div className="text-sm">
      <p className="flex items-center gap-2 text-slate-700">
        <span className={cx('size-2 shrink-0 rounded-full', arq.definitivo ? 'bg-emerald-500' : 'animate-pulse bg-gelo')} />
        <span className="min-w-0 truncate"><b className="font-medium text-tinta">{arq.nome}</b> · {texto}</span>
      </p>
      {arq.falhas.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 pl-4 text-xs text-slate-500">
          {arq.falhas.map((f, k) => <li key={k}>↳ {f.modelo} não conseguiu ({f.erro.slice(0, 90)}){k === arq.falhas.length - 1 && !arq.definitivo ? ' — tentando o próximo' : ''}</li>)}
        </ul>
      )}
      {arq.aviso && <p className="mt-1.5 text-xs text-amber-700">{arq.aviso}</p>}
    </div>
  );
}

function TabelaPedido({ p, pi, salvo, escrevendo, definitivo, foco, setFoco, marcas }: {
  p: PedidoAoVivo; pi: number; salvo?: PedidoRegistro; escrevendo: boolean; definitivo: boolean;
  foco: string | null; setFoco: (k: string | null) => void; marcas: Map<string, unknown>;
}) {
  const soma = p.itens.reduce((s, i) => s + i.quantidade * i.valor, 0);
  const conf = salvo?.dados.conferencia;
  const notas = conf?.notas ?? p.notas ?? [];
  const cliente = salvo?.dados.cliente;
  return (
    <div className="lv-linha rounded-lg border border-slate-200">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-200 px-3 py-2 text-sm">
        <b className="text-tinta">Pedido {p.numero || 's/ nº'}</b>
        <span className="min-w-0 truncate text-slate-600">{p.cliente.nome || p.cliente.documentos[0] || 'cliente ainda não lido'}</span>
        {salvo && <span className="flex items-center gap-1.5 text-xs"><Etiqueta status={salvo.dados.statusCliente} />{cliente && <span className="text-slate-600">{cliente.nome}</span>}</span>}
        <span className="ml-auto text-xs text-slate-500 tabular-nums">{p.itens.length} item(ns) · {brl(soma)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-left text-[11px] text-slate-500">
            <tr><th className="px-3 py-1.5 font-medium">Cód.</th><th className="py-1.5 font-medium">Descrição</th><th className="py-1.5 text-right font-medium">Qtd</th><th className="py-1.5 text-right font-medium">Valor</th><th className="px-3 py-1.5 text-right font-medium">Situação</th></tr>
          </thead>
          <tbody>
            {p.itens.map((i, ii) => {
              const chave = `${pi}:${ii}`;
              const doSalvo = salvo?.dados.itens.filter((x) => !x.removido)[ii];
              return (
                <tr key={ii} className="lv-linha border-t border-slate-100" data-foco={foco === chave || undefined}
                  style={{ animationDelay: `${definitivo ? atraso(ii, p.itens.length) : 0}ms` }}
                  onMouseEnter={() => marcas.has(chave) && setFoco(chave)} onMouseLeave={() => setFoco(null)}>
                  <td className="px-3 py-1.5 font-mono text-xs text-slate-600">{i.codigo || '—'}</td>
                  <td className="max-w-0 py-1.5"><span className="block truncate text-tinta" title={i.descricao}>{i.descricao}</span>
                    {i.alerta && <span className="block text-[11px] leading-4 text-amber-700">⚠ {i.alerta.replace(/^Confira: /, '')}</span>}</td>
                  <td className="py-1.5 text-right tabular-nums">{i.quantidade.toLocaleString('pt-BR')}</td>
                  <td className="py-1.5 text-right tabular-nums">{brl(i.valor)}</td>
                  <td className="px-3 py-1.5 text-right">
                    {doSalvo ? <Etiqueta status={doSalvo.status} /> : i.alerta ? <span className="text-[11px] text-amber-700">conferir</span> : definitivo ? <span className="text-[11px] text-slate-500">lido</span> : <span className="text-[11px] text-gelo">lendo</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {escrevendo && <p className="lv-cursor px-3 py-1.5 text-xs text-slate-500">escrevendo</p>}
      </div>
      {definitivo && (conf?.totalDeclarado != null || notas.length > 0) && (
        <div className="border-t border-slate-200 px-3 py-2 text-xs">
          {conf?.totalDeclarado != null && !notas.some((n) => /total do PDF/.test(n)) && <p className="text-emerald-700">✓ A soma dos itens confere com o total escrito no PDF ({brl(conf.totalDeclarado)}).</p>}
          {notas.map((n) => <p key={n} className="text-amber-700">⚠ {n}</p>)}
        </div>
      )}
    </div>
  );
}
