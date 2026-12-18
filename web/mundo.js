// Mundo do Agent Company: uma estação de trabalho por agente, o console da sessão principal e a área de convivência.
// Regra de ouro: o mundo só mostra o que um evento real do serviço afirmou. O que é inventado aqui é só rotina de lazer
// (andar, café, sofá), que nunca se confunde com trabalho: trabalho sempre acontece na estação, com o monitor ligado.
// Aparência: cores, textos e semente em tema.js; personagens sorteados em sprites.js.
import { conectarAoVivo, FINAIS, trabalhos } from "./ao-vivo.js";
import { carregar, t, definirPreferencias, idioma, fmtNumero, fmtDataHora, aplicarDOM } from "./i18n.js";
import { pessoa } from "./sprites.js";
import { TEMA, sementeAtual, corNum, carregarTema } from "./tema.js";

const Phaser = window.Phaser;
const $ = id => document.getElementById(id);
const C = TEMA.cores, N = k => corNum(C[k]);
const calmo = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- conexão (token no computador principal, cookie seguro fora dele) ----------
let token = "";
try { token = (location.hash.match(/token=([\w-]+)/) || [])[1] || sessionStorage.getItem("agentco_token") || ""; if (token) sessionStorage.setItem("agentco_token", token); } catch { /* sem armazenamento */ }
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
let estado = null, cena = null, aoVivo;
const pendentes = [];
async function prepararIdioma() {
  let locale = "pt-BR";
  try { if (localStorage.getItem("agent-lab.idioma") === "en-US") locale = "en-US"; } catch { /* sem armazenamento */ }
  definirPreferencias({ locale });
  await carregar("mundo");
  document.documentElement.lang = idioma();
  aplicarDOM(document.documentElement);
}
await prepararIdioma();
const temaPadrao = { placa: TEMA.placa, convivencia: TEMA.convivencia, marcos: TEMA.marcos };
const ambiente = await carregarTema(token);
const SEMENTE = sementeAtual();
document.title = TEMA.nome; $("titulo").textContent = TEMA.nome;
$("painel").hidden = ambiente ? !ambiente.telas.ativas.includes("painel") : false;

async function iniciar() {
  try {
    const r = await fetch("/api/eu", { headers: token ? { Authorization: "Bearer " + token } : {}, credentials: "same-origin" });
    if (!r.ok) { const b = await r.json().catch(() => ({})); return avisar(b.erro || t("mundo.semAcesso"), b.pareado === false); }
  } catch { return avisar(t("mundo.servicoDesligado")); }
  aoVivo = conectarAoVivo({ token, aoEstado: receber, aoSituacao: (texto, ok, status) => {
    $("conexao").className = "pilula " + (ok ? "on" : "off");
    const segundos = /^reconectando · última atualização há (-?\d+) s$/.exec(texto);
    $("conexao").lastElementChild.textContent = ok ? t("mundo.aoVivo") : segundos ? t("mundo.reconectando", { segundos: fmtNumero(Number(segundos[1])) }) : texto;
    cena?.conexao(ok);
    if (status) avisar(t("mundo.acessoRecusado"), status === 401);
  } });
}
function avisar(texto, pareamento) {
  $("aviso").hidden = false;
  $("avisoTexto").textContent = texto;
  $("parearMundo").hidden = !pareamento;
}
$("parearMundo").addEventListener("submit", async e => {
  e.preventDefault();
  const dados = new FormData(e.currentTarget);
  try {
    const r = await fetch("/api/parear", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo: dados.get("codigo"), nome: dados.get("nome") || "Aparelho" }) });
    if (r.ok) location.reload();
    else avisar((await r.json()).erro || t("mundo.parearFalha"), true);
  } catch { avisar(t("mundo.servicoSemResposta"), true); }
});
function receber(novo, evento) { estado = novo; if (cena) cena.atualizar(evento); else pendentes.push(evento); if (evento) diario(evento); }

