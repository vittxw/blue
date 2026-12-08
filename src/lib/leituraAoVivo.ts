// Estado da leitura ao vivo (tela de Pedidos): o navegador abre o PDF (preview + texto com posição) e o servidor
// manda cada etapa (formato, IA lendo, itens que a IA já escreveu, pedidos lidos, salvos).
// Funções puras: a tela só desenha o estado; os testes conferem as transições.
import type { EventoLeitura, PedidoAoVivo, PedidoRegistro } from '../../shared/tipos';

// linha do texto do PDF com a posição na página (frações de 0 a 1, a partir do canto de cima à esquerda)
export type LinhaPos = { texto: string; x: number; y: number; w: number; h: number };
export type PaginaPreview = { imagem: string; proporcao: number; linhas: LinhaPos[] };

export type ArquivoAoVivo = {
  nome: string;
  paginasTotal: number;
  paginasLidas: number;
  previews: PaginaPreview[];
  escaneado: boolean;
  etapa: 'abrindo' | 'texto' | 'esperando' | 'formato' | 'ia' | 'pronto';
  formato?: string;
  modelo?: string;
  falhas: { modelo: string; erro: string }[];
  pedidos: PedidoAoVivo[];
  definitivo: boolean; // true = pedidos lidos de vez (não é mais a resposta parcial da IA)
  metodo?: string;
  aviso?: string;
};

export type EstadoLeitura = {
  fase: 'lendo' | 'enviando' | 'analisando' | 'casando' | 'pronto' | 'erro';
  arquivos: ArquivoAoVivo[];
  atual: number;
  casando: { pedidos: number; itens: number } | null;
  salvos: PedidoRegistro[];
  erro: string | null;
  inicio: number;
  fim: number | null;
};

export type AcaoLeitura =
  | { t: 'abrir'; nomes: string[]; agora: number }
  | { t: 'pagina'; arquivo: number; total: number; pagina: number; preview?: PaginaPreview }
  | { t: 'escaneado'; arquivo: number }
  | { t: 'enviando' }
  | { t: 'evento'; e: EventoLeitura; agora: number }
  | { t: 'falha'; erro: string; agora: number };

export const inicial = (nomes: string[], agora: number): EstadoLeitura => ({
  fase: 'lendo', atual: 0, casando: null, salvos: [], erro: null, inicio: agora, fim: null,
  arquivos: nomes.map((nome) => ({ nome, paginasTotal: 0, paginasLidas: 0, previews: [], escaneado: false, etapa: 'abrindo', falhas: [], pedidos: [], definitivo: false })),
});

const mudarArquivo = (s: EstadoLeitura, i: number, fn: (a: ArquivoAoVivo) => ArquivoAoVivo): EstadoLeitura =>
  s.arquivos[i] ? { ...s, arquivos: s.arquivos.map((a, k) => (k === i ? fn(a) : a)) } : s;

