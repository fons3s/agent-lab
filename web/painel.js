// Painel: equipe, estações, pedidos, autorizações, desempenho e acesso remoto. Mostra só o que o serviço afirma.
import { conectarAoVivo, trabalhos } from "./ao-vivo.js";
import { pessoa } from "./sprites.js";
import { TEMA, sementeAtual, carregarTema } from "./tema.js";
const $ = id => document.getElementById(id);
let token = "";
try { token = (location.hash.match(/token=([\w-]+)/) || [])[1] || sessionStorage.getItem("agentco_token") || ""; if (token) sessionStorage.setItem("agentco_token", token); } catch { /* sem armazenamento: usa só o endereço */ }
if (location.hash) history.replaceState(null, "", location.pathname); // o token não fica à vista na barra
let estado = null, aoVivo;

const ROTULO = { na_fila: "na fila, esperando estação", preparando: "indo para a estação…", executando: "trabalhando na estação", aguardando_autorizacao: "esperando sua decisão", concluida: "voltou: concluída", parcial: "voltou: parcial", cancelada: "cancelada", falha: "voltou: falhou", limite: "parou: limite do plano", interrompida: "interrompida", encerrada: "encerrada no terminal" };

let eu = null; // { local: true } no computador principal; { nome, papel } num aparelho pareado
async function api(caminho, corpo) {
  const headers = { "Content-Type": "application/json" }; if (token) headers.Authorization = "Bearer " + token; // fora do computador principal vale o cookie seguro
  const r = await fetch(caminho, { method: corpo ? "POST" : "GET", headers, credentials: "same-origin", body: corpo ? JSON.stringify(corpo) : undefined });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.erro || "Erro " + r.status); return d;
}

async function iniciar() {
  try { eu = await api("/api/eu"); }
  catch (e) {
    // O servidor diz o que falta: token (no computador principal) ou pareamento (fora). A página não tenta adivinhar pelo endereço.
    if (/Token/.test(e.message)) { $("semToken").hidden = false; return; }
    $("parear").hidden = false; if (!/pareado/.test(e.message)) alertaParear(e.message); return;
  }
  const ambiente = await carregarTema(token);
  if (ambiente) {
    document.title = $("titulo").textContent = TEMA.nome + " · painel";
    $("autonomia").textContent = "Autonomia: " + ambiente.autonomia.nivel.replace("autonomo", "autônomo");
    $("linkMundo").hidden = !ambiente.telas.ativas.includes("mundo");
    const blocos = new Map([...$("mundo").querySelectorAll("[data-bloco]")].map(bloco => [bloco.dataset.bloco, bloco]));
    for (const [id, bloco] of blocos) bloco.hidden = !ambiente.telas.blocos.includes(id) || (id === "aparelhos" && !eu.local);
    for (const id of ambiente.telas.blocos) $("mundo").append(blocos.get(id));
    if (ambiente.tema.cores) $("aplicativo").querySelector('[value="app-demo"]').remove();
  }
  SEMENTE = sementeAtual();
  $("sementeInfo").textContent = "semente: " + SEMENTE;
  $("mundo").hidden = false;
  if (eu.local) { $("acesso").hidden = false; carregarAcesso(); setInterval(carregarAcesso, 5000); }
  else {
    const ate = new Date(eu.expira).toLocaleDateString("pt-BR");
    $("remotoInfo").hidden = false;
    $("remotoInfo").replaceChildren(el("span", { textContent: "Navegador pareado: " + eu.nome + " · papel " + eu.papel + " · vale até " + ate + ". " }), el("button", { className: "perigo", textContent: "Sair e despareá-lo", onclick: async () => { await api("/api/sair", {}).catch(() => {}); location.reload(); } }));
    $("secPedido").hidden = eu.papel !== "comandar";
  }
  conectar();
  carregarMetricas(); setInterval(carregarMetricas, 10_000);
}
const alertaParear = m => { $("erroParear").textContent = m; $("erroParear").hidden = !m; };
$("formParear").addEventListener("submit", async ev => {
  ev.preventDefault(); alertaParear("");
  try { await api("/api/parear", { codigo: $("codigo").value, nome: $("nomeAparelho").value || "Aparelho" }); location.reload(); } catch (e) { alertaParear(e.message); }
});

