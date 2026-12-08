// Leitura ao vivo e conferência automática (sem banco): resposta da IA pela metade, streaming da NVIDIA,
// e a conferência do que foi lido contra o texto do PDF.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { conferir } from '../worker/leitura/conferencia';
import { jsonParcial, perguntarComReserva, testarModelos } from '../worker/leitura/ia';
import { lerFormatoConhecido } from '../worker/leitura/formatos';
import { paraAoVivo } from '../worker/leitura/pedidos';
import type { PedidoLido } from '../worker/leitura/tipos';
import { COOP, TOTVS } from './amostras';

describe('resposta da IA pela metade (jsonParcial)', () => {
  const completo = '{"pedidos":[{"numero":"77","cliente":{"nome":"LOJA \\"X\\"","documentos":["123"]},"itens":[{"codigo":"1","descricao":"SORVETE {CREME}","quantidade":2,"valor":10.5},{"codigo":"2","descricao":"PICOLE","quantidade":1,"valor":3}]}]}';

  it('a cada pedaço só devolve objetos completos, sem inventar campos', () => {
    let anterior = -1;
    for (let n = 1; n <= completo.length; n++) {
      const j = jsonParcial(completo.slice(0, n)) as { pedidos?: { itens?: { descricao: string }[] }[] } | null;
      if (!j) continue;
      const itens = j.pedidos?.[0]?.itens ?? [];
      for (const i of itens) expect(typeof i.descricao).toBe('string'); // nunca item pela metade
      expect(itens.length).toBeGreaterThanOrEqual(anterior < 0 ? 0 : Math.min(anterior, itens.length));
      anterior = itens.length;
    }
    expect(jsonParcial(completo)).toEqual(JSON.parse(completo));
  });

  it('chaves e aspas dentro do texto não confundem', () => {
    const j = jsonParcial(completo.slice(0, completo.indexOf(',{"codigo":"2"'))) as { pedidos: { cliente: { nome: string }; itens: { descricao: string }[] }[] };
    expect(j.pedidos[0].cliente.nome).toBe('LOJA "X"');
    expect(j.pedidos[0].itens.map((i) => i.descricao)).toEqual(['SORVETE {CREME}']);
  });

  it('ignora raciocínio (<think>) e cerca de código', () => {
    expect(jsonParcial('<think>vou montar {"a":1')).toBeNull();
    expect(jsonParcial('<think>ok</think>```json\n{"pedidos":[{"numero":"1","itens":[]}')).toEqual({ pedidos: [{ numero: '1', itens: [] }] });
    expect(jsonParcial('')).toBeNull();
    expect(jsonParcial('sem json nenhum')).toBeNull();
  });

  it('paraAoVivo aceita lixo sem quebrar', () => {
    expect(paraAoVivo(null)).toEqual([]);
    expect(paraAoVivo([null, 3, { itens: [null, { descricao: 5, quantidade: 'x' }] }])).toEqual([
      { numero: '', data: null, cliente: { nome: '', documentos: [] }, itens: [{ codigo: '', descricao: '5', quantidade: 0, valor: 0 }] },
    ]);
  });
});

