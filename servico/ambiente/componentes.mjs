import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validarSpec } from './spec.mjs';

export function executar(comando, args, opcoes = {}) {
  const resultado = spawnSync(comando, args, {
    encoding: 'utf8',
    timeout: opcoes.instalacao ? undefined : 5000,
    stdio: opcoes.instalacao ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  });
  return { ok: resultado.status === 0, saida: resultado.stdout || '', erro: resultado.stderr || '' };
}

export function contexto({ executar: exec = executar, env = process.env, casa = homedir(),
  plataforma = process.platform, kernel = release(), sistema, desktop } = {}) {
  sistema ??= plataforma === 'win32' ? 'windows' : plataforma === 'darwin' ? 'macos'
    : plataforma === 'linux' ? (/microsoft/i.test(kernel) || env.WSL_DISTRO_NAME ? 'wsl' : 'ubuntu')
    : plataforma;
  return {
    executar: exec, sistema, env, casa,
    desktop: desktop ?? Boolean(env.DISPLAY || env.WAYLAND_DISPLAY),
    pasta: env.AGENTCO_AMBIENTE || join(casa, '.agent-company', 'ambiente'),
  };
}

const comando = (...args) => ({ args });
const script = url => ({ url });
const nosTres = metodo => ({ ubuntu: metodo, wsl: metodo, macos: metodo });
const pacote = nome => ({
  ubuntu: comando('sudo', 'apt', 'install', nome),
  wsl: comando('sudo', 'apt', 'install', nome),
  macos: comando('brew', 'install', nome),
});
const versao = (ctx, args) => ctx.executar(args[0], args.slice(1));
const detectar = (bin, ...args) => ctx => versao(ctx, [bin, ...(args.length ? args : ['--version'])]);
const local = (bin, ...args) => ctx => {
  const resultado = detectar(bin, ...args)(ctx);
  return resultado.ok ? resultado : detectar(join(ctx.casa, '.local', 'bin', bin), ...args)(ctx);
};
const adminLinux = ctx => ctx.sistema === 'ubuntu' || ctx.sistema === 'wsl';
const flatpak = comando('flatpak', 'install', 'flathub', 'md.obsidian.Obsidian');

function loginClaude(ctx) {
  const resultado = local('claude', 'auth', 'status', '--json')(ctx);
  try { return JSON.parse(resultado.saida).loggedIn; } catch { return undefined; }
}

function loginCodex(ctx) {
  const resultado = ctx.executar('codex', ['login', 'status']);
  if (resultado.ok) return true;
  if (/not logged in/i.test(resultado.saida + (resultado.erro || ''))) return false;
}

function tailscale(ctx, ...args) {
  const resultado = ctx.executar('tailscale', args);
  if (ctx.sistema !== 'macos' || resultado.ok) return resultado;
  return ctx.executar('/Applications/Tailscale.app/Contents/MacOS/Tailscale', args);
}

function loginTailscale(ctx) {
  const resultado = tailscale(ctx, 'status', '--json');
  try {
    const estado = JSON.parse(resultado.saida).BackendState;
    if (estado === 'NeedsLogin') return false;
    if (estado === 'Running') return true;
  } catch { return undefined; }
}

function ubuntuWsl(ctx) {
  const lista = ctx.executar('wsl.exe', ['--list', '--quiet']);
  return { ok: lista.ok && /^\s*Ubuntu(?:-[\d.]+)?\s*$/im.test(lista.saida.replaceAll('\0', '')) };
}

function obsidian(ctx) {
  if (ctx.sistema === 'macos') {
    return { ok: ['/Applications', join(ctx.casa, 'Applications')].some(pasta => existsSync(join(pasta, 'Obsidian.app'))) };
  }
  if (ctx.sistema === 'windows' || ctx.sistema === 'wsl') {
    return ctx.executar('winget.exe', ['list', '--id', 'Obsidian.Obsidian', '-e', '--disable-interactivity']);
  }
  const instalado = ctx.executar('flatpak', ['info', 'md.obsidian.Obsidian']);
  return instalado.ok ? instalado : detectar('obsidian')(ctx);
}

