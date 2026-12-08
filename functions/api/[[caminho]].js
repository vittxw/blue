// Pages (front) → Worker "blue" (API). Tudo em /api/* vai direto para o Worker pela ligação "API"
// (service binding), com o mesmo endereço, cookies e IP de quem acessou.
export async function onRequest({ request, env }) {
  if (!env.API) {
    return Response.json({ erro: 'A Pages está sem a ligação "API" com o Worker blue (Settings → Bindings → Service binding).' }, { status: 503 });
  }
  return env.API.fetch(request);
}
