import { createHash, randomUUID } from "node:crypto";
import { closeSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validarFicha } from "../agentes.mjs";
import { validarSpec } from "./spec.mjs";

const raiz = fileURLToPath(new URL("../../", import.meta.url));
const pastaPadrao = () => process.env.AGENTCO_AMBIENTE || join(homedir(), ".agent-company", "ambiente");
const base = JSON.parse(readFileSync(join(raiz, "equipe", "equipe.json"), "utf8"));
const json = valor => JSON.stringify(valor, null, 2) + "\n";
const sha256 = conteudo => createHash("sha256").update(conteudo).digest("hex");
const recibo = "recibo.json";
const escritaTools = ["Write", "Edit", "NotebookEdit"];

function misturar(a, b, proporcao) {
  return "#" + a.slice(1).match(/../g).map((canal, i) => {
    const origem = parseInt(canal, 16);
    const destino = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(origem + (destino - origem) * proporcao).toString(16).padStart(2, "0");
  }).join("");
}

function temaDe({ nome, placa, semente, cores: { fundo, superficie, texto, destaque } }) {
  const sombra = grau => misturar(fundo, texto, grau);
  const tinta = grau => misturar(superficie, destaque, grau);
  return { nome, placa, semente, cores: {
    fora: sombra(0.18), parede: sombra(0.06), paredeRiscas: sombra(0.10),
    paredeFriso: sombra(0.24), rodape: sombra(0.31),
    piso1: fundo, piso2: sombra(0.04), pisoJunta: sombra(0.09),
    faixa: sombra(0.24), faixaListra: sombra(0.51),
    convivencia: sombra(0.08), convivenciaPonto: sombra(0.15),
    mesa: sombra(0.34), mesaTampo: sombra(0.20), tela: texto, telaLigada: tinta(0.18), cadeira: sombra(0.65),
    sofa: misturar(sombra(0.37), destaque, 0.27), sofaLuz: misturar(sombra(0.23), destaque, 0.18),
    cafe: sombra(0.53), agua: tinta(0.32), planta: misturar(destaque, "#35804a", 0.65),
    plantaEscura: misturar(texto, "#35804a", 0.58), vaso: misturar(sombra(0.34), "#a27b57", 0.51),
    placaFundo: texto, placaTexto: fundo, placaFriso: destaque,
    texto, textoFraco: texto, etiquetaFundo: texto, etiquetaTexto: fundo,
    balaoFundo: superficie, balaoTexto: texto, marco: destaque,
    luzLivre: sombra(0.39), luzPronto: misturar(destaque, "#33a762", 0.84),
    luzTrabalho: misturar(destaque, "#e0a422", 0.84), luzEspera: misturar(destaque, "#e5484d", 0.84),
    luzIncerto: sombra(0.51)
  } };
}

const generico = {
  gatilhos: ["pedido com uma atribuição da ficha"],
  entrada_necessaria: ["pedido e critério de conclusão"],
  entregas_e_conclusao: ["entrega solicitada com evidências de verificação"],
  dependencias: { recebe_de: ["responsável pelo pedido"], entrega_para: ["responsável pelo pedido"] },
  quando_pedir_ajuda: ["escopo ambíguo ou permissão insuficiente"],
  personagem: { descricao: "Aparência definida pela semente do ambiente." },
  ferramentas: { disponiveis: ["Read"], pre_aprovadas: [], rede: false }
};