export const componentes = [
  { id: 'ubuntu', nome: 'Ubuntu no WSL', obrigatorio: true, detectar: ubuntuWsl,
    instalar: { windows: comando('wsl', '--install', '-d', 'Ubuntu-24.04') }, precisaAdmin: true },
  { id: 'node', nome: 'Node.js', obrigatorio: true, detectar: detectar(process.execPath), versaoMinima: '20' },
  { id: 'git', nome: 'Git', obrigatorio: true, detectar: detectar('git'), instalar: pacote('git'), precisaAdmin: adminLinux },
  { id: 'tmux', nome: 'tmux', obrigatorio: true, detectar: detectar('tmux', '-V'), instalar: pacote('tmux'), precisaAdmin: adminLinux },
  { id: 'claude', nome: 'Claude Code', obrigatorio: true, detectar: local('claude'),
    instalar: nosTres(script('https://claude.ai/install.sh')), login: 'claude auth login', verificar: loginClaude },
  { id: 'codex', nome: 'Codex', detectar: detectar('codex'),
    instalar: nosTres(comando('npm', 'install', '-g', '@openai/codex')), login: 'codex login', verificar: loginCodex },
  { id: 'uv', nome: 'uv', detectar: local('uv'), instalar: nosTres(script('https://astral.sh/uv/install.sh')) },
  { id: 'graphify', nome: 'graphify', detectar: local('graphify', '--help'),
    instalar: nosTres(comando('uv', 'tool', 'install', 'graphifyy')) },
  { id: 'obsidian', nome: 'Obsidian', detectar: obsidian,
    instalar: { ubuntu: flatpak, wsl: comando('winget.exe', 'install', '--id', 'Obsidian.Obsidian', '-e'), macos: comando('brew', 'install', '--cask', 'obsidian'),
      windows: comando('winget', 'install', '--id', 'Obsidian.Obsidian', '-e') } },
  { id: 'tailscale', nome: 'Tailscale', detectar: ctx => tailscale(ctx, 'version'),
    instalar: { ubuntu: script('https://tailscale.com/install.sh'), wsl: script('https://tailscale.com/install.sh'),
      macos: comando('brew', 'install', '--cask', 'tailscale-app') }, precisaAdmin: true,
    login: 'tailscale up', verificar: loginTailscale },
].map(item => ({
  obrigatorio: false, versaoMinima: null, instalar: {}, precisaAdmin: false, login: null,
  verificar: () => undefined, ...item,
}));

export function aplicavel(item, ctx) {
  return ctx.sistema === 'windows' ? ['ubuntu', 'obsidian'].includes(item.id) : item.id !== 'ubuntu';
}

export function conferir(item, ctx) {
  const detectado = item.detectar(ctx);
  const versao = detectado.saida?.match(/\bv?(\d+(?:\.\d+)+)/i)?.[1] ?? null;
  let estado = 'ok';
  if (!detectado.ok) estado = 'falta';
  else if (item.versaoMinima && (!versao || Number(versao.split('.')[0]) < Number(item.versaoMinima))) estado = 'versão antiga';
  else if (item.verificar(ctx) === false) estado = 'sem login';
  return { id: item.id, nome: item.nome, obrigatorio: item.obrigatorio, estado, versao };
}

export function lerSpec(ctx) {
  let dados;
  try { dados = JSON.parse(readFileSync(join(ctx.pasta, 'ambiente.json'), 'utf8')); }
  catch (erro) {
    return erro.code === 'ENOENT' ? { estado: 'ausente', erros: [], escolhas: {} } : { estado: 'inválido', erros: ['ambiente.json'], escolhas: {} };
  }
  const { erros, spec } = validarSpec(dados);
  return { estado: erros.length ? 'inválido' : 'válido', erros: erros.map(e => e.campo), escolhas: spec?.componentes ?? {} };
}

