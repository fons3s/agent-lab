// Painel: equipe, estações, pedidos, autorizações, desempenho e acesso remoto. Mostra só o que o serviço afirma.
import { conectarAoVivo, trabalhos } from "./ao-vivo.js";
import { pessoa } from "./sprites.js";
import { TEMA, sementeAtual, carregarTema } from "./tema.js";
import { t, idioma, definirPreferencias, carregar, aplicarDOM, fmtNumero, fmtData, fmtDataHora } from "./i18n.js";
const $ = id => document.getElementById(id);
let token = "";
try { token = (location.hash.match(/token=([\w-]+)/) || [])[1] || sessionStorage.getItem("agentco_token") || ""; if (token) sessionStorage.setItem("agentco_token", token); } catch { /* sem armazenamento: usa só o endereço */ }
if (location.hash) history.replaceState(null, "", location.pathname); // o token não fica à vista na barra
let estado = null, aoVivo;

const ROTULO = { get na_fila() { return t("painel.rotulo.na_fila"); }, get preparando() { return t("painel.rotulo.preparando"); }, get executando() { return t("painel.rotulo.executando"); }, get aguardando_autorizacao() { return t("painel.rotulo.aguardando_autorizacao"); }, get concluida() { return t("painel.rotulo.concluida"); }, get parcial() { return t("painel.rotulo.parcial"); }, get cancelada() { return t("painel.rotulo.cancelada"); }, get falha() { return t("painel.rotulo.falha"); }, get limite() { return t("painel.rotulo.limite"); }, get interrompida() { return t("painel.rotulo.interrompida"); }, get encerrada() { return t("painel.rotulo.encerrada"); } };

const rotPapel = papel => papel === "ver" ? t("painel.papel.ver") : papel === "comandar" ? t("painel.papel.comandar") : papel;
const rotNivel = nivel => ({ get observar() { return t("painel.nivel.observar"); }, get perguntar() { return t("painel.nivel.perguntar"); }, get equilibrado() { return t("painel.nivel.equilibrado"); }, get autonomo() { return t("painel.nivel.autonomo"); } })[nivel] || nivel;
let eu = null; // { local: true } no computador principal; { nome, papel } num aparelho pareado
async function api(caminho, corpo) {
  const headers = { "Content-Type": "application/json" }; if (token) headers.Authorization = "Bearer " + token; // fora do computador principal vale o cookie seguro
  const r = await fetch(caminho, { method: corpo ? "POST" : "GET", headers, credentials: "same-origin", body: corpo ? JSON.stringify(corpo) : undefined });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.erro || t("painel.erro", { status: r.status })); return d;
}

