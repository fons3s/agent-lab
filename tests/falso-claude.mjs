#!/usr/bin/env node
// Imitação do `claude -p --output-format stream-json` para testar o serviço sem gastar o plano.
// O cenário vem de uma palavra no pedido: #falha, #limite, #etapas, #tarefas, #autorizar, #lento, #turnos. Sem palavra: sucesso simples.
// #tarefas imita o formato real do Claude Code 2.1.x (TaskCreate/TaskUpdate), capturado no PC de casa em 13/11/2026.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const args = process.argv.slice(2), arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const sessao = arg("--resume") || randomUUID();
const diga = m => process.stdout.write(JSON.stringify(m) + "\n");
const espera = ms => new Promise(r => setTimeout(r, ms));
const texto = t => diga({ type: "assistant", session_id: sessao, message: { content: [{ type: "text", text: t }] } });
const todo = lista => diga({ type: "assistant", session_id: sessao, message: { content: [{ type: "tool_use", id: "t_" + randomUUID().slice(0, 8), name: "TodoWrite", input: { todos: lista } }] } });
const fim = (extra = {}) => diga({ type: "result", subtype: "success", is_error: false, session_id: sessao, duration_ms: 1200, num_turns: 2, total_cost_usd: 0, usage: { input_tokens: 10, output_tokens: 20 }, result: "ok", ...extra });

async function autorizar(ferramenta, entrada) {
  const cfg = JSON.parse(readFileSync(arg("--mcp-config"), "utf8")).mcpServers.agentco;
  const mcp = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ["pipe", "pipe", "inherit"] });
  const linhas = createInterface({ input: mcp.stdout }), respostas = new Map();
  linhas.on("line", l => { const m = JSON.parse(l); respostas.get(m.id)?.(m); });
  const chamar = (id, method, params) => new Promise(ok => { respostas.set(id, ok); mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  await chamar(1, "initialize", { protocolVersion: "2025-06-18" });
  const r = await chamar(2, "tools/call", { name: "autorizar", arguments: { tool_name: ferramenta, input: entrada, tool_use_id: "u1" } });
  mcp.kill();
  return JSON.parse(r.result.content[0].text);
}

let pedido = ""; process.stdin.setEncoding("utf8");
for await (const d of process.stdin) pedido += d;
// Para os testes conferirem com que argumentos e em que pasta o Claude foi chamado.
if (process.env.AGENTCO_FALSO_ARGS) { const { appendFileSync } = await import("node:fs"); appendFileSync(process.env.AGENTCO_FALSO_ARGS, JSON.stringify({ args, cwd: process.cwd(), pedido: pedido.slice(0, 200) }) + "\n"); }
process.on("SIGTERM", () => process.exit(143));

diga({ type: "system", subtype: "init", session_id: sessao, model: "falso-1", cwd: process.cwd(), tools: ["Bash", "TodoWrite"] });
if (/#limite/.test(pedido)) { diga({ type: "result", subtype: "error_during_execution", is_error: true, session_id: sessao, result: "Claude AI usage limit reached|1900000000" }); process.exit(1); }
if (/#falha/.test(pedido)) { process.stderr.write("Error: algo quebrou de propósito\n"); process.exit(2); }
if (/#turnos/.test(pedido)) { texto("Comecei..."); fim({ subtype: "error_max_turns", is_error: true, result: "" }); process.exit(0); }
if (/#lento/.test(pedido)) { texto("Trabalhando devagar..."); await espera(60_000); }
if (/#etapas/.test(pedido)) {
  todo([{ content: "Ler o pedido", status: "in_progress" }, { content: "Responder", status: "pending" }]);
  todo([{ content: "Ler o pedido", status: "completed" }, { content: "Responder", status: "in_progress" }]);
  todo([{ content: "Ler o pedido", status: "completed" }, { content: "Responder", status: "in_progress" }]); // repetição: não pode virar marco novo
  todo([{ content: "Ler o pedido", status: "completed" }, { content: "Responder", status: "completed" }]);
}
if (/#tarefas/.test(pedido)) {
  const uso = (name, input) => { const id = "toolu_" + randomUUID().slice(0, 8); diga({ type: "assistant", session_id: sessao, message: { content: [{ type: "tool_use", id, name, input }] } }); return id; };
  const volta = (id, content, tool_use_result) => diga({ type: "user", session_id: sessao, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] }, tool_use_result });
  for (const [n, s] of [["1", "Inventar um nome"], ["2", "Revisar o texto"]]) volta(uso("TaskCreate", { subject: s, activeForm: s + "ndo" }), `Task #${n} created successfully: ${s}`, { task: { id: n, subject: s } });
  for (const n of ["1", "2"]) {
    volta(uso("TaskUpdate", { taskId: n, status: "in_progress" }), `Updated task #${n} status`, { success: true });
    volta(uso("TaskUpdate", { taskId: n, status: "completed" }), `Updated task #${n} status`, { success: true });
  }
  volta(uso("TaskUpdate", { taskId: "1", status: "completed" }), "Updated task #1 status", { success: true }); // repetição: não pode virar marco novo
}
let nota = "";
const escrever = /#escrever:(\S+)/.exec(pedido);
if (escrever) { const d = await autorizar("Write", { file_path: escrever[1], content: "oi" }); nota = d.behavior === "allow" ? "Escrevi " + escrever[1] + ". " : "Negado: " + d.message + " "; texto(nota); }
// Tarefa de verificação: a resposta vem do teste (variável AGENTCO_FALSO_VERIFICACAO).
if (/Tarefa de verificação do Agent Company/.test(pedido)) { const r = process.env.AGENTCO_FALSO_VERIFICACAO ?? ""; texto(r); fim({ result: r }); process.exit(0); }
if (/#autorizar/.test(pedido)) {
  const d = await autorizar("Bash", { command: "echo oi" });
  nota = d.behavior === "allow" ? "Permitido: rodei echo oi. " : "Negado: " + d.message + " ";
  texto(nota);
}
texto("Resposta para: " + pedido.trim().slice(0, 80));
fim({ result: nota + "Resposta para: " + pedido.trim().slice(0, 80) });
