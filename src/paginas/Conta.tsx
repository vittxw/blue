// Login, troca de senha obrigatória e "Minha conta".
import { FundoPontos } from '../components/Layout';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SignIn } from '../designs/sign-in';
import { Aviso, BotaoTema, Botao, Cartao, Entrada, Giro, Rotulo, Titulo } from '../components/ui';
import { api, mensagem } from '../lib/api';
import { useEu } from '../lib/consultas';

// só caminhos internos (evita redirecionar para outro site): começa com "/", mas não "//" nem "/\"
const destino = (v: string | null) => (v && v.startsWith('/') && v[1] !== '/' && v[1] !== '\\' ? v : '/');

export function Entrar() {
  const [busca] = useSearchParams();
  const navegar = useNavigate();
  const qc = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErro(null); setEnviando(true);
    try {
      const r = await api<{ trocarSenha: boolean }>('/api/auth/entrar', { corpo: { email: String(f.get('email') || ''), senha: String(f.get('password') || '') } });
      qc.clear();
      navegar(r.trocarSenha ? '/trocar-senha' : destino(busca.get('voltar')), { replace: true });
    } catch (err) { setErro(mensagem(err)); setEnviando(false); }
  };
  return <><FundoPontos /><BotaoTema className="fixed top-4 right-4 z-20" /><SignIn onSubmit={enviar} erro={erro} enviando={enviando} /></>;
}

function FormSenha({ aoTerminar, botao }: { aoTerminar: () => void; botao: string }) {
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setErro(null); setOk(false);
    if (f.get('nova') !== f.get('repetir')) { setErro('As duas senhas novas não são iguais.'); return; }
    setEnviando(true);
    try {
      await api('/api/auth/trocar-senha', { corpo: { atual: f.get('atual'), nova: f.get('nova') } });
      form.reset(); setOk(true); aoTerminar();
    } catch (err) { setErro(mensagem(err)); }
    setEnviando(false);
  };
  return (
    <form onSubmit={enviar} className="flex flex-col gap-3">
      <Rotulo titulo="Senha atual"><Entrada name="atual" type="password" autoComplete="current-password" required /></Rotulo>
      <Rotulo titulo="Nova senha (pelo menos 10 caracteres)"><Entrada name="nova" type="password" autoComplete="new-password" minLength={10} required /></Rotulo>
      <Rotulo titulo="Repita a nova senha"><Entrada name="repetir" type="password" autoComplete="new-password" minLength={10} required /></Rotulo>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {ok && <Aviso tipo="sucesso">Senha trocada. As outras sessões abertas com a sua conta foram encerradas.</Aviso>}
      <Botao type="submit" variante="primario" disabled={enviando}>{enviando ? <><Giro /> Salvando…</> : botao}</Botao>
    </form>
  );
}

// primeiro acesso ou senha redefinida pelo administrador
export function TrocarSenha() {
  const eu = useEu();
  const navegar = useNavigate();
  const qc = useQueryClient();
  return (
    <>
      <FundoPontos />
      <div className="relative z-10 flex min-h-screen items-center justify-center p-4">
        <Cartao className="w-full max-w-md">
          <img src="/marcas/logo-congelart.png" alt="Congelart" className="dark:hidden h-10 w-auto" /><img src="/marcas/logo-congelart-clara.png" alt="Congelart" className="hidden dark:block h-10 w-auto" />
          <h1 className="mt-6 text-xl font-medium text-tinta">Crie a sua senha</h1>
          <p className="mt-1 mb-4 text-sm text-slate-600">{eu.data ? `${eu.data.nome}, você` : 'Você'} está usando uma senha temporária. Crie uma senha só sua para continuar.</p>
          <FormSenha botao="Salvar e continuar" aoTerminar={() => { qc.invalidateQueries({ queryKey: ['eu'] }); navegar('/', { replace: true }); }} />
        </Cartao>
      </div>
    </>
  );
}

export function MinhaConta() {
  const eu = useEu().data!;
  return (
    <div className="max-w-xl">
      <Titulo titulo="Minha conta" />
      <Cartao>
        <dl className="grid grid-cols-[100px_1fr] gap-y-2 text-sm">
          <dt className="text-slate-500">Nome</dt><dd className="text-tinta">{eu.nome}</dd>
          <dt className="text-slate-500">E-mail</dt><dd className="break-all text-tinta">{eu.email || '—'}</dd>
          <dt className="text-slate-500">Papel</dt><dd className="text-tinta">{eu.papel === 'admin' ? 'Administrador' : 'Operador'}</dd>
        </dl>
        <p className="mt-3 text-xs text-slate-500">Para mudar nome ou e-mail, fale com um administrador.</p>
      </Cartao>
      {eu.semLogin ? (
        <Aviso tipo="alerta" className="mt-4">O login está desligado por enquanto: todos entram como “Equipe”. Para exigir login, troque EXIGIR_LOGIN para "sim" no wrangler.jsonc depois de criar as contas em Usuários.</Aviso>
      ) : <Cartao className="mt-4">
        <h2 id="senha" className="mb-3 scroll-mt-6 text-sm font-medium text-tinta">Trocar senha</h2>
        <FormSenha botao="Trocar senha" aoTerminar={() => {}} />
      </Cartao>}
    </div>
  );
}