// ---------- diário em palavras simples ----------
const agentePorId = id => estado?.agentes?.find(a => a.id === id);
const nomeDe = id => agentePorId(id)?.nome || (id === "agt_terminal" ? t("mundo.sessaoTerminal") : t("mundo.ajudante"));
const verbos = () => ({ Read: t("mundo.lendo"), Edit: t("mundo.escrevendo"), Write: t("mundo.escrevendo"), NotebookEdit: t("mundo.escrevendo"), Bash: t("mundo.rodandoComando"), TaskCreate: t("mundo.anotando"), TaskUpdate: t("mundo.anotando"), TaskList: t("mundo.anotando"), Agent: t("mundo.chamandoAjuda"), Task: t("mundo.chamandoAjuda"), WebFetch: t("mundo.pesquisando"), WebSearch: t("mundo.pesquisando"), Grep: t("mundo.procurando"), Glob: t("mundo.procurando") });
const verbo = n => verbos()[n] || (String(n).startsWith("mcp__") ? t("mundo.usandoConector") : t("mundo.trabalhando"));
function frase(e) {
  const x = e.execucao && estado?.execucoes?.find(v => v.id === e.execucao);
  switch (e.tipo) {
    case "pedido": return [t("mundo.novoPedido"), (e.texto || "").slice(0, 90)];
    case "ajudante": return e.soSemVinculo ? null : e.fase === "inicio" ? [nomeDe(e.agente), t("mundo.foiEstacao")] : e.fase === "fim" ? [nomeDe(e.agente), t("mundo.terminouVoltou")] : e.fase === "chamado" ? [nomeDe(e.agente), t("mundo.foiChamado")] : null;
    case "etapa_concluida": return [t("mundo.marco"), e.titulo || t("mundo.etapaConcluida")];
    case "autorizacao_pedida": return [t("mundo.esperandoVoce"), t("mundo.autorizar", { ferramenta: e.ferramenta })];
    case "atencao": return [t("mundo.esperandoVoce"), (e.texto || "").slice(0, 90)];
    case "execucao_fim": return [x ? nomeDe(x.agente) : t("mundo.execucao"), { concluida: t("mundo.concluiu"), parcial: t("mundo.resultadoParcial"), falha: t("mundo.falhou"), cancelada: t("mundo.cancelada"), limite: t("mundo.limitePlanoResultado"), interrompida: t("mundo.interrompida"), encerrada: t("mundo.respostaEncerrada") }[e.estado] || e.estado];
    case "limite_liberado": return [t("mundo.plano"), t("mundo.limiteLiberado")];
    case "incerto": return [t("mundo.semNoticia"), t("mundo.haDezMin")];
    default: return null;
  }
}
function diario(e) {
  const f = frase(e); if (!f) return;
  const p = document.createElement("p"), b = document.createElement("b");
  b.textContent = f[0]; p.append(fmtDataHora(new Date(e.em || Date.now()), { hour: "2-digit", minute: "2-digit" }) + " · ", b, " " + f[1]);
  const d = $("diario"); if (d.firstElementChild?.hasAttribute("data-i18n")) d.replaceChildren();
  d.prepend(p); while (d.children.length > 40) d.lastElementChild.remove();
}

const principal = st => (st.execucoes || []).find(x => x.agente === "agt_terminal" || x.agente === "agt_teste");

// ---------- geometria ----------
const W = 1040, H = 660, PAREDE = 118, CORREDOR = 392, LAZER = 420;
let ORDEM = [], POSTO = {};
function postos(agentes) {
  ORDEM = agentes.map(a => a.especialidade);
  const passo = Math.min(125, (W - 80) / Math.max(1, ORDEM.length));
  POSTO = Object.fromEntries(ORDEM.map((esp, i) => [esp, { x: 40 + passo / 2 + i * passo, mesa: 226, pe: 288 }]));
}
const CONSOLE = { x: 520, y: 340 };
const MOVEIS = { sofa: { x: 190, y: 570, assentos: [160, 190, 220] }, cafe: { x: 905, y: 480 }, agua: { x: 840, y: 480 }, mesa: { x: 540, y: 570 } };
const sorteio = (a, b) => a + Math.random() * (b - a);
const pontoDeLazer = () => ({ x: sorteio(70, 980), y: sorteio(LAZER + 30, H - 30) });
const texto = (cena, x, y, t, tam, cor, extra = {}) => cena.add.text(x, y, t, { fontFamily: "monospace", fontSize: tam + "px", color: cor, resolution: 4, ...extra });

class Escritorio extends Phaser.Scene {
  constructor() { super("escritorio"); this.figuras = new Map(); this.estacoes = new Map(); this.montado = false; }

  create() {
    cena = this;
    this.galeria = this.add.group();
    this.camera();
    this.time.addEvent({ delay: 20_000, loop: true, callback: () => this.atualizar(null) });
    if (estado) this.montar();
    for (const e of pendentes.splice(0)) if (e) this.reagir(e);
  }

