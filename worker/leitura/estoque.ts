// Leitura do relatório de estoque (foto ou PDF) com IA da NVIDIA, com modelos reserva.
import { z } from 'zod';
import type { Configuracao, LeituraArquivo } from '../../shared/tipos';
import { perguntarComReserva } from './ia';

const esquema = z.object({
  data_relatorio: z.string().nullish(),
  titulo: z.string().nullish(),
  itens: z.array(z.object({
    codigo: z.coerce.string().nullish(),
    produto: z.string(),
    caixas: z.coerce.number().nullish(),
    potes: z.coerce.number().nullish(),
    detalhe: z.string().nullish(),
  })),
});

const INSTRUCOES = `Você lê relatórios de posição de estoque e responde SOMENTE com um objeto JSON, sem texto antes ou depois.
Formato exato:
{"data_relatorio":"AAAA-MM-DD ou vazio","titulo":"string","itens":[{"codigo":"string ou vazio","produto":"string","caixas":0,"potes":0,"detalhe":"string"}]}
Regras: extraia TODAS as linhas de produto da tabela. Não inclua a linha de TOTAL GERAL. "potes" é a quantidade em unidades (coluna POTES/UNIDADES; se não existir, 0); "caixas" é o total de caixas (ou 0).
Leia os números com cuidado (separador de milhar é ponto: "1.136" = 1136). Se uma linha não tiver código, deixe codigo vazio.
Em "detalhe", resuma as quantidades por local/depósito com os nomes das colunas (ex.: "Congelart 20 · Friozem 220").`;

export async function lerRelatorioEstoque(env: Env, cfg: Configuracao, a: LeituraArquivo) {
  const temTexto = a.linhas.some((l) => l !== '<<fim-da-pagina>>' && l.trim());
  if (!temTexto && !a.imagens.length) throw new Error('O arquivo não tem texto nem imagem legível.');
  const r = await perguntarComReserva(env, temTexto ? cfg.modelosTexto : cfg.modelosVisao, temTexto
    ? { instrucoes: INSTRUCOES, texto: `Texto do relatório "${a.nome}" (as linhas mantêm a posição das colunas):\n\n${a.linhas.join('\n')}` }
    : { instrucoes: INSTRUCOES, texto: 'Leia este relatório de posição de estoque.', imagens: a.imagens }, esquema);
  const d = r.dados;
  return {
    data: /^\d{4}-\d{2}-\d{2}$/.test(d.data_relatorio || '') ? d.data_relatorio! : null,
    titulo: d.titulo || '',
    arquivo: a.nome,
    modelo: r.modelo,
    itens: d.itens
      .filter((i) => i.produto && !/total\s+geral/i.test(i.produto))
      .map((i) => ({ codigo: String(i.codigo || '').trim(), descricao: String(i.produto).trim(), caixas: Number(i.caixas) || 0, potes: Number(i.potes) || 0, detalhe: i.detalhe || '' })),
  };
}
