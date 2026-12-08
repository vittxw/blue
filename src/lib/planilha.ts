// Inventário via planilha do Conta Azul (preenchido no navegador; o arquivo não precisa ir ao servidor).
// A planilha exportada em Estoque > Inventários > Novo inventário via planilha tem as colunas
// "Código do produto (SKU)", "Nome do produto", "Unidade de medida" e "Quantidade inventariada".
// Preenchemos só a quantidade e APAGAMOS as linhas de produtos fora do relatório
// (linha em branco zera o saldo no Conta Azul). (Mesma regra do site antigo.)
type Cell = { value: unknown };
type Linha = { getCell: (c: number) => Cell; eachCell: (fn: (c: Cell, col: number) => void) => void };

const normCod = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '');
const normNome = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const textoCelula = (c: Cell | undefined) => {
  const v = c?.value as { richText?: { text: string }[]; text?: string; result?: unknown } | string | number | null | undefined;
  if (v == null) return '';
  if (typeof v === 'object') return v.richText ? v.richText.map((t) => t.text).join('') : String(v.text ?? v.result ?? '');
  return String(v);
};

export type ItemPlanilha = { sku: string; nome: string; quantidade: number };

export async function preencherPlanilhaInventario(arquivo: File, itens: ItemPlanilha[]) {
  if (/\.xls$/i.test(arquivo.name)) throw new Error('A planilha está no formato .xls antigo. Abra no Excel e salve como .xlsx, ou exporte de novo do Conta Azul.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(await arquivo.arrayBuffer()); }
  catch { throw new Error('Não consegui abrir a planilha. Envie o arquivo .xlsx exportado em Estoque > Inventários > Novo inventário via planilha.'); }
  const ws = wb.worksheets.find((w) => w.state !== 'hidden') || wb.worksheets[0];
  // acha a linha de cabeçalho
  let cab = 0; let cols: { qtd?: number; sku?: number; nome?: number } = {};
  ws.eachRow((row: Linha, n: number) => {
    if (cab) return;
    row.eachCell((c, col) => {
      const t = normNome(textoCelula(c));
      if (/QUANTIDADE INVENTARIADA/.test(t)) cols.qtd = col;
      else if (/CODIGO/.test(t) || /SKU/.test(t)) cols.sku = col;
      else if (/NOME/.test(t)) cols.nome = col;
    });
    if (cols.qtd) cab = n; else cols = {};
  });
  if (!cab || !cols.qtd) throw new Error('Não achei a coluna "Quantidade inventariada". Envie a planilha exportada do Conta Azul, sem mudar o cabeçalho.');

  const porSku = new Map<string, ItemPlanilha>(), porNome = new Map<string, ItemPlanilha>();
  for (const i of itens) {
    if (i.sku) porSku.set(normCod(i.sku), i);
    if (i.nome) porNome.set(normNome(i.nome), i);
  }
  const usados = new Set<ItemPlanilha>(), apagar: number[] = [];
  let preenchidos = 0;
  for (let n = cab + 1; n <= ws.rowCount; n++) {
    const row = ws.getRow(n);
    const sku = cols.sku ? textoCelula(row.getCell(cols.sku)) : '';
    const nome = cols.nome ? textoCelula(row.getCell(cols.nome)) : '';
    if (!sku && !nome) continue; // linha vazia no fim
    const it = (sku && porSku.get(normCod(sku))) || porNome.get(normNome(nome));
    if (it && !usados.has(it)) {
      row.getCell(cols.qtd).value = Number(it.quantidade);
      usados.add(it);
      preenchidos++;
    } else apagar.push(n);
  }
  // apaga de baixo para cima para não bagunçar a numeração
  for (const n of apagar.reverse()) ws.spliceRows(n, 1);
  const faltando = itens.filter((i) => !usados.has(i)).map((i) => i.nome);
  const buffer = await wb.xlsx.writeBuffer();
  return { arquivo: new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), preenchidos, removidos: apagar.length, faltando };
}

export function baixar(blob: Blob, nome: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