// ---------- gestão do acesso remoto (só aparece no computador principal) ----------
const dataHora = ms => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const ROT_REG = { remoto_ligado: "acesso remoto ligado", remoto_desligado: "acesso remoto desligado", codigo_gerado: "código gerado", codigo_errado: "código errado digitado", pareamento_bloqueado: "pareamento bloqueado (5 erros)", pareado: "aparelho pareado", revogado_em_casa: "aparelho revogado no computador principal", saiu_pelo_aparelho: "aparelho saiu", papel_alterado: "papel alterado" };
async function carregarAcesso() {
  let a; try { a = await api("/api/acesso"); } catch { return; }
  $("acessoEstado").className = "pilula " + (a.remoto ? "on" : "off"); $("acessoEstado").lastElementChild.textContent = a.remoto ? "ligado" : "desligado";
  $("acessoLigar").textContent = a.remoto ? "Desligar acesso remoto" : "Ligar acesso remoto"; $("acessoLigar").className = a.remoto ? "perigo" : "primario";
  $("acessoLigar").onclick = () => api("/api/acesso/remoto", { ligado: !a.remoto }).then(carregarAcesso);
  $("acessoPorta").textContent = "Porta para o Funnel: " + a.portaRemota + " (tailscale funnel --bg " + a.portaRemota + ")" + (a.bloqueado ? " · pareamento bloqueado: gere um código novo" : "");
  $("acessoLigado").hidden = !a.remoto; if (!a.remoto) $("codigoGerado").hidden = true;
  $("aparelhos").replaceChildren(...(a.aparelhos.length ? a.aparelhos.map(x => el("div", { className: "aparelho" },
    el("span", {}, el("strong", { textContent: x.nome }), el("small", { textContent: " · " + x.papel + " · último acesso " + dataHora(x.ultimo) + (x.origem ? " de " + x.origem : "") + " · vence " + dataHora(x.expira) })),
    el("span", { className: "linha" },
      el("button", { textContent: x.papel === "ver" ? "Permitir comandar" : "Só ver", onclick: () => api("/api/acesso/aparelhos/" + x.id + "/papel", { papel: x.papel === "ver" ? "comandar" : "ver" }).then(carregarAcesso) }),
      el("button", { className: "perigo", textContent: "Revogar", onclick: () => api("/api/acesso/aparelhos/" + x.id + "/revogar", {}).then(carregarAcesso) }))))
    : [el("p", { className: "dica", textContent: "Nenhum aparelho pareado." })]));
  $("registro").replaceChildren(...a.registro.map(r => el("div", { textContent: dataHora(r.em) + " · " + (ROT_REG[r.tipo] || r.tipo) + (r.nome ? " · " + r.nome : "") + (r.origem ? " · " + r.origem : "") })));
}
$("formCodigo").addEventListener("submit", async ev => {
  ev.preventDefault();
  try {
    const c = await api("/api/acesso/codigos", { papel: $("papel").value, validade: $("validade").value, duracao: $("duracao").value });
    $("codigoGerado").hidden = false;
    $("codigoGerado").replaceChildren(el("div", { className: "codigo", textContent: c.codigo }), el("small", { textContent: "Papel " + c.papel + " · digite no outro navegador até " + dataHora(c.expira) + ". Vale uma vez só. Não envie por mensagem; anote." }));
    carregarAcesso();
  } catch (e) { $("codigoGerado").hidden = false; $("codigoGerado").textContent = e.message; }
});

function conectar() {
  aoVivo = conectarAoVivo({
    token,
    aoEstado: novo => { estado = novo; desenhar(); },
    aoSituacao: (texto, ok, status) => {
      $("conexao").className = "pilula " + (ok ? "on" : "off");
      $("conexao").lastElementChild.textContent = texto;
      if (status && eu.local) $("semToken").hidden = false;
      else if (status) { $("parear").hidden = false; alertaParear("Acesso ao serviço recusado."); }
    }
  });
}