async function iniciar() {
  try { definirPreferencias({ locale: localStorage.getItem("agentco_idioma") }); } catch { /* sem armazenamento */ }
  await carregar("painel");
  document.documentElement.lang = idioma();
  aplicarDOM();
  $("idioma").value = idioma();
  $("idioma").onchange = () => {
    const locale = $("idioma").value;
    definirPreferencias({ locale });
    try { localStorage.setItem("agentco_idioma", locale); } catch { /* sem armazenamento */ }
    // shortcut: recarrega ao trocar idioma
    location.reload();
  };
  try { eu = await api("/api/eu"); }
  catch (e) {
    // O servidor diz o que falta: token (no computador principal) ou pareamento (fora). A página não tenta adivinhar pelo endereço.
    if (/Token/.test(e.message)) { $("semToken").hidden = false; return; }
    $("parear").hidden = false; if (!/pareado/.test(e.message)) alertaParear(e.message); return;
  }
  const ambiente = await carregarTema(token);
  if (ambiente) {
    document.title = $("titulo").textContent = t("painel.titulo", { nome: TEMA.nome });
    $("autonomia").textContent = t("painel.autonomia", { nivel: rotNivel(ambiente.autonomia.nivel) });
    $("linkMundo").hidden = !ambiente.telas.ativas.includes("mundo");
    const blocos = new Map([...$("mundo").querySelectorAll("[data-bloco]")].map(bloco => [bloco.dataset.bloco, bloco]));
    for (const [id, bloco] of blocos) bloco.hidden = !ambiente.telas.blocos.includes(id) || (id === "aparelhos" && !eu.local);
    for (const id of ambiente.telas.blocos) $("mundo").append(blocos.get(id));
    if (ambiente.tema.cores) $("aplicativo").querySelector('[value="app-demo"]').remove();
  }
  SEMENTE = sementeAtual();
  $("sementeInfo").textContent = t("painel.semente", { semente: SEMENTE });
  $("mundo").hidden = false;
  if (eu.local) { $("acesso").hidden = false; carregarAcesso(); setInterval(carregarAcesso, 5000); }
  else {
    const ate = fmtData(eu.expira, { year: "numeric", month: "numeric", day: "numeric" });
    $("remotoInfo").hidden = false;
    $("remotoInfo").replaceChildren(el("span", { textContent: t("painel.pareado", { nome: eu.nome, papel: rotPapel(eu.papel), ate }) }), el("button", { className: "perigo", textContent: t("painel.sair"), onclick: async () => { await api("/api/sair", {}).catch(() => {}); location.reload(); } }));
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
const dataHora = fmtDataHora;
const ROT_REG = { get remoto_ligado() { return t("painel.rot_reg.remoto_ligado"); }, get remoto_desligado() { return t("painel.rot_reg.remoto_desligado"); }, get codigo_gerado() { return t("painel.rot_reg.codigo_gerado"); }, get codigo_errado() { return t("painel.rot_reg.codigo_errado"); }, get pareamento_bloqueado() { return t("painel.rot_reg.pareamento_bloqueado"); }, get pareado() { return t("painel.rot_reg.pareado"); }, get revogado_em_casa() { return t("painel.rot_reg.revogado_em_casa"); }, get saiu_pelo_aparelho() { return t("painel.rot_reg.saiu_pelo_aparelho"); }, get papel_alterado() { return t("painel.rot_reg.papel_alterado"); } };
async function carregarAcesso() {
  let a; try { a = await api("/api/acesso"); } catch { return; }
  $("acessoEstado").className = "pilula " + (a.remoto ? "on" : "off"); $("acessoEstado").lastElementChild.textContent = a.remoto ? t("painel.ligado") : t("painel.desligado");
  $("acessoLigar").textContent = a.remoto ? t("painel.desligar") : t("painel.ligar"); $("acessoLigar").className = a.remoto ? "perigo" : "primario";
  $("acessoLigar").onclick = () => api("/api/acesso/remoto", { ligado: !a.remoto }).then(carregarAcesso);
  $("acessoPorta").textContent = t("painel.porta", { porta: a.portaRemota }) + (a.bloqueado ? t("painel.bloqueado") : "");
  $("acessoLigado").hidden = !a.remoto; if (!a.remoto) $("codigoGerado").hidden = true;
  $("aparelhos").replaceChildren(...(a.aparelhos.length ? a.aparelhos.map(x => el("div", { className: "aparelho" },
    el("span", {}, el("strong", { textContent: x.nome }), el("small", { textContent: t("painel.aparelho", { papel: rotPapel(x.papel), ultimo: dataHora(x.ultimo), origem: x.origem ? t("painel.origem", { origem: x.origem }) : "", expira: dataHora(x.expira) }) })),
    el("span", { className: "linha" },
      el("button", { textContent: x.papel === "ver" ? t("painel.permitirComandar") : t("painel.soVer"), onclick: () => api("/api/acesso/aparelhos/" + x.id + "/papel", { papel: x.papel === "ver" ? "comandar" : "ver" }).then(carregarAcesso) }),
      el("button", { className: "perigo", textContent: t("painel.revogar"), onclick: () => api("/api/acesso/aparelhos/" + x.id + "/revogar", {}).then(carregarAcesso) }))))
    : [el("p", { className: "dica", textContent: t("painel.nenhumAparelho") })]));
  $("registro").replaceChildren(...a.registro.map(r => el("div", { textContent: dataHora(r.em) + " · " + (ROT_REG[r.tipo] || r.tipo) + (r.nome ? " · " + r.nome : "") + (r.origem ? " · " + r.origem : "") })));
}
$("formCodigo").addEventListener("submit", async ev => {
  ev.preventDefault();
  try {
    const c = await api("/api/acesso/codigos", { papel: $("papel").value, validade: $("validade").value, duracao: $("duracao").value });
    $("codigoGerado").hidden = false;
    $("codigoGerado").replaceChildren(el("div", { className: "codigo", textContent: c.codigo }), el("small", { textContent: t("painel.codigoGerado", { papel: rotPapel(c.papel), expira: dataHora(c.expira) }) }));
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
      else if (status) { $("parear").hidden = false; alertaParear(t("painel.acessoRecusado")); }
    }
  });
}

const el = (tag, props = {}, ...filhos) => { const n = Object.assign(document.createElement(tag), props); if (props["aria-label"]) n.setAttribute("aria-label", props["aria-label"]); for (const f of filhos) if (f != null) n.append(f); return n; };
const tempo = ms => ms == null ? "" : ms < 60000 ? t("painel.segundos", { n: fmtNumero(Math.round(ms / 1000)) }) : t("painel.minutos", { n: fmtNumero(Math.round(ms / 60000)) });

function desenhar() {
  if (!estado) return;
  const exec = new Map(estado.execucoes.map(x => [x.id, x]));
  // limite do plano
  $("limite").hidden = !estado.limite;
  if (estado.limite) {
    const ate = typeof estado.limite.ate === "number" ? fmtDataHora(estado.limite.ate, { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }) : estado.limite.ate;
    $("limite").replaceChildren(t("painel.limite") + (ate ? t("painel.previsao", { ate }) : "") + t("painel.fila"), el("button", { textContent: t("painel.liberar"), onclick: () => api("/api/limite/liberar", {}) }));
  }
  // estações
  const box = $("estacoes");
  for (const est of estado.estacoes) {
    let card = box.querySelector(`[data-id="${est.id}"]`);
    if (!card) { card = el("div", { className: "estacao" }, el("canvas", { width: 96, height: 72 }), el("div", { className: "estado" }), el("div", { className: "marcos" })); card.dataset.id = est.id; box.append(card); }
    const x = est.execucao ? exec.get(est.execucao) : estado.execucoes.find(e => e.estacao === est.id);
    card.querySelector("canvas").dataset.esp = est.execucao && x ? (estado.agentes || []).find(a => a.id === x.agente)?.especialidade || "" : "";
    card.querySelector("canvas").dataset.modo = !est.execucao ? (x && x.estado === "concluida" ? "voltou" : "parado") : x?.estado === "aguardando_autorizacao" ? "espera" : x?.estado === "preparando" ? "entrando" : "dentro";
    card.querySelector(".estado").textContent = t("painel.estacao", { id: est.id.replace("est_", "") }) + " · " + (est.execucao ? ROTULO[x?.estado] || x?.estado : t("painel.livre"));
    card.querySelector(".marcos").replaceChildren(...Array.from({ length: x?.marcos || 0 }, () => el("span", { className: "marco", title: t("painel.etapa") })));
  }
  // sessões para continuar
  const sel = $("sessao"), atual = sel.value;
  sel.replaceChildren(el("option", { value: "", textContent: t("painel.novaSessao") }), ...estado.sessoes.filter(s => s.controlada).map(s => el("option", { value: s.id, textContent: t("painel.continuar", { id: s.id.slice(0, 8) }) })));
  sel.value = atual;
  // autorizações
  const podeComandar = !eu || eu.local || eu.papel === "comandar";
  const autorizacoes = podeComandar ? estado.autorizacoes : [];
  $("autorizacoes").replaceChildren(...(autorizacoes.length ? autorizacoes.map(a => el("div", { className: "aut" },
    el("strong", { textContent: t("painel.querUsar", { ferramenta: a.ferramenta }) }), el("pre", { textContent: a.entrada }),
    el("div", { className: "linha" }, el("button", { className: "primario", textContent: t("painel.permitir"), onclick: () => responder(a.id, "permitir") }), el("button", { className: "perigo", textContent: t("painel.negar"), onclick: () => responder(a.id, "negar") })))) : [el("p", { className: "dica", textContent: t("painel.nenhumaAutorizacao") })]));
  // execuções do jogo
  const lista = estado.execucoes.filter(x => x.origem === "jogo");
  $("execucoes").replaceChildren(...(lista.length ? lista.map(cartao) : [el("p", { className: "dica", textContent: t("painel.nenhuma") })]));
  const term = estado.execucoes.filter(x => x.origem === "terminal");
  if (term.length) $("terminal").replaceChildren(...term.map(cartao));
  desenharEquipe(podeComandar);
}

// ---------- equipe ----------
const ROT_EST = { get rascunho() { return t("painel.rot_est.rascunho"); }, get verificando() { return t("painel.rot_est.verificando"); }, get habilitado() { return t("painel.rot_est.habilitado"); }, get pausado() { return t("painel.rot_est.pausado"); } };
const ITENS = () => [[t("painel.item1"), f => f.objetivo], [t("painel.item2"), f => f.responsabilidades], [t("painel.item3"), f => f.fora_do_escopo], [t("painel.item4"), f => f.gatilhos],
  [t("painel.item5"), f => f.entrada_necessaria], [t("painel.item6"), f => [f.ferramentas.disponiveis.join(", "), t("painel.semPedir") + (f.ferramentas.pre_aprovadas.join(", ") || t("painel.nada")), t("painel.podeAlterar") + (f.ferramentas.escrita.join(", ") || t("painel.nada")), t("painel.rede") + (f.ferramentas.rede ? t("painel.sim") : t("painel.nao"))]],
  [t("painel.item7"), f => f.entregas_e_conclusao], [t("painel.item8"), f => Object.entries(f.dependencias).map(([k, v]) => (k === "recebe_de" ? t("painel.recebeDe") : k === "entrega_para" ? t("painel.entregaPara") : k.replace(/_/g, " ")) + ": " + [].concat(v).join("; "))],
  [t("painel.item9"), f => f.quando_pedir_ajuda], [t("painel.item10"), f => f.personagem.descricao], [t("painel.item11"), f => [f.verificacao.pedido, t("painel.passaQuando") + f.verificacao.explicacao]]];
const nomeAgente = id => id === "agt_teste" ? t("painel.personagemTeste") : id === "agt_terminal" ? null : estado?.agentes?.find(a => a.id === id)?.nome;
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
      const form = el("form", { className: "renomear", hidden: true }, el("input", { maxLength: 24, "aria-label": t("painel.novoNome") }), el("button", { type: "submit", className: "primario", textContent: t("painel.salvar") }),
        el("button", { type: "button", textContent: t("painel.nomePadrao"), onclick: () => agir("/api/agentes/" + a.id + "/nome", { padrao: true }).then(() => form.hidden = true) }));
      form.onsubmit = ev => { ev.preventDefault(); agir("/api/agentes/" + a.id + "/nome", { nome: form.querySelector("input").value }).then(() => { if ($("erroEquipe").hidden) form.hidden = true; }); };
      c.append(el("div", { className: "cab" }, cv, el("div", { style: "display:grid;gap:4px;min-width:0" }, el("div", { className: "nome" }), el("small", { className: "papel" }), el("span", { className: "situacao" }))), form,
        el("small", { className: "motivo" }), el("div", { className: "linha acoes" }), el("details", {}, el("summary", {}, el("small", { textContent: t("painel.ficha") })), el("dl", { className: "ficha" })));
      box.append(c);
    }
    const nomeBox = c.querySelector(".nome"), form = c.querySelector(".renomear");
    nomeBox.replaceChildren(el("strong", { textContent: a.nome }), podeComandar ? el("button", { className: "lapis", type: "button", textContent: "✎", "aria-label": t("painel.renomear", { nome: a.nome }), onclick: () => { form.hidden = !form.hidden; form.querySelector("input").value = a.nome; if (!form.hidden) form.querySelector("input").focus(); } }) : null);
    c.querySelector(".papel").textContent = a.especialidade + (a.aplicativo ? " · " + a.aplicativo : "") + (a.nome !== a.nome_padrao ? t("painel.antes", { nome: a.nome_padrao }) : "");
    c.querySelector(".situacao").replaceChildren(el("span", { className: "est " + a.estado, textContent: ROT_EST[a.estado] || a.estado }));
    const v = a.ultima_verificacao;
    c.querySelector(".motivo").textContent = a.problemas?.length ? t("painel.fichaProblemas", { problemas: a.problemas.join("; ") }) : a.motivo ? a.motivo : v ? t("painel.ultimaVerificacao", { resultado: v.resultado === "aprovada" ? t("painel.verificacaoAprovada") : v.resultado === "reprovada" ? t("painel.verificacaoReprovada") : v.resultado, data: dataHora(v.em) }) : t("painel.naoVerificado");
    c.querySelector(".motivo").className = "motivo" + (a.motivo || a.problemas?.length ? " erro" : "");
    const acoes = c.querySelector(".acoes"); acoes.replaceChildren();
    if (podeComandar) {
      if (a.estado !== "verificando") acoes.append(el("button", { className: a.estado === "habilitado" ? "" : "primario", textContent: a.estado === "habilitado" ? t("painel.verificarNovamente") : t("painel.rodarVerificacao"), onclick: () => agir("/api/agentes/" + a.id + "/verificar", {}) }));
      if (a.estado === "habilitado") acoes.append(el("button", { textContent: t("painel.pausar"), onclick: () => agir("/api/agentes/" + a.id + "/pausar", { pausado: true }) }));
      if (a.estado === "pausado") acoes.append(el("button", { textContent: t("painel.retomar"), onclick: () => agir("/api/agentes/" + a.id + "/pausar", { pausado: false }) }));
    }
    const dl = c.querySelector(".ficha"); if (!dl.childElementCount) for (const [rot, ler] of ITENS()) { const val = ler(a.ficha); dl.append(el("dt", { textContent: rot }), el("dd", { textContent: [].concat(val).join(" · ") })); }
    c.querySelector("canvas").dataset.repouso = a.estado === "habilitado" ? "parado" : "dormindo";
  }
  // "Para quem": personagem de teste + habilitados
  const sel = $("agente"), atual = sel.value;
  sel.replaceChildren(el("option", { value: "agt_teste", textContent: t("painel.personagemTestePasta") }), ...(estado.agentes || []).filter(a => a.estado === "habilitado").map(a => el("option", { value: a.id, textContent: a.nome + " · " + a.especialidade })));
  sel.value = [...sel.options].some(o => o.value === atual) ? atual : "agt_teste";
  $("aplicativo").disabled = sel.value === "agt_teste";
}
$("agente").addEventListener("change", () => { $("aplicativo").disabled = $("agente").value === "agt_teste"; });