  // O cenário depende de quantos agentes existem: monta uma vez, quando chega o primeiro estado.
  montar() {
    postos(estado.agentes || []);
    this.cenario();
    for (const a of estado.agentes || []) this.textura("p_" + a.especialidade, pessoa(SEMENTE + ":" + (a.ficha?.personagem?.semente || a.especialidade)));
    this.textura("p_principal", pessoa(SEMENTE + ":principal"));
    this.ajudante = this.add.sprite(CONSOLE.x, CONSOLE.y - 4, "p_principal").setOrigin(.5, 1).setDepth(CONSOLE.y - 20).play("p_principal-parado");
    this.telaTexto = texto(this, CONSOLE.x, CONSOLE.y - 2, "", 7, C.telaLigada, { align: "center", wordWrap: { width: 92 } }).setOrigin(.5, 0).setDepth(CONSOLE.y + 2);
    this.consoleBalao = this.balao(CONSOLE.x, CONSOLE.y - 70);
    this.montado = true;
    this.atualizar(null);
  }

  // ---------- cenário desenhado em pixels ----------
  cenario() {
    const g = this.add.graphics().setDepth(-10), r = (x, y, w, h, c, a = 1) => { g.fillStyle(N(c) ?? c, a); g.fillRect(x, y, w, h); };
    r(-400, -400, W + 800, H + 800, "fora");
    r(0, 0, W, PAREDE, "parede"); for (let x = 0; x < W; x += 52) r(x, 14, 2, PAREDE - 22, "paredeRiscas");
    r(0, 18, W, 4, "paredeFriso"); r(0, PAREDE - 8, W, 8, "rodape");
    const placa = texto(this, W / 2, 32, (TEMA.placa === temaPadrao.placa ? t("mundo.placaPadrao") : TEMA.placa), 11, C.placaTexto).setOrigin(.5, 0).setDepth(-5);
    r(W / 2 - placa.width / 2 - 8, 29, placa.width + 16, 18, "placaFundo"); r(W / 2 - placa.width / 2 - 8, 46, placa.width + 16, 2, "placaFriso");
    for (let y = PAREDE; y < CORREDOR; y += 20) for (let x = 0; x < W; x += 20) r(x, y, 20, 20, ((x + y) / 20) % 2 ? "piso1" : "piso2");
    for (let x = 0; x < W; x += 20) r(x, PAREDE, 1, CORREDOR - PAREDE, "pisoJunta", .7);
    r(0, CORREDOR, W, 14, "faixa"); for (let x = 0; x < W; x += 16) r(x, CORREDOR + 4, 8, 6, "faixaListra");
    r(0, CORREDOR + 14, W, H - CORREDOR - 14, "convivencia");
    for (let y = CORREDOR + 20; y < H; y += 12) for (let x = (y / 12) % 2 ? 0 : 6; x < W; x += 12) r(x, y, 2, 2, "convivenciaPonto");
    texto(this, 16, CORREDOR + 22, (TEMA.convivencia === temaPadrao.convivencia ? t("mundo.convivenciaPadrao") : TEMA.convivencia), 9, C.textoFraco).setDepth(-5);
    const s = MOVEIS.sofa; r(s.x - 62, s.y - 34, 124, 14, "placaFundo"); r(s.x - 60, s.y - 32, 120, 12, "sofa"); r(s.x - 66, s.y - 22, 132, 24, "placaFundo"); r(s.x - 64, s.y - 20, 128, 20, "sofa"); r(s.x - 64, s.y - 20, 128, 3, "sofaLuz");
    const c = MOVEIS.cafe; r(c.x - 14, c.y - 44, 28, 44, "placaFundo"); r(c.x - 12, c.y - 42, 24, 40, "cafe"); r(c.x - 8, c.y - 36, 16, 8, "tela"); r(c.x - 6, c.y - 34, 4, 3, "luzPronto");
    const a = MOVEIS.agua; r(a.x - 9, a.y - 46, 18, 20, "placaFundo"); r(a.x - 7, a.y - 44, 14, 16, "agua"); r(a.x - 10, a.y - 26, 20, 26, "placaFundo"); r(a.x - 8, a.y - 24, 16, 22, "parede");
    const m = MOVEIS.mesa; r(m.x - 50, m.y - 22, 100, 30, "placaFundo"); r(m.x - 48, m.y - 20, 96, 26, "mesaTampo"); r(m.x - 44, m.y + 8, 4, 10, "placaFundo"); r(m.x + 40, m.y + 8, 4, 10, "placaFundo");
    for (const px of [130, 1000, 700]) { const py = px === 700 ? H - 20 : LAZER + 12; r(px - 8, py - 8, 16, 12, "placaFundo"); r(px - 6, py - 6, 12, 9, "vaso"); for (let k = 0; k < 6; k++) r(px - 10 + k * 3, py - 22 + (k % 2) * 4, 5, 14, k % 2 ? "planta" : "plantaEscura"); }
    // console central da sessão principal e a prateleira de marcos
    const k = CONSOLE, gk = this.add.graphics().setDepth(k.y - 10), rk = (x, y, w, h, cor) => { gk.fillStyle(N(cor), 1); gk.fillRect(x, y, w, h); };
    rk(k.x - 56, k.y - 10, 112, 40, "placaFundo"); rk(k.x - 54, k.y - 8, 108, 36, "mesa"); rk(k.x - 54, k.y - 8, 108, 3, "mesaTampo");
    rk(k.x - 50, k.y - 4, 100, 26, "tela"); this.telaLuz = this.add.rectangle(k.x + 46, k.y + 24, 6, 4, N("luzLivre")).setDepth(k.y + 3);
    r(k.x + 70, k.y - 28, 150, 6, "placaFundo"); r(k.x + 72, k.y - 27, 146, 4, "mesa"); r(k.x + 74, k.y - 22, 3, 26, "placaFundo"); r(k.x + 213, k.y - 22, 3, 26, "placaFundo");
    texto(this, k.x + 145, k.y + 6, (TEMA.marcos === temaPadrao.marcos ? t("mundo.marcosPadrao") : TEMA.marcos), 7, C.textoFraco).setOrigin(.5, 0).setDepth(-5);
    for (const esp of ORDEM) this.estacoes.set(esp, this.criarEstacao(esp));
    this.limitePlaca = texto(this, W / 2, PAREDE - 26, "", 9, C.placaTexto, { backgroundColor: C.luzEspera, padding: { x: 4, y: 2 } }).setOrigin(.5).setDepth(900).setVisible(false);
  }

