// Leitores dedicados para os modelos de pedido que chegam com frequência.
// São exatos e instantâneos (não usam IA). Se um PDF não for de nenhum destes modelos,
// o extrator usa a IA ou o leitor genérico. (Copiados do site antigo, sem mudança de regra.)
import type { ItemLido, PedidoLido } from './tipos';

const numBR = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const soDigitos = (s: string) => String(s || '').replace(/\D/g, '');
// "57.508.426 / 0109-98" ou "04.972.092/0011- 02" -> "57508426010998"
const RE_CNPJ_ESPACADO = /\d{2}\.\d{3}\.\d{3}\s*\/\s*\d{4}\s*-\s*\d{2}/g;
const cnpjs = (txt: string) => (String(txt).match(RE_CNPJ_ESPACADO) || []).map(soDigitos);
const dataISO = (d: string, m: string, a: string) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

type Formato = { nome: string; detecta: (linhas: string[]) => boolean; ler: (linhas: string[], arquivo: string) => PedidoLido[] };

// ---------------------------------------------------------------------------
// Modelo 1: TOTVS Varejo Supermercados (ex.: Oba / Grupo Fartura) — "PEDIDO DE COMPRAS 11206664/L"
// ---------------------------------------------------------------------------
export const TOTVS: Formato = {
  nome: 'TOTVS (Oba / Grupo Fartura)',
  detecta: (linhas) => linhas.some((l) => /^PEDIDO DE COMPRAS\s+\d+/.test(l)) && linhas.some((l) => /RELPEDSUPRIM|Cod Forn\s+Seq\s+Produtos/.test(l)),
  ler(linhas, arquivo) {
    const pedidos = new Map<string, PedidoLido>();
    let atual: PedidoLido | null = null;
    const RE_ITEM = /^(\d{3,})\s+(.*?)\s*\b(CX|UN|UND|PC|PCT|FD|DP|KG|CJ|SC|BD)\s*(\d+)?\s+([\d.]+,\d+)\s+([\d.]+,\d+)\s+([\d.]+,\d+)/;
    let item: ItemLido | null = null;
    let pulandoCabecalho = false; // item que continua na página seguinte
    const fechaItem = () => { if (item && atual) atual.itens.push(item); item = null; };
    for (const l of linhas) {
      const cab = /^PEDIDO DE COMPRAS\s+(\d+)(\/\w+)?/.exec(l);
      if (cab) {
        const num = cab[1];
        if (item && atual && atual.numero === num) { pulandoCabecalho = true; continue; }
        fechaItem();
        if (!pedidos.has(num)) pedidos.set(num, { numero: num, data: null, prazo: null, cliente: { nome: '', documentos: [] }, itens: [], arquivo });
        atual = pedidos.get(num)!;
        continue;
      }
      if (!atual) continue;
      if (l === '<<fim-da-pagina>>' || /TOTVS|RELPEDSUPRIM/.test(l)) continue;
      if (/^TOTAIS\b/.test(l)) { fechaItem(); pulandoCabecalho = false; continue; }
      if (pulandoCabecalho) { if (/^\(Unt\.\)|^Cep\s/.test(l)) pulandoCabecalho = false; continue; }
      const rs = /^R\. Social .*?R\. Social\s+(.+)$/.exec(l);
      if (rs && !atual.cliente.nome) atual.cliente.nome = rs[1].replace(/\s{2,}/g, ' - ').trim();
      if (/CNPJ/.test(l) && !atual.cliente.documentos.length) {
        const docs = cnpjs(l);
        if (docs.length >= 2) atual.cliente.documentos = [docs[docs.length - 1]]; // o 2º CNPJ da linha é o do comprador
      }
      const de = /Data da emiss[ãa]o\s+(\d{2})\/(\d{2})\/(\d{4})/.exec(l);
      if (de) atual.data = dataISO(de[1], de[2], de[3]);
      const pz = /Prazo para pagamento\s+(\d+)/.exec(l);
      if (pz) atual.prazo = Number(pz[1]);
      const m = RE_ITEM.exec(l);
      if (m) {
        fechaItem();
        item = { codigo: m[1], descricao: m[2].trim(), quantidade: numBR(m[5]), valor: numBR(m[6]), embalagem: `${m[3]}${m[4] ? ' ' + m[4] : ''}`, fator: Number(m[4]) || 1 };
        continue;
      }
      // linhas seguintes do item = resto da descrição
      if (item && /^[A-Za-zÀ-ú0-9]/.test(l) && !/^(DADOS|Valor total|Prazo|Cod Forn|a Receber|\(Unt|ENDERE|Endere|Bairro|Cidade|Cep|Transportador|R\. Social|FORNECEDOR)/.test(l) && l.length < 60) {
        (item as ItemLido).descricao = `${(item as ItemLido).descricao} ${l.trim()}`.trim();
      }
    }
    fechaItem();
    return [...pedidos.values()];
  },
};

// ---------------------------------------------------------------------------
// Modelo 2: COOP — Cooperativa de Consumo — "Número do Pedido: 4513091983"
// ---------------------------------------------------------------------------
export const COOP: Formato = {
  nome: 'COOP (Cooperativa de Consumo)',
  detecta: (linhas) => {
    const t = linhas.join(' ');
    return /N[úu]mero do Pedido:\s*\d+/.test(t) && /ITENS DO PEDIDO/.test(t) && /COMPRADOR/.test(t);
  },
  ler(linhas, arquivo) {
    const texto = linhas.filter((l) => l !== '<<fim-da-pagina>>').join('\n');
    // cada pedido começa em "Número do documento"
    const partes = texto.split(/(?=N[úu]mero do documento)/).filter((p) => /N[úu]mero do Pedido:/.test(p));
    return partes.map((p) => {
      const plano = p.replace(/\s+/g, ' ');
      const numero = /N[úu]mero do Pedido:\s*(\d+)/.exec(plano)![1];
      const d = /Data de Emiss[ãa]o:\s*(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})/.exec(plano);
      const nome = (new RegExp(`${numero}\\s+(.+?)\\s+CONGELART`).exec(plano) || new RegExp(`${numero}\\s+(.+?)\\s+PEDIDO DE COMPRA`).exec(plano) || [])[1] || '';
      const comprador = /COMPRADOR\s+CNPJ:\s*([\d.\s/-]+?)\s+C[óo]digo/.exec(plano);
      const pz = /B[áa]sico\s+[\d\s/]+?\s(\d{1,3})\s*(?:ITENS|$)/.exec(plano);
      const blocoItens = plano.split(/ITENS DO PEDIDO/)[1]?.split(/SUM[ÁA]RIO/)[0] || '';
      // "10 17896658417709 SORVETE CREME COOP 1,5L Unidade 6,00 1,00 125,93 125,93 0,00 0,00"
      const RE = /(?<=^|\s)(\d{1,3}0)\s+(\d{8,14})\s+(.+?)\s+(Unidade|Caixa|Fardo|Pacote|Display|Kg|UN|CX)\s+([\d.]+,\d+(?:\s+[\d.]+,\d+)*)/g;
      const itens: ItemLido[] = [];
      let m: RegExpExecArray | null;
      while ((m = RE.exec(blocoItens))) {
        // números: Qtde.Emb, Qtde.Pedida, [Qtde.Bonif], Preço Bruto, Preço Líquido, % Desc, Valor Desc
        const nums = m[5].trim().split(/\s+/).map(numBR);
        if (nums.length < 4) continue;
        const quantidade = nums[1];
        const valor = nums.length >= 6 ? nums[nums.length - 3] : nums[nums.length - 1]; // preço líquido
        itens.push({ codigo: m[2], descricao: m[3].trim(), quantidade, valor, embalagem: `CX ${nums[0]}`, fator: nums[0] || 1 });
      }
      return {
        numero,
        data: d ? dataISO(d[1], d[2], d[3]) : null,
        prazo: pz ? Number(pz[1]) : null,
        cliente: { nome: nome.trim(), documentos: comprador ? [soDigitos(comprador[1])] : cnpjs(plano).slice(0, 1) },
        itens,
        arquivo,
      };
    });
  },
};

const FORMATOS = [TOTVS, COOP];

// O pedido vem em caixas (qtd de caixas × preço da caixa). No Conta Azul os produtos são por unidade (pote):
// 2 caixas de 4 a R$ 118,20  ->  8 potes a R$ 29,55.  Dá para desligar em Configurações.
const r2 = (n: number) => Math.round(n * 100) / 100;
export function paraUnidade(pedidos: PedidoLido[], converter: boolean) {
  if (!converter) return pedidos;
  for (const p of pedidos) {
    p.totalPdf = r2(p.itens.reduce((s, i) => s + i.quantidade * i.valor, 0));
    for (const i of p.itens) {
      if (!((i.fator ?? 1) > 1)) continue;
      i.caixas = i.quantidade; i.precoCaixa = i.valor;
      i.quantidade = r2(i.quantidade * i.fator!);
      i.valor = r2(i.valor / i.fator!);
    }
  }
  return pedidos;
}

export function lerFormatoConhecido(linhas: string[], arquivo: string, converter: boolean) {
  const f = FORMATOS.find((x) => x.detecta(linhas));
  if (!f) return null;
  return { formato: f.nome, pedidos: paraUnidade(f.ler(linhas, arquivo), converter) };
}
