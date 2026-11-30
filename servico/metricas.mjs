// Métricas de desempenho calculadas só a partir do diário de eventos (nada é estimado fora dele):
// por agente e no total, quantas execuções, quantas concluídas, duração típica, turnos, tokens,
// pedidos de autorização (permitidos, negados, negados pela ficha) e quanto tempo o trabalho ficou esperando você.
import { FINAIS } from "./estado.mjs";

const mediana = v => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const p90 = v => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(s.length * .9) - 1)]; };

function vazio() {
  return { execucoes: 0, ativas: 0, concluidas: 0, parciais: 0, falhas: 0, canceladas: 0, outras: 0, duracoes: [], turnos: 0, tokens_entrada: 0, tokens_saida: 0, marcos: 0, ferramentas: 0 };
}
function fechar(g) {
  const terminadas = g.execucoes - g.ativas;
  return {
    execucoes: g.execucoes, ativas: g.ativas, concluidas: g.concluidas, parciais: g.parciais, falhas: g.falhas, canceladas: g.canceladas, outras: g.outras,
    taxa_conclusao: terminadas ? Math.round(g.concluidas / terminadas * 1000) / 10 : null,
    duracao_mediana_ms: mediana(g.duracoes), duracao_p90_ms: p90(g.duracoes),
    turnos: g.turnos, tokens: { entrada: g.tokens_entrada, saida: g.tokens_saida }, marcos: g.marcos, ferramentas: g.ferramentas
  };
}

/** Desempenho por agente e total. `agentes` é o cadastro (para os nomes); `agora` vem do relógio do serviço. */
export function metricas(empresa, agentes, agora = Date.now()) {
  const porAgente = new Map(), total = vazio();
  const grupo = id => { if (!porAgente.has(id)) porAgente.set(id, vazio()); return porAgente.get(id); };
  for (const x of empresa.execucoes.values()) {
    for (const g of [total, grupo(x.agente || "agt_teste")]) {
      g.execucoes++;
      if (!FINAIS.has(x.estado)) { g.ativas++; continue; }
      if (x.estado === "concluida") g.concluidas++; else if (x.estado === "parcial") g.parciais++; else if (x.estado === "falha" || x.estado === "interrompida") g.falhas++; else if (x.estado === "cancelada") g.canceladas++; else g.outras++;
      const dur = x.uso?.duracao_ms ?? (x.inicio && x.fim ? x.fim - x.inicio : null); if (dur != null) g.duracoes.push(dur);
      g.turnos += x.uso?.turnos || 0; g.tokens_entrada += x.uso?.tokens?.entrada || 0; g.tokens_saida += x.uso?.tokens?.saida || 0;
      g.marcos += x.marcos || 0; g.ferramentas += x.ferramentas?.length || 0;
    }
  }
  // Autorizações: pedidas, permitidas, negadas, negadas pela ficha antes de perguntar, expiradas, e tempo de espera por você.
  const aut = { pedidas: 0, permitidas: 0, negadas: 0, negadas_pela_ficha: 0, expiradas: 0, pendentes: 0, espera_mediana_ms: null };
  const esperas = [];
  for (const a of empresa.autorizacoes.values()) {
    aut.pedidas++;
    if (a.estado === "permitida") aut.permitidas++; else if (a.estado === "negada") aut.negadas++; else if (a.estado === "expirada") aut.expiradas++; else if (a.estado === "pendente") aut.pendentes++;
    if (a.respondida && a.em) esperas.push(a.respondida - a.em);
  }
  for (const x of empresa.execucoes.values()) aut.negadas_pela_ficha += x.negadas?.length || 0;
  aut.espera_mediana_ms = mediana(esperas);
  const nome = id => id === "agt_teste" ? "personagem de teste" : id === "agt_terminal" ? "sessões do terminal" : agentes?.get(id) ? agentes.nome(agentes.get(id)) : id;
  return {
    gerado_em: agora,
    total: fechar(total),
    agentes: [...porAgente].map(([id, g]) => ({ agente: id, nome: nome(id), ...fechar(g) })).sort((a, b) => b.execucoes - a.execucoes),
    autorizacoes: aut,
    estacoes: { total: empresa.estacoes.length, ocupadas: empresa.estacoes.filter(e => e.execucao).length, fila: empresa.fila.length },
    limite: empresa.limite
  };
}
