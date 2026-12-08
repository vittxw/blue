// Arquivos soltos no painel (Início) são entregues para a tela que sabe lê-los (Pedidos ou Estoque).
const guardados: Partial<Record<'pedidos' | 'estoque', File[]>> = {};
export const entregar = (para: 'pedidos' | 'estoque', arquivos: File[]) => { guardados[para] = arquivos; };
export const receber = (para: 'pedidos' | 'estoque') => { const a = guardados[para]; delete guardados[para]; return a; };
