// debug_monitor.js
// Preload de monitoramento de erros via Telegram.
// Uso: node -r ./debug_monitor.js membro_flow_1.js

const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

try { require('dotenv').config(); } catch (_) {}

const https = require('https');

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN || '';
const OWNER_TELEGRAM_ID = process.env.OWNER_TELEGRAM_ID || '';

function escaparHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function enviarTelegram(texto) {
  if (!TELEGRAM_TOKEN || !OWNER_TELEGRAM_ID) return;
  const payload = JSON.stringify({
    chat_id: OWNER_TELEGRAM_ID,
    text: String(texto).slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
  const req = https.request({
    hostname: 'api.telegram.org',
    path: `/bot${TELEGRAM_TOKEN}/sendMessage`,
    method: 'POST',
    family: 4,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
  }, (res) => { res.resume(); });
  req.on('error', () => {});
  req.setTimeout(8000, () => req.destroy());
  req.write(payload);
  req.end();
}

const recentes = new Map();

function reportarErro(origem, err, extra = '') {
  let nome = 'Error';
  let msg = '';
  let stack = '';

  if (err instanceof Error) {
    nome = err.name || 'Error';
    msg = err.message || '';
    stack = err.stack || '';
  } else if (err && typeof err === 'object') {
    nome = err.name || 'Error';
    try { msg = err.message || JSON.stringify(err).slice(0, 500); }
    catch (_) { msg = String(err); }
    stack = err.stack || '';
  } else {
    msg = String(err);
  }

  const texto =
    `<b>🚨 ERRO NO BOT</b>\n` +
    `<b>Origem:</b> <code>${escaparHtml(origem)}</code>\n` +
    `<b>Tipo:</b> <code>${escaparHtml(nome)}</code>\n` +
    `<b>Mensagem:</b> ${escaparHtml(msg).slice(0, 700)}\n` +
    (extra ? `<b>Extra:</b> ${escaparHtml(extra).slice(0, 400)}\n` : '') +
    `\n<pre>${escaparHtml(stack || '(sem stack)').slice(0, 2000)}</pre>`;

  const chave = `${origem}|${nome}|${msg}|${stack.slice(0, 200)}`;
  const agora = Date.now();
  const ultimo = recentes.get(chave);
  if (ultimo && agora - ultimo < 15000) return;
  recentes.set(chave, agora);
  if (recentes.size > 300) {
    for (const [k, t] of recentes) {
      if (agora - t > 60000) recentes.delete(k);
    }
  }

  console.log(`[MONITOR] Erro capturado (${origem}): ${nome}: ${msg}`);
  enviarTelegram(texto);
}

// ----------------------------------------------------------------------------
// Intercepta console.error para capturar erros tratados pelo membro_flow_1
// ----------------------------------------------------------------------------
const origConsoleError = console.error.bind(console);

console.error = (...args) => {
  try { origConsoleError(...args); } catch (_) {}

  try {
    const errObj = args.find(a => a instanceof Error);
    if (errObj) {
      const extra = args
        .filter(a => a !== errObj)
        .map(a => (typeof a === 'string' ? a : ''))
        .filter(Boolean)
        .join(' ')
        .slice(0, 300);
      reportarErro('console.error', errObj, extra);
      return;
    }

    const texto = args.map(a => {
      if (typeof a === 'string') return a;
      try { return JSON.stringify(a); } catch (_) { return String(a); }
    }).join(' ');

    if (/erro|error|exception|typeerror|referenceerror|cannot|is not a function|undefined/i.test(texto)) {
      reportarErro('console.error', new Error(texto.slice(0, 1000)));
    }
  } catch (_) {}
};

// ----------------------------------------------------------------------------
// Erros globais
// ----------------------------------------------------------------------------
process.on('uncaughtException', (err) => {
  try { origConsoleError('[MONITOR] uncaughtException:', err); } catch (_) {}
  reportarErro('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  try { origConsoleError('[MONITOR] unhandledRejection:', reason); } catch (_) {}
  reportarErro(
    'unhandledRejection',
    reason instanceof Error ? reason : new Error(String(reason))
  );
});

// ----------------------------------------------------------------------------
// Envolve as funções exportadas dos membros 2..6 para capturar erros nos botões
// ----------------------------------------------------------------------------
function envolverModulo(nomeModulo, mod) {
  if (!mod || typeof mod !== 'object') return;
  for (const key of Object.keys(mod)) {
    const original = mod[key];
    if (typeof original !== 'function') continue;
    if (original.__monitorWrapped) continue;

    const wrapped = function (...args) {
      try {
        const res = original.apply(this, args);
        if (res && typeof res.then === 'function') {
          return res.catch((err) => {
            reportarErro(`${nomeModulo}.${key}`, err);
            throw err;
          });
        }
        return res;
      } catch (err) {
        reportarErro(`${nomeModulo}.${key}`, err);
        throw err;
      }
    };

    wrapped.__monitorWrapped = true;
    try { Object.defineProperty(wrapped, 'name', { value: original.name || key }); } catch (_) {}
    mod[key] = wrapped;
  }
}

const ESPERADOS = [
  { n: 2, arquivo: './membro_flow_2', funcoes: ['processarFluxoAdicionarSaldo'], mapas: ['estadosUsuario'] },
  { n: 3, arquivo: './membro_flow_3', funcoes: ['processarFluxoPremium'], mapas: ['estadosPremium'] },
  { n: 4, arquivo: './membro_flow_4', funcoes: ['processarFluxoConta'], mapas: ['estadosBonus'] },
  { n: 5, arquivo: './membro_flow_5', funcoes: ['processarFluxoAssociados'], mapas: ['estadosAssociados'] },
  {
    n: 6,
    arquivo: './membro_flow_6',
    funcoes: [
      'verificarRateLimit',
      'enviarBloqueioTemporario',
      'processarRespostaFlowAviso',
      'revogarAcesso',
      'processarFluxoSeguranca',
    ],
    mapas: ['participacaoEstado'],
  },
];

const problemas = [];
const linhasStatus = [];

for (const item of ESPERADOS) {
  const nomeArquivo = item.arquivo.replace('./', '');
  try {
    const mod = require(item.arquivo);
    envolverModulo(`membro_flow_${item.n}`, mod);

    const faltando = [];
    for (const f of item.funcoes) {
      if (typeof mod[f] !== 'function') faltando.push(`função ${f}`);
    }
    for (const m of item.mapas) {
      if (!(mod[m] instanceof Map)) faltando.push(`Map ${m}`);
    }

    if (faltando.length) {
      linhasStatus.push(`❌ <code>${nomeArquivo}</code>: faltando ${escaparHtml(faltando.join(', '))}`);
      problemas.push(nomeArquivo);
    } else {
      linhasStatus.push(`✅ <code>${nomeArquivo}</code> OK`);
    }
  } catch (err) {
    linhasStatus.push(`❌ <code>${nomeArquivo}</code> falhou ao carregar: ${escaparHtml(err.message)}`);
    problemas.push(nomeArquivo);
    reportarErro(`require ${item.arquivo}`, err);
  }
}

// ----------------------------------------------------------------------------
// Mensagem inicial no Telegram (diagnóstico)
// ----------------------------------------------------------------------------
if (process.env.MONITOR_BOOT_MSG !== 'false') {
  setTimeout(() => {
    if (!TELEGRAM_TOKEN || !OWNER_TELEGRAM_ID) return;
    const titulo = problemas.length
      ? '⚠️ <b>Monitor ativo — há módulos com problemas</b>'
      : '✅ <b>Monitor de erros ativo</b>';
    enviarTelegram(
      `${titulo}\n\n${linhasStatus.join('\n')}\n\n` +
      `Quando ocorrer erro ao clicar nos botões, eu mando aqui.`
    );
  }, 3000);
}

console.log('[MONITOR] Preload de monitoramento carregado.');