const el = (tag, props = {}, ...filhos) => { const n = Object.assign(document.createElement(tag), props); for (const f of filhos) if (f != null) n.append(f); return n; };
const tempo = ms => ms == null ? "" : ms < 60000 ? Math.round(ms / 1000) + " s" : Math.round(ms / 60000) + " min";

function desenhar() {
  if (!estado) return;
  const exec = new Map(estado.execucoes.map(x => [x.id, x]));
  // limite do plano
  $("limite").hidden = !estado.limite;
  if (estado.limite) {
    const ate = typeof estado.limite.ate === "number" ? new Date(estado.limite.ate).toLocaleString("pt-BR") : estado.limite.ate;
    $("limite").replaceChildren("O limite do seu plano foi atingido. " + (ate ? "Previsão de liberação: " + ate + ". " : "") + "Pedidos novos ficam na fila. ", el("button", { textContent: "Já liberou, continuar", onclick: () => api("/api/limite/liberar", {}) }));
  }
  // estações
  const box = $("estacoes");
  for (const est of estado.estacoes) {
    let card = box.querySelector(`[data-id="${est.id}"]`);
    if (!card) { card = el("div", { className: "estacao" }, el("canvas", { width: 96, height: 72 }), el("div", { className: "estado" }), el("div", { className: "marcos" })); card.dataset.id = est.id; box.append(card); }
    const x = est.execucao ? exec.get(est.execucao) : estado.execucoes.find(e => e.estacao === est.id);
    card.querySelector("canvas").dataset.esp = est.execucao && x ? (estado.agentes || []).find(a => a.id === x.agente)?.especialidade || "" : "";
    card.querySelector("canvas").dataset.modo = !est.execucao ? (x && x.estado === "concluida" ? "voltou" : "parado") : x?.estado === "aguardando_autorizacao" ? "espera" : x?.estado === "preparando" ? "entrando" : "dentro";
    card.querySelector(".estado").textContent = (est.id.replace("est_", "Estação ")) + " · " + (est.execucao ? ROTULO[x?.estado] || x?.estado : "livre");
    card.querySelector(".marcos").replaceChildren(...Array.from({ length: x?.marcos || 0 }, () => el("span", { className: "marco", title: "etapa concluída" })));
  }
  // sessões para continuar
  const sel = $("sessao"), atual = sel.value;
  sel.replaceChildren(el("option", { value: "", textContent: "nova sessão" }), ...estado.sessoes.filter(s => s.controlada).map(s => el("option", { value: s.id, textContent: "continuar " + s.id.slice(0, 8) })));
  sel.value = atual;
  // autorizações
  const podeComandar = !eu || eu.local || eu.papel === "comandar";
  const autorizacoes = podeComandar ? estado.autorizacoes : [];
  $("autorizacoes").replaceChildren(...(autorizacoes.length ? autorizacoes.map(a => el("div", { className: "aut" },
    el("strong", { textContent: "O agente quer usar: " + a.ferramenta }), el("pre", { textContent: a.entrada }),
    el("div", { className: "linha" }, el("button", { className: "primario", textContent: "Permitir uma vez", onclick: () => responder(a.id, "permitir") }), el("button", { className: "perigo", textContent: "Negar", onclick: () => responder(a.id, "negar") })))) : [el("p", { className: "dica", textContent: "Nenhuma autorização pendente." })]));
  // execuções do jogo
  const lista = estado.execucoes.filter(x => x.origem === "jogo");
  $("execucoes").replaceChildren(...(lista.length ? lista.map(cartao) : [el("p", { className: "dica", textContent: "Nenhuma ainda." })]));
  const term = estado.execucoes.filter(x => x.origem === "terminal");
  if (term.length) $("terminal").replaceChildren(...term.map(cartao));
  desenharEquipe(podeComandar);
}

