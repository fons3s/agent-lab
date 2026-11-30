// Serviço local do serviço: a única fonte da verdade do mundo. Escuta só em 127.0.0.1; o acesso de fora passa pelo portão remoto.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Empresa, FINAIS, novoId } from "./estado.mjs";
import { Executor } from "./executor.mjs";
import { Acesso } from "./acesso.mjs";
import { Agentes } from "./agentes.mjs";
import { metricas } from "./metricas.mjs";

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
const SEM_NOTICIA_MS = 10 * 60 * 1000;

export function criarServico({ porta = 0, portaRemota = 0, enderecoRemoto = process.env.AGENTCO_ENDERECO || null, dados = process.env.AGENTCO_DADOS || join(homedir(), ".agent-company"), estacoes = 2, claude, pasta, modoPermissao, relogio = Date.now, projetos, pastaSubagentes } = {}) {
  mkdirSync(dados, { recursive: true });
  const token = randomBytes(24).toString("base64url");
  const clientes = new Set(), esperas = new Map();
  let agentes = null;
  const estadoPublico = () => ({ ...empresa.publico(), agentes: agentes ? agentes.publico() : [] });
  const empresa = new Empresa({ diario: join(dados, "diario.jsonl"), estacoes, relogio, aoMudar: e => { for (const c of clientes) c.write("event: evento\ndata: " + JSON.stringify({ evento: e, estado: estadoPublico() }) + "\n\n"); } });
  // Núcleo de agentes: cada mudança no cadastro vira um evento no diário (o mundo e a página ficam sabendo).
  agentes = new Agentes({ dados, raiz: RAIZ, projetos, pastaSubagentes, relogio, aoMudar: ev => empresa.registrar(ev) });
  const perfis = new Map(); // execução → perfil do agente (pasta, comandos pré-aprovados, arquivos permitidos)
  let executor = null, url = "";

  // ---------- fila: só começa quando há estação livre, sessão desocupada e o plano não está no limite ----------
  function andarFila() {
    if (!executor || empresa.limite) return;
    for (const id of [...empresa.fila]) {
      const x = empresa.execucoes.get(id), est = empresa.livre();
      if (!est) break;
      if (x.origem !== "jogo" || empresa.sessaoOcupada(x.sessao)) continue;
      let perfil = null;
      if (x.agente && x.agente !== "agt_teste") {
        const a = agentes.get(x.agente);
        const motivo = !a ? "Esse agente não existe mais." : !x.verificacao && a.estado !== "habilitado" ? agentes.nome(a) + " não está habilitado (" + a.estado + ")." : null;
        if (motivo) { empresa.registrar({ tipo: "execucao_fim", execucao: id, estado: "falha", motivo }); continue; }
        try { perfil = agentes.perfil(a, x.aplicativo); } catch (e) { empresa.registrar({ tipo: "execucao_fim", execucao: id, estado: "falha", motivo: e.message }); continue; }
        if (!existsSync(perfil.pasta)) { empresa.registrar({ tipo: "execucao_fim", execucao: id, estado: "falha", motivo: "A pasta " + perfil.pasta + " não existe." }); continue; }
      }
      perfis.set(id, perfil);
      empresa.registrar({ tipo: "estacao_reservada", execucao: id, estacao: est.id });
      executor.iniciar(x, perfil);
    }
  }
  const origemMudou = empresa.aoMudar; empresa.aoMudar = (e, f) => {
    origemMudou(e, f);
    if (e.tipo === "execucao_fim") { perfis.delete(e.execucao); const x = empresa.execucoes.get(e.execucao); if (x?.verificacao) setImmediate(() => agentes.concluirVerificacao(x)); }
    if (e.tipo === "execucao_fim" || e.tipo === "limite_liberado") setImmediate(andarFila);
  };

  // ---------- sessões do terminal (hooks): só observadas, nunca comandadas ----------
  const execTerminal = new Map(); // sessão -> execução observada em andamento
  const tarefasTerminal = new Map();  // execução do terminal → (número da tarefa → título), para nomear o marco quando ela termina
  function hookRecebido(h) {
    if (!h || typeof h.sessao !== "string" || !/^[\w-]{6,80}$/.test(h.sessao)) return { ok: false };
    const s = h.sessao, atual = execTerminal.get(s);
    const sessao = empresa.sessoes.get(s); if (sessao) sessao.ultima = relogio();
    if (h.hook === "SessionStart") { empresa.registrar({ tipo: "sessao_iniciada", sessao: s, origem: "terminal", cwd: h.cwd }); return { ok: true }; }
    if (h.hook === "UserPromptSubmit") {
      if (atual && empresa.ativa(atual)) empresa.registrar({ tipo: "execucao_fim", execucao: atual, estado: "encerrada", motivo: "Começou outro pedido na mesma sessão do terminal." });
      const id = novoId("exe"); execTerminal.set(s, id);
      const doAgente = typeof h.agente === "string" ? agentes.porEspecialidade(h.agente) : null; // sessão aberta com `claude --agent <especialidade>`
      empresa.registrar({ tipo: "pedido", execucao: id, origem: "terminal", sessao: s, texto: h.pedido || "(pedido feito no terminal)", agente: doAgente?.id || "agt_terminal" });
      const est = empresa.livre(); if (est) empresa.registrar({ tipo: "estacao_reservada", execucao: id, estacao: est.id });
      empresa.registrar({ tipo: "sessao_iniciada", execucao: id, sessao: s, origem: "terminal", cwd: h.cwd });
      return { ok: true };
    }
    // Subagente rodando (SubagentStart/Stop e ferramentas usadas por ele): no 2.1 ele roda em segundo plano e costuma terminar
    // DEPOIS do Stop da sessão, então segue valendo mesmo com a resposta principal já encerrada.
    const idSub = typeof h.agenteId === "string" && /^[\w-]{4,60}$/.test(h.agenteId) ? h.agenteId : null;
    if (idSub && atual) {
      const dono = [...empresa.execucoes.values()].find(x => x.sessao === s && x.ajudantes.some(a => a.subagente === idSub))?.id || atual;
      const a = typeof h.agente === "string" ? agentes.porEspecialidade(h.agente) : null;
      if (h.hook === "SubagentStart" || h.hook === "SubagentStop") {
        if (a) empresa.registrar({ tipo: "ajudante", execucao: dono, agente: a.id, especialidade: a.especialidade, subagente: idSub, fase: h.hook === "SubagentStart" ? "inicio" : "fim", chave: dono + ":sa:" + idSub + ":" + h.hook });
        return { ok: true };
      }
      if (!empresa.ativa(dono)) { if (h.hook === "PostToolUse" && a) empresa.registrar({ tipo: "ferramenta", execucao: dono, nome: h.ferramenta || "ferramenta", subagente: idSub }); return { ok: true }; }
    }
    if (!atual || !empresa.ativa(atual)) { if (h.hook === "SessionEnd") empresa.registrar({ tipo: "sessao_fim", sessao: s }); return { ok: true }; }
    // Subagente da equipe chamado dentro da sessão (ferramenta Agent): a figura aparece como "chamado" até o SubagentStart.
    // O fim só vale pela ferramenta quando nenhum SubagentStart se vinculou (versões antigas); senão quem diz é o SubagentStop.
    if ((h.hook === "PreToolUse" || h.hook === "PostToolUse") && typeof h.subagente === "string") {
      const a = agentes.porEspecialidade(h.subagente);
      if (a && /^[\w-]{4,80}$/.test(String(h.uso || ""))) empresa.registrar({ tipo: "ajudante", execucao: atual, agente: a.id, especialidade: a.especialidade, uso: h.uso, fase: h.hook === "PreToolUse" ? "chamado" : "fim", soSemVinculo: h.hook === "PostToolUse", chave: atual + ":aj:" + h.uso + ":" + h.hook });
    }
    if (h.hook === "PreToolUse" || h.hook === "PostToolUse") {
      if (h.hook === "PostToolUse") empresa.registrar({ tipo: "ferramenta", execucao: atual, nome: h.ferramenta || "ferramenta", subagente: idSub || undefined });
      const tf = h.tarefa;
      if (h.hook === "PostToolUse" && tf && tf.id != null && /^[\w-]{1,20}$/.test(String(tf.id))) {
        const nomes = tarefasTerminal.get(atual) || new Map(); tarefasTerminal.set(atual, nomes);
        if (tf.titulo) nomes.set(String(tf.id), String(tf.titulo).slice(0, 160));
        if (tf.status === "completed") empresa.registrar({ tipo: "etapa_concluida", execucao: atual, chave: atual + ":tarefa:" + tf.id, titulo: nomes.get(String(tf.id)) || "Etapa " + tf.id });
      }
      if (h.hook === "PostToolUse" && Array.isArray(h.todos)) for (const [i, t] of h.todos.entries()) if (t?.status === "completed") { const titulo = String(t.content || "Etapa " + (i + 1)).slice(0, 160); empresa.registrar({ tipo: "etapa_concluida", execucao: atual, chave: atual + ":etapa:" + (t.id || titulo), titulo }); }
    }
    if (h.hook === "Notification") empresa.registrar({ tipo: "atencao", execucao: atual, texto: h.mensagem || "O Claude Code está esperando você no terminal." });
    if (h.hook === "Stop") empresa.registrar({ tipo: "execucao_fim", execucao: atual, estado: "encerrada", motivo: "O terminal encerrou a resposta. Pelo terminal não dá para confirmar se deu certo; confira lá." });
    if (h.hook === "SessionEnd") { if (empresa.ativa(atual)) empresa.registrar({ tipo: "execucao_fim", execucao: atual, estado: "encerrada", motivo: "Sessão do terminal fechada." }); empresa.registrar({ tipo: "sessao_fim", sessao: s }); }
    return { ok: true };
  }
  // Sem notícia do terminal por muito tempo: o personagem não fica preso, mostra incerteza.
  const vigia = setInterval(() => { const agora = relogio(); for (const x of empresa.execucoes.values()) if (x.origem === "terminal" && !FINAIS.has(x.estado) && !x.incerto && agora - (empresa.sessoes.get(x.sessao)?.ultima || x.criada) > SEM_NOTICIA_MS) empresa.registrar({ tipo: "incerto", execucao: x.id }); }, 30_000);

  // ---------- HTTP ----------
  // Dois portões: o local (127.0.0.1, token do terminal, tudo liberado) e o remoto (só para o Tailscale Funnel,
  // só aparelhos pareados, com papéis). Os dois escutam apenas em 127.0.0.1; quem chega ao remoto passou pelo HTTPS do Funnel.
  const acesso = new Acesso({ arquivo: join(dados, "aparelhos.json"), relogio });
  const tokenOk = valor => { const a = Buffer.from(String(valor || "")), b = Buffer.from(token); return a.length === b.length && timingSafeEqual(a, b); };
  const json = (res, status, corpo, cab = {}) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cab }); res.end(JSON.stringify(corpo)); };
  const corpo = req => new Promise((ok, erro) => { let d = ""; req.on("data", c => { d += c; if (d.length > 200_000) { erro(new Error("grande")); req.destroy(); } }); req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch { erro(new Error("json")); } }); });
  const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
  const arquivoWeb = (res, pathname) => {
    const caminho = normalize(join(RAIZ, "web", ({ "/": "mundo.html", "/painel": "painel.html" })[pathname] || pathname));
    if (!caminho.startsWith(join(RAIZ, "web")) || !existsSync(caminho)) { res.writeHead(404); return res.end("Não encontrado"); }
    res.writeHead(200, { "Content-Type": TIPOS[extname(caminho)] || "application/octet-stream", "Content-Security-Policy": CSP, "Cache-Control": "no-cache" });
    res.end(readFileSync(caminho));
  };
  function eventos(req, res, aparelho) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write("event: estado\ndata: " + JSON.stringify(estadoPublico()) + "\n\n"); clientes.add(res); res.aparelho = aparelho?.id || null;
    const pulso = setInterval(() => { if (aparelho && (aparelho.revogado || aparelho.expira < relogio() || !acesso.d.remoto)) return res.end(); res.write(": pulso\n\n"); }, 15_000);
    res.on("close", () => { clearInterval(pulso); clientes.delete(res); });
  }
  acesso.aoRevogar = id => { for (const c of clientes) if (c.aparelho === id) c.end(); };
  const fecharRemotos = () => { for (const c of clientes) if (c.aparelho) c.end(); };

  // Comandos que mexem no mundo. `por` fica no diário: dá para saber de onde veio cada pedido e cada autorização.
  async function comando(req, res, u, por) {
    if (u.pathname === "/api/pedidos" && req.method === "POST") {
      const b = await corpo(req), texto = typeof b.texto === "string" ? b.texto.trim() : "";
      if (!texto || texto.length > 8000) return json(res, 400, { erro: "Escreva o pedido (até 8.000 caracteres)." });
      let sessao = null;
      if (b.sessao) { const s = empresa.sessoes.get(b.sessao); if (!s) return json(res, 404, { erro: "Sessão não encontrada." }); if (!s.controlada) return json(res, 409, { erro: "Essa sessão é do terminal: o serviço só acompanha, não envia mensagens para ela." }); sessao = s.id; }
      // Para quem: o personagem de teste (pasta de teste) ou um agente habilitado (na pasta do aplicativo dele).
      let agente = "agt_teste", aplicativo = null;
      const anterior = sessao ? [...empresa.execucoes.values()].find(e => e.sessao === sessao && e.origem === "jogo") : null;
      if (anterior) { agente = anterior.agente; aplicativo = anterior.aplicativo || null; } // continuar a conversa: mesmo agente, mesma pasta
      else if (b.agente && b.agente !== "agt_teste") {
        const a = agentes.get(b.agente); if (!a) return json(res, 404, { erro: "Agente não encontrado." });
        if (a.estado !== "habilitado") return json(res, 409, { erro: agentes.nome(a) + " ainda não está habilitado. Rode a verificação antes." });
        agente = a.id; aplicativo = typeof b.aplicativo === "string" && b.aplicativo ? b.aplicativo : agentes.ficha(a).perfil?.aplicativo;
        try { if (!existsSync(agentes.pasta(aplicativo))) return json(res, 409, { erro: "A pasta do aplicativo " + aplicativo + " não existe." }); } catch (e) { return json(res, 400, { erro: e.message }); }
      }
      const id = novoId("exe");
      empresa.registrar({ tipo: "pedido", execucao: id, pedido: novoId("req"), texto, sessao, origem: "jogo", agente, aplicativo, por });
      andarFila();
      return json(res, 201, { execucao: id, estado: empresa.execucoes.get(id).estado });
    }
    const cancelar = /^\/api\/execucoes\/(exe_[0-9a-f]{10})\/cancelar$/.exec(u.pathname);
    if (cancelar && req.method === "POST") {
      const x = empresa.execucoes.get(cancelar[1]); if (!x || FINAIS.has(x.estado)) return json(res, 409, { erro: "Essa execução já terminou." });
      if (x.origem !== "jogo") return json(res, 409, { erro: "Execuções do terminal são canceladas lá no terminal." });
      if (x.estado === "na_fila") empresa.registrar({ tipo: "execucao_fim", execucao: x.id, estado: "cancelada", motivo: "Cancelada antes de começar.", por }); else executor.cancelar(x.id);
      return json(res, 202, { ok: true });
    }
    const resposta = /^\/api\/autorizacoes\/(aut_[0-9a-f]{10})$/.exec(u.pathname);
    if (resposta && req.method === "POST") {
      const b = await corpo(req), a = empresa.autorizacoes.get(resposta[1]);
      if (!a || a.estado !== "pendente") return json(res, 409, { erro: "Esse pedido de autorização não está mais pendente." });
      if (!["permitir", "negar"].includes(b.decisao)) return json(res, 400, { erro: "Escolha permitir ou negar." });
      empresa.registrar({ tipo: "autorizacao_respondida", execucao: a.execucao, autorizacao: a.id, decisao: b.decisao === "permitir" ? "permitida" : "negada", por });
      esperas.get(a.id)?.({ decisao: b.decisao }); esperas.delete(a.id);
      return json(res, 200, { ok: true });
    }
    // ---------- equipe ----------
    const ag = /^\/api\/agentes\/(agt_[0-9a-f]{10})\/(nome|verificar|pausar)$/.exec(u.pathname);
    if (ag && req.method === "POST") {
      const b = await corpo(req);
      try {
        if (ag[2] === "nome") return json(res, 200, agentes.renomear(ag[1], b.padrao === true ? null : b.nome));
        if (ag[2] === "pausar") return json(res, 200, agentes.pausar(ag[1], b.pausado === true));
        const a = agentes.podeVerificar(ag[1]), id = novoId("exe"), app = agentes.ficha(a).verificacao.aplicativo;
        empresa.registrar({ tipo: "pedido", execucao: id, pedido: novoId("req"), texto: agentes.pedidoDeVerificacao(a), origem: "jogo", agente: a.id, aplicativo: app, verificacao: true, por });
        agentes.iniciarVerificacao(a, id); andarFila();
        return json(res, 201, { execucao: id });
      } catch (e) { return json(res, 409, { erro: e.message }); }
    }
    if (u.pathname === "/api/limite/liberar" && req.method === "POST") { if (empresa.limite) empresa.registrar({ tipo: "limite_liberado", por }); return json(res, 200, { ok: true }); }
    return null;
  }

  // ---------- portão local ----------
  const servidor = createServer(async (req, res) => {
    const u = new URL(req.url, "http://local");
    // Só o próprio computador: confere o endereço de origem e o cabeçalho Host (protege contra páginas de outros sites).
    if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) || !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || "")) return json(res, 403, { erro: "Acesso só pelo próprio computador." });
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Referrer-Policy", "no-referrer"); res.setHeader("X-Frame-Options", "DENY");
    if (req.method === "GET" && !u.pathname.startsWith("/api/")) return arquivoWeb(res, u.pathname);
    const autorizado = tokenOk((req.headers.authorization || "").replace(/^Bearer /, "")) || (u.pathname === "/api/eventos" && tokenOk(u.searchParams.get("token")));
    if (!autorizado) return json(res, 401, { erro: "Token inválido. Abra o endereço completo mostrado no terminal." });
    if (req.method === "POST" && req.headers["content-type"]?.split(";")[0] !== "application/json") return json(res, 415, { erro: "Use JSON." });
    try {
      if (u.pathname === "/api/eu" && req.method === "GET") return json(res, 200, { local: true, papel: "dono" });
      if (u.pathname === "/api/estado" && req.method === "GET") return json(res, 200, estadoPublico());
      if (u.pathname === "/api/metricas" && req.method === "GET") return json(res, 200, metricas(empresa, agentes, relogio()));
      if (u.pathname === "/api/eventos" && req.method === "GET") return eventos(req, res, null);
      if (await comando(req, res, u, "principal") !== null) return;
      if (u.pathname === "/api/interno/autorizacao" && req.method === "POST") {
        const b = await corpo(req); if (!empresa.ativa(b.execucao)) return json(res, 200, { decisao: "negar", mensagem: "Execução encerrada." });
        const negar = agentes.negarAntes(perfis.get(b.execucao), String(b.ferramenta || ""), b.entrada);
        if (negar) {
          const aut = novoId("aut");
          empresa.registrar({ tipo: "autorizacao_pedida", execucao: b.execucao, autorizacao: aut, ferramenta: String(b.ferramenta || "?").slice(0, 80), entrada: JSON.stringify(b.entrada ?? {}).slice(0, 2000) });
          empresa.registrar({ tipo: "autorizacao_respondida", execucao: b.execucao, autorizacao: aut, decisao: "negada", por: "regra da ficha", motivo: negar });
          return json(res, 200, { decisao: "negar", mensagem: negar });
        }
        const id = novoId("aut");
        const espera = new Promise(ok => esperas.set(id, ok));
        empresa.registrar({ tipo: "autorizacao_pedida", execucao: b.execucao, autorizacao: id, ferramenta: String(b.ferramenta || "?").slice(0, 80), entrada: JSON.stringify(b.entrada ?? {}).slice(0, 2000) });
        res.on("close", () => { if (esperas.has(id)) { esperas.delete(id); empresa.registrar({ tipo: "autorizacao_respondida", execucao: b.execucao, autorizacao: id, decisao: "expirada" }); } });
        return json(res, 200, await espera);
      }
      if (u.pathname === "/api/hooks" && req.method === "POST") return json(res, 200, hookRecebido(await corpo(req)));
      // Gestão do acesso remoto: só existe no portão local.
      if (u.pathname === "/api/acesso" && req.method === "GET") return json(res, 200, { ...acesso.publico(), portaRemota: portaRemotaReal });
      if (u.pathname === "/api/acesso/remoto" && req.method === "POST") { const b = await corpo(req); acesso.ligar(b.ligado === true); if (!acesso.d.remoto) fecharRemotos(); return json(res, 200, acesso.publico()); }
      if (u.pathname === "/api/acesso/codigos" && req.method === "POST") { const b = await corpo(req); if (!acesso.d.remoto) return json(res, 409, { erro: "Ligue o acesso remoto antes." }); try { return json(res, 201, acesso.novoCodigo(b)); } catch (e) { return json(res, 400, { erro: e.message }); } }
      const ap = /^\/api\/acesso\/aparelhos\/(apa_[0-9a-f]{12})\/(revogar|papel)$/.exec(u.pathname);
      if (ap && req.method === "POST") { const b = await corpo(req); const ok = ap[2] === "revogar" ? acesso.revogar(ap[1]) : acesso.mudarPapel(ap[1], b.papel); return json(res, ok ? 200 : 404, ok ? acesso.publico() : { erro: "Aparelho não encontrado." }); }
      return json(res, 404, { erro: "Rota não existe." });
    } catch (erro) { return json(res, 400, { erro: erro.message === "grande" ? "Pedido grande demais." : "Corpo inválido." }); }
  });

  // ---------- portão remoto (atrás do Tailscale Funnel) ----------
  const COOKIE = "__Host-agentco";
  const hostRemotoOk = h => !!h && (enderecoRemoto ? h === enderecoRemoto : /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(h));
  const falhas = new Map(); // origem -> { n, desde }: freia quem insiste com credencial errada
  const origemDe = req => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "desconhecida";
  const freado = o => { const f = falhas.get(o); return f && relogio() - f.desde < 10 * 60e3 && f.n >= 30; };
  const falhou = o => { const f = falhas.get(o); if (!f || relogio() - f.desde > 10 * 60e3) falhas.set(o, { n: 1, desde: relogio() }); else f.n++; if (falhas.size > 5000) falhas.clear(); };
  const lerCookie = req => { for (const p of String(req.headers.cookie || "").split(/;\s*/)) { const i = p.indexOf("="); if (p.slice(0, i) === COOKIE) return p.slice(i + 1); } return null; };
  const cookie = (valor, maxAge) => COOKIE + "=" + valor + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + maxAge;

  const remoto = createServer(async (req, res) => {
    // O Funnel normalmente repassa o Host público; se a versão instalada trocar por 127.0.0.1, vale o X-Forwarded-Host.
    const bruto = String(req.headers.host || "").toLowerCase(), xfh = String(req.headers["x-forwarded-host"] || "").toLowerCase();
    const host = hostRemotoOk(bruto) ? bruto : /^(127\.0\.0\.1|localhost):\d+$/.test(bruto) && hostRemotoOk(xfh) ? xfh : null;
    const u = new URL(req.url, "http://remoto"), origem = origemDe(req);
    if (!host) return json(res, 403, { erro: "Endereço não reconhecido." });
    res.setHeader("Strict-Transport-Security", "max-age=31536000"); res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer"); res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.method === "GET" && !u.pathname.startsWith("/api/")) return arquivoWeb(res, u.pathname);
    if (!acesso.d.remoto) return json(res, 503, { erro: "O acesso remoto está desligado no computador principal." });
    if (freado(origem)) return json(res, 429, { erro: "Muitas tentativas. Espere alguns minutos." });
    if (req.method === "POST") {
      // Contra requisições forjadas por outros sites: além do cookie SameSite=Strict, a origem tem de ser este endereço.
      if (req.headers.origin !== "https://" + host) return json(res, 403, { erro: "Origem não permitida." });
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") return json(res, 415, { erro: "Use JSON." });
    }
    try {
      if (u.pathname === "/api/parear" && req.method === "POST") {
        const b = await corpo(req), r = acesso.parear(b.codigo, b.nome, origem);
        if (r.erro) { falhou(origem); return json(res, r.status, { erro: r.erro }); }
        return json(res, 201, { nome: r.aparelho.nome, papel: r.aparelho.papel, expira: r.aparelho.expira }, { "Set-Cookie": cookie(r.credencial, r.maxAge) });
      }
      const aparelho = acesso.autenticar(lerCookie(req), origem);
      if (!aparelho) { if (lerCookie(req)) falhou(origem); return json(res, 401, { erro: "Este navegador não está pareado.", pareado: false }, lerCookie(req) ? { "Set-Cookie": cookie("", 0) } : {}); }
      if (u.pathname === "/api/eu" && req.method === "GET") return json(res, 200, { local: false, nome: aparelho.nome, papel: aparelho.papel, expira: aparelho.expira });
      if (u.pathname === "/api/sair" && req.method === "POST") { acesso.revogar(aparelho.id, "saiu_pelo_aparelho"); return json(res, 200, { ok: true }, { "Set-Cookie": cookie("", 0) }); }
      if (u.pathname === "/api/estado" && req.method === "GET") return json(res, 200, estadoPublico());
      if (u.pathname === "/api/metricas" && req.method === "GET") return json(res, 200, metricas(empresa, agentes, relogio()));
      if (u.pathname === "/api/eventos" && req.method === "GET") return eventos(req, res, aparelho);
      if (req.method === "POST" && aparelho.papel !== "comandar") return json(res, 403, { erro: "Este aparelho só pode ver. Para comandar, mude o papel dele no computador principal." });
      if (await comando(req, res, u, aparelho.id + " (" + aparelho.nome + ")") !== null) return;
      return json(res, 404, { erro: "Rota não existe." });
    } catch (erro) { return json(res, 400, { erro: erro.message === "grande" ? "Pedido grande demais." : "Corpo inválido." }); }
  });

  let portaRemotaReal = null;
  return new Promise(ok => servidor.listen(porta, "127.0.0.1", () => remoto.listen(portaRemota, "127.0.0.1", () => {
    url = "http://127.0.0.1:" + servidor.address().port; portaRemotaReal = remoto.address().port;
    executor = new Executor({ empresa, claude, pasta: pasta || join(dados, "area-de-teste"), dados, url, token, mcp: join(RAIZ, "servico", "mcp-permissao.mjs"), modoPermissao });
    writeFileSync(join(dados, "conexao.json"), JSON.stringify({ url, token }), { mode: 0o600 });
    andarFila();
    ok({ url, token, portaRemota: portaRemotaReal, acesso, empresa, executor, servidor, remoto, hookRecebido, fechar: () => new Promise(f => { clearInterval(vigia); for (const c of clientes) c.end(); for (const id of executor.processos.keys()) executor.cancelar(id); remoto.close(); servidor.close(f); }) });
  })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const porta = Number(process.env.AGENTCO_PORTA || 7700);
  const falso = process.argv.includes("--falso") ? join(RAIZ, "tests", "falso-claude.mjs") : undefined;
  const s = await criarServico({ porta, portaRemota: Number(process.env.AGENTCO_PORTA_REMOTA || porta + 1), claude: falso, estacoes: Number(process.env.AGENTCO_ESTACOES || 2), pasta: process.env.AGENTCO_PASTA, modoPermissao: process.env.AGENTCO_PERMISSAO || "default" });
  console.log("Agent Company (" + (falso ? "Claude FALSO, só para ensaio" : "conexão real com o Claude Code") + ")\nAbra no navegador deste computador:\n  " + s.url + "/#token=" + s.token + "\nAcesso remoto (Tailscale Funnel): porta " + s.portaRemota + " · comando: tailscale funnel --bg " + s.portaRemota + " · " + (s.acesso.d.remoto ? "LIGADO" : "desligado (ligue na página)") + "\nClaude Code usado: " + s.executor.claude + "\nPasta onde o Claude Code trabalha nos testes: " + s.executor.pasta + "\nPara fechar: Ctrl + C");
  process.on("SIGINT", async () => { await s.fechar(); process.exit(0); });
}
