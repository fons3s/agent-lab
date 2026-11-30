// Troca dados pessoais por marcadores antes de registrar ou enviar um texto.
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const TELEFONE = /\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g;

export function mascarar(texto) {
  return String(texto).replace(EMAIL, "[EMAIL]").replace(TELEFONE, "[TELEFONE]");
}
