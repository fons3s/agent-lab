import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Agentes, validarFicha } from "../servico/agentes.mjs";
import { decidir } from "../servico/ambiente/autonomia.mjs";
import { carregarAmbiente } from "../servico/ambiente/carregar.mjs";
import { aplicar } from "../servico/ambiente/gerar.mjs";
import { Executor } from "../servico/executor.mjs";
import { criarServico } from "../servico/servidor.mjs";

const raiz = fileURLToPath(new URL("../", import.meta.url));
const modelo = (tipo = "software") => JSON.parse(readFileSync(join(raiz, "modelos", "usos", tipo + ".json")));
function temporaria(t) {
  const pasta = mkdtempSync(join(tmpdir(), "ambiente-motor-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

const ficha = { ferramentas: { escrita: ["src/**", "!src/privado/**"], pre_aprovadas: ["Bash(npm test:*)"], rede: false } };
const pastaFicha = join(tmpdir(), "projeto");
const casos = [
  ["Read", { file_path: "src/index.js" }],
  ["Write", { file_path: "src/index.js" }],
  ["Bash", { command: "npm test -- --watch" }],
  ["Bash", { command: "git status" }]
];
const tabela = {
  observar: ["permitir", "negar", "negar", "negar"],
  perguntar: ["permitir", "perguntar", "permitir", "perguntar"],
  equilibrado: ["permitir", "permitir", "permitir", "perguntar"],
  autonomo: ["permitir", "permitir", "permitir", "negar"]
};

for (const [nivel, esperadas] of Object.entries(tabela)) {
  test("autonomia " + nivel + " segue as quatro colunas do contrato", () => {
    for (const [i, [ferramenta, entrada]] of casos.entries()) {
      const resultado = decidir({ nivel, ferramenta, entrada, ficha, pasta: pastaFicha });
      assert.equal(resultado.decisao, esperadas[i]);
      assert.ok(resultado.motivo);
    }
    const fora = ["docs/leia.md", "src/privado/index.js", "../fora.txt", "src/../src/index.js"];
    if (process.platform !== "win32") fora.push("src\\arquivo.js");
    for (const file_path of fora) {
      assert.equal(decidir({ nivel, ferramenta: "Edit", entrada: { file_path }, ficha, pasta: pastaFicha }).decisao, "negar");
    }
  });
}

test("Bash composto nunca corresponde à pré-aprovação", () => {
  for (const sufixo of [" && echo ok", "; echo ok", " | cat", " \$(echo ok)", " \`echo ok\`", "\necho ok", " > saida", " < entrada"]) {
    const entrada = { command: "npm test" + sufixo };
    assert.equal(decidir({ nivel: "equilibrado", ferramenta: "Bash", ficha, entrada }).decisao, "perguntar");
    assert.equal(decidir({ nivel: "autonomo", ferramenta: "Bash", ficha, entrada }).decisao, "negar");
  }
  assert.equal(decidir({ nivel: "perguntar", ferramenta: "Bash", ficha, entrada: { command: "npm testar" } }).decisao, "perguntar");
});

test("recusas permanentes prevalecem e a ficha pode reduzir o nível efetivo", () => {
  assert.equal(decidir({ nivel: "autonomo", ferramenta: "Read", sempreNegar: ["Read"] }).decisao, "negar");
  for (const command of ["npm test", "echo ok && npm   test", 'npm "test" -- arquivo']) {
    assert.equal(decidir({ nivel: "equilibrado", ferramenta: "Bash", ficha, entrada: { command }, sempreNegar: ["Bash(npm test:*)"] }).decisao, "negar");
  }
  const entrada = { notebook_path: "src/analise.ipynb" };
  assert.equal(decidir({ nivel: "autonomo", ferramenta: "NotebookEdit", entrada, ficha: { ...ficha, perfil: { autonomia: "perguntar" } }, pasta: pastaFicha }).decisao, "perguntar");
  assert.equal(decidir({ nivel: "perguntar", ferramenta: "NotebookEdit", entrada, ficha: { ...ficha, perfil: { autonomia: "autonomo" } }, pasta: pastaFicha }).decisao, "perguntar");
});

test("ambiente ausente mantém o padrão e ambiente inválido aborta antes de iniciar", t => {
  const pasta = temporaria(t), dados = join(pasta, "dados");
  assert.equal(carregarAmbiente(pasta), null);
  const sub = join(pasta, "subagentes");
  const agentes = new Agentes({ dados, raiz, ambiente: null, pastaSubagentes: sub });
  assert.ok(agentes.porEspecialidade("interface"));
  writeFileSync(join(pasta, "ambiente.json"), "{");
  const destino = join(pasta, "outros-dados");
  assert.throws(() => criarServico({ ambiente: pasta, dados: destino }), /Ambiente inválido.*npm run ambiente -- validar/);
  assert.ok(!existsSync(destino));
  writeFileSync(join(pasta, "ambiente.json"), "{}");
  assert.throws(() => carregarAmbiente(pasta), /Campos inválidos/);
});

test("os cinco modelos geram três ou quatro fichas válidas e carregam sua equipe e Markdown", t => {
  const pasta = temporaria(t);
  for (const tipo of ["software", "conteudo", "pesquisa", "operacao", "outro"]) {
    const spec = modelo(tipo), destino = join(pasta, tipo);
    aplicar(spec, destino);
    const ambiente = carregarAmbiente(destino);
    const equipe = new Agentes({ dados: join(destino, "dados"), raiz, ambiente, pastaSubagentes: join(destino, "subagentes") });
    assert.ok([3, 4].includes(equipe.lista().length));
    assert.deepEqual(equipe.lista().map(a => a.especialidade), spec.agentes.map(a => a.id));
    assert.equal(ambiente.projetos, join(homedir(), "projetos"));
    for (const agente of equipe.lista()) {
      const ficha = equipe.ficha(agente);
      assert.deepEqual(validarFicha(ficha, equipe.conhecidas), []);
      assert.equal(ficha.perfil.autonomia, "perguntar");
      assert.ok(equipe.definicao(agente).prompt.includes("## Caminhos de escrita"));
    }
  }
});

test("executor elimina liberações antecipadas de Bash e bloqueia as recusas no CLI", t => {
  const dados = temporaria(t);
  const perfil = { especialidade: "teste", definicao: { teste: { tools: ["Read", "Bash"] } }, pre_aprovadas: ["Read", "Bash(npm test:*)"] };
  const base = { dados, pasta: dados, modoPermissao: "bypassPermissions" };
  for (const nivel of ["observar", "perguntar"]) {
    const executor = new Executor({ ...base, autonomia: { nivel: "equilibrado", sempreNegar: ["Read", "Bash(npm test:*)"] } });
    const args = executor.argumentos({ id: "teste" }, { ...perfil, autonomia: nivel });
    assert.equal(args[args.indexOf("--permission-mode") + 1], "default");
    assert.deepEqual(args.slice(args.indexOf("--disallowedTools") + 1, args.indexOf("--agents")), ["Read", "Bash(npm test:*)"]);
    assert.ok(!args.includes("--allowedTools"));
    if (nivel === "observar") assert.equal(args[args.indexOf("--tools") + 1], "Read,Glob,Grep");
  }
  const legado = new Executor(base).argumentos({ id: "legado" }, perfil);
  assert.equal(legado[legado.indexOf("--permission-mode") + 1], "default");
  assert.ok(legado.includes("--allowedTools"));
});

// O despacho HTTP é exercitado com requisições em memória.
function requisitar(servidor, url, { headers = {}, corpo } = {}) {
  const req = Object.assign(new EventEmitter(), { url, method: corpo ? "POST" : "GET",
    socket: { remoteAddress: "127.0.0.1" }, headers: { host: "127.0.0.1:7700", "content-type": "application/json", ...headers } });
  return new Promise((ok, falhar) => {
    const res = Object.assign(new EventEmitter(), {
      setHeader() {},
      writeHead(status, cabecalhos) { Object.assign(this, { status, cabecalhos }); },
      end(dados) { ok({ status: this.status, cabecalhos: this.cabecalhos, dados: String(dados ?? "") }); }
    });
    const [despachar] = servidor.listeners("request");
    Promise.resolve(despachar(req, res)).catch(falhar);
    if (corpo) setImmediate(() => { req.emit("data", JSON.stringify(corpo)); req.emit("end"); });
  });
}

test("serviço usa estações e equipe do ambiente e publica apenas apresentação autenticada", async t => {
  const pasta = temporaria(t), destino = join(pasta, "ambiente"), dados = join(pasta, "dados");
  const spec = modelo();
  spec.uso.projetos = join(pasta, "projetos");
  spec.aparencia.referencias = [{ tipo: "texto", valor: "referência interna de teste", observar: "contraste" }];
  spec.telas = { inicio: "painel", ativas: ["painel"], blocos: ["desempenho", "autorizacoes"] };
  spec.autonomia = { nivel: "equilibrado", execucoesParalelas: 3, sempreNegar: ["Bash(git push:*)"] };
  mkdirSync(join(spec.uso.projetos, spec.agentes[0].projeto), { recursive: true });
  aplicar(spec, destino);
  t.mock.method(Server.prototype, "listen", function (_porta, _host, pronto) { pronto(); return this; });
  t.mock.method(Server.prototype, "address", () => ({ port: 7700 }));
  t.mock.method(Server.prototype, "close", function (fechar) { fechar?.(); return this; });
  t.mock.method(Executor.prototype, "iniciar", () => {});
  const s = await criarServico({ ambiente: destino, dados, pastaSubagentes: join(pasta, "subagentes") });
  t.after(() => s.fechar());
  const headers = { authorization: "Bearer " + s.token };
  const local = (url, corpo) => requisitar(s.servidor, url, { headers, corpo });
  assert.equal((await requisitar(s.servidor, "/api/ambiente")).status, 401);
  const publico = await local("/api/ambiente");
  assert.equal(publico.status, 200);
  const config = JSON.parse(publico.dados);
  assert.deepEqual(Object.keys(config), ["nome", "icone", "tema", "telas", "autonomia"]);
  assert.deepEqual(config.telas, spec.telas);
  assert.deepEqual(config.autonomia, { nivel: "equilibrado" });
  assert.equal(config.tema.cores.marco, spec.aparencia.cores.destaque);
  for (const privado of [spec.uso.projetos, spec.aparencia.referencias[0].valor, spec.autonomia.sempreNegar[0]]) {
    assert.ok(!publico.dados.includes(privado));
  }
  assert.match((await local("/")).dados, /data-tela="painel"/);
  for (const rota of ["/mundo", "/mundo.html"]) assert.equal((await local(rota)).cabecalhos.Location, "/");

  const estado = JSON.parse((await local("/api/estado")).dados);
  assert.equal(estado.estacoes.length, 3);
  assert.deepEqual(estado.agentes.map(a => a.especialidade), spec.agentes.map(a => a.id));
  const verificacao = await local("/api/agentes/" + estado.agentes[0].id + "/verificar", {});
  assert.equal(verificacao.status, 201);
  const { execucao } = JSON.parse(verificacao.dados);
  const autorizar = async (ferramenta, entrada) => JSON.parse((await local("/api/interno/autorizacao", { execucao, ferramenta, entrada })).dados);
  assert.equal((await autorizar("Read", { file_path: "web/index.html" })).decisao, "permitir");
  assert.equal((await autorizar("Write", { file_path: "web/index.html" })).decisao, "negar");
  assert.equal((await autorizar("Bash", { command: "git push" })).decisao, "negar");
});

test("leitura fora do projeto segue a regra do resto, inclusive por link, busca e padrão", () => {
  const ficha = { ferramentas: { disponiveis: ["Read"], escrita: [], pre_aprovadas: ["Read"], rede: false } };
  const real = alvo => alvo === "/casa/app/atalho" ? "/casa/.ssh/id" : alvo;
  const ler = (nivel, ferramenta, entrada) => decidir({ nivel, ferramenta, entrada, ficha, pasta: "/casa/app", real }).decisao;
  for (const [ferramenta, entrada] of [["Read", { file_path: "/casa/.ssh/id" }], ["Read", { file_path: "../outro/a" }], ["Read", { file_path: "~/.ssh/id" }], ["Read", { file_path: "atalho" }],
    ["Grep", { pattern: "x", path: "/casa" }], ["Glob", { pattern: "/casa/**" }], ["Glob", { pattern: "../**" }]]) {
    assert.deepEqual(["observar", "perguntar", "equilibrado", "autonomo"].map(n => ler(n, ferramenta, entrada)), ["negar", "perguntar", "perguntar", "negar"], JSON.stringify(entrada));
  }
  for (const entrada of [{ file_path: "src/a.js" }, { file_path: "/casa/app/..nome" }]) assert.equal(ler("observar", "Read", entrada), "permitir");
  assert.equal(ler("observar", "Grep", { pattern: "x" }), "permitir");
});
