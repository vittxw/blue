// Lê os pedidos de um PDF. Ordem (igual ao site antigo):
//  1) modelos conhecidos (COOP, TOTVS/Oba): leitor exato, sem IA
//  2) IA (NVIDIA, com modelos reserva) — texto do PDF, ou fotos das páginas se o PDF for escaneado
//  3) se a IA falhar: leitor automático por regras, com aviso
import { z } from 'zod';
import type { AvisoLeitura, Configuracao, LeituraArquivo, PedidoAoVivo } from '../../shared/tipos';
import { lerFormatoConhecido, paraUnidade } from './formatos';
import { ErroIA, jsonParcial, perguntarComReserva } from './ia';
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
      unidade: z.coerce.string().nullish(),
      porEmbalagem: z.coerce.number().nullish(),
    })),
  })),
});

const INSTRUCOES = `Você extrai pedidos de compra de documentos e responde SOMENTE com um objeto JSON, sem texto antes ou depois.
Formato exato:
{"pedidos":[{"numero":"string","data":"AAAA-MM-DD ou vazio","cliente":{"nome":"string","documentos":["CNPJ/CPF só dígitos"]},"itens":[{"codigo":"string ou vazio","descricao":"string","quantidade":0,"valor":0,"unidade":"CX","porEmbalagem":4}]}]}
Regras: um registro por número de pedido (se o mesmo pedido continuar em outra página, junte os itens). Não inclua linhas de total, frete ou impostos como itens. "valor" é o preço UNITÁRIO. "quantidade" e "valor" são números (use ponto decimal: 1.136,50 vira 1136.5). O cliente é quem está comprando (não o fornecedor/emitente, se houver os dois).
"quantidade" e "valor" exatamente como estão no PDF: se o pedido é em caixas, a quantidade é de caixas e o valor é o preço da caixa (não converta).
"unidade" é a unidade da linha como escrita no PDF (CX, UN, FD, DP, PCT, KG...). "porEmbalagem" é quantas unidades vêm em cada caixa/embalagem quando o PDF disser (ex.: "CX 4", "CX C/12", "CX com 6", "6X1,5L" = 6); se o PDF não disser, use null. Nunca invente esse número.`;

// Quantos por caixa, só quando faz sentido: unidade de embalagem (caixa, fardo, display...) e número inteiro razoável.
// "UN", "KG" ou número estranho = não converte (melhor deixar como veio do que multiplicar errado).
const EMBALAGENS = /^(CX|CAIXA|FD|FARDO|PCT|PACOTE|PC|DP|DISPLAY|CJ|CONJUNTO|BD|BANDEJA|SC|SACO|EMB|EMBALAGEM)\b/;
export function embalagemValida(unidade: string, porEmbalagem: number | null | undefined) {
  const n = Number(porEmbalagem);
  return EMBALAGENS.test(unidade) && Number.isInteger(n) && n > 1 && n <= 500 ? n : 1;
}

// Pedido para mostrar na tela enquanto lê. Aceita qualquer coisa (resposta da IA pela metade) sem quebrar.
export function paraAoVivo(pedidos: unknown): PedidoAoVivo[] {
  if (!Array.isArray(pedidos)) return [];
  const txt = (v: unknown, max = 500) => (v == null ? '' : String(v)).slice(0, max);
  return pedidos.slice(0, 200).filter((p) => p && typeof p === 'object').map((p) => ({
    numero: txt(p.numero, 60),
    data: typeof p.data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.data) ? p.data : null,
    cliente: { nome: txt(p.cliente?.nome), documentos: Array.isArray(p.cliente?.documentos) ? p.cliente.documentos.slice(0, 10).map((d: unknown) => txt(d, 20)) : [] },
    itens: (Array.isArray(p.itens) ? p.itens : []).slice(0, 500).filter((i: unknown) => i && typeof i === 'object').map((i: Record<string, unknown>) => ({
      codigo: txt(i.codigo, 100), descricao: txt(i.descricao), quantidade: Number(i.quantidade) || 0, valor: Number(i.valor) || 0,
      ...(typeof i.alerta === 'string' ? { alerta: i.alerta } : {}),
    })),
    ...(Array.isArray(p.conferencia?.notas) && p.conferencia.notas.length ? { notas: p.conferencia.notas.map((n: unknown) => txt(n)) } : {}),
  }));
}