// ---------- equipe ----------
const ROT_EST = { rascunho: "rascunho", verificando: "verificando…", habilitado: "habilitado", pausado: "pausado" };
const ITENS = [["1. Objetivo", f => f.objetivo], ["2. Responsabilidades", f => f.responsabilidades], ["3. Fora do escopo", f => f.fora_do_escopo], ["4. Gatilhos", f => f.gatilhos],
  ["5. Entrada necessária", f => f.entrada_necessaria], ["6. Ferramentas e permissões", f => [f.ferramentas.disponiveis.join(", "), "sem pedir: " + (f.ferramentas.pre_aprovadas.join(", ") || "nada"), "pode alterar: " + (f.ferramentas.escrita.join(", ") || "nada"), "rede: " + (f.ferramentas.rede ? "sim" : "não")]],
  ["7. Entregas e conclusão", f => f.entregas_e_conclusao], ["8. Dependências", f => Object.entries(f.dependencias).map(([k, v]) => k.replace(/_/g, " ") + ": " + [].concat(v).join("; "))],
  ["9. Quando pedir ajuda", f => f.quando_pedir_ajuda], ["10. Personagem", f => f.personagem.descricao], ["Tarefa de verificação", f => [f.verificacao.pedido, "passa quando: " + f.verificacao.explicacao]]];
const nomeAgente = id => id === "agt_teste" ? "personagem de teste" : id === "agt_terminal" ? null : estado?.agentes?.find(a => a.id === id)?.nome;
const nomeEsp = esp => estado?.agentes?.find(a => a.especialidade === esp)?.nome || esp;
const alertaEquipe = m => { $("erroEquipe").textContent = m; $("erroEquipe").hidden = !m; };
const agir = (caminho, corpo) => api(caminho, corpo).then(() => alertaEquipe("")).catch(e => alertaEquipe(e.message));
function desenharEquipe(podeComandar) {
  const box = $("equipe");
  for (const a of estado.agentes || []) {
    let c = box.querySelector(`[data-id="${a.id}"]`);
    if (!c) {
      c = el("article", { className: "agente" }); c.dataset.id = a.id;
      const cv = el("canvas", { width: 100, height: 112 }); cv.dataset.esp = a.especialidade;
      const form = el("form", { className: "renomear", hidden: true }, el("input", { maxLength: 24, "aria-label": "Novo nome" }), el("button", { type: "submit", className: "primario", textContent: "Salvar" }),
        el("button", { type: "button", textContent: "Nome padrão", onclick: () => agir("/api/agentes/" + a.id + "/nome", { padrao: true }).then(() => form.hidden = true) }));
      form.onsubmit = ev => { ev.preventDefault(); agir("/api/agentes/" + a.id + "/nome", { nome: form.querySelector("input").value }).then(() => { if ($("erroEquipe").hidden) form.hidden = true; }); };
      c.append(el("div", { className: "cab" }, cv, el("div", { style: "display:grid;gap:4px;min-width:0" }, el("div", { className: "nome" }), el("small", { className: "papel" }), el("span", { className: "situacao" }))), form,
        el("small", { className: "motivo" }), el("div", { className: "linha acoes" }), el("details", {}, el("summary", {}, el("small", { textContent: "Ficha (10 itens)" })), el("dl", { className: "ficha" })));
      box.append(c);
    }
    const nomeBox = c.querySelector(".nome"), form = c.querySelector(".renomear");
    nomeBox.replaceChildren(el("strong", { textContent: a.nome }), podeComandar ? el("button", { className: "lapis", type: "button", textContent: "✎", "aria-label": "Renomear " + a.nome, onclick: () => { form.hidden = !form.hidden; form.querySelector("input").value = a.nome; if (!form.hidden) form.querySelector("input").focus(); } }) : null);
    c.querySelector(".papel").textContent = a.especialidade + (a.aplicativo ? " · " + a.aplicativo : "") + (a.nome !== a.nome_padrao ? " · antes " + a.nome_padrao : "");
    c.querySelector(".situacao").replaceChildren(el("span", { className: "est " + a.estado, textContent: ROT_EST[a.estado] || a.estado }));
    const v = a.ultima_verificacao;
    c.querySelector(".motivo").textContent = a.problemas?.length ? "Ficha com problemas: " + a.problemas.join("; ") : a.motivo ? a.motivo : v ? "Última verificação: " + v.resultado + " em " + dataHora(v.em) : "Ainda não verificado.";
    c.querySelector(".motivo").className = "motivo" + (a.motivo || a.problemas?.length ? " erro" : "");
    const acoes = c.querySelector(".acoes"); acoes.replaceChildren();
    if (podeComandar) {
      if (a.estado !== "verificando") acoes.append(el("button", { className: a.estado === "habilitado" ? "" : "primario", textContent: a.estado === "habilitado" ? "Verificar de novo" : "Rodar verificação", onclick: () => agir("/api/agentes/" + a.id + "/verificar", {}) }));
      if (a.estado === "habilitado") acoes.append(el("button", { textContent: "Pausar", onclick: () => agir("/api/agentes/" + a.id + "/pausar", { pausado: true }) }));
      if (a.estado === "pausado") acoes.append(el("button", { textContent: "Retomar", onclick: () => agir("/api/agentes/" + a.id + "/pausar", { pausado: false }) }));
    }
    const dl = c.querySelector(".ficha"); if (!dl.childElementCount) for (const [rot, ler] of ITENS) { const val = ler(a.ficha); dl.append(el("dt", { textContent: rot }), el("dd", { textContent: [].concat(val).join(" · ") })); }
    c.querySelector("canvas").dataset.repouso = a.estado === "habilitado" ? "parado" : "dormindo";
  }
  // "Para quem": personagem de teste + habilitados
  const sel = $("agente"), atual = sel.value;
  sel.replaceChildren(el("option", { value: "agt_teste", textContent: "personagem de teste (pasta de teste)" }), ...(estado.agentes || []).filter(a => a.estado === "habilitado").map(a => el("option", { value: a.id, textContent: a.nome + " · " + a.especialidade })));
  sel.value = [...sel.options].some(o => o.value === atual) ? atual : "agt_teste";
  $("aplicativo").disabled = sel.value === "agt_teste";
}
$("agente").addEventListener("change", () => { $("aplicativo").disabled = $("agente").value === "agt_teste"; });

