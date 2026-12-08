// Configurações gerais e modelos de IA da NVIDIA (ordem = ordem de tentativa).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CONFIG_PADRAO, TIPOS_PAGAMENTO, type Configuracao, type TipoPagamento } from '../../shared/tipos';
import { Aviso, Botao, Caixinha, Cartao, EsqueletoFormulario, EsqueletoLinhas, Entrada, Giro, Rotulo, Selecao, Titulo, classeCampo, cx } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useConfig, useEu } from '../lib/consultas';
import { confirmar } from '../components/confirmar';

type Teste = { modelo: string; ok: boolean; ms: number; erro: string | null };
const linhas = (t: string) => t.split('\n').map((s) => s.trim()).filter(Boolean);

export function Configuracoes() {
  const admin = useEu().data!.papel === 'admin';
  const cfg = useConfig();
  const qc = useQueryClient();
  const [f, setF] = useState<Configuracao | null>(null);
  const [texto, setTexto] = useState({ modelosTexto: '', modelosVisao: '' });
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [disponiveis, setDisponiveis] = useState<string[] | null>(null);
  const [testes, setTestes] = useState<Teste[] | null>(null);
  const [ocupado, setOcupado] = useState<'' | 'listar' | 'testar'>('');

  useEffect(() => {
    if (!cfg.data || f) return;
    const { iaConfigurada: _, ...c } = cfg.data;
    setF(c);
    setTexto({ modelosTexto: c.modelosTexto.join('\n'), modelosVisao: c.modelosVisao.join('\n') });
  }, [cfg.data, f]);

  if (cfg.isLoading || !f) return (
    <div>
      <Titulo titulo="Configurações" />
      {cfg.error ? <Aviso tipo="erro">{mensagem(cfg.error)}</Aviso> : <EsqueletoFormulario campos={6} />}
    </div>
  );

  const salvar = async () => {
    setSalvando(true); setMsg(null);
    try {
      await api('/api/config', { method: 'PUT', corpo: { ...f, modelosTexto: linhas(texto.modelosTexto), modelosVisao: linhas(texto.modelosVisao) } });
      setMsg({ tipo: 'sucesso', texto: 'Configurações salvas.' });
      qc.invalidateQueries({ queryKey: ['config'] });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setSalvando(false);
  };

  const listar = async () => {
    setOcupado('listar');
    try { setDisponiveis(await api<string[]>('/api/ia/modelos')); } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setOcupado('');
  };
  const testar = async () => {
    setOcupado('testar'); setTestes(null);
    try { setTestes(await api<Teste[]>('/api/ia/testar', { corpo: { modelos: [...new Set([...linhas(texto.modelosTexto), ...linhas(texto.modelosVisao)])] } })); }
    catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setOcupado('');
  };

  return (
    <div className="max-w-4xl">
      <Titulo titulo="Configurações" descricao={admin ? 'Valem para toda a equipe.' : 'Só administradores podem mudar.'}
        acoes={admin && <Botao variante="primario" onClick={salvar} disabled={salvando}>{salvando ? <><Giro /> Salvando…</> : 'Salvar'}</Botao>} />
      {msg && <Aviso tipo={msg.tipo} className="mb-4">{msg.texto}</Aviso>}

      <fieldset disabled={!admin} className="flex flex-col gap-4">
        <Cartao>
          <h2 className="text-sm font-medium text-tinta">Orçamentos</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Rotulo titulo="Forma de pagamento padrão">
              <Selecao value={f.tipoPagamentoPadrao} onChange={(e) => setF({ ...f, tipoPagamentoPadrao: e.target.value as TipoPagamento })}>
                {Object.entries(TIPOS_PAGAMENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Selecao>
            </Rotulo>
            <Rotulo titulo="ID do vendedor (opcional)"><Entrada value={f.idVendedor} onChange={(e) => setF({ ...f, idVendedor: e.target.value.trim() })} /></Rotulo>
            <Rotulo titulo="ID da categoria (opcional)"><Entrada value={f.idCategoria} onChange={(e) => setF({ ...f, idCategoria: e.target.value.trim() })} /></Rotulo>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
            <span className="pt-0.5"><Caixinha marcado={f.converterParaUnidade} aoMudar={(v) => setF({ ...f, converterParaUnidade: v })} /></span>
            <span>Converter caixas em potes (unidades) quando o pedido vier em caixas: quantidade × itens por caixa, preço ÷ itens por caixa.</span>
          </label>
        </Cartao>

        <Cartao>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium text-tinta">Leitura com IA (NVIDIA)</h2>
            <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', cfg.data!.iaConfigurada ? 'bg-emerald-400/15 text-emerald-200' : 'bg-red-400/15 text-red-200')}>
              {cfg.data!.iaConfigurada ? 'chave configurada' : 'falta a chave (veja Chaves de acesso, abaixo)'}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">Um modelo por linha. Se o primeiro falhar (erro, demora ou resposta inválida), o sistema tenta o próximo, até um responder. Os formatos de PDF conhecidos (TOTVS e COOP) são lidos sem IA.</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <Rotulo titulo="Modelos de texto (PDF com texto)">
              <textarea rows={6} value={texto.modelosTexto} onChange={(e) => setTexto({ ...texto, modelosTexto: e.target.value })} className={cx(classeCampo, 'h-auto py-2 font-mono text-xs')} />
            </Rotulo>
            <Rotulo titulo="Modelos de visão (fotos e PDF escaneado)">
              <textarea rows={6} value={texto.modelosVisao} onChange={(e) => setTexto({ ...texto, modelosVisao: e.target.value })} className={cx(classeCampo, 'h-auto py-2 font-mono text-xs')} />
            </Rotulo>
          </div>
          {admin && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Botao onClick={testar} disabled={!!ocupado || !cfg.data!.iaConfigurada}>{ocupado === 'testar' ? <><Giro /> Testando…</> : 'Testar modelos'}</Botao>
              <Botao onClick={listar} disabled={!!ocupado || !cfg.data!.iaConfigurada}>{ocupado === 'listar' ? <><Giro /> Listando…</> : 'Ver modelos disponíveis'}</Botao>
              <Botao variante="link" onClick={() => setTexto({ modelosTexto: CONFIG_PADRAO.modelosTexto.join('\n'), modelosVisao: CONFIG_PADRAO.modelosVisao.join('\n') })}>voltar à lista padrão</Botao>
            </div>
          )}
          {testes && (
            <ul className="mt-3 divide-y divide-white/10 rounded-lg border border-white/12 bg-white/[0.05] text-sm">
              {testes.map((t) => (
                <li key={t.modelo} className="flex flex-wrap items-baseline gap-2 px-3 py-2">
                  <span className={t.ok ? 'text-emerald-700' : 'text-red-700'}>{t.ok ? '✓' : '✗'}</span>
                  <code className="text-xs">{t.modelo}</code>
                  <span className="ml-auto text-xs text-slate-500">{(t.ms / 1000).toFixed(1)} s</span>
                  {t.erro && <span className="w-full text-xs text-red-700">{t.erro}</span>}
                </li>
              ))}
            </ul>
          )}
          {disponiveis && (
            <details className="mt-3 text-sm" open>
              <summary className="cursor-pointer text-slate-700">{disponiveis.length} modelos disponíveis na sua chave</summary>
              <ul className="mt-2 max-h-64 overflow-auto rounded-lg border border-white/12 bg-white/[0.05] p-2 font-mono text-xs leading-5">
                {disponiveis.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </details>
          )}
        </Cartao>
      </fieldset>
      {admin && <ChavesDeAcesso />}
    </div>
  );
}

// ---------- chaves de acesso (Conta Azul e NVIDIA) ----------
// O valor só vai do navegador para o servidor; a tela nunca recebe a chave de volta, só se ela está configurada.
type Origem = 'cloudflare' | 'site' | null;
type Situacao = { podeGravar: boolean; segredos: Record<string, { origem: Origem; por: string | null; em: string | null }> };
const CHAVES = [
  { nome: 'CA_CLIENT_ID', titulo: 'Conta Azul · Client ID', ajuda: 'developers.contaazul.com → seu aplicativo' },
  { nome: 'CA_CLIENT_SECRET', titulo: 'Conta Azul · Client Secret', ajuda: 'do mesmo aplicativo do Conta Azul' },
  { nome: 'NVIDIA_API_KEY', titulo: 'NVIDIA · chave da API', ajuda: 'build.nvidia.com → API Keys (começa com nvapi-)' },
];

function ChavesDeAcesso() {
  const qc = useQueryClient();
  const eu = useEu().data!;
  const sit = useQuery({ queryKey: ['segredos'], queryFn: () => api<Situacao>('/api/config/segredos') });
  const [valores, setValores] = useState<Record<string, string>>({});
  const [gravando, setGravando] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);

  const gravar = async (nome: string, valor: string | null) => {
    if (valor === null && !(await confirmar({ titulo: 'Apagar a chave?', texto: `${nome} deixa de valer. O que depende dela para de funcionar até colar outra.`, ok: 'Apagar', perigo: true }))) return;
    setGravando(nome); setMsg(null);
    try {
      const r = await api<{ segredos: Situacao['segredos'] }>('/api/config/segredos', { method: 'PUT', corpo: { nome, valor } });
      qc.setQueryData<Situacao>(['segredos'], (s) => (s ? { ...s, segredos: r.segredos } : s));
      setValores((v) => ({ ...v, [nome]: '' })); // tira da tela na hora
      setMsg({ tipo: 'sucesso', texto: valor ? `${nome} guardada com segurança.` : `${nome} apagada.` });
      // o que depende das chaves muda: status do Conta Azul e da IA
      void qc.invalidateQueries({ queryKey: ['conta-azul'] });
      void qc.invalidateQueries({ queryKey: ['config'] });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setGravando('');
  };

  return (
    <Cartao className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck className="size-4 text-gelo" />
        <h2 className="text-sm font-medium text-tinta">Chaves de acesso</h2>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Ficam guardadas criptografadas e <b className="font-medium text-slate-700">nunca aparecem de novo</b> nesta tela, nem para administradores. Para trocar, cole a nova por cima.
        As que estiverem nos segredos da Cloudflare valem mais e só podem ser trocadas lá.
      </p>
      {eu.semLogin && <Aviso tipo="alerta" className="mt-3">O login está desligado: qualquer pessoa com o endereço do site consegue trocar estas chaves (não consegue ler). Ligue o login (EXIGIR_LOGIN) antes de usar o site de verdade.</Aviso>}
      {sit.data && !sit.data.podeGravar && <Aviso tipo="erro" className="mt-3">Falta a CHAVE_CRIPTOGRAFIA (no .env, no computador; nos segredos do Worker, no site publicado). Sem ela não dá para guardar chaves com segurança. Gere com: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"</Aviso>}
      {msg && <Aviso tipo={msg.tipo} className="mt-3">{msg.texto}</Aviso>}
      {sit.error && <Aviso tipo="erro" className="mt-3">{mensagem(sit.error)}</Aviso>}

      {sit.isLoading ? <EsqueletoLinhas n={3} className="mt-4" /> : sit.data && (
        <div className="surge mt-4 divide-y divide-slate-100">
          {CHAVES.map((k) => {
            const s = sit.data.segredos[k.nome];
            const travada = s?.origem === 'cloudflare' || !sit.data.podeGravar;
            const v = valores[k.nome] ?? '';
            return (
              <form key={k.nome} className="grid gap-2 py-3 md:grid-cols-[220px_minmax(0,1fr)_auto] md:items-center"
                onSubmit={(e) => { e.preventDefault(); if (v.trim()) void gravar(k.nome, v); }}>
                <div className="min-w-0">
                  <p className="text-sm text-tinta">{k.titulo}</p>
                  <p className="truncate text-xs text-slate-500">{k.ajuda}</p>
                </div>
                <div className="min-w-0">
                  <input type="password" autoComplete="off" spellCheck={false} disabled={travada || gravando === k.nome}
                    aria-label={k.titulo} value={v} onChange={(e) => setValores((x) => ({ ...x, [k.nome]: e.target.value }))}
                    placeholder={s?.origem === 'cloudflare' ? 'definida nos segredos da Cloudflare' : s?.origem === 'site' ? '•••••••• (cole uma nova para trocar)' : 'cole aqui'}
                    className={cx(classeCampo, 'font-mono')} />
                  <p className="mt-1 text-xs">
                    {s?.origem === 'cloudflare' && <span className="text-emerald-700">✓ configurada na Cloudflare</span>}
                    {s?.origem === 'site' && <span className="text-emerald-700">✓ configurada{s.por ? ` por ${s.por}` : ''}{s.em ? ` em ${new Date(s.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</span>}
                    {!s?.origem && <span className="text-amber-300">não configurada</span>}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Botao type="submit" variante="primario" disabled={travada || !v.trim() || !!gravando}>{gravando === k.nome ? <><Giro /> Guardando…</> : 'Guardar'}</Botao>
                  {s?.origem === 'site' && <Botao variante="perigo" disabled={!!gravando} onClick={() => void gravar(k.nome, null)}>Apagar</Botao>}
                </div>
              </form>
            );
          })}
        </div>
      )}
    </Cartao>
  );
}
