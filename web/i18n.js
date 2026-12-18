// Infraestrutura de idioma. Traduz-se só o que é exibido, nunca identificadores.
// Chave = "<namespace>.<resto>" (ex.: "comum.salvar"); o arquivo <ns>.<locale>.json guarda só o "<resto>".
// Valor pode ser texto com {param} ou objeto de plural {one, other, ...} (usa params.n).
export const IDIOMAS = ['pt-BR', 'en-US'];
const PADRAO = 'pt-BR';
const cfg = { locale: null, timeZone: undefined, currency: 'BRL' };
const catalogos = {}; // catalogos[ns][locale] = objeto

function normalizar(l) {
  const c = String(l || '').toLowerCase();
  return c.startsWith('pt') ? 'pt-BR' : c.startsWith('en') ? 'en-US' : null;
}

export function idioma() {
  if (cfg.locale) return cfg.locale;
  for (const l of globalThis.navigator?.languages || []) { const n = normalizar(l); if (n) return n; }
  return PADRAO;
}

// Preferências vindas da conta (quem chama busca na API). Campos omitidos não mudam.
export function definirPreferencias({ locale, timeZone, currency } = {}) {
  if (locale) cfg.locale = normalizar(locale) || cfg.locale;
  if (timeZone) cfg.timeZone = timeZone;
  if (currency) cfg.currency = currency;
}

export function definirCatalogo(ns, locale, objeto) {
  (catalogos[ns] ||= {})[locale] = objeto || {};
}

// Carrega "comum" e o namespace pedido, no idioma atual e no pt-BR (fallback).
export async function carregar(ns, { fetch: f = globalThis.fetch, base = '/i18n/' } = {}) {
  const locales = [...new Set([idioma(), PADRAO])];
  await Promise.all([...new Set(['comum', ns])].flatMap(n => locales.map(async l => {
    if (catalogos[n]?.[l]) return;
    try { definirCatalogo(n, l, await (await f(`${base}${n}.${l}.json`)).json()); }
    catch { definirCatalogo(n, l, {}); } // tela segue com a própria chave
  })));
}

function achar(chave, locale) {
  const i = chave.indexOf('.');
  return catalogos[chave.slice(0, i)]?.[locale]?.[chave.slice(i + 1)];
}

export function t(chave, params = {}) {
  let v = achar(chave, idioma()) ?? achar(chave, PADRAO);
  if (v && typeof v === 'object') v = v[new Intl.PluralRules(idioma()).select(params.n)] ?? v.other;
  if (typeof v !== 'string') return chave;
  return v.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(params, k) ? params[k] : m));
}

// Preenche os textos marcados na página. Só textContent/setAttribute, nunca innerHTML.
const MARCAS = [['data-i18n', (el, v) => { el.textContent = v; }], ['data-i18n-aria', (el, v) => el.setAttribute('aria-label', v)],
  ['data-i18n-title', (el, v) => el.setAttribute('title', v)], ['data-i18n-placeholder', (el, v) => el.setAttribute('placeholder', v)]];
export function aplicarDOM(raiz = globalThis.document) {
  for (const [attr, aplicar] of MARCAS)
    for (const el of raiz.querySelectorAll(`[${attr}]`)) aplicar(el, t(el.getAttribute(attr)));
}

// Valor em unidade mínima inteira (centavos) + código ISO 4217.
export function fmtMoeda(minimo, moeda = cfg.currency) {
  const base = { style: 'currency', currency: moeda };
  const casas = new Intl.NumberFormat(idioma(), base).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat(idioma(), base).format(minimo / 10 ** casas);
}

export const fmtNumero = (n, op) => new Intl.NumberFormat(idioma(), op).format(n);

const fmtTempo = (instante, padrao, op) =>
  new Intl.DateTimeFormat(idioma(), { timeZone: cfg.timeZone, ...(op || padrao) }).format(new Date(instante));
export const fmtData = (instante, op) => fmtTempo(instante, { dateStyle: 'short' }, op);
export const fmtDataHora = (instante, op) => fmtTempo(instante, { dateStyle: 'short', timeStyle: 'short' }, op);
