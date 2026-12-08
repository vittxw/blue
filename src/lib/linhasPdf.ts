// Reconstrói as linhas de uma página do PDF pela posição de cada pedaço de texto.
// Mesmo algoritmo do site antigo (textoDoPdf). Função pura: usada no navegador e nos testes.
export type ItemTexto = { str: string; transform: number[]; width: number };

export function linhasDaPagina(items: ItemTexto[]): string[] {
  const porY: { y: number; partes: { x: number; s: string; w: number }[] }[] = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let l = porY.find((g) => Math.abs(g.y - y) < 3);
    if (!l) porY.push((l = { y, partes: [] }));
    l.partes.push({ x, s: it.str, w: it.width || 0 });
  }
  porY.sort((a, b) => b.y - a.y);
  return porY.map((l) => {
    l.partes.sort((a, b) => a.x - b.x);
    let txt = '', fim: number | null = null;
    for (const pt of l.partes) {
      if (fim !== null) txt += pt.x - fim > 12 ? '   ' : (pt.x - fim > 1.5 ? ' ' : '');
      txt += pt.s; fim = pt.x + pt.w;
    }
    return txt.replace(/\s+$/, '').slice(0, 2000); // o servidor aceita até 2000 caracteres por linha
  });
}

export const FIM_PAGINA = '<<fim-da-pagina>>';
// PDF escaneado: quase nenhum texto
export const temTexto = (linhas: string[]) => linhas.filter((l) => l !== FIM_PAGINA && l.trim()).length >= 3;
