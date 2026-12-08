// Tabelas do sistema, no schema "app" do Postgres (Supabase).
// O schema "app" não é exposto pela API REST do Supabase; além disso todas as tabelas têm RLS ligado
// sem nenhuma política (ver migração), então só o Worker, conectado direto ao banco, lê e grava.
import { sql } from 'drizzle-orm';
import { bigserial, boolean, index, integer, jsonb, numeric, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const app = pgSchema('app');


export const usuarios = app.table('usuarios', {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  nome: text().notNull(),
  senhaHash: text('senha_hash').notNull(),
  papel: text().$type<'admin' | 'operador'>().notNull().default('operador'),
  ativo: boolean().notNull().default(true),
  trocarSenha: boolean('trocar_senha').notNull().default(true),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  ultimoAcesso: timestamp('ultimo_acesso', { withTimezone: true, mode: 'date' }),
});

export const sessoes = app.table('sessoes', {
  // guardamos só o SHA-256 do token; o token em si fica apenas no cookie do navegador
  id: text().primaryKey(),
  usuarioId: uuid('usuario_id').notNull().references(() => usuarios.id, { onDelete: 'cascade' }),
  expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  ip: text(),
  navegador: text(),
}, (t) => [index('sessoes_usuario_idx').on(t.usuarioId)]);

export const tentativasLogin = app.table('tentativas_login', {
  chave: text().primaryKey(),
  falhas: integer().notNull().default(0),
  bloqueadoAte: timestamp('bloqueado_ate', { withTimezone: true, mode: 'date' }),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const configuracoes = app.table('configuracoes', {
  chave: text().primaryKey(),
  valor: jsonb().notNull(),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const oauthEstados = app.table('oauth_estados', {
  estado: text().primaryKey(),
  usuarioId: uuid('usuario_id').notNull(),
  expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
});

// Pedidos em andamento (a lista compartilhada). "dados" é o pedido inteiro como a tela trabalha com ele;
// "versao" sobe a cada gravação, para duas pessoas não sobrescreverem o trabalho uma da outra.
export const pedidos = app.table('pedidos', {
  id: uuid().primaryKey().defaultRandom(),
  numero: text().notNull(),
  dados: jsonb().notNull(),
  versao: integer().notNull().default(1),
  arquivado: boolean().notNull().default(false),
  criadoPor: text('criado_por'),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (t) => [index('pedidos_ativos_idx').on(t.arquivado, t.criadoEm)]);

// Cada orçamento criado no Conta Azul. A chave de idempotência é única: o mesmo clique nunca vira dois orçamentos.
export const envios = app.table('envios', {
  id: uuid().primaryKey().defaultRandom(),
  chaveIdempotencia: text('chave_idempotencia').notNull().unique(),
  pedidoId: uuid('pedido_id'),
  pedidoNumero: text('pedido_numero').notNull(),
  status: text().$type<'processando' | 'ok' | 'erro'>().notNull(),
  numeroVenda: text('numero_venda'),
  idVenda: text('id_venda'),
  total: numeric({ precision: 14, scale: 2, mode: 'number' }),
  itensChaves: jsonb('itens_chaves').$type<string[]>().notNull(),
  itensIds: jsonb('itens_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  itensNomes: jsonb('itens_nomes').$type<string[]>().notNull(),
  clienteNome: text('cliente_nome'),
  usuarioId: uuid('usuario_id'),
  usuarioNome: text('usuario_nome'),
  erro: text(),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (t) => [index('envios_pedido_idx').on(t.pedidoNumero)]);

// "Memória": o que já foi confirmado antes casa sozinho na próxima vez.
export const memoriaProdutos = app.table('memoria_produtos', {
  chave: text().primaryKey(), // C:<código> ou D:<descrição normalizada>
  produtoId: text('produto_id').notNull(),
  produtoNome: text('produto_nome').notNull().default(''),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const memoriaClientes = app.table('memoria_clientes', {
  documento: text().primaryKey(), // CNPJ/CPF do PDF, só dígitos
  clienteId: text('cliente_id').notNull(),
  nome: text().notNull().default(''),
  clienteDocumento: text('cliente_documento').notNull().default(''),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// Relatório de estoque em conferência (um só por vez, compartilhado).
export const estoqueConferencia = app.table('estoque_conferencia', {
  id: integer().primaryKey(),
  relatorio: jsonb(),
  versao: integer().notNull().default(0),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: timestamp('atualizado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const estoqueHistorico = app.table('estoque_historico', {
  id: uuid().primaryKey().defaultRandom(),
  tipo: text().notNull().default('planilha'),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  usuarioNome: text('usuario_nome'),
  relatorioData: text('relatorio_data'),
  arquivo: text(),
  itens: jsonb().notNull(),
  conferidoEm: timestamp('conferido_em', { withTimezone: true, mode: 'date' }),
}, (t) => [index('estoque_hist_idx').on(t.criadoEm)]);

// Arquivos enviados (PDFs de pedido, fotos/PDFs de estoque), guardados no R2.
export const arquivos = app.table('arquivos', {
  id: uuid().primaryKey().defaultRandom(),
  chaveR2: text('chave_r2').notNull(),
  nome: text().notNull(),
  tipo: text().notNull(),
  tamanho: integer().notNull(),
  finalidade: text().$type<'pedido' | 'estoque'>().notNull(),
  enviadoPor: text('enviado_por'),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

// Quem fez o quê.
export const auditoria = app.table('auditoria', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  usuarioId: uuid('usuario_id'),
  usuarioNome: text('usuario_nome'),
  acao: text().notNull(),
  alvo: text(),
  detalhes: jsonb(),
  ip: text(),
}, (t) => [index('auditoria_data_idx').on(t.criadoEm)]);

// Conexão com o Conta Azul (uma só, da empresa). Tokens guardados criptografados (AES-GCM).
// A renovação do token trava esta linha (SELECT ... FOR UPDATE): o Conta Azul troca o refresh_token a cada renovação,
// então duas renovações ao mesmo tempo derrubariam a conexão.
export const contaAzulConexao = app.table('conta_azul_conexao', {
  id: integer().primaryKey(),
  accessCifrado: text('access_cifrado').notNull(),
  refreshCifrado: text('refresh_cifrado').notNull(),
  expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
  conectadoPor: text('conectado_por'),
  conectadoEm: timestamp('conectado_em', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  erro: text(),
});