export async function extrairPedidos(env: Env, cfg: Configuracao, a: LeituraArquivo, avisar: (e: AvisoLeitura) => void = () => {}): Promise<{ metodo: string; pedidos: PedidoLido[]; aviso?: string }> {
  const conhecido = lerFormatoConhecido(a.linhas, a.nome, cfg.converterParaUnidade);
  if (conhecido && conhecido.pedidos.length) { avisar({ t: 'formato', formato: conhecido.formato }); return { metodo: conhecido.formato, pedidos: conhecido.pedidos }; }

  const temTexto = a.linhas.some((l) => l !== '<<fim-da-pagina>>' && l.trim());
  if (!temTexto && !a.imagens.length) return { metodo: 'nenhum', pedidos: [], aviso: 'o PDF não tem texto nem páginas legíveis.' };

  let ultimo = 0, contagem = -1;
  try {
    const r = await perguntarComReserva(env, temTexto ? cfg.modelosTexto : cfg.modelosVisao, temTexto
      ? { instrucoes: INSTRUCOES, texto: `Texto do PDF "${a.nome}" (as linhas mantêm a posição das colunas):\n\n${a.linhas.join('\n')}` }
      : { instrucoes: INSTRUCOES, texto: `Estas são as páginas do PDF escaneado "${a.nome}". Extraia todos os pedidos.`, imagens: a.imagens }, esquemaIA, {
      tentando: (modelo) => { ultimo = 0; contagem = -1; avisar({ t: 'ia', modelo, estado: 'lendo' }); },
      falhou: (modelo, erro) => avisar({ t: 'ia', modelo, estado: 'falhou', erro }),
      // a IA escreve aos poucos: a cada ~0,3 s manda o que já está completo (só se apareceu coisa nova)
      texto: (acumulado) => {
        if (Date.now() - ultimo < 300) return;
        ultimo = Date.now();
        const pedidos = paraAoVivo((jsonParcial(acumulado) as { pedidos?: unknown } | null)?.pedidos);
        const n = pedidos.reduce((s, p) => s + 1 + p.itens.length, 0);
        if (n !== contagem) { contagem = n; avisar({ t: 'parcial', pedidos }); }
      },
    });
    const pedidos = r.dados.pedidos.map((p) => ({
      numero: p.numero ? String(p.numero).trim() : null,
      data: /^\d{4}-\d{2}-\d{2}$/.test(p.data || '') ? p.data! : null,
      cliente: { nome: p.cliente?.nome || '', documentos: (p.cliente?.documentos || []).map((d) => String(d).replace(/\D/g, '')).filter(Boolean) },
      itens: p.itens.map((i) => {
        const unidade = String(i.unidade || '').trim().toUpperCase().slice(0, 20);
        const fator = embalagemValida(unidade, i.porEmbalagem);
        return {
          codigo: String(i.codigo || '').trim(), descricao: i.descricao || '', quantidade: Number(i.quantidade) || 0, valor: Number(i.valor) || 0,
          ...(unidade ? { embalagem: `${unidade}${fator > 1 ? ` ${fator}` : ''}`, fator } : {}),
        };
      }),
      arquivo: a.nome,
    }));
    // mesma conversão dos modelos conhecidos: caixas -> potes (se ligada nas Configurações)
    paraUnidade(pedidos, cfg.converterParaUnidade);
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
    if (p.conferencia) g.conferencia = { totalDeclarado: g.conferencia?.totalDeclarado ?? p.conferencia.totalDeclarado, notas: [...new Set([...(g.conferencia?.notas || []), ...p.conferencia.notas])] };
    if (p.totalPdf != null) g.totalPdf = Math.round(((g.totalPdf || 0) + p.totalPdf) * 100) / 100;
    if (!g.arquivos.includes(p.arquivo)) g.arquivos.push(p.arquivo);
  }
  return [...mapa.values()];
}