function cartao(x) {
  const uso = x.uso ? [x.uso.turnos != null && t("painel.turnos", { n: fmtNumero(x.uso.turnos) }), tempo(x.uso.duracao_ms), x.uso.tokens && t("painel.tokens", { n: fmtNumero(x.uso.tokens.entrada + x.uso.tokens.saida) })].filter(Boolean).join(" · ") : "";
  return el("div", { className: "exec" },
    el("div", { className: "topo" }, el("strong", { textContent: x.texto.slice(0, 90) }), el("span", { className: "tag " + x.estado, textContent: (x.incerto ? t("painel.semNoticias") : "") + (ROTULO[x.estado] || x.estado) })),
    el("small", { textContent: [nomeAgente(x.agente) && t("painel.para", { nome: nomeAgente(x.agente) }) + (x.aplicativo ? t("painel.noApp", { app: x.aplicativo }) : ""), x.verificacao && t("painel.verificacao"), t("painel.marcos", { n: fmtNumero(x.marcos) }), x.etapas.map(e => "✔ " + e.titulo).join("  "), uso, x.sessao && t("painel.sessaoId", { id: x.sessao.slice(0, 8) })].filter(Boolean).join(" · ") }),
    x.ajudantes?.length ? el("small", { textContent: t("painel.chamou") + x.ajudantes.map(j => (j.agente ? nomeAgente(j.agente) : nomeEsp(j.especialidade)) + (j.fase === "fim" ? " ✔" : t("painel.trabalhando"))).join(", ") }) : null,
    ...(x.negadas || []).map(n => el("div", { className: "dica", textContent: t("painel.negadoFicha", { motivo: n.motivo }) })),
    x.erro ? el("div", { className: "erro", textContent: x.erro }) : null,
    x.atencao && !["concluida", "falha"].includes(x.estado) ? el("div", { className: "dica", textContent: t("painel.atencao", { atencao: x.atencao }) }) : null,
    x.resposta ? el("div", { className: "resposta", textContent: x.resposta }) : null,
    (!eu || eu.local || eu.papel === "comandar") && x.origem === "jogo" && !["concluida", "parcial", "cancelada", "falha", "limite", "interrompida"].includes(x.estado) ? el("div", {}, el("button", { className: "perigo", textContent: t("painel.cancelar"), onclick: () => api("/api/execucoes/" + x.id + "/cancelar", {}).catch(e => alerta(e.message)) })) : null);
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
  const texto = $("texto").value.trim(); if (!texto) return alerta(t("painel.escrevaPedido"));
  const agente = $("agente").value, aplicativo = $("aplicativo").value;
  try { await api("/api/pedidos", { texto, sessao: $("sessao").value || undefined, agente: agente !== "agt_teste" ? agente : undefined, aplicativo: agente !== "agt_teste" && aplicativo ? aplicativo : undefined }); $("texto").value = ""; } catch (e) { alerta(e.message); }
});

