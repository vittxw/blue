// Estados de um pedido e da conferência de estoque: o que a tela mostra e o que o servidor deixa enviar.
import { describe, expect, it } from 'vitest';
import { aEnviar, chaveItem, completo, itemOk, marcados, opcaoCondicao, pendencias, pronto, totalPedido } from '../shared/regras';
import type { DadosPedido, ItemPedido, ProdutoCA } from '../shared/tipos';
import { marcadosDe, pendentesDe, preparar, problemas } from '../src/lib/estoque';
import { juntar } from '../src/lib/juntar';
import { extrairJson } from '../worker/leitura/ia';

const prod = (id: string): ProdutoCA => ({ id, nome: `Produto ${id}`, codigo: id, ean: '', estoque: 10, valor: 5 });
const item = (o: Partial<ItemPedido> = {}): ItemPedido => ({
  id: crypto.randomUUID(), enviadoNo: null, selecionado: true, codigo: 'A1', descricao: 'Sorvete creme', quantidade: 2, valor: 10, embalagem: '',
  caixas: null, precoCaixa: null, codigoPdf: 'A1', descricaoPdf: 'Sorvete creme', produto: prod('p1'), status: 'codigo', candidatos: [], removido: false, ...o,
});
const pedido = (o: Partial<DadosPedido> = {}): DadosPedido => ({
  numero: '123', arquivos: ['a.pdf'], data: '2026-12-07', prazo: 30, totalPdf: null, tipoPagamento: 'BOLETO_BANCARIO',
  clientePdf: { nome: 'Mercado X', documentos: ['12345678000190'] }, cliente: { id: 'c1', nome: 'Mercado X', documento: '12345678000190' },
  statusCliente: 'documento', candidatosCliente: [], envios: [], itens: [item()], erroEnvio: null, ...o,
});

describe('estados do pedido', () => {
  it('pronto: cliente e produtos confirmados, itens marcados', () => {
    const p = pedido();
    expect(pendencias(p)).toEqual([]);
    expect(pronto(p)).toBe(true);
    expect(completo(p)).toBe(false);
  });

  it('sem número do pedido', () => {
    expect(pendencias(pedido({ numero: '  ' }))).toContain('Informe o nº do pedido.');
  });

  it('cliente parecido (confirmar) e cliente não encontrado têm mensagens diferentes', () => {
    expect(pendencias(pedido({ cliente: null, statusCliente: 'sugestao' }))[0]).toMatch(/^Confirme o cliente: “Mercado X”/);
    expect(pendencias(pedido({ cliente: null, statusCliente: 'nao_encontrado', clientePdf: { nome: '', documentos: ['12345678000190'] } }))[0])
      .toBe('Cliente “12.345.678/0001-90” não encontrado no Conta Azul. Cadastre-o lá ou busque outro.');
  });

  it('produto sugerido, não cadastrado e quantidade inválida', () => {
    const p = pedido({ itens: [
      item({ produto: null, status: 'sugestao', descricao: 'Picolé', codigo: 'B2' }),
      item({ produto: null, status: 'nao_encontrado', descricao: 'Açaí', codigo: '' }),
      item({ quantidade: 0, descricao: 'Pote' }),
    ] });
    const l = pendencias(p);
    expect(l).toHaveLength(3);
    expect(l[0]).toMatch(/^Confirme o produto de “Picolé” \(cód\. B2\)/);
    expect(l[1]).toMatch(/^Produto “Açaí” NÃO está cadastrado/);
    expect(l[2]).toBe('Quantidade inválida em “Pote”.');
    expect(pronto(p)).toBe(false);
  });

  it('item desmarcado não gera pendência; nenhum marcado gera', () => {
    const p = pedido({ itens: [item(), item({ produto: null, status: 'nao_encontrado', selecionado: false })] });
    expect(pendencias(p)).toEqual([]);
    expect(marcados(p)).toHaveLength(1);
    expect(pendencias(pedido({ itens: [item({ selecionado: false })] }))).toContain('Nenhum item marcado para este orçamento.');
  });

  it('enviado em parte: só o que falta vai no próximo orçamento', () => {
    const p = pedido({ itens: [item({ enviadoNo: { numeroVenda: '50', em: '' }, selecionado: false }), item({ valor: 3, quantidade: 4 })] });
    expect(completo(p)).toBe(false);
    expect(aEnviar(p)).toHaveLength(1);
    expect(totalPedido(p)).toBe(12);
    expect(pronto(p)).toBe(true);
  });

  it('enviado por completo: sem pendências e não fica "pronto" de novo', () => {
    const p = pedido({ itens: [item({ enviadoNo: { numeroVenda: '50', em: '' }, selecionado: false })] });
    expect(completo(p)).toBe(true);
    expect(pendencias(p)).toEqual([]);
    expect(pronto(p)).toBe(false);
  });

  it('pedido sem itens não conta como completo', () => {
    expect(completo(pedido({ itens: [] }))).toBe(false);
  });

  it('item removido conta como ok e sai do total', () => {
    const p = pedido({ itens: [item(), item({ removido: true, produto: null, status: 'nao_encontrado', valor: 999 })] });
    expect(itemOk(p.itens[1])).toBe(true);
    expect(totalPedido(p)).toBe(20);
  });

  it('chave do item: pelo código do PDF ou, sem código, pela descrição', () => {
    expect(chaveItem({ codigoPdf: 'AB-12', descricaoPdf: 'x' })).toBe('C:AB12');
    expect(chaveItem({ codigoPdf: '', descricaoPdf: '  Sorvete   CREME ' })).toBe('D:sorvete creme');
  });

  it('condição de pagamento aceita pelo Conta Azul (o site antigo mandava "30 dias", que era recusado)', () => {
    expect(opcaoCondicao(0)).toBe('À vista');
    expect(opcaoCondicao(30)).toBe('30');
  });
});

