// Testes da etapa 1 com o Claude falso: rodam em qualquer máquina, sem plano e sem internet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { criarServico } from "../servico/servidor.mjs";

const FALSO = join(dirname(fileURLToPath(import.meta.url)), "falso-claude.mjs");
const pausa = ms => new Promise(r => setTimeout(r, ms));

async function abrir(opcoes = {}) {
  const dados = opcoes.dados || mkdtempSync(join(tmpdir(), "empresa-"));
  const s = await criarServico({ dados, claude: FALSO, estacoes: 2, ...opcoes });
  const api = async (caminho, corpo, metodo) => {
    const r = await fetch(s.url + caminho, { method: metodo || (corpo ? "POST" : "GET"), headers: { Authorization: "Bearer " + s.token, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, corpo: await r.json() };
  };
  return { ...s, dados, api, limpar: async () => { await s.fechar(); if (!opcoes.dados) rmSync(dados, { recursive: true, force: true }); } };
}
async function ate(condicao, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { const v = condicao(); if (v) return v; await pausa(25); } throw new Error("tempo esgotado"); }
const exe = (s, id) => s.empresa.execucoes.get(id);

test("sem token não entra; Host estranho é recusado", async () => {
  const s = await abrir();
  try {
    assert.equal((await fetch(s.url + "/api/estado")).status, 401);
    assert.equal((await fetch(s.url + "/api/estado", { headers: { Authorization: "Bearer errado" } })).status, 401);
    const porta = new URL(s.url).port;
    const { request } = await import("node:http");
    const status = await new Promise(ok => request({ host: "127.0.0.1", port: porta, path: "/api/estado", headers: { Host: "malicioso.com", Authorization: "Bearer " + s.token } }, r => ok(r.statusCode)).end());
    assert.equal(status, 403);
  } finally { await s.limpar(); }
});

test("pedido → resposta real do processo, com sessão e uso", async () => {
  const s = await abrir();
  try {
    const { status, corpo } = await s.api("/api/pedidos", { texto: "olá, figura de teste" });
    assert.equal(status, 201);
    const x = await ate(() => exe(s, corpo.execucao).estado === "concluida" && exe(s, corpo.execucao));
    assert.match(x.resposta, /Resposta para: olá, figura de teste/);
    assert.ok(x.sessao); assert.equal(x.marcos, 0); assert.equal(x.uso.turnos, 2);
    assert.equal(s.empresa.livre().id, "est_1", "estação devolvida no fim");
  } finally { await s.limpar(); }
});

test("dois pedidos ao mesmo tempo não misturam respostas", async () => {
  const s = await abrir();
  try {
    const a = (await s.api("/api/pedidos", { texto: "pedido A" })).corpo.execucao, b = (await s.api("/api/pedidos", { texto: "pedido B" })).corpo.execucao;
    await ate(() => exe(s, a).estado === "concluida" && exe(s, b).estado === "concluida");
    assert.match(exe(s, a).resposta, /pedido A/); assert.doesNotMatch(exe(s, a).resposta, /pedido B/);
    assert.match(exe(s, b).resposta, /pedido B/); assert.notEqual(exe(s, a).estacao, exe(s, b).estacao);
  } finally { await s.limpar(); }
});

test("cada etapa concluída vira exatamente um marco", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#etapas faça em passos" })).corpo.execucao;
    const x = await ate(() => exe(s, id).estado === "concluida" && exe(s, id));
    assert.equal(x.marcos, 2); assert.deepEqual(x.etapas.map(e => e.titulo), ["Ler o pedido", "Responder"]);
  } finally { await s.limpar(); }
});

test("falha não gera marco e explica o motivo", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#falha" })).corpo.execucao;
    const x = await ate(() => exe(s, id).estado === "falha" && exe(s, id));
    assert.equal(x.marcos, 0); assert.match(x.erro, /quebrou de propósito/);
  } finally { await s.limpar(); }
});

