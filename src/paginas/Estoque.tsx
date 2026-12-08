// Estoque: foto/PDF do relatório -> conferência -> planilha de inventário do Conta Azul -> conferir saldos -> histórico.
// (Mesmo fluxo do site antigo. A conferência fica salva no servidor e é a mesma para toda a equipe.)
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { produtoConfirmado } from '../../shared/regras';
import type { ItemEstoque, ProdutoCA, RelatorioEstoque, StatusCasamento } from '../../shared/tipos';
import { confirmar } from '../components/confirmar';
import { Aviso, Botao, BuscaContaAzul, Caixinha, Carregando, Cartao, EntradaNumero, Etiqueta, Giro, Sugestoes, Titulo, ZonaArquivo, cx } from '../components/ui';
import { api, ErroApi, mensagem } from '../lib/api';
import { dataBR, dataHora, fmtN } from '../lib/formato';
import { baixar, preencherPlanilhaInventario } from '../lib/planilha';

type Casamento = { status: StatusCasamento; produto: ProdutoCA | null; candidatos: ProdutoCA[] };
type Lido = { data: string | null; titulo: string; arquivo: string; modelo?: string; itens: { codigo: string; descricao: string; caixas: number; potes: number; detalhe: string; casamento: Casamento }[] };
type Historico = { id: string; tipo: string; em: string; usuario: string | null; relatorio: string | null; arquivo: string | null; conferidoEm: string | null; itens: { produto: string; codigo?: string; antes: number | null; pedido: number; depois: number | null; ok: boolean | null; erro: string | null }[] };
type Msg = { tipo: 'erro' | 'alerta' | 'sucesso'; texto: React.ReactNode } | null;

const preparar = (r: Lido): RelatorioEstoque => ({
  data: r.data, titulo: r.titulo, arquivo: r.arquivo, modelo: r.modelo,
  itens: r.itens.map((i) => ({
    codigo: i.codigo, descricao: i.descricao, caixas: i.caixas, potes: i.potes, detalhe: i.detalhe,
    codigoPdf: i.codigo, descricaoPdf: i.descricao,
    produto: i.casamento?.produto || null, status: i.casamento?.status || 'nao_encontrado', candidatos: i.casamento?.candidatos || [],
    novo: i.potes || i.caixas || 0, marcado: true, resultado: null,
  })),
});

const pendentesDe = (rel: RelatorioEstoque | null) => (rel ? rel.itens.filter((i) => !i.resultado?.ok) : []);
const marcadosDe = (rel: RelatorioEstoque | null) => pendentesDe(rel).filter((i) => i.marcado);
function problemas(rel: RelatorioEstoque | null) {
  const l: string[] = [];
  for (const i of marcadosDe(rel)) {
    if (!produtoConfirmado(i)) l.push(i.status === 'sugestao'
      ? `Confirme o produto de “${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''}: há produtos parecidos, mas não idênticos.`
      : `“${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''} NÃO está cadastrado no Conta Azul. Cadastre-o e clique em “Buscar produtos de novo”, escolha outro ou desmarque.`);
    if (i.novo === '' || !(Number(i.novo) >= 0)) l.push(`Quantidade inválida em “${i.descricao}”.`);
  }
  return l;
}

