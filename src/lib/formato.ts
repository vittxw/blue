export const brl = (n: number | null | undefined) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtN = (n: number | string | null | undefined) => (n == null || n === '' || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('pt-BR'));
export const dataBR = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
export const dataHora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