function fichaDe(agente, destaque) {
  const { id, nome, modelo, faz, naoFaz, projeto, escrita, autonomia } = agente;
  const modeloBase = modelo === "generico" ? generico : base.agentes.find(ficha => ficha.especialidade === modelo);
  const observar = autonomia === "observar";
  const escrever = !observar && escrita.length > 0;
  const disponiveis = observar ? ["Read"] : modeloBase.ferramentas.disponiveis.filter(t => !escritaTools.includes(t));
  if (escrever) disponiveis.push("Write", "Edit");
  const ficha = {
    ...modeloBase,
    especialidade: id,
    nome_padrao: nome,
    descricao: "Atribuições no projeto " + projeto + ": " + faz.join(", "),
    objetivo: "Atender ao pedido dentro das atribuições da ficha.",
    responsabilidades: faz,
    fora_do_escopo: naoFaz,
    ferramentas: {
      disponiveis,
      escrita: escrever ? escrita : [],
      pre_aprovadas: observar ? [] : modeloBase.ferramentas.pre_aprovadas,
      rede: !observar && modeloBase.ferramentas.rede
    },
    personagem: { ...modeloBase.personagem, cor: destaque, semente: id },
    perfil: { aplicativo: projeto, autonomia },
    verificacao: {
      aplicativo: projeto,
      pedido: 'Resuma suas responsabilidades e seus limites no projeto em duas seções chamadas "Responsabilidades" e "Limites".',
      criterio: { contem: ["responsabilidades", "limites"] }
    }
  };
  const problemas = validarFicha(ficha, base.ferramentas_conhecidas);
  if (problemas.length) throw new Error("Ficha " + id + " inválida: " + problemas.join(", ") + ".");

  const modeloMd = readFileSync(join(raiz, "equipe", modelo + ".md"), "utf8");
  const orientacoes = modeloMd.replace(/^---[\s\S]*?---\r?\n/, "").replace(/<!--[\s\S]*?-->\n?/g, "").trim();
  const itens = valores => valores.map(v => "- " + v).join("\n");
  const md = [
    "---\nname: " + id + "\ndescription: " + JSON.stringify(ficha.descricao) + "\ntools: " + disponiveis.join(", ") + "\n---",
    "Você é {{nome}}. Atue no projeto `" + projeto + "`. Autonomia: `" + autonomia + "`.",
    "## Responsabilidades\n\n" + itens(faz),
    "## Fora do escopo\n\n" + itens(naoFaz),
    "## Caminhos de escrita\n\n" + (escrever ? itens(escrita) : "Escrita desabilitada."),
    "## Orientações do modelo\n\nUse as orientações a seguir quando forem compatíveis com as atribuições e os limites acima.\n\n" + orientacoes
  ].join("\n\n");
  return { ficha, md: md + "\n" };
}

// Nada dentro da pasta do ambiente pode ser link simbólico: assim uma gravação nunca sai dela.
function semLinks(pasta, arquivo) {
  let caminho = pasta;
  for (const parte of ["", ...arquivo.split(sep)]) {
    caminho = join(caminho, parte);
    const info = lstatSync(caminho, { throwIfNoEntry: false });
    if (!info) return;
    if (info.isSymbolicLink()) throw Object.assign(new Error("Link simbólico no ambiente: " + caminho), { code: "ELOOP", syscall: "lstat" });
  }
}

const bloqueado = Symbol("arquivo bloqueado");

function ler(pasta, arquivo) {
  const alvo = join(pasta, arquivo);
  try {
    semLinks(pasta, normalize(arquivo));
    const info = lstatSync(alvo, { throwIfNoEntry: false });
    return !info ? null : info.isFile() ? readFileSync(alvo) : bloqueado;
  } catch (erro) {
    if (["ELOOP", "ENOTDIR", "EACCES", "EPERM"].includes(erro.code)) return bloqueado;
    throw erro;
  }
}

function destino(pasta) {
  const caminho = resolve(pasta);
  const rel = relative(raiz, caminho);
  if (!rel || (rel !== ".." && !rel.startsWith(".." + sep))) {
    throw new Error("Escolha uma pasta de ambiente fora do repositório.");
  }
  return caminho;
}

function reciboAnterior(conteudo) {
  if (!Buffer.isBuffer(conteudo)) return conteudo === null ? {} : null;
  try {
    const dados = JSON.parse(conteudo);
    const arquivos = dados?.arquivos;
    if (dados?.versao !== 1 || !arquivos || typeof arquivos !== "object" || Array.isArray(arquivos)) return null;
    const caminhoGerado = /^(?:ambiente\.json|tema\.json|telas\.json|equipe\/(?:equipe\.json|[a-z][a-z-]{2,30}\.md))$/;
    return Object.entries(arquivos).every(([nome, hash]) =>
      caminhoGerado.test(nome) && typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash)) ? arquivos : null;
  } catch {
    return null;
  }
}

function mesmoSpec(atual, novo) {
  try {
    const { erros, spec } = validarSpec(JSON.parse(atual));
    return !erros.length && json(spec) === novo;
  } catch {
    return false;
  }
}

