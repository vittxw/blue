// Leitura dos arquivos no navegador, antes de mandar ao servidor:
// - PDF com texto: reconstrói as linhas pela posição (mesmo algoritmo do site antigo)
// - PDF escaneado: tira "fotos" das páginas
// - Foto: reduz para caber no limite da IA da NVIDIA (imagens embutidas até ~180 KB)
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { LeituraArquivo } from '../../shared/tipos';
import { linhasComPosicao, type PaginaPreview } from './leituraAoVivo';
import { FIM_PAGINA, linhasDaPagina, temTexto, type ItemTexto } from './linhasPdf';

GlobalWorkerOptions.workerSrc = workerUrl;

const LIMITE_IMAGEM = 170_000; // caracteres do data URL
const MAX_PAGINAS_IMAGEM = 10;


const MAX_PREVIEWS = 12;
const LARGURA_PREVIEW = 720;

export type AvisoPagina = { pagina: number; total: number; preview?: PaginaPreview };

// Preview da página (imagem pequena) com a posição de cada linha de texto, para a leitura ao vivo.
// Se der qualquer problema aqui, a leitura continua sem o preview.
async function preview(page: Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>, items: ItemTexto[]): Promise<PaginaPreview | undefined> {
  try {
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: LARGURA_PREVIEW / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
    const pedacos = items.filter((it) => it.str?.trim()).map((it) => {
      const [x, y] = base.convertToViewportPoint(it.transform[4], it.transform[5]);
      const h = Math.hypot(it.transform[2], it.transform[3]) || 8;
      return { str: it.str, x: x / base.width, y: y / base.height, w: (it.width || 0) / base.width, h: h / base.height };
    });
    return { imagem: canvas.toDataURL('image/jpeg', 0.72), proporcao: base.height / base.width, linhas: linhasComPosicao(pedacos) };
  } catch { return undefined; }
}

export async function lerPdf(arquivo: File, aoPagina?: (a: AvisoPagina) => void): Promise<LeituraArquivo> {
  const tarefa = getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), verbosity: 0 });
  const doc = await tarefa.promise;
  const linhas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    linhas.push(...linhasDaPagina(items as ItemTexto[]), FIM_PAGINA);
    if (aoPagina) aoPagina({ pagina: p, total: doc.numPages, preview: p <= MAX_PREVIEWS ? await preview(page, items as ItemTexto[]) : undefined });
  }

  // PDF sem texto (escaneado): manda as páginas como imagem
  const comTexto = temTexto(linhas);
  const imagens: string[] = [];
  if (!comTexto) {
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
  return { nome: arquivo.name.slice(0, 300), linhas: comTexto ? linhas.slice(0, 20000) : [], imagens };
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
