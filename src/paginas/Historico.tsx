// Histórico de orçamentos criados + backup (mesmo formato do site antigo).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { confirmar } from '../components/confirmar';
import { Aviso, Entrada, EsqueletoTabela, Giro, Titulo, cx } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useEu } from '../lib/consultas';
import { brl, dataHora } from '../lib/formato';

type Linha = { pedido: string; numeroVenda: string | null; em: string; total: number | null; cliente: string; usuario: string; itens: string[] };

export function Historico() {
  const eu = useEu().data!;
  const qc = useQueryClient();
  const h = useQuery({ queryKey: ['historico'], queryFn: () => api<Linha[]>('/api/historico') });
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const admin = eu.papel === 'admin';

  const restaurar = async (f?: File) => {
    if (!f) return;
    if (!(await confirmar({ titulo: `Restaurar o backup "${f.name}"?`, texto: 'Os orçamentos e a memória de produtos do arquivo são adicionados ao sistema. Nada que já está aqui é apagado.', ok: 'Sim, restaurar', cancelar: 'Não' }))) return;
    const fd = new FormData(); fd.append('arquivo', f);
    setRestaurando(true); setMsg(null);
    try {
      const r = await api<{ orcamentos: number; produtos: number; lista: number }>('/api/backup', { form: fd });
      setMsg({ tipo: 'sucesso', texto: `Backup restaurado: ${r.orcamentos} orçamento(s) e a memória de ${r.produtos} produto(s) foram adicionados${r.lista ? `, e ${r.lista} pedido(s) voltaram para a lista` : ''}. Nada que já estava aqui foi apagado.` });
      qc.invalidateQueries({ queryKey: ['historico'] });
      qc.invalidateQueries({ queryKey: ['pedidos'] });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setRestaurando(false);
  };

  const t = q.trim().toLowerCase();
  const linhas = (h.data || []).filter((x) => !t || [x.pedido, x.cliente, x.numeroVenda, x.usuario, ...x.itens].join(' ').toLowerCase().includes(t));
  const botao = 'botao text-sm';

  return (
    <div>
      <Titulo titulo="Histórico de orçamentos" descricao="Todos os orçamentos criados no Conta Azul por este sistema."
        acoes={admin && <>
          <a className={botao} href="/api/backup"><Download className="size-4" /> Baixar backup</a>
          <label className={cx(botao, restaurando && 'pointer-events-none opacity-60')} aria-disabled={restaurando}>{restaurando ? <><Giro /> Restaurando…</> : <><Upload className="size-4" /> Restaurar backup</>}
            <input type="file" hidden disabled={restaurando} accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void restaurar(f); }} /></label>
        </>} />
      <Entrada type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nº do pedido, cliente, orçamento, produto ou pessoa…" className="h-10 max-w-xl" />
      {msg && <Aviso tipo={msg.tipo} className="mt-4">{msg.texto}</Aviso>}
      {h.isLoading && <div className="mt-4"><EsqueletoTabela linhas={8} colunas={6} rotulo="Carregando o histórico…" /></div>}
      {h.error && <Aviso tipo="erro" className="mt-4">{mensagem(h.error)}</Aviso>}

      {h.data && (
        <div className="superficie surge mt-4 overflow-hidden rounded-xl">
          {/* tabela em telas largas, cartões no celular */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                {['Quando', 'Pedido', 'Cliente', 'Orçamento', 'Itens'].map((c) => <th key={c} className="px-4 py-2.5 font-medium">{c}</th>)}
                <th className="px-4 py-2.5 text-right font-medium">Total</th><th className="px-4 py-2.5 font-medium">Quem enviou</th>
              </tr></thead>
              <tbody>
                {linhas.map((x, k) => (
                  <tr key={k} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{dataHora(x.em)}</td>
                    <td className="px-4 py-2.5 font-mono font-medium text-tinta">{x.pedido}</td>
                    <td className="px-4 py-2.5">{x.cliente}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">nº {x.numeroVenda}</td>
                    <td className="px-4 py-2.5 text-xs leading-5 text-slate-600">{x.itens.map((i, j) => <div key={j}>{i}</div>)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">{x.total != null ? brl(x.total) : ''}</td>
                    <td className="px-4 py-2.5">{x.usuario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">
            {linhas.map((x, k) => (
              <div key={k} className="p-4 text-sm">
                <div className="flex items-baseline justify-between gap-2"><b className="text-tinta">Pedido {x.pedido}</b><span className="tabular-nums">{x.total != null ? brl(x.total) : ''}</span></div>
                <div className="text-slate-700">{x.cliente} · orçamento nº {x.numeroVenda}</div>
                <div className="mt-1 text-xs leading-5 text-slate-600">{x.itens.join(' · ')}</div>
                <div className="mt-1 text-xs text-slate-500">{dataHora(x.em)} · {x.usuario}</div>
              </div>
            ))}
          </div>
          {!linhas.length && <p className="p-6 text-center text-sm text-slate-600">{t ? 'Nada encontrado.' : 'Nenhum orçamento enviado ainda.'}</p>}
        </div>
      )}
    </div>
  );
}
