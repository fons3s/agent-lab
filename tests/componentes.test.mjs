import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { contexto, gerenciarComponentes } from '../servico/ambiente/componentes.mjs';
import { diagnosticar } from '../servico/ambiente/doutor.mjs';

function ambiente(t, { escolhas, sistema = 'ubuntu', desktop = false, instalados = {},
  falhar = [], porta = '7700' } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'agentco-teste-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, 'ambiente.json');
  if (escolhas) writeFileSync(arquivo, JSON.stringify({
    versao: 1,
    uso: { tipo: 'software', descricao: 'Exemplo', projetos: '~/projetos' },
    agentes: [{ id: 'teste', nome: 'Teste', modelo: 'generico', faz: ['testes'], naoFaz: ['publicar'], projeto: 'exemplo', escrita: [], autonomia: 'perguntar' }],
    aparencia: { nome: 'Exemplo', placa: 'EXEMPLO', tema: 'neutro', semente: 'exemplo', icone: null,
      cores: { fundo: '#ffffff', superficie: '#aaaaaa', texto: '#222222', destaque: '#0000ff' }, referencias: [] },
    telas: { inicio: 'mundo', ativas: ['mundo'], blocos: ['autorizacoes'] },
    autonomia: { nivel: 'perguntar', execucoesParalelas: 1, sempreNegar: [] },
    componentes: { claude: true, codex: false, graphify: false, obsidian: false, tailscale: false, ...escolhas },
  }));
  const comandos = [];
  const downloads = new Map();
  const ctx = contexto({ sistema, desktop, casa: pasta, env: { AGENTCO_AMBIENTE: pasta, AGENTCO_PORTA: porta },
    executar(bin, args, opcoes) {
      const nome = basename(bin);
      if (!opcoes?.instalacao) {
        if (args[0] === 'auth') return { ok: true, saida: '{"loggedIn":false}' };
        if (args[0] === 'login') return { ok: false, erro: 'Not logged in' };
        return { ok: Boolean(instalados[nome]), saida: instalados[nome] || '' };
      }
      comandos.push([nome, ...args]);
      if (nome === 'curl') {
        const [, , destino, url] = args;
        downloads.set(destino, url.includes('claude.ai') ? 'claude' : 'uv');
        return { ok: true };
      }
      const item = nome === 'bash' ? downloads.get(args[0])
        : { uv: 'graphify', npm: 'codex', brew: 'git' }[nome];
      if (!item || falhar.includes(item)) return { ok: false };
      instalados[item] = '1.2.3';
      return { ok: true };
    },
  });
  return { ctx, comandos, arquivo, pasta };
}

test('plano sem escrita ou instalação; mostra comandos administrativos', t => {
  const { ctx, comandos, pasta } = ambiente(t, { escolhas: { obsidian: true, tailscale: true } });
  const plano = gerenciarComponentes(ctx);
  assert.equal(plano.spec, 'válido');
  assert.deepEqual(comandos, []);
  assert.equal(existsSync(join(pasta, 'cofre')), false);
  assert.match(plano.planejados.join(), /https:\/\/claude\.ai\/install\.sh/);
  assert.match(plano.acoes.join(), /sudo apt install git/);
  assert.match(plano.acoes.join(), /https:\/\/tailscale\.com\/install\.sh/);
  assert.match(plano.acoes.join(), /área de trabalho/);
  assert.doesNotMatch(plano.planejados.join(), /Codex/);
});

test('aplicação registra falha, continua, resolve uv e usa arquivo temporário', t => {
  const { ctx, comandos } = ambiente(t, { escolhas: { graphify: true, codex: true }, falhar: ['claude'] });
  const resumo = gerenciarComponentes(ctx, { aplicar: true });
  assert.deepEqual(resumo.falharam, ['Claude Code']);
  assert.deepEqual(resumo.instalados, ['Codex', 'uv', 'graphify']);
  assert.deepEqual(comandos.map(cmd => cmd[0]), ['curl', 'bash', 'npm', 'curl', 'bash', 'uv']);
  assert.equal(comandos[0][3], comandos[1][1]);
  assert.equal(existsSync(comandos[0][3]), false);
  assert.deepEqual(comandos.at(-1), ['uv', 'tool', 'install', 'graphifyy']);
  assert.ok(resumo.acoes.includes('codex login'));
});

