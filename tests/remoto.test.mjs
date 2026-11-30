// Testes do portão remoto (etapa 1b): pareamento, papéis, bloqueios e o que nunca pode vazar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { criarServico } from "../servico/servidor.mjs";

const FALSO = join(dirname(fileURLToPath(import.meta.url)), "falso-claude.mjs");
const HOST = "casa.tail1234.ts.net";
const pausa = ms => new Promise(r => setTimeout(r, ms));
async function ate(c, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { const v = c(); if (v) return v; await pausa(25); } throw new Error("tempo esgotado"); }

async function abrir() {
  const dados = mkdtempSync(join(tmpdir(), "empresa-r-"));
  const s = await criarServico({ dados, claude: FALSO });
  const local = async (caminho, corpo) => { const r = await fetch(s.url + caminho, { method: corpo ? "POST" : "GET", headers: { Authorization: "Bearer " + s.token, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, corpo: await r.json() }; };
  // Navegador remoto simulado: fala com o portão remoto como o Funnel entregaria (Host público, Origin https).
  const remoto = (caminho, { corpo, cookie, host = HOST, origin = "https://" + host, metodo } = {}) => new Promise((ok, erro) => {
    const dadosCorpo = corpo ? JSON.stringify(corpo) : null;
    const headers = { Host: host, "X-Forwarded-For": "203.0.113.7" };
    if (cookie) headers.Cookie = cookie;
    if (dadosCorpo) Object.assign(headers, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(dadosCorpo) });
    if (origin && (metodo || (corpo ? "POST" : "GET")) === "POST") headers.Origin = origin;
    const r = request({ host: "127.0.0.1", port: s.portaRemota, path: caminho, method: metodo || (corpo ? "POST" : "GET"), headers }, res => {
      let d = ""; res.on("data", c => d += c); res.on("end", () => { let j = null; try { j = JSON.parse(d); } catch {} ok({ status: res.statusCode, corpo: j, texto: d, cabecalhos: res.headers }); });
    });
    r.on("error", erro); if (dadosCorpo) r.write(dadosCorpo); r.end();
  });
  const parear = async (papel = "ver", extra = {}) => {
    const { corpo: c } = await local("/api/acesso/codigos", { papel, ...extra });
    const r = await remoto("/api/parear", { corpo: { codigo: c.codigo, nome: "PC do trabalho" } });
    return { ...r, cookie: (r.cabecalhos["set-cookie"]?.[0] || "").split(";")[0], codigo: c.codigo };
  };
  return { s, dados, local, remoto, parear, limpar: async () => { await s.fechar(); rmSync(dados, { recursive: true, force: true }); } };
}

test("desligado por padrão: nada da API responde de fora", async () => {
  const t = await abrir();
  try {
    assert.equal((await t.remoto("/api/estado")).status, 503);
    assert.equal((await t.remoto("/api/parear", { corpo: { codigo: "AAAAA-BBBBB" } })).status, 503);
    assert.equal((await t.local("/api/acesso/codigos", { papel: "ver" })).status, 409, "não gera código com o remoto desligado");
  } finally { await t.limpar(); }
});

test("pareamento: código de uso único vira cookie seguro; o disco só guarda resumo", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const p = await t.parear("ver");
    assert.equal(p.status, 201);
    const sc = p.cabecalhos["set-cookie"][0];
    for (const attr of ["__Host-agentco=", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) assert.ok(sc.includes(attr), attr);
    assert.equal((await t.remoto("/api/estado", { cookie: p.cookie })).status, 200);
    // o mesmo código não serve de novo
    assert.equal((await t.remoto("/api/parear", { corpo: { codigo: p.codigo } })).status, 401);
    // nada que permita entrar fica em disco
    const disco = readFileSync(join(t.dados, "aparelhos.json"), "utf8"), segredo = p.cookie.split(".")[1];
    assert.ok(!disco.includes(segredo)); assert.ok(!disco.includes(p.codigo.replace("-", "")));
    // e o token local nunca aparece para o aparelho remoto
    const estado = await t.remoto("/api/estado", { cookie: p.cookie });
    assert.ok(!estado.texto.includes(t.s.token));
  } finally { await t.limpar(); }
});

