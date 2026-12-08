// Teste das funcionalidades de ponta a ponta: servidor de verdade + Postgres de verdade + Conta Azul falso.
// Segue o dia a dia: entrar, conectar o Conta Azul, importar PDF, conferir, criar orçamento, estoque, histórico.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DadosPedido, PedidoRegistro } from '../shared/tipos';
import app from '../worker/index';
import { gerarHashSenha } from '../worker/lib/cripto';
import { contaAzulFalso, criarEnv, navegador, subirBanco } from './ambiente';
import { TOTVS } from './amostras';

const { ca, fetchFalso } = contaAzulFalso();
let banco: Awaited<ReturnType<typeof subirBanco>>;
let env: Env;
let admin: ReturnType<typeof navegador>;

const pdf = (nome: string) => new File([new TextEncoder().encode('%PDF-1.4\n% teste\n')], nome, { type: 'application/pdf' });
const formImportar = (nome: string, linhas: string[]) => {
  const fd = new FormData();
  fd.append('arquivos', pdf(nome));
  fd.append('leituras', JSON.stringify([{ nome, linhas, imagens: [] }]));
  return fd;
};

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchFalso);
  banco = await subirBanco();
  env = criarEnv(banco.url);
  // primeiro administrador, como o "npm run criar-admin" faz
  await banco.sql`insert into app.usuarios (email, nome, senha_hash, papel, trocar_senha) values ('admin@congelart.com.br', 'Ana Admin', ${await gerarHashSenha('senha-forte-123')}, 'admin', false)`;
  ca.produtos.push(
    { id: 'p-1234', nome: 'SORVETE CREME 1,5L POTE TRADICIONAL', codigo: '1234', saldo: 40, valor_venda: 29.55 },
    { id: 'p-5678', nome: 'PICOLE LIMAO', codigo: '5678', saldo: 100, valor_venda: 3.5 },
  );
  ca.clientes.push({ id: 'c-oba', nome: 'HORTI FRUTI OBA LOJA 12', documento: '57508426010998' });
}, 180_000);

afterAll(async () => { vi.unstubAllGlobals(); await banco?.parar(); }, 60_000);

