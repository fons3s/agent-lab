import { t, fmtNumero } from "./i18n.js";
export const FINAIS = new Set(["concluida", "parcial", "cancelada", "falha", "limite", "interrompida", "encerrada"]);
const MIN = 60_000, SEM_NOTICIA = 15 * MIN, ESQUECIDO = 60 * MIN;

export function trabalhos(st, agora) {
  const equipe = new Set((st.agentes || []).map(a => a.id));
  const m = new Map(), por = (id, v) => { const a = m.get(id); const peso = { espera: 4, trabalhando: 3, chamado: 2, incerto: 1 }; if (!a || peso[v.modo] > peso[a.modo]) m.set(id, v); };
  for (const x of st.execucoes || []) {
    const ativa = !FINAIS.has(x.estado), esperando = x.estado === "aguardando_autorizacao" && x.origem === "jogo";
    if (ativa && x.agente && equipe.has(x.agente) && x.estado !== "na_fila") por(x.agente, { modo: esperando ? "espera" : x.incerto ? "incerto" : "trabalhando", exec: x });
    for (const j of x.ajudantes || []) {
      if (!j.agente || j.fase === "fim") continue;
      const idade = agora - (j.ultima || j.em);
      if (idade > ESQUECIDO) continue;
      por(j.agente, { modo: idade > SEM_NOTICIA ? "incerto" : j.fase === "chamado" ? "chamado" : "trabalhando", exec: x, ajudante: j });
    }
  }
  return m;
}

export function conectarAoVivo({
  token, aoEstado, aoSituacao = () => {},
  EventSource: Fonte = globalThis.EventSource, fetch: buscar = globalThis.fetch,
  documento = globalThis.document, relogio = Date.now,
  agendar = globalThis.setInterval, cancelar = globalThis.clearInterval
}) {
  const url = "/api/eventos" + (token ? "?token=" + encodeURIComponent(token) : "");
  const headers = token ? { Authorization: "Bearer " + token } : {};
  let fonte, consulta, fechado = false, vivo = false, seq = -1, desvio = 0;
  const inicio = relogio();
  let ultimoSinal = inicio, ultimaAtualizacao = inicio;
  let espera = 1000, reabrirEm = inicio, situacao;

  function marcar(status) {
    const segundos = Math.floor((relogio() - ultimaAtualizacao) / 1000);
    const texto = vivo ? t("comum.aoVivo") : t("comum.reconectando", { n: fmtNumero(segundos) });
    if (texto !== situacao || status) { situacao = texto; aoSituacao(texto, vivo, status); }
  }

  function aceitar(novo, evento, inicial = false) {
    if (!Number.isFinite(novo?.seq) || (!inicial && novo.seq < seq)) return;
    if (novo.seq === seq && !inicial) return;
    seq = novo.seq;
    ultimaAtualizacao = relogio();
    desvio = novo.agora - ultimaAtualizacao;
    aoEstado(novo, evento);
  }

  async function sincronizar() {
    if (fechado || consulta) return;
    const pedido = new AbortController();
    consulta = pedido;
    try {
      const r = await buscar("/api/estado", { headers, credentials: "same-origin", cache: "no-store", signal: pedido.signal });
      const negado = r.status === 401 || r.status === 403;
      const novo = r.ok ? await r.json() : null;
      if (pedido.signal.aborted) return;
      if (negado) { fechar(); marcar(r.status); }
      else if (novo) aceitar(novo, null);
    } catch { /* o próximo pulso ou retorno da aba tenta de novo */ }
    finally { if (consulta === pedido) consulta = null; }
  }

  function cancelarConsulta() { consulta?.abort(); consulta = null; }

  function reconectar() {
    fonte?.close();
    fonte = null;
    vivo = false;
    reabrirEm = relogio() + espera;
    espera = Math.min(15_000, espera * 2);
    marcar();
    sincronizar();
  }

  function abrir() {
    cancelarConsulta();
    ultimoSinal = relogio();
    const atual = fonte = new Fonte(url);
    let inicial = true;
    for (const tipo of ["estado", "evento", "pulso"]) atual.addEventListener(tipo, e => {
      if (fonte !== atual) return;
      let dados;
      try { dados = JSON.parse(e.data); } catch { return; }
      ultimoSinal = relogio();
      espera = 1000;
      vivo = true;
      if (tipo === "pulso") {
        if (dados.seq === seq) {
          ultimaAtualizacao = ultimoSinal;
          desvio = dados.agora - ultimoSinal;
        }
        if (dados.seq > seq) sincronizar();
      } else {
        if (inicial && tipo === "estado") cancelarConsulta();
        aceitar(tipo === "estado" ? dados : dados.estado, dados.evento, inicial && tipo === "estado");
        inicial = false;
      }
      marcar();
    });
    atual.onerror = () => { if (fonte === atual) reconectar(); };
  }

  function visibilidade() {
    if (documento.visibilityState === "visible") {
      vigiar();
      sincronizar();
    }
  }

  function vigiar() {
    if (fechado) return;
    const agora = relogio();
    if (fonte && (fonte.readyState === 2 || agora - ultimoSinal >= 25_000)) reconectar();
    if (!fonte && agora >= reabrirEm) abrir();
    marcar();
  }

  function fechar() {
    fechado = true;
    vivo = false;
    fonte?.close();
    fonte = null;
    cancelarConsulta();
    cancelar(vigia);
    documento?.removeEventListener("visibilitychange", visibilidade);
  }

  const vigia = agendar(vigiar, 1000);
  documento?.addEventListener("visibilitychange", visibilidade);
  abrir();
  marcar();
  return { agoraServidor: () => relogio() + desvio, fechar };
}