test('macOS usa brew para Git e preserva a instalação existente', t => {
  const { ctx, comandos } = ambiente(t, { sistema: 'macos', instalados: { tmux: '3.4', claude: '2.1.0', node: 'v22.0.0' }, escolhas: {} });
  assert.deepEqual(gerenciarComponentes(ctx, { aplicar: true }).instalados, ['Git']);
  assert.deepEqual(comandos, [['brew', 'install', 'git']]);
  assert.deepEqual(gerenciarComponentes(ctx, { aplicar: true }).existentes, ['Node.js', 'Git', 'tmux', 'Claude Code']);
});

test('cofre é preparado mesmo sem interface gráfica e preserva notas', t => {
  const { ctx, pasta } = ambiente(t, { escolhas: { obsidian: true } });
  gerenciarComponentes(ctx, { aplicar: true });
  const inicio = join(pasta, 'cofre', 'Inicio.md');
  assert.match(readFileSync(inicio, 'utf8'), /Início/);
  writeFileSync(inicio, 'Nota editada');
  gerenciarComponentes(ctx, { aplicar: true });
  for (const nome of ['Notas', 'Decisoes', 'Mapas']) assert.ok(existsSync(join(pasta, 'cofre', nome)));
  assert.equal(readFileSync(inicio, 'utf8'), 'Nota editada');
});

test('spec ausente ou inválido bloqueia instalação', t => {
  const { ctx, comandos, arquivo } = ambiente(t);
  assert.equal(gerenciarComponentes(ctx, { aplicar: true }).spec, 'ausente');
  writeFileSync(arquivo, '{ "componentes": { "claude": true } }');
  assert.equal(gerenciarComponentes(ctx, { aplicar: true }).spec, 'inválido');
  assert.deepEqual(comandos, []);
});

test('doutor informa versão, login, porta e ganchos sem exigir opcionais', async t => {
  const instalados = { node: 'v19.9.0', git: '2.1.0', tmux: '3.4', claude: '2.1.0' };
  const { ctx } = ambiente(t, { sistema: 'wsl', instalados, porta: '9000' });
  const sondas = {
    testarPorta: async porta => { assert.equal(porta, 9000); return false; },
    testarGanchos: () => true,
  };
  const diagnostico = await diagnosticar(ctx, sondas);
  assert.equal(diagnostico.sistema, 'wsl');
  assert.equal(diagnostico.codigo, 1);
  assert.equal(diagnostico.componentes.find(item => item.id === 'node').estado, 'versão antiga');
  assert.equal(diagnostico.componentes.find(item => item.id === 'claude').estado, 'sem login');
  assert.deepEqual(diagnostico.porta, { numero: 9000, livre: false });
  assert.deepEqual(diagnostico.ganchos, { instalados: true });
  assert.equal(diagnostico.spec.estado, 'ausente');
  instalados.node = 'v20.0.0';
  const final = await diagnosticar(ctx, sondas);
  assert.equal(final.codigo, 0, JSON.stringify(final.componentes));
});

test('Windows exige Ubuntu no WSL e identifica nome da distribuição', async t => {
  const instalados = {};
  const { ctx } = ambiente(t, { sistema: 'windows', instalados });
  const sondas = { testarPorta: () => true, testarGanchos: () => false };
  assert.equal((await diagnosticar(ctx, sondas)).codigo, 1);
  instalados['wsl.exe'] = 'docker-desktop\r\nUbuntu-24.04\r\n';
  const final = await diagnosticar(ctx, sondas);
  assert.equal(final.codigo, 0, JSON.stringify(final.componentes));
});
