// Pedido como sai da leitura do PDF, antes de casar com o Conta Azul.
export type ItemLido = {
  codigo: string;
  descricao: string;
  quantidade: number;
  valor: number;
  embalagem?: string;
  fator?: number;
  caixas?: number;
  precoCaixa?: number;
};

export type PedidoLido = {
  numero: string | null;
  data: string | null;
  prazo?: number | null;
  cliente: { nome: string; documentos: string[] };
  itens: ItemLido[];
  arquivo: string;
  totalPdf?: number;
};

export type PedidoAgrupado = Omit<PedidoLido, 'numero' | 'arquivo'> & { numero: string; arquivos: string[] };
