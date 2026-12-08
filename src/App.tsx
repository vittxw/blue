// Rotas do site.
import { Component, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { Confirmacoes } from './components/confirmar';
import { FundoPontos, Layout } from './components/Layout';
import { ErrorCard } from './designs/error-pages';
import { useEu } from './lib/consultas';
import { Atividade } from './paginas/Atividade';
import { Configuracoes } from './paginas/Configuracoes';
import { ContaAzul } from './paginas/ContaAzul';
import { Entrar, MinhaConta, TrocarSenha } from './paginas/Conta';
import { Estoque } from './paginas/Estoque';
import { Historico } from './paginas/Historico';
import { Inicio } from './paginas/Inicio';
import { Pedidos } from './paginas/Pedidos';
import { Usuarios } from './paginas/Usuarios';

function PaginaErro({ code, title, text, recarregar }: { code: string; title: string; text: string; recarregar?: boolean }) {
  return (
    <>
      <FundoPontos />
      <div className="relative z-10 flex min-h-screen items-center justify-center p-4">
        <ErrorCard code={code} title={title} text={text}
          actions={recarregar
            ? [{ label: 'Tentar de novo', href: '#', onClick: () => location.reload() }, { label: 'Voltar ao início', href: '/', quiet: true }]
            : [{ label: 'Voltar ao início', href: '/' }, { label: 'Página anterior', href: '#', quiet: true, onClick: () => history.back() }]} />
      </div>
    </>
  );
}

export const NaoEncontrado = () => <PaginaErro code="404" title="Página não encontrada" text="Este endereço não existe ou mudou de lugar. Confira o link ou volte para o início." />;

// erro inesperado na tela: mostra a página de erro em vez de uma tela branca
class Protecao extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null };
  static getDerivedStateFromError(erro: Error) { return { erro }; }
  componentDidCatch(erro: Error) { console.error(erro); }
  render() {
    if (this.state.erro) return <PaginaErro code="500" title="Algo deu errado" text="A tela encontrou um erro inesperado. Tente de novo; se continuar, avise o administrador." recarregar />;
    return this.props.children;
  }
}

function SoAdmin({ children }: { children: ReactNode }) {
  return useEu().data?.papel === 'admin' ? children : <PaginaErro code="403" title="Só para administradores" text="Você não tem acesso a esta tela. Fale com um administrador se precisar." />;
}

export function App() {
  return (
    <Protecao>
      <Routes>
        <Route path="/entrar" element={<Entrar />} />
        <Route path="/trocar-senha" element={<TrocarSenha />} />
        <Route element={<Layout />}>
          <Route index element={<Inicio />} />
          <Route path="pedidos" element={<Pedidos />} />
          <Route path="historico" element={<Historico />} />
          <Route path="estoque" element={<Estoque />} />
          <Route path="conta-azul" element={<ContaAzul />} />
          <Route path="configuracoes" element={<Configuracoes />} />
          <Route path="minha-conta" element={<MinhaConta />} />
          <Route path="usuarios" element={<SoAdmin><Usuarios /></SoAdmin>} />
          <Route path="atividade" element={<SoAdmin><Atividade /></SoAdmin>} />
        </Route>
        <Route path="*" element={<NaoEncontrado />} />
      </Routes>
      <Confirmacoes />
    </Protecao>
  );
}
