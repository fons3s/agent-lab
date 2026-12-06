import { lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { validarFicha } from "../agentes.mjs";
import { TEMA } from "../../web/tema.js";
import { validarSpec } from "./spec.mjs";

const telasPadrao = { inicio: "mundo", ativas: ["mundo", "painel"], blocos: ["equipe", "pedidos", "autorizacoes", "desempenho", "aparelhos"] };
const expandirCasa = pasta => pasta === "~" ? homedir() : pasta.startsWith("~/") ? join(homedir(), pasta.slice(2)) : pasta;
export const pastaAmbiente = () => process.env.AGENTCO_AMBIENTE || join(homedir(), ".agent-company", "ambiente");

function ler(raiz, ...partes) {
  let caminho = raiz;
  for (const parte of ["", ...partes]) {
    caminho = join(caminho, parte);
    const info = lstatSync(caminho, { throwIfNoEntry: false });
    if (!info) return undefined;
    if (info.isSymbolicLink()) throw new Error("Link simbólico em arquivo ou pasta do ambiente.");
  }
  return readFileSync(caminho, "utf8");
}

const lerJson = (raiz, ...partes) => {
  const conteudo = ler(raiz, ...partes);
  return conteudo === undefined ? undefined : JSON.parse(conteudo);
};

export function carregarAmbiente(origem = pastaAmbiente()) {
  if (origem === null || origem === false) return null;
  const raiz = typeof origem === "string" ? resolve(expandirCasa(origem)) : null;
  const arquivo = raiz ? join(raiz, "ambiente.json") : "ambiente.json";
  try {
    const bruto = raiz ? lerJson(raiz, "ambiente.json") : origem;
    if (bruto === undefined) return null;
    const { erros, spec } = validarSpec(bruto);
    if (erros.length) throw new Error("Campos inválidos: " + erros.map(e => e.campo).join(", ") + ".");

    const equipe = raiz ? lerJson(raiz, "equipe", "equipe.json") : undefined;
    if (equipe !== undefined && (!Array.isArray(equipe?.ferramentas_conhecidas) || !Array.isArray(equipe.agentes) ||
      equipe.agentes.some(ficha => !ficha || validarFicha(ficha, equipe.ferramentas_conhecidas).length))) {
      throw new Error("Ficha inválida em equipe/equipe.json.");
    }
    const instrucoes = new Map();
    const ids = new Set([...spec.agentes.map(a => a.id), ...(equipe?.agentes ?? []).map(a => a.especialidade)]);
    for (const id of raiz ? ids : []) {
      const md = ler(raiz, "equipe", id + ".md");
      if (md !== undefined) instrucoes.set(id, md);
    }

    const telas = (raiz ? lerJson(raiz, "telas.json") : undefined) ?? spec.telas;
    const telasValidas = validarSpec({ ...spec, telas });
    if (telasValidas.erros.length) throw new Error("Configuração inválida em telas.json.");
    const { nome, placa, semente, cores, icone } = spec.aparencia;
    const gerado = raiz ? lerJson(raiz, "tema.json") : undefined;
    const paleta = { piso1: cores.fundo, parede: cores.fundo, fora: cores.fundo, balaoFundo: cores.superficie,
      texto: cores.texto, textoFraco: cores.texto, balaoTexto: cores.texto, placaFriso: cores.destaque, marco: cores.destaque };
    for (const cor of Object.keys(TEMA.cores)) {
      const valor = gerado?.cores?.[cor];
      if (typeof valor === "string" && /^#[0-9a-f]{6}$/i.test(valor)) paleta[cor] = valor;
    }
    return { spec, equipe, instrucoes, projetos: resolve(expandirCasa(spec.uso.projetos)), publico: {
      nome, icone, tema: { placa, semente, cores: paleta }, telas: telasValidas.spec.telas, autonomia: { nivel: spec.autonomia.nivel }
    } };
  } catch (erro) {
    const detalhe = erro instanceof SyntaxError ? "JSON malformado." : erro.message;
    throw new Error("Ambiente inválido. " + detalhe + " Confira com npm run ambiente -- validar " + JSON.stringify(arquivo) + " e gere o ambiente novamente.");
  }
}

export function ambientePublico(ambiente) {
  return ambiente?.publico ?? { nome: TEMA.nome, tema: {}, telas: telasPadrao, autonomia: { nivel: "perguntar" } };
}