function cartao(x) {
  const uso = x.uso ? [x.uso.turnos != null && x.uso.turnos + " turnos", tempo(x.uso.duracao_ms), x.uso.tokens && (x.uso.tokens.entrada + x.uso.tokens.saida) + " tokens"].filter(Boolean).join(" · ") : "";
  return el("div", { className: "exec" },
    el("div", { className: "topo" }, el("strong", { textContent: x.texto.slice(0, 90) }), el("span", { className: "tag " + x.estado, textContent: (x.incerto ? "sem notícias · " : "") + (ROTULO[x.estado] || x.estado) })),
    el("small", { textContent: [nomeAgente(x.agente) && "para " + nomeAgente(x.agente) + (x.aplicativo ? " no " + x.aplicativo : ""), x.verificacao && "verificação", x.marcos + " marco(s)", x.etapas.map(e => "✔ " + e.titulo).join("  "), uso, x.sessao && "sessão " + x.sessao.slice(0, 8)].filter(Boolean).join(" · ") }),
    x.ajudantes?.length ? el("small", { textContent: "Chamou: " + x.ajudantes.map(j => (j.agente ? nomeAgente(j.agente) : nomeEsp(j.especialidade)) + (j.fase === "fim" ? " ✔" : " (trabalhando)")).join(", ") }) : null,
    ...(x.negadas || []).map(n => el("div", { className: "dica", textContent: "Negado pela ficha: " + n.motivo })),
    x.erro ? el("div", { className: "erro", textContent: x.erro }) : null,
    x.atencao && !["concluida", "falha"].includes(x.estado) ? el("div", { className: "dica", textContent: "Atenção: " + x.atencao }) : null,
    x.resposta ? el("div", { className: "resposta", textContent: x.resposta }) : null,
    (!eu || eu.local || eu.papel === "comandar") && x.origem === "jogo" && !["concluida", "parcial", "cancelada", "falha", "limite", "interrompida"].includes(x.estado) ? el("div", {}, el("button", { className: "perigo", textContent: "Cancelar", onclick: () => api("/api/execucoes/" + x.id + "/cancelar", {}).catch(e => alerta(e.message)) })) : null);
}