function instalarMetodo(ctx, metodo) {
  const opcoes = { instalacao: true };
  if (metodo.args) {
    const [bin, ...args] = metodo.args;
    const executavel = bin === 'uv' && !detectar('uv')(ctx).ok ? join(ctx.casa, '.local', 'bin', bin) : bin;
    return ctx.executar(executavel, args, opcoes).ok;
  }
  const pasta = mkdtempSync(join(tmpdir(), 'agentco-'));
  try {
    const arquivo = join(pasta, 'instalar.sh');
    return ctx.executar('curl', ['-fsSL', '-o', arquivo, metodo.url], opcoes).ok &&
      ctx.executar('bash', [arquivo], opcoes).ok;
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

export function orientar(item, ctx) {
  const metodo = item.instalar[ctx.sistema];
  if (item.id === 'node') return './instalar.sh';
  if (!metodo) return 'Consulte o instalador oficial.';
  if (metodo === flatpak && !ctx.desktop) return 'Use o Obsidian em um sistema com área de trabalho.';
  if (metodo.args) return metodo.args.join(' ');
  return `(arquivo=$(mktemp) && trap 'rm -f "$arquivo"' EXIT && curl -fsSL -o "$arquivo" ${metodo.url} && bash "$arquivo")`;
}

function criarCofre(ctx) {
  const cofre = join(ctx.pasta, 'cofre');
  for (const pasta of ['Notas', 'Decisoes', 'Mapas']) mkdirSync(join(cofre, pasta), { recursive: true });
  try {
    writeFileSync(join(cofre, 'Inicio.md'), '# Início\n\n- [[Notas]]\n- [[Decisoes]]\n- [[Mapas]]\n', { flag: 'wx' });
  } catch (erro) {
    if (erro.code !== 'EEXIST') throw erro;
  }
}

export function gerenciarComponentes(ctx, { aplicar = false } = {}) {
  const { estado, erros, escolhas } = lerSpec(ctx);
  const resumo = { spec: estado, erros, planejados: [], instalados: [], existentes: [], falharam: [], acoes: [] };
  if (estado !== 'válido') return resumo;
  let uvDisponivel = true;
  for (const item of componentes.filter(item => aplicavel(item, ctx))) {
    if (!(item.obrigatorio || escolhas[item.id] === true || (item.id === 'uv' && escolhas.graphify === true))) continue;
    const atual = conferir(item, ctx);
    const metodo = item.instalar[ctx.sistema];
    if (atual.estado === 'ok' || atual.estado === 'sem login') {
      resumo.existentes.push(item.nome);
      if (atual.estado === 'sem login') resumo.acoes.push(item.login);
      continue;
    }
    if (!metodo || (metodo === flatpak && !ctx.desktop) ||
        (typeof item.precisaAdmin === 'function' ? item.precisaAdmin(ctx) : item.precisaAdmin)) {
      resumo.acoes.push(`${item.nome} — ${orientar(item, ctx)}`);
    } else if (!aplicar) {
      resumo.planejados.push(`${item.nome} — ${orientar(item, ctx)}`);
    } else {
      try {
        if ((item.id === 'graphify' && !uvDisponivel) || !instalarMetodo(ctx, metodo)) throw new Error();
        const depois = conferir(item, ctx);
        if (['falta', 'versão antiga'].includes(depois.estado)) throw new Error();
        resumo.instalados.push(item.nome);
        if (item.login && depois.estado !== 'ok') resumo.acoes.push(item.login);
      } catch {
        resumo.falharam.push(item.nome);
        resumo.acoes.push(`${item.nome} — ${orientar(item, ctx)}`);
        if (item.id === 'uv') uvDisponivel = false;
      }
    }
  }
  if (escolhas.obsidian === true) {
    if (!aplicar) resumo.planejados.push('Preparar o cofre do Obsidian');
    else {
      try { criarCofre(ctx); } catch { resumo.falharam.push('Cofre do Obsidian'); }
    }
  }
  return resumo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const aplicar = process.argv.includes('--aplicar');
  const resumo = gerenciarComponentes(contexto(), { aplicar });
  console.log(`Spec: ${resumo.spec}${resumo.erros.length ? ' (' + resumo.erros.join(', ') + ')' : ''}`);
  for (const [chave, titulo] of Object.entries({
    planejados: 'Plano', instalados: 'Instalados', existentes: 'Já existiam',
    falharam: 'Falharam', acoes: 'Ações manuais',
  })) console.log(`${titulo}: ${resumo[chave].join(' | ') || 'nenhum'}`);
  if (aplicar && (resumo.spec !== 'válido' || resumo.falharam.length)) process.exitCode = 1;
}