export function Estoque() {
  const qc = useQueryClient();
  const [rel, setRel] = useState<RelatorioEstoque | null>(null);
  const [carregado, setCarregado] = useState(false);
  const versao = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const relRef = useRef(rel);
  const [lendo, setLendo] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [resPlanilha, setResPlanilha] = useState<Msg | 'carregando'>(null);
  const [rebuscando, setRebuscando] = useState(false);
  const [conferindo, setConferindo] = useState(false);
  const historico = useQuery({ queryKey: ['estoque-historico'], queryFn: () => api<Historico[]>('/api/estoque/historico') });

  useEffect(() => {
    api<{ versao: number; relatorio: RelatorioEstoque | null }>('/api/estoque/conferencia')
      .then((r) => { versao.current = r.versao; relRef.current = r.relatorio; setRel(r.relatorio); })
      .catch((e) => setMsg({ tipo: 'erro', texto: mensagem(e) }))
      .finally(() => setCarregado(true));
  }, []);

  // ---------- salvar a conferência (continua de onde parou, em qualquer computador) ----------
  const gravar = async () => {
    try {
      const r = await api<{ versao: number }>('/api/estoque/conferencia', { method: 'PUT', corpo: { versao: versao.current, relatorio: relRef.current } });
      versao.current = r.versao;
    } catch (e) {
      if (e instanceof ErroApi && e.status === 409) { versao.current = (e.dados.atual as { versao: number }).versao; return gravar(); } // vale o desta tela
    }
  };
  const mudar = (novo: RelatorioEstoque | null) => {
    relRef.current = novo; setRel(novo);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = undefined; void gravar(); }, 800);
  };
  const mudarItens = (fn: (itens: ItemEstoque[]) => void) => {
    if (!relRef.current) return;
    const novo = structuredClone(relRef.current);
    fn(novo.itens);
    mudar(novo);
  };
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void gravar(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- leitura ----------
  const ler = async (f?: File) => {
    if (!f) return;
    if (rel && rel.itens.some((i) => !i.resultado?.ok) && !(await confirmar({ titulo: 'Trocar o relatório?', texto: 'Já existe um relatório em conferência na tela. Trocar pelo novo?', ok: 'Trocar' }))) return;
    setLendo(true); setMsg(null);
    try {
      const { lerImagem, lerPdf } = await import('../lib/leitura');
      const leitura = /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? await lerPdf(f) : await lerImagem(f);
      const fd = new FormData();
      fd.append('arquivo', f);
      fd.append('leitura', JSON.stringify(leitura));
      mudar(preparar(await api<Lido>('/api/estoque/ler', { form: fd })));
      setResPlanilha(null);
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    finally { setLendo(false); }
  };

  const escolher = (k: number, p: ProdutoCA) => mudarItens((l) => { l[k].produto = p; l[k].status = 'manual'; });

  const rebuscar = async () => {
    if (!rel) return;
    setRebuscando(true);
    try {
      const r = await api<{ casamento: Casamento }[]>('/api/estoque/casar', { corpo: { itens: rel.itens.map((i) => ({ codigo: i.codigoPdf, descricao: i.descricaoPdf })) } });
      mudarItens((itens) => r.forEach((n, k) => {
        const i = itens[k];
        if (!i || i.resultado?.ok) return;
        if (!produtoConfirmado(i) || i.status === 'sugestao') { i.produto = n.casamento.produto; i.status = n.casamento.status; i.candidatos = n.casamento.candidatos; }
        else if (i.produto && n.casamento.produto?.id === i.produto.id) i.produto.estoque = n.casamento.produto.estoque; // saldo atualizado
      }));
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setRebuscando(false);
  };

  // ---------- passo 2: preencher a planilha de inventário (no navegador) ----------
  const planilha = async (f?: File) => {
    if (!f || !rel) return;
    const itens = marcadosDe(rel);
    setResPlanilha('carregando');
    try {
      const r = await preencherPlanilhaInventario(f, itens.map((i) => ({ sku: i.produto!.codigo, nome: i.produto!.nome, quantidade: Number(i.novo) })));
      const nome = 'inventario-preenchido.xlsx';
      baixar(r.arquivo, nome);
      await api('/api/estoque/planilha', {
        corpo: {
          relatorio: { data: rel.data, arquivo: rel.arquivo }, faltando: r.faltando,
          itens: itens.map((i) => ({ idProduto: i.produto!.id, nome: i.produto!.nome, quantidade: Number(i.novo), estoqueAntes: i.produto!.estoque, codigoPdf: i.codigoPdf, descricaoPdf: i.descricaoPdf })),
        },
      });
      // só as linhas marcadas que foram para a planilha (mesma ordem do relatório)
      const indices = rel.itens.map((i, k) => (itens.includes(i) ? k : -1)).filter((k) => k >= 0);
      mudarItens((l) => indices.forEach((k) => { const i = l[k]; i.naPlanilha = !r.faltando.includes(i.produto!.nome); i.resultado = null; }));
      setResPlanilha({
        tipo: 'sucesso', texto: <>
          ✓ Planilha preenchida e baixada: <b>{nome}</b><br />
          {r.preenchidos} produto(s) com quantidade · {r.removidos} produto(s) fora do relatório removidos da planilha (o estoque deles não muda).
          {r.faltando.length > 0 && <><br /><b>Atenção:</b> não estavam na planilha exportada: {r.faltando.join(', ')}. Exporte de novo com “Adicionar todos os produtos cadastrados”.</>}
        </>,
      });
      qc.invalidateQueries({ queryKey: ['estoque-historico'] });
    } catch (e) { setResPlanilha({ tipo: 'erro', texto: mensagem(e) }); }
  };

  // ---------- passo 3: conferir (só leitura) ----------
  const conferir = async () => {
    if (!rel) return;
    const itens = rel.itens.filter((i) => i.naPlanilha && i.produto);
    setConferindo(true);
    try {
      const r = await api<{ idProduto: string; saldo: number | null; ok: boolean }[]>('/api/estoque/conferir', { corpo: { itens: itens.map((i) => ({ idProduto: i.produto!.id, nome: i.produto!.nome, quantidade: Number(i.novo) })) } });
      mudarItens((l) => r.forEach((x) => {
        const i = l.find((y) => y.naPlanilha && y.produto?.id === x.idProduto);
        if (!i) return;
        i.produto!.estoque = x.saldo;
        i.resultado = { ok: x.ok, erro: x.ok ? null : `No Conta Azul está ${fmtN(x.saldo)}. Confira se clicou em “Concluir inventário”.` };
        if (x.ok) i.marcado = false;
      }));
      const dif = r.filter((x) => !x.ok).length;
      setMsg(dif
        ? { tipo: 'alerta', texto: <><b>{dif} produto(s) ainda com saldo diferente do relatório.</b> Se você já importou a planilha, confira se clicou em <b>Concluir inventário</b> — sem isso o Conta Azul não muda o estoque.</> }
        : { tipo: 'sucesso', texto: `✓ Todos os ${r.length} produto(s) da planilha estão com o saldo igual ao relatório no Conta Azul.` });
      qc.invalidateQueries({ queryKey: ['estoque-historico'] });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setConferindo(false);
  };

  const prob = problemas(rel);
  const nMarc = marcadosDe(rel).length;
  const pend = pendentesDe(rel);
  const feitos = rel ? rel.itens.filter((i) => i.resultado?.ok).length : 0;

  return (
    <div>
      <Titulo titulo="Estoque" descricao="Leia o relatório de estoque, confira os produtos e lance no Conta Azul pelo inventário via planilha." />
      <ZonaArquivo aceita="image/*,application/pdf" desativado={lendo} titulo="Envie a foto ou o PDF do relatório de estoque"
        detalhe="arraste aqui ou clique para escolher · no celular dá para tirar a foto na hora" aoEscolher={(f) => ler(f[0])} />
      {lendo && <Aviso className="mt-4"><span className="flex items-center gap-2"><Giro /> Lendo o relatório e procurando os produtos no Conta Azul…</span></Aviso>}
      {msg && <Aviso tipo={msg.tipo} className="mt-4">{msg.texto}</Aviso>}
      {!carregado && <Carregando />}

      {rel && (
        <Cartao className="mt-4">
          <div className="flex flex-wrap items-baseline gap-2">
            <div className="text-sm text-slate-700"><b className="text-tinta">{rel.titulo || 'Relatório de estoque'}</b>{rel.data ? ` · ${dataBR(rel.data)}` : ''} · <span className="text-xs text-slate-500">{rel.arquivo}</span></div>
            {feitos === rel.itens.length && <Botao variante="link" className="ml-auto text-sm" onClick={() => mudar(null)}>tirar este relatório da tela</Botao>}
          </div>
          <p className="mt-2 text-sm text-slate-600">
            <b>{rel.itens.length}</b> produto(s) no relatório · <b>{rel.itens.filter(produtoConfirmado).length}</b> com produto do Conta Azul · <b>{rel.itens.filter((i) => i.naPlanilha).length}</b> na planilha · <b>{feitos}</b> conferido(s) no Conta Azul · total {fmtN(rel.itens.reduce((s, i) => s + (Number(i.novo) || 0), 0))} potes
          </p>

          <div className="mt-4">
            <div className="hidden grid-cols-[28px_80px_minmax(0,1.2fr)_minmax(0,1.5fr)_90px_104px_80px_minmax(0,1fr)] items-end gap-3 border-b border-slate-200 pb-2 text-xs font-medium text-slate-500 lg:grid">
              <Caixinha title="marcar/desmarcar todos" marcado={pend.length > 0 && pend.every((i) => i.marcado)} parcial={pend.some((i) => i.marcado)} aoMudar={(v) => mudarItens((l) => l.forEach((i) => { if (!i.resultado?.ok) i.marcado = v; }))} />
              <span>Cód.</span><span>Produto no relatório</span><span>Produto no Conta Azul</span>
              <span className="text-right">Estoque atual<br /><small>Conta Azul</small></span><span className="text-right">Novo estoque<br /><small>potes</small></span><span className="text-right">Diferença</span><span>Resultado</span>
            </div>
            <label className="mb-2 flex items-center gap-2 text-xs text-slate-600 lg:hidden">
              <Caixinha marcado={pend.length > 0 && pend.every((i) => i.marcado)} parcial={pend.some((i) => i.marcado)} aoMudar={(v) => mudarItens((l) => l.forEach((i) => { if (!i.resultado?.ok) i.marcado = v; }))} />
              marcar/desmarcar todos
            </label>
            <div className="flex flex-col gap-2 lg:gap-0 lg:divide-y lg:divide-slate-100">
              {rel.itens.map((i, k) => <LinhaEstoque key={k} i={i}
                marcar={(v) => mudarItens((l) => { l[k].marcado = v; })}
                novo={(n) => mudarItens((l) => { l[k].novo = n; })}
                escolher={(p) => escolher(k, p)} />)}
            </div>
          </div>

          {prob.length > 0 && (
            <Aviso tipo="alerta" className="mt-4 whitespace-normal"><b>Antes de atualizar no Conta Azul:</b><ul className="mt-1 list-disc pl-5">{prob.map((x) => <li key={x}>{x}</li>)}</ul></Aviso>
          )}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <small className="text-slate-600 sm:mr-auto">O estoque novo é a quantidade em potes do relatório (o Conta Azul controla por unidade). Dá para corrigir antes.</small>
            <Botao onClick={rebuscar} disabled={rebuscando}>{rebuscando ? <><Giro /> Buscando…</> : 'Buscar produtos de novo'}</Botao>
          </div>

          <div className="mt-6 rounded-xl border border-marca-100 bg-marca-50/60 p-4">
            <h3 className="text-sm font-semibold text-tinta">Como lançar no Conta Azul <small className="font-normal text-slate-500">(inventário via planilha — o jeito que o Conta Azul aceita)</small></h3>
            <Passo n={1}>No Conta Azul: <b>Estoque → Inventários → Novo inventário via planilha</b>. Preencha descrição e responsável, clique em <b>Continuar</b>, escolha <b>Adicionar todos os produtos cadastrados</b> e clique em <b>Exportar planilha</b>.</Passo>
            <Passo n={2}>
              Envie aqui a planilha que baixou. O site preenche a coluna “Quantidade inventariada” com os <b>{nMarc}</b> produtos marcados e <b>remove os outros</b> (para não zerar o estoque deles).
              <div className="mt-2">
                <label className={cx('inline-flex h-9 cursor-pointer items-center rounded-lg bg-marca-600 px-3.5 text-sm font-medium text-white hover:bg-marca-700', (prob.length > 0 || !nMarc || resPlanilha === 'carregando') && 'pointer-events-none opacity-50')}>
                  Enviar planilha do Conta Azul
                  <input type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={prob.length > 0 || !nMarc}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void planilha(f); }} />
                </label>
              </div>
              {resPlanilha === 'carregando' && <Aviso className="mt-2"><span className="flex items-center gap-2"><Giro /> Preenchendo a planilha…</span></Aviso>}
              {resPlanilha && resPlanilha !== 'carregando' && <Aviso tipo={resPlanilha.tipo} className="mt-2 whitespace-normal">{resPlanilha.texto}</Aviso>}
            </Passo>
            <Passo n={3}>
              No Conta Azul, na mesma tela do inventário: <b>Escolha um arquivo</b> → selecione o <b>inventario-preenchido.xlsx</b> → <b>Importar planilha</b> → <b>Concluir inventário</b>. Depois volte aqui e confira:
              <div className="mt-2"><Botao onClick={conferir} disabled={conferindo || !rel.itens.some((i) => i.naPlanilha && !i.resultado?.ok)}>{conferindo ? <><Giro /> Conferindo…</> : 'Conferir saldos no Conta Azul'}</Botao></div>
            </Passo>
          </div>
        </Cartao>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold text-tinta">Histórico de atualizações de estoque</h2>
      {historico.data && !historico.data.length && <p className="text-sm text-slate-600">Nenhuma atualização de estoque feita ainda.</p>}
      <div className="flex flex-col gap-2">
        {historico.data?.map((e) => {
          const ok = e.itens.filter((x) => x.ok).length;
          const status = e.tipo === 'planilha'
            ? (e.conferidoEm ? <><b>{ok}</b> de {e.itens.length} conferido(s) no Conta Azul</> : `planilha com ${e.itens.length} produto(s) · aguardando conferência`)
            : <><b>{ok}</b> de {e.itens.length} produto(s) atualizados (integração)</>;
          return (
            <details key={e.id} className="vidro group rounded-xl">
              <summary className="flex cursor-pointer flex-wrap gap-x-6 gap-y-1 px-4 py-3 text-sm text-slate-700">
                <span>{dataHora(e.em)}</span><span>Relatório {e.relatorio ? dataBR(e.relatorio) : '—'}</span><span>{status}</span><span className="sm:ml-auto">{e.usuario}</span>
              </summary>
              <div className="overflow-x-auto px-4 pb-3">
                <table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th className="py-1.5 font-medium">Produto</th><th className="text-right font-medium">Antes</th><th className="text-right font-medium">Relatório / Conta Azul</th><th className="pl-4 font-medium">Resultado</th></tr></thead>
                  <tbody>
                    {e.itens.map((x, k) => (
                      <tr key={k} className="border-b border-slate-100 last:border-0">
                        <td className="py-1.5">{x.produto}{x.codigo && <small className="ml-1 text-slate-500">cód. {x.codigo}</small>}</td>
                        <td className="text-right tabular-nums">{fmtN(x.antes)}</td>
                        <td className="text-right tabular-nums">{fmtN(x.pedido)}{x.depois != null && x.depois !== x.pedido ? ` / ${fmtN(x.depois)}` : ''}</td>
                        <td className="pl-4">{x.ok ? <Etiqueta status="codigo">✓ conferido</Etiqueta> : x.ok === null ? <><Etiqueta status="memoria">na planilha</Etiqueta> <small className="text-slate-500">{x.erro}</small></> : <><Etiqueta status="nao_encontrado">✗ diferente</Etiqueta> <small className="text-slate-500">{x.erro}</small></>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="mt-3 flex gap-3 text-sm leading-6 text-slate-700">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-marca-600 text-xs font-semibold text-white">{n}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function LinhaEstoque({ i, marcar, novo, escolher }: { i: ItemEstoque; marcar: (v: boolean) => void; novo: (n: number | '') => void; escolher: (p: ProdutoCA) => void }) {
  const feito = !!i.resultado?.ok;
  const atual = i.produto?.estoque;
  const dif = atual != null && i.novo !== '' ? Number(i.novo) - atual : null;
  return (
    <div className={cx('grid grid-cols-2 gap-2 rounded-xl border border-slate-200/80 bg-white/60 p-3 lg:grid-cols-[28px_80px_minmax(0,1.2fr)_minmax(0,1.5fr)_90px_104px_80px_minmax(0,1fr)] lg:items-start lg:gap-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-0 lg:py-2.5',
      feito && 'bg-emerald-50/60', !feito && !i.marcado && 'opacity-55')}>
      <div className="col-span-2 flex items-center gap-2 lg:col-span-1 lg:pt-1">
        {feito ? <span className="text-emerald-700">✓</span> : <Caixinha marcado={i.marcado} aoMudar={marcar} />}
        <b className="text-sm lg:hidden">{i.codigo || '—'}</b>
      </div>
      <b className="hidden pt-1 text-sm lg:block">{i.codigo || '—'}</b>
      <div className="col-span-2 text-sm lg:col-span-1 lg:pt-1">
        {i.descricao}
        <small className="block text-[11px] text-slate-500">{i.caixas ? `${fmtN(i.caixas)} cx` : ''}{i.detalhe ? ` · ${i.detalhe}` : ''}</small>
      </div>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <Etiqueta status={i.status} />
          {i.produto && <><span className="font-medium text-tinta">{i.produto.nome}</span>{i.produto.codigo && <small className="text-slate-500">({i.produto.codigo})</small>}</>}
        </div>
        {!i.produto && <Sugestoes lista={i.candidatos} aoEscolher={escolher} />}
        {!feito && <BuscaContaAzul<ProdutoCA> url="/api/produtos" placeholder={i.produto ? 'Trocar produto…' : 'Buscar produto no Conta Azul…'}
          mostrar={(c) => <>{c.nome} <small className="text-slate-500">{c.codigo}{c.estoque != null ? ` · estoque ${fmtN(c.estoque)}` : ''}</small></>} aoEscolher={escolher} />}
      </div>
      <div className="text-sm lg:pt-1.5 lg:text-right"><span className="block text-[11px] text-slate-500 lg:hidden">Estoque atual</span><span className="tabular-nums">{fmtN(atual)}</span></div>
      <label><span className="block text-[11px] text-slate-500 lg:hidden">Novo estoque (potes)</span>
        <EntradaNumero valor={i.novo} vazio min={0} disabled={feito} aoMudar={novo} className="h-8 text-[13px]" /></label>
      <div className="text-sm lg:pt-1.5 lg:text-right"><span className="block text-[11px] text-slate-500 lg:hidden">Diferença</span>
        <span className={cx('tabular-nums font-medium', dif != null && dif > 0 && 'text-emerald-700', dif != null && dif < 0 && 'text-red-700')}>{dif == null ? '—' : (dif > 0 ? '+' : '') + fmtN(dif)}</span></div>
      <div className="col-span-2 text-sm lg:col-span-1 lg:pt-1">
        {i.resultado ? (i.resultado.ok ? <Etiqueta status="codigo">✓ conferido</Etiqueta> : <Etiqueta status="nao_encontrado">✗ diferente</Etiqueta>) : i.naPlanilha ? <Etiqueta status="memoria">na planilha</Etiqueta> : null}
        {i.resultado && !i.resultado.ok && <small className="block text-[11px] text-red-700">{i.resultado.erro}</small>}
        {feito && <small className="block text-[11px] text-slate-500">saldo igual ao relatório</small>}
      </div>
    </div>
  );
}
