#!/usr/bin/env node
// Gancho do Claude Code para sessões abertas no terminal: lê o evento (JSON na entrada padrão) e repassa ao serviço.
// Nunca bloqueia nem altera o Claude Code: se o serviço estiver fechada, sai em silêncio com código 0.
// Execuções iniciadas pela próprio serviço são ignoradas aqui (elas já chegam pelo fluxo do executor).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

if (process.env.AGENTCO_EXECUCAO) process.exit(0);
let bruto = ""; process.stdin.setEncoding("utf8");
process.stdin.on("data", d => { bruto += d; });
process.stdin.on("end", async () => {
  try {
    const cfg = JSON.parse(readFileSync(join(process.env.AGENTCO_DADOS || join(homedir(), ".agent-company"), "conexao.json"), "utf8"));
    const ev = JSON.parse(bruto || "{}");
    // Lista de tarefas: TodoWrite (versões antigas) ou TaskCreate/TaskUpdate (2.1.x). Só vai o necessário: número, título e situação.
    const tarefa = ev.tool_name === "TaskCreate" ? { id: ev.tool_response?.task?.id, titulo: ev.tool_input?.subject, status: "pending" }
      : ev.tool_name === "TaskUpdate" ? { id: ev.tool_input?.taskId, titulo: ev.tool_input?.subject, status: ev.tool_input?.status } : undefined;
    const enxuto = { hook: ev.hook_event_name, sessao: ev.session_id, cwd: ev.cwd, ferramenta: ev.tool_name, todos: ev.tool_name === "TodoWrite" ? ev.tool_input?.todos : undefined, tarefa,
      mensagem: ev.hook_event_name === "Notification" ? String(ev.message || "").slice(0, 300) : undefined, motivo: ev.reason, fonte: ev.source,
      pedido: ev.hook_event_name === "UserPromptSubmit" ? String(ev.prompt || "").slice(0, 140) : undefined,
      agente: typeof ev.agent_type === "string" ? ev.agent_type.slice(0, 40) : undefined,                       // sessão aberta como agente (`claude --agent`) ou evento de dentro de um subagente
      agenteId: typeof ev.agent_id === "string" ? ev.agent_id.slice(0, 60) : undefined,                         // id do subagente (SubagentStart/Stop e ferramentas usadas por ele)
      subagente: (ev.tool_name === "Agent" || ev.tool_name === "Task") && typeof ev.tool_input?.subagent_type === "string" ? ev.tool_input.subagent_type.slice(0, 40) : undefined,
      uso: ev.tool_use_id };
    await fetch(cfg.url + "/api/hooks", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.token }, body: JSON.stringify(enxuto), signal: AbortSignal.timeout(1500) });
  } catch { /* Agent Company fechada ou sem configuração: o Claude Code segue normalmente. */ }
  process.exit(0);
});