describe('duas pessoas no mesmo pedido', () => {
  it('vale a edição daqui, mas os envios feitos lá não se perdem', () => {
    const a = item(), b = item();
    const meu = pedido({ numero: '123-EDITADO', itens: [a, { ...b, quantidade: 99 }] });
    const doServidor = pedido({
      itens: [{ ...a, enviadoNo: { numeroVenda: '77', em: 'x' }, selecionado: false }, b],
      envios: [{ numeroVenda: '77', em: 'x', total: 20, qtdItens: 1 }],
    });
    const r = juntar(meu, doServidor);
    expect(r.numero).toBe('123-EDITADO');
    expect(r.itens[1].quantidade).toBe(99);
    expect(r.itens[0].enviadoNo?.numeroVenda).toBe('77');
    expect(r.itens[0].selecionado).toBe(false);
    expect(r.envios).toHaveLength(1);
    expect(meu.itens[0].enviadoNo).toBeNull(); // não altera o original
  });
});

describe('estados da conferência de estoque', () => {
  const lido = preparar({
    data: '2026-12-01', titulo: 'Posição', arquivo: 'r.pdf',
    itens: [
      { codigo: '1', descricao: 'Creme', caixas: 2, potes: 8, detalhe: '', casamento: { status: 'codigo', produto: prod('p1'), candidatos: [] } },
      { codigo: '2', descricao: 'Uva', caixas: 3, potes: 0, detalhe: '', casamento: { status: 'sugestao', produto: null, candidatos: [prod('p2')] } },
      { codigo: '', descricao: 'Limão', caixas: 0, potes: 0, detalhe: '', casamento: { status: 'nao_encontrado', produto: null, candidatos: [] } },
    ],
  });

  it('novo estoque = potes, ou caixas quando não há potes', () => {
    expect(lido.itens.map((i) => i.novo)).toEqual([8, 3, 0]);
    expect(lido.itens.every((i) => i.marcado && !i.resultado)).toBe(true);
  });

  it('marcados sem produto confirmado viram problemas', () => {
    const l = problemas(lido);
    expect(l).toHaveLength(2);
    expect(l[0]).toMatch(/^Confirme o produto de “Uva” \(cód\. 2\)/);
    expect(l[1]).toMatch(/^“Limão” NÃO está cadastrado/);
  });

  it('desmarcar resolve; quantidade vazia é problema', () => {
    const r = structuredClone(lido);
    r.itens[1].marcado = false; r.itens[2].marcado = false;
    expect(problemas(r)).toEqual([]);
    r.itens[0].novo = '';
    expect(problemas(r)).toEqual(['Quantidade inválida em “Creme”.']);
  });

  it('item conferido sai das pendências', () => {
    const r = structuredClone(lido);
    r.itens[0].resultado = { ok: true, erro: null };
    expect(pendentesDe(r)).toHaveLength(2);
    expect(marcadosDe(r).map((i) => i.descricao)).toEqual(['Uva', 'Limão']);
    expect(pendentesDe(null)).toEqual([]);
  });
});

describe('resposta da IA', () => {
  it('tira raciocínio, cerca de código e texto em volta', () => {
    expect(extrairJson('<think>{"x":1}</think>Aqui está:\n```json\n{"pedidos":[]}\n```')).toEqual({ pedidos: [] });
    expect(extrairJson('ok {"a": {"b": 2}} fim')).toEqual({ a: { b: 2 } });
  });
  it('sem JSON é erro (passa para o próximo modelo)', () => {
    expect(() => extrairJson('não consegui ler')).toThrow();
  });
});
