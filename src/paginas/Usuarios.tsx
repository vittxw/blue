// Contas da equipe (administradores). Não existe cadastro aberto: quem cria as contas é o administrador.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import type { Papel } from '../../shared/tipos';
import { confirmar, perguntar } from '../components/confirmar';
import { Aviso, Botao, Cartao, EsqueletoTabela, Entrada, Giro, Rotulo, Selecao, Selo, Titulo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useEu } from '../lib/consultas';
import { dataHora } from '../lib/formato';

type Usuario = { id: string; nome: string; email: string; papel: Papel; ativo: boolean; trocarSenha: boolean; criadoEm: string; ultimoAcesso: string | null };

export function Usuarios() {
  const eu = useEu().data!;
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['usuarios'], queryFn: () => api<Usuario[]>('/api/usuarios') });
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const [criando, setCriando] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null); // id da conta com uma ação em andamento
  // atalho "Criar administrador" do menu: já escolhe o papel e põe o cursor no nome
  const [busca] = useSearchParams();
  const paraAdmin = busca.get('papel') === 'admin';

  const recarregar = () => qc.invalidateQueries({ queryKey: ['usuarios'] });
  const tentar = async (fn: () => Promise<unknown>, ok?: string) => {
    setMsg(null);
    try { await fn(); if (ok) setMsg({ tipo: 'sucesso', texto: ok }); recarregar(); return true; } catch (e) { setMsg({ tipo: 'erro', texto: mensagem(e) }); return false; }
  };

  const criar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setCriando(true);
    const ok = await tentar(() => api('/api/usuarios', { corpo: { nome: f.get('nome'), email: f.get('email'), papel: f.get('papel'), senhaTemporaria: f.get('senha') } }),
      `Conta criada. Passe o e-mail e a senha temporária para a pessoa: ela vai criar a própria senha no primeiro acesso.`);
    if (ok) form.reset();
    setCriando(false);
  };

  const alterar = async (u: Usuario, corpo: Partial<Pick<Usuario, 'papel' | 'ativo' | 'nome'>>, ok?: string) => {
    setOcupado(u.id);
    await tentar(() => api(`/api/usuarios/${u.id}`, { method: 'PATCH', corpo }), ok);
    setOcupado(null);
  };

  const mudarPapel = async (u: Usuario, papel: Papel) => {
    const admin = papel === 'admin';
    if (!(await confirmar({
      titulo: admin ? `Tornar ${u.nome} administrador?` : `Tirar o acesso de administrador de ${u.nome}?`,
      texto: admin ? 'A pessoa vai poder criar contas, conectar o Conta Azul e mudar as configurações.' : 'A pessoa continua usando pedidos e estoque, mas não mexe mais em contas, Conta Azul e configurações.',
      ok: admin ? 'Sim, tornar administrador' : 'Sim, tirar', cancelar: 'Não',
    }))) return;
    await alterar(u, { papel }, `${u.nome} agora é ${admin ? 'administrador' : 'operador'}.`);
  };

  const redefinir = async (u: Usuario) => {
    const senha = await perguntar({ titulo: `Nova senha temporária para ${u.nome}`, texto: 'A pessoa vai ter que criar uma senha nova ao entrar. As sessões abertas dela são encerradas.', ok: 'Redefinir', campo: { rotulo: 'Senha temporária', minimo: 10 } });
    if (!senha) return;
    setOcupado(u.id);
    await tentar(() => api(`/api/usuarios/${u.id}/redefinir-senha`, { corpo: { senhaTemporaria: senha } }), `Senha de ${u.nome} redefinida.`);
    setOcupado(null);
  };

  const desativar = async (u: Usuario) => {
    if (u.ativo && !(await confirmar({ titulo: `Desativar ${u.nome}?`, texto: 'A pessoa sai do sistema na hora e não consegue mais entrar. Dá para reativar depois.', ok: 'Desativar', perigo: true }))) return;
    await alterar(u, { ativo: !u.ativo }, u.ativo ? `${u.nome} foi desativado.` : `${u.nome} foi reativado.`);
  };

  return (
    <div>
      <Titulo titulo="Usuários" descricao="Contas da equipe. Só administradores criam contas, mudam papéis e redefinem senhas." />
      {msg && <Aviso tipo={msg.tipo} className="mb-4">{msg.texto}</Aviso>}

      <Cartao className="mb-4">
        <h2 className="text-sm font-medium text-tinta">{paraAdmin ? 'Novo administrador' : 'Nova conta'}</h2>
        {paraAdmin && <p className="mt-1 text-xs text-slate-600">Administradores criam contas, conectam o Conta Azul e mudam as configurações. A pessoa entra em “Entrar com uma conta” com o e-mail e a senha temporária, e cria a própria senha no primeiro acesso.</p>}
        <form key={paraAdmin ? 'admin' : 'operador'} onSubmit={criar} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.2fr_150px_1fr_auto] lg:items-end">
          <Rotulo titulo="Nome"><Entrada autoFocus={paraAdmin} name="nome" required minLength={2} maxLength={80} /></Rotulo>
          <Rotulo titulo="E-mail"><Entrada name="email" type="email" required maxLength={200} /></Rotulo>
          <Rotulo titulo="Papel">
            <Selecao name="papel" defaultValue={paraAdmin ? 'admin' : 'operador'}><option value="operador">Operador</option><option value="admin">Administrador</option></Selecao>
          </Rotulo>
          <Rotulo titulo="Senha temporária (10+ caracteres)"><Entrada name="senha" type="text" required minLength={10} maxLength={200} autoComplete="off" /></Rotulo>
          <Botao type="submit" variante="primario" disabled={criando}>{criando ? <><Giro /> Criando…</> : 'Criar conta'}</Botao>
        </form>
      </Cartao>

      {lista.isLoading && <EsqueletoTabela linhas={3} colunas={4} rotulo="Carregando as contas…" />}
      {lista.error && <Aviso tipo="erro">{mensagem(lista.error)}</Aviso>}
      <div className="cascata flex flex-col gap-2">
        {lista.data?.map((u) => (
          <div key={u.id} className="superficie flex flex-col gap-3 rounded-xl p-4 md:flex-row md:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-tinta">{u.nome}</b>
                {u.id === eu.id && <Selo>você</Selo>}
                {!u.ativo && <Selo tipo="ruim">desativado</Selo>}
                {u.trocarSenha && u.ativo && <Selo tipo="atencao">senha temporária</Selo>}
              </div>
              <p className="truncate text-sm text-slate-600">{u.email}</p>
              <p className="text-xs text-slate-500">{u.ultimoAcesso ? `último acesso ${dataHora(u.ultimoAcesso)}` : 'nunca entrou'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ocupado === u.id && <Giro />}
              <Selecao value={u.papel} disabled={u.id === eu.id || !!ocupado} onChange={(e) => mudarPapel(u, e.target.value as Papel)} className="w-40">
                <option value="operador">Operador</option><option value="admin">Administrador</option>
              </Selecao>
              <Botao onClick={() => redefinir(u)} disabled={!!ocupado}>Redefinir senha</Botao>
              {u.id !== eu.id && <Botao variante={u.ativo ? 'perigo' : 'secundario'} disabled={!!ocupado} onClick={() => desativar(u)}>{u.ativo ? 'Desativar' : 'Reativar'}</Botao>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
