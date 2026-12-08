import { defineConfig } from 'drizzle-kit';

try { process.loadEnvFile('.env'); } catch { /* usa as variáveis do ambiente */ }

// As migrações vão direto no Postgres do Supabase.
// Use a conexão "Session pooler" (porta 5432) do painel do Supabase em DATABASE_URL.
export default defineConfig({
  dialect: 'postgresql',
  schema: './worker/db/schema.ts',
  out: './migrations',
  schemaFilter: ['app'],
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
