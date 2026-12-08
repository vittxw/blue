// Regras da conferência de estoque (iguais às do site antigo).
import { produtoConfirmado } from '../../shared/regras';
import type { ProdutoCA, RelatorioEstoque, StatusCasamento } from '../../shared/tipos';

export type Casamento = { status: StatusCasamento; produto: ProdutoCA | null; candidatos: ProdutoCA[] };
export type Lido = { data: string | null; titulo: string; arquivo: string; modelo?: string; itens: { codigo: string; descricao: string; caixas: number; potes: number; detalhe: string; casamento: Casamento }[] };

export const preparar = (r: Lido): RelatorioEstoque => ({
  data: r.data, titulo: r.titulo, arquivo: r.arquivo, modelo: r.modelo,
  itens: r.itens.map((i) => ({
    codigo: i.codigo, descricao: i.descricao, caixas: i.caixas, potes: i.potes, detalhe: i.detalhe,
    codigoPdf: i.codigo, descricaoPdf: i.descricao,
    produto: i.casamento?.produto || null, status: i.casamento?.status || 'nao_encontrado', candidatos: i.casamento?.candidatos || [],
    novo: i.potes || i.caixas || 0, marcado: true, resultado: null,
  })),
});

export const pendentesDe = (rel: RelatorioEstoque | null) => (rel ? rel.itens.filter((i) => !i.resultado?.ok) : []);
export const marcadosDe = (rel: RelatorioEstoque | null) => pendentesDe(rel).filter((i) => i.marcado);
export function problemas(rel: RelatorioEstoque | null) {
  const l: string[] = [];
  for (const i of marcadosDe(rel)) {
    if (!produtoConfirmado(i)) l.push(i.status === 'sugestao'
      ? `Confirme o produto de “${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''}: há produtos parecidos, mas não idênticos.`
      : `“${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''} NÃO está cadastrado no Conta Azul. Cadastre-o e clique em “Buscar produtos de novo”, escolha outro ou desmarque.`);
    if (i.novo === '' || !(Number(i.novo) >= 0)) l.push(`Quantidade inválida em “${i.descricao}”.`);
  }
  return l;
}
