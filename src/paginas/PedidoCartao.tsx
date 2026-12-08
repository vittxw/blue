// Um pedido na tela: número, cliente, data/prazo/pagamento, itens, pendências e envio. (Mesmo conteúdo do site antigo.)
import { ChevronRight } from 'lucide-react';
import { memo } from 'react';
import { aEnviar, completo, fmtDoc, marcados, pendencias, r2, totalPedido } from '../../shared/regras';
import { TIPOS_PAGAMENTO, type ClienteCA, type DadosPedido, type ItemPedido, type PedidoRegistro, type ProdutoCA, type TipoPagamento } from '../../shared/tipos';
import { Aviso, Botao, BuscaContaAzul, Caixinha, Entrada, EntradaNumero, Etiqueta, Giro, Rotulo, Selecao, Selo, Sugestoes, classeCampo, cx } from '../components/ui';
import { brl, dataBR, dataHora } from '../lib/formato';

type Props = {
  p: PedidoRegistro;
  alterar: (fn: (d: DadosPedido) => void, ms?: number) => void;
  escolherProduto: (itemId: string, produto: ProdutoCA) => void;
  rebuscar: () => void; rebuscando: boolean;
  enviar: () => void; enviando: boolean;
  descartar: () => void; descartando: boolean;
  aberto: boolean; alternar: () => void;
};

const novoItem = (): ItemPedido => ({
  id: crypto.randomUUID(), enviadoNo: null, selecionado: true, codigo: '', descricao: '', quantidade: 1, valor: 0, embalagem: '',
  caixas: null, precoCaixa: null, codigoPdf: '', descricaoPdf: '', produto: null, status: 'nao_encontrado', candidatos: [], removido: false,
});

// colunas da tabela de itens (em telas pequenas cada item vira um cartão)
const GRADE = 'md:grid md:grid-cols-[32px_92px_minmax(0,1.2fr)_minmax(0,1.5fr)_84px_100px_104px] md:items-start md:gap-3';

