// Integração com uma API externa simulada. O endereço vem de variável de ambiente; nada de segredo no código.
export function endereco() {
  const url = process.env.DEMO_API_URL;
  if (!url) throw new Error("Defina DEMO_API_URL.");
  return url.replace(/\/$/, "");
}

export async function buscarPreco(item, { fetch = globalThis.fetch } = {}) {
  const r = await fetch(endereco() + "/precos/" + encodeURIComponent(item));
  if (!r.ok) throw new Error("A API respondeu " + r.status + ".");
  return (await r.json()).preco;
}
