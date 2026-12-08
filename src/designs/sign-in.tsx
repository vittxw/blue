import { useState, type FormEvent } from "react";
import "./sign-in.css";

// Tela de login (design "Sign-in page" do designs.here) com o conteúdo do sistema.
// Sem cadastro, sem Google/GitHub e sem passkey: as contas são criadas pelo administrador.
export function SignIn({ onSubmit, erro, enviando }: { onSubmit: (e: FormEvent<HTMLFormElement>) => void; erro?: string | null; enviando?: boolean }) {
  const [ajudaSenha, setAjudaSenha] = useState(false);
  return (
    <section className="dh-signin">
      <div className="dh-signin-frame">
        <header>
          <a href="/"><img src="/marcas/logo-congelart-clara.png" alt="Congelart Alimentos" width="80" height="54" /></a>
          <p>Acesso restrito à equipe</p>
        </header>
        <main>
          <form onSubmit={onSubmit}>
            <p className="dh-signin-label">Entrar</p>
            <h1>Bem-vindo de volta.</h1>
            <p>Entre para continuar.</p>
            <label>
              <span>E-mail</span>
              <input type="email" name="email" placeholder="voce@empresa.com.br" autoComplete="email" required />
            </label>
            <label>
              <span>Senha <a href="#" onClick={(e) => { e.preventDefault(); setAjudaSenha((v) => !v); }}>Esqueceu a senha?</a></span>
              <input type="password" name="password" placeholder="Sua senha" autoComplete="current-password" required />
            </label>
            {ajudaSenha && <p className="mt-1 text-[13px] leading-5 text-white/60">Peça a um administrador do sistema para redefinir a sua senha.</p>}
            {erro && <p role="alert" className="mt-2 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[13px] leading-5 text-red-200">{erro}</p>}
            <button className="dh-signin-primary disabled:opacity-60" type="submit" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
          </form>
        </main>
        <footer>
          <p>© {new Date().getFullYear()} Romeiro Soluções Empresariais</p>
          <p>Visão segura dos seus negócios!</p>
        </footer>
      </div>
    </section>
  );
}
