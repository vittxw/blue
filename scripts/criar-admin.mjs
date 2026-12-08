// Cria (ou redefine) um administrador direto no banco. Uso: npm run criar-admin
// Lê DATABASE_URL do arquivo .env. A senha é guardada só como hash (PBKDF2, igual ao login do site).
import { webcrypto as crypto } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import postgres from 'postgres';

try { process.loadEnvFile('.env'); } catch { /* usa as variáveis do ambiente */ }
if (!process.env.DATABASE_URL) { console.error('Falta DATABASE_URL no .env'); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const email = (await rl.question('E-mail do administrador: ')).trim().toLowerCase();
const nome = (await rl.question('Nome: ')).trim();
// a senha não aparece na tela enquanto é digitada
process.stdout.write('Senha (mín. 10 caracteres): ');
const escrever = rl._writeToOutput;
rl._writeToOutput = function silencioso() {};
const senha = await rl.question('');
rl._writeToOutput = escrever;
process.stdout.write('\n');
rl.close();

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || nome.length < 2 || senha.length < 10) {
  console.error('Dados inválidos: confira o e-mail, o nome e a senha (mínimo 10 caracteres).');
  process.exit(1);
}

const sal = crypto.getRandomValues(new Uint8Array(16));
const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: 100000 }, chave, 256));
const b64 = (b) => Buffer.from(b).toString('base64');
const senhaHash = `pbkdf2$100000$${b64(sal)}$${b64(hash)}`;

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  await sql`insert into app.usuarios (email, nome, senha_hash, papel, ativo, trocar_senha)
            values (${email}, ${nome}, ${senhaHash}, 'admin', true, false)
            on conflict (email) do update set nome = excluded.nome, senha_hash = excluded.senha_hash, papel = 'admin', ativo = true`;
  console.log(`Pronto: ${email} é administrador.`);
} finally {
  await sql.end();
}