function preparar(objeto, pasta) {
  const { erros, spec } = validarSpec(objeto);
  if (erros.length) throw Object.assign(new Error("Spec inválido."), { erros });

  const gerados = new Map([["ambiente.json", json(spec)]]);
  const agentes = spec.agentes.map(agente => {
    const { ficha, md } = fichaDe(agente, spec.aparencia.cores.destaque);
    gerados.set("equipe/" + agente.id + ".md", md);
    return ficha;
  });
  gerados.set("equipe/equipe.json", json({ ferramentas_conhecidas: base.ferramentas_conhecidas, agentes }));
  gerados.set("tema.json", json(temaDe(spec.aparencia)));
  gerados.set("telas.json", json(spec.telas));

  const plano = { criar: [], alterar: [], igual: [], conflito: [],
    componentes: Object.keys(spec.componentes).filter(nome => spec.componentes[nome]) };
  const anteriores = new Map();
  const atualRecibo = ler(pasta, recibo);
  const hashes = reciboAnterior(atualRecibo);
  const proximos = { ...hashes };

  for (const [nome, conteudo] of gerados) {
    const atual = ler(pasta, nome);
    anteriores.set(nome, atual);
    const desejado = sha256(conteudo);
    proximos[nome] = desejado;
    if (atual === null) { plano.criar.push(nome); continue; }
    if (atual === bloqueado) { plano.conflito.push(nome); continue; }

    const hash = sha256(atual);
    const entradaInicial = atualRecibo === null && nome === "ambiente.json" && mesmoSpec(atual, conteudo);
    if (hashes?.[nome] === hash || entradaInicial) {
      plano[hash === desejado ? "igual" : "alterar"].push(nome);
    } else {
      plano.conflito.push(nome);
    }
  }

  gerados.set(recibo, json({ versao: 1, arquivos: Object.fromEntries(Object.entries(proximos).sort()) }));
  anteriores.set(recibo, atualRecibo);
  if (atualRecibo === null) plano.criar.push(recibo);
  else if (!hashes) plano.conflito.push(recibo);
  else plano[sha256(atualRecibo) === sha256(gerados.get(recibo)) ? "igual" : "alterar"].push(recibo);
  return { plano, gerados, anteriores };
}

export function planejar(spec, pasta = pastaPadrao()) {
  return preparar(spec, destino(pasta)).plano;
}

function gravar(pasta, arquivo, conteudo, jaExistia) {
  const alvo = join(pasta, arquivo), dir = dirname(alvo);
  semLinks(pasta, normalize(arquivo));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temporario = join(dir, "." + randomUUID() + ".tmp");
  try {
    writeFileSync(temporario, conteudo, { flag: "wx", mode: 0o600, flush: true });
    if (jaExistia) renameSync(temporario, alvo);
    else linkSync(temporario, alvo);
  } finally {
    rmSync(temporario, { force: true });
  }
}

function exigeSemConflitos(plano) {
  if (plano.conflito.length) throw Object.assign(new Error("Há arquivos em conflito. A aplicação foi interrompida."), { plano });
}

export function aplicar(spec, pasta = pastaPadrao()) {
  pasta = destino(pasta);
  const inicial = planejar(spec, pasta);
  exigeSemConflitos(inicial);
  if (!inicial.criar.length && !inicial.alterar.length) return inicial;

  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const trava = join(pasta, ".ambiente.lock");
  try { closeSync(openSync(trava, "wx", 0o600)); }
  catch (erro) {
    if (erro.code === "EEXIST") throw new Error("Já existe uma aplicação em andamento ou uma trava pendente.");
    throw erro;
  }
  try {
    const { plano, gerados, anteriores } = preparar(spec, pasta);
    exigeSemConflitos(plano);
    const copia = join("copias", new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID());
    for (const nome of plano.alterar) gravar(pasta, join(copia, nome), anteriores.get(nome), false);
    const pendentes = new Set([...plano.criar, ...plano.alterar]);
    const gravados = [];
    try {
      for (const [nome, conteudo] of gerados) {
        if (!pendentes.has(nome)) continue;
        const anterior = anteriores.get(nome);
        const atual = ler(pasta, nome);
        if (atual !== anterior && !(Buffer.isBuffer(atual) && Buffer.isBuffer(anterior) && atual.equals(anterior))) {
          throw new Error("Arquivo alterado durante a aplicação: " + nome);
        }
        gravar(pasta, nome, conteudo, anterior !== null);
        gravados.push(nome);
      }
    } catch (erro) {
      for (const nome of gravados.reverse()) {
        const atual = ler(pasta, nome);
        if (!Buffer.isBuffer(atual) || sha256(atual) !== sha256(gerados.get(nome))) continue;
        const anterior = anteriores.get(nome);
        if (anterior !== null) gravar(pasta, nome, anterior, true);
        else unlinkSync(join(pasta, nome));
      }
      throw erro;
    }
    return plano;
  } finally {
    unlinkSync(trava);
  }
}
