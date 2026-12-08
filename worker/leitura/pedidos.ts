// Lê os pedidos de um PDF. Ordem (igual ao site antigo):
//  1) modelos conhecidos (COOP, TOTVS/Oba): leitor exato, sem IA
//  2) IA (NVIDIA, com modelos reserva) — texto do PDF, ou fotos das páginas se o PDF for escaneado
//  3) se a IA falhar: leitor automático por regras, com aviso
import { z } from 'zod';
import type { Configuracao, LeituraArquivo } from '../../shared/tipos';
import { lerFormatoConhecido } from './formatos';
import { ErroIA, perguntarComReserva } from './ia';
import { extrairPorRegras } from './regras';
import type { PedidoAgrupado, PedidoLido } from './tipos';

const esquemaIA = z.object({
  pedidos: z.array(z.object({
    numero: z.coerce.string(),
    data: z.string().nullish(),
    cliente: z.object({ nome: z.string().nullish(), documentos: z.array(z.coerce.string()).nullish() }),
    itens: z.array(z.object({
      codigo: z.coerce.string().nullish(),
      descricao: z.string(),
      quantidade: z.coerce.number(),
      valor: z.coerce.number(),
    })),
  })),
});

const INSTRUCOES = `Você extrai pedidos de compra de documentos e responde SOMENTE com um objeto JSON, sem texto antes ou depois.
Formato exato:
{"pedidos":[{"numero":"string","data":"AAAA-MM-DD ou vazio","cliente":{"nome":"string","documentos":["CNPJ/CPF só dígitos"]},"itens":[{"codigo":"string ou vazio","descricao":"string","quantidade":0,"valor":0}]}]}
Regras: um registro por número de pedido (se o mesmo pedido continuar em outra página, junte os itens). Não inclua linhas de total, frete ou impostos como itens. "valor" é o preço UNITÁRIO. "quantidade" e "valor" são números (use ponto decimal: 1.136,50 vira 1136.5). O cliente é quem está comprando (não o fornecedor/emitente, se houver os dois).`;

export async function extrairPedidos(env: Env, cfg: Configuracao, a: LeituraArquivo): Promise<{ metodo: string; pedidos: PedidoLido[]; aviso?: string }> {
  const conhecido = lerFormatoConhecido(a.linhas, a.nome, cfg.converterParaUnidade);
  if (conhecido && conhecido.pedidos.length) return { metodo: conhecido.formato, pedidos: conhecido.pedidos };

  const temTexto = a.linhas.some((l) => l !== '<<fim-da-pagina>>' && l.trim());
  if (!temTexto && !a.imagens.length) return { metodo: 'nenhum', pedidos: [], aviso: 'o PDF não tem texto nem páginas legíveis.' };

  try {
    const r = await perguntarComReserva(env, temTexto ? cfg.modelosTexto : cfg.modelosVisao, temTexto
      ? { instrucoes: INSTRUCOES, texto: `Texto do PDF "${a.nome}" (as linhas mantêm a posição das colunas):\n\n${a.linhas.join('\n')}` }
      : { instrucoes: INSTRUCOES, texto: `Estas são as páginas do PDF escaneado "${a.nome}". Extraia todos os pedidos.`, imagens: a.imagens }, esquemaIA);
    const pedidos = r.dados.pedidos.map((p) => ({
      numero: p.numero ? String(p.numero).trim() : null,
      data: /^\d{4}-\d{2}-\d{2}$/.test(p.data || '') ? p.data! : null,
      cliente: { nome: p.cliente?.nome || '', documentos: (p.cliente?.documentos || []).map((d) => String(d).replace(/\D/g, '')).filter(Boolean) },
      itens: p.itens.map((i) => ({ codigo: String(i.codigo || '').trim(), descricao: i.descricao || '', quantidade: Number(i.quantidade) || 0, valor: Number(i.valor) || 0 })),
      arquivo: a.nome,
    }));
    const reservas = r.tentativas.length ? ` (${r.tentativas.length} modelo(s) antes falharam)` : '';
    return { metodo: `IA: ${r.modelo}${reservas}`, pedidos };
  } catch (e) {
    const motivo = e instanceof ErroIA ? e.message : String(e);
    if (!temTexto) return { metodo: 'nenhum', pedidos: [], aviso: `PDF escaneado e a IA não conseguiu ler: ${motivo}` };
    return { metodo: 'regras', pedidos: extrairPorRegras(a.linhas, a.nome), aviso: `IA falhou; usei o leitor automático. ${motivo}` };
  }
}

// junta pedidos com o mesmo número (mesmo vindo de arquivos/páginas diferentes)
export function agruparPorNumero(pedidos: PedidoLido[]): PedidoAgrupado[] {
  const mapa = new Map<string, PedidoAgrupado>();
  let semNumero = 0;
  for (const p of pedidos) {
    const chave = p.numero ? p.numero.toUpperCase() : `SEM-NUMERO-${++semNumero}`;
    const g = mapa.get(chave);
    if (!g) {
      const { arquivo, ...resto } = p;
      mapa.set(chave, { ...resto, cliente: { ...p.cliente }, itens: [...p.itens], numero: p.numero || '', arquivos: [arquivo] });
      continue;
    }
    g.itens.push(...p.itens);
    g.cliente.documentos = [...new Set([...g.cliente.documentos, ...p.cliente.documentos])];
    g.cliente.nome ||= p.cliente.nome; g.data ||= p.data; g.prazo ??= p.prazo;
    if (p.totalPdf != null) g.totalPdf = Math.round(((g.totalPdf || 0) + p.totalPdf) * 100) / 100;
    if (!g.arquivos.includes(p.arquivo)) g.arquivos.push(p.arquivo);
  }
  return [...mapa.values()];
}