test("limite do plano congela a fila até liberar", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#limite" })).corpo.execucao;
    await ate(() => exe(s, id).estado === "limite");
    assert.equal(s.empresa.limite.ate, 1900000000 * 1000);
    const espera = (await s.api("/api/pedidos", { texto: "depois do limite" })).corpo.execucao;
    await pausa(300); assert.equal(exe(s, espera).estado, "na_fila");
    await s.api("/api/limite/liberar", {});
    await ate(() => exe(s, espera).estado === "concluida");
  } finally { await s.limpar(); }
});

test("limite de turnos vira parcial", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#turnos" })).corpo.execucao;
    await ate(() => exe(s, id).estado === "parcial");
  } finally { await s.limpar(); }
});

test("autorização passa pelo painel: permitir e negar", async () => {
  const s = await abrir();
  try {
    for (const decisao of ["permitir", "negar"]) {
      const id = (await s.api("/api/pedidos", { texto: "#autorizar rode um comando" })).corpo.execucao;
      const a = await ate(() => s.empresa.pendentes(id)[0]);
      assert.equal(exe(s, id).estado, "aguardando_autorizacao"); assert.equal(a.ferramenta, "Bash");
      assert.equal((await s.api("/api/autorizacoes/" + a.id, { decisao })).status, 200);
      const x = await ate(() => exe(s, id).estado === "concluida" && exe(s, id));
      assert.match(x.resposta, decisao === "permitir" ? /Permitido/ : /Negado/);
    }
  } finally { await s.limpar(); }
});

test("cancelar encerra o processo e devolve a estação", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#lento" })).corpo.execucao;
    await ate(() => exe(s, id).estado === "executando");
    assert.equal((await s.api("/api/execucoes/" + id + "/cancelar", {})).status, 202);
    await ate(() => exe(s, id).estado === "cancelada");
    assert.equal(s.empresa.estacoes.every(e => !e.execucao), true);
  } finally { await s.limpar(); }
});

test("continuação na mesma sessão espera a anterior terminar", async () => {
  const s = await abrir();
  try {
    const a = (await s.api("/api/pedidos", { texto: "primeira" })).corpo.execucao;
    const sessao = await ate(() => exe(s, a).estado === "concluida" && exe(s, a).sessao);
    const b = (await s.api("/api/pedidos", { texto: "#etapas segunda", sessao })).corpo.execucao;
    const c = (await s.api("/api/pedidos", { texto: "terceira", sessao })).corpo.execucao;
    await ate(() => exe(s, b).estado !== "na_fila");
    assert.equal(exe(s, c).estado, "na_fila");
    await ate(() => exe(s, c).estado === "concluida");
    assert.equal(exe(s, b).sessao, sessao); assert.equal(exe(s, c).sessao, sessao);
  } finally { await s.limpar(); }
});

test("sessões do terminal chegam pelos ganchos e só são observadas", async () => {
  const s = await abrir();
  try {
    const ok = h => s.api("/api/hooks", h);
    await ok({ hook: "SessionStart", sessao: "terminal-123", cwd: "/x" });
    await ok({ hook: "UserPromptSubmit", sessao: "terminal-123", pedido: "conserte o teste" });
    await ok({ hook: "PostToolUse", sessao: "terminal-123", ferramenta: "TodoWrite", todos: [{ content: "Achar o erro", status: "completed" }] });
    await ok({ hook: "PostToolUse", sessao: "terminal-123", ferramenta: "TodoWrite", todos: [{ content: "Achar o erro", status: "completed" }] });
    const x = [...s.empresa.execucoes.values()].find(e => e.origem === "terminal");
    assert.equal(x.marcos, 1); assert.equal(x.texto, "conserte o teste");
    const r = await s.api("/api/pedidos", { texto: "mande algo", sessao: "terminal-123" });
    assert.equal(r.status, 409, "o serviço não comanda sessões do terminal");
    await ok({ hook: "Stop", sessao: "terminal-123" });
    assert.equal(x.estado, "encerrada");
    assert.equal((await s.api("/api/hooks", { hook: "Stop", sessao: "../../etc" })).corpo.ok, false);
  } finally { await s.limpar(); }
});

