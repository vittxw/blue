// O site novo precisa ler os pedidos EXATAMENTE como o antigo.
// Roda os leitores antigos e os novos nos PDFs de exemplo e compara os resultados.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FIM_PAGINA, linhasDaPagina, type ItemTexto } from '../src/lib/linhasPdf';
import { lerFormatoConhecido } from '../worker/leitura/formatos';
import { agruparPorNumero } from '../worker/leitura/pedidos';
import { extrairPorRegras } from '../worker/leitura/regras';
import { casarProdutoLocal } from '../worker/casamento';
import type { ProdutoCA } from '../shared/tipos';
import { carregarAntigo, PASTA_ANTIGA, temAntigo } from './antigo';
import { COOP, TOTVS } from './amostras';

pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(resolve(__dirname, '../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')).href;

const EXEMPLOS = ['pedidos_layoutA.pdf', 'pedidos_layoutB.pdf'];
const semFuncoes = <T>(x: T): T => JSON.parse(JSON.stringify(x));

async function linhasNovas(buf: Uint8Array) {
  const tarefa = pdfjs.getDocument({ data: buf, verbosity: 0 });
  const doc = await tarefa.promise;
  const linhas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    linhas.push(...linhasDaPagina(items as ItemTexto[]), FIM_PAGINA);
  }
  await tarefa.destroy();
  return linhas;
}

describe.skipIf(!temAntigo)('equivalência com o site antigo', () => {
  const antigoExtrator = () => carregarAntigo('extrator.js', ['textoDoPdf', 'extrairPorRegras', 'linhaDeItem', 'agruparPorNumero'], {
    trocas: [["await import('pdfjs-dist/legacy/build/pdf.mjs')", '__pdfjs']], pdfjs,
  });
  const antigoFormatos = () => carregarAntigo('formatos.js', ['lerFormatoConhecido']);
  const antigoCasamento = () => carregarAntigo('casamento.js', ['casarProdutoLocal', 'tokens', 'chaveDesc', 'normCod']);

  const linhas: Record<string, { velhas: string[]; novas: string[] }> = {};
  beforeAll(async () => {
    for (const nome of EXEMPLOS) {
      const buf = readFileSync(resolve(PASTA_ANTIGA, 'exemplos', nome));
      linhas[nome] = {
        velhas: await antigoExtrator().textoDoPdf(new Uint8Array(buf)),
        novas: await linhasNovas(new Uint8Array(buf)),
      };
    }
  });

  for (const nome of EXEMPLOS) {
    describe(nome, () => {
      it('monta as mesmas linhas do PDF', () => {
        expect(linhas[nome].novas.length).toBeGreaterThan(5);
        expect(linhas[nome].novas).toEqual(linhas[nome].velhas);
      });

      it('lê o formato conhecido (TOTVS/COOP) igual, com conversão caixas → potes', () => {
        const velho = antigoFormatos().lerFormatoConhecido(linhas[nome].velhas, nome);
        const novo = lerFormatoConhecido(linhas[nome].novas, nome, true);
        expect(semFuncoes(novo)).toEqual(semFuncoes(velho));
      });

      it('o leitor por regras (sem IA) dá o mesmo resultado', () => {
        const velho = antigoExtrator().extrairPorRegras(linhas[nome].velhas, nome);
        const novo = extrairPorRegras(linhas[nome].novas, nome);
        expect(semFuncoes(novo)).toEqual(semFuncoes(velho));
      });

      it('junta pedidos com o mesmo número igual ao antigo', () => {
        const base = lerFormatoConhecido(linhas[nome].novas, nome, true)?.pedidos ?? extrairPorRegras(linhas[nome].novas, nome);
        const velho = antigoExtrator().agruparPorNumero(structuredClone(base)).map(({ arquivo: _, ...p }: { arquivo: string }) => p);
        const novo = agruparPorNumero(structuredClone(base));
        expect(semFuncoes(novo)).toEqual(semFuncoes(velho));
      });
    });
  }

  it('casa produtos com o catálogo igual ao antigo (memória, código, nome, sugestão, não encontrado)', () => {
    const itens = EXEMPLOS.flatMap((n) => (lerFormatoConhecido(linhas[n].novas, n, true)?.pedidos ?? extrairPorRegras(linhas[n].novas, n)).flatMap((p) => p.itens));
    expect(itens.length).toBeGreaterThan(3);
    // catálogo de teste: alguns produtos com o mesmo código, outros só com o nome (exato e parecido)
    const catalogo: ProdutoCA[] = itens.flatMap((i, k) => {
      if (k % 4 === 0) return [{ id: `cod-${k}`, nome: `PRODUTO ${k}`, codigo: i.codigo, ean: '', estoque: null, valor: null }];
      if (k % 4 === 1) return [{ id: `nome-${k}`, nome: i.descricao, codigo: '', ean: '', estoque: null, valor: null }];
      if (k % 4 === 2) return [{ id: `par-${k}`, nome: `${i.descricao} ESPECIAL`, codigo: '', ean: '', estoque: null, valor: null }];
      return [];
    });
    const velho = antigoCasamento();
    const memVelha = { produtos: { [`D:${velho.chaveDesc(itens[3].descricao)}`]: { id: 'cod-0', nome: 'PRODUTO 0' } }, clientes: {} };
    const memNova = { produtos: new Map(Object.entries(memVelha.produtos)), clientes: new Map() };
    const status = new Set<string>();
    for (const i of itens) {
      const v = velho.casarProdutoLocal(i, catalogo, memVelha);
      const n = casarProdutoLocal(i, catalogo, memNova);
      expect(semFuncoes(n)).toEqual(semFuncoes(v));
      status.add(n.status);
    }
    // o teste precisa ter passado por vários caminhos diferentes
    expect(status.size).toBeGreaterThanOrEqual(3);
  });
});

