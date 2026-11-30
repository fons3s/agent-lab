// Servidor MCP mínimo (stdio) que o Claude Code chama quando precisa de permissão para uma ferramenta
// (`--permission-prompt-tool mcp__agentco__autorizar`). Ele pergunta ao serviço do serviço e espera você decidir no painel.
// Sem resposta em 10 minutos, nega: nada é liberado por omissão.
import { createInterface } from "node:readline";

const URL_SERVICO = process.env.AGENTCO_URL, TOKEN = process.env.AGENTCO_TOKEN, EXECUCAO = process.env.AGENTCO_EXECUCAO;
const responder = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
const falhar = (id, message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message } }) + "\n");

async function perguntar(args) {
  try {
    const r = await fetch(URL_SERVICO + "/api/interno/autorizacao", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
      body: JSON.stringify({ execucao: EXECUCAO, ferramenta: args.tool_name, entrada: args.input, uso: args.tool_use_id || null }), signal: AbortSignal.timeout(10 * 60 * 1000) });
    const d = await r.json();
    if (d.decisao === "permitir") return { behavior: "allow", updatedInput: args.input };
    return { behavior: "deny", message: d.mensagem || "Negado no serviço." };
  } catch { return { behavior: "deny", message: "O serviço não respondeu a tempo. Por segurança, a ferramenta não foi liberada." }; }
}

createInterface({ input: process.stdin }).on("line", async linha => {
  let m; try { m = JSON.parse(linha); } catch { return; }
  if (m.method === "initialize") return responder(m.id, { protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "agentco", version: "0.1.0" } });
  if (m.method === "tools/list") return responder(m.id, { tools: [{ name: "autorizar", description: "Pede ao usuário, no serviço, permissão para usar uma ferramenta.",
    inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, required: ["tool_name", "input"] } }] });
  if (m.method === "tools/call") {
    if (m.params?.name !== "autorizar") return falhar(m.id, "Ferramenta desconhecida.");
    const decisao = await perguntar(m.params.arguments || {});
    return responder(m.id, { content: [{ type: "text", text: JSON.stringify(decisao) }] });
  }
  if (m.id !== undefined && m.method) falhar(m.id, "Método não suportado.");
});