describe('login e segurança', () => {
  it('sem entrar, a API recusa e a saúde responde', async () => {
    const n = navegador(env);
    expect((await n.chamar('GET', '/api/eu')).status).toBe(401);
    expect((await n.chamar('GET', '/api/pedidos')).status).toBe(401);
    expect((await n.chamar('GET', '/api/saude')).json).toEqual({ ok: true });
    expect((await n.chamar('GET', '/api/nao-existe')).status).toBe(404);
  });

  it('senha errada não entra; e-mail inexistente dá a mesma mensagem', async () => {
    const n = navegador(env);
    const a = await n.chamar('POST', '/api/auth/entrar', { corpo: { email: 'admin@congelart.com.br', senha: 'errada' } });
    const b = await n.chamar('POST', '/api/auth/entrar', { corpo: { email: 'ninguem@x.com', senha: 'errada' } });
    expect(a.status).toBe(401);
    expect(b.json.erro).toBe(a.json.erro);
  });

  it('bloqueia depois de 5 tentativas erradas', async () => {
    const n = navegador(env);
    for (let i = 0; i < 5; i++) await n.chamar('POST', '/api/auth/entrar', { corpo: { email: 'alvo@x.com', senha: `x${i}` } });
    const r = await n.chamar('POST', '/api/auth/entrar', { corpo: { email: 'alvo@x.com', senha: 'qualquer' } });
    expect(r.status).toBe(429);
    expect(r.json.erro).toMatch(/Muitas tentativas/);
  });

  it('trocar de IP não adianta: a conta trava depois de 20 erros somando todos os IPs', async () => {
    const tentar = (ip: string, senha: string) => app.request('http://localhost/api/auth/entrar', {
      method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ email: 'rodizio@x.com', senha }),
    }, env);
    for (let i = 0; i < 20; i++) expect((await tentar(`10.0.0.${i}`, `x${i}`)).status).toBe(401);
    expect((await tentar('10.0.1.99', 'qualquer')).status).toBe(429);
  });

  it('entra com a senha certa e recebe o cookie da sessão', async () => {
    admin = navegador(env);
    const r = await admin.chamar('POST', '/api/auth/entrar', { corpo: { email: 'ADMIN@congelart.com.br ', senha: 'senha-forte-123' } });
    expect(r.status).toBe(200);
    expect(admin.cookie).toMatch(/^__Host-sessao=/);
    const eu = await admin.chamar('GET', '/api/eu');
    expect(eu.json).toMatchObject({ nome: 'Ana Admin', papel: 'admin', trocarSenha: false });
    // o banco guarda só o hash do token, nunca o token
    const [s] = await banco.sql`select id from app.sessoes`;
    expect(admin.cookie).not.toContain(s.id);
  });

  it('formulário vindo de outro site é bloqueado (CSRF)', async () => {
    const r = await admin.chamar('POST', '/api/pedidos/importar', { form: formImportar('x.pdf', TOTVS), origem: 'https://site-malicioso.com' });
    expect(r.status).toBe(403);
  });

  it('cabeçalhos de segurança nas respostas', async () => {
    const app = (await import('../worker/index')).default;
    const r = await app.request('http://localhost/api/saude', {}, env);
    expect(r.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(r.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('contas da equipe', () => {
  const operador = () => navegador(env);
  let op: ReturnType<typeof navegador>;
  let idOperador = '';

  it('administrador cria conta com senha temporária (senha curta é recusada)', async () => {
    const curta = await admin.chamar('POST', '/api/usuarios', { corpo: { nome: 'Otávio', email: 'otavio@congelart.com.br', papel: 'operador', senhaTemporaria: '123' } });
    expect(curta.status).toBe(400);
    const r = await admin.chamar('POST', '/api/usuarios', { corpo: { nome: 'Otávio', email: 'otavio@congelart.com.br', papel: 'operador', senhaTemporaria: 'temporaria-123' } });
    expect(r.status).toBe(201);
    idOperador = r.json.id;
    const repetido = await admin.chamar('POST', '/api/usuarios', { corpo: { nome: 'Outro', email: 'otavio@congelart.com.br', papel: 'operador', senhaTemporaria: 'temporaria-123' } });
    expect(repetido.status).toBe(409);
  });

  it('no primeiro acesso a pessoa é obrigada a trocar a senha', async () => {
    op = operador();
    const r = await op.chamar('POST', '/api/auth/entrar', { corpo: { email: 'otavio@congelart.com.br', senha: 'temporaria-123' } });
    expect(r.json.trocarSenha).toBe(true);
    const bloqueado = await op.chamar('GET', '/api/pedidos');
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.json.trocarSenha).toBe(true);
    expect((await op.chamar('POST', '/api/auth/trocar-senha', { corpo: { atual: 'errada', nova: 'nova-senha-456' } })).status).toBe(400);
    expect((await op.chamar('POST', '/api/auth/trocar-senha', { corpo: { atual: 'temporaria-123', nova: 'nova-senha-456' } })).status).toBe(200);
    expect((await op.chamar('GET', '/api/pedidos')).status).toBe(200);
  });

  it('operador não faz o que é de administrador', async () => {
    expect((await op.chamar('GET', '/api/usuarios')).status).toBe(403);
    expect((await op.chamar('PUT', '/api/config', { corpo: {} })).status).toBe(403);
    expect((await op.chamar('POST', '/api/conta-azul/entrar')).status).toBe(403);
    expect((await op.chamar('GET', '/api/backup')).status).toBe(403);
    expect((await op.chamar('GET', '/api/atividade')).status).toBe(403);
  });

  it('administrador não tira o próprio acesso; desativar derruba a sessão da pessoa', async () => {
    const eu = (await admin.chamar('GET', '/api/eu')).json;
    expect((await admin.chamar('PATCH', `/api/usuarios/${eu.id}`, { corpo: { ativo: false } })).status).toBe(400);
    expect((await admin.chamar('PATCH', `/api/usuarios/${idOperador}`, { corpo: { ativo: false } })).status).toBe(200);
    expect((await op.chamar('GET', '/api/eu')).status).toBe(401);
    expect((await operador().chamar('POST', '/api/auth/entrar', { corpo: { email: 'otavio@congelart.com.br', senha: 'nova-senha-456' } })).status).toBe(401);
    await admin.chamar('PATCH', `/api/usuarios/${idOperador}`, { corpo: { ativo: true } });
  });

  it('redefinir senha obriga a trocar de novo', async () => {
    expect((await admin.chamar('POST', `/api/usuarios/${idOperador}/redefinir-senha`, { corpo: { senhaTemporaria: 'outra-temporaria-1' } })).status).toBe(200);
    const n = operador();
    const r = await n.chamar('POST', '/api/auth/entrar', { corpo: { email: 'otavio@congelart.com.br', senha: 'outra-temporaria-1' } });
    expect(r.json.trocarSenha).toBe(true);
  });
});

describe('conexão com o Conta Azul', () => {
  it('começa desconectado e sem Conta Azul as buscas avisam', async () => {
    expect((await admin.chamar('GET', '/api/conta-azul/status')).json).toMatchObject({ conectado: false, configurado: true, colarCodigo: true });
    const r = await admin.chamar('GET', '/api/produtos?q=sorvete');
    expect(r.status).toBe(503);
    expect(r.json.erro).toMatch(/não conectado/);
  });

  it('o retorno automático sem "state" é recusado (um link pode trazer o código da conta de outra pessoa)', async () => {
    const tokensAntes = ca.tokensEmitidos;
    const r = await admin.chamar('GET', '/api/conta-azul/retorno?code=codigo-de-outra-conta');
    expect(r.status).toBe(302);
    expect(ca.tokensEmitidos).toBe(tokensAntes);
    expect((await admin.chamar('GET', '/api/conta-azul/status')).json.conectado).toBe(false);
  });

  it('conecta colando o endereço de retorno; o código de outro login é recusado', async () => {
    const { url } = (await admin.chamar('POST', '/api/conta-azul/entrar')).json;
    const estado = new URL(url.replace('#/', '')).searchParams.get('state');
    expect(estado).toBeTruthy();
    const falso = await admin.chamar('POST', '/api/conta-azul/codigo', { corpo: { texto: 'https://www.contaazul.com/?code=abc&state=inventado' } });
    expect(falso.status).toBe(400);
    const r = await admin.chamar('POST', '/api/conta-azul/codigo', { corpo: { texto: `https://www.contaazul.com/?code=codigo-ok&state=${estado}` } });
    expect(r.status).toBe(200);
    expect((await admin.chamar('GET', '/api/conta-azul/status')).json).toMatchObject({ conectado: true, conectadoPor: 'Ana Admin' });
    // tokens guardados criptografados
    const [c] = await banco.sql`select access_cifrado, refresh_cifrado from app.conta_azul_conexao`;
    expect(c.access_cifrado).not.toContain('acc-');
    expect(c.refresh_cifrado).not.toContain('ref-');
  });

  it('busca produtos e clientes (CNPJ com pontuação também)', async () => {
    expect((await admin.chamar('GET', '/api/produtos?q=picole')).json).toEqual([expect.objectContaining({ id: 'p-5678', codigo: '5678', estoque: 100 })]);
    expect((await admin.chamar('GET', '/api/clientes?q=57.508.426/0109-98')).json).toEqual([expect.objectContaining({ id: 'c-oba' })]);
    expect((await admin.chamar('GET', '/api/produtos?q=a')).json).toEqual([]); // menos de 2 letras
  });
});

describe('pedidos → orçamento no Conta Azul', () => {
  let p1: PedidoRegistro, p2: PedidoRegistro;
  const salvar = async (p: PedidoRegistro, fn: (d: DadosPedido) => void) => {
    const dados = structuredClone(p.dados); fn(dados);
    const r = await admin.chamar('PUT', `/api/pedidos/${p.id}`, { corpo: { versao: p.versao, dados } });
    expect(r.status).toBe(200);
    return r.json as PedidoRegistro;
  };
  const enviar = (p: PedidoRegistro, chave: string, forcar = false) =>
    admin.chamar('POST', `/api/pedidos/${p.id}/enviar`, { corpo: { chave, forcar, itensIds: p.dados.itens.filter((i) => i.selecionado && !i.enviadoNo).map((i) => i.id) } });

  it('importa o PDF: lê os pedidos e acha cliente e produtos', async () => {
    const r = await admin.chamar('POST', '/api/pedidos/importar', { form: formImportar('oba.pdf', TOTVS) });
    expect(r.status).toBe(200);
    expect(r.json.metodo).toMatch(/TOTVS/);
    [p1, p2] = r.json.pedidos;
    expect(p1.dados).toMatchObject({ numero: '11206664', data: '2026-12-05', prazo: 28, statusCliente: 'documento', cliente: { id: 'c-oba' } });
    expect(p1.dados.itens.map((i) => i.status)).toEqual(['codigo', 'codigo', 'nao_encontrado']);
    expect(p1.dados.itens[0]).toMatchObject({ quantidade: 8, valor: 29.55, caixas: 2 });
    expect(p2.dados.numero).toBe('11206665');
    expect(p2.dados.cliente).toBeNull(); // CNPJ de outra loja: precisa confirmar
    // a lista é compartilhada: outra pessoa vê os mesmos pedidos
    expect((await admin.chamar('GET', '/api/pedidos')).json).toHaveLength(2);
  });

  it('arquivo que não é PDF de verdade é recusado (confere o conteúdo, não o nome)', async () => {
    const fd = new FormData();
    fd.append('arquivos', new File(['<script>alert(1)</script>'], 'falso.pdf', { type: 'application/pdf' }));
    fd.append('leituras', JSON.stringify([{ nome: 'falso.pdf', linhas: TOTVS, imagens: [] }]));
    const r = await admin.chamar('POST', '/api/pedidos/importar', { form: fd });
    expect(r.status).toBe(400);
  });

  it('dados inválidos são recusados com mensagem (não "erro interno")', async () => {
    const fd = new FormData();
    fd.append('arquivos', pdf('a.pdf'));
    fd.append('leituras', '{isso não é json');
    expect((await admin.chamar('POST', '/api/pedidos/importar', { form: fd })).status).toBe(400);
    expect((await admin.chamar('PUT', `/api/pedidos/${p1.id}`, { corpo: { versao: p1.versao, dados: { numero: 1 } } })).status).toBe(400);
    expect((await admin.chamar('PUT', '/api/pedidos/nao-e-uuid', { corpo: {} })).status).toBe(400);
  });

  it('duas pessoas salvando o mesmo pedido: a segunda recebe a versão atual (409)', async () => {
    const novo = await salvar(p1, (d) => { d.tipoPagamento = 'PIX_PAGAMENTO_INSTANTANEO'; });
    const atrasado = await admin.chamar('PUT', `/api/pedidos/${p1.id}`, { corpo: { versao: p1.versao, dados: p1.dados } });
    expect(atrasado.status).toBe(409);
    expect(atrasado.json.atual.versao).toBe(novo.versao);
    expect(atrasado.json.erro).toMatch(/Ana Admin alterou este pedido/);
    p1 = await salvar(novo, (d) => { d.tipoPagamento = 'BOLETO_BANCARIO'; });
  });

  it('não cria orçamento com pendência (produto não cadastrado)', async () => {
    const r = await enviar(p1, 'chave-pendencia-0001');
    expect(r.status).toBe(400);
    expect(r.json.erro).toMatch(/Produto “ACAI 2L” \(cód\. 9012\) NÃO está cadastrado/);
    expect(ca.vendas).toHaveLength(0);
  });

  it('cria o orçamento só com os itens marcados, com prazo e vencimento certos', async () => {
    p1 = await salvar(p1, (d) => { d.itens[2].selecionado = false; });
    const r = await enviar(p1, 'chave-envio-0000000001');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, repetido: false, numeroVenda: '1000', total: 271.4 });
    expect(ca.vendas).toHaveLength(1);
    expect(ca.vendas[0].corpo).toMatchObject({
      id_cliente: 'c-oba', numero: 1000, situacao: 'EM_ANDAMENTO', data_venda: '2026-12-05',
      itens: [{ id: 'p-1234', quantidade: 8, valor: 29.55 }, { id: 'p-5678', quantidade: 10, valor: 3.5 }],
      condicao_pagamento: { tipo_pagamento: 'BOLETO_BANCARIO', opcao_condicao_pagamento: '28', parcelas: [{ data_vencimento: '2027-01-02', valor: 271.4 }] },
    });
    expect(String(ca.vendas[0].corpo.observacoes)).toMatch(/Pedido nº 11206664 — envio parcial: 2 de 3 itens/);
    p1 = r.json.pedido;
    expect(p1.dados.itens.map((i) => i.enviadoNo?.numeroVenda ?? null)).toEqual(['1000', '1000', null]);
    expect(p1.dados.itens[2].selecionado).toBe(true); // o que sobrou fica marcado para o próximo
  });

  it('clique repetido (mesma chave) não cria outro orçamento', async () => {
    const r = await admin.chamar('POST', `/api/pedidos/${p1.id}/enviar`, { corpo: { chave: 'chave-envio-0000000001', forcar: false, itensIds: [p1.dados.itens[0].id] } });
    expect(r.json).toMatchObject({ ok: true, repetido: true, numeroVenda: '1000' });
    expect(ca.vendas).toHaveLength(1);
  });

  it('dois cliques ao mesmo tempo também criam um só (trava no banco)', async () => {
    const [a, b] = await Promise.all([enviar(p1, 'chave-simultanea-00001'), enviar(p1, 'chave-simultanea-00001')]);
    // o item que sobrou ainda tem pendência: os dois recebem o mesmo erro e nada é criado
    expect([a.status, b.status]).toEqual([400, 400]);
    expect(ca.vendas).toHaveLength(1);
  });

  it('cadastrou no Conta Azul → "Buscar produtos de novo" acha e envia o resto', async () => {
    ca.produtos.push({ id: 'p-9012', nome: 'ACAI 2L', codigo: '9012', saldo: 5, valor_venda: 25 });
    const r = await admin.chamar('POST', '/api/pedidos/casar', { corpo: { cliente: p1.dados.clientePdf, itens: p1.dados.itens.map((i) => ({ codigo: i.codigoPdf, descricao: i.descricaoPdf })) } });
    expect(r.json.itens[2].casamento).toMatchObject({ status: 'codigo', produto: { id: 'p-9012' } });
    p1 = await salvar(p1, (d) => { d.itens[2].produto = r.json.itens[2].casamento.produto; d.itens[2].status = 'codigo'; });
    const e = await enviar(p1, 'chave-envio-0000000002');
    expect(e.json).toMatchObject({ ok: true, numeroVenda: '1001', total: 150 });
    expect(e.json.pedido.dados.itens.every((i: { enviadoNo: unknown }) => i.enviadoNo)).toBe(true);
    p1 = e.json.pedido;
  });

  it('memória: o que foi confirmado casa sozinho na próxima vez', async () => {
    const [{ n }] = await banco.sql`select count(*)::int as n from app.memoria_produtos`;
    expect(n).toBeGreaterThan(0);
    const [{ n: nc }] = await banco.sql`select count(*)::int as n from app.memoria_clientes where documento = '57508426010998'`;
    expect(nc).toBe(1);
  });

  it('importar o mesmo PDF de novo: os itens já enviados vêm marcados com o nº do orçamento', async () => {
    const r = await admin.chamar('POST', '/api/pedidos/importar', { form: formImportar('oba.pdf', TOTVS) });
    const denovo = r.json.pedidos.find((p: PedidoRegistro) => p.dados.numero === '11206664') as PedidoRegistro;
    expect(denovo.id).toBe(p1.id); // substituiu, não duplicou
    expect(denovo.dados.itens.map((i) => i.enviadoNo?.numeroVenda)).toEqual(['1000', '1000', '1001']);
    expect(denovo.dados.itens.every((i) => i.status === 'memoria' || i.status === 'codigo')).toBe(true);
    p1 = denovo;
    p2 = r.json.pedidos.find((p: PedidoRegistro) => p.dados.numero === '11206665');
  });

  it('item já enviado em outro orçamento: avisa (409) e só cria com confirmação', async () => {
    p1 = await salvar(p1, (d) => { d.itens[0].enviadoNo = null; d.itens[0].selecionado = true; });
    const r = await enviar(p1, 'chave-duplicado-000001');
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ duplicado: true });
    expect(r.json.erro).toMatch(/já estão no\(s\) orçamento\(s\) nº 1000/);
    expect(ca.vendas).toHaveLength(2);
    const f = await enviar(p1, 'chave-duplicado-000001', true);
    expect(f.json).toMatchObject({ ok: true, numeroVenda: '1002' });
    expect(ca.vendas).toHaveLength(3);
    p1 = f.json.pedido;
  });

  it('a resposta do Conta Azul se perdeu: confere pelo número e não cria de novo', async () => {
    p2 = await salvar(p2, (d) => { d.cliente = { id: 'c-oba', nome: 'HORTI FRUTI OBA LOJA 12', documento: '57508426010998' }; d.statusCliente = 'manual'; });
    ca.perderRespostaDaProximaVenda = true;
    const r = await enviar(p2, 'chave-perdida-00000001');
    expect(r.json).toMatchObject({ ok: true, numeroVenda: '1003' });
    expect(ca.vendas.filter((v) => v.numero === 1003)).toHaveLength(1);
    expect(r.json.pedido.dados.itens[0].enviadoNo.numeroVenda).toBe('1003');
  });

  it('Conta Azul recusou: o erro aparece e nada é marcado como enviado', async () => {
    const r0 = await admin.chamar('POST', '/api/pedidos/importar', { form: formImportar('oba2.pdf', TOTVS.map((l) => l.replace('11206664', '11299999'))) });
    let p3 = r0.json.pedidos.find((p: PedidoRegistro) => p.dados.numero === '11299999') as PedidoRegistro;
    ca.recusarVenda = { status: 400, corpo: { error: 'Cliente inativo' } };
    const r = await enviar(p3, 'chave-recusada-0000001');
    ca.recusarVenda = null;
    expect(r.status).toBe(502);
    expect(r.json.erro).toMatch(/Conta Azul respondeu 400.*Cliente inativo/);
    p3 = (await admin.chamar('GET', '/api/pedidos')).json.find((p: PedidoRegistro) => p.id === p3.id);
    expect(p3.dados.itens.some((i) => i.enviadoNo)).toBe(false);
    const [e] = await banco.sql`select status from app.envios where chave_idempotencia = 'chave-recusada-0000001'`;
    expect(e.status).toBe('erro');
  });

  it('histórico e painel mostram os orçamentos criados', async () => {
    const h = (await admin.chamar('GET', '/api/historico')).json;
    expect(h.map((x: { numeroVenda: string }) => x.numeroVenda).sort()).toEqual(['1000', '1001', '1002', '1003']);
    expect(h.find((x: { numeroVenda: string }) => x.numeroVenda === '1000')).toMatchObject({ pedido: '11206664', cliente: 'HORTI FRUTI OBA LOJA 12', usuario: 'Ana Admin', total: 271.4 });
    const painel = (await admin.chamar('GET', '/api/painel')).json;
    expect(painel.hoje.n).toBe(4);
    expect(painel.ultimos).toHaveLength(4);
  });

  it('tirar da tela os enviados por completo (continuam no histórico)', async () => {
    expect((await admin.chamar('POST', '/api/pedidos/arquivar', { corpo: { ids: [p1.id] } })).status).toBe(200);
    const lista = (await admin.chamar('GET', '/api/pedidos')).json as PedidoRegistro[];
    expect(lista.some((p) => p.id === p1.id)).toBe(false);
    expect((await admin.chamar('PUT', `/api/pedidos/${p1.id}`, { corpo: { versao: p1.versao, dados: p1.dados } })).status).toBe(404);
  });
});

