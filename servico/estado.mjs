// Estado da empresa (estações, execuções, sessões, autorizações) reconstruído a partir de um diário só de acréscimos.
// Regra de ouro: o mundo só mostra o que um evento real afirmou. Nada é deduzido pelo tempo nem pelo texto do agente.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";

export const novoId = prefixo => prefixo + "_" + randomBytes(5).toString("hex");
export const FINAIS = new Set(["concluida", "parcial", "cancelada", "falha", "limite", "interrompida", "encerrada"]);

export class Empresa {
  constructor({ diario, estacoes = 2, relogio = Date.now, aoMudar = () => {} } = {}) {
    this.diario = diario; this.relogio = relogio; this.aoMudar = aoMudar;
    this.estacoes = Array.from({ length: estacoes }, (_, i) => ({ id: "est_" + (i + 1), execucao: null }));
    this.execucoes = new Map(); this.sessoes = new Map(); this.autorizacoes = new Map();
    this.fila = []; this.vistos = new Set(); this.limite = null; this.seq = 0;
    if (diario) { mkdirSync(dirname(diario), { recursive: true }); if (existsSync(diario)) this.reconstruir(); }
  }

  // Registra e aplica. Eventos com o mesmo id ou a mesma chave de deduplicação são descartados.
  registrar(ev) {
    if (this.fechada) return null; // serviço encerrado: nada mais entra no diário
    const id = ev.id || novoId("ev");
    const chave = ev.chave || id;
    if (this.vistos.has(chave)) return null;
    const e = { ...ev, id, em: ev.em ?? this.relogio(), seq: this.seq + 1 };
    if (this.diario) appendFileSync(this.diario, JSON.stringify(e) + "\n");
    this.vistos.add(chave);
    this.seq = e.seq;
    this.aplicar(e);
    this.aoMudar(e, this);
    return e;
  }

  reconstruir() {
    const linhas = readFileSync(this.diario, "utf8").split("\n").filter(Boolean);
    for (const l of linhas) { let e; try { e = JSON.parse(l); } catch { continue; } this.vistos.add(e.chave || e.id); this.seq = Math.max(this.seq, e.seq || 0); this.aplicar(e); }
    // Execuções do jogo que estavam rodando morreram junto com o serviço: não fingimos que terminaram bem.
    for (const x of this.execucoes.values()) if (!FINAIS.has(x.estado) && x.origem === "jogo") this.registrar({ tipo: "execucao_fim", execucao: x.id, estado: "interrompida", motivo: "O serviço reiniciou durante a execução." });
    // Sessões do terminal sem notícia ficam incertas até chegar um evento novo.
    for (const x of this.execucoes.values()) if (!FINAIS.has(x.estado) && x.origem === "terminal") x.incerto = true;
  }

