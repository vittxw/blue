// Configurações gerais e modelos de IA da NVIDIA (ordem = ordem de tentativa).
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { CONFIG_PADRAO, TIPOS_PAGAMENTO, type Configuracao, type TipoPagamento } from '../../shared/tipos';
import { Aviso, Botao, Caixinha, Cartao, EsqueletoFormulario, Entrada, Giro, Rotulo, Selecao, Titulo, classeCampo, cx } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useConfig, useEu } from '../lib/consultas';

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
            <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', cfg.data!.iaConfigurada ? 'bg-emerald-400/15 text-emerald-700' : 'bg-red-400/15 text-red-700')}>
              {cfg.data!.iaConfigurada ? 'chave configurada' : 'falta a NVIDIA_API_KEY nos segredos da Cloudflare'}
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
            <ul className="mt-3 divide-y divide-tinta/10 rounded-lg border border-tinta/12 bg-tinta/[0.05] text-sm">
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
              <ul className="mt-2 max-h-64 overflow-auto rounded-lg border border-tinta/12 bg-tinta/[0.05] p-2 font-mono text-xs leading-5">
                {disponiveis.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </details>
          )}
        </Cartao>
      </fieldset>
    </div>
  );
}
