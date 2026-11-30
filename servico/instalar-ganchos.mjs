// Mostra (e, só com --aplicar, instala) os ganchos que deixam o serviço observar sessões abertas no terminal.
// Faz cópia de segurança do settings.json antes de mexer e não apaga ganchos que você já tenha.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GANCHO = join(dirname(fileURLToPath(import.meta.url)), "gancho.mjs");
const comando = '"' + process.execPath + '" "' + GANCHO + '"';
const EVENTOS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SubagentStart", "SubagentStop", "SessionEnd"];
const nosso = { type: "command", command: comando, timeout: 5 };
const trecho = Object.fromEntries(EVENTOS.map(e => [e, [{ ...(e.endsWith("ToolUse") ? { matcher: "*" } : {}), hooks: [nosso] }]]));

const arquivo = join(homedir(), ".claude", "settings.json");
if (!process.argv.includes("--aplicar")) {
  console.log("Trecho para " + arquivo + " (nada foi alterado):\n\n" + JSON.stringify({ hooks: trecho }, null, 2) + "\n\nPara instalar automaticamente, com cópia de segurança: npm run ganchos -- --aplicar");
  process.exit(0);
}
mkdirSync(dirname(arquivo), { recursive: true });
let cfg = {};
if (existsSync(arquivo)) {
  try { cfg = JSON.parse(readFileSync(arquivo, "utf8")); } catch { console.error("Não consegui ler " + arquivo + " (JSON inválido). Nada foi alterado."); process.exit(1); }
  const copia = arquivo + ".antes-da-empresa-" + new Date().toISOString().replace(/[:.]/g, "-");
  copyFileSync(arquivo, copia); console.log("Cópia de segurança: " + copia);
}
cfg.hooks ||= {};
for (const e of EVENTOS) {
  const lista = (cfg.hooks[e] ||= []);
  const jaTem = lista.some(g => (g.hooks || []).some(h => String(h.command || "").includes(GANCHO)));
  if (!jaTem) lista.push(trecho[e][0]);
}
writeFileSync(arquivo, JSON.stringify(cfg, null, 2) + "\n");
console.log("Ganchos do serviço instalados em " + arquivo + ". Abra uma sessão nova do Claude Code no terminal para valer.");

// Skill de missão (a equipe entra sozinha nas tarefas dos seus projetos). Só sobrescreve a cópia que o próprio serviço instalou.
const origem = join(dirname(GANCHO), "..", "claude", "skills", "missao", "SKILL.md");
const destino = join(homedir(), ".claude", "skills", "missao", "SKILL.md");
const marca = "\n<!-- instalado pela agent-company: edite em claude/skills/missao/SKILL.md e rode npm run ganchos -- --aplicar -->\n";
if (existsSync(destino) && !readFileSync(destino, "utf8").includes("instalado pela agent-company")) console.log("Skill " + destino + " já existe e não foi criada pelo serviço; deixei como está.");
else { mkdirSync(dirname(destino), { recursive: true }); writeFileSync(destino, readFileSync(origem, "utf8") + marca); console.log("Skill missao instalada em " + destino + "."); }