// ---------- desempenho (/api/metricas) ----------
const pct = v => v == null ? "–" : fmtNumero(v / 100, { style: "percent", maximumFractionDigits: 1 });
async function carregarMetricas() {
  let m; try { m = await api("/api/metricas"); } catch { return; }
  const total = m.total, a = m.autorizacoes;
  if (!total.execucoes) return;
  const kpi = (v, r) => el("div", { className: "kpi" }, el("b", { textContent: typeof v === "number" ? fmtNumero(v) : v }), el("small", { textContent: r }));
  const linhas = m.agentes.map(g => el("tr", {}, ...[g.nome, g.execucoes, g.ativas, g.concluidas, g.parciais + g.falhas, pct(g.taxa_conclusao), tempo(g.duracao_mediana_ms) || "–", tempo(g.duracao_p90_ms) || "–", g.turnos, g.tokens.entrada + g.tokens.saida, g.ferramentas, g.marcos].map(v => el("td", { textContent: typeof v === "number" ? fmtNumero(v) : String(v) }))));
  $("desempenho").replaceChildren(
    el("div", { className: "kpis" }, kpi(total.execucoes, t("painel.execucoesKpi")), kpi(pct(total.taxa_conclusao), t("painel.concluidasKpi")), kpi(tempo(total.duracao_mediana_ms) || "–", t("painel.medianaKpi")), kpi(a.pedidas, t("painel.autorizacoesKpi")),
      kpi(a.negadas + a.negadas_pela_ficha, t("painel.negadasKpi", { n: fmtNumero(a.negadas_pela_ficha) })), kpi(tempo(a.espera_mediana_ms) || "–", t("painel.esperaKpi")), kpi(fmtNumero(m.estacoes.ocupadas) + "/" + fmtNumero(m.estacoes.total), t("painel.estacoesKpi", { n: fmtNumero(m.estacoes.fila) }))),
    el("table", { className: "metricas" }, el("thead", {}, el("tr", {}, ...[t("painel.coluna0"), t("painel.coluna1"), t("painel.coluna2"), t("painel.coluna3"), t("painel.coluna4"), t("painel.coluna5"), t("painel.coluna6"), t("painel.coluna7"), t("painel.coluna8"), t("painel.coluna9"), t("painel.coluna10"), t("painel.coluna11")].map(h => el("th", { textContent: h })))), el("tbody", {}, ...linhas)));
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
