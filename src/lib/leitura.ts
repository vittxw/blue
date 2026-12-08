// Leitura dos arquivos no navegador, antes de mandar ao servidor:
// - PDF com texto: reconstrói as linhas pela posição (mesmo algoritmo do site antigo)
// - PDF escaneado: tira "fotos" das páginas
// - Foto: reduz para caber no limite da IA da NVIDIA (imagens embutidas até ~180 KB)
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { LeituraArquivo } from '../../shared/tipos';

GlobalWorkerOptions.workerSrc = workerUrl;

const LIMITE_IMAGEM = 170_000; // caracteres do data URL
const MAX_PAGINAS_IMAGEM = 10;

type ItemTexto = { str: string; transform: number[]; width: number };

export async function lerPdf(arquivo: File): Promise<LeituraArquivo> {
  const tarefa = getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), verbosity: 0 });
  const doc = await tarefa.promise;
  const linhas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const porY: { y: number; partes: { x: number; s: string; w: number }[] }[] = [];
    for (const it of items as ItemTexto[]) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let l = porY.find((g) => Math.abs(g.y - y) < 3);
      if (!l) porY.push((l = { y, partes: [] }));
      l.partes.push({ x, s: it.str, w: it.width || 0 });
    }
    porY.sort((a, b) => b.y - a.y);
    for (const l of porY) {
      l.partes.sort((a, b) => a.x - b.x);
      let txt = '', fim: number | null = null;
      for (const pt of l.partes) {
        if (fim !== null) txt += pt.x - fim > 12 ? '   ' : (pt.x - fim > 1.5 ? ' ' : '');
        txt += pt.s; fim = pt.x + pt.w;
      }
      linhas.push(txt.replace(/\s+$/, '').slice(0, 2000));
    }
    linhas.push('<<fim-da-pagina>>');
  }

  // PDF sem texto (escaneado): manda as páginas como imagem
  const temTexto = linhas.filter((l) => l !== '<<fim-da-pagina>>' && l.trim()).length >= 3;
  const imagens: string[] = [];
  if (!temTexto) {
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGINAS_IMAGEM); p++) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      imagens.push(comprimir(canvas));
    }
  }
  await tarefa.destroy();
  return { nome: arquivo.name.slice(0, 300), linhas: temTexto ? linhas.slice(0, 20000) : [], imagens };
}

export async function lerImagem(arquivo: File): Promise<LeituraArquivo> {
  const bmp = await createImageBitmap(arquivo);
  const canvas = document.createElement('canvas');
  const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  canvas.width = Math.round(bmp.width * escala); canvas.height = Math.round(bmp.height * escala);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return { nome: arquivo.name.slice(0, 300), linhas: [], imagens: [comprimir(canvas)] };
}

// JPEG cada vez menor (qualidade, depois tamanho) até caber no limite
function comprimir(origem: HTMLCanvasElement) {
  let canvas = origem;
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length <= LIMITE_IMAGEM) return url;
    }
    const menor = document.createElement('canvas');
    menor.width = Math.round(canvas.width * 0.8); menor.height = Math.round(canvas.height * 0.8);
    const ctx = menor.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, menor.width, menor.height);
    ctx.drawImage(canvas, 0, 0, menor.width, menor.height);
    canvas = menor;
  }
  return canvas.toDataURL('image/jpeg', 0.4);
}