describe('streaming da NVIDIA', () => {
  afterEach(() => vi.unstubAllGlobals());
  const sse = (pedacos: string[], fim = 'stop') => new Response(
    [...pedacos.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`), `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: fim }] })}\n\n`, 'data: [DONE]\n\n'].join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
  const esquema = z.object({ pedidos: z.array(z.object({ numero: z.string() })) });
  const env = { NVIDIA_API_KEY: 'teste' } as Env;

  it('vai avisando o texto e devolve o JSON final conferido', async () => {
    const corpos: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => { corpos.push(JSON.parse(String(init.body))); return sse(['{"pedidos":[', '{"numero":"1"},', '{"numero":"2"}]}']); });
    const textos: string[] = [];
    const r = await perguntarComReserva(env, ['m1'], { instrucoes: 'x', texto: 'y' }, esquema, { texto: (t) => textos.push(t) });
    expect(r.dados.pedidos.map((p) => p.numero)).toEqual(['1', '2']);
    expect(textos.length).toBeGreaterThanOrEqual(1);
    expect(textos.at(-1)).toBe('{"pedidos":[{"numero":"1"},{"numero":"2"}]}');
    expect(corpos[0].stream).toBe(true);
  });

  it('modelo que corta a resposta ou erra passa para o próximo, avisando', async () => {
    let n = 0;
    vi.stubGlobal('fetch', async () => {
      n++;
      if (n === 1) return new Response('fora do ar', { status: 503 });
      if (n === 2) return sse(['{"pedidos":[{"numero":"1"}'], 'length');
      return sse(['{"pedidos":[{"numero":"9"}]}']);
    });
    const ev: string[] = [];
    const r = await perguntarComReserva(env, ['a', 'b', 'c'], { instrucoes: 'x', texto: 'y' }, esquema, {
      tentando: (m) => ev.push(`tentando ${m}`), falhou: (m, e) => ev.push(`falhou ${m}: ${e.slice(0, 12)}`),
    });
    expect(r.modelo).toBe('c');
    expect(ev).toEqual(['tentando a', 'falhou a: a NVIDIA est', 'tentando b', 'falhou b: resposta cor', 'tentando c']);
  });

  it('testar modelos: sem streaming, no máximo 25 s, e 404 explicado em português', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
        const corpo = JSON.parse(String(init.body));
        expect(corpo.stream).toBeUndefined();
        if (corpo.model === 'some') return new Response('{"detail":"Function not found"}', { status: 404 });
        if (corpo.model === 'trava') return new Promise<Response>((_, nao) => init.signal!.addEventListener('abort', () => nao(new DOMException('abortado', 'AbortError'))));
        return Response.json({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] });
      });
      const p = testarModelos(env, ['bom', 'some', 'trava']);
      await vi.advanceTimersByTimeAsync(25_500);
      const r = await p;
      expect(r.map((x) => [x.modelo, x.ok])).toEqual([['bom', true], ['some', false], ['trava', false]]);
      expect(r[1].erro).toMatch(/não existe na sua conta da NVIDIA \(HTTP 404\)/);
      expect(r[2].erro).toMatch(/25 s/);
    } finally { vi.useRealTimers(); }
  });

  it('leitura: modelo travado cai em 45 s (não 2 min) e o 404 é pulado na próxima vez', async () => {
    vi.useFakeTimers();
    try {
      const chamados: string[] = [];
      vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
        const modelo = JSON.parse(String(init.body)).model as string;
        chamados.push(modelo);
        if (modelo === 'parado') return new Promise<Response>((_, nao) => init.signal!.addEventListener('abort', () => nao(new DOMException('abortado', 'AbortError'))));
        if (modelo === 'inexistente') return new Response('não achei', { status: 404 });
        return sse(['{"pedidos":[{"numero":"5"}]}']);
      });
      const p = perguntarComReserva(env, ['parado', 'inexistente', 'ok'], { instrucoes: 'x', texto: 'y' }, esquema);
      await vi.advanceTimersByTimeAsync(46_000);
      const r = await p;
      expect(r.modelo).toBe('ok');
      expect(r.tentativas.map((t) => t.erro)).toEqual(['ficou 45 s sem responder', expect.stringMatching(/não existe na sua conta/)]);
      chamados.length = 0;
      const p2 = perguntarComReserva(env, ['inexistente', 'ok'], { instrucoes: 'x', texto: 'y' }, esquema);
      const r2 = await p2;
      expect(chamados).toEqual(['ok']); // nem tentou o 404 de novo
      expect(r2.tentativas[0].erro).toMatch(/pulado/);
    } finally { vi.useRealTimers(); }
  });
});

describe('conferência automática', () => {
  const leitura = (linhas: string[]) => ({ nome: 'a.pdf', linhas, imagens: [] });
  const pedido = (itens: PedidoLido['itens']): PedidoLido => ({ numero: '1', data: null, cliente: { nome: '', documentos: [] }, itens, arquivo: 'a.pdf' });

  it('modelos conhecidos (TOTVS e COOP) passam limpos e acham o total do PDF', () => {
    const t = lerFormatoConhecido(TOTVS, 'a.pdf', true)!;
    const conf = conferir(t.pedidos, leitura(TOTVS));
    expect([...conf.values()].map((c) => c.totalDeclarado)).toEqual([421.4, 118.2]);
    expect([...conf.values()].flatMap((c) => c.notas)).toEqual([]);
    expect(t.pedidos.flatMap((p) => p.itens).filter((i) => i.alerta)).toEqual([]);
    const c = lerFormatoConhecido(COOP, 'b.pdf', true)!;
    conferir(c.pedidos, leitura(COOP));
    expect(c.pedidos.flatMap((p) => p.itens).filter((i) => i.alerta)).toEqual([]);
  });

  it('aponta preço, código e descrição que a IA inventou, e total que não bate', () => {
    const linhas = ['PEDIDO 1', '1234 SORVETE CREME 1,5L  2,00  118,20  236,40', '5678 PICOLE LIMAO  10  3,50  35,00', 'Valor total do pedido 271,40'];
    const p = pedido([
      { codigo: '1234', descricao: 'SORVETE CREME 1,5L', quantidade: 2, valor: 118.2 },
      { codigo: '9999', descricao: 'PICOLE LIMAO', quantidade: 10, valor: 3.9 }, // preço e código trocados
      { codigo: '', descricao: 'CHOCOLATE BELGA TRUFADO', quantidade: 1, valor: 35 }, // não existe no PDF
    ]);
    const [conf] = conferir([p], leitura(linhas)).values();
    expect(p.itens[0].alerta).toBeUndefined();
    expect(p.itens[1].alerta).toMatch(/preço R\$\s?3,90.*código 9999/);
    expect(p.itens[2].alerta).toMatch(/descrição não bate/);
    expect(conf.totalDeclarado).toBe(271.4);
    expect(conf.notas.join(' ')).toMatch(/não bate com o total do PDF \(R\$\s?271,40\)/);
  });

  it('confere caixas convertidas em potes pelo preço da caixa', () => {
    const linhas = ['1234 SORVETE CREME CX 4  2,00  118,20  236,40', 'TOTAL 236,40'];
    const p = pedido([{ codigo: '1234', descricao: 'SORVETE CREME', quantidade: 8, valor: 29.55, caixas: 2, precoCaixa: 118.2 }]);
    const [conf] = conferir([p], leitura(linhas)).values();
    expect(p.itens[0].alerta).toBeUndefined();
    expect(conf).toEqual({ totalDeclarado: 236.4, notas: [] });
  });

  it('itens repetidos e PDF escaneado viram aviso', () => {
    const it1 = { codigo: '1', descricao: 'ACAI 2L', quantidade: 1, valor: 150 };
    const [a] = conferir([pedido([it1, { ...it1 }])], leitura(['1 ACAI 2L 1 150,00', '1 ACAI 2L 1 150,00', 'TOTAL 300,00'])).values();
    expect(a.notas.join(' ')).toMatch(/repetidos/);
    const p = pedido([it1]);
    const [b] = conferir([p], leitura(['<<fim-da-pagina>>'])).values();
    expect(b.notas.join(' ')).toMatch(/escaneado/);
    expect(p.itens[0].alerta).toBeUndefined();
  });
});

describe('tela da leitura ao vivo (estado)', async () => {
  const { acharLinhas, inicial, leituraReducer, linhasComPosicao } = await import('../src/lib/leituraAoVivo');
  type Ev = Parameters<typeof leituraReducer>[1];
  const rodar = (acoes: Ev[]) => acoes.reduce(leituraReducer, inicial(['a.pdf', 'b.pdf'], 0));
  const ped = (n: string, itens: number) => ({ numero: n, data: null, cliente: { nome: '', documentos: [] }, itens: Array.from({ length: itens }, (_, k) => ({ codigo: String(k), descricao: `ITEM ${k}`, quantidade: 1, valor: 1 })) });

  it('segue as etapas e troca de arquivo conforme o servidor avança', () => {
    let s = rodar([{ t: 'pagina', arquivo: 0, total: 2, pagina: 1 }, { t: 'pagina', arquivo: 1, total: 1, pagina: 1 }, { t: 'enviando' }]);
    expect(s.fase).toBe('enviando');
    expect(s.arquivos.map((a) => a.etapa)).toEqual(['esperando', 'esperando']);
    s = leituraReducer(s, { t: 'evento', agora: 1, e: { t: 'formato', arquivo: 0, formato: 'TOTVS' } });
    s = leituraReducer(s, { t: 'evento', agora: 1, e: { t: 'lidos', arquivo: 0, metodo: 'TOTVS', pedidos: [ped('1', 2)] } });
    expect(s.atual).toBe(1); // passa a mostrar o próximo arquivo
    s = leituraReducer(s, { t: 'evento', agora: 2, e: { t: 'ia', arquivo: 1, modelo: 'm1', estado: 'lendo' } });
    s = leituraReducer(s, { t: 'evento', agora: 2, e: { t: 'parcial', arquivo: 1, pedidos: [ped('2', 1)] } });
    expect(s.arquivos[1].pedidos[0].itens).toHaveLength(1);
    // o modelo falhou: o próximo começa do zero (não mistura respostas)
    s = leituraReducer(s, { t: 'evento', agora: 3, e: { t: 'ia', arquivo: 1, modelo: 'm1', estado: 'falhou', erro: 'demorou' } });
    s = leituraReducer(s, { t: 'evento', agora: 3, e: { t: 'ia', arquivo: 1, modelo: 'm2', estado: 'lendo' } });
    expect(s.arquivos[1]).toMatchObject({ pedidos: [], modelo: 'm2', falhas: [{ modelo: 'm1', erro: 'demorou' }] });
    s = leituraReducer(s, { t: 'evento', agora: 4, e: { t: 'lidos', arquivo: 1, metodo: 'IA: m2', pedidos: [ped('2', 3)] } });
    // parcial atrasado depois do definitivo não estraga a tabela
    s = leituraReducer(s, { t: 'evento', agora: 4, e: { t: 'parcial', arquivo: 1, pedidos: [] } });
    expect(s.arquivos[1].pedidos[0].itens).toHaveLength(3);
    s = leituraReducer(s, { t: 'evento', agora: 5, e: { t: 'casando', pedidos: 2, itens: 5 } });
    s = leituraReducer(s, { t: 'evento', agora: 9, e: { t: 'fim', metodo: 'x', avisos: [], pedidos: [] } });
    expect(s).toMatchObject({ fase: 'pronto', fim: 9 });
  });

  it('erro do servidor e falha de conexão terminam a leitura com a mensagem', () => {
    expect(rodar([{ t: 'evento', agora: 7, e: { t: 'erro', erro: 'Conta Azul caiu' } }])).toMatchObject({ fase: 'erro', erro: 'Conta Azul caiu', fim: 7 });
    expect(rodar([{ t: 'falha', erro: 'sem internet', agora: 8 }])).toMatchObject({ fase: 'erro', erro: 'sem internet' });
    // evento de arquivo que não existe é ignorado
    expect(rodar([{ t: 'evento', agora: 1, e: { t: 'formato', arquivo: 9, formato: 'X' } }]).arquivos.every((a) => !a.formato)).toBe(true);
  });

  it('acha a linha do PDF de cada item (código primeiro, depois descrição) sem repetir linha', () => {
    const linhas = linhasComPosicao([
      { str: '1234', x: 0.05, y: 0.2, w: 0.05, h: 0.01 }, { str: 'SORVETE CREME', x: 0.12, y: 0.2005, w: 0.2, h: 0.01 },
      { str: '5678', x: 0.05, y: 0.25, w: 0.05, h: 0.01 }, { str: 'PICOLÉ LIMÃO', x: 0.12, y: 0.25, w: 0.2, h: 0.01 },
      { str: 'SORVETE CREME BRINDE', x: 0.05, y: 0.3, w: 0.3, h: 0.01 },
    ]);
    expect(linhas.map((l) => l.texto)).toEqual(['1234 SORVETE CREME', '5678 PICOLÉ LIMÃO', 'SORVETE CREME BRINDE']);
    expect(linhas[0]).toMatchObject({ x: 0.05, y: expect.closeTo(0.19, 3) });
    const pos = acharLinhas([
      { codigo: '1234', descricao: 'SORVETE CREME' },
      { codigo: '', descricao: 'PICOLE LIMAO' }, // sem código, sem acento: acha pela descrição
      { codigo: '', descricao: 'SORVETE CREME' }, // a 1ª linha já foi usada: vai para a outra
      { codigo: '9999', descricao: 'NÃO EXISTE' },
    ], [{ linhas }]);
    expect(pos).toEqual([[0, 0], [0, 1], [0, 2], null]);
  });
});

describe('caixas em potes também na leitura por IA', async () => {
  const { CONFIG_PADRAO } = await import('../shared/tipos');
  const { embalagemValida, extrairPedidos } = await import('../worker/leitura/pedidos');
  const env = { NVIDIA_API_KEY: 'teste' } as Env;
  const linhas = ['PEDIDO Nº 900', '1234 SORVETE CREME 1,5L  CX C/4  2  118,20  236,40', '5678 PICOLE LIMAO  UN  10  3,50  35,00', '9012 ACAI 2L  CX  1  150,00  150,00', 'Total 421,40'];
  const respostaIA = { pedidos: [{ numero: '900', cliente: { nome: 'X', documentos: [] }, itens: [
    { codigo: '1234', descricao: 'SORVETE CREME 1,5L', quantidade: 2, valor: 118.2, unidade: 'CX', porEmbalagem: 4 },
    { codigo: '5678', descricao: 'PICOLE LIMAO', quantidade: 10, valor: 3.5, unidade: 'UN', porEmbalagem: 12 }, // UN: não converte
    { codigo: '9012', descricao: 'ACAI 2L', quantidade: 1, valor: 150, unidade: 'cx', porEmbalagem: null }, // o PDF não diz quantos: não inventa
  ] }] };
  afterEach(() => vi.unstubAllGlobals());
  const ler = async (converter: boolean) => {
    vi.stubGlobal('fetch', async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(respostaIA) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }));
    return extrairPedidos(env, { ...CONFIG_PADRAO, modelosTexto: ['m'], converterParaUnidade: converter }, { nome: 'a.pdf', linhas, imagens: [] });
  };

  it('converte só a caixa com quantidade conhecida, igual aos modelos conhecidos', async () => {
    const r = await ler(true);
    const [sorvete, picole, acai] = r.pedidos[0].itens;
    expect(sorvete).toMatchObject({ quantidade: 8, valor: 29.55, caixas: 2, precoCaixa: 118.2, embalagem: 'CX 4' });
    expect(picole).toMatchObject({ quantidade: 10, valor: 3.5, embalagem: 'UN' });
    expect(picole.caixas).toBeUndefined();
    expect(acai).toMatchObject({ quantidade: 1, valor: 150, embalagem: 'CX' });
    expect(r.pedidos[0].totalPdf).toBe(421.4);
    // a conferência continua batendo (usa a caixa) e sem avisos falsos
    const [conf] = conferir(r.pedidos, { nome: 'a.pdf', linhas, imagens: [] }).values();
    expect(conf).toEqual({ totalDeclarado: 421.4, notas: [] });
    expect(r.pedidos[0].itens.filter((i) => i.alerta)).toEqual([]);
  });

  it('com a conversão desligada nas Configurações, fica como no PDF', async () => {
    const r = await ler(false);
    expect(r.pedidos[0].itens[0]).toMatchObject({ quantidade: 2, valor: 118.2, embalagem: 'CX 4' });
    expect(r.pedidos[0].itens[0].caixas).toBeUndefined();
  });

  it('quantos por caixa só vale para embalagem e número razoável', () => {
    expect(embalagemValida('CX', 12)).toBe(12);
    expect(embalagemValida('FARDO', 6)).toBe(6);
    expect(embalagemValida('UN', 12)).toBe(1);
    expect(embalagemValida('KG', 5)).toBe(1);
    expect(embalagemValida('CX', 2.5)).toBe(1);
    expect(embalagemValida('CX', 9999)).toBe(1);
    expect(embalagemValida('CX', null)).toBe(1);
    expect(embalagemValida('CXA', 4)).toBe(1); // não é "CX" sozinho
  });
});
