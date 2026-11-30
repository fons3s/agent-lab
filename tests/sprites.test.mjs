// Personagens: a mesma semente sempre gera o mesmo personagem; sementes diferentes variam.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pessoa } from "../web/sprites.js";

const pixels = d => d.p.join(",");

test("semente igual, personagem igual; semente diferente, personagem diferente", () => {
  const a = pessoa("agent-lab:testes"), b = pessoa("agent-lab:testes"), c = pessoa("outra:testes");
  assert.deepEqual(a.tracos, b.tracos);
  assert.equal(pixels(a({ f: 1, parado: false })), pixels(b({ f: 1, parado: false })));
  const variados = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(pessoa("s" + i).tracos)));
  assert.ok(variados.size > 30, "pouca variedade: " + variados.size);
  assert.notEqual(JSON.stringify(a.tracos), JSON.stringify(c.tracos));
});

test("quadros andando, parado e piscando têm o mesmo tamanho", () => {
  const g = pessoa("tamanho");
  const tam = [g({ f: 0, parado: false }), g({ f: 2.5, parado: false }), g({ f: 0, parado: true }), g({ f: 0, parado: true, piscar: true })].map(d => d.w + "x" + d.h);
  assert.equal(new Set(tam).size, 1);
});
