import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  statSync, symlinkSync, writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { validarFicha } from "../servico/agentes.mjs";
import { executarCli } from "../servico/ambiente/cli.mjs";
import { aplicar, planejar } from "../servico/ambiente/gerar.mjs";
import { validarSpec } from "../servico/ambiente/spec.mjs";
import { TEMA } from "../web/tema.js";

const tipos = ["software", "conteudo", "pesquisa", "operacao", "outro"];
const modeloCompleto = tipo => JSON.parse(readFileSync(new URL("../modelos/usos/" + tipo + ".json", import.meta.url)));
const modelo = (tipo = "software") => { const spec = modeloCompleto(tipo); spec.agentes.length = 1; return spec; };
const lerJson = caminho => JSON.parse(readFileSync(caminho));
const sha256 = dados => createHash("sha256").update(dados).digest("hex");

function temporaria(t) {
  const pasta = mkdtempSync(join(tmpdir(), "ambiente-teste-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

test("os cinco modelos validam e geram fichas aceitas pelo serviço", t => {
  const pasta = temporaria(t);
  for (const tipo of tipos) {
    const spec = modelo(tipo);
    assert.equal(spec.uso.tipo, tipo);
    assert.deepEqual(validarSpec(spec), { erros: [], spec });
    const destino = join(pasta, tipo);
    aplicar(spec, destino);
    const equipe = lerJson(join(destino, "equipe/equipe.json"));
    const agente = spec.agentes[0];
    const ficha = equipe.agentes[0];
    assert.deepEqual(validarFicha(ficha, equipe.ferramentas_conhecidas), []);
    assert.deepEqual(ficha.responsabilidades, agente.faz);
    assert.deepEqual(ficha.fora_do_escopo, agente.naoFaz);
    assert.deepEqual(ficha.ferramentas.escrita, agente.escrita);
    assert.equal(ficha.perfil.aplicativo, agente.projeto);
    const md = readFileSync(join(destino, "equipe", agente.id + ".md"), "utf8");
    for (const texto of [...agente.faz, ...agente.naoFaz, ...agente.escrita]) assert.ok(md.includes(texto));
  }
});

test("normaliza o spec sem alterar a entrada e acumula erros com caminhos", () => {
  const spec = modelo();
  spec.aparencia.cores.destaque = " #ABCDEF ";
  spec.agentes[0].nome = " Interface ";
  const resultado = validarSpec(spec);
  assert.deepEqual(resultado.erros, []);
  assert.equal(resultado.spec.aparencia.cores.destaque, "#abcdef");
  assert.equal(resultado.spec.agentes[0].nome, "Interface");
  assert.equal(spec.aparencia.cores.destaque, " #ABCDEF ");
  assert.equal(spec.agentes[0].nome, " Interface ");

  spec.extra = true;
  spec.componentes.extra = true;
  spec.agentes.push({ ...spec.agentes[0], autonomia: "autonomo" });
  spec.aparencia.cores = { fundo: "#333333", superficie: "#303030", texto: "#2b2f36", destaque: "#abc" };
  spec.telas.blocos = ["pedidos"];
  spec.telas.ativas = ["painel"];
  assert.deepEqual(validarSpec(spec).erros.map(erro => erro.campo).sort(), [
    "agentes[1].autonomia", "agentes[1].id", "aparencia.cores.destaque", "aparencia.cores.fundo",
    "aparencia.cores.superficie", "componentes.extra", "extra", "telas.blocos", "telas.inicio"
  ]);
  assert.equal(validarSpec(spec).spec, null);
  assert.deepEqual(validarSpec(null).erros.map(erro => erro.campo), ["$"]);
});

test("rejeita caminhos fora do projeto e permissões de escrita para o repositório inteiro", () => {
  const spec = modelo();
  const agente = spec.agentes[0];
  for (const caminho of [
    "../outro/**", "web/../outro/**", "/web/**", "C:/web/**", "web\\**", "~/web/**",
    ".", "..", "*", "**", "**/*", "**/*.*", "*/**", "./**", "web/***", "web/**/../arquivo", "!../outro"
  ]) {
    agente.escrita = [caminho];
    assert.ok(validarSpec(spec).erros.some(erro => erro.campo === "agentes[0].escrita[0]"), caminho);
  }
  agente.escrita = ["!web/privado/**"];
  assert.ok(validarSpec(spec).erros.some(erro => erro.campo === "agentes[0].escrita"));
  agente.escrita = ["web/**", "!web/privado/**", "*.md", "src/?/dados.json", "relatórios/minhas notas.md"];
  assert.deepEqual(validarSpec(spec).erros, []);
  for (const projeto of ["..", "foo/..", ".", "/tmp", "C:/tmp", "raiz/**", "sub/projeto"]) {
    agente.projeto = projeto;
    assert.ok(validarSpec(spec).erros.some(erro => erro.campo === "agentes[0].projeto"), projeto);
  }
});

test("rejeita valores que parecem credenciais sem repetir seu conteúdo", () => {
  const spec = modelo();
  const casos = [
    ["sk-" + "exemplo".repeat(4), "aparencia.semente"],
    ["senha=" + "valor-ficticio", "uso.descricao"],
    ["https://usuario:" + "valor-ficticio@exemplo.invalid", "aparencia.referencias[0].valor"],
    ["https://exemplo.invalid/?access_token=" + "valor-ficticio", "aparencia.referencias[0].valor"],
    ["-----BEGIN " + "PRIVATE KEY-----", "aparencia.referencias[0].valor"],
    ["ghp_" + "ficticio".repeat(5), "agentes[0].faz[0]"]
  ];
  for (const [valor, campo] of casos) {
    const entrada = structuredClone(spec);
    if (campo === "aparencia.semente") entrada.aparencia.semente = valor;
    else if (campo === "uso.descricao") entrada.uso.descricao = valor;
    else if (campo.includes("referencias")) entrada.aparencia.referencias.push({ tipo: "link", valor, observar: "cores" });
    else entrada.agentes[0].faz[0] = valor;
    const { erros, spec: normalizado } = validarSpec(entrada);
    assert.ok(erros.some(erro => erro.campo === campo && /credencial/.test(erro.mensagem)));
    assert.equal(normalizado, null);
    assert.ok(!JSON.stringify(erros).includes(valor));
  }
  spec.agentes[0].naoFaz.push("pedir senha ou token");
  assert.deepEqual(validarSpec(spec).erros, []);
});

test("planejamento só lê, aplicação gera todos os arquivos e repetição preserva o estado", t => {
  const pasta = join(temporaria(t), "instalacao");
  const spec = modelo();
  spec.componentes.graphify = true;
  spec.agentes.push({ ...modelo("outro").agentes[0], autonomia: "observar" });
  const esperado = planejar(spec, pasta);
  assert.deepEqual(esperado.componentes, ["claude", "graphify"]);
  assert.deepEqual(esperado.criar.sort(), [
    "ambiente.json", "equipe/apoio.md", "equipe/equipe.json", "equipe/interface.md",
    "recibo.json", "telas.json", "tema.json"
  ]);
  assert.ok(!existsSync(pasta));
  assert.deepEqual(aplicar(spec, pasta).criar.sort(), esperado.criar);
  assert.deepEqual(lerJson(join(pasta, "ambiente.json")), spec);
  assert.deepEqual(lerJson(join(pasta, "telas.json")), spec.telas);
  const equipe = lerJson(join(pasta, "equipe/equipe.json"));
  const observa = equipe.agentes.find(agente => agente.especialidade === "apoio");
  assert.deepEqual(observa.ferramentas, { disponiveis: ["Read"], escrita: [], pre_aprovadas: [], rede: false });

  const tema = lerJson(join(pasta, "tema.json"));
  assert.equal(tema.nome, spec.aparencia.nome);
  assert.equal(tema.placa, spec.aparencia.placa);
  assert.equal(tema.semente, spec.aparencia.semente);
  assert.deepEqual(Object.keys(tema.cores).sort(), Object.keys(TEMA.cores).sort());
  assert.ok(Object.values(tema.cores).every(cor => /^#[0-9a-f]{6}$/.test(cor)));
  assert.equal(tema.cores.piso1, spec.aparencia.cores.fundo);
  assert.equal(tema.cores.balaoFundo, spec.aparencia.cores.superficie);
  assert.equal(tema.cores.texto, spec.aparencia.cores.texto);
  assert.equal(tema.cores.marco, spec.aparencia.cores.destaque);

  const recibo = lerJson(join(pasta, "recibo.json"));
  assert.deepEqual(Object.keys(recibo.arquivos).sort(), esperado.criar.filter(nome => nome !== "recibo.json"));
  for (const [nome, hash] of Object.entries(recibo.arquivos)) {
    assert.equal(hash, sha256(readFileSync(join(pasta, nome))));
  }
  const estado = esperado.criar.map(nome => statSync(join(pasta, nome), { bigint: true }).mtimeNs);
  assert.deepEqual(aplicar(spec, pasta).igual.sort(), esperado.criar);
  assert.deepEqual(esperado.criar.map(nome => statSync(join(pasta, nome), { bigint: true }).mtimeNs), estado);
  assert.ok(!existsSync(join(pasta, "copias")));
});

test("adota o spec inicial e guarda cópias antes de mudar arquivos", t => {
  const pasta = temporaria(t);
  const spec = modelo();
  const caminho = join(pasta, "ambiente.json");
  const inicial = JSON.stringify(spec);
  writeFileSync(caminho, inicial);
  assert.deepEqual(planejar(spec, pasta).alterar, ["ambiente.json"]);
  aplicar(spec, pasta);
  const [primeira] = readdirSync(join(pasta, "copias"));
  assert.equal(readFileSync(join(pasta, "copias", primeira, "ambiente.json"), "utf8"), inicial);

  const tema = readFileSync(join(pasta, "tema.json"), "utf8");
  const recibo = readFileSync(join(pasta, "recibo.json"), "utf8");
  spec.aparencia.nome = "Estúdio";
  assert.deepEqual(planejar(spec, pasta).alterar.sort(), ["ambiente.json", "recibo.json", "tema.json"]);
  aplicar(spec, pasta);
  const segunda = readdirSync(join(pasta, "copias")).find(nome => nome !== primeira);
  assert.equal(readFileSync(join(pasta, "copias", segunda, "tema.json"), "utf8"), tema);
  assert.equal(readFileSync(join(pasta, "copias", segunda, "recibo.json"), "utf8"), recibo);
  assert.equal(lerJson(join(pasta, "tema.json")).nome, "Estúdio");
});

test("preserva arquivo editado, mesmo quando a edição coincide com a proposta", t => {
  const pasta = temporaria(t);
  const spec = modelo();
  aplicar(spec, pasta);
  const caminho = join(pasta, "tema.json");
  const tema = lerJson(caminho);
  tema.nome = "Mudança manual";
  const edicao = JSON.stringify(tema, null, 2) + "\n";
  writeFileSync(caminho, edicao);
  spec.aparencia.nome = tema.nome;
  assert.deepEqual(planejar(spec, pasta).conflito, ["tema.json"]);
  assert.throws(() => aplicar(spec, pasta), /conflito/);
  assert.equal(readFileSync(caminho, "utf8"), edicao);
  assert.notEqual(lerJson(join(pasta, "ambiente.json")).aparencia.nome, tema.nome);
});

test("preserva arquivos sem recibo e impede registros com caminhos externos", t => {
  const pasta = temporaria(t);
  const spec = modelo();
  writeFileSync(join(pasta, "telas.json"), "{}");
  assert.deepEqual(planejar(spec, pasta).conflito, ["telas.json"]);
  writeFileSync(join(pasta, "recibo.json"), JSON.stringify({ versao: 1, arquivos: { "../fora": "0".repeat(64) } }));
  assert.deepEqual(planejar(spec, pasta).conflito.sort(), ["recibo.json", "telas.json"]);
  assert.throws(() => aplicar(spec, pasta), /conflito/);
  assert.deepEqual(lerJson(join(pasta, "telas.json")), {});
});

test("o gerador recusa links na raiz, em subpastas e em arquivos", t => {
  const pasta = temporaria(t);
  const fora = join(pasta, "fora");
  const destino = join(pasta, "destino");
  mkdirSync(fora);
  symlinkSync(fora, join(pasta, "link"));
  assert.ok(planejar(modelo(), join(pasta, "link")).conflito.includes("recibo.json"));
  assert.throws(() => aplicar(modelo(), join(pasta, "link")), /conflito/);
  mkdirSync(destino);
  symlinkSync(fora, join(destino, "equipe"));
  symlinkSync(join(fora, "inexistente"), join(destino, "tema.json"));
  assert.deepEqual(planejar(modelo(), destino).conflito.sort(), ["equipe/equipe.json", "equipe/interface.md", "tema.json"]);
  assert.throws(() => aplicar(modelo(), destino), /conflito/);
  assert.deepEqual(readdirSync(fora), []);
});

test("uma pasta de cópias bloqueada deixa a instalação anterior intacta", t => {
  const pasta = temporaria(t);
  const destino = join(pasta, "destino");
  const spec = modelo();
  aplicar(spec, destino);
  symlinkSync(pasta, join(destino, "copias"));
  const recibo = readFileSync(join(destino, "recibo.json"), "utf8");
  spec.aparencia.placa = "NOVA PLACA";
  assert.throws(() => aplicar(spec, destino));
  assert.equal(readFileSync(join(destino, "recibo.json"), "utf8"), recibo);
  assert.notEqual(lerJson(join(destino, "tema.json")).placa, spec.aparencia.placa);
  assert.deepEqual(readdirSync(pasta), ["destino"]);
});

test("CLI imprime exemplos, valida, mostra plano e exige --sim para gravar", t => {
  const pasta = temporaria(t);
  const destino = join(pasta, "instalacao");
  const entrada = join(pasta, "proposta.json");
  const ambiente = process.env.AGENTCO_AMBIENTE;
  process.env.AGENTCO_AMBIENTE = destino;
  t.after(() => {
    if (ambiente === undefined) delete process.env.AGENTCO_AMBIENTE;
    else process.env.AGENTCO_AMBIENTE = ambiente;
  });
  const cli = (...args) => {
    const linhas = [];
    const falhas = [];
    const status = executarCli(args, { log: texto => linhas.push(texto), error: texto => falhas.push(texto) });
    return { status, stdout: linhas.join("\n"), stderr: falhas.join("\n") };
  };
  for (const tipo of tipos) {
    const exemplo = cli("exemplo", tipo, "--json");
    assert.equal(exemplo.status, 0, exemplo.stderr);
    assert.deepEqual(JSON.parse(exemplo.stdout), modeloCompleto(tipo));
  }
  writeFileSync(entrada, JSON.stringify(modelo()));
  assert.match(cli("validar", entrada).stdout, /Spec válido/);
  assert.deepEqual(JSON.parse(cli("validar", entrada, "--json").stdout).erros, []);
  assert.match(cli("plano", entrada).stdout, /Componentes selecionados: claude/);
  const seco = cli("aplicar", entrada, "--json");
  assert.equal(seco.status, 0, seco.stderr);
  assert.equal(JSON.parse(seco.stdout).aplicado, false);
  assert.ok(!existsSync(destino));
  const gravado = cli("--json", "aplicar", entrada, "--sim");
  assert.equal(gravado.status, 0, gravado.stderr);
  assert.equal(JSON.parse(gravado.stdout).aplicado, true);
  assert.ok(existsSync(join(destino, "recibo.json")));
  writeFileSync(join(destino, "tema.json"), "{}");
  const conflito = cli("aplicar", entrada, "--sim", "--json");
  assert.equal(conflito.status, 1);
  assert.deepEqual(JSON.parse(conflito.stdout).conflito, ["tema.json"]);
  writeFileSync(entrada, '{"versao":2}');
  const invalido = cli("validar", entrada, "--json");
  assert.equal(invalido.status, 1);
  assert.ok(JSON.parse(invalido.stdout).erros.some(erro => erro.campo === "versao"));
  writeFileSync(entrada, "{");
  assert.equal(cli("validar", entrada).status, 1);
  assert.equal(cli("exemplo", "inexistente").status, 1);
});

test("validar recusa regra de recusa e ícone que o serviço não aceitaria", () => {
  const spec = modelo();
  spec.autonomia.sempreNegar = ["WebFetch", "Bash(git push:*)"];
  spec.aparencia.icone = "🌊";
  assert.deepEqual(validarSpec(spec).erros, []);
  spec.autonomia.sempreNegar = ["Bash(git push)"];
  spec.aparencia.icone = "<b>";
  assert.deepEqual(validarSpec(spec).erros.map(erro => erro.campo), ["aparencia.icone", "autonomia.sempreNegar[0]"]);
});
