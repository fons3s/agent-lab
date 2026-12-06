// Executor: roda o Claude Code em modo não interativo (`claude -p ... --output-format stream-json`) e traduz cada linha em evento do diário.
// O formato do fluxo é o do Claude Code; o que depende da versão instalada está isolado em `traduzir()` para ajustar quando uma versão nova mudar o formato.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { LEITURA } from "./ambiente/autonomia.mjs";

const LIMITE = /usage limit|limit reached|limite de uso|rate[_ ]limit|5-hour limit|weekly limit/i;

// Ferramentas dos agentes. No modo não interativo (2.1.x) a lista de tarefas (TaskCreate/TaskUpdate/TaskList) só vem quando pedida
// pelo nome, e "default" não se combina com outros nomes: a lista é completa. Ficam de fora as que agendam, notificam ou mexem
// em outras sessões. AGENTCO_FERRAMENTAS troca a lista ("default" volta ao padrão do Claude Code).
export const FERRAMENTAS = "Read,Write,Edit,Bash,NotebookEdit,WebFetch,WebSearch,Skill,ToolSearch,Task,TaskStop,TaskCreate,TaskUpdate,TaskList";

export function liberacaoDe(texto) {
  // O Claude Code costuma informar o fim do limite como "...|<segundos desde 1970>" ou "resets 3pm". Guardamos o que vier, sem inventar.
  const m = /\|(\d{10})\b/.exec(texto || ""); if (m) return Number(m[1]) * 1000;
  const h = /resets?\s+(?:at\s+)?([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)/i.exec(texto || ""); return h ? h[1] : null;
}

// O instalador do Claude Code põe o comando em ~/.local/bin, que nem todo terminal tem no PATH (ex.: WSL aberto por serviço ou tmux).
export function comandoClaude() {
  if (process.env.AGENTCO_CLAUDE) return process.env.AGENTCO_CLAUDE;
  const local = join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return existsSync(local) ? local : "claude";
}

export class Executor {
  constructor({ empresa, claude = comandoClaude(), pasta, dados, url, token, mcp, modoPermissao = "default", autonomia, ferramentas = process.env.AGENTCO_FERRAMENTAS || FERRAMENTAS }) {
    if (autonomia || String(modoPermissao).trim().toLowerCase() === "bypasspermissions") modoPermissao = "default";
    Object.assign(this, { empresa, claude, pasta, dados, url, token, mcp, modoPermissao, autonomia, ferramentas });
    this.processos = new Map();
    mkdirSync(join(dados, "mcp"), { recursive: true }); mkdirSync(pasta, { recursive: true });
  }

  argumentos(x, perfil = null) {
    const cfg = join(this.dados, "mcp", x.id + ".json");
    writeFileSync(cfg, JSON.stringify({ mcpServers: { agentco: { command: process.execPath, args: [this.mcp], env: { AGENTCO_URL: this.url, AGENTCO_TOKEN: this.token, AGENTCO_EXECUCAO: x.id } } } }));
    // O pedido vai pela entrada padrão, não como argumento: evita problema de aspas no Windows e de tamanho de linha de comando.
    // --strict-mcp-config: só o servidor de permissão do serviço. Os conectores da conta claude.ai (Docs etc.) não entram nos agentes.
    const nivel = perfil?.autonomia ?? this.autonomia?.nivel;
    const negadas = this.autonomia?.sempreNegar ?? [];
    const ferramentas = nivel === "observar" ? LEITURA.join(",") : this.ferramentas;
    const a = ["-p", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--mcp-config", cfg, "--permission-prompt-tool", "mcp__agentco__autorizar",
      "--permission-mode", this.modoPermissao, "--tools", ferramentas];
    if (this.autonomia) a.push("--setting-sources", "");
    if (negadas.length) a.push("--disallowedTools", ...negadas);
    // Agente da equipe: a sessão roda como o subagente (mesma definição instalada em ~/.claude/agents), com os comandos
    // pré-aprovados da ficha. Tudo o mais passa pela autorização do serviço.
    if (perfil) {
      const def = join(this.dados, "mcp", x.id + "-agente.json");
      const definicao = nivel === "observar" ? Object.fromEntries(Object.entries(perfil.definicao).map(([nome, agente]) =>
        [nome, { ...agente, tools: agente.tools.filter(ferramenta => LEITURA.includes(ferramenta)) }])) : perfil.definicao;
      writeFileSync(def, JSON.stringify(definicao));
      a.push("--agents", def, "--agent", perfil.especialidade);
      for (const extra of perfil.extras || []) a.push("--add-dir", extra);
      // Com ambiente, nada é liberado aqui: o serviço avalia o comando inteiro e o caminho real.
      const permitidas = this.autonomia ? [] : perfil.pre_aprovadas ?? [];
      if (permitidas.length) a.push("--allowedTools", permitidas.join(","));
    }
    if (x.sessao) a.push("--resume", x.sessao);
    return a;
  }

  iniciar(x, perfil = null) {
    const ctx = { x, perfil, todos: new Map(), tarefas: new Map(), criando: new Map(), resultado: false, stderr: "", cancelado: false };
    let filho;
    // Um script .mjs/.js (ex.: o Claude falso dos testes) roda com o próprio Node.
    const script = /\.(m?js)$/i.test(this.claude), comando = script ? process.execPath : this.claude;
    const shell = !script && process.platform === "win32" && !/\.exe$/i.test(this.claude);
    const args = [...(script ? [this.claude] : []), ...this.argumentos(x, perfil)].map(a => shell && /[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a);
    // O Node que roda o serviço entra no PATH do Claude: assim npm/node existem para os agentes mesmo num terminal sem perfil carregado.
    const PATH = [dirname(process.execPath), join(homedir(), ".local", "bin"), process.env.PATH || ""].join(delimiter);
    try { filho = spawn(comando, args, { cwd: perfil?.pasta || this.pasta, env: { ...process.env, PATH, AGENTCO_EXECUCAO: x.id }, windowsHide: true, shell }); filho.stdin.end(x.texto); }
    catch (erro) { this.fim(ctx, "falha", "Não consegui iniciar o Claude Code: " + erro.message); return; }
    this.processos.set(x.id, { filho, ctx });
    filho.on("error", erro => { if (!ctx.resultado) this.fim(ctx, "falha", erro.code === "ENOENT" ? "Não encontrei o comando do Claude Code (" + this.claude + "). Confira a instalação ou ajuste AGENTCO_CLAUDE." : "O Claude Code não iniciou: " + erro.message); });
    filho.stderr.on("data", d => { ctx.stderr = (ctx.stderr + d).slice(-4000); });
    createInterface({ input: filho.stdout }).on("line", linha => { let m; try { m = JSON.parse(linha); } catch { return; } this.traduzir(ctx, m); });
    filho.on("close", codigo => {
      this.processos.delete(x.id);
      if (ctx.resultado) return;
      if (ctx.cancelado) return this.fim(ctx, "cancelada", "Cancelada por você.");
      const texto = ctx.stderr.trim();
      if (LIMITE.test(texto)) return this.fim(ctx, "limite", "Limite do plano atingido.", { liberacao: liberacaoDe(texto) });
      this.fim(ctx, "falha", texto ? "O Claude Code parou: " + texto.split("\n").slice(-3).join(" ") : "O Claude Code terminou sem resultado (código " + codigo + ").");
    });
  }

  traduzir(ctx, m) {
    const { x } = ctx, r = this.empresa;
    if (m.type === "system" && m.subtype === "init") r.registrar({ tipo: "sessao_iniciada", execucao: x.id, sessao: m.session_id, modelo: m.model, origem: "jogo", cwd: m.cwd });
    if (m.type === "assistant" && m.message?.content) for (const b of m.message.content) {
      if (b.type === "text" && b.text) r.registrar({ tipo: "texto", execucao: x.id, texto: b.text + "\n" });
      if (b.type === "tool_use") {
        r.registrar({ tipo: "ferramenta", execucao: x.id, nome: b.name, chave: x.id + ":tool:" + b.id });
        if (b.name === "TodoWrite" && Array.isArray(b.input?.todos)) this.etapas(ctx, b.input.todos);
        // Subagente chamado dentro da execução: a figura dele aparece como ajudante na estação.
        if ((b.name === "Agent" || b.name === "Task") && typeof b.input?.subagent_type === "string")
          r.registrar({ tipo: "ajudante", execucao: x.id, especialidade: b.input.subagent_type.slice(0, 40), uso: b.id, fase: "inicio", chave: x.id + ":aj:" + b.id + ":inicio" });
        if (b.name === "TaskCreate") ctx.criando.set(b.id, String(b.input?.subject || b.input?.activeForm || "Etapa").slice(0, 160));
        if (b.name === "TaskUpdate" && b.input?.taskId != null) this.tarefa(ctx, String(b.input.taskId), b.input.status, b.input.subject);
      }
    }
    if (m.type === "user" && Array.isArray(m.message?.content)) for (const b of m.message.content)
      if (b.type === "tool_result" && this.empresa.execucoes?.get(x.id)?.ajudantes?.some(a => a.uso === b.tool_use_id))
        r.registrar({ tipo: "ajudante", execucao: x.id, uso: b.tool_use_id, fase: "fim", chave: x.id + ":aj:" + b.tool_use_id + ":fim" });
    // Resposta do TaskCreate: traz o número da tarefa ("tool_use_result.task.id"; na falta, o texto "Task #3 created ...").
    if (m.type === "user" && Array.isArray(m.message?.content)) for (const b of m.message.content) {
      if (b.type !== "tool_result" || !ctx.criando.has(b.tool_use_id)) continue;
      const titulo = ctx.criando.get(b.tool_use_id); ctx.criando.delete(b.tool_use_id);
      const texto = typeof b.content === "string" ? b.content : JSON.stringify(b.content || "");
      const id = m.tool_use_result?.task?.id ?? (/Task #(\w+)/.exec(texto) || [])[1];
      if (id != null) ctx.tarefas.set(String(id), { titulo, status: "pending" });
    }
    if (m.type === "result") {
      ctx.resultado = true;
      const uso = { duracao_ms: m.duration_ms, turnos: m.num_turns, custo_estimado_usd: m.total_cost_usd, tokens: m.usage ? { entrada: m.usage.input_tokens, saida: m.usage.output_tokens, cache: m.usage.cache_read_input_tokens } : null };
      const texto = typeof m.result === "string" ? m.result : "";
      if (m.is_error || m.subtype !== "success") {
        if (LIMITE.test(texto + " " + ctx.stderr)) return this.fim(ctx, "limite", "Limite do plano atingido.", { uso, liberacao: liberacaoDe(texto + " " + ctx.stderr) });
        if (m.subtype === "error_max_turns") return this.fim(ctx, "parcial", "Parou no limite de turnos antes de terminar.", { uso, resposta: texto });
        return this.fim(ctx, "falha", texto || "O Claude Code informou erro (" + m.subtype + ").", { uso });
      }
      this.fim(ctx, "concluida", null, { uso, resposta: texto });
    }
  }

  // Cada item da lista de tarefas que passa a "completed" vira uma etapa, uma única vez.
  etapas(ctx, todos) {
    for (const [i, t] of todos.entries()) {
      const titulo = String(t.content || t.activeForm || "Etapa " + (i + 1)).slice(0, 160), chave = ctx.x.id + ":etapa:" + (t.id || titulo);
      if (t.status === "completed" && ctx.todos.get(chave) !== "completed") this.empresa.registrar({ tipo: "etapa_concluida", execucao: ctx.x.id, chave, titulo });
      ctx.todos.set(chave, t.status);
    }
  }

  // Lista de tarefas nova (TaskCreate/TaskUpdate): cada tarefa que chega a "completed" vira um marco, uma única vez.
  tarefa(ctx, id, status, assunto) {
    const t = ctx.tarefas.get(id) || { titulo: String(assunto || "Etapa " + id).slice(0, 160), status: "pending" };
    if (assunto) t.titulo = String(assunto).slice(0, 160);
    if (status === "completed" && t.status !== "completed") this.empresa.registrar({ tipo: "etapa_concluida", execucao: ctx.x.id, chave: ctx.x.id + ":tarefa:" + id, titulo: t.titulo });
    if (status) t.status = status;
    ctx.tarefas.set(id, t);
  }

  fim(ctx, estado, motivo, extra = {}) {
    if (!this.empresa.ativa(ctx.x.id)) return;
    this.empresa.registrar({ tipo: "execucao_fim", execucao: ctx.x.id, estado, motivo, ...extra });
  }

  cancelar(id) {
    const p = this.processos.get(id); if (!p) return false;
    p.ctx.cancelado = true; p.filho.kill(process.platform === "win32" ? undefined : "SIGTERM");
    setTimeout(() => { if (this.processos.has(id)) p.filho.kill("SIGKILL"); }, 4000);
    return true;
  }
}
