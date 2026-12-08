// Senhas (PBKDF2), tokens aleatórios, hash e criptografia (AES-GCM) com a Web Crypto do Worker.
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const deB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// O Workers aceita no máximo 100.000 iterações de PBKDF2.
const ITERACOES = 100_000;

async function derivar(senha: string, sal: Uint8Array, iteracoes: number) {
  const chave = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256));
}

export async function gerarHashSenha(senha: string) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERACOES}$${b64(sal)}$${b64(await derivar(senha, sal, ITERACOES))}`;
}

export async function conferirSenha(senha: string, guardado: string) {
  const [alg, it, sal, hash] = guardado.split('$');
  if (alg !== 'pbkdf2' || !sal || !hash) return false;
  const calc = await derivar(senha, deB64(sal), Number(it));
  return iguais(calc, deB64(hash));
}

// comparação em tempo constante
export function iguais(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const tokenAleatorio = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sha256(texto: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(texto)));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function chaveAes(env: Env) {
  const bruta = deB64(env.CHAVE_CRIPTOGRAFIA || '');
  if (bruta.length !== 32) throw new Error('CHAVE_CRIPTOGRAFIA ausente ou inválida (precisa ter 32 bytes em base64).');
  return crypto.subtle.importKey('raw', bruta, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function cifrar(env: Env, texto: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveAes(env), enc.encode(texto));
  return `${b64(iv)}.${b64(c)}`;
}

export async function decifrar(env: Env, cifrado: string) {
  const [iv, c] = cifrado.split('.');
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(iv) }, await chaveAes(env), deB64(c));
  return new TextDecoder().decode(p);
}