export function leituraReducer(s: EstadoLeitura, a: AcaoLeitura): EstadoLeitura {
  switch (a.t) {
    case 'abrir': return inicial(a.nomes, a.agora);
    case 'pagina': return mudarArquivo({ ...s, atual: a.arquivo }, a.arquivo, (x) => ({
      ...x, etapa: 'texto', paginasTotal: a.total, paginasLidas: Math.max(x.paginasLidas, a.pagina),
      previews: a.preview ? [...x.previews, a.preview] : x.previews,
    }));
    case 'escaneado': return mudarArquivo(s, a.arquivo, (x) => ({ ...x, escaneado: true }));
    case 'enviando': return { ...s, fase: 'enviando', atual: 0, arquivos: s.arquivos.map((x) => ({ ...x, etapa: 'esperando' })) };
    case 'falha': return { ...s, fase: 'erro', erro: a.erro, fim: a.agora };
    case 'evento': {
      const e = a.e;
      switch (e.t) {
        case 'formato': return mudarArquivo({ ...s, fase: 'analisando', atual: e.arquivo }, e.arquivo, (x) => ({ ...x, etapa: 'formato', formato: e.formato }));
        case 'ia':
          return mudarArquivo({ ...s, fase: 'analisando', atual: e.arquivo }, e.arquivo, (x) => (e.estado === 'lendo'
            ? { ...x, etapa: 'ia', modelo: e.modelo, pedidos: [], definitivo: false } // modelo novo começa do zero
            : { ...x, falhas: [...x.falhas, { modelo: e.modelo, erro: e.erro || 'falhou' }] }));
        case 'parcial': return mudarArquivo({ ...s, fase: 'analisando', atual: e.arquivo }, e.arquivo, (x) => (x.definitivo ? x : { ...x, pedidos: e.pedidos }));
        case 'lidos': return mudarArquivo({ ...s, fase: 'analisando', atual: Math.min(e.arquivo + 1, s.arquivos.length - 1) }, e.arquivo, (x) => ({
          ...x, etapa: 'pronto', pedidos: e.pedidos, definitivo: true, metodo: e.metodo, aviso: e.aviso,
        }));
        case 'casando': return { ...s, fase: 'casando', casando: { pedidos: e.pedidos, itens: e.itens } };
        case 'salvo': return { ...s, salvos: [...s.salvos.filter((p) => p.id !== e.pedido.id), e.pedido] };
        case 'fim': return { ...s, fase: 'pronto', salvos: e.pedidos, fim: a.agora };
        case 'erro': return { ...s, fase: 'erro', erro: e.erro, fim: a.agora };
      }
    }
  }
  return s;
}

// ---------- onde está cada item no PDF ----------
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const alnum = (s: string) => norm(s).replace(/[^A-Z0-9]/g, '');

// Para cada item, a linha do PDF de onde ele veio (pelo código, ou pelas primeiras palavras da descrição).
// Uma linha só serve a um item. Devolve [página, linha] ou null.
export function acharLinhas(itens: { codigo: string; descricao: string }[], paginas: { linhas: LinhaPos[] }[]): ([number, number] | null)[] {
  const usadas = new Set<string>();
  const todas = paginas.flatMap((p, pi) => p.linhas.map((l, li) => ({ pi, li, a: alnum(l.texto), n: norm(l.texto) })));
  return itens.map((it) => {
    const cod = alnum(it.codigo);
    const palavras = norm(it.descricao).split(/[^A-Z0-9]+/).filter((w) => w.length >= 3).slice(0, 3);
    const livre = (x: (typeof todas)[number]) => !usadas.has(`${x.pi}:${x.li}`);
    const achou = (cod.length >= 3 ? todas.find((x) => livre(x) && x.a.includes(cod) && (!palavras.length || x.n.includes(palavras[0]))) : undefined)
      ?? (cod.length >= 3 ? todas.find((x) => livre(x) && x.a.includes(cod)) : undefined)
      ?? (palavras.length ? todas.find((x) => livre(x) && palavras.every((w) => x.n.includes(w))) : undefined);
    if (!achou) return null;
    usadas.add(`${achou.pi}:${achou.li}`);
    return [achou.pi, achou.li];
  });
}

// Agrupa os pedaços de texto de uma página em linhas com posição (mesma regra de "mesma linha" do leitor).
export type PedacoPos = { str: string; x: number; y: number; w: number; h: number }; // já em frações da página
export function linhasComPosicao(pedacos: PedacoPos[]): LinhaPos[] {
  const grupos: { y: number; ps: PedacoPos[] }[] = [];
  for (const p of pedacos) {
    if (!p.str.trim()) continue;
    let g = grupos.find((x) => Math.abs(x.y - p.y) < 0.004);
    if (!g) grupos.push((g = { y: p.y, ps: [] }));
    g.ps.push(p);
  }
  grupos.sort((a, b) => a.y - b.y);
  return grupos.map((g) => {
    g.ps.sort((a, b) => a.x - b.x);
    const x = Math.min(...g.ps.map((p) => p.x)), fim = Math.max(...g.ps.map((p) => p.x + p.w));
    const topo = Math.min(...g.ps.map((p) => p.y - p.h)), base = Math.max(...g.ps.map((p) => p.y));
    return { texto: g.ps.map((p) => p.str).join(' '), x, y: Math.max(0, topo), w: Math.max(0.01, fim - x), h: Math.max(0.008, base - topo) };
  });
}