test("papel ver não comanda; comandar manda pedido e responde autorização", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const ver = await t.parear("ver"), cmd = await t.parear("comandar");
    assert.equal((await t.remoto("/api/pedidos", { corpo: { texto: "oi" }, cookie: ver.cookie })).status, 403);
    const r = await t.remoto("/api/pedidos", { corpo: { texto: "#autorizar de longe" }, cookie: cmd.cookie });
    assert.equal(r.status, 201);
    const a = await ate(() => t.s.empresa.pendentes(r.corpo.execucao)[0]);
    assert.equal((await t.remoto("/api/autorizacoes/" + a.id, { corpo: { decisao: "permitir" }, cookie: ver.cookie })).status, 403);
    assert.equal((await t.remoto("/api/autorizacoes/" + a.id, { corpo: { decisao: "permitir" }, cookie: cmd.cookie })).status, 200);
    await ate(() => t.s.empresa.execucoes.get(r.corpo.execucao).estado === "concluida");
    const diario = readFileSync(join(t.dados, "diario.jsonl"), "utf8");
    assert.match(diario, /"por":"apa_[0-9a-f]{12} \(PC do trabalho\)"/, "o diário registra de onde veio");
  } finally { await t.limpar(); }
});

test("rotas internas e de gestão não existem do lado de fora", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const cmd = await t.parear("comandar");
    for (const rota of ["/api/hooks", "/api/interno/autorizacao", "/api/acesso/remoto", "/api/acesso/codigos"]) assert.equal((await t.remoto(rota, { corpo: { ligado: true, papel: "comandar" }, cookie: cmd.cookie })).status, 404, rota);
    assert.equal((await t.remoto("/api/acesso", { cookie: cmd.cookie })).status, 404);
  } finally { await t.limpar(); }
});

test("origem forjada, Host estranho e cookie inventado são recusados", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const cmd = await t.parear("comandar");
    assert.equal((await t.remoto("/api/pedidos", { corpo: { texto: "x" }, cookie: cmd.cookie, origin: "https://site-malicioso.com" })).status, 403);
    assert.equal((await t.remoto("/api/pedidos", { corpo: { texto: "x" }, cookie: cmd.cookie, origin: null })).status, 403);
    assert.equal((await t.remoto("/api/estado", { cookie: cmd.cookie, host: "malicioso.com" })).status, 403);
    const falso = cmd.cookie.replace(/\.[\w-]+$/, "." + "A".repeat(43));
    assert.equal((await t.remoto("/api/estado", { cookie: falso })).status, 401);
    const r = await t.remoto("/", {});
    assert.match(r.cabecalhos["content-security-policy"], /frame-ancestors 'none'/); assert.match(r.cabecalhos["strict-transport-security"], /max-age/);
  } finally { await t.limpar(); }
});

test("5 códigos errados bloqueiam o pareamento até gerar outro no computador principal", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const { corpo: c } = await t.local("/api/acesso/codigos", { papel: "ver" });
    for (let i = 0; i < 5; i++) assert.equal((await t.remoto("/api/parear", { corpo: { codigo: "ZZZZZ-ZZZZ" + i } })).status, 401);
    assert.equal((await t.remoto("/api/parear", { corpo: { codigo: c.codigo } })).status, 429, "nem o código certo vale depois do bloqueio");
    const novo = await t.parear("ver");
    assert.equal(novo.status, 201, "código novo gerado no computador principal destrava");
  } finally { await t.limpar(); }
});

test("código vence; revogar, desligar e sair cortam o acesso na hora", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const { corpo: c } = await t.local("/api/acesso/codigos", { papel: "ver" });
    const codigo = t.s.acesso.codigos.at(-1); codigo.expira = Date.now() - 1;
    assert.equal((await t.remoto("/api/parear", { corpo: { codigo: c.codigo } })).status, 401);

    const a = await t.parear("ver"), b = await t.parear("comandar");
    const id = a.cookie.split("=")[1].split(".")[0];
    assert.equal((await t.local("/api/acesso/aparelhos/" + id + "/revogar", {})).status, 200);
    assert.equal((await t.remoto("/api/estado", { cookie: a.cookie })).status, 401);

    assert.equal((await t.remoto("/api/sair", { corpo: {}, cookie: b.cookie })).status, 200);
    assert.equal((await t.remoto("/api/estado", { cookie: b.cookie })).status, 401);

    const d = await t.parear("ver");
    await t.local("/api/acesso/remoto", { ligado: false });
    assert.equal((await t.remoto("/api/estado", { cookie: d.cookie })).status, 503);
    const lista = (await t.local("/api/acesso")).corpo;
    assert.equal(lista.aparelhos.length, 1); assert.ok(lista.registro.some(r => r.tipo === "remoto_desligado"));
    assert.ok(!JSON.stringify(lista).includes(d.cookie.split(".")[1]), "a lista de aparelhos não expõe segredos");
  } finally { await t.limpar(); }
});

test("aparelho vencido deixa de entrar", async () => {
  const t = await abrir();
  try {
    await t.local("/api/acesso/remoto", { ligado: true });
    const a = await t.parear("ver", { duracao: "1d" });
    t.s.acesso.d.aparelhos[0].expira = Date.now() - 1;
    assert.equal((await t.remoto("/api/estado", { cookie: a.cookie })).status, 401);
  } finally { await t.limpar(); }
});
