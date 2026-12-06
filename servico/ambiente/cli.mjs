import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { aplicar, planejar } from "./gerar.mjs";
import { validarSpec } from "./spec.mjs";

const usos = ["software", "conteudo", "pesquisa", "operacao", "outro"];
const ajuda = "Uso: npm run ambiente -- exemplo <tipo> | validar <arquivo> | plano <arquivo> | aplicar <arquivo> [--sim]. Use --json para saída estruturada.";
const rotulos = { criar: "Criar", alterar: "Alterar", igual: "Sem mudanças", conflito: "Conflitos", componentes: "Componentes selecionados" };
function imprimirPlano(plano, aplicado, emJson, saida) {
  if (emJson) {
    saida.log(JSON.stringify({ ...plano, aplicado }));
    return;
  }
  for (const [chave, rotulo] of Object.entries(rotulos)) {
    saida.log(rotulo + ": " + (plano[chave].join(", ") || "nenhum"));
  }
  saida.log(aplicado ? "Ambiente aplicado." : "Plano gerado sem gravação.");
}

function lerJson(caminho) {
  let texto;
  try { texto = readFileSync(caminho, "utf8"); }
  catch (erro) { throw new Error("Falha ao ler o arquivo (" + erro.code + ")."); }
  try { return JSON.parse(texto); }
  catch { throw new Error("O arquivo não contém JSON válido."); }
}

export function executarCli(args, saida = console) {
  let emJson = args.includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args,
      options: { json: { type: "boolean" }, sim: { type: "boolean" } },
      allowPositionals: true
    });
    emJson = values.json;
    const [comando, argumento] = positionals;
    if (positionals.length !== 2 || !["exemplo", "validar", "plano", "aplicar"].includes(comando)
        || (values.sim && comando !== "aplicar")) throw new Error(ajuda);

    if (comando === "exemplo") {
      if (!usos.includes(argumento)) throw new Error("Escolha um tipo de uso: " + usos.join(", ") + ".");
      const modelo = lerJson(new URL("../../modelos/usos/" + argumento + ".json", import.meta.url));
      saida.log(JSON.stringify(modelo, null, emJson ? 0 : 2));
    } else {
      const { erros, spec } = validarSpec(lerJson(argumento));
      if (erros.length) throw Object.assign(new Error("Spec inválido."), { erros });

      if (comando === "validar") {
        saida.log(emJson ? JSON.stringify({ erros, spec }) : "Spec válido.");
      } else {
        const confirmado = comando === "aplicar" && values.sim;
        const plano = confirmado ? aplicar(spec) : planejar(spec);
        imprimirPlano(plano, !!confirmado, emJson, saida);
        if (plano.conflito.length) return 1;
      }
    }
    return 0;
  } catch (erro) {
    const mensagem = erro.name === "TypeError" && erro.code?.startsWith("ERR_PARSE_ARGS") ? ajuda
      : erro.syscall ? "Falha de acesso ao ambiente (" + erro.code + ")." : erro.message;
    if (emJson) {
      saida.log(JSON.stringify({
        ...erro.plano, aplicado: false,
        erros: erro.erros || [{ campo: "$", mensagem }]
      }));
    } else {
      if (erro.plano) imprimirPlano(erro.plano, false, emJson, saida);
      saida.error(mensagem);
      for (const item of erro.erros || []) saida.error(item.campo + ": " + item.mensagem);
    }
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = executarCli(process.argv.slice(2));
}
