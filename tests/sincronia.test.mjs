import "./i18n-setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Empresa } from "../servico/estado.mjs";
import { abrirEventos, criarHookRecebido } from "../servico/servidor.mjs";
import { conectarAoVivo, trabalhos } from "../web/ao-vivo.js";

function terminal(diario) {
  let agora = 100;
  const relogio = () => agora;
  const agentes = { porEspecialidade: especialidade => especialidade === "teste" ? { id: "agt_ajuda", especialidade } : null };
  const criar = () => {
    const empresa = new Empresa({ diario, relogio });
    const receber = criarHookRecebido({ empresa, agentes, relogio });
    return { empresa, hook: (hook, extra) => receber({ hook, sessao: "sessao-a", ...extra }) };
  };
  return { criar, avancar: ms => { agora += ms; }, ...criar() };
}

test("replay recupera a execução mais recente, inclusive após Stop", t => {
  const pasta = mkdtempSync(join(tmpdir(), "sincronia-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const { hook, criar } = terminal(join(pasta, "diario.jsonl"));
  const ajuda = { agenteId: "ajuda-a", agente: "teste" };
  hook("UserPromptSubmit");
  hook("UserPromptSubmit");
  hook("SubagentStart", ajuda);
  let reinicio = criar();
  reinicio.hook("PostToolUse", { ferramenta: "Read", uso: "uso-a" });
  assert.equal([...reinicio.empresa.execucoes.values()][1].ferramentas.length, 1);
  reinicio.hook("Stop");
  reinicio = criar();
  reinicio.hook("SubagentStop", ajuda);
  const execucoes = [...reinicio.empresa.execucoes.values()];
  assert.equal(execucoes.length, 2);
  assert.equal(execucoes[1].ajudantes[0].fase, "fim");
});

test("hooks recuperam sessões e respeitam a janela do PostToolUse", () => {
  for (const evento of ["Stop", "SubagentStop", "SessionEnd"]) {
    const { hook, empresa } = terminal();
    hook(evento);
    assert.equal(empresa.execucoes.size, 0);
  }
  for (const evento of ["PreToolUse", "PostToolUse", "SubagentStart", "Notification"]) {
    const { hook, empresa, avancar } = terminal();
    hook(evento);
    assert.equal([...empresa.execucoes.values()][0].texto, "Sessão retomada");
    hook("Stop");
    avancar(5000);
    hook("PostToolUse", { uso: "uso-b" });
    assert.equal(empresa.execucoes.size, 1);
    avancar(1);
    hook("PostToolUse", { uso: "uso-c" });
    assert.equal(empresa.execucoes.size, 2);
    hook("Stop");
    hook("PreToolUse", { uso: "uso-d" });
    assert.equal(empresa.execucoes.size, 3);
  }
});

test("ferramenta inicia ajudante uma vez e eventos tardios preservam o dono", () => {
  const { hook, empresa } = terminal();
  const ajuda = { agenteId: "ajuda-a", agente: "teste" };
  hook("PostToolUse", { ...ajuda, uso: "uso-a" });
  const seq = empresa.seq;
  hook("SubagentStart", ajuda);
  hook("PostToolUse", { ...ajuda, uso: "uso-a" });
  assert.equal(empresa.seq, seq);
  hook("Stop");
  hook("UserPromptSubmit");
  hook("PostToolUse", { agenteId: ajuda.agenteId, uso: "uso-b" });
  hook("SubagentStop", { agenteId: ajuda.agenteId });
  hook("PreToolUse", { ...ajuda, uso: "uso-c" });
  const [dono, atual] = empresa.execucoes.values();
  assert.equal(dono.ajudantes[0].ferramentas, 2);
  assert.equal(dono.ajudantes[0].fase, "fim");
  assert.deepEqual(atual.ajudantes, []);
});

test("estado preserva sessões abertas e ajudantes antigos e repetições não gastam seq", () => {
  const { empresa, hook } = terminal();
  hook("UserPromptSubmit");
  hook("SubagentStart", { agenteId: "ajuda-a", agente: "teste" });
  hook("Stop");
  hook("UserPromptSubmit", { sessao: "sessao-b" });
  hook("Stop", { sessao: "sessao-b" });
  for (let i = 0; i < 65; i++) {
    empresa.registrar({ tipo: "pedido", execucao: "exe-" + i });
    empresa.registrar({ tipo: "execucao_fim", execucao: "exe-" + i, estado: "concluida" });
  }
  const ev = empresa.registrar({ tipo: "teste", chave: "unica" });
  assert.equal(empresa.registrar({ tipo: "teste", chave: "unica" }), null);
  assert.equal(empresa.seq, ev.seq);
  assert.equal(empresa.publico().execucoes.filter(x => x.origem === "terminal").length, 2);
});

test("SSE pulsa a cada 10 segundos e fecha aparelho expirado ou revogado", () => {
  for (const motivo of ["expira", "revogado"]) {
    const res = new EventEmitter(), clientes = new Set(), escritos = [];
    let pulsar, cancelado, agora = 100, seq = 2;
    const aparelho = { id: "aparelho", expira: 20_100 };
    res.writeHead = status => assert.equal(status, 200);
    res.write = msg => escritos.push(msg);
    res.end = () => res.emit("close");
    abrirEventos({ res, aparelho, clientes, acesso: { d: { remoto: true } },
      estadoPublico: () => ({ seq, agora }), sequencia: () => seq, relogio: () => agora,
      agendar: (fn, ms) => { assert.equal(ms, 10_000); pulsar = fn; return 1; },
      cancelar: id => { cancelado = id; }
    });
    agora += 10_000;
    seq++;
    pulsar();
    assert.deepEqual(escritos, ['event: estado\ndata: {"seq":2,"agora":100}\n\n', 'event: pulso\ndata: {"seq":3,"agora":10100}\n\n']);
    if (motivo === "expira") agora = aparelho.expira;
    else aparelho.revogado = true;
    pulsar();
    assert.equal(clientes.size, 0);
    assert.equal(cancelado, 1);
  }
});

test("encerrar uma tela a tira da lista na hora, antes de a conexão fechar", () => {
  const clientes = new Set();
  let cancelado = false, fim = false;
  const res = { writeHead() {}, write() { assert.ok(!fim, "escreveu depois do fim"); }, on() {}, end() { assert.equal(clientes.size, 0); fim = true; } };
  abrirEventos({ res, clientes, acesso: {}, estadoPublico: () => ({}), sequencia: () => 1, relogio: () => 1, agendar: () => 1, cancelar: () => { cancelado = true; } });
  assert.equal(clientes.size, 1);
  res.derrubar();
  assert.ok(cancelado && fim);
});

test("trabalhos mantém ajudante depois do fim e tira da estação quem só está na fila", () => {
  const ajuda = { agente: "agt_ajuda", fase: "inicio", em: 0 };
  const estado = { agentes: [{ id: "agt_fila" }], execucoes: [
    { estado: "encerrada", ajudantes: [ajuda] }, { estado: "na_fila", agente: "agt_fila" }
  ] };
  assert.equal(trabalhos(estado, 1).get(ajuda.agente).modo, "trabalhando");
  assert.equal(trabalhos(estado, 16 * 60_000).get(ajuda.agente).modo, "incerto");
  assert.equal(trabalhos(estado, 61 * 60_000).size, 0);
  assert.equal(trabalhos(estado, 1).has("agt_fila"), false);
  ajuda.fase = "fim";
  assert.equal(trabalhos(estado, 1).size, 0);
});

function navegador(t) {
  let agora = 0, vigiar, consultas = 0, resposta;
  const fontes = [], estados = [], situacoes = [];
  const documento = new EventTarget();
  documento.visibilityState = "visible";
  const aoVivo = conectarAoVivo({
    token: "ficticio", documento,
    EventSource: class extends EventTarget {
      constructor(url) {
        super();
        assert.equal(url, "/api/eventos?token=ficticio");
        assert.ok(fontes.every(f => f.readyState === 2));
        this.readyState = 1;
        fontes.push(this);
      }
      close() { this.readyState = 2; }
      enviar(tipo, dados) { this.dispatchEvent(Object.assign(new Event(tipo), { data: JSON.stringify(dados) })); }
    },
    fetch: async (url, opcoes) => {
      assert.equal(url, "/api/estado");
      assert.equal(opcoes.headers.Authorization, "Bearer ficticio");
      consultas++;
      return resposta || { ok: false, status: 500 };
    },
    relogio: () => agora, agendar: fn => { vigiar = fn; }, cancelar: () => {},
    aoEstado: st => estados.push(st.seq), aoSituacao: (...args) => situacoes.push(args)
  });
  t.after(aoVivo.fechar);
  return { fontes, estados, situacoes, aoVivo, consultas: () => consultas,
    resposta: r => { resposta = r; },
    avancar: ms => { agora += ms; vigiar(); },
    mostrar: () => documento.dispatchEvent(new Event("visibilitychange"))
  };
}

const assentar = () => new Promise(resolve => setImmediate(resolve));

test("pulso adiantado e volta da aba sincronizam, sem aceitar estado velho", async t => {
  const n = navegador(t), f = n.fontes[0];
  f.enviar("estado", { seq: 8, agora: 100 });
  n.resposta({ ok: true, json: async () => ({ seq: 10, agora: 200 }) });
  f.enviar("pulso", { seq: 10, agora: 150 });
  await assentar();
  assert.equal(n.aoVivo.agoraServidor(), 200);
  n.resposta({ ok: true, json: async () => ({ seq: 7, agora: 50 }) });
  n.mostrar();
  f.enviar("evento", { estado: { seq: 9, agora: 175 } });
  f.enviar("estado", { seq: 6, agora: 30 });
  await assentar();
  assert.deepEqual(n.estados, [8, 10]);
  assert.equal(n.consultas(), 2);
});

test("silêncio e CLOSED reabrem uma fonte e só estado inicial permite seq menor", t => {
  const n = navegador(t), f = n.fontes[0];
  f.enviar("estado", { seq: 8, agora: 100 });
  n.avancar(24_999);
  assert.equal(f.readyState, 1);
  n.avancar(1);
  assert.equal(f.readyState, 2);
  assert.deepEqual(n.situacoes.at(-1), ["reconectando · última atualização há 25 s", false, undefined]);
  n.avancar(1000);
  const nova = n.fontes[1];
  f.enviar("estado", { seq: 20, agora: 200 });
  nova.enviar("estado", { seq: 1, agora: 300 });
  nova.enviar("estado", { seq: 0, agora: 250 });
  assert.deepEqual(n.estados, [8, 1]);
  assert.equal(n.situacoes.at(-1)[0], "ao vivo");
  nova.readyState = 2;
  n.avancar(1000);
  n.avancar(1000);
  assert.equal(n.fontes.length, 3);
});

test("tentativas consecutivas respeitam o teto de 15 segundos", t => {
  const n = navegador(t);
  for (const espera of [1000, 2000, 4000, 8000, 15_000, 15_000]) {
    const total = n.fontes.length;
    n.fontes.at(-1).onerror();
    n.avancar(espera - 1);
    assert.equal(n.fontes.length, total);
    n.avancar(1);
    assert.equal(n.fontes.length, total + 1);
  }
});

for (const status of [401, 403]) test("conexão avisa e fecha ao receber " + status, async t => {
  const n = navegador(t);
  n.resposta({ ok: false, status });
  n.fontes[0].onerror();
  await assentar();
  assert.equal(n.situacoes.at(-1)[2], status);
  n.avancar(30_000);
  assert.equal(n.fontes.length, 1);
});