describe('estoque', () => {
  it('conferência compartilhada com controle de versão', async () => {
    const vazio = (await admin.chamar('GET', '/api/estoque/conferencia')).json;
    expect(vazio).toMatchObject({ versao: 0, relatorio: null });
    const rel = { data: '2026-12-01', titulo: 'Posição', arquivo: 'r.pdf', itens: [] };
    expect((await admin.chamar('PUT', '/api/estoque/conferencia', { corpo: { versao: 0, relatorio: rel } })).json.versao).toBe(1);
    const velho = await admin.chamar('PUT', '/api/estoque/conferencia', { corpo: { versao: 0, relatorio: null } });
    expect(velho.status).toBe(409);
    expect(velho.json.atual.relatorio.titulo).toBe('Posição');
  });

  it('acha os produtos do relatório com o saldo atual do Conta Azul', async () => {
    const r = await admin.chamar('POST', '/api/estoque/casar', { corpo: { itens: [{ codigo: '1234', descricao: 'creme' }, { codigo: '', descricao: 'PRODUTO INEXISTENTE XYZ' }] } });
    // o 1234 já foi confirmado num pedido antes, então vem da memória (como no site antigo); sem memória viria pelo código
    expect(['memoria', 'codigo']).toContain(r.json[0].casamento.status);
    expect(r.json[0].casamento.produto).toMatchObject({ id: 'p-1234', estoque: 40 });
    expect(r.json[1].casamento.status).toBe('nao_encontrado');
  });

  it('planilha preenchida vai para o histórico; conferir marca igual/diferente', async () => {
    const itens = [
      { idProduto: 'p-1234', nome: 'SORVETE CREME 1,5L POTE TRADICIONAL', quantidade: 40, estoqueAntes: 40, codigoPdf: '1234', descricaoPdf: 'creme' },
      { idProduto: 'p-5678', nome: 'PICOLE LIMAO', quantidade: 80, estoqueAntes: 100, codigoPdf: '5678', descricaoPdf: 'limao' },
    ];
    expect((await admin.chamar('POST', '/api/estoque/planilha', { corpo: { relatorio: { data: '2026-12-01', arquivo: 'r.pdf' }, itens, faltando: [] } })).status).toBe(200);
    const c = await admin.chamar('POST', '/api/estoque/conferir', { corpo: { itens: itens.map(({ idProduto, nome, quantidade }) => ({ idProduto, nome, quantidade })) } });
    expect(c.json).toEqual([{ idProduto: 'p-1234', saldo: 40, ok: true }, { idProduto: 'p-5678', saldo: 100, ok: false }]);
    const [h] = (await admin.chamar('GET', '/api/estoque/historico')).json;
    expect(h.conferidoEm).toBeTruthy();
    expect(h.itens.map((x: { ok: boolean }) => x.ok)).toEqual([true, false]);
    expect(h.itens[1].erro).toBe('no Conta Azul está 100');
  });

  it('conferir usa a listagem (sem uma chamada por produto) e saldo zero confere', async () => {
    ca.produtos.push({ id: 'p-zero', nome: 'PICOLE ZERADO', codigo: '0000', saldo: 0, valor_venda: 1 });
    try {
      ca.chamadas.length = 0;
      const c = await admin.chamar('POST', '/api/estoque/conferir', { corpo: { itens: [{ idProduto: 'p-zero', nome: 'PICOLE ZERADO', quantidade: 0 }, { idProduto: 'p-1234', nome: 'x', quantidade: 40 }] } });
      expect(c.json).toEqual([{ idProduto: 'p-zero', saldo: 0, ok: true }, { idProduto: 'p-1234', saldo: 40, ok: true }]);
      expect(ca.chamadas.filter((x) => x.startsWith('GET /v1/produtos/'))).toEqual([]);
    } finally { ca.produtos.pop(); }
  });
});

