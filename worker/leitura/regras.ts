// Leitor automático por regras, para PDFs que não são de um modelo conhecido e quando a IA não responde.
// (Copiado do site antigo, sem mudança de regra.)
import type { ItemLido, PedidoLido } from './tipos';

const numBR = (s: string | null | undefined) => {
  if (s == null) return NaN;
  let t = String(s).trim().replace(/^R\$\s*/i, '');
  if (/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(t) || /^-?\d+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  return Number(t);
};
const ehNumero = (s: string) => /^(R\$)?-?\d{1,3}([.,]\d{3})*([.,]\d+)?$|^(R\$)?-?\d+([.,]\d+)?$/.test(s);
const UNIDADES = /^(un|und|unid|pc|pç|pcs|cx|kg|g|m|mt|m2|m²|m3|l|lt|par|jg|rl|fd|sc|tb|cj|kit|dz)\.?$/i;
const RE_DOC = /\b(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})\b/g;
const RE_DATA = /\b(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})\b/;
const RE_PEDIDO = /(?:n[º°o]\.?\s*(?:do\s+)?pedido|pedido\s*(?:de\s+(?:venda|compra))?\s*(?:n[º°o.]*|número|numero|nr\.?|#)?|ordem\s+de\s+compra\s*(?:n[º°o.]*|#)?|\bO\.?C\.?\s*(?:n[º°o.]*|#)?)\s*[:-]?\s*([A-Z0-9][A-Z0-9\-/.]{0,24})/i;
const SEM_ITEM = /\b(sub-?total|total|frete|desconto|impostos?|icms|ipi|valor\s+(?:total|dos\s+produtos)|peso|vencimento|parcela|cnpj|cpf|telefone|fone|cep|e-?mail|inscri)/i;

function dataISO(txt: string) {
  const m = RE_DATA.exec(txt || '');
  if (!m) return null;
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

export function linhaDeItem(linha: string): ItemLido | null {
  if (SEM_ITEM.test(linha)) return null;
  const toks = linha.trim().split(/\s+/);
  const tirados: string[] = []; // tokens do fim da linha (números, unidades, R$)
  while (toks.length && (ehNumero(toks[toks.length - 1]) || UNIDADES.test(toks[toks.length - 1]) || /^R\$$/i.test(toks[toks.length - 1]))) tirados.unshift(toks.pop()!);
  const idxNums = tirados.map((t, k) => (ehNumero(t) ? k : -1)).filter((k) => k >= 0);
  const nums = idxNums.map((k) => numBR(tirados[k]));
  if (nums.length < 2 || toks.length === 0) return null;
  // devolve à descrição os números que não fazem parte de qtd/valor/total (ex.: "1/4 x 2")
  const devolver = (usados: number) => { const ini = idxNums[idxNums.length - usados]; toks.push(...tirados.slice(0, ini)); };
  let quantidade: number, valor: number;
  const n = nums.slice(-3);
  const fecha = (q: number, v: number, t: number) => Math.abs(q * v - t) <= Math.max(0.02, t * 0.005);
  if (n.length === 3 && fecha(n[0], n[1], n[2])) { [quantidade, valor] = n; devolver(3); }
  else if (n.length === 3 && fecha(n[1], n[0], n[2])) { [valor, quantidade] = n; devolver(3); }
  else if (nums.length >= 4 && fecha(nums[nums.length - 4], nums[nums.length - 2], nums[nums.length - 1])) {
    quantidade = nums[nums.length - 4]; valor = nums[nums.length - 2]; devolver(4); // qtd, (número), valor, total
  } else if (n.length === 2) { [quantidade, valor] = n; devolver(2); }
  else { [quantidade, valor] = [n[0], n[1]]; devolver(3); }
  if (!(quantidade > 0) || !(valor >= 0)) return null;

  // número de sequência (1, 2, 3...) antes do código
  if (toks.length > 2 && /^\d{1,3}$/.test(toks[0]) && /\d/.test(toks[1])) toks.shift();
  let codigo = '';
  if (toks.length > 1 && /\d/.test(toks[0]) && toks[0].length <= 20 && /^[A-Za-z0-9\-_./]+$/.test(toks[0]) && !/^\d+([.,]\d+)?$/.test(toks[0])) codigo = toks.shift()!;
  else if (toks.length > 1 && /^\d{3,}$/.test(toks[0])) codigo = toks.shift()!; // código só com números
  // unidade logo depois da descrição
  while (toks.length > 1 && (UNIDADES.test(toks[toks.length - 1]) || /^R\$$/i.test(toks[toks.length - 1]))) toks.pop();
  const descricao = toks.join(' ').replace(/\s{2,}/g, ' ').trim();
  if (!/[A-Za-zÀ-ú]{2}/.test(descricao)) return null;
  return { codigo, descricao, quantidade, valor };
}

export function extrairPorRegras(linhas: string[], arquivo: string): PedidoLido[] {
  const blocos: { numero: string | null; linhas: string[] }[] = [];
  let atual: { numero: string | null; linhas: string[] } | null = null;
  for (const l of linhas) {
    const m = /\b(total|valor|subtotal)\b/i.test(l) ? null : RE_PEDIDO.exec(l);
    if (m && /\d/.test(m[1])) {
      const num = m[1].replace(/[.\-/]+$/, '');
      if (!atual || atual.numero !== num) blocos.push((atual = { numero: num, linhas: [] }));
    }
    if (!atual) blocos.push((atual = { numero: null, linhas: [] }));
    atual.linhas.push(l);
  }
  return blocos.map((b) => {
    const texto = b.linhas.join('\n');
    const documentos = [...new Set((texto.match(RE_DOC) || []).map((d) => d.replace(/\D/g, '')))];
    let nomeCliente = '';
    for (const l of b.linhas) {
      const m = /(?:cliente|raz[ãa]o\s+social|comprador|destinat[áa]rio|sacado|nome)\s*[:-]\s*(.+)/i.exec(l);
      if (m) { nomeCliente = m[1].split(/\s{3,}|\b(?:CNPJ|CPF)\b/i)[0].trim(); if (nomeCliente) break; }
    }
    const linhaData = b.linhas.find((l) => /(emiss[ãa]o|data)/i.test(l) && RE_DATA.test(l)) || texto;
    const itens = b.linhas.map(linhaDeItem).filter((x): x is ItemLido => !!x);
    return { numero: b.numero, cliente: { nome: nomeCliente, documentos }, data: dataISO(linhaData), itens, arquivo };
  }).filter((p) => p.numero || p.itens.length);
}
