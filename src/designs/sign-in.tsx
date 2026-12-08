import { useState, type FormEvent } from "react";
import "./sign-in.css";

// Tela de login. Sem cadastro: as contas são criadas pelo administrador.
export function SignIn({ onSubmit, erro, enviando }: { onSubmit: (e: FormEvent<HTMLFormElement>) => void; erro?: string | null; enviando?: boolean }) {
  const [ajudaSenha, setAjudaSenha] = useState(false);
  return (
    <section className="dh-signin">
      <form onSubmit={onSubmit}>
        <img src="/marcas/logo-congelart.png" alt="Congelart Alimentos" width="80" height="54" className="dark:hidden" /><img src="/marcas/logo-congelart-clara.png" alt="Congelart Alimentos" width="80" height="54" className="hidden dark:block" />
        <h1>Entrar</h1>
        <p>Pedidos e orçamentos no Conta Azul, só para a equipe</p>
        <label>
          <span>E-mail</span>
          <input type="email" name="email" placeholder="voce@empresa.com.br" autoComplete="email" required />
        </label>
        <label>
          <span>Senha <button type="button" onClick={() => setAjudaSenha((v) => !v)}>Esqueceu a senha?</button></span>
          <input type="password" name="password" autoComplete="current-password" required />
        </label>
        {ajudaSenha && <p className="dh-signin-nota">Peça a um administrador para redefinir a sua senha.</p>}
        {erro && <p role="alert" className="dh-signin-erro">{erro}</p>}
        <button className="dh-signin-primary" type="submit" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
      </form>
      <footer>© {new Date().getFullYear()} Romeiro Soluções Empresariais</footer>
    </section>
  );
}
