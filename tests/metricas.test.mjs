// Métricas de desempenho: tudo sai do diário. Um diário montado à mão dá números conferíveis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Empresa } from "../servico/estado.mjs";
import { metricas } from "../servico/metricas.mjs";

test("execuções, taxa de conclusão, duração, autorizações e negadas pela ficha vêm do diário", () => {
  const pasta = mkdtempSync(join(tmpdir(), "empresa-met-"));
  let agora = 1_000_000;
  const empresa = new Empresa({ diario: join(pasta, "diario.jsonl"), estacoes: 2, relogio: () => agora });
  try {
    const r = (ev, ms = 0) => { agora += ms; empresa.registrar(ev); };
    for (const [id, agente, dur, fim] of [["x1", "agt_a", 10_000, "concluida"], ["x2", "agt_a", 30_000, "falha"], ["x3", "agt_b", 20_000, "concluida"]]) {
      r({ tipo: "pedido", execucao: id, agente, texto: "pedido " + id });
      r({ tipo: "sessao_iniciada", execucao: id, sessao: "s_" + id });
      r({ tipo: "ferramenta", execucao: id, nome: "Read" });
      r({ tipo: "etapa_concluida", execucao: id, chave: id + "-1", titulo: "etapa" });
      r({ tipo: "execucao_fim", execucao: id, estado: fim, uso: { duracao_ms: dur, turnos: 2, tokens: { entrada: 100, saida: 50 } } }, dur);
    }
    r({ tipo: "pedido", execucao: "x4", agente: "agt_b", texto: "ainda rodando" });
    r({ tipo: "autorizacao_pedida", execucao: "x4", autorizacao: "aut1", ferramenta: "Write", entrada: "{}" });
    r({ tipo: "autorizacao_respondida", execucao: "x4", autorizacao: "aut1", decisao: "permitida" }, 4_000);
    r({ tipo: "autorizacao_pedida", execucao: "x4", autorizacao: "aut2", ferramenta: "Write", entrada: "{}" });
    r({ tipo: "autorizacao_respondida", execucao: "x4", autorizacao: "aut2", decisao: "negada", motivo: "fora dos arquivos da ficha" });

    const m = metricas(empresa, null, agora);
    assert.equal(m.total.execucoes, 4); assert.equal(m.total.ativas, 1); assert.equal(m.total.concluidas, 2); assert.equal(m.total.falhas, 1);
    assert.equal(m.total.taxa_conclusao, 66.7);
    assert.equal(m.total.duracao_mediana_ms, 20_000); assert.equal(m.total.duracao_p90_ms, 30_000);
    assert.equal(m.total.turnos, 6); assert.deepEqual(m.total.tokens, { entrada: 300, saida: 150 }); assert.equal(m.total.marcos, 3); assert.equal(m.total.ferramentas, 3);
    const a = m.agentes.find(g => g.agente === "agt_a"); assert.equal(a.execucoes, 2); assert.equal(a.taxa_conclusao, 50);
    assert.equal(m.autorizacoes.pedidas, 2); assert.equal(m.autorizacoes.permitidas, 1); assert.equal(m.autorizacoes.negadas, 1);
    assert.equal(m.autorizacoes.negadas_pela_ficha, 1); assert.equal(m.autorizacoes.espera_mediana_ms, 2_000);
    assert.equal(m.estacoes.total, 2);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});
