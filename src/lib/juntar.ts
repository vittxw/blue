import type { DadosPedido } from '../../shared/tipos';

// Outra pessoa salvou o mesmo pedido antes: vale o que foi mexido aqui, mas os envios feitos lá não se perdem.
export function juntar(meu: DadosPedido, servidor: DadosPedido): DadosPedido {
  const d = structuredClone(meu);
  const doServidor = new Map(servidor.itens.map((i) => [i.id, i]));
  for (const i of d.itens) {
    const s = doServidor.get(i.id);
    if (s?.enviadoNo && !i.enviadoNo) { i.enviadoNo = s.enviadoNo; i.selecionado = false; }
  }
  if (servidor.envios.length > d.envios.length) d.envios = servidor.envios;
  return d;
}
