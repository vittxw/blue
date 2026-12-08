// Formatos de dados usados pela tela e pelo servidor. O servidor valida tudo o que recebe com estes esquemas.
import { z } from 'zod';

export const STATUS_CASAMENTO = ['memoria', 'codigo', 'nome', 'manual', 'documento', 'sugestao', 'nao_encontrado'] as const;
export type StatusCasamento = (typeof STATUS_CASAMENTO)[number];

export const ROTULO: Record<StatusCasamento, string> = {
  memoria: 'já usado antes', codigo: 'pelo código', nome: 'pelo nome', manual: 'escolhido',
  documento: 'pelo CNPJ/CPF', sugestao: 'confirmar', nao_encontrado: 'não cadastrado',
};

export const TIPOS_PAGAMENTO = {
  BOLETO_BANCARIO: 'Boleto',
  PIX_PAGAMENTO_INSTANTANEO: 'Pix',
  TRANSFERENCIA_BANCARIA: 'Transferência',
  DINHEIRO: 'Dinheiro',
  CARTAO_CREDITO: 'Cartão de crédito',
  CARTAO_DEBITO: 'Cartão de débito',
  SEM_PAGAMENTO: 'Sem pagamento',
} as const;
export type TipoPagamento = keyof typeof TIPOS_PAGAMENTO;
const tipoPagamento = z.enum(Object.keys(TIPOS_PAGAMENTO) as [TipoPagamento, ...TipoPagamento[]]);

const texto = (max = 500) => z.string().max(max);
const numero = z.number().finite();

export const produtoCA = z.object({
  id: texto(100),
  nome: texto(),
  codigo: texto(100).default(''),
  ean: texto(100).default(''),
  estoque: numero.nullable().default(null),
  valor: numero.nullable().default(null),
  score: numero.optional(),
});
export type ProdutoCA = z.infer<typeof produtoCA>;

export const clienteCA = z.object({
  id: texto(100),
  nome: texto(),
  documento: texto(20).default(''),
  score: numero.optional(),
});
export type ClienteCA = z.infer<typeof clienteCA>;

export const marcaEnvio = z.object({ numeroVenda: texto(40), em: texto(40) });

export const itemPedido = z.object({
  id: texto(40),
  enviadoNo: marcaEnvio.nullable(),
  selecionado: z.boolean(),
  codigo: texto(100),
  descricao: texto(),
  quantidade: numero,
  valor: numero,
  embalagem: texto(60).default(''),
  caixas: numero.nullable().optional(),
  precoCaixa: numero.nullable().optional(),
  codigoPdf: texto(100),
  descricaoPdf: texto(),
  produto: produtoCA.nullable(),
  status: z.enum(STATUS_CASAMENTO),
  candidatos: z.array(produtoCA).max(10),
  removido: z.boolean(),
  alerta: texto(500).nullable().optional(), // conferência automática da leitura
});
export type ItemPedido = z.infer<typeof itemPedido>;

export const dadosPedido = z.object({
  numero: texto(60),
  arquivos: z.array(texto(300)).max(50),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  prazo: z.number().int().min(0).max(3650),
  totalPdf: numero.nullable(),
  tipoPagamento,
  clientePdf: z.object({ nome: texto(), documentos: z.array(texto(20)).max(10) }),
  cliente: clienteCA.nullable(),
  statusCliente: z.enum(STATUS_CASAMENTO),
  candidatosCliente: z.array(clienteCA).max(10),
  envios: z.array(z.object({ numeroVenda: texto(40), em: texto(40), total: numero.nullable(), qtdItens: z.number().nullable() })).max(200),
  itens: z.array(itemPedido).max(500),
  erroEnvio: texto(2000).nullable().optional(),
  // conferência automática: total escrito no PDF e o que precisa de um olhar humano
  conferencia: z.object({ totalDeclarado: numero.nullable(), notas: z.array(texto(500)).max(20) }).nullable().optional(),
});
export type DadosPedido = z.infer<typeof dadosPedido>;

export type PedidoRegistro = { id: string; versao: number; dados: DadosPedido; atualizadoPor: string | null; atualizadoEm: string };