  criarEstacao(esp) {
    const p = POSTO[esp], g = this.add.graphics().setDepth(p.mesa + 10);
    const luz = this.add.circle(p.x - 30, p.mesa - 66, 4, N("luzLivre")).setDepth(p.mesa + 12);
    const nome = texto(this, p.x + 4, p.mesa - 66, "", 8, C.etiquetaTexto, { backgroundColor: C.etiquetaFundo, padding: { x: 3, y: 1 } }).setOrigin(.5, .5).setDepth(p.mesa + 12);
    const pilha = this.add.graphics().setDepth(p.mesa + 11);
    return { esp, g, luz, nome, pilha, ligada: false, ferramentas: 0 };
  }

  // Mesa com monitor: ligado quando o agente está na estação; vermelho quando espera você.
  desenharEstacao(est, ligada, corAgente, modo) {
    const p = POSTO[est.esp], g = est.g, r = (x, y, w, h, c) => { g.fillStyle(typeof c === "number" ? c : N(c), 1); g.fillRect(x, y, w, h); };
    g.clear();
    const x = p.x - 34, y = p.mesa;
    r(x - 2, y - 2, 72, 20, "placaFundo"); r(x, y, 68, 8, "mesaTampo"); r(x, y + 8, 68, 8, "mesa");          // mesa
    r(x + 4, y + 16, 4, 10, "placaFundo"); r(x + 60, y + 16, 4, 10, "placaFundo");                          // pés
    r(p.x - 17, y - 42, 34, 30, "placaFundo"); r(p.x - 15, y - 40, 30, 24, ligada ? (modo === "espera" ? "luzEspera" : "telaLigada") : "tela");   // monitor
    if (ligada) for (let k = 0; k < 4; k++) r(p.x - 11, y - 36 + k * 5, 8 + ((k * 7) % 14), 2, modo === "espera" ? "placaFundo" : "placaFriso");
    r(p.x - 3, y - 12, 6, 12, "placaFundo");                                                               // suporte
    r(p.x - 34, y - 3, 68, 3, corAgente);                                                                  // faixa da cor do agente
    est.ligada = ligada;
  }

