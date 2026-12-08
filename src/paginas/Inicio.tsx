// Página inicial: números de orçamentos e atalhos.
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { completo, pendencias, pronto } from '../../shared/regras';
import { Aviso, Carregando, Cartao, Titulo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useEu, usePedidos, useStatusCA } from '../lib/consultas';
import { brl, dataBR, dataHora } from '../lib/formato';

type Painel = {
  hoje: { n: number; total: number }; semana: { n: number; total: number }; mes: { n: number; total: number };
  porDia: { dia: string; n: number; total: number }[];
  ultimos: { pedido: string; numeroVenda: string | null; cliente: string | null; total: number | null; em: string; usuario: string | null }[];
};

export function Inicio() {
  const eu = useEu().data!;
  const painel = useQuery({ queryKey: ['painel'], queryFn: () => api<Painel>('/api/painel'), refetchInterval: 60_000 });
  const pedidos = usePedidos();
  const status = useStatusCA();
  const lista = pedidos.data || [];
  const abertos = lista.filter((p) => !completo(p.dados));
  const prontos = lista.filter((p) => pronto(p.dados)).length;
  const comPend = abertos.filter((p) => pendencias(p.dados).length).length;
  const p = painel.data;

  return (
    <div>
      <Titulo titulo={`Olá, ${eu.nome.split(' ')[0]}`} descricao="Resumo dos orçamentos criados e dos pedidos em andamento." />
      {status.data && !status.data.conectado && (
        <Aviso tipo="alerta" className="mb-4">O Conta Azul está desconectado. <Link to="/conta-azul" className="font-medium underline">Ver conexão</Link></Aviso>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Numero titulo="Pedidos em aberto" valor={String(abertos.length)} detalhe={`${prontos} pronto(s) · ${comPend} com pendência`} link="/pedidos" />
        <Numero titulo="Orçamentos hoje" valor={p ? String(p.hoje.n) : '—'} detalhe={p ? brl(p.hoje.total) : ''} />
        <Numero titulo="Últimos 7 dias" valor={p ? String(p.semana.n) : '—'} detalhe={p ? brl(p.semana.total) : ''} />
        <Numero titulo="Últimos 30 dias" valor={p ? String(p.mes.n) : '—'} detalhe={p ? brl(p.mes.total) : ''} />
      </div>

      {painel.isLoading && <Carregando />}
      {painel.error && <Aviso tipo="erro" className="mt-4">{mensagem(painel.error)}</Aviso>}

      {p && (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Cartao>
            <h2 className="text-sm font-semibold text-tinta">Orçamentos por dia <span className="font-normal text-slate-500">· últimos 14 dias</span></h2>
            {!p.porDia.length ? <p className="mt-3 text-sm text-slate-600">Nenhum orçamento nesse período.</p> : (
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {[...p.porDia].reverse().map((d) => (
                    <tr key={d.dia} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5 text-slate-600">{dataBR(d.dia)}</td>
                      <td className="py-1.5 text-right tabular-nums">{d.n}</td>
                      <td className="py-1.5 text-right text-slate-700 tabular-nums">{brl(d.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Cartao>
          <Cartao>
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-tinta">Últimos orçamentos</h2>
              <Link to="/historico" className="text-xs font-medium text-marca-600 hover:underline">ver histórico</Link>
            </div>
            {!p.ultimos.length ? <p className="mt-3 text-sm text-slate-600">Nenhum orçamento enviado ainda.</p> : (
              <ul className="mt-2 divide-y divide-slate-100">
                {p.ultimos.map((u, k) => (
                  <li key={k} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
                    <b className="text-tinta">Pedido {u.pedido}</b>
                    <span className="text-slate-600">nº {u.numeroVenda}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-700">{u.cliente}</span>
                    <span className="tabular-nums">{u.total != null ? brl(u.total) : ''}</span>
                    <span className="w-full text-xs text-slate-500">{dataHora(u.em)} · {u.usuario}</span>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
        </div>
      )}
    </div>
  );
}

function Numero({ titulo, valor, detalhe, link }: { titulo: string; valor: string; detalhe: string; link?: string }) {
  const corpo = (
    <>
      <p className="text-xs font-medium text-slate-500">{titulo}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight text-tinta tabular-nums">{valor}</p>
      <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">{detalhe}{link && <ArrowRight className="ml-auto size-4 text-marca-600" />}</p>
    </>
  );
  return link
    ? <Link to={link} className="vidro block rounded-2xl p-5 transition hover:ring-2 hover:ring-marca-200">{corpo}</Link>
    : <div className="vidro rounded-2xl p-5">{corpo}</div>;
}
