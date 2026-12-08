CREATE SCHEMA "app";
--> statement-breakpoint
CREATE TABLE "app"."arquivos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chave_r2" text NOT NULL,
	"nome" text NOT NULL,
	"tipo" text NOT NULL,
	"tamanho" integer NOT NULL,
	"finalidade" text NOT NULL,
	"enviado_por" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."auditoria" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"usuario_id" uuid,
	"usuario_nome" text,
	"acao" text NOT NULL,
	"alvo" text,
	"detalhes" jsonb,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "app"."configuracoes" (
	"chave" text PRIMARY KEY NOT NULL,
	"valor" jsonb NOT NULL,
	"atualizado_por" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."conta_azul_conexao" (
	"id" integer PRIMARY KEY NOT NULL,
	"access_cifrado" text NOT NULL,
	"refresh_cifrado" text NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"conectado_por" text,
	"conectado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"erro" text
);
--> statement-breakpoint
CREATE TABLE "app"."envios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chave_idempotencia" text NOT NULL,
	"pedido_id" uuid,
	"pedido_numero" text NOT NULL,
	"status" text NOT NULL,
	"numero_venda" text,
	"id_venda" text,
	"total" numeric(14, 2),
	"itens_chaves" jsonb NOT NULL,
	"itens_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"itens_nomes" jsonb NOT NULL,
	"cliente_nome" text,
	"usuario_id" uuid,
	"usuario_nome" text,
	"erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "envios_chave_idempotencia_unique" UNIQUE("chave_idempotencia")
);
--> statement-breakpoint
CREATE TABLE "app"."estoque_conferencia" (
	"id" integer PRIMARY KEY NOT NULL,
	"relatorio" jsonb,
	"versao" integer DEFAULT 0 NOT NULL,
	"atualizado_por" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."estoque_historico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text DEFAULT 'planilha' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"usuario_nome" text,
	"relatorio_data" text,
	"arquivo" text,
	"itens" jsonb NOT NULL,
	"conferido_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "app"."memoria_clientes" (
	"documento" text PRIMARY KEY NOT NULL,
	"cliente_id" text NOT NULL,
	"nome" text DEFAULT '' NOT NULL,
	"cliente_documento" text DEFAULT '' NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."memoria_produtos" (
	"chave" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"produto_nome" text DEFAULT '' NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."oauth_estados" (
	"estado" text PRIMARY KEY NOT NULL,
	"usuario_id" uuid NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" text NOT NULL,
	"dados" jsonb NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	"arquivado" boolean DEFAULT false NOT NULL,
	"criado_por" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_por" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."sessoes" (
	"id" text PRIMARY KEY NOT NULL,
	"usuario_id" uuid NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"navegador" text
);
--> statement-breakpoint
CREATE TABLE "app"."tentativas_login" (
	"chave" text PRIMARY KEY NOT NULL,
	"falhas" integer DEFAULT 0 NOT NULL,
	"bloqueado_ate" timestamp with time zone,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"nome" text NOT NULL,
	"senha_hash" text NOT NULL,
	"papel" text DEFAULT 'operador' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"trocar_senha" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_acesso" timestamp with time zone,
	CONSTRAINT "usuarios_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "app"."sessoes" ADD CONSTRAINT "sessoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "app"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auditoria_data_idx" ON "app"."auditoria" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "envios_pedido_idx" ON "app"."envios" USING btree ("pedido_numero");--> statement-breakpoint
CREATE INDEX "estoque_hist_idx" ON "app"."estoque_historico" USING btree ("criado_em");--> statement-breakpoint
CREATE INDEX "pedidos_ativos_idx" ON "app"."pedidos" USING btree ("arquivado","criado_em");--> statement-breakpoint
CREATE INDEX "sessoes_usuario_idx" ON "app"."sessoes" USING btree ("usuario_id");--> statement-breakpoint
-- Segurança no Supabase: as tabelas ficam no schema "app", fora da API REST pública.
-- Mesmo assim, RLS ligado sem nenhuma política e nenhum acesso para os papéis públicos (anon/authenticated).
REVOKE ALL ON SCHEMA "app" FROM PUBLIC;--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON SCHEMA "app" FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON SCHEMA "app" FROM authenticated'; END IF;
END $$;--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'app' LOOP
    EXECUTE format('ALTER TABLE "app".%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