// ---------- estoque ----------
export const itemEstoque = z.object({
  codigo: texto(100),
  descricao: texto(),
  caixas: numero,
  potes: numero,
  detalhe: texto(500),
  codigoPdf: texto(100),
  descricaoPdf: texto(),
  produto: produtoCA.nullable(),
  status: z.enum(STATUS_CASAMENTO),
  candidatos: z.array(produtoCA).max(10),
  novo: z.union([numero, z.literal('')]),
  marcado: z.boolean(),
  naPlanilha: z.boolean().optional(),
  resultado: z.object({ ok: z.boolean(), erro: texto(500).nullable() }).nullable(),
});
export type ItemEstoque = z.infer<typeof itemEstoque>;

export const relatorioEstoque = z.object({
  data: z.string().nullable(),
  titulo: texto(),
  arquivo: texto(300),
  modelo: texto(200).optional(),
  itens: z.array(itemEstoque).max(2000),
});
export type RelatorioEstoque = z.infer<typeof relatorioEstoque>;

// ---------- leitura de arquivos no navegador ----------
// O navegador extrai as linhas de texto do PDF (ou fotos das páginas, se o PDF for escaneado) e manda ao servidor.
export const leituraArquivo = z.object({
  nome: texto(300),
  linhas: z.array(texto(2000)).max(20000),
  imagens: z.array(z.string().max(400_000).regex(/^data:image\/(jpeg|png|webp);base64,/)).max(12),
});
export type LeituraArquivo = z.infer<typeof leituraArquivo>;

// ---------- configurações ----------
export const configuracao = z.object({
  tipoPagamentoPadrao: tipoPagamento,
  idVendedor: texto(100),
  idCategoria: texto(100),
  converterParaUnidade: z.boolean(),
  modelosTexto: z.array(texto(200)).min(1).max(10),
  modelosVisao: z.array(texto(200)).min(1).max(10),
});
export type Configuracao = z.infer<typeof configuracao>;

export const CONFIG_PADRAO: Configuracao = {
  tipoPagamentoPadrao: 'BOLETO_BANCARIO',
  idVendedor: '',
  idCategoria: '',
  converterParaUnidade: true,
  // Modelos disponíveis na API da NVIDIA em dez/2026. A ordem é a ordem de tentativa:
  // se o primeiro falhar (erro, demora ou resposta inválida), tenta o próximo.
  modelosTexto: [
    'nvidia/nemotron-3-ultra-550b-a55b',
    'mistralai/mistral-large-4-1t-a52b',
    'moonshotai/kimi-k3.1-pro',
    'z-ai/glm-5.3-flash',
    'nvidia/nemotron-3.5-lightning-30b-a3b',
  ],
  modelosVisao: [
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'google/gemma-3-12b-it',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  ],
};

export type Papel = 'admin' | 'operador';
export type Eu = { id: string; nome: string; email: string; papel: Papel; trocarSenha: boolean; semLogin?: boolean };

// ---------- leitura ao vivo (importar com ?aoVivo=1: uma linha JSON por evento) ----------
export type ItemAoVivo = { codigo: string; descricao: string; quantidade: number; valor: number; alerta?: string };
export type PedidoAoVivo = { numero: string; data: string | null; cliente: { nome: string; documentos: string[] }; itens: ItemAoVivo[]; notas?: string[] };
export type AvisoLeitura =
  | { t: 'formato'; formato: string }
  | { t: 'ia'; modelo: string; estado: 'lendo' | 'falhou'; erro?: string }
  | { t: 'parcial'; pedidos: PedidoAoVivo[] };
export type EventoLeitura =
  | ({ arquivo: number } & AvisoLeitura)
  | { t: 'lidos'; arquivo: number; metodo: string; aviso?: string; pedidos: PedidoAoVivo[] }
  | { t: 'casando'; pedidos: number; itens: number }
  | { t: 'salvo'; pedido: PedidoRegistro }
  | { t: 'fim'; metodo: string; avisos: string[]; pedidos: PedidoRegistro[] }
  | { t: 'erro'; erro: string };