describe.skipIf(!temAntigo)('formatos conhecidos (TOTVS e COOP) iguais ao antigo', () => {
  const antigo = () => carregarAntigo('formatos.js', ['lerFormatoConhecido']);

  it('TOTVS: lê pedidos, cliente, prazo, itens em várias páginas e converte caixas em potes', () => {
    const novo = lerFormatoConhecido(TOTVS, 'oba.pdf', true)!;
    expect(semFuncoes(novo)).toEqual(semFuncoes(antigo().lerFormatoConhecido(TOTVS, 'oba.pdf')));
    expect(novo.formato).toMatch(/TOTVS/);
    expect(novo.pedidos).toHaveLength(2);
    const [p] = novo.pedidos;
    expect(p).toMatchObject({ numero: '11206664', data: '2026-12-05', prazo: 28, cliente: { documentos: ['57508426010998'] } });
    expect(p.itens.map((i) => i.descricao)).toEqual(['SORVETE CREME 1,5L POTE TRADICIONAL', 'PICOLE LIMAO', 'ACAI 2L']);
    // 2 caixas de 4 a R$ 118,20 -> 8 potes a R$ 29,55
    expect(p.itens[0]).toMatchObject({ quantidade: 8, valor: 29.55, caixas: 2, precoCaixa: 118.2 });
    expect(p.totalPdf).toBe(421.4);
  });

  it('COOP: lê pedido, comprador, prazo e preço líquido', () => {
    const novo = lerFormatoConhecido(COOP, 'coop.pdf', true)!;
    expect(semFuncoes(novo)).toEqual(semFuncoes(antigo().lerFormatoConhecido(COOP, 'coop.pdf')));
    expect(novo.pedidos).toHaveLength(1);
    const [p] = novo.pedidos;
    expect(p).toMatchObject({ numero: '4513091983', data: '2026-12-06', prazo: 30, cliente: { documentos: ['57508426000155'] } });
    expect(p.itens).toHaveLength(2);
    expect(p.itens[1]).toMatchObject({ codigo: '17896658417716', quantidade: 24, caixas: 2, precoCaixa: 38 });
  });

  it('sem conversão (configuração desligada) mantém as caixas', () => {
    const p = lerFormatoConhecido(TOTVS, 'oba.pdf', false)!.pedidos[0];
    expect(p.itens[0]).toMatchObject({ quantidade: 2, valor: 118.2 });
  });

  it('PDF de outro modelo não é confundido com TOTVS/COOP', () => {
    expect(lerFormatoConhecido(['PEDIDO DE COMPRA Nº 4512', 'Total do pedido: 674,00'], 'x.pdf', true)).toBeNull();
    expect(antigo().lerFormatoConhecido(['PEDIDO DE COMPRA Nº 4512', 'Total do pedido: 674,00'], 'x.pdf')).toBeNull();
  });
});