test("reiniciar o serviço marca execução em andamento como interrompida", async () => {
  const dados = mkdtempSync(join(tmpdir(), "empresa-"));
  try {
    const s1 = await abrir({ dados });
    const id = (await s1.api("/api/pedidos", { texto: "#lento" })).corpo.execucao;
    await ate(() => exe(s1, id).estado === "executando");
    s1.empresa.fechada = true; // a partir daqui o serviço "morreu": nada mais é registrado
    for (const [, p] of s1.executor.processos) p.filho.kill("SIGKILL");
    s1.executor.processos.clear(); s1.servidor.close(); // simula queda sem fechar direito
    const s2 = await abrir({ dados });
    try {
      assert.equal(exe(s2, id).estado, "interrompida"); assert.equal(exe(s2, id).marcos, 0);
    } finally { await s2.fechar(); await s1.fechar(); }
  } finally { rmSync(dados, { recursive: true, force: true }); }
});

test("lista de tarefas do Claude Code 2.1 (TaskCreate/TaskUpdate) vira um marco por tarefa", async () => {
  const s = await abrir();
  try {
    const id = (await s.api("/api/pedidos", { texto: "#tarefas faça em passos" })).corpo.execucao;
    const x = await ate(() => exe(s, id).estado === "concluida" && exe(s, id));
    assert.equal(x.marcos, 2); assert.deepEqual(x.etapas.map(e => e.titulo), ["Inventar um nome", "Revisar o texto"]);
  } finally { await s.limpar(); }
});

test("o Claude Code é chamado com a lista de tarefas ligada e sem os conectores da conta", async () => {
  const { Executor, FERRAMENTAS } = await import("../servico/executor.mjs");
  const dados = mkdtempSync(join(tmpdir(), "empresa-"));
  try {
    const e = new Executor({ empresa: {}, claude: "claude", pasta: join(dados, "p"), dados, url: "http://x", token: "t", mcp: "m.mjs" });
    const a = e.argumentos({ id: "exe_0000000001" });
    assert.ok(a.includes("--strict-mcp-config"));
    const ferramentas = a[a.indexOf("--tools") + 1].split(",");
    for (const f of ["TaskCreate", "TaskUpdate", "TaskList", "Read", "Edit", "Bash"]) assert.ok(ferramentas.includes(f), f);
    for (const f of ["CronCreate", "RemoteTrigger", "PushNotification", "SendMessage", "TodoWrite"]) assert.ok(!ferramentas.includes(f), f);
    assert.equal(a[a.indexOf("--tools") + 1], FERRAMENTAS);
  } finally { rmSync(dados, { recursive: true, force: true }); }
});

test("terminal com a lista de tarefas nova: TaskCreate dá o nome, TaskUpdate completed vira marco uma vez", async () => {
  const s = await abrir();
  try {
    const ok = h => s.api("/api/hooks", h);
    await ok({ hook: "UserPromptSubmit", sessao: "terminal-456", pedido: "arrume o build" });
    await ok({ hook: "PostToolUse", sessao: "terminal-456", ferramenta: "TaskCreate", tarefa: { id: "1", titulo: "Ler o erro", status: "pending" } });
    await ok({ hook: "PostToolUse", sessao: "terminal-456", ferramenta: "TaskUpdate", tarefa: { id: "1", status: "in_progress" } });
    await ok({ hook: "PostToolUse", sessao: "terminal-456", ferramenta: "TaskUpdate", tarefa: { id: "1", status: "completed" } });
    await ok({ hook: "PostToolUse", sessao: "terminal-456", ferramenta: "TaskUpdate", tarefa: { id: "1", status: "completed" } });
    await ok({ hook: "PostToolUse", sessao: "terminal-456", ferramenta: "TaskUpdate", tarefa: { id: "../x", status: "completed" } });
    const x = [...s.empresa.execucoes.values()].find(e => e.sessao === "terminal-456");
    assert.equal(x.marcos, 1); assert.deepEqual(x.etapas.map(e => e.titulo), ["Ler o erro"]);
  } finally { await s.limpar(); }
});
