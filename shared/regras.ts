// Regras do pedido, iguais às do site antigo. Usadas na tela (para mostrar pendências) e no servidor (para validar o envio).
import type { DadosPedido, ItemPedido } from './tipos';

export const fmtDoc = (d: string | null | undefined) => {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 14) return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return s;
};

const STATUS_OK = ['memoria', 'codigo', 'nome', 'manual'];
export const itemOk = (i: ItemPedido) => i.removido || (!!i.produto && STATUS_OK.includes(i.status));
export const produtoConfirmado = (i: { produto: unknown; status: string }) => !!i.produto && STATUS_OK.includes(i.status);

export const aEnviar = (p: DadosPedido) => p.itens.filter((i) => !i.enviadoNo && !i.removido); // ainda não foram para orçamento
export const marcados = (p: DadosPedido) => aEnviar(p).filter((i) => i.selecionado); // vão no próximo orçamento
export const completo = (p: DadosPedido) => p.itens.length > 0 && aEnviar(p).length === 0;
export const pronto = (p: DadosPedido) => !completo(p) && marcados(p).length > 0 && !pendencias(p).length;

export function pendencias(p: DadosPedido): string[] {
  const l: string[] = [];
  if (completo(p)) return l;
  if (!p.numero.trim()) l.push('Informe o nº do pedido.');
  if (!p.cliente) {
    l.push(p.statusCliente === 'sugestao'
      ? `Confirme o cliente: “${p.clientePdf?.nome || '—'}” não bateu exatamente com o Conta Azul.`
      : `Cliente “${p.clientePdf?.nome || fmtDoc(p.clientePdf?.documentos?.[0]) || 'não identificado'}” não encontrado no Conta Azul. Cadastre-o lá ou busque outro.`);
  }
  const ativos = marcados(p);
  if (!ativos.length) l.push('Nenhum item marcado para este orçamento.');
  for (const i of ativos) {
    if (i.status === 'nao_encontrado' || !i.produto) {
      l.push(i.status === 'sugestao'
        ? `Confirme o produto de “${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''}: há produtos parecidos, mas não idênticos.`
        : `Produto “${i.descricao}”${i.codigo ? ` (cód. ${i.codigo})` : ''} NÃO está cadastrado no Conta Azul. Cadastre-o e clique em “Buscar produtos de novo”, escolha outro ou desmarque o item.`);
    }
    if (!(Number(i.quantidade) > 0)) l.push(`Quantidade inválida em “${i.descricao}”.`);
  }
  return l;
}

// identifica um item do pedido: código do PDF, ou a descrição (mesma regra do site antigo)
export const chaveItem = (i: { codigoPdf?: string; descricaoPdf?: string; descricao?: string }) => (i.codigoPdf
  ? `C:${String(i.codigoPdf).replace(/\W/g, '')}`
  : `D:${String(i.descricaoPdf || i.descricao || '').toLowerCase().replace(/\s+/g, ' ').trim()}`);

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const totalPedido = (p: DadosPedido) => marcados(p).reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valor) || 0), 0);

// "30 dias" não é aceito pela API do Conta Azul: os formatos válidos são "À vista", "30" / "30, 60, 90" ou "3x".
export const opcaoCondicao = (prazo: number) => (prazo > 0 ? String(prazo) : 'À vista');