  desenharPilha(est) {
    const p = POSTO[est.esp], g = est.pilha, x = p.x + 40, y = p.mesa - 30, n = Math.min(est.ferramentas, 15);
    g.clear(); g.fillStyle(N("placaFundo")); g.fillRect(x, y, 8, 34); g.fillStyle(N("mesaTampo")); g.fillRect(x + 2, y + 2, 4, 30);
    g.fillStyle(N("luzTrabalho")); g.fillRect(x + 2, y + 32 - n * 2, 4, n * 2);
  }

  // ---------- personagens sorteados viram texturas do Phaser ----------
  textura(chave, gerar) {
    if (this.textures.exists(chave)) return;
    const quadros = [...Array(8).keys()].map(k => gerar({ f: k / 2, parado: false })).concat([...Array(8).keys()].map(k => gerar({ f: k / 2, parado: true })), [gerar({ f: 0, parado: true, piscar: true })]);
    const w = Math.max(...quadros.map(d => d.w)), h = Math.max(...quadros.map(d => d.h));
    const tela = document.createElement("canvas"); tela.width = w * quadros.length; tela.height = h;
    const ctx = tela.getContext("2d"); quadros.forEach((d, i) => d.pintar(ctx, i * w + (w - d.w) / 2, h - d.h, 1));
    const t = this.textures.addCanvas(chave, tela); quadros.forEach((_, i) => t.add(i, 0, i * w, 0, w, h));
    this.anims.create({ key: chave + "-andar", frames: [...Array(8).keys()].map(i => ({ key: chave, frame: i })), frameRate: 10, repeat: -1 });
    const parado = [8, 9, 10, 11, 12, 13, 14, 15, 8, 9, 10, 11, 12, 13, 14, 15, 8, 9, 10, 11, 12, 13, 14, 16];
    this.anims.create({ key: chave + "-parado", frames: parado.map(i => ({ key: chave, frame: i })), frameRate: 5, repeat: -1 });
  }

  balao(x, y) {
    return texto(this, x, y, "", 8, C.balaoTexto, { backgroundColor: C.balaoFundo, padding: { x: 4, y: 2 }, align: "center", wordWrap: { width: 120 } }).setOrigin(.5, 1).setDepth(1000).setVisible(false);
  }

  // ---------- câmera: arrastar, roda do mouse, botões e teclas ----------
  camera() {
    const cam = this.cameras.main, ajustar = () => { const z = Math.min(this.scale.width / W, (this.scale.height - 40) / H); cam.setZoom(Phaser.Math.Clamp(Math.max(z, .8), .45, 3)); if (z < .8) cam.centerOn(W / 2, 270); else cam.centerOn(W / 2, H / 2 - 10 / cam.zoom); };
    ajustar(); this.scale.on("resize", ajustar);
    const zoom = (f, px, py) => { const antes = cam.getWorldPoint(px ?? this.scale.width / 2, py ?? this.scale.height / 2); cam.setZoom(Phaser.Math.Clamp(cam.zoom * f, .45, 4)); const depois = cam.getWorldPoint(px ?? this.scale.width / 2, py ?? this.scale.height / 2); cam.scrollX += antes.x - depois.x; cam.scrollY += antes.y - depois.y; };
    this.input.on("wheel", (p, _o, _dx, dy) => zoom(dy > 0 ? 1 / 1.15 : 1.15, p.x, p.y));
    this.input.on("pointermove", p => { if (!p.isDown) return; cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom; cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom; });
    this.input.on("pointerup", (p, objs) => { if (!objs.length && p.getDistance() < 6) $("ficha").hidden = true; });
    $("mais").onclick = () => zoom(1.25); $("menos").onclick = () => zoom(1 / 1.25); $("centro").onclick = ajustar;
    addEventListener("keydown", e => { if (e.target.closest?.("input,textarea")) return; if (e.key === "+" || e.key === "=") zoom(1.25); else if (e.key === "-") zoom(1 / 1.25); else if (e.key === "0") ajustar(); else if (e.key === "Escape") $("ficha").hidden = true; });
  }

  conexao(ok) { for (const m of this.figuras.values()) m.desconectado = !ok; this.atualizar(null); }

