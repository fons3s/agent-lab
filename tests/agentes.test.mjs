// Testes do núcleo de agentes com o Claude falso: fichas, nomes, verificação, habilitação, subagente, escrita e ganchos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { criarServico } from "../servico/servidor.mjs";
import { casa, validarFicha, validarNome, avaliar } from "../servico/agentes.mjs";

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
const FALSO = join(RAIZ, "tests", "falso-claude.mjs");
const EQUIPE = JSON.parse(readFileSync(join(RAIZ, "equipe", "equipe.json"), "utf8"));
const pausa = ms => new Promise(r => setTimeout(r, ms));
async function ate(condicao, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { const v = condicao(); if (v) return v; await pausa(25); } throw new Error("tempo esgotado"); }

async function abrir(antes = {}) {
  const base = antes.base || mkdtempSync(join(tmpdir(), "empresa-ag-"));
  const dados = join(base, "dados"), projetos = join(base, "projetos"), sub = join(base, "agents"), args = join(base, "args.jsonl");
  for (const app of ["app-demo"]) mkdirSync(join(projetos, app, "tests"), { recursive: true });
  process.env.AGENTCO_FALSO_ARGS = args;
  const s = await criarServico({ dados, claude: FALSO, estacoes: 2, projetos, pastaSubagentes: sub });
  const api = async (caminho, corpo) => { const r = await fetch(s.url + caminho, { method: corpo ? "POST" : "GET", headers: { Authorization: "Bearer " + s.token, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, corpo: await r.json() }; };
  const agente = async esp => (await api("/api/estado")).corpo.agentes.find(a => a.especialidade === esp);
  const chamadas = () => existsSync(args) ? readFileSync(args, "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l)) : [];
  return { ...s, base, projetos, sub, api, agente, chamadas, limpar: async () => { await s.fechar(); if (!antes.base) rmSync(base, { recursive: true, force: true }); } };
}
async function verificar(s, esp, resposta) {
  process.env.AGENTCO_FALSO_VERIFICACAO = resposta;
  const a = await s.agente(esp), r = await s.api("/api/agentes/" + a.id + "/verificar", {});
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  await ate(() => { const x = s.empresa.execucoes.get(r.corpo.execucao); return x && ["concluida", "falha"].includes(x.estado); });
  await ate(async () => true); await pausa(60);
  return s.agente(esp);
}

test("as 8 fichas da equipe passam na validação e cobrem os 10 itens", () => {
  assert.equal(EQUIPE.agentes.length, 8);
  for (const f of EQUIPE.agentes) {
    assert.deepEqual(validarFicha(f, EQUIPE.ferramentas_conhecidas), [], f.especialidade);
    for (const k of ["objetivo", "responsabilidades", "fora_do_escopo", "gatilhos", "entrada_necessaria", "ferramentas", "entregas_e_conclusao", "dependencias", "quando_pedir_ajuda", "personagem"]) assert.ok(f[k], f.especialidade + " sem " + k);
    assert.ok(existsSync(join(RAIZ, "equipe", f.especialidade + ".md")), "instruções de " + f.especialidade);
  }
});

test("a validação recusa ficha incoerente ou perigosa", () => {
  const ok = structuredClone(EQUIPE.agentes[1]), K = EQUIPE.ferramentas_conhecidas;
  const com = mudar => { const f = structuredClone(ok); mudar(f); return validarFicha(f, K).join(" | "); };
  assert.match(com(f => { f.ferramentas.disponiveis = [...K]; }), /faz tudo/);
  assert.match(com(f => { f.ferramentas.disponiveis = ["Read", "Bash"]; }), /nenhuma ferramenta de escrita/);
  assert.match(com(f => { f.ferramentas.escrita = ["**"]; }), /repositório inteiro/);
  assert.match(com(f => { f.ferramentas.pre_aprovadas.push("Bash(git push:*)"); }), /perigoso/);
  assert.match(com(f => { f.ferramentas.disponiveis.push("WebFetch"); }), /rede desligada/);
  assert.match(com(f => { f.verificacao.criterio.contem = []; }), /sem critério/);
  assert.match(com(f => { f.ferramentas.disponiveis.push("Voar"); }), /desconhecida/);
});

test("arquivos permitidos: ** e exclusões com !", () => {
  const p = EQUIPE.agentes.find(f => f.especialidade === "backend-dados").ferramentas.escrita;
  assert.ok(casa("src/estoque.mjs", p)); assert.ok(casa("tests/estoque.test.mjs", p));
  assert.ok(!casa("src/integracoes.mjs", p)); assert.ok(!casa("prompts/resumo.md", p)); assert.ok(!casa("web/index.html", p));
  assert.ok(casa("README.md", ["*.md"])); assert.ok(!casa("docs/a.md", ["*.md"]));
});

test("nomes: regras, histórico e volta ao padrão; ids não mudam", async () => {
  const s = await abrir();
  try {
    const lupa = await s.agente("testes");
    assert.equal(lupa.nome, "Lente"); assert.match(lupa.id, /^agt_/); assert.match(lupa.figura, /^fig_/);
    for (const [nome, erro] of [["prisma", /já usa/], ["", /1 a 24/], ["a".repeat(25), /1 a 24/], ["Lente!", /letras/]]) {
      const r = await s.api("/api/agentes/" + lupa.id + "/nome", { nome }); assert.equal(r.status, 409); assert.match(r.corpo.erro, erro, nome);
    }
    const r = await s.api("/api/agentes/" + lupa.id + "/nome", { nome: "Olhão" });
    assert.equal(r.corpo.nome, "Olhão"); assert.equal(r.corpo.id, lupa.id); assert.equal(r.corpo.figura, lupa.figura); assert.equal(r.corpo.nomes.at(-1).nome, "Lente");
    assert.equal((await s.api("/api/agentes/" + lupa.id + "/nome", { padrao: true })).corpo.nome, "Lente");
  } finally { await s.limpar(); }
});

test("ids permanentes sobrevivem ao reinício", async () => {
  const s = await abrir({ base: mkdtempSync(join(tmpdir(), "empresa-ag-")) });
  const antes = (await s.api("/api/estado")).corpo.agentes.map(a => a.id + a.figura).sort();
  await s.fechar();
  const s2 = await abrir({ base: s.base });
  try { assert.deepEqual((await s2.api("/api/estado")).corpo.agentes.map(a => a.id + a.figura).sort(), antes); }
  finally { await s2.limpar(); rmSync(s.base, { recursive: true, force: true }); }
});

test("verificação aprovada habilita e instala o subagente; reprovada volta a rascunho com o motivo", async () => {
  const s = await abrir();
  try {
    let a = await verificar(s, "backend-dados", "As consultas usam o cache da função lembrar.");
    assert.equal(a.estado, "habilitado"); assert.equal(a.ultima_verificacao.resultado, "aprovada");
    const arquivo = join(s.sub, "backend-dados.md"), md = readFileSync(arquivo, "utf8");
    assert.match(md, /^---\nname: backend-dados\n/); assert.match(md, /tools: Read, Edit, Write, Bash, TaskCreate, TaskUpdate, TaskList/);
    assert.match(md, /Você é Prisma/); assert.ok(md.includes(a.id) && md.includes(a.figura));
    // a verificação rodou como o agente, na pasta do aplicativo, com os comandos pré-aprovados
    const c = s.chamadas().at(-1);
    assert.equal(c.cwd, join(s.projetos, "app-demo"));
    assert.equal(c.args[c.args.indexOf("--agent") + 1], "backend-dados"); assert.ok(c.args.includes("--agents"));
    assert.match(c.args[c.args.indexOf("--allowedTools") + 1], /Bash\(npm test:\*\)/);
    // renomear um habilitado reescreve só o apelido no arquivo
    await s.api("/api/agentes/" + a.id + "/nome", { nome: "Martelo" });
    assert.match(readFileSync(arquivo, "utf8"), /Você é Martelo/);
    a = await verificar(s, "interface", "Não encontrei nada.");
    assert.equal(a.estado, "rascunho"); assert.match(a.motivo, /não trouxe: estilo.css/); assert.ok(!existsSync(join(s.sub, "interface.md")));
  } finally { await s.limpar(); }
});

test("só agente habilitado recebe pedido; o pedido roda na pasta do aplicativo dele", async () => {
  const s = await abrir();
  try {
    const lupa = await s.agente("testes");
    assert.equal((await s.api("/api/pedidos", { texto: "rode os testes", agente: lupa.id })).status, 409);
    await verificar(s, "testes", "6 testes passaram, 0 falharam.");
    const r = await s.api("/api/pedidos", { texto: "rode os testes", agente: lupa.id });
    assert.equal(r.status, 201);
    const x = await ate(() => { const e = s.empresa.execucoes.get(r.corpo.execucao); return e.estado === "concluida" && e; });
    assert.equal(x.agente, lupa.id); assert.equal(x.aplicativo, "app-demo");
    assert.equal(s.chamadas().at(-1).cwd, join(s.projetos, "app-demo"));
  } finally { await s.limpar(); }
});

test("escrita fora dos arquivos da ficha é negada na hora; dentro, pergunta a você", async () => {
  const s = await abrir();
  try {
    const lupa = await s.agente("testes");
    await verificar(s, "testes", "6 testes");
    const fora = await s.api("/api/pedidos", { texto: "#escrever:dist/app.js", agente: lupa.id });
    const x = await ate(() => { const e = s.empresa.execucoes.get(fora.corpo.execucao); return e.estado === "concluida" && e; });
    assert.match(x.resposta, /Negado: Lente não pode alterar dist\/app.js/); assert.equal(x.negadas.length, 1);
    const fugir = await s.api("/api/pedidos", { texto: "#escrever:../outro/x.txt", agente: lupa.id });
    assert.match((await ate(() => { const e = s.empresa.execucoes.get(fugir.corpo.execucao); return e.estado === "concluida" && e; })).resposta, /só escreve dentro de app-demo/);
    const dentro = await s.api("/api/pedidos", { texto: "#escrever:tests/novo.test.mjs", agente: lupa.id });
    const aut = await ate(() => (s.empresa.publico().autorizacoes || []).find(a => a.execucao === dentro.corpo.execucao));
    assert.equal(aut.ferramenta, "Write");
    await s.api("/api/autorizacoes/" + aut.id, { decisao: "permitir" });
    assert.match((await ate(() => { const e = s.empresa.execucoes.get(dentro.corpo.execucao); return e.estado === "concluida" && e; })).resposta, /Escrevi tests\/novo.test.mjs/);
  } finally { await s.limpar(); }
});

test("pausar tira o subagente; retomar devolve; arquivo de outra origem não é sobrescrito", async () => {
  const s = await abrir();
  try {
    const t = await verificar(s, "seguranca", "Marcadores: EMAIL e TELEFONE.");
    assert.equal(t.estado, "habilitado");
    assert.equal((await s.api("/api/agentes/" + t.id + "/pausar", { pausado: true })).corpo.estado, "pausado"); assert.ok(!existsSync(join(s.sub, "seguranca.md")));
    assert.equal((await s.api("/api/pedidos", { texto: "revise", agente: t.id })).status, 409);
    assert.equal((await s.api("/api/agentes/" + t.id + "/pausar", { pausado: false })).corpo.estado, "habilitado"); assert.ok(existsSync(join(s.sub, "seguranca.md")));
    mkdirSync(s.sub, { recursive: true }); writeFileSync(join(s.sub, "integracoes.md"), "---\nname: integracoes\n---\nmeu agente\n");
    const v = await verificar(s, "integracoes", "A URL vem de DEMO_API_URL.");
    assert.equal(v.estado, "rascunho"); assert.match(v.motivo, /não foi criado pelo serviço/); assert.equal(readFileSync(join(s.sub, "integracoes.md"), "utf8"), "---\nname: integracoes\n---\nmeu agente\n");
  } finally { await s.limpar(); }
});

test("terminal: sessão aberta como agente e subagente chamado aparecem com o mesmo personagem", async () => {
  const s = await abrir();
  try {
    const lupa = await s.agente("testes"), tranca = await s.agente("seguranca");
    const ok = h => s.api("/api/hooks", h);
    await ok({ hook: "UserPromptSubmit", sessao: "sessao-lente-1", pedido: "rode a suíte", agente: "testes" });
    await ok({ hook: "PreToolUse", sessao: "sessao-lente-1", ferramenta: "Agent", subagente: "seguranca", uso: "toolu_abc123" });
    await ok({ hook: "PostToolUse", sessao: "sessao-lente-1", ferramenta: "Agent", subagente: "seguranca", uso: "toolu_abc123" });
    const x = [...s.empresa.execucoes.values()].find(e => e.sessao === "sessao-lente-1");
    assert.equal(x.agente, lupa.id);
    assert.deepEqual(x.ajudantes.map(a => [a.agente, a.fase]), [[tranca.id, "fim"]]);
  } finally { await s.limpar(); }
});

test("terminal: subagente em segundo plano segue trabalhando depois do Stop e termina pelo SubagentStop", async () => {
  const s = await abrir();
  try {
    const tranca = await s.agente("seguranca");
    const ok = h => s.api("/api/hooks", h), S = "sessao-bg-1";
    await ok({ hook: "UserPromptSubmit", sessao: S, pedido: "revise a rede" });
    await ok({ hook: "PreToolUse", sessao: S, ferramenta: "Agent", subagente: "seguranca", uso: "toolu_bg1" });
    await ok({ hook: "SubagentStart", sessao: S, agente: "seguranca", agenteId: "a1b2c3d4e5" });
    await ok({ hook: "PostToolUse", sessao: S, ferramenta: "Agent", subagente: "seguranca", uso: "toolu_bg1" }); // volta na hora: segundo plano
    await ok({ hook: "Stop", sessao: S });
    const x = [...s.empresa.execucoes.values()].find(e => e.sessao === S);
    assert.equal(x.estado, "encerrada");
    assert.deepEqual(x.ajudantes.map(a => [a.agente, a.fase, a.subagente]), [[tranca.id, "inicio", "a1b2c3d4e5"]]);
    await ok({ hook: "PostToolUse", sessao: S, ferramenta: "Bash", agente: "seguranca", agenteId: "a1b2c3d4e5" });
    assert.equal(x.ajudantes[0].ferramentas, 1); assert.equal(x.ajudantes[0].ultimaFerramenta, "Bash");
    await ok({ hook: "SubagentStop", sessao: S, agente: "seguranca", agenteId: "a1b2c3d4e5" });
    assert.equal(x.ajudantes[0].fase, "fim");
    // Um novo pedido na sessão não rouba o subagente antigo, e subagente de fora da equipe é ignorado.
    await ok({ hook: "UserPromptSubmit", sessao: S, pedido: "outro" });
    await ok({ hook: "SubagentStart", sessao: S, agente: "Explore", agenteId: "zzzz1111" });
    const y = [...s.empresa.execucoes.values()].find(e => e.sessao === S && e.id !== x.id);
    assert.equal(y.ajudantes.length, 0);
  } finally { await s.limpar(); }
});

test("critério: execução que não concluiu não aprova", () => {
  assert.deepEqual(avaliar({ contem: ["x"] }, { estado: "concluida", resposta: "tem X" }), [true, null]);
  assert.match(avaliar({ contem: ["x"] }, { estado: "falha", erro: "caiu" }, )[1], /falha/);
  assert.deepEqual(validarNome("Ágata", ["agata"])[1], "Outro agente já usa esse nome.");
});

test("nome reservado pelo tema é recusado", async () => {
  process.env.AGENTCO_NOMES_RESERVADOS = "Reservado, Outro Nome";
  const { validarNome: v } = await import("../servico/agentes.mjs?reservados");
  assert.match(v("reservado", [])[1], /reservado no tema/); assert.equal(v("Livre", [])[1], null);
  delete process.env.AGENTCO_NOMES_RESERVADOS;
});
