// Erro com status HTTP e mensagem que pode ir para a tela.
export class ErroHttp extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503, mensagem: string, public extra?: Record<string, unknown>) {
    super(mensagem);
  }
}
export const falha = (status: ErroHttp['status'], mensagem: string, extra?: Record<string, unknown>): never => {
  throw new ErroHttp(status, mensagem, extra);
};