  // ---------- estado → mundo ----------
  atualizar(evento) {
    if (!estado) return;
    if (!this.montado) return this.montar();
    const quem = trabalhos(estado, aoVivo?.agoraServidor() ?? estado.agora);
    for (const a of estado.agentes || []) {
      if (!POSTO[a.especialidade]) continue;
      let m = this.figuras.get(a.id); if (!m) { m = this.criarFigura(a); this.figuras.set(a.id, m); }
      m.agente = a;
      const t = quem.get(a.id);
      m.trabalho = t || null;
      this.decidir(m, t ? t.modo : a.estado === "pausado" ? "pausado" : a.estado !== "habilitado" ? "rascunho" : "lazer");
      const est = this.estacoes.get(a.especialidade);
      est.nome.setText(a.nome);
      this.desenharEstacao(est, !!(t && m.chegou), corNum(a.ficha?.personagem?.cor || C.luzLivre), t?.modo);
      est.luz.setFillStyle(N(!t ? (a.estado === "habilitado" ? "luzPronto" : "luzLivre") : t.modo === "espera" ? "luzEspera" : t.modo === "incerto" ? "luzIncerto" : "luzTrabalho"));
      est.ferramentas = t?.ajudante ? t.ajudante.ferramentas || 0 : t?.exec ? t.exec.ferramentas?.length || 0 : 0; this.desenharPilha(est);
    }
    const x = principal(estado), ativa = x && !FINAIS.has(x.estado);
    this.ajudante.play(ativa ? "p_principal-andar" : "p_principal-parado", true);
    this.telaTexto.setText(x ? (ativa ? "> " : "✓ ") + (x.texto || "").slice(0, 70) : t("mundo.aguardandoPedido"));
    this.telaLuz.setFillStyle(N(!x ? "luzLivre" : x.estado === "aguardando_autorizacao" ? "luzEspera" : ativa ? "luzTrabalho" : x.estado === "falha" ? "luzEspera" : "luzPronto"));
    this.falar(this.consoleBalao, ativa && x.estado === "aguardando_autorizacao" ? (x.atencao ? t("mundo.esperandoDetalhe", { detalhe: x.atencao.slice(0, 50) }) : t("mundo.esperandoVoce")) : ativa && x.incerto ? "?" : "");
    this.prateleira(x ? x.marcos : 0);
    if (estado.limite) this.limitePlaca.setText(estado.limite.ate ? t("mundo.limiteAte", { hora: fmtDataHora(new Date(estado.limite.ate), { hour: "2-digit", minute: "2-digit" }) }) : t("mundo.limitePlano")).setVisible(true); else this.limitePlaca.setVisible(false);
    if (evento) this.reagir(evento);
    if (this.selecionado) this.ficha(this.selecionado);
  }

  prateleira(n) {
    n = Math.min(n, 14); if (this.galeria.getLength() === n) return; this.galeria.clear(true, true);
    for (let i = 0; i < n; i++) this.galeria.add(this.add.rectangle(CONSOLE.x + 82 + i * 10, CONSOLE.y - 28, 8, 11, N("marco")).setOrigin(.5, 1).setStrokeStyle(1, N("placaFundo")).setDepth(CONSOLE.y));
  }

  // Reação curta a eventos pontuais, só enfeite em cima do estado real.
  reagir(e) {
    if (!this.montado) return;
    const x = e.execucao && estado.execucoes.find(v => v.id === e.execucao);
    if (e.tipo === "ferramenta") {
      const agenteId = e.subagente ? x?.ajudantes?.find(a => a.subagente === e.subagente)?.agente : x?.agente;
      const m = agenteId && this.figuras.get(agenteId);
      if (m && m.chegou) this.flutuar(POSTO[m.agente.especialidade].x, POSTO[m.agente.especialidade].mesa - 84, verbo(e.nome));
      else if (!e.subagente) { this.flutuar(CONSOLE.x, CONSOLE.y - 54, verbo(e.nome)); this.telaLuz.setFillStyle(N("telaLigada")); }
    }
    if (e.tipo === "etapa_concluida" && !calmo) {
      const g = this.add.rectangle(CONSOLE.x, CONSOLE.y - 30, 8, 11, N("marco")).setStrokeStyle(1, N("placaFundo")).setDepth(1001);
      this.tweens.add({ targets: g, x: CONSOLE.x + 82 + Math.min((x?.marcos || 1) - 1, 13) * 10, y: CONSOLE.y - 40, duration: 500, ease: "Quad.easeOut", onComplete: () => g.destroy() });
    }
    if (e.tipo === "execucao_fim" && x && this.figuras.get(x.agente)) this.figuras.get(x.agente).resultado = e.estado;
    if (e.tipo === "ajudante" && e.fase === "fim") { const m = this.figuras.get(e.agente); if (m) m.resultado = "concluida"; }
  }

