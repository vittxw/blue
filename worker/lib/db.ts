import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../db/schema';

// Uma conexão por requisição; o Hyperdrive mantém o pool de verdade perto do banco.
export function abrirBanco(env: Env) {
  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 5, fetch_types: false });
  return drizzle(sql, { schema });
}
export type Banco = ReturnType<typeof abrirBanco>;
