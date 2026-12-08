# Pedidos · Conta Azul (Congelart)

Site da equipe para:
- transformar PDFs de pedidos em orçamentos no Conta Azul;
- atualizar o estoque pelo inventário via planilha.

## Como funciona

| Parte | Onde roda | Pasta |
|---|---|---|
| Telas (React + Tailwind) | navegador, servidas pela Cloudflare | `src/` |
| Servidor (Hono) | Cloudflare Worker | `worker/` |
| Banco de dados | Supabase (Postgres), acessado pelo Hyperdrive | `worker/db/schema.ts`, `migrations/` |
| Arquivos enviados (PDFs, fotos) | Cloudflare R2 | binding `ARQUIVOS` |
| Leitura com IA | NVIDIA, com modelos reserva | `worker/leitura/` |

- O PDF é lido no navegador. Só o texto, ou as fotos das páginas, vai para o servidor.
- A planilha de inventário é preenchida no navegador.
- Não existe cadastro aberto. O administrador cria as contas na tela **Usuários**.

## Rodar no computador

1. `npm install`
2. Copie `.env.example` para `.env` e preencha:
   - **Supabase**: em *Connect* → *Session pooler*, copie o endereço (porta 5432) para `DATABASE_URL` e para `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`.
   - `CHAVE_CRIPTOGRAFIA`: 32 bytes aleatórios em base64. Gere com `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Não troque depois de conectar o Conta Azul.
   - As chaves do Conta Azul (`CA_CLIENT_ID` / `CA_CLIENT_SECRET`) e da NVIDIA (`NVIDIA_API_KEY`) podem ir aqui **ou** ser coladas depois no site, em *Configurações → Chaves de acesso* (veja abaixo).
3. `npm run db:aplicar`: cria as tabelas no Supabase, no schema `app`, com RLS ligado e sem acesso pela API pública.
4. `npm run criar-admin`: cria a primeira conta de administrador.
5. `npm run dev` e abra o endereço que aparecer.

## Publicar na Cloudflare (Worker `blue`)

Faça uma vez só:

```sh
npx wrangler hyperdrive create pedidos-supabase --connection-string="postgresql://...(Session pooler)..."
# copie o id que aparecer para "hyperdrive" → "id" no wrangler.jsonc
npx wrangler r2 bucket create pedidos-web-arquivos
npx wrangler secret put CHAVE_CRIPTOGRAFIA
# opcional: as três abaixo também podem ser coladas no site (Configurações → Chaves de acesso)
npx wrangler secret put CA_CLIENT_ID
npx wrangler secret put CA_CLIENT_SECRET
npx wrangler secret put NVIDIA_API_KEY
```

### Chaves de acesso pela tela

Em *Configurações → Chaves de acesso*, um administrador pode colar o Client ID e o Client Secret do Conta Azul e a chave da NVIDIA.
- Ficam no banco **cifradas** (AES-GCM com a `CHAVE_CRIPTOGRAFIA`, que continua sendo segredo do Worker).
- **Nunca voltam** para o navegador: a tela só mostra se a chave está configurada, quem gravou e quando.
- Só administradores gravam ou apagam. Cada troca vai para a *Atividade*, sem o valor.
- Se a mesma chave existir nos segredos da Cloudflare, vale a da Cloudflare, e a tela não deixa trocar.
- **Com o login desligado** (`EXIGIR_LOGIN: "nao"`), qualquer pessoa com o endereço consegue trocar as chaves (ler, não). Ligue o login antes de usar de verdade.

Depois disso, `npm run deploy` publica o site. No deploy pelo Git da Cloudflare, use o comando de build `npm run build` e o comando de deploy `npx wrangler deploy`.

### Conta Azul: endereço de retorno

- **Conexão automática (com domínio próprio):** cadastre `https://SEU-DOMINIO/api/conta-azul/retorno` no aplicativo do Conta Azul e troque `CA_REDIRECT_URI` no `wrangler.jsonc` para esse endereço.
- **Sem domínio próprio:** deixe `https://www.contaazul.com`. Na tela **Conta Azul**, o administrador abre o login, autoriza e cola o endereço da barra do navegador, que tem `?code=...`.

## Segurança

- **Login e senhas:** e-mail e senha.
  - A senha é guardada com PBKDF2 (100 mil iterações).
  - A sessão fica num cookie `__Host-` HttpOnly e Secure, com validade de 12 h.
  - Depois de 5 erros seguidos, o acesso fica bloqueado por 15 minutos.
  - No primeiro acesso, a pessoa é obrigada a trocar a senha temporária.
- **Tokens do Conta Azul:** criptografados (AES-GCM) no banco.
- **Ataques comuns:**
  - CSRF: o servidor confere a origem de cada pedido.
  - XSS: as telas não montam HTML com texto vindo de fora (React) e o servidor envia cabeçalhos de segurança.
  - SQL injection: as consultas são parametrizadas (Drizzle).
  - Abuso: há limite de requisições por minuto, com um limite menor para leitura com IA e login.
- **Orçamento repetido:** cada clique em "Criar orçamento" gera uma chave única, e a mesma chave nunca cria dois orçamentos. Uma trava no Postgres faz um envio por vez no sistema inteiro. Se a conexão cair no meio, o sistema confere no Conta Azul se o orçamento chegou a ser criado.
- **Registro:** tudo o que acontece fica em **Atividade** (só administradores veem).

## Trazer os dados do site antigo

No site antigo, baixe o backup em **Histórico → Baixar backup**. No novo, restaure em **Histórico → Restaurar backup**: isso junta os orçamentos e a memória de produtos e clientes, sem apagar nada.