  aplicar(e) {
    const x = e.execucao ? this.execucoes.get(e.execucao) : null;
    switch (e.tipo) {
      case "pedido": {
        this.execucoes.set(e.execucao, { id: e.execucao, pedido: e.pedido || e.execucao, agente: e.agente || "agt_teste", aplicativo: e.aplicativo || null, verificacao: !!e.verificacao, texto: e.texto, origem: e.origem || "jogo", sessao: e.sessao || null,
          estado: "na_fila", estacao: null, etapas: [], marcos: 0, ferramentas: [], ajudantes: [], negadas: [], resposta: "", criada: e.em, inicio: null, fim: null, uso: null, erro: null, incerto: false });
        this.fila.push(e.execucao);
        break;
      }
      case "estacao_reservada": {
        const est = this.estacoes.find(s => s.id === e.estacao); if (est) est.execucao = e.execucao;
        if (x) { x.estacao = e.estacao; x.estado = "preparando"; }
        this.fila = this.fila.filter(id => id !== e.execucao);
        break;
      }
      case "sessao_iniciada": if (x) { x.sessao = e.sessao; x.estado = "executando"; x.inicio = e.em; x.modelo = e.modelo || null; x.incerto = false; }
        if (e.sessao) this.sessoes.set(e.sessao, { id: e.sessao, origem: e.origem || x?.origem || "jogo", controlada: (e.origem || x?.origem) !== "terminal", ultima: e.em, cwd: e.cwd || null });
        break;
      case "atividade": if (x) {
        const j = e.subagente && x.ajudantes.find(a => a.subagente === e.subagente);
        if (j && j.fase !== "fim") j.ultima = e.em;
        x.incerto = false;
      } break;
      case "ferramenta": if (x && e.subagente) { const j = x.ajudantes.find(a => a.subagente === e.subagente); if (j) { j.ferramentas = (j.ferramentas || 0) + 1; j.ultimaFerramenta = e.nome; j.ultima = e.em; } }
        if (x && e.subagente && FINAIS.has(x.estado)) break;
        if (x) { x.ferramentas.push({ nome: e.nome, em: e.em, subagente: e.subagente || undefined }); if (x.estado === "aguardando_autorizacao" && !this.pendentes(x.id).length) x.estado = "executando"; x.incerto = false; } break;
      case "texto": if (x) { x.resposta = e.substituir ? e.texto : (x.resposta + e.texto); x.incerto = false; } break;
      case "etapa_concluida": if (x && !x.etapas.some(t => t.chave === e.chave)) { x.etapas.push({ chave: e.chave, titulo: e.titulo, em: e.em }); x.marcos++; } break;
      case "autorizacao_pedida": this.autorizacoes.set(e.autorizacao, { id: e.autorizacao, execucao: e.execucao, ferramenta: e.ferramenta, entrada: e.entrada, estado: "pendente", em: e.em }); if (x) x.estado = "aguardando_autorizacao"; break;
      case "autorizacao_respondida": { const a = this.autorizacoes.get(e.autorizacao); if (a) { a.estado = e.decisao; a.respondida = e.em; } if (x && e.motivo) x.negadas.push({ ferramenta: a?.ferramenta, motivo: e.motivo, em: e.em }); if (x && !this.pendentes(x.id).length && !FINAIS.has(x.estado)) x.estado = "executando"; break; }
      case "atencao": if (x) { x.atencao = e.texto; if (!FINAIS.has(x.estado)) x.estado = "aguardando_autorizacao"; } break;
      case "execucao_fim": {
        if (x) { x.estado = e.estado; x.fim = e.em; x.erro = e.motivo || null; x.uso = e.uso || x.uso; if (e.resposta) x.resposta = e.resposta; x.incerto = false; if (e.liberacao) x.liberacao = e.liberacao; }
        for (const est of this.estacoes) if (est.execucao === e.execucao) est.execucao = null;
        this.fila = this.fila.filter(id => id !== e.execucao);
        for (const a of this.autorizacoes.values()) if (a.execucao === e.execucao && a.estado === "pendente") a.estado = "expirada";
        if (e.estado === "limite") this.limite = { ate: e.liberacao || null, motivo: e.motivo };
        break;
      }
      case "limite_liberado": this.limite = null; break;
      case "ajudante": if (x) {
        // Liga o "chamado" pela ferramenta Agent (uso) ao subagente que de fato começou (SubagentStart, id do subagente).
        let j = x.ajudantes.find(a => (e.uso && a.uso === e.uso) || (e.subagente && a.subagente === e.subagente));
        if (!j && e.subagente && e.fase === "inicio") j = x.ajudantes.find(a => !a.subagente && a.especialidade === e.especialidade && a.fase === "chamado");
        if (j?.fase === "fim" && j.subagente) break;
        if (j) { if (!(e.soSemVinculo && j.subagente)) j.fase = e.fase; if (e.subagente) j.subagente = e.subagente; j.ultima = e.em; if (e.fase === "fim" && !(e.soSemVinculo && j.subagente)) j.fim = e.em; }
        else x.ajudantes.push({ agente: e.agente || null, especialidade: e.especialidade || null, uso: e.uso || null, subagente: e.subagente || null, fase: e.fase, em: e.em, ultima: e.em, fim: e.fase === "fim" ? e.em : null, ferramentas: 0 });
      } break;
      case "sessao_fim": { const s = this.sessoes.get(e.sessao); if (s) s.fim = e.em; break; }
      case "incerto": if (x) x.incerto = true; break;
    }
    if (e.sessao && this.sessoes.has(e.sessao)) this.sessoes.get(e.sessao).ultima = e.em;
  }

  pendentes(execucao) { return [...this.autorizacoes.values()].filter(a => a.execucao === execucao && a.estado === "pendente"); }
  livre() { return this.estacoes.find(s => !s.execucao) || null; }
  ativa(execucao) { const x = this.execucoes.get(execucao); return x && !FINAIS.has(x.estado); }
  // Uma sessão só roda uma mensagem por vez: a próxima espera, para as respostas não se misturarem.
  sessaoOcupada(sessao) { return !!sessao && [...this.execucoes.values()].some(x => x.sessao === sessao && !FINAIS.has(x.estado) && x.estado !== "na_fila"); }

  publico() {
    const ordenadas = [...this.execucoes.values()].reverse().sort((a, b) => b.criada - a.criada);
    const sessoesAtivas = new Set([...this.sessoes.values()].filter(s => s.fim == null).map(s => s.id));
    const exec = ordenadas.filter((x, i) => {
      const ultimaDaSessao = sessoesAtivas.delete(x.sessao);
      return i < 60 || ultimaDaSessao || !FINAIS.has(x.estado) || x.ajudantes.some(a => a.fase !== "fim");
    });
    return { estacoes: this.estacoes, fila: this.fila, execucoes: exec, sessoes: [...this.sessoes.values()], autorizacoes: [...this.autorizacoes.values()].filter(a => a.estado === "pendente"), limite: this.limite };
  }
}
