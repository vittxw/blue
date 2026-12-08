// Pedidos: mesmas funções do site antigo, com a lista guardada no servidor e compartilhada pela equipe.
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { aEnviar, chaveItem, completo, itemOk, marcados, pendencias, pronto } from '../../shared/regras';
import type { DadosPedido, EventoLeitura, PedidoRegistro, ProdutoCA } from '../../shared/tipos';
import { confirmar } from '../components/confirmar';
import { LeituraAoVivo } from '../components/LeituraAoVivo';
import { Aviso, Botao, Entrada, EsqueletoPedidos, Giro, Selecao, Titulo, ZonaArquivo, cx } from '../components/ui';
import { receber } from '../lib/entrega';
import { marcarMeu, naIlha } from '../lib/ilha';
import { api, apiAoVivo, ErroApi, mensagem } from '../lib/api';
import { inicial, leituraReducer, type AcaoLeitura, type EstadoLeitura } from '../lib/leituraAoVivo';
import { usePedidos, useStatusCA } from '../lib/consultas';
import { brl } from '../lib/formato';
import { juntar } from '../lib/juntar';
import { PedidoCartao } from './PedidoCartao';

type Casamento = { status: DadosPedido['statusCliente']; produto: ProdutoCA | null; candidatos: ProdutoCA[] };
type Filtro = 'todos' | 'pendencia' | 'prontos' | 'parciais' | 'enviados';
type RespostaEnvio = { ok: true; repetido: boolean; numeroVenda: string; total: number; pedido: PedidoRegistro };