export const PedidoCartao = memo(function PedidoCartao({ p: reg, alterar, escolherProduto, rebuscar, rebuscando, enviar, enviando, descartar, descartando, aberto, alternar }: Props) {
  const p = reg.dados;
  const feito = completo(p);
  const pend = pendencias(p);
  const pendentes = aEnviar(p);
  const tot = totalPedido(p);
  const nMarc = marcados(p).length, nTodos = p.itens.filter((i) => !i.removido).length;
  const inteiro = nMarc === nTodos;
  const dif = p.totalPdf != null && inteiro ? r2(tot - p.totalPdf) : 0;
  const bloqueado = feito || enviando || descartando;

  const estado = feito ? <Selo tipo="ok">Enviado por completo</Selo>
    : pend.length ? <Selo tipo="atencao">{pend.length} pendência(s)</Selo>
      : <Selo tipo="ok">{inteiro ? 'Pronto para enviar' : `Pronto: ${nMarc} de ${nTodos} itens`}</Selo>;
  // deixa claro que nada foi para o Conta Azul até alguém clicar em "Criar orçamento"
  const rascunho = feito ? null
    : p.envios.length ? <Selo>Parte enviada (nº {p.envios.map((e) => e.numeroVenda).join(', ')}) · resto em rascunho</Selo>
      : <Selo>Rascunho · não enviado</Selo>;

  const escolherCliente = (c: ClienteCA) => alterar((d) => { d.cliente = c; d.statusCliente = 'manual'; });
  const mudarItem = (id: string, fn: (i: ItemPedido) => void) => alterar((d) => { const i = d.itens.find((x) => x.id === id); if (i) fn(i); });

  return (
    <article id={`p-${reg.id}`} className={cx('superficie scroll-mt-32 rounded-xl transition', feito && 'opacity-75', aberto && 'ring-1 ring-marca-500/25')}>
      {/* resumo: sempre visível; clicar abre/fecha o pedido */}
      <button type="button" onClick={alternar} aria-expanded={aberto}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[var(--hover)] sm:px-5">
        <ChevronRight className={cx('size-4 shrink-0 text-slate-500 transition-transform duration-200', aberto && 'rotate-90 text-gelo')} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
            <b className="shrink-0 text-tinta">{p.numero || 'sem número'}</b>
            <span className="line-clamp-2 text-sm text-slate-700 sm:truncate">{p.cliente?.nome || p.clientePdf.nome || 'cliente não identificado'}</span>
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {[dataBR(p.data), `${nTodos} ${nTodos === 1 ? 'item' : 'itens'}`, brl(tot), p.arquivos.join(', ')].filter(Boolean).join(' · ')}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">{rascunho}{estado}</div>
        </div>
        <div className="hidden shrink-0 flex-wrap justify-end gap-1.5 sm:flex">{rascunho}{estado}</div>
      </button>

      {aberto && <div className="surge border-t border-slate-200/80 px-4 pt-4 pb-4 sm:px-5 sm:pb-5">
      <div className="flex flex-wrap items-end gap-3">
        <Rotulo titulo="Pedido nº" className="w-40">
          <Entrada value={p.numero} disabled={bloqueado} onChange={(e) => { const v = e.target.value; alterar((d) => { d.numero = v; }); }} className="font-medium" />
        </Rotulo>
        <div className="min-w-0 flex-1 truncate pb-2 text-xs text-slate-500">{p.arquivos.length ? `de ${p.arquivos.join(', ')}` : ''}</div>
      </div>

      {/* cliente, data, prazo, pagamento */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_150px_110px_180px]">
        <div className="sm:col-span-2 lg:col-span-1">
          <span className="text-xs font-medium text-slate-600">Cliente no Conta Azul</span>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <Etiqueta status={p.statusCliente} />
            {p.cliente
              ? <><b className="text-tinta">{p.cliente.nome}</b> <span className="text-xs text-slate-500">{fmtDoc(p.cliente.documento)}</span></>
              : <span className="text-slate-700">No PDF: <b>{[p.clientePdf?.nome, ...(p.clientePdf?.documentos || []).map(fmtDoc)].filter(Boolean).join(' · ') || 'não identificado'}</b></span>}
          </div>
          {!p.cliente && !feito && <Sugestoes lista={p.candidatosCliente} aoEscolher={escolherCliente} />}
          {!feito && (
            <BuscaContaAzul<ClienteCA> url="/api/clientes" placeholder="Buscar cliente por nome ou CNPJ/CPF…" desativado={bloqueado}
              mostrar={(c) => <>{c.nome} <small className="text-slate-500">{fmtDoc(c.documento)}</small></>} aoEscolher={escolherCliente} />
          )}
        </div>
        <Rotulo titulo="Data do orçamento">
          <Entrada type="date" value={p.data} disabled={bloqueado} onChange={(e) => { const v = e.target.value; if (v) alterar((d) => { d.data = v; }); }} />
        </Rotulo>
        <Rotulo titulo="Prazo (dias)">
          <EntradaNumero valor={p.prazo} min={0} step={1} disabled={bloqueado} aoMudar={(n) => alterar((d) => { d.prazo = Math.max(0, Math.round(Number(n) || 0)); })} />
        </Rotulo>
        <Rotulo titulo="Forma de pagamento">
          <Selecao value={p.tipoPagamento} disabled={bloqueado} onChange={(e) => { const v = e.target.value as TipoPagamento; alterar((d) => { d.tipoPagamento = v; }); }}>
            {Object.entries(TIPOS_PAGAMENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Selecao>
        </Rotulo>
      </div>

      {/* itens */}
      <div className="mt-5">
        <div className={cx('hidden border-b border-slate-200 pb-2 text-xs font-medium text-slate-500', GRADE)}>
          <span><Caixinha title="marcar/desmarcar todos" marcado={pendentes.length > 0 && pendentes.every((i) => i.selecionado)} parcial={pendentes.some((i) => i.selecionado)}
            disabled={!pendentes.length || bloqueado} aoMudar={(v) => alterar((d) => { aEnviar(d).forEach((i) => { i.selecionado = v; }); })} /></span>
          <span>Cód.</span><span>Descrição no PDF</span><span>Produto no Conta Azul</span>
          <span className="text-right">Qtd</span><span className="text-right">Valor un.</span><span className="text-right">Total</span>
        </div>
        <label className="mb-2 flex items-center gap-2 text-xs text-slate-600 md:hidden">
          <Caixinha marcado={pendentes.length > 0 && pendentes.every((i) => i.selecionado)} parcial={pendentes.some((i) => i.selecionado)}
            disabled={!pendentes.length || bloqueado} aoMudar={(v) => alterar((d) => { aEnviar(d).forEach((i) => { i.selecionado = v; }); })} />
          marcar/desmarcar todos os itens
        </label>
        <div className="flex flex-col gap-2 md:gap-0 md:divide-y md:divide-slate-100">
          {p.itens.filter((i) => !i.removido).map((i) => (
            <LinhaItem key={i.id} i={i} bloqueado={bloqueado || !!i.enviadoNo}
              mudar={(fn) => mudarItem(i.id, fn)} escolher={(prod) => escolherProduto(i.id, prod)} />
          ))}
        </div>
        {!feito && <Botao variante="link" className="mt-2 text-sm" disabled={bloqueado} onClick={() => alterar((d) => { d.itens.push(novoItem()); })}>+ adicionar item</Botao>}
      </div>

      {!!p.conferencia?.notas.length && !feito && (
        <Aviso tipo="alerta" className="mt-4 whitespace-normal">
          <div className="flex flex-wrap items-start gap-2">
            <b className="mr-auto">Conferência automática da leitura:</b>
            <Botao variante="link" className="text-xs" onClick={() => alterar((d) => { if (d.conferencia) d.conferencia.notas = []; })}>já conferi</Botao>
          </div>
          <ul className="mt-1 list-disc pl-5">{p.conferencia.notas.map((x) => <li key={x}>{x}</li>)}</ul>
        </Aviso>
      )}

      {pend.length > 0 && !feito && (
        <Aviso tipo="alerta" className="mt-4 whitespace-normal">
          <b>Antes de enviar ao Conta Azul:</b>
          <ul className="mt-1 list-disc pl-5">{pend.map((x) => <li key={x}>{x}</li>)}</ul>
        </Aviso>
      )}

      {p.envios.length > 0 && (
        <Aviso tipo="sucesso" className="mt-4 whitespace-normal">
          {p.envios.map((e) => (
            <div key={`${e.numeroVenda}-${e.em}`}>
              ✓ Orçamento nº <b>{e.numeroVenda}</b> criado{e.em ? ` em ${dataHora(e.em)}` : ''}{e.qtdItens ? ` com ${e.qtdItens} item(ns)` : ''}{e.total != null ? ` (${brl(e.total)})` : ''}
            </div>
          ))}
          {feito ? <div>Todos os itens deste pedido já estão em orçamentos.</div> : <div>Ainda faltam <b>{pendentes.length}</b> item(ns) deste pedido.</div>}
        </Aviso>
      )}
      {p.erroEnvio && <Aviso tipo="erro" className="mt-4">{p.erroEnvio}</Aviso>}

      {/* rodapé */}
      <div className="mt-4 flex flex-col gap-3 border-t border-slate-200/80 pt-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="text-sm text-slate-700 sm:mr-auto">
          {!feito && <>
            {inteiro ? 'Total' : <>Total dos <b>{nMarc}</b> de {nTodos} itens marcados</>}: <b className="text-tinta">{brl(tot)}</b>
            {dif !== 0 && <small className="ml-1 text-slate-500">(no PDF: {brl(p.totalPdf)} — diferença de {brl(dif)} por arredondar o preço do pote)</small>}
            {p.conferencia?.totalDeclarado != null && !p.conferencia.notas.some((n) => /total do PDF/.test(n)) && inteiro && (
              <small className="ml-1 text-emerald-700" title="a soma dos itens lidos bate com o total escrito no PDF">✓ confere com o total do PDF</small>
            )}
          </>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {!feito && <Botao variante="link" className="text-sm text-red-700 dark:text-red-400" onClick={descartar} disabled={bloqueado}>{descartando ? <><Giro /> Descartando…</> : 'Descartar rascunho'}</Botao>}
          <Botao onClick={rebuscar} disabled={rebuscando || bloqueado}>{rebuscando ? <><Giro /> Buscando…</> : 'Buscar produtos de novo'}</Botao>
          <Botao variante="primario" onClick={enviar} disabled={!!pend.length || bloqueado}>
            {enviando ? <><Giro /> Enviando…</> : inteiro ? 'Criar orçamento' : `Criar orçamento com ${nMarc} item(ns)`}
          </Botao>
        </div>
      </div>
      </div>}
    </article>
  );
});

function LinhaItem({ i, bloqueado, mudar, escolher }: { i: ItemPedido; bloqueado: boolean; mudar: (fn: (i: ItemPedido) => void) => void; escolher: (p: ProdutoCA) => void }) {
  return (
    <div className={cx('rounded-xl border border-tinta/12 bg-tinta/[0.04] p-3 md:rounded-none md:border-0 md:bg-transparent md:px-0 md:py-2.5', GRADE,
      i.enviadoNo && 'bg-emerald-400/10', !i.enviadoNo && !i.selecionado && 'opacity-55')}>
      {/* marcar */}
      <div className="mb-2 flex items-center gap-2 md:mb-0 md:pt-2">
        {i.enviadoNo
          ? <Etiqueta status="codigo" title={`já está no orçamento nº ${i.enviadoNo.numeroVenda}`}>✓ nº {i.enviadoNo.numeroVenda}</Etiqueta>
          : <Caixinha title="incluir no próximo orçamento" marcado={i.selecionado} disabled={bloqueado} aoMudar={(v) => mudar((x) => { x.selecionado = v; })} />}
        <span className="text-xs text-slate-500 md:hidden">{i.enviadoNo ? 'já enviado' : 'incluir no próximo orçamento'}</span>
      </div>
      {/* código + descrição */}
      <div className="grid grid-cols-[92px_1fr] gap-2 md:contents">
        <input aria-label="Código" value={i.codigo} disabled={bloqueado} onChange={(e) => { const v = e.target.value; mudar((x) => { x.codigo = v; x.alerta = null; }); }} className={cx(classeCampo, 'h-8 text-[13px]')} />
        <div>
          <input aria-label="Descrição" value={i.descricao} disabled={bloqueado} onChange={(e) => { const v = e.target.value; mudar((x) => { x.descricao = v; x.alerta = null; }); }} className={cx(classeCampo, 'h-8 text-[13px]')} />
          {i.caixas != null
            ? <small className="mt-0.5 block text-[11px] text-slate-500">no PDF: {i.caixas.toLocaleString('pt-BR')} {i.embalagem} × {brl(i.precoCaixa)} → em potes</small>
            : i.embalagem ? <small className="mt-0.5 block text-[11px] text-slate-500">emb.: {i.embalagem}</small> : null}
          {i.alerta && (
            <small className="mt-0.5 flex items-start gap-1.5 text-[11px] leading-4 text-amber-700">
              <span>⚠ {i.alerta}</span>
              {!bloqueado && <button type="button" className="shrink-0 underline hover:text-tinta" onClick={() => mudar((x) => { x.alerta = null; })}>conferido</button>}
            </small>
          )}
        </div>
      </div>
      {/* produto no Conta Azul */}
      <div className="mt-2 min-w-0 md:mt-0 md:pt-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <Etiqueta status={i.status} />
          {i.produto && <><span className="font-medium text-tinta">{i.produto.nome}</span>{i.produto.codigo && <small className="text-slate-500">({i.produto.codigo})</small>}</>}
        </div>
        {!i.produto && !bloqueado && <Sugestoes lista={i.candidatos} aoEscolher={escolher} titulo={(c) => c.codigo} />}
        {!bloqueado && (
          <BuscaContaAzul<ProdutoCA> url="/api/produtos" placeholder={i.produto ? 'Trocar produto…' : 'Buscar produto no Conta Azul…'}
            mostrar={(c) => <>{c.nome} <small className="text-slate-500">{c.codigo}</small></>} aoEscolher={escolher} />
        )}
      </div>
      {/* quantidade, valor, total */}
      <div className="mt-2 grid grid-cols-3 gap-2 md:contents">
        <label className="md:block"><span className="text-[11px] text-slate-500 md:hidden">Qtd</span>
          <EntradaNumero valor={i.quantidade} min={0} disabled={bloqueado} aoMudar={(n) => mudar((x) => { x.quantidade = Number(n) || 0; x.alerta = null; })} className="h-8 text-[13px]" /></label>
        <label className="md:block"><span className="text-[11px] text-slate-500 md:hidden">Valor un.</span>
          <EntradaNumero valor={i.valor} min={0} step={0.01} disabled={bloqueado} aoMudar={(n) => mudar((x) => { x.valor = Number(n) || 0; x.alerta = null; })} className="h-8 text-[13px]" /></label>
        <div className="text-right"><span className="block text-[11px] text-slate-500 md:hidden">Total</span>
          <span className="inline-block pt-1.5 text-sm font-medium text-tinta tabular-nums">{brl(i.quantidade * i.valor)}</span></div>
      </div>
    </div>
  );
}