  flutuar(x, y, t) {
    const n = texto(this, x, y, t, 8, C.texto, { stroke: C.balaoFundo, strokeThickness: 3 }).setOrigin(.5).setDepth(1002);
    this.tweens.add({ targets: n, y: y - (calmo ? 0 : 18), alpha: 0, duration: 1400, delay: calmo ? 600 : 0, onComplete: () => n.destroy() });
  }

  // ---------- figuras ----------
  criarFigura(a) {
    const inicio = pontoDeLazer(), chave = "p_" + a.especialidade;
    const s = this.add.sprite(inicio.x, inicio.y, chave).setOrigin(.5, 1).play(chave + "-parado").setInteractive({ useHandCursor: true, pixelPerfect: true });
    s.anims.setProgress(Math.random());
    const m = { agente: a, chave, s, modo: null, chegou: false, andando: null, rotina: null, resultado: null, balao: this.balao(inicio.x, inicio.y), etiqueta: texto(this, 0, 0, a.nome, 7, C.texto, { stroke: C.balaoFundo, strokeThickness: 3 }).setOrigin(.5, 0) };
    s.on("pointerup", p => { if (p.getDistance() < 6) { this.selecionado = m; this.ficha(m); } });
    return m;
  }

  decidir(m, modo) {
    const naEstacao = v => ["trabalhando", "chamado", "espera", "incerto"].includes(v);
    if (m.modo === modo) return this.falarModo(m);
    const antes = m.modo; m.modo = modo;
    if (naEstacao(modo) && !naEstacao(antes)) {
      this.pararRotina(m); m.chegou = false;
      this.falar(m.balao, [t("mundo.deixaComigo"), t("mundo.jaVou"), t("mundo.bora"), t("mundo.chegouTarefa")][Math.floor(Math.random() * 4)], 1500);
      const p = POSTO[m.agente.especialidade];
      this.andar(m, [{ x: m.s.x, y: CORREDOR + 22 }, { x: p.x, y: CORREDOR + 22 }, { x: p.x, y: p.pe }], () => { m.chegou = true; this.atualizar(null); });
    } else if (!naEstacao(modo) && naEstacao(antes)) {
      m.chegou = false;
      const ruim = ["falha", "parcial", "interrompida", "cancelada"].includes(m.resultado);
      this.falar(m.balao, ruim ? t("mundo.naoDeuTudo") : t("mundo.pronto"), 1800);
      if (!ruim && !calmo) this.tweens.add({ targets: m.s, y: m.s.y - 10, duration: 160, yoyo: true, repeat: 1 });
      m.resultado = null;
      this.time.delayedCall(calmo ? 300 : 900, () => { if (m.modo === modo) { const d = pontoDeLazer(), p = POSTO[m.agente.especialidade]; this.andar(m, [{ x: p.x, y: CORREDOR + 22 }, { x: d.x, y: CORREDOR + 22 }, d], () => this.rotina(m)); } });
      this.atualizar(null);
    } else if (!naEstacao(modo) && antes === null) this.rotina(m);
    this.falarModo(m);
  }

  falarModo(m) {
    const trabalho = m.trabalho, fixo = m.modo === "espera" ? t("mundo.esperandoVoce") : m.modo === "incerto" || (m.desconectado && m.chegou) ? "?" : m.modo === "pausado" ? "z z z" : null;
    if (fixo) this.falar(m.balao, fixo); else if (m.balao.fixo) this.falar(m.balao, "");
    m.s.setAlpha(m.modo === "pausado" || m.modo === "rascunho" ? .55 : 1);
    m.etiqueta.setText(m.chegou ? (trabalho?.ajudante?.ultimaFerramenta ? verbo(trabalho.ajudante.ultimaFerramenta) : "") : m.agente.nome);
  }

  falar(b, t, ms) {
    if (b.timer) { b.timer.remove(); b.timer = null; }
    b.fixo = !ms && !!t; b.setText(t || "").setVisible(!!t);
    if (t && ms) b.timer = this.time.delayedCall(ms, () => { b.setVisible(false); b.timer = null; });
  }

