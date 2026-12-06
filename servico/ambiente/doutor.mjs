import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { aplicavel, componentes, conferir, contexto, lerSpec, orientar } from './componentes.mjs';

const gancho = fileURLToPath(new URL('../gancho.mjs', import.meta.url));
const eventos = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification',
  'Stop', 'SubagentStart', 'SubagentStop', 'SessionEnd'];

function ganchosInstalados(ctx) {
  try {
    const cfg = JSON.parse(readFileSync(join(ctx.env.CLAUDE_CONFIG_DIR || join(ctx.casa, '.claude'), 'settings.json'), 'utf8'));
    return eventos.every(evento => cfg.hooks?.[evento]?.some(grupo =>
      grupo.hooks?.some(hook => hook.type === 'command' &&
        (hook.command?.endsWith(`"${gancho}"`) || hook.command?.endsWith(` ${gancho}`)))));
  } catch { return false; }
}

function portaLivre(porta) {
  return new Promise(resolve => {
    if (!Number.isInteger(porta) || porta < 0 || porta > 65535) return resolve(false);
    const servidor = createServer();
    servidor.once('error', () => resolve(false));
    servidor.listen(porta, '127.0.0.1', () => servidor.close(() => resolve(true)));
  });
}

export async function diagnosticar(ctx, { testarPorta = portaLivre, testarGanchos = ganchosInstalados } = {}) {
  const porta = Number(ctx.env.AGENTCO_PORTA || 7700);
  const itens = componentes.filter(item => aplicavel(item, ctx)).map(item => {
    const resultado = conferir(item, ctx);
    const acao = resultado.estado === 'sem login' ? item.login
      : resultado.estado === 'ok' ? null : orientar(item, ctx);
    return { ...resultado, acao };
  });
  const { estado, erros } = lerSpec(ctx);
  return {
    sistema: ctx.sistema,
    componentes: itens,
    spec: { estado, erros },
    porta: { numero: porta, livre: await testarPorta(porta) },
    ganchos: { instalados: testarGanchos(ctx) },
    codigo: Number(itens.some(item => item.obrigatorio && ['falta', 'versão antiga'].includes(item.estado))),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const resultado = await diagnosticar(contexto());
  if (process.argv.includes('--json')) console.log(JSON.stringify(resultado, null, 2));
  else {
    console.log(`Sistema: ${resultado.sistema}`);
    for (const item of resultado.componentes) {
      console.log(`${item.nome}: ${item.estado}${item.versao ? ' (' + item.versao + ')' : ''}${item.acao ? ' — ' + item.acao : ''}`);
    }
    console.log(`Spec: ${resultado.spec.estado}${resultado.spec.erros.length ? ' (' + resultado.spec.erros.join(', ') + ')' : ''}`);
    console.log(`Porta ${resultado.porta.numero}: ${resultado.porta.livre ? 'livre' : 'indisponível'}`);
    console.log(`Ganchos: ${resultado.ganchos.instalados ? 'instalados' : 'faltam — npm run ganchos -- --aplicar'}`);
  }
  process.exitCode = resultado.codigo;
}
