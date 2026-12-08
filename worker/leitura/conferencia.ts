// Conferência automática da leitura: compara o que foi lido (principalmente pela IA) com o texto do próprio PDF.
// Não muda nada do pedido, só aponta o que precisa de um olhar humano:
//  - item: preço, código ou descrição que não aparecem no PDF (a IA pode inventar ou trocar números)
//  - pedido: soma dos itens que não bate com nenhum total escrito no PDF (item faltando ou sobrando)
//  - pedido: o mesmo item repetido (a IA às vezes repete itens que continuam na outra página)
import type { LeituraArquivo } from '../../shared/tipos';
import type { PedidoLido } from './tipos';

export type Conferencia = { totalDeclarado: number | null; notas: string[] };

const FIM_PAGINA = '<<fim-da-pagina>>';
const r2 = (n: number) => Math.round(n * 100) / 100;
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const chave = (n: number) => r2(n).toFixed(2);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const soAlnum = (s: string) => norm(s).replace(/[^A-Z0-9]/g, '');

// número escrito no PDF (1.136,50 · 1136,50 · 1,136.50 · 1136.5 · 8) -> valor
function numeroDoTexto(t: string): number | null {
  let s = t.replace(/^R\$/i, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const numerosDa = (linha: string) => (linha.match(/R?\$?\d[\d.,]*\d|\d/g) || []).map((t) => numeroDoTexto(t.replace(/[.,]$/, ''))).filter((n): n is number => n != null);

export function conferir(pedidos: PedidoLido[], a: LeituraArquivo): Map<PedidoLido, Conferencia> {
  const linhas = a.linhas.filter((l) => l !== FIM_PAGINA);
  const comTexto = linhas.some((l) => l.trim());
  const resultado = new Map<PedidoLido, Conferencia>();

  const numeros = new Set<string>();
  for (const l of linhas) for (const n of numerosDa(l)) numeros.add(chave(n));
  const textoNorm = norm(linhas.join(' '));
  const textoAlnum = soAlnum(linhas.join(''));
  // totais escritos no PDF: números com centavos em linhas que falam de total
  const totais = [...new Set(linhas.filter((l) => /tota(l|is)\b/i.test(l)).flatMap((l) => (l.match(/\d[\d.,]*,\d{2}\b|\d[\d,]*\.\d{2}\b/g) || []).map((t) => numeroDoTexto(t)).filter((n): n is number => n != null && n > 0)))];

  for (const p of pedidos) {
    const notas: string[] = [];
    if (!comTexto) notas.push('Lido da imagem (PDF escaneado): confira quantidades e preços com o papel.');

    // repetidos
    const vistos = new Map<string, number>();
    for (const i of p.itens) {
      const k = `${soAlnum(i.codigo)}|${soAlnum(i.descricao)}|${i.caixas ?? i.quantidade}|${i.precoCaixa ?? i.valor}`;
      vistos.set(k, (vistos.get(k) || 0) + 1);
    }
    const repetidos = [...vistos.values()].filter((n) => n > 1).length;
    if (repetidos) notas.push(`${repetidos} item(ns) aparecem repetidos. Confira se o PDF tem mesmo a linha duas vezes.`);

    if (comTexto) {
      for (const i of p.itens) {
        const problemas: string[] = [];
        const preco = i.precoCaixa ?? i.valor;
        if (preco > 0 && !numeros.has(chave(preco)) && !numeros.has(chave(i.valor))) problemas.push(`o preço ${brl(preco)} não aparece no PDF`);
        const qtd = i.caixas ?? i.quantidade;
        if (qtd > 0 && !numeros.has(chave(qtd)) && !numeros.has(chave(i.quantidade))) problemas.push(`a quantidade ${qtd} não aparece no PDF`);
        if (i.codigo && soAlnum(i.codigo).length >= 3 && !textoAlnum.includes(soAlnum(i.codigo))) problemas.push(`o código ${i.codigo} não aparece no PDF`);
        const palavras = norm(i.descricao).split(/[^A-Z0-9]+/).filter((w) => w.length >= 3);
        const achadas = palavras.filter((w) => textoNorm.includes(w)).length;
        if (palavras.length >= 2 && achadas / palavras.length < 0.5) problemas.push('a descrição não bate com o PDF');
        if (problemas.length) i.alerta = `Confira: ${problemas.join('; ')}.`;
      }

      const soma = r2(p.itens.reduce((s, i) => s + (i.caixas ?? i.quantidade) * (i.precoCaixa ?? i.valor), 0));
      const perto = (t: number) => Math.abs(t - soma) <= Math.max(0.05, soma * 0.005);
      const bate = totais.find(perto);
      if (bate != null) resultado.set(p, { totalDeclarado: bate, notas });
      else {
        // só reclama se o PDF tem algum total parecido em tamanho (os outros "totais" são de peso, volume etc.)
        const candidatos = totais.filter((t) => t >= soma * 0.3 && t <= soma * 3).sort((x, y) => Math.abs(x - soma) - Math.abs(y - soma));
        if (soma > 0 && candidatos.length) {
          notas.push(`A soma dos itens (${brl(soma)}) não bate com o total do PDF (${brl(candidatos[0])}). Pode faltar ou sobrar item, ou o total inclui frete/imposto.`);
        }
        resultado.set(p, { totalDeclarado: candidatos[0] ?? null, notas });
      }
    } else resultado.set(p, { totalDeclarado: null, notas });
  }
  return resultado;
}
