import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { adicionar, retirar, total, quantidade, limpar } from "../src/estoque.mjs";

beforeEach(limpar);
test("adiciona e soma o total", () => { adicionar("caneta", 3); adicionar("papel", 2); assert.equal(total(), 5); });
test("retira do estoque", () => { adicionar("caneta", 3); retirar("caneta", 1); assert.equal(quantidade("caneta"), 2); });
test("não retira mais do que existe", () => { adicionar("caneta", 1); assert.throws(() => retirar("caneta", 2), /insuficiente/); });
test("o cache é limpo quando o estoque muda", () => { adicionar("caneta", 1); assert.equal(total(), 1); adicionar("caneta", 1); assert.equal(total(), 2); });