describe('configurações, backup e atividade', () => {
  it('configuração padrão e validação', async () => {
    const c = (await admin.chamar('GET', '/api/config')).json;
    expect(c).toMatchObject({ tipoPagamentoPadrao: 'BOLETO_BANCARIO', converterParaUnidade: true, iaConfigurada: false });
    expect((await admin.chamar('PUT', '/api/config', { corpo: { ...c, modelosTexto: [] } })).status).toBe(400);
    const { iaConfigurada: _, ...cfg } = c;
    expect((await admin.chamar('PUT', '/api/config', { corpo: { ...cfg, tipoPagamentoPadrao: 'PIX_PAGAMENTO_INSTANTANEO' } })).status).toBe(200);
    expect((await admin.chamar('GET', '/api/config')).json.tipoPagamentoPadrao).toBe('PIX_PAGAMENTO_INSTANTANEO');
  });

  it('backup no formato do site antigo e restauração sem duplicar', async () => {
    const b = await admin.chamar('GET', '/api/backup');
    expect(b.json.tipo).toBe('backup-pedidos-contaazul');
    expect(Object.keys(b.json.enviados)).toContain('11206664');
    const fd = new FormData();
    fd.append('arquivo', new File([JSON.stringify(b.json)], 'backup.json', { type: 'application/json' }));
    const r = await admin.chamar('POST', '/api/backup', { form: fd });
    expect(r.json).toMatchObject({ ok: true, orcamentos: 0 }); // já existiam: nada duplicado
    const errado = new FormData();
    errado.append('arquivo', new File(['{"tipo":"outra-coisa"}'], 'x.json'));
    expect((await admin.chamar('POST', '/api/backup', { form: errado })).status).toBe(400);
  });

  it('restaura um backup do site antigo (formato de antes do envio por item)', async () => {
    const antigo = { tipo: 'backup-pedidos-contaazul', enviados: { 'PED-ANTIGO': { numeroVenda: 555, total: 99.9, em: '2026-01-10T12:00:00Z' } }, memoria: { produtos: { 'C:777': { id: 'p-1234', nome: 'x' } }, clientes: {} } };
    const fd = new FormData();
    fd.append('arquivo', new File([JSON.stringify(antigo)], 'antigo.json'));
    expect((await admin.chamar('POST', '/api/backup', { form: fd })).json).toMatchObject({ orcamentos: 1, produtos: 1 });
    const h = (await admin.chamar('GET', '/api/historico')).json;
    expect(h.find((x: { pedido: string }) => x.pedido === 'PED-ANTIGO')).toMatchObject({ numeroVenda: '555', itens: ['(pedido inteiro)'] });
  });

  it('atividade registra quem fez o quê', async () => {
    const a = (await admin.chamar('GET', '/api/atividade')).json as { acao: string; usuarioNome: string }[];
    const acoes = new Set(a.map((x) => x.acao));
    for (const x of ['login', 'login.falhou', 'usuario.criado', 'contaazul.conectado', 'pedidos.importados', 'orcamento.criado', 'config.alterada', 'backup.restaurado']) expect(acoes).toContain(x);
  });
});

