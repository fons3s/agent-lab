import { test } from "node:test";
import assert from "node:assert/strict";
import { mascarar } from "../src/mascarar.mjs";

test("troca e-mail por marcador", () => assert.equal(mascarar("fale com ana@exemplo.com"), "fale com [EMAIL]"));
test("troca telefone por marcador", () => assert.equal(mascarar("ligue (11) 91234-5678"), "ligue [TELEFONE]"));