const alerta = m => { $("erroForm").textContent = m; $("erroForm").hidden = !m; };
const responder = async (id, decisao) => {
  const erro = $("erroAutorizacao");
  erro.hidden = true;
  try { await api("/api/autorizacoes/" + id, { decisao }); }
  catch (e) { erro.textContent = e.message; erro.hidden = false; }
};
$("form").addEventListener("submit", async ev => {
  ev.preventDefault(); alerta("");
  const texto = $("texto").value.trim(); if (!texto) return alerta("Escreva o pedido.");
  const agente = $("agente").value, aplicativo = $("aplicativo").value;
  try { await api("/api/pedidos", { texto, sessao: $("sessao").value || undefined, agente: agente !== "agt_teste" ? agente : undefined, aplicativo: agente !== "agt_teste" && aplicativo ? aplicativo : undefined }); $("texto").value = ""; } catch (e) { alerta(e.message); }
});

// ---------- desempenho (/api/metricas) ----------
const pct = v => v == null ? "–" : v + "%";
async function carregarMetricas() {
  let m; try { m = await api("/api/metricas"); } catch { return; }
  const t = m.total, a = m.autorizacoes;
  if (!t.execucoes) return;
  const kpi = (v, r) => el("div", { className: "kpi" }, el("b", { textContent: v }), el("small", { textContent: r }));
  const linhas = m.agentes.map(g => el("tr", {}, ...[g.nome, g.execucoes, g.ativas, g.concluidas, g.parciais + g.falhas, pct(g.taxa_conclusao), tempo(g.duracao_mediana_ms) || "–", tempo(g.duracao_p90_ms) || "–", g.turnos, g.tokens.entrada + g.tokens.saida, g.ferramentas, g.marcos].map(v => el("td", { textContent: String(v) }))));
  $("desempenho").replaceChildren(
    el("div", { className: "kpis" }, kpi(t.execucoes, "execuções"), kpi(pct(t.taxa_conclusao), "concluídas"), kpi(tempo(t.duracao_mediana_ms) || "–", "duração mediana"), kpi(a.pedidas, "autorizações pedidas"),
      kpi(a.negadas + a.negadas_pela_ficha, "negadas (" + a.negadas_pela_ficha + " pela ficha)"), kpi(tempo(a.espera_mediana_ms) || "–", "espera mediana por você"), kpi(m.estacoes.ocupadas + "/" + m.estacoes.total, "estações ocupadas · fila " + m.estacoes.fila)),
    el("table", { className: "metricas" }, el("thead", {}, el("tr", {}, ...["Agente", "Execuções", "Ativas", "Concluídas", "Parciais/falhas", "Taxa", "Mediana", "p90", "Turnos", "Tokens", "Ferramentas", "Marcos"].map(h => el("th", { textContent: h })))), el("tbody", {}, ...linhas)));
}