describe('token do Conta Azul', () => {
  it('renova sozinho quando vence (e o refresh token novo passa a valer)', async () => {
    const antes = ca.tokensEmitidos;
    await banco.sql`update app.conta_azul_conexao set expira_em = now() - interval '1 hour'`;
    expect((await admin.chamar('GET', '/api/produtos?q=picole')).status).toBe(200);
    expect(ca.tokensEmitidos).toBe(antes + 1);
  });

  it('renovação recusada: marca a conexão como perdida (e a marca fica gravada)', async () => {
    ca.falharToken = true;
    await banco.sql`update app.conta_azul_conexao set expira_em = now() - interval '1 hour'`;
    const r = await admin.chamar('GET', '/api/produtos?q=picole');
    ca.falharToken = false;
    expect(r.status).toBe(400);
    const s = (await admin.chamar('GET', '/api/conta-azul/status')).json;
    expect(s.conectado).toBe(false);
    expect(s.erro).toMatch(/Conexão com o Conta Azul perdida/);
  });
});

describe('login desligado (EXIGIR_LOGIN = "nao")', () => {
  it('todos entram como "Equipe", sem senha para trocar', async () => {
    const n = navegador(criarEnv(banco.url, { EXIGIR_LOGIN: 'nao' }));
    expect((await n.chamar('GET', '/api/eu')).json).toMatchObject({ nome: 'Equipe', papel: 'admin', semLogin: true });
    expect((await n.chamar('GET', '/api/pedidos')).status).toBe(200);
    expect((await n.chamar('POST', '/api/auth/trocar-senha', { corpo: { atual: 'x', nova: 'yyyyyyyyyyyy' } })).status).toBe(400);
  });

  it('sem a variável, o login continua obrigatório', async () => {
    const env2 = criarEnv(banco.url) as unknown as Record<string, unknown>;
    delete env2.EXIGIR_LOGIN;
    expect((await navegador(env2 as unknown as Env).chamar('GET', '/api/eu')).status).toBe(401);
  });
});

