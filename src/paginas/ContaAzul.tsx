// Conexão com o Conta Azul (uma só, da empresa). Só administradores conectam e desconectam.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { confirmar } from '../components/confirmar';
import { Aviso, Botao, Cartao, EsqueletoFormulario, Entrada, Giro, Selo, Titulo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useEu, useStatusCA } from '../lib/consultas';
import { dataHora } from '../lib/formato';

export function ContaAzul() {
  const eu = useEu().data!;
  const admin = eu.papel === 'admin';
  const status = useStatusCA();
  const qc = useQueryClient();
  const [busca, setBusca] = useSearchParams();
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [abrindo, setAbrindo] = useState(false);
  const [desconectando, setDesconectando] = useState(false);

  // volta do login do Conta Azul (quando o retorno é o próprio site)
  useEffect(() => {
    if (busca.has('conectado')) setMsg({ tipo: 'sucesso', texto: 'Conta Azul conectado.' });
    else if (busca.get('erro')) setMsg({ tipo: 'erro', texto: busca.get('erro')! });
    if (busca.size) { setBusca({}, { replace: true }); qc.invalidateQueries({ queryKey: ['conta-azul'] }); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const abrirLogin = async (novaAba: boolean) => {
    setMsg(null);
    // a aba é aberta já no clique (senão o navegador bloqueia) e recebe o endereço depois
    const aba = novaAba ? window.open('about:blank', '_blank') : null;
    setAbrindo(true);
    try {
      const { url } = await api<{ url: string }>('/api/conta-azul/entrar', { method: 'POST' });
      if (aba) { aba.opener = null; aba.location.href = url; } else location.assign(url);
    } catch (e) { aba?.close(); setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setAbrindo(false);
  };

  const conectar = async () => {
    setOcupado(true); setMsg(null);
    try {
      await api('/api/conta-azul/codigo', { corpo: { texto } });
      setTexto('');
      setMsg({ tipo: 'sucesso', texto: 'Conta Azul conectado.' });
      qc.invalidateQueries({ queryKey: ['conta-azul'] });
    } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setOcupado(false);
  };

  const desconectar = async () => {
    if (!(await confirmar({ titulo: 'Desconectar o Conta Azul?', texto: 'Ninguém da equipe vai conseguir buscar produtos e clientes nem criar orçamentos até conectar de novo.', ok: 'Desconectar', perigo: true }))) return;
    setDesconectando(true);
    try { await api('/api/conta-azul/desconectar', { method: 'POST' }); await qc.invalidateQueries({ queryKey: ['conta-azul'] }); }
    catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); }
    setDesconectando(false);
  };

  const s = status.data;
  return (
    <div className="max-w-3xl">
      <Titulo titulo="Conta Azul" descricao="A conexão é única para a empresa: quando um administrador conecta, toda a equipe usa." />
      {msg && <Aviso tipo={msg.tipo} className="mb-4">{msg.texto}</Aviso>}
      {status.isLoading && <EsqueletoFormulario campos={2} />}
      {s && (
        <Cartao className="surge">
          <div className="flex flex-wrap items-center gap-3">
            <Selo tipo={s.conectado ? 'ok' : 'ruim'}>{s.conectado ? 'Conectado' : 'Desconectado'}</Selo>
            {s.conectadoEm && <span className="text-sm text-slate-600">{s.conectado ? 'Conectado' : 'Última conexão'}{s.conectadoPor ? ` por ${s.conectadoPor}` : ''} em {dataHora(s.conectadoEm)}</span>}
            {s.conectado && admin && <Botao variante="perigo" className="sm:ml-auto" onClick={desconectar} disabled={desconectando}>{desconectando ? <><Giro /> Desconectando…</> : 'Desconectar'}</Botao>}
          </div>
          {s.erro && <Aviso tipo="erro" className="mt-4">{s.erro}</Aviso>}

          {!s.configurado && (
            <Aviso tipo="erro" className="mt-4">Falta configurar o acesso ao Conta Azul: cadastre <code>CA_CLIENT_ID</code> e <code>CA_CLIENT_SECRET</code> nos segredos do Worker na Cloudflare.</Aviso>
          )}
          {!s.conectado && s.configurado && !admin && <p className="mt-4 text-sm text-slate-600">Peça a um administrador para conectar o Conta Azul.</p>}

          {!s.conectado && s.configurado && admin && !s.colarCodigo && (
            <div className="mt-4"><Botao variante="primario" onClick={() => abrirLogin(false)} disabled={abrindo}>{abrindo ? <><Giro /> Abrindo o Conta Azul…</> : 'Conectar ao Conta Azul'}</Botao></div>
          )}

          {!s.conectado && s.configurado && admin && s.colarCodigo && (
            <div className="mt-4 text-sm leading-6 text-slate-700">
              <b className="text-tinta">Conectar ao Conta Azul</b>
              <ol className="mt-1 list-decimal pl-5">
                <li>Clique em <b>Abrir login do Conta Azul</b>, entre com sua conta e autorize.</li>
                <li>No fim, o navegador vai abrir o site do Conta Azul com um endereço que tem <code className="rounded bg-tinta/15 px-1">?code=…</code>.</li>
                <li>Copie o <b>endereço inteiro</b> da barra do navegador e cole abaixo, logo em seguida (o código vale poucos minutos).</li>
              </ol>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Botao onClick={() => abrirLogin(true)} disabled={abrindo}>{abrindo ? <><Giro /> Abrindo…</> : 'Abrir login do Conta Azul'}</Botao>
                <Entrada value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Cole aqui o endereço, ex.: https://www.contaazul.com/?code=..." className="flex-1" />
                <Botao variante="primario" disabled={!texto.trim() || ocupado} onClick={conectar}>{ocupado ? <><Giro /> Conectando…</> : 'Conectar'}</Botao>
              </div>
            </div>
          )}
        </Cartao>
      )}
    </div>
  );
}
