// Carrega o código do site ANTIGO (pedidos-contaazul/src) para comparar com o novo.
// Os testes de equivalência só rodam se a pasta do site antigo existir ao lado deste projeto.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// (ou em outro lugar, apontado por PASTA_ANTIGA=caminho)
export const PASTA_ANTIGA = process.env.PASTA_ANTIGA ? resolve(process.env.PASTA_ANTIGA) : resolve(__dirname, '../../pedidos-contaazul');
export const temAntigo = existsSync(resolve(PASTA_ANTIGA, 'src/formatos.js'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Qualquer = any;

// Executa um arquivo CommonJS antigo com require() falsos e expõe funções internas (que ele não exportava).
export function carregarAntigo(arquivo: string, expor: string[], opts: { trocas?: [string, string][]; pdfjs?: unknown } = {}): Record<string, Qualquer> {
  let src = readFileSync(resolve(PASTA_ANTIGA, 'src', arquivo), 'utf8');
  for (const [de, para] of opts.trocas || []) {
    if (!src.includes(de)) throw new Error(`trecho não encontrado em ${arquivo}: ${de}`);
    src = src.replace(de, para);
  }
  const modulo: { exports: Record<string, Qualquer> } = { exports: {} };
  const requireFalso = () => ({});
  const fn = new Function('module', 'exports', 'require', 'process', '__pdfjs', `${src}\n;Object.assign(module.exports, { ${expor.join(', ')} });`);
  fn(modulo, modulo.exports, requireFalso, { env: {} }, opts.pdfjs);
  return modulo.exports;
}