describe('leitura ao vivo (importar com ?aoVivo=1)', () => {
  const eventos = (texto: unknown) => String(texto).trim().split('\n').map((l) => JSON.parse(l) as { t: string } & Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any

  it('Conta Azul desconectado: a leitura não se perde, salva os pedidos e avisa', async () => {
    // (o teste anterior deixou a conexão marcada como perdida)
    const ev = eventos((await admin.chamar('POST', '/api/pedidos/importar?aoVivo=1', { form: formImportar('oba.pdf', TOTVS) })).json);
    expect(ev.map((e) => e.t)).toEqual(['formato', 'lidos', 'casando', 'salvo', 'salvo', 'fim']);
    const fim = ev.at(-1)!;
    expect(fim.avisos.join(' ')).toMatch(/Conta Azul: .*Buscar produtos de novo/);
    expect(fim.pedidos[0].dados).toMatchObject({ numero: '11206664', cliente: null, statusCliente: 'nao_encontrado' });
    expect(fim.pedidos[0].dados.itens.map((i: { status: string }) => i.status)).toEqual(['nao_encontrado', 'nao_encontrado', 'nao_encontrado']);
    // o modo normal (sem ao vivo) também
    const r = await admin.chamar('POST', '/api/pedidos/importar', { form: formImportar('oba.pdf', TOTVS) });
    expect(r.status).toBe(200);
    expect(r.json.pedidos).toHaveLength(2);
  });

  it('reconecta o Conta Azul', async () => {
    const { url } = (await admin.chamar('POST', '/api/conta-azul/entrar')).json;
    const estado = new URL(url.replace('#/', '')).searchParams.get('state');
    expect((await admin.chamar('POST', '/api/conta-azul/codigo', { corpo: { texto: `https://www.contaazul.com/?code=codigo-ok&state=${estado}` } })).status).toBe(200);
  });

  it('modelo conhecido: manda cada etapa e termina igual à importação normal', async () => {
    const ev = eventos((await admin.chamar('POST', '/api/pedidos/importar?aoVivo=1', { form: formImportar('oba.pdf', TOTVS) })).json);
    expect(ev.map((e) => e.t)).toEqual(['formato', 'lidos', 'casando', 'salvo', 'salvo', 'fim']);
    expect(ev[0]).toMatchObject({ arquivo: 0, formato: expect.stringMatching(/TOTVS/) });
    expect(ev[1].pedidos.map((p: { numero: string; itens: unknown[] }) => [p.numero, p.itens.length])).toEqual([['11206664', 3], ['11206665', 1]]);
    expect(ev[2]).toMatchObject({ pedidos: 2, itens: 4 });
    const fim = ev.at(-1)!;
    expect(fim.pedidos.map((p: PedidoRegistro) => p.dados.numero)).toEqual(['11206664', '11206665']);
    // conferência: o total escrito no PDF bate, nada para conferir
    expect(fim.pedidos[0].dados.conferencia).toEqual({ totalDeclarado: 421.4, notas: [] });
    expect(fim.pedidos[0].dados.itens.every((i: { alerta?: string | null }) => !i.alerta)).toBe(true);
  });

  it('erro antes de começar (arquivo falso) continua sendo um erro normal, com status', async () => {
    const fd = new FormData();
    fd.append('arquivos', new File(['<html>'], 'falso.pdf', { type: 'application/pdf' }));
    fd.append('leituras', JSON.stringify([{ nome: 'falso.pdf', linhas: TOTVS, imagens: [] }]));
    expect((await admin.chamar('POST', '/api/pedidos/importar?aoVivo=1', { form: fd })).status).toBe(400);
  });

  it('IA: mostra os itens enquanto a resposta chega e a conferência aponta o preço errado', async () => {
    const linhas = ['PEDIDO DE COMPRA Nº IA-77', 'Cliente: MERCADO TESTE', '1234 SORVETE CREME 1,5L  3  29,55  88,65', '5678 PICOLE LIMAO  10  3,50  35,00', 'Valor total 123,65', '<<fim-da-pagina>>'];
    const resposta = JSON.stringify({ pedidos: [{ numero: 'IA-77', data: '2026-12-07', cliente: { nome: 'MERCADO TESTE', documentos: [] }, itens: [
      { codigo: '1234', descricao: 'SORVETE CREME 1,5L', quantidade: 3, valor: 29.55 },
      { codigo: '5678', descricao: 'PICOLE LIMAO', quantidade: 10, valor: 3.9 }, // a IA errou o preço
    ] }] });
    const meio = resposta.indexOf('{"codigo":"5678"');
    const pedacos = [resposta.slice(0, meio), resposta.slice(meio)];
    const enc = new TextEncoder();
    const nvidia = () => new Response(new ReadableStream({
      async start(ctl) {
        for (const p of pedacos) {
          ctl.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
          await new Promise((ok) => setTimeout(ok, 350));
        }
        ctl.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`));
        ctl.close();
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
    vi.stubGlobal('fetch', (u: string | URL | Request, init?: RequestInit) => (String(u).includes('integrate.api.nvidia.com') ? Promise.resolve(nvidia()) : fetchFalso(u as string, init)));
    try {
      const comIA = navegador(criarEnv(banco.url, { NVIDIA_API_KEY: 'teste', CHAVE_CRIPTOGRAFIA: env.CHAVE_CRIPTOGRAFIA }), admin.cookie);
      const ev = eventos((await comIA.chamar('POST', '/api/pedidos/importar?aoVivo=1', { form: formImportar('mercado.pdf', linhas) })).json);
      const tipos = ev.map((e) => e.t);
      expect(tipos[0]).toBe('ia');
      expect(ev[0]).toMatchObject({ estado: 'lendo' });
      // antes do fim da resposta já tinha pedido com o 1º item na tela
      const parciais = ev.filter((e) => e.t === 'parcial');
      expect(parciais.length).toBeGreaterThanOrEqual(1);
      expect(parciais[0].pedidos[0].itens.map((i: { codigo: string }) => i.codigo)).toEqual(['1234']);
      expect(ev.at(-1)).toMatchObject({ t: 'fim' });
      expect(tipos.slice(-4)).toEqual(['lidos', 'casando', 'salvo', 'fim']);
      const lidos = ev.find((e) => e.t === 'lidos')!;
      expect(lidos.metodo).toMatch(/^IA: /);
      expect(lidos.pedidos[0].itens[0].alerta).toBeUndefined();
      expect(lidos.pedidos[0].itens[1].alerta).toMatch(/preço R\$\s?3,90 não aparece/);
      const salvo = ev.at(-1)!.pedidos[0].dados;
      expect(salvo.itens[1].alerta).toMatch(/preço/);
      expect(salvo.conferencia.totalDeclarado).toBe(123.65);
      expect(salvo.conferencia.notas.join(' ')).toMatch(/não bate com o total do PDF/);
      // a conferência fica guardada: quem salvar o pedido depois não perde os avisos
      const lista = (await admin.chamar('GET', '/api/pedidos')).json as PedidoRegistro[];
      expect(lista.find((p) => p.dados.numero === 'IA-77')!.dados.itens[1].alerta).toMatch(/preço/);
    } finally { vi.stubGlobal('fetch', fetchFalso); }
  }, 30_000);
});
