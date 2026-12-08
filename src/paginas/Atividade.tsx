// Registro de atividade (quem fez o quê e quando). Só administradores.
import { useInfiniteQuery } from '@tanstack/react-query';
import { Aviso, Botao, EsqueletoTabela, Giro, Titulo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { dataHora } from '../lib/formato';

type Registro = { id: number; criadoEm: string; usuarioNome: string | null; acao: string; alvo: string | null; detalhes: unknown; ip: string | null };

const ACOES: Record<string, string> = {
  login: 'Entrou', logout: 'Saiu', 'login.falhou': 'Errou a senha', 'senha.trocada': 'Trocou a senha',
  'usuario.criado': 'Criou conta', 'usuario.alterado': 'Alterou conta', 'usuario.senha_redefinida': 'Redefiniu senha',
  'pedidos.importados': 'Importou PDFs', 'pedidos.arquivados': 'Tirou pedidos da tela',
  'orcamento.criado': 'Criou orçamento', 'orcamento.repetido_ignorado': 'Envio repetido (ignorado)',
  'estoque.relatorio_lido': 'Leu relatório de estoque', 'estoque.planilha_preenchida': 'Preencheu planilha de inventário',
  'contaazul.conectado': 'Conectou o Conta Azul', 'contaazul.desconectado': 'Desconectou o Conta Azul',
  'config.alterada': 'Mudou configurações', 'backup.baixado': 'Baixou backup', 'backup.restaurado': 'Restaurou backup',
};

const resumo = (d: unknown) => {
  if (!d || typeof d !== 'object') return '';
  return Object.entries(d as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v)}`)
    .join(' · ').slice(0, 300);
};

export function Atividade() {
  const q = useInfiniteQuery({
    queryKey: ['atividade'],
    queryFn: ({ pageParam }) => api<Registro[]>(`/api/atividade${pageParam ? `?antes=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (ultima) => (ultima.length === 100 ? ultima[ultima.length - 1].id : undefined),
  });
  const linhas = q.data?.pages.flat() || [];
  return (
    <div>
      <Titulo titulo="Atividade" descricao="Quem fez o quê no sistema, do mais recente para o mais antigo." />
      {q.isLoading && <EsqueletoTabela linhas={8} colunas={3} rotulo="Carregando a atividade…" />}
      {q.error && <Aviso tipo="erro">{mensagem(q.error)}</Aviso>}
      {q.data && (
        <ul className="superficie surge cascata divide-y divide-slate-100 overflow-hidden rounded-xl">
          {linhas.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:items-baseline sm:gap-4">
              <span className="w-32 shrink-0 text-xs text-slate-500 tabular-nums">{dataHora(r.criadoEm)}</span>
              <span className="w-40 shrink-0 truncate font-medium text-tinta">{r.usuarioNome || '—'}</span>
              <span className="min-w-0 flex-1">
                {ACOES[r.acao] || r.acao}{r.alvo ? <span className="text-slate-600"> · {r.alvo}</span> : null}
                {resumo(r.detalhes) && <span className="block truncate text-xs text-slate-500">{resumo(r.detalhes)}</span>}
              </span>
              <span className="shrink-0 text-xs text-slate-400">{r.ip}</span>
            </li>
          ))}
          {!linhas.length && <li className="p-6 text-center text-sm text-slate-600">Nada registrado ainda.</li>}
        </ul>
      )}
      {q.hasNextPage && <Botao className="mt-4" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage ? <><Giro /> Carregando…</> : 'Carregar mais'}</Botao>}
    </div>
  );
}
