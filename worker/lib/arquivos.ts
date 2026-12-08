// Guarda no R2 os arquivos enviados (PDF de pedido, foto/PDF de estoque), conferindo o tipo pelo conteúdo.
import { arquivos } from '../db/schema';
import type { Ctx } from './contexto';
import { falha } from './erros';

const MAX_BYTES = 30 * 1024 * 1024;

function tipoReal(b: Uint8Array): string | null {
  const ini = (...bytes: number[]) => bytes.every((x, i) => b[i] === x);
  if (ini(0x25, 0x50, 0x44, 0x46)) return 'application/pdf'; // %PDF
  if (ini(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ini(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (ini(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export async function guardarArquivo(c: Ctx, f: File, finalidade: 'pedido' | 'estoque', aceitos: string[]) {
  if (f.size > MAX_BYTES) falha(413, `"${f.name}" passa de 30 MB.`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  const tipo = tipoReal(bytes);
  if (!tipo || !aceitos.includes(tipo)) falha(400, `"${f.name}" não é um arquivo aceito aqui (${aceitos.map((t) => t.split('/')[1].toUpperCase()).join(', ')}).`);
  const nome = f.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 150) || 'arquivo';
  const agora = new Date();
  const chave = `${finalidade}/${agora.toISOString().slice(0, 7)}/${crypto.randomUUID()}-${nome}`;
  // Sem o bucket R2 ligado (wrangler.jsonc), o arquivo é lido normalmente, só não fica guardada uma cópia.
  if (!c.env.ARQUIVOS) return { nome: f.name.slice(0, 300), tipo: tipo! };
  await c.env.ARQUIVOS.put(chave, bytes, { httpMetadata: { contentType: tipo! } });
  await c.var.db.insert(arquivos).values({ chaveR2: chave, nome, tipo: tipo!, tamanho: f.size, finalidade, enviadoPor: c.var.usuario?.nome ?? null });
  return { nome: f.name.slice(0, 300), tipo: tipo! };
}