  andar(m, pontos, aoChegar) {
    if (m.andando) m.andando.stop();
    const vel = calmo ? 2000 : 115; let de = { x: m.s.x, y: m.s.y };
    const passos = pontos.filter(p => Math.hypot(p.x - de.x, p.y - de.y) > 1).map(p => { const d = Math.hypot(p.x - de.x, p.y - de.y); const t = { x: p.x, y: p.y, duration: Math.max(1, d / vel * 1000), flipX: p.x < de.x }; de = p; return t; });
    m.s.play(m.chave + "-andar", true);
    const fim = () => { m.andando = null; m.s.play(m.chave + "-parado", true); aoChegar?.(); };
    if (!passos.length) return fim();
    m.andando = this.tweens.chain({ targets: m.s, tweens: passos.map(p => ({ x: p.x, y: p.y, duration: p.duration, onStart: () => m.s.setFlipX(p.flipX) })), onComplete: fim });
  }

  pararRotina(m) { if (m.rotina) { m.rotina.remove(); m.rotina = null; } }
  // Lazer sem IA: passeia, toma café, senta no sofá, olha a mesa. Só acontece longe das estações.
  rotina(m) {
    this.pararRotina(m);
    if (["trabalhando", "chamado", "espera", "incerto"].includes(m.modo)) return;
    const proxima = () => { m.rotina = this.time.delayedCall(sorteio(3000, 9000), () => this.rotina(m)); };
    if (m.modo === "pausado" || m.modo === "rascunho") return proxima();
    const r = Math.random();
    if (r < .2) this.andar(m, [{ x: MOVEIS.cafe.x - 26, y: MOVEIS.cafe.y + 8 }], () => { this.falar(m.balao, t("mundo.cafe"), 1600); proxima(); });
    else if (r < .35) this.andar(m, [{ x: MOVEIS.sofa.assentos[Math.floor(Math.random() * 3)], y: MOVEIS.sofa.y + 4 }], () => { this.falar(m.balao, "…", 1200); proxima(); });
    else if (r < .45) this.andar(m, [{ x: MOVEIS.mesa.x + (Math.random() < .5 ? -64 : 64), y: MOVEIS.mesa.y }], proxima);
    else if (r < .75) this.andar(m, [pontoDeLazer()], proxima);
    else proxima();
  }

  update() {
    for (const m of this.figuras.values()) {
      m.s.setDepth(m.s.y); m.etiqueta.setPosition(m.s.x, m.s.y + 2).setDepth(m.s.y + 1);
      m.balao.setPosition(m.s.x, m.s.y - m.s.height - 2);
    }
  }

  ficha(m) {
    const a = m.agente, trabalho = m.trabalho, el = (tag, txt) => Object.assign(document.createElement(tag), { textContent: txt });
    const fazendo = !trabalho ? (a.estado === "habilitado" ? t("mundo.semTrabalho") : a.estado === "pausado" ? t("mundo.pausadoFicha") : t("mundo.naoHabilitado", { estado: a.estado }))
      : trabalho.modo === "espera" ? t("mundo.esperandoAutorizacao") : trabalho.modo === "incerto" ? t("mundo.incertoFicha") : trabalho.modo === "chamado" ? t("mundo.chamadoFicha") : t("mundo.trabalhandoFicha");
    const x = trabalho?.exec, j = trabalho?.ajudante;
    const botao = Object.assign(document.createElement("button"), { textContent: "×", title: t("mundo.fecharTitulo"), onclick: () => { $("ficha").hidden = true; this.selecionado = null; } });
    botao.setAttribute("aria-label", t("mundo.fecharFicha"));
    $("ficha").replaceChildren(botao, el("h2", a.nome), el("p", a.especialidade + " · " + (a.aplicativo || "")), el("p", fazendo),
      x ? el("p", t("mundo.pedidoFicha", { pedido: (x.texto || "").slice(0, 120) })) : "", j ? el("p", t("mundo.ferramentasUsadas", { numero: fmtNumero(j.ferramentas || 0) }) + (j.ultimaFerramenta ? t("mundo.ultimaFerramenta", { ferramenta: verbo(j.ultimaFerramenta) }) : "")) : "");
    $("ficha").hidden = false;
  }
}

new Phaser.Game({ type: Phaser.AUTO, parent: "jogo", backgroundColor: C.fora, pixelArt: true, roundPixels: true, scale: { mode: Phaser.Scale.RESIZE, width: innerWidth, height: innerHeight }, scene: Escritorio, banner: false, audio: { noAudio: true } });
iniciar();
