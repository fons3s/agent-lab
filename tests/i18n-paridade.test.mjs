import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const web = new URL("../web/", import.meta.url);
const pasta = new URL("i18n/", web);
const catalogos = new Map();
for (const arquivo of readdirSync(pasta).filter(nome => nome.endsWith(".json"))) {
  const partes = /^(.+)\.(pt-BR|en-US)\.json$/.exec(arquivo);
  assert.ok(partes, `Nome inválido: ${arquivo}`);
  catalogos.set(`${partes[1]}.${partes[2]}`, JSON.parse(readFileSync(new URL(arquivo, pasta), "utf8")));
}

const parametros = texto => [...new Set([...texto.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort();
function conferirValor(pt, en, chave) {
  if (typeof pt === "string") {
    assert.equal(typeof en, "string", chave);
    assert.deepEqual(parametros(pt), parametros(en), chave);
  } else {
    assert.ok(pt && typeof pt === "object" && !Array.isArray(pt), chave);
    assert.ok(en && typeof en === "object" && !Array.isArray(en), chave);
    assert.equal(typeof pt.other, "string", chave);
    assert.equal(typeof en.other, "string", chave);
    for (const [plural, texto] of Object.entries(pt)) {
      assert.equal(typeof texto, "string", chave);
      assert.equal(typeof (en[plural] ?? en.other), "string", chave);
      assert.deepEqual(parametros(texto), parametros(en[plural] ?? en.other), chave);
    }
    for (const [plural, texto] of Object.entries(en)) {
      assert.equal(typeof texto, "string", chave);
      assert.deepEqual(parametros(texto), parametros(pt[plural] ?? pt.other), chave);
    }
  }
}

test("catálogos têm paridade de chaves e parâmetros", () => {
  const namespaces = new Set([...catalogos.keys()].map(k => k.slice(0, -6)));
  assert.ok(namespaces.has("comum"));
  assert.ok(namespaces.has("painel"));
  for (const ns of namespaces) {
    const pt = catalogos.get(ns + ".pt-BR"), en = catalogos.get(ns + ".en-US");
    assert.ok(pt && en, ns);
    assert.deepEqual(Object.keys(pt).sort(), Object.keys(en).sort(), ns);
    for (const chave of Object.keys(pt)) conferirValor(pt[chave], en[chave], ns + "." + chave);
  }
});

test("chaves literais de tradução existem no catálogo pt-BR", () => {
  for (const arquivo of readdirSync(web).filter(nome => /\.(js|html)$/.test(nome) && nome !== "i18n.js")) {
    const fonte = readFileSync(new URL(arquivo, web), "utf8");
    const marcas = /\bt\(\s*["']([^"']+)["']|\bdata-i18n(?:-aria|-title|-placeholder)?\s*=\s*["']([^"']+)["']/g;
    for (const m of fonte.matchAll(marcas)) {
      const chave = m[1] ?? m[2], i = chave.indexOf(".");
      assert.ok(Object.hasOwn(catalogos.get(chave.slice(0, i) + ".pt-BR") ?? {}, chave.slice(i + 1)), `${arquivo}: ${chave}`);
    }
  }
});
