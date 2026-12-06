// Núcleo de agentes: fichas com os 10 itens, ids permanentes de agente e de figura (o personagem no mundo), nome editável,
// geração do subagente do Claude Code, tarefa de verificação e habilitação. O cadastro (o que pode mudar) fica em
// <dados>/agentes.json; as fichas-base ficam no repositório (equipe/equipe.json) e as instruções em equipe/<especialidade>.md.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { novoId } from "./estado.mjs";

export const ESTADOS = ["rascunho", "verificando", "habilitado", "pausado"];
// Nomes que não podem ser usados por agentes (ex.: nomes de personagens fixos do seu tema). Vazio por padrão.
const RESERVADOS = (process.env.AGENTCO_NOMES_RESERVADOS || "").split(",").map(n => n.trim()).filter(Boolean).map(n => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
const MARCA = "<!-- agent-company:";
const dobrar = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const ESCRITA = new Set(["Write", "Edit", "NotebookEdit"]), REDE = new Set(["WebFetch", "WebSearch"]);

/** Glob simples: `**` (qualquer coisa, inclusive /), `*` (sem /), `?`. Padrões com "!" excluem. */
export function casa(rel, padroes) {
  const re = p => new RegExp("^" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*") + "$");
  const sim = padroes.filter(p => !p.startsWith("!")), nao = padroes.filter(p => p.startsWith("!")).map(p => p.slice(1));
  return sim.some(p => re(p).test(rel)) && !nao.some(p => re(p).test(rel));
}

export function negarAntes(perfil, ferramenta, entrada) {
  if (!perfil) return null;
  if (REDE.has(ferramenta) && !perfil.rede) return perfil.nome + " não tem acesso à rede na ficha.";
  if (ESCRITA.has(ferramenta)) {
    const alvo = entrada?.file_path || entrada?.notebook_path;
    if (typeof alvo !== "string" || !alvo || alvo.includes("\0")) return "Escrita sem arquivo definido.";
    const abs = isAbsolute(alvo) ? resolve(alvo) : resolve(perfil.pasta, alvo), rel = relative(perfil.pasta, abs).split(sep).join("/");
    if (!rel || rel === ".." || rel.startsWith("../") || isAbsolute(rel)) return perfil.nome + " só escreve dentro de " + basename(perfil.pasta) + ". Arquivo pedido: " + alvo;
    if (!casa(rel, perfil.escrita)) return perfil.nome + " não pode alterar " + rel + ". Arquivos permitidos na ficha: " + perfil.escrita.join(", ") + ". Se precisar, peça ao responsável ou amplie a ficha.";
  }
  return null;
}

/** Confere uma ficha: campos completos, ferramentas conhecidas, permissões coerentes com o escopo e sem "faz tudo". */
export function validarFicha(f, conhecidas) {
  const erros = [], lista = (k) => Array.isArray(f[k]) && f[k].length && f[k].every(x => typeof x === "string" && x.trim());
  if (!/^[a-z][a-z-]{2,30}$/.test(f.especialidade || "")) erros.push("especialidade inválida");
  for (const k of ["objetivo", "descricao"]) if (typeof f[k] !== "string" || f[k].trim().length < 10) erros.push(k + " vazio");
  for (const k of ["responsabilidades", "fora_do_escopo", "gatilhos", "entrada_necessaria", "entregas_e_conclusao", "quando_pedir_ajuda"]) if (!lista(k)) erros.push(k + " vazio");
  if (!f.dependencias || typeof f.dependencias !== "object") erros.push("dependencias ausente");
  if (!f.personagem?.descricao) erros.push("personagem sem descrição");
  const fe = f.ferramentas || {};
  if (!Array.isArray(fe.disponiveis) || !fe.disponiveis.length) erros.push("sem ferramentas");
  else {
    const fora = fe.disponiveis.filter(t => !conhecidas.includes(t)); if (fora.length) erros.push("ferramenta desconhecida: " + fora.join(", "));
    if (fe.disponiveis.length >= conhecidas.length) erros.push("ficha \"faz tudo\": todas as ferramentas liberadas");
  }
  const escreve = (fe.disponiveis || []).some(t => ESCRITA.has(t));
  if (!Array.isArray(fe.escrita)) erros.push("escrita deve ser uma lista");
  else {
    if (fe.escrita.length && !escreve) erros.push("tem pastas de escrita mas nenhuma ferramenta de escrita");
    if (escreve && !fe.escrita.filter(p => !p.startsWith("!")).length) erros.push("tem ferramenta de escrita mas nenhuma pasta permitida");
    if (fe.escrita.some(p => /^(\*\*|\*|\.|\/)$/.test(p.trim()))) erros.push("escrita liberada no repositório inteiro");
  }
  if (!Array.isArray(fe.pre_aprovadas) || fe.pre_aprovadas.some(p => !/^Bash\([^()]+:\*\)$|^(Read)$/.test(p))) erros.push("pré-aprovadas só aceitam comandos Bash com prefixo, ex.: Bash(npm test:*)");
  if ((fe.pre_aprovadas || []).some(p => /Bash\((rm|git push|git commit|curl|wget|sudo|chmod|bash|sh|node -e|python3 -c)\b/.test(p))) erros.push("comando perigoso pré-aprovado");
  if (fe.rede && !(fe.disponiveis || []).some(t => REDE.has(t))) erros.push("rede ligada sem ferramenta de rede");
  if ((fe.disponiveis || []).some(t => REDE.has(t)) && !fe.rede) erros.push("ferramenta de rede com rede desligada");
  const v = f.verificacao || {};
  if (typeof v.pedido !== "string" || v.pedido.length < 20) erros.push("tarefa de verificação vazia");
  if (!Array.isArray(v.criterio?.contem) || !v.criterio.contem.length) erros.push("verificação sem critério");
  return erros;
}

export function validarNome(texto, outros) {
  const n = String(texto ?? "").trim().replace(/\s+/g, " ");
  if (!n || n.length > 24) return [null, "Use de 1 a 24 caracteres."];
  if (!/^[\p{L}\p{N} -]+$/u.test(n)) return [null, "Use só letras, números, espaço e hífen."];
  if (RESERVADOS.includes(dobrar(n))) return [null, "Esse nome está reservado no tema. Escolha outro."];
  if (outros.some(o => dobrar(o) === dobrar(n))) return [null, "Outro agente já usa esse nome."];
  return [n, null];
}

/** Critério da verificação: execução concluída e resposta com todos os trechos pedidos (sem diferença de maiúscula ou acento). */
export function avaliar(criterio, x) {
  if (x.estado !== "concluida") return [false, "A execução terminou como \"" + x.estado + "\"" + (x.erro ? ": " + x.erro : "") + "."];
  const texto = dobrar(x.resposta || ""), faltam = criterio.contem.filter(t => !texto.includes(dobrar(t)));
  if (faltam.length) return [false, "A resposta não trouxe: " + faltam.join(", ") + "."];
  return [true, null];
}

export class Agentes {
  constructor({ dados, raiz, ambiente, projetos = process.env.AGENTCO_PROJETOS || ambiente?.projetos || join(raiz, "exemplos"), pastaSubagentes = process.env.AGENTCO_SUBAGENTES || join(homedir(), ".claude", "agents"), relogio = Date.now, aoMudar = () => {} }) {
    Object.assign(this, { dados, raiz, ambiente, projetos, pastaSubagentes, relogio, aoMudar });
    this.arquivo = join(dados, "agentes.json");
    const base = ambiente?.equipe || JSON.parse(readFileSync(join(raiz, "equipe", "equipe.json"), "utf8"));
    this.conhecidas = base.ferramentas_conhecidas;
    this.fichas = new Map(base.agentes.map(f => [f.especialidade, f]));
    this.problemas = new Map([...this.fichas].map(([k, f]) => [k, validarFicha(f, this.conhecidas)]));
    const salvo = existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, "utf8")) : { agentes: {} };
    this.reg = salvo.agentes || {};
    // Cada ficha ganha, uma vez só, um id de agente e um id de figura permanentes.
    for (const f of this.fichas.values()) {
      if (!Object.values(this.reg).some(a => a.especialidade === f.especialidade)) {
        const id = novoId("agt");
        this.reg[id] = { id, figura: novoId("fig"), especialidade: f.especialidade, nome: null, nomes: [], estado: "rascunho", motivo: null, verificacoes: [], criado: relogio() };
      }
    }
    // Verificação que estava rodando quando o serviço caiu não conta como aprovada.
    for (const a of Object.values(this.reg)) if (a.estado === "verificando") { a.estado = "rascunho"; a.motivo = "O serviço reiniciou durante a verificação. Verifique de novo."; }
    this.salvar();
    // Habilitados: regrava o subagente ao abrir, para o terminal usar sempre a mesma definição que o jogo usa.
    for (const a of this.lista()) if (a.estado === "habilitado") try { this.instalar(a); } catch { /* arquivo de outra origem: fica como está */ }
  }

  salvar() { mkdirSync(this.dados, { recursive: true }); const tmp = this.arquivo + ".tmp"; writeFileSync(tmp, JSON.stringify({ agentes: this.reg }, null, 2)); renameSync(tmp, this.arquivo); }
  lista() { return Object.values(this.reg).filter(a => this.fichas.has(a.especialidade)); }
  get(id) { const a = this.reg[id]; return a && this.fichas.has(a.especialidade) ? a : null; }
  porEspecialidade(esp) { return this.lista().find(a => a.especialidade === esp) || null; }
  ficha(a) { return this.fichas.get(a.especialidade); }
  nome(a) { return a.nome || this.ficha(a).nome_padrao; }
  pasta(app) { if (!/^[\w.-]{1,60}$/.test(app || "") || app === "." || app === "..") throw new Error("Aplicativo inválido."); return resolve(this.projetos, app); }

  publico() {
    return this.lista().map(a => { const f = this.ficha(a); return { id: a.id, figura: a.figura, especialidade: a.especialidade, nome: this.nome(a), nome_padrao: f.nome_padrao, estado: a.estado, motivo: a.motivo,
      problemas: this.problemas.get(a.especialidade), nomes: a.nomes.slice(-5), ultima_verificacao: a.verificacoes.at(-1) || null, ficha: f, aplicativo: f.perfil?.aplicativo || null }; });
  }

  mudar(a, campos, evento) { Object.assign(a, campos); this.salvar(); this.aoMudar({ tipo: "agente", agente: a.id, ...evento }); }

  renomear(id, texto) {
    const a = this.get(id); if (!a) throw new Error("Agente não encontrado.");
    const outros = this.lista().filter(o => o.id !== id).map(o => this.nome(o));
    const [n, erro] = texto === null ? [null, null] : validarNome(texto, outros); if (erro) throw new Error(erro);
    const antes = this.nome(a);
    a.nomes.push({ nome: antes, ate: this.relogio() });
    this.mudar(a, { nome: n && n !== this.ficha(a).nome_padrao ? n : null }, { acao: "renomeado", antes, depois: this.nome(a) });
    if (a.estado === "habilitado") this.instalar(a);
    return this.publicoDe(a);
  }
  publicoDe(a) { return this.publico().find(p => p.id === a.id); }

  // ---------- subagente do Claude Code ----------
  definicao(a) {
    const f = this.ficha(a), modelo = this.ambiente?.spec.agentes.find(item => item.id === f.especialidade)?.modelo;
    const md = this.ambiente?.instrucoes.get(f.especialidade) ?? readFileSync(join(this.raiz, "equipe", (modelo || f.especialidade) + ".md"), "utf8");
    const corpo = md.replace(/^---[\s\S]*?---\n/, "").replace(/<!--[\s\S]*?-->\n?/g, "").replaceAll("{{nome}}", this.nome(a)).trim();
    // Regra do serviço: a autorização compara o comando inteiro com os pré-aprovados da ficha. Comando composto nunca bate e vira pedido manual.
    const regra = "\n\nComo rodar comandos no serviço: você já está na pasta do aplicativo. Rode um comando simples por vez, sem `cd`, `&&`, `;`, `|` nem redirecionamento" +
      (f.ferramentas.pre_aprovadas.length ? " (estes rodam sem pedir: " + f.ferramentas.pre_aprovadas.map(p => p.replace(/^Bash\((.*):\*\)$/, "$1")).join(", ") + ")" : "") +
      ". Comando fora dessa lista pede autorização a uma pessoa e pode ser negado." +
      "\nChamado numa sessão do terminal (missão): o pedido traz a pasta do aplicativo. Se a pasta atual não for ela, leia e escreva por caminho absoluto e rode `git -C <pasta> …` ou `npm --prefix <pasta> …`; nunca use `cd`.";
    return { description: f.descricao, prompt: corpo + (this.ambiente ? "" : regra), tools: f.ferramentas.disponiveis };
  }
  arquivoSubagente(a) {
    const d = this.definicao(a);
    return "---\nname: " + a.especialidade + "\ndescription: " + d.description.replace(/\n/g, " ") + "\ntools: " + d.tools.join(", ") + "\n---\n\n" +
      MARCA + " " + a.id + " · " + a.figura + " · gerado pelo serviço; renomear o agente reescreve este arquivo -->\n" + d.prompt + "\n";
  }
  /** Copia o subagente para ~/.claude/agents/<especialidade>.md. Não sobrescreve um arquivo com esse nome que não seja do serviço. */
  instalar(a) {
    mkdirSync(this.pastaSubagentes, { recursive: true });
    const destino = join(this.pastaSubagentes, a.especialidade + ".md");
    if (existsSync(destino) && !readFileSync(destino, "utf8").includes(MARCA + " " + a.id)) throw new Error("Já existe " + destino + " que não foi criado pelo serviço. Renomeie ou apague esse arquivo antes de habilitar.");
    writeFileSync(destino, this.arquivoSubagente(a));
    return destino;
  }
  desinstalar(a) { const destino = join(this.pastaSubagentes, a.especialidade + ".md"); if (existsSync(destino) && readFileSync(destino, "utf8").includes(MARCA + " " + a.id)) unlinkSync(destino); }

  /** Perfil de execução usado pelo executor e pela regra de autorização. */
  perfil(a, aplicativo) {
    const f = this.ficha(a), app = aplicativo || f.perfil?.aplicativo, pasta = this.pasta(app);
    if (this.ambiente && app !== f.perfil?.aplicativo) throw new Error("Use o aplicativo definido na ficha.");
    return { agente: a.id, especialidade: a.especialidade, nome: this.nome(a), aplicativo: app, pasta, extras: (f.perfil?.pastas_extras || []).map(p => this.pasta(p)),
      pre_aprovadas: f.ferramentas.pre_aprovadas, escrita: f.ferramentas.escrita, rede: !!f.ferramentas.rede, definicao: { [a.especialidade]: this.definicao(a) } };
  }

  negarAntes(perfil, ferramenta, entrada) {
    return negarAntes(perfil, ferramenta, entrada);
  }

  // ---------- verificação e habilitação ----------
  podeVerificar(id) {
    const a = this.get(id); if (!a) throw new Error("Agente não encontrado.");
    if (a.estado === "verificando") throw new Error("A verificação já está rodando.");
    const p = this.problemas.get(a.especialidade); if (p.length) throw new Error("A ficha tem problemas: " + p.join("; ") + ".");
    const app = this.ficha(a).verificacao.aplicativo, pasta = this.pasta(app);
    if (!existsSync(pasta)) throw new Error("A pasta do aplicativo " + app + " não existe em " + this.projetos + ". Clone o repositório antes.");
    return a;
  }
  iniciarVerificacao(a, execucao) { this.mudar(a, { estado: "verificando", motivo: null, verificando: execucao }, { acao: "verificando", execucao }); }
  pedidoDeVerificacao(a) { return this.ficha(a).verificacao.pedido + "\n\n(Tarefa de verificação do Agent Company: só leitura. Não altere nenhum arquivo e responda em português.)"; }

  /** Fim da execução de verificação: confere o critério, habilita (instala o subagente) ou volta a rascunho com o motivo. */
  concluirVerificacao(x) {
    const a = Object.values(this.reg).find(o => o.verificando === x.id); if (!a) return null;
    const [ok, motivo] = avaliar(this.ficha(a).criterio || this.ficha(a).verificacao.criterio, x);
    const registro = { execucao: x.id, em: this.relogio(), resultado: ok ? "aprovada" : "reprovada", motivo, duracao_ms: x.uso?.duracao_ms ?? null };
    a.verificacoes.push(registro); delete a.verificando;
    if (ok) {
      try { this.instalar(a); this.mudar(a, { estado: "habilitado", motivo: null }, { acao: "habilitado" }); }
      catch (e) { this.mudar(a, { estado: "rascunho", motivo: e.message }, { acao: "reprovado" }); }
    } else this.mudar(a, { estado: "rascunho", motivo }, { acao: "reprovado" });
    return registro;
  }

  pausar(id, pausado) {
    const a = this.get(id); if (!a) throw new Error("Agente não encontrado.");
    if (pausado) { if (a.estado !== "habilitado") throw new Error("Só dá para pausar um agente habilitado."); this.desinstalar(a); this.mudar(a, { estado: "pausado" }, { acao: "pausado" }); }
    else { if (a.estado !== "pausado") throw new Error("Esse agente não está pausado."); this.instalar(a); this.mudar(a, { estado: "habilitado" }, { acao: "retomado" }); }
    return this.publicoDe(a);
  }
}