// ---------- personagens sorteados (web/sprites.js) e estações desenhadas em pixel ----------
let SEMENTE = sementeAtual();
const trocarSemente = s => { try { if (s) localStorage.setItem("agentco_semente", s); else localStorage.removeItem("agentco_semente"); } catch { /* sem armazenamento */ } location.reload(); };
$("sortear").onclick = () => trocarSemente(Math.random().toString(36).slice(2, 8));
$("sementePadrao").onclick = () => trocarSemente(null);
const geradores = new Map(), cacheSprite = new Map();
function gerador(esp) {
  if (!geradores.has(esp)) { const a = estado?.agentes?.find(x => x.especialidade === esp); geradores.set(esp, pessoa(SEMENTE + ":" + (a?.ficha?.personagem?.semente || esp))); }
  return geradores.get(esp);
}
function sprite(esp, f, parado, piscar) {
  const chave = esp + "|" + f + "|" + parado + "|" + piscar; let d = cacheSprite.get(chave);
  if (!d) { d = gerador(esp)({ f, parado, piscar }); if (cacheSprite.size > 800) cacheSprite.clear(); cacheSprite.set(chave, d); }
  return d;
}
const C = TEMA.cores;
function pixel(c, x, y, w, h, cor) { c.fillStyle = cor; c.fillRect(Math.round(x), Math.round(y), w, h); }
function mesa(c, ligada, espera) {
  pixel(c, 44, 44, 50, 14, C.placaFundo); pixel(c, 46, 46, 46, 5, C.mesaTampo); pixel(c, 46, 51, 46, 5, C.mesa);
  pixel(c, 50, 58, 3, 6, C.placaFundo); pixel(c, 85, 58, 3, 6, C.placaFundo);
  pixel(c, 57, 20, 24, 20, C.placaFundo); pixel(c, 59, 22, 20, 15, ligada ? (espera ? C.luzEspera : C.telaLigada) : C.tela);
  if (ligada) for (let k = 0; k < 3; k++) pixel(c, 61, 24 + k * 4, 6 + k * 3, 2, espera ? C.placaFundo : C.placaFriso);
  pixel(c, 67, 40, 4, 4, C.placaFundo);
}
function desenharAgentes(q) {
  const ocupados = estado && trabalhos(estado, aoVivo?.agoraServidor() ?? estado.agora);
  for (const cv of document.querySelectorAll(".agente canvas")) {
    const modo = ocupados?.has(cv.closest(".agente").dataset.id) ? "trabalhando" : cv.dataset.repouso;
    const c = cv.getContext("2d"); c.clearRect(0, 0, cv.width, cv.height);
    const f = modo === "trabalhando" ? (q % 8) / 2 : (q % 16) / 4, d = sprite(cv.dataset.esp, f, modo !== "trabalhando", q % 37 < 2 || modo === "dormindo");
    d.pintar(c, Math.round((cv.width - d.w * 2) / 2), cv.height - d.h * 2 - 4, 2, modo === "dormindo" ? 0.55 : 1);
  }
}
const posicao = new WeakMap();
function quadro(f) {
  if (f % 5 === 0) desenharAgentes(Math.floor(f / 5));
  for (const cv of document.querySelectorAll(".estacao canvas")) {
    const c = cv.getContext("2d"), modo = cv.dataset.modo || "parado";
    c.clearRect(0, 0, 96, 72); pixel(c, 0, 64, 96, 8, C.piso2); pixel(c, 0, 64, 96, 1, C.pisoJunta);
    let px = posicao.get(cv) ?? 14;
    const alvo = modo === "entrando" || modo === "dentro" || modo === "espera" ? 56 : 14;
    px += Math.sign(alvo - px) * Math.min(1, Math.abs(alvo - px)); posicao.set(cv, px);
    const ligada = (modo === "dentro" || modo === "espera") && px >= 54;
    mesa(c, ligada, modo === "espera");
    const d = cv.dataset.esp ? sprite(cv.dataset.esp, (f >> 3) % 8 / 2, modo === "parado" || ligada, false) : null;
    if (d) {
      const e = .9, topo = 66 - d.h * e; c.save(); c.translate(px - 14, topo); c.scale(e, e); d.pintar(c, 0, 0, 1); c.restore();
      if (modo === "espera") { pixel(c, px + 2, topo - 10, 5, 8, C.placaFundo); pixel(c, px + 3, topo - 9, 3, 4, C.luzTrabalho); pixel(c, px + 3, topo - 4, 3, 2, C.luzTrabalho); } // "!" de atenção
    }
  }
  requestAnimationFrame(() => quadro(f + 1));
}
iniciar(); requestAnimationFrame(() => quadro(0));
