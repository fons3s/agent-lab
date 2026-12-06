import { readFileSync } from "node:fs";

const esquema = JSON.parse(readFileSync(new URL("./esquema.json", import.meta.url), "utf8"));
const niveis = esquema.$defs.nivel.enum;

function pareceSegredo(texto) {
  return /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk|rk)-(?:[\w-]{12,})|\b(?:sk|rk)_(?:live|test)_[\w-]{8,}|\b(?:gh[pousr]_|github_pat_|xox[baprs]-|AIza|npm_|glpat-|hf_|pypi-|AKIA|ASIA)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bbearer\s+[\w.~+/-]{8,}|:\/\/[^/\s:@]+:[^/\s@]+@/i.test(texto)
    || /(?:^|[^\p{L}\p{N}])(?:senha|password|passwd|pwd|(?:access[_ -]?|auth[_ -]?)?token|api[_ -]?key|chave[_ -]?(?:de[_ -]?)?api|(?:client[_ -]?)?secret)\s*["']?\s*[:=]\s*["']?[^\s"']/iu.test(texto);
}

function luminancia(cor) {
  const rgb = cor.slice(1).match(/../g).map(c => parseInt(c, 16) / 255);
  const [r, g, b] = rgb.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function validarSpec(objeto) {
  const erros = [];
  const erro = (campo, mensagem) => erros.push({ campo: campo || "$", mensagem });

  function ler(valor, regra, campo) {
    const referencia = regra.$ref?.split("/").at(-1);
    if (referencia) regra = esquema.$defs[referencia];

    const tipo = valor === null ? "null" : Array.isArray(valor) ? "array" : typeof valor;
    if (![regra.type].flat().includes(tipo) && !(regra.type === "integer" && Number.isSafeInteger(valor))) {
      erro(campo, "Tipo inválido para este campo.");
      return;
    }

    if (tipo === "object") {
      const normalizado = {};
      for (const chave of Object.keys(valor)) {
        if (!Object.hasOwn(regra.properties, chave)) {
          erro(pareceSegredo(chave) ? campo : [campo, chave].filter(Boolean).join("."), "Campo desconhecido.");
        }
      }
      for (const [chave, subregra] of Object.entries(regra.properties)) {
        const caminho = [campo, chave].filter(Boolean).join(".");
        if (!Object.hasOwn(valor, chave)) erro(caminho, "Campo obrigatório.");
        else normalizado[chave] = ler(valor[chave], subregra, caminho);
      }
      return normalizado;
    }

    if (tipo === "array") {
      if (valor.length < regra.minItems || valor.length > regra.maxItems) erro(campo, "Quantidade de itens fora do limite.");
      const itens = Array.from(valor, (item, i) => ler(item, regra.items, campo + "[" + i + "]"));
      if (regra.uniqueItems && new Set(itens).size !== itens.length) erro(campo, "Remova os itens repetidos.");
      if (regra.contains && !itens.includes(regra.contains.const)) erro(campo, "Inclua o bloco de autorizações.");
      return itens;
    }

    if (tipo === "string") {
      valor = valor.trim();
      if (pareceSegredo(valor)) erro(campo, "Valor parece conter uma credencial. Remova-a do spec.");
      if (regra.pattern && !new RegExp(regra.pattern).test(valor)) {
        const mensagem = campo.endsWith(".projeto") || campo.includes(".escrita[")
          ? "Use um caminho relativo e específico do projeto."
          : referencia === "cor" ? "Use uma cor no formato #rrggbb."
          : campo.includes(".sempreNegar[") ? "Use o nome de uma ferramenta ou Bash(prefixo:*)."
          : campo.endsWith(".icone") ? "Use um emoji ou uma letra." : "Formato inválido.";
        erro(campo, mensagem);
      }
      if (referencia === "cor") valor = valor.toLowerCase();
    }
    if (regra.enum && !regra.enum.includes(valor)) erro(campo, "Escolha entre " + regra.enum.join(", ") + ".");
    if (regra.const !== undefined && valor !== regra.const) erro(campo, "Use a versão " + regra.const + ".");
    if (valor < regra.minimum) erro(campo, "Use um inteiro maior ou igual a " + regra.minimum + ".");
    return valor;
  }

  const spec = ler(objeto, esquema, "");
  const ids = new Set();
  const nivel = niveis.indexOf(spec?.autonomia?.nivel);
  spec?.agentes?.forEach((agente, i) => {
    if (!agente) return;
    if (agente.id && ids.has(agente.id)) erro("agentes[" + i + "].id", "ID de agente repetido.");
    ids.add(agente.id);
    if (nivel >= 0 && niveis.indexOf(agente.autonomia) > nivel) {
      erro("agentes[" + i + "].autonomia", "A autonomia do agente excede a do ambiente.");
    }
    if (agente.escrita?.length && !agente.escrita.some(p => p && !p.startsWith("!"))) {
      erro("agentes[" + i + "].escrita", "Inclua um caminho permitido ou deixe a lista vazia.");
    }
  });

  const cores = spec?.aparencia?.cores;
  const corValida = cor => /^#[0-9a-f]{6}$/.test(cor);
  if (corValida(cores?.texto)) {
    for (const base of ["fundo", "superficie"]) {
      if (!corValida(cores[base])) continue;
      const [min, max] = [luminancia(cores.texto), luminancia(cores[base])].sort((a, b) => a - b);
      if ((max + 0.05) / (min + 0.05) < 4.5) erro("aparencia.cores." + base, "O contraste com o texto precisa ser de pelo menos 4,5:1.");
    }
  }
  const telas = spec?.telas;
  if (telas?.inicio && telas.ativas && !telas.ativas.includes(telas.inicio)) erro("telas.inicio", "Escolha uma tela ativa.");

  return { erros, spec: erros.length ? null : spec };
}
