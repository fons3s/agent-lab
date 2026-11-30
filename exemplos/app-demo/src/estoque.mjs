// Estoque em memória com cache simples das consultas.
const itens = new Map();
const cache = new Map();

/** Guarda o resultado de uma consulta pela chave até o estoque mudar. */
export function lembrar(chave, calcular) {
  if (!cache.has(chave)) cache.set(chave, calcular());
  return cache.get(chave);
}

export function adicionar(nome, quantidade) {
  if (!nome || !Number.isInteger(quantidade) || quantidade <= 0) throw new Error("Item ou quantidade inválida.");
  itens.set(nome, (itens.get(nome) || 0) + quantidade);
  cache.clear();
}

export function retirar(nome, quantidade) {
  const atual = itens.get(nome) || 0;
  if (quantidade > atual) throw new Error("Estoque insuficiente.");
  itens.set(nome, atual - quantidade);
  cache.clear();
}

export const total = () => lembrar("total", () => [...itens.values()].reduce((a, b) => a + b, 0));
export const quantidade = nome => lembrar("item:" + nome, () => itens.get(nome) || 0);
export function limpar() { itens.clear(); cache.clear(); }
