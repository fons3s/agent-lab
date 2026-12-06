import { isAbsolute, relative, resolve, sep } from "node:path";
import { negarAntes } from "../agentes.mjs";

const NIVEIS = ["observar", "perguntar", "equilibrado", "autonomo"];
export const LEITURA = ["Read", "Glob", "Grep"];
const ESCRITA = ["Write", "Edit", "NotebookEdit"];
const RE_BASH = /^Bash\(([^()\r\n]+):\*\)$/;
const COMPOSTO = /[;&|<>()`$\\\r\n]/;
const espacos = texto => texto.trim().replace(/[ \t]+/g, " ");
const prefixo = (comando, inicio) => comando === inicio || comando.startsWith(inicio + " ");

export function nivelEfetivo(nivel, limite = nivel) {
  return NIVEIS[Math.min(NIVEIS.indexOf(nivel), NIVEIS.indexOf(limite))] ?? "observar";
}

// Leitura livre só dentro do projeto: fora dele (chaves, outras pastas) vale a regra do "resto".
function leituraNoProjeto(entrada, pasta, real) {
  if (!pasta) return false;
  const alvos = [entrada?.file_path, entrada?.path, entrada?.pattern && (isAbsolute(entrada.pattern) || entrada.pattern.split(/[\\/]/).includes("..")) ? entrada.pattern : undefined];
  return alvos.every(alvo => {
    if (alvo === undefined) return true;
    if (typeof alvo !== "string" || alvo.startsWith("~")) return false;
    const rel = relative(real(pasta), real(resolve(pasta, alvo)));
    return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
  });
}

export function decidir({ nivel, sempreNegar = [], ferramenta, entrada, ficha, pasta, real = alvo => alvo }) {
  const ferramentas = ficha?.ferramentas ?? ficha;
  const comando = typeof entrada?.command === "string" ? espacos(entrada.command) : "";
  const decisao = (decisao, motivo) => ({ decisao, motivo });
  const negado = sempreNegar.some(regra => {
    if (regra === ferramenta) return true;
    const inicio = ferramenta === "Bash" && RE_BASH.exec(regra)?.[1];
    return inicio && (prefixo(comando, espacos(inicio)) || comando.split(COMPOSTO).some(parte =>
      prefixo(espacos(parte.replace(/["']/g, "")), espacos(inicio))));
  });
  if (negado) return decisao("negar", "Ferramenta ou comando proibido pelo ambiente.");

  const efetivo = nivelEfetivo(nivel, ficha?.perfil?.autonomia ?? ficha?.autonomia);
  if (LEITURA.includes(ferramenta) && leituraNoProjeto(entrada, pasta || ficha?.pasta, real)) return decisao("permitir", "Leitura permitida.");
  if (efetivo === "observar") return decisao("negar", "O nível observar só permite leitura dentro do projeto.");

  const escrever = ESCRITA.includes(ferramenta);
  const pastaFicha = pasta || ficha?.pasta;
  if (escrever && (!ferramentas?.escrita?.length || !pastaFicha)) return decisao("negar", "A ficha não permite escrita.");
  const alvo = entrada?.file_path || entrada?.notebook_path;
  if (escrever && typeof alvo === "string" && alvo.split(/[\\/]/).includes("..")) return decisao("negar", "Use um caminho sem '..' para escrever na ficha.");
  const restricao = ferramentas && negarAntes({ ...ferramentas, pasta: pastaFicha, nome: ficha.nome ?? ficha.nome_padrao ?? "O agente" }, ferramenta, entrada);
  if (restricao) return decisao("negar", restricao);
  if (escrever && efetivo !== "perguntar") return decisao("permitir", "Escrita autorizada pela ficha e pelo nível de autonomia.");
  if (ferramenta === "Bash" && comando && !COMPOSTO.test(entrada.command) &&
    ferramentas?.pre_aprovadas?.some(regra => {
      const inicio = RE_BASH.exec(regra)?.[1];
      return inicio && prefixo(comando, espacos(inicio));
    })) return decisao("permitir", "Comando pré-aprovado na ficha.");

  return efetivo === "autonomo" ? decisao("negar", "A operação exige autorização manual e o nível autônomo não pergunta.")
    : decisao("perguntar", "A operação exige autorização manual.");
}
