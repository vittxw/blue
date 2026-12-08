// Segredos (wrangler secret put NOME; no computador vêm do arquivo .env)
declare namespace Cloudflare {
  interface Env {
    CA_CLIENT_ID: string;
    CA_CLIENT_SECRET: string;
    NVIDIA_API_KEY: string;
    CHAVE_CRIPTOGRAFIA: string;
  }
}