const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function Pedidos() {
  const qc = useQueryClient();
  const consulta = usePedidos();
  const status = useStatusCA();

  // pedidos alterados nesta tela que ainda não voltaram do servidor
  const [locais, setLocais] = useState<Record<string, PedidoRegistro>>({});
  const locaisRef = useRef(locais);
  const sujos = useRef(new Set<string>());
  const salvando = useRef(new Map<string, Promise<void>>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chaves = useRef(new Map<string, string>()); // chave de idempotência de cada envio
  const [salvo, setSalvo] = useState('');
  const [importando, setImportando] = useState(false);
  const [avisos, setAvisos] = useState<{ tipo: 'alerta' | 'erro'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState<Set<string>>(new Set());
  const [enviandoTodos, setEnviandoTodos] = useState(false);
  const [descartando, setDescartando] = useState<Set<string>>(new Set());
  const [tirando, setTirando] = useState(false);
  const [rebuscando, setRebuscando] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [busca, setBusca] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const alternar = (id: string) => setAbertos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [produtoMassa, setProdutoMassa] = useState('');

  const servidor = consulta.data;
  const lista = useMemo(() => (servidor || []).map((p) => locais[p.id] ?? p), [servidor, locais]);
  const listaRef = useRef(lista);
  useLayoutEffect(() => { listaRef.current = lista; });

  const gravarLocais = (novo: Record<string, PedidoRegistro>) => { locaisRef.current = novo; setLocais(novo); };
  const minhasVersoes = useRef(new Set<string>()); // versões que esta tela mesma gravou
  const atualizarCache = (r: PedidoRegistro) => { minhasVersoes.current.add(`${r.id}:${r.versao}`); qc.setQueryData<PedidoRegistro[]>(['pedidos'], (l) => {
    const atual = l || [];
    return atual.some((p) => p.id === r.id) ? atual.map((p) => (p.id === r.id ? r : p)) : [...atual, r];
  }); };

  // quando o servidor já tem a versão desta tela, a cópia local não é mais necessária
  useEffect(() => {
    if (!servidor) return;
    const porId = new Map(servidor.map((p) => [p.id, p]));
    let mudou = false;
    const novo = { ...locaisRef.current };
    for (const [id, l] of Object.entries(novo)) {
      if (sujos.current.has(id) || salvando.current.has(id)) continue;
      const s = porId.get(id);
      if (!s || s.versao >= l.versao) { delete novo[id]; mudou = true; }
    }
    if (mudou) gravarLocais(novo);
  }, [servidor]);

  // ---------- salvar ----------
  const salvar = useCallback(async (id: string): Promise<void> => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const emAndamento = salvando.current.get(id);
    if (emAndamento) { await emAndamento; if (sujos.current.has(id)) return salvar(id); return; }
    const rec = locaisRef.current[id];
    if (!rec || !sujos.current.has(id)) return;
    sujos.current.delete(id);
    setSalvo('salvando…');
    const tarefa = (async () => {
      try {
        const r = await api<PedidoRegistro>(`/api/pedidos/${id}`, { method: 'PUT', corpo: { versao: rec.versao, dados: rec.dados } });
        const l = locaisRef.current[id];
        gravarLocais({ ...locaisRef.current, [id]: { ...r, dados: sujos.current.has(id) && l ? l.dados : r.dados } });
        atualizarCache(r);
        setSalvo(`salvo às ${hora()}`);
      } catch (e) {
        if (e instanceof ErroApi && e.status === 409 && e.dados.atual) {
          const atual = e.dados.atual as PedidoRegistro;
          const l = locaisRef.current[id] ?? rec;
          gravarLocais({ ...locaisRef.current, [id]: { ...atual, dados: juntar(l.dados, atual.dados) } });
          sujos.current.add(id);
          setSalvo(`juntei com as mudanças de ${atual.atualizadoPor || 'outra pessoa'}`);
          timers.current.set(id, setTimeout(() => void salvar(id), 0));
        } else if (e instanceof ErroApi && e.status === 404) {
          const novo = { ...locaisRef.current }; delete novo[id]; gravarLocais(novo);
          qc.invalidateQueries({ queryKey: ['pedidos'] });
          setSalvo(e.message);
        } else {
          sujos.current.add(id);
          setSalvo(`não salvou: ${mensagem(e)}`);
          timers.current.set(id, setTimeout(() => void salvar(id), 10_000)); // tenta de novo
        }
      } finally { salvando.current.delete(id); }
    })();
    salvando.current.set(id, tarefa);
    await tarefa;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salvarDepois = (id: string, ms = 1200) => {
    sujos.current.add(id);
    setSalvo('salvando…');
    clearTimeout(timers.current.get(id));
    timers.current.set(id, setTimeout(() => void salvar(id), ms));
  };

  // espera tudo deste pedido estar gravado (antes de enviar)
  const descarregar = async (id: string) => {
    for (let n = 0; n < 10 && (sujos.current.has(id) || salvando.current.has(id)); n++) await salvar(id);
  };

  useEffect(() => {
    const sair = (e: BeforeUnloadEvent) => {
      if (!sujos.current.size && !salvando.current.size) return;
      for (const id of sujos.current) void salvar(id);
      e.preventDefault();
    };
    window.addEventListener('beforeunload', sair);
    return () => window.removeEventListener('beforeunload', sair);
  }, [salvar]);
  useEffect(() => () => { for (const id of [...sujos.current]) void salvar(id); }, [salvar]); // saiu da tela: grava o que faltou

  // altera um pedido na tela e agenda o salvamento
  const alterar = useCallback((id: string, fn: (d: DadosPedido) => void, ms?: number) => {
    const base = locaisRef.current[id] ?? listaRef.current.find((p) => p.id === id);
    if (!base) return;
    const dados = structuredClone(base.dados);
    fn(dados);
    gravarLocais({ ...locaisRef.current, [id]: { ...base, dados } });
    salvarDepois(id, ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- escolher um produto vale para o mesmo item em todos os pedidos da tela ----------
  const escolherProduto = useCallback((pedidoId: string, itemId: string, produto: ProdutoCA) => {
    const dono = listaRef.current.find((p) => p.id === pedidoId);
    const item = dono?.dados.itens.find((i) => i.id === itemId);
    if (!item) return;
    const k = chaveItem(item);
    for (const p of listaRef.current) {
      const afeta = p.dados.itens.some((i) => !i.enviadoNo && (i.id === itemId || (chaveItem(i) === k && (!itemOk(i) || i.status === 'manual'))));
      if (!afeta) continue;
      alterar(p.id, (d) => {
        for (const i of d.itens) {
          if (i.enviadoNo) continue;
          if (i.id === itemId || (chaveItem(i) === k && !itemOk(i)) || (chaveItem(i) === k && i.status === 'manual')) { i.produto = produto; i.status = 'manual'; }
        }
      });
    }
  }, [alterar]);

  // ---------- importar (com a leitura ao vivo) ----------
  const [leitura, setLeitura] = useState<EstadoLeitura | null>(null);
  const mexer = useCallback((a: AcaoLeitura) => setLeitura((s) => (s ? leituraReducer(s, a) : s)), []);
  const recebido = (p: PedidoRegistro) => {
    marcarMeu(p.id);
    atualizarCache(p);
    // o pedido foi substituído pelo novo PDF: descarta a cópia local antiga
    if (locaisRef.current[p.id]) { sujos.current.delete(p.id); const novo = { ...locaisRef.current }; delete novo[p.id]; gravarLocais(novo); }
  };
  const importar = async (files: File[]) => {
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!pdfs.length) return;
    setImportando(true); setAvisos(null);
    setLeitura(inicial(pdfs.map((f) => f.name), Date.now()));
    try {
      const r = await naIlha(pdfs.length === 1 ? 'Lendo o PDF' : `Lendo ${pdfs.length} PDFs`, async () => {
        const { lerPdf } = await import('../lib/leitura');
        const leituras = [];
        for (const [k, f] of pdfs.entries()) {
          const l = await lerPdf(f, (a) => mexer({ t: 'pagina', arquivo: k, ...a }));
          if (!l.linhas.length) mexer({ t: 'escaneado', arquivo: k });
          leituras.push(l);
        }
        const fd = new FormData();
        pdfs.forEach((f) => fd.append('arquivos', f));
        fd.append('leituras', JSON.stringify(leituras));
        mexer({ t: 'enviando' });
        const res: { fim?: Extract<EventoLeitura, { t: 'fim' }>; erro?: string } = {};
        await apiAoVivo<EventoLeitura>('/api/pedidos/importar?aoVivo=1', fd, (e) => {
          mexer({ t: 'evento', e, agora: Date.now() });
          if (e.t === 'salvo') recebido(e.pedido); // entra na lista na hora, sem esperar os outros
          else if (e.t === 'fim') res.fim = e;
          else if (e.t === 'erro') res.erro = e.erro;
        });
        if (res.erro) throw new ErroApi(500, res.erro);
        if (!res.fim) throw new ErroApi(0, 'A leitura parou no meio. Os pedidos que já tinham sido salvos aparecem na lista.');
        return res.fim;
      }, {
        tempo: 6000,
        pronto: (r) => {
          if (!r.pedidos.length) return null;
          return { texto: r.pedidos.length === 1 ? `Pedido ${r.pedidos[0].dados.numero} importado` : `${r.pedidos.length} pedidos importados`, detalhe: [...new Set(r.pedidos.map((p) => p.dados.cliente?.nome || p.dados.clientePdf.nome))].join(', '), para: '/pedidos' };
        },
        erro: (e) => ({ texto: 'Não deu para importar o PDF', detalhe: mensagem(e), para: '/pedidos' }),
      });
      for (const p of r.pedidos) recebido(p);
      // poucos pedidos novos: já abre para conferir
      if (r.pedidos.length && r.pedidos.length <= 3) setAbertos((s) => new Set([...s, ...r.pedidos.map((p) => p.id)]));
      const msgs = [...r.avisos];
      if (!r.pedidos.length) msgs.push('Nenhum pedido foi reconhecido. Confira se o PDF tem texto (não é imagem escaneada).');
      if (msgs.length) setAvisos({ tipo: 'alerta', texto: msgs.join('\n') });
    } catch (e) {
      const texto = e instanceof ErroApi && e.status === 0 ? e.message || 'Perdi a conexão com o site. Confira a internet e tente de novo.' : mensagem(e);
      mexer({ t: 'falha', erro: texto, agora: Date.now() });
      setAvisos({ tipo: 'erro', texto });
      void qc.invalidateQueries({ queryKey: ['pedidos'] }); // o que chegou a ser salvo aparece
    } finally { setImportando(false); }
  };

  // PDFs soltos no painel inicial chegam aqui e são importados na hora
  useEffect(() => { const f = receber('pedidos'); if (f?.length) void importar(f); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // outra pessoa mudou a lista (atualização automática a cada 15 s): mostra quem, como no site antigo
  const vistos = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!servidor) return;
    const antes = vistos.current;
    vistos.current = new Map(servidor.map((p) => [p.id, p.versao]));
    if (!antes || sujos.current.size || salvando.current.size) return;
    const mudados = servidor.filter((p) => (antes.get(p.id) ?? -1) < p.versao && !minhasVersoes.current.has(`${p.id}:${p.versao}`));
    if (mudados.length) setSalvo(`atualizado por ${[...new Set(mudados.map((p) => p.atualizadoPor || 'outra pessoa'))].join(', ')} às ${hora()}`);
  }, [servidor]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- buscar produtos/cliente de novo ----------
  const rebuscar = async (id: string) => {
    const p = listaRef.current.find((x) => x.id === id);
    if (!p) return;
    setRebuscando((s) => new Set(s).add(id));
    try {
      const corpo = { cliente: p.dados.clientePdf, itens: p.dados.itens.map((i) => ({ codigo: i.codigoPdf ?? i.codigo, descricao: i.descricaoPdf ?? i.descricao })) };
      const r = await api<{ casamentoCliente: { status: DadosPedido['statusCliente']; cliente: DadosPedido['cliente']; candidatos: DadosPedido['candidatosCliente'] }; itens: { casamento: Casamento }[] }>('/api/pedidos/casar', { corpo });
      alterar(id, (d) => {
        r.itens.forEach((novo, k) => {
          const i = d.itens[k];
          if (i && (!itemOk(i) || i.status === 'sugestao')) { i.produto = novo.casamento.produto; i.status = novo.casamento.status; i.candidatos = novo.casamento.candidatos; }
        });
        if (!d.cliente) { d.cliente = r.casamentoCliente.cliente; d.statusCliente = r.casamentoCliente.status; d.candidatosCliente = r.casamentoCliente.candidatos; }
      }, 0);
    } catch (e) { alterar(id, (d) => { d.erroEnvio = mensagem(e); }, 0); }
    setRebuscando((s) => { const n = new Set(s); n.delete(id); return n; });
  };

  // ---------- criar orçamento ----------
  // resumo do que vai para o Conta Azul, para a pergunta "deseja enviar?"
  const resumoEnvio = (d: DadosPedido) => {
    const itens = marcados(d);
    const total = itens.reduce((s, i) => s + Number(i.quantidade) * Number(i.valor), 0);
    return { total, texto: `Cliente: ${d.cliente?.nome || d.clientePdf.nome}\nItens: ${itens.length}\nTotal: ${brl(total)}` };
  };

  const enviar = async (id: string, { silencioso = false } = {}) => {
    if (!silencioso) {
      const p = locaisRef.current[id] ?? listaRef.current.find((x) => x.id === id);
      if (!p) return;
      const ok = await confirmar({
        titulo: `Criar o orçamento do pedido ${p.dados.numero} no Conta Azul?`,
        texto: `${resumoEnvio(p.dados).texto}\n\nO orçamento é criado direto no Conta Azul.`,
        ok: 'Sim, criar orçamento', cancelar: 'Não',
      });
      if (!ok) return;
    }
    setEnviando((s) => new Set(s).add(id));
    if ((locaisRef.current[id] ?? listaRef.current.find((x) => x.id === id))?.dados.erroEnvio) alterar(id, (d) => { d.erroEnvio = null; }, 0);
    try {
      await descarregar(id); // o servidor confere as pendências no pedido gravado
      const p = locaisRef.current[id] ?? listaRef.current.find((x) => x.id === id);
      if (!p) return;
      const itensIds = marcados(p.dados).map((i) => i.id);
      if (!chaves.current.has(id)) chaves.current.set(id, crypto.randomUUID());
      const chave = chaves.current.get(id)!;
      const nomeCliente = p.dados.cliente?.nome || p.dados.clientePdf.nome;
      const fimEnvio = {
        tempo: 5000,
        pronto: (r: RespostaEnvio) => { marcarMeu(r.numeroVenda); return { texto: r.repetido ? `Orçamento nº ${r.numeroVenda} já existia` : `Orçamento nº ${r.numeroVenda} criado`, detalhe: `Pedido ${p.dados.numero} · ${nomeCliente}`, para: '/historico' }; },
        // item já enviado antes: quem decide é a pergunta que aparece em seguida, não é erro
        erro: (e: unknown) => e instanceof ErroApi && e.status === 409 && e.dados.duplicado && !silencioso ? null
          : { texto: `Orçamento do pedido ${p.dados.numero} não saiu`, detalhe: mensagem(e), para: `/pedidos#p-${id}` },
      };
      let r: RespostaEnvio;
      try {
        r = await naIlha('Criando orçamento no Conta Azul', () => api<RespostaEnvio>(`/api/pedidos/${id}/enviar`, { corpo: { chave, forcar: false, itensIds } }), fimEnvio);
      } catch (e) {
        if (!(e instanceof ErroApi && e.status === 409 && e.dados.duplicado) || silencioso) throw e;
        const ok = await confirmar({ titulo: 'Itens já enviados antes', texto: `${e.message}\n\nCriar outro orçamento mesmo assim?`, ok: 'Criar mesmo assim' });
        if (!ok) throw new Error('Envio cancelado: item(ns) já enviados antes.');
        r = await naIlha('Criando orçamento no Conta Azul', () => api<RespostaEnvio>(`/api/pedidos/${id}/enviar`, { corpo: { chave, forcar: true, itensIds } }), fimEnvio);
      }
      chaves.current.delete(id);
      // o servidor devolve o pedido já com os itens marcados como enviados
      sujos.current.delete(id); clearTimeout(timers.current.get(id));
      gravarLocais({ ...locaisRef.current, [id]: r.pedido });
      atualizarCache(r.pedido);
    } catch (e) {
      // erro de conexão ou do servidor: o envio pode ter acontecido. A mesma chave é reaproveitada na próxima tentativa.
      if (e instanceof ErroApi && e.status > 0 && e.status < 500 && e.status !== 409) chaves.current.delete(id);
      alterar(id, (d) => { d.erroEnvio = mensagem(e); }, 0);
    } finally {
      setEnviando((s) => { const n = new Set(s); n.delete(id); return n; });
      qc.invalidateQueries({ queryKey: ['painel'] });
    }
  };

  const enviarTodos = async () => {
    const lista = listaRef.current.filter((x) => pronto(x.dados));
    if (!lista.length) return;
    const total = lista.reduce((s, p) => s + resumoEnvio(p.dados).total, 0);
    const ok = await confirmar({
      titulo: `Criar ${lista.length} orçamento(s) no Conta Azul?`,
      texto: `${lista.slice(0, 8).map((p) => `Pedido ${p.dados.numero} · ${p.dados.cliente?.nome || p.dados.clientePdf.nome} · ${brl(resumoEnvio(p.dados).total)}`).join('\n')}${lista.length > 8 ? `\n… e mais ${lista.length - 8}` : ''}\n\nTotal: ${brl(total)}`,
      ok: 'Sim, criar todos', cancelar: 'Não',
    });
    if (!ok) return;
    setEnviandoTodos(true);
    for (const p of lista) await enviar(p.id, { silencioso: true });
    setEnviandoTodos(false);
  };

  // ---------- marcar o mesmo produto em todos os pedidos ----------
  const grupos = useMemo(() => {
    const g = new Map<string, { nome: string; pedidos: Set<string> }>();
    for (const p of lista) for (const i of aEnviar(p.dados)) {
      const k = chaveItem(i);
      const x = g.get(k) || { nome: i.produto?.nome || i.descricaoPdf || i.descricao, pedidos: new Set<string>() };
      x.pedidos.add(p.id); g.set(k, x);
    }
    return [...g.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome));
  }, [lista]);
  const marcarSoEste = async () => {
    if (!produtoMassa) { await confirmar({ titulo: 'Escolha um produto na lista.', ok: 'Ok', cancelar: 'Fechar' }); return; }
    for (const p of lista) {
      if (!aEnviar(p.dados).some((i) => i.selecionado !== (chaveItem(i) === produtoMassa))) continue;
      alterar(p.id, (d) => { for (const i of aEnviar(d)) i.selecionado = chaveItem(i) === produtoMassa; });
    }
  };
  const marcarTodosItens = () => {
    for (const p of lista) if (aEnviar(p.dados).some((i) => !i.selecionado)) alterar(p.id, (d) => { for (const i of aEnviar(d)) i.selecionado = true; });
  };

  // ---------- tirar da tela os já enviados ----------
  const tirarEnviados = async () => {
    const ids = lista.filter((p) => completo(p.dados)).map((p) => p.id);
    if (!(await confirmar({ titulo: `Tirar da tela ${ids.length} pedido(s) já enviados por completo?`, texto: 'Eles continuam no Histórico.', ok: 'Tirar da tela' }))) return;
    setTirando(true);
    try {
      await api('/api/pedidos/arquivar', { corpo: { ids } });
      qc.setQueryData<PedidoRegistro[]>(['pedidos'], (l) => (l || []).filter((p) => !ids.includes(p.id)));
    } catch (e) { setAvisos({ tipo: 'erro', texto: mensagem(e) }); }
    setTirando(false);
  };

  // ---------- descartar um rascunho (sai da lista; nada vai ao Conta Azul) ----------
  const descartar = async (id: string) => {
    const p = locaisRef.current[id] ?? listaRef.current.find((x) => x.id === id);
    if (!p) return;
    const enviados = p.dados.envios.map((e) => e.numeroVenda);
    if (!(await confirmar({
      titulo: `Descartar o rascunho do pedido ${p.dados.numero || 'sem número'}?`,
      texto: `O pedido sai da lista para toda a equipe e nada é enviado ao Conta Azul.${enviados.length ? `

O(s) orçamento(s) nº ${enviados.join(', ')} já criado(s) continua(m) no Conta Azul e no Histórico.` : ''}`,
      ok: 'Sim, descartar', cancelar: 'Não', perigo: true,
    }))) return;
    setDescartando((s) => new Set(s).add(id));
    try {
      sujos.current.delete(id); clearTimeout(timers.current.get(id));
      await api('/api/pedidos/arquivar', { corpo: { ids: [id] } });
      const novo = { ...locaisRef.current }; delete novo[id]; gravarLocais(novo);
      qc.setQueryData<PedidoRegistro[]>(['pedidos'], (l) => (l || []).filter((x) => x.id !== id));
    } catch (e) { setAvisos({ tipo: 'erro', texto: mensagem(e) }); }
    setDescartando((s) => { const n = new Set(s); n.delete(id); return n; });
  };

  // ---------- ir até o pedido escolhido na busca rápida ----------
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash.startsWith('#p-') || !lista.length) return;
    setAbertos((s) => new Set(s).add(hash.slice(3)));
    const el = document.getElementById(hash.slice(1));
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('ring-2', 'ring-sol'); setTimeout(() => el.classList.remove('ring-2', 'ring-sol'), 2000); }
  }, [hash, lista.length]);

  const prontos = lista.filter((p) => pronto(p.dados));
  const comPend = lista.filter((p) => !completo(p.dados) && marcados(p.dados).length && pendencias(p.dados).length);
  const enviadosTodos = lista.filter((p) => completo(p.dados));
  const parciais = lista.filter((p) => !completo(p.dados) && p.dados.itens.some((i) => i.enviadoNo));
  const comPendencia = lista.filter((p) => !completo(p.dados) && pendencias(p.dados).length);
  const porFiltro: Record<Filtro, PedidoRegistro[]> = { todos: lista, pendencia: comPendencia, prontos, parciais, enviados: enviadosTodos };
  const termo = busca.trim().toLowerCase();
  const visiveis = porFiltro[filtro].filter((p) => !termo || [p.dados.numero, p.dados.cliente?.nome, p.dados.clientePdf.nome, ...p.dados.arquivos].join(' ').toLowerCase().includes(termo));
  // com 1 ou 2 pedidos na tela não precisa clicar para abrir
  const estaAberto = (id: string) => lista.length <= 2 || abertos.has(id);
  const todosAbertos = visiveis.length > 0 && visiveis.every((p) => estaAberto(p.id));

  return (
    <div>
      <Titulo titulo="Pedidos" descricao="Envie os PDFs dos pedidos, confira cliente e produtos e crie os orçamentos no Conta Azul. Cada pedido fica em rascunho até você criar o orçamento."
        acoes={salvo ? <span className="text-xs text-slate-500">{salvo}</span> : undefined} />

      {status.data && status.data.configurado && !status.data.conectado && (
        <Aviso tipo="alerta" className="mb-4">O Conta Azul está desconectado. Sem a conexão não dá para procurar clientes e produtos nem criar orçamentos. Um administrador conecta na tela <a className="font-medium underline" href="/conta-azul">Conta Azul</a>.</Aviso>
      )}

      <ZonaArquivo aceita="application/pdf" multiplo desativado={importando} compacto={lista.length > 0}
        titulo="Arraste os PDFs dos pedidos aqui" detalhe="ou clique para escolher · pode mandar vários arquivos e vários pedidos por arquivo" aoEscolher={importar} />

      {leitura && <LeituraAoVivo estado={leitura} aoFechar={() => setLeitura(null)} />}
      {avisos && <Aviso tipo={avisos.tipo} className="mt-4">{avisos.texto}</Aviso>}

      {consulta.isLoading && <div className="mt-4"><EsqueletoPedidos /></div>}
      {consulta.error && <Aviso tipo="erro" className="mt-4">{mensagem(consulta.error)}</Aviso>}

      {grupos.length > 0 && (
        <details className="superficie group/massa mt-4 rounded-xl text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium text-tinta select-none [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-slate-500 transition-transform group-open/massa:rotate-90" /> Marcar um produto em todos os pedidos
          </summary>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/80 px-4 py-3">
          <Selecao value={grupos.some(([k]) => k === produtoMassa) ? produtoMassa : ''} onChange={(e) => setProdutoMassa(e.target.value)} className="w-auto max-w-sm">
            <option value="">— escolha um produto —</option>
            {grupos.map(([k, g]) => <option key={k} value={k}>{g.nome} ({g.pedidos.size} pedido{g.pedidos.size > 1 ? 's' : ''})</option>)}
          </Selecao>
          <Botao onClick={marcarSoEste}>Marcar só este produto</Botao>
          <Botao variante="link" onClick={marcarTodosItens}>marcar todos os itens</Botao>
          <small className="text-slate-500">Os itens desmarcados continuam no pedido para um orçamento depois.</small>
          </div>
        </details>
      )}

      {lista.length > 0 && (
        <>
          {/* barra fixa: só o essencial, para não tomar a tela no celular */}
          <section className="superficie sticky top-14 z-20 mt-4 flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm lg:top-16">
            <div className="min-w-0 flex-1 truncate text-slate-700">
              <b>{lista.length}</b> pedido{lista.length === 1 ? '' : 's'} · <b>{prontos.length}</b> pronto{prontos.length === 1 ? '' : 's'}
              <span className="hidden sm:inline"> · <b>{comPend.length}</b> com pendência</span>
            </div>
            <Botao variante="primario" className="shrink-0" disabled={!prontos.length || enviandoTodos} onClick={enviarTodos}>
              {enviandoTodos ? <><Giro /> Criando…</> : prontos.length ? <>Criar {prontos.length}<span className="hidden sm:inline"> orçamento(s) pronto(s)</span></> : <>Criar<span className="hidden sm:inline"> orçamentos</span> prontos</>}
            </Botao>
          </section>

          {/* filtros + busca */}
          <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Filtrar pedidos">
              {([['todos', 'Todos'], ['pendencia', 'Com pendência'], ['prontos', 'Prontos'], ['parciais', 'Enviados em parte'], ['enviados', 'Enviados']] as [Filtro, string][]).map(([k, nome]) => (
                <button key={k} type="button" role="tab" aria-selected={filtro === k} onClick={() => setFiltro(k)}
                  className={cx('flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors',
                    filtro === k ? 'bg-[var(--acao)] text-white' : 'text-slate-700 hover:bg-[var(--hover)]')}>
                  {nome}<span className={cx('rounded-full px-1.5 text-xs tabular-nums', filtro === k ? 'bg-white/20' : 'bg-tinta/[0.07]')}>{porFiltro[k].length}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 lg:ml-auto">
              <Entrada type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nº, cliente ou arquivo…" className="h-9 min-w-0 flex-1 lg:w-64" />
              {lista.length > 2 && visiveis.length > 0 && (
                <Botao className="shrink-0" onClick={() => setAbertos(todosAbertos ? new Set() : new Set(visiveis.map((p) => p.id)))}>{todosAbertos ? 'Fechar todos' : 'Abrir todos'}</Botao>
              )}
            </div>
          </div>
        </>
      )}

      {lista.length > 0 && !visiveis.length && (
        <p className="mt-6 text-center text-sm text-slate-600">Nenhum pedido {termo ? `com "${busca.trim()}"` : 'neste filtro'}.</p>
      )}
      <div className="cascata mt-3 flex flex-col gap-2">
        {visiveis.map((p) => (
          <PedidoCartao key={p.id} p={p}
            alterar={(fn, ms) => alterar(p.id, fn, ms)}
            escolherProduto={(itemId, produto) => escolherProduto(p.id, itemId, produto)}
            rebuscar={() => rebuscar(p.id)} rebuscando={rebuscando.has(p.id)}
            enviar={() => enviar(p.id)} enviando={enviando.has(p.id)}
            descartar={() => descartar(p.id)} descartando={descartando.has(p.id)}
            aberto={estaAberto(p.id)} alternar={() => alternar(p.id)} />
        ))}
      </div>

      {enviadosTodos.length > 0 && (
        <div className="mt-4 flex items-center gap-3">
          <Botao onClick={tirarEnviados} disabled={tirando}>{tirando ? <><Giro /> Tirando da tela…</> : 'Tirar da tela os pedidos já enviados por completo'}</Botao>
          <small className="text-slate-600">Eles continuam no Histórico.</small>
        </div>
      )}
    </div>
  );
}
