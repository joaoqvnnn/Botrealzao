// membro_flow_1.js
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  jidNormalizedUser,
  isJidGroup,
  isJidNewsletter,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');
const { Telegraf } = require('telegraf');
const pino = require('pino');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const flow2 = require('./membro_flow_2');
const flow3 = require('./membro_flow_3');
const flow4 = require('./membro_flow_4');
const flow5 = require('./membro_flow_5');
const flow6 = require('./membro_flow_6');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const USE_PAIRING_CODE = process.env.USE_PAIRING_CODE === 'true';
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN || '';
const OWNER_TELEGRAM_ID = process.env.OWNER_TELEGRAM_ID || '';
const OWNER_WHATSAPP_NUMBER = process.env.OWNER_WHATSAPP_NUMBER || '';
const PORT = parseInt(process.env.PORT || '3000', 10);
const CONFIG_FILE = path.join(AUTH_FOLDER, 'config_links.json');

const CONFIG = {
  CANAL_JID: process.env.CANAL_JID || '',
  GRUPO_JID: process.env.GRUPO_JID || '',
  CANAL_LINK: process.env.CANAL_LINK || '',
  GRUPO_LINK: process.env.GRUPO_LINK || '',
  CANAL_MODO: process.env.CANAL_MODO || 'auto',
  LOJA_NOME: 'DOGUINHA STORE',
  RECONNECT_DELAY_MS: 5000,
  PARTICIPACAO_CHECK_MS: 5 * 60 * 1000,

  MSG_ACESSO_RESTRITO:
    `🔒 *ACESSO RESTRITO*\n\n` +
    `Para utilizar nosso serviço é obrigatório se inscrever no nosso *Canal* e no nosso *Grupo*.\n\n` +
    `1️⃣ Entre no Canal\n` +
    `2️⃣ Entre no Grupo\n\n` +
    `⚡ A liberação é automática assim que você entrar nos dois!`,

  MSG_NAO_INSCRITO: (faltando) =>
    `⚠️ *Verificação pendente*\n\n` +
    (faltando.canal ? `❌ Você ainda não entrou no *Canal*.\n` : '') +
    (faltando.grupo ? `❌ Você ainda não entrou no *Grupo*.\n` : '') +
    `\nEntre nos locais indicados acima e toque em *Verificar Participação* novamente.`,

  MSG_BEM_VINDO: (nome, numero, saldo) =>
    `🎉 *BEM-VINDO(A) À ${CONFIG.LOJA_NOME}!*\n` +
    `🙆. ${nome}\n` +
    `👤 *NÚMERO:* ${numero}\n` +
    `💰 *SALDO:* R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `🚀 *STREAMINGS COM PREÇO DE REVENDA!*\n\n` +
    `Tenha acesso a contas de diversos serviços com preços especiais para uso próprio ou revenda. 💰\n\n` +
    `⚠️ Reembolso somente em saldo no bot.`,

  MSG_ERRO_GENERICO: `⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.`,
  MSG_LINKS_NAO_CONFIGURADOS: `⚠️ O administrador ainda não configurou o Canal e o Grupo. Tente novamente mais tarde.`,

  BOTOES_MENU: [
    { text: '💸 Adicionar Saldo', id: 'menu_adicionar_saldo' },
    { text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
    { text: '📋 Minha Conta', id: 'menu_minha_conta' },
    { text: '🤝 Área de Associados', id: 'menu_associados' },
    { text: '🆘 Contato de Suporte', id: 'menu_suporte' },
    { text: '📦 Aviso de Estoque', id: 'menu_aviso_estoque' },
  ],
};

function carregarConfigLinks() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (data.CANAL_LINK) CONFIG.CANAL_LINK = data.CANAL_LINK;
      if (data.GRUPO_LINK) CONFIG.GRUPO_LINK = data.GRUPO_LINK;
      if (data.CANAL_JID) CONFIG.CANAL_JID = data.CANAL_JID;
      if (data.GRUPO_JID) CONFIG.GRUPO_JID = data.GRUPO_JID;
      if (data.CANAL_MODO) CONFIG.CANAL_MODO = data.CANAL_MODO;
    }
  } catch (e) {
    console.warn('[CONFIG] Erro ao carregar:', e.message);
  }
}

function salvarConfigLinks() {
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(CONFIG, null, 2));
  } catch (e) {
    console.warn('[CONFIG] Erro ao salvar:', e.message);
  }
}

const usuarios = new Map();
const usuariosPorNumero = new Map();

let sockGlobal = null;
let tgBot = null;
let tgBotIniciando = false;

function obterUsuario(userJid, pushName = 'Usuário') {
  const numero = (userJid || '').split('@')[0];
  if (!usuarios.has(userJid)) {
    usuarios.set(userJid, {
      verificado: false,
      nome: pushName,
      numero,
      saldo: 100,
      bonus: 0,
      comissoes: 0,
      cargo: 'Cliente',
      indicador: null,
      telegramId: null,
      compras: [],
      identidades: new Set([jidNormalizedUser(userJid)]),
    });
  }
  return usuarios.get(userJid);
}

function extrairIdentidadesMensagem(msg) {
  const ids = new Set();
  const numeros = new Set();
  const candidatos = [
    msg.key?.remoteJid,
    msg.key?.remoteJidAlt,
    msg.key?.participant,
    msg.key?.participantAlt,
    msg.key?.senderPn,
    msg.message?.extendedTextMessage?.contextInfo?.participant,
  ].filter(Boolean);

  for (const c of candidatos) {
    try {
      ids.add(jidNormalizedUser(c));
      const parte = (c.split('@')[0] || '').split(':')[0];
      if (/^\d{8,15}$/.test(parte)) numeros.add(parte);
    } catch (_) {}
  }
  return { ids: Array.from(ids), numeros: Array.from(numeros) };
}

function extrairButtonId(msg) {
  const m = msg.message;
  if (!m) return null;
  if (m.buttonsResponseMessage?.selectedButtonId) return m.buttonsResponseMessage.selectedButtonId;
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) return m.listResponseMessage.singleSelectReply.selectedRowId;
  if (m.templateButtonReplyMessage?.selectedId) return m.templateButtonReplyMessage.selectedId;

  const paramsJson =
    m.nativeFlowResponseMessage?.paramsJson ||
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (paramsJson) {
    try {
      const p = JSON.parse(paramsJson);
      return p.id || p.selected_id || p.selectedId || p.buttonId || p.row_id || null;
    } catch (_) {}
  }
  return null;
}

function extrairTexto(msg) {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    ''
  );
}

function extrairCodigoDoLink(link, tipo) {
  if (!link) return null;
  if (tipo === 'grupo') {
    const m = link.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i);
    return m ? m[1] : null;
  }
  if (tipo === 'canal') {
    const m = link.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
    return m ? m[1] : null;
  }
  return null;
}

async function resolverJidGrupo(sock, link) {
  const codigo = extrairCodigoDoLink(link, 'grupo');
  if (!codigo) throw new Error('Link de grupo inválido.');
  const info = await sock.groupGetInviteInfo(codigo);
  return info.id;
}

async function verificarParticipacao(sock, identidades) {
  const alvo = typeof identidades === 'string'
    ? { ids: new Set([jidNormalizedUser(identidades)]), nums: new Set() }
    : {
        ids: new Set((identidades.ids || []).map(jidNormalizedUser)),
        nums: new Set(identidades.numeros || []),
      };

  const debug = {};
  let noGrupo = false;
  let noCanal = false;

  if (CONFIG.GRUPO_JID) {
    try {
      const grupos = await sock.groupFetchAllParticipating();
      const metadata = grupos[CONFIG.GRUPO_JID];
      if (metadata) {
        const participantes = metadata.participants || [];
        noGrupo = participantes.some(p => {
          const cands = [p.id, p.phoneNumber, p.lid].filter(Boolean);
          return cands.some(c => {
            try { if (alvo.ids.has(jidNormalizedUser(c))) return true; } catch (_) {}
            const parte = (String(c).split('@')[0] || '').split(':')[0];
            return alvo.nums.has(parte);
          });
        });
        debug.usuarioNoGrupo = noGrupo;
      }
    } catch (e) { debug.erroGrupo = e.message; }
  }

  if (CONFIG.CANAL_MODO === 'liberado' || CONFIG.CANAL_MODO === 'auto') {
    noCanal = true;
    debug.canalCheck = `fallback_${CONFIG.CANAL_MODO}`;
  }

  return { noCanal, noGrupo, debug };
}

function btnReply(text, id) {
  return { buttonId: id, buttonText: { displayText: text }, type: 1 };
}

function btnUrl(text, url) {
  return {
    buttonId: `url_${Date.now()}`,
    buttonText: { displayText: text },
    type: 2,
    nativeFlowInfo: {
      name: 'cta_url',
      paramsJson: JSON.stringify({ display_text: text, url, merchant_url: url }),
    },
  };
}

async function enviarAcessoRestrito(sock, jid) {
  const botoes = [];
  if (CONFIG.CANAL_LINK) botoes.push(btnUrl('📢 Entrar no Canal', CONFIG.CANAL_LINK));
  if (CONFIG.GRUPO_LINK) botoes.push(btnUrl('👥 Entrar no Grupo', CONFIG.GRUPO_LINK));
  botoes.push(btnReply('✅ Verificar Participação', 'verificar_participacao'));

  await sock.sendMessage(jid, {
    text: CONFIG.MSG_ACESSO_RESTRITO,
    footer: CONFIG.LOJA_NOME,
    buttons: botoes,
  });
}

async function enviarNaoInscrito(sock, jid, faltando) {
  const botoes = [];
  if (CONFIG.CANAL_LINK) botoes.push(btnUrl('📢 Entrar no Canal', CONFIG.CANAL_LINK));
  if (CONFIG.GRUPO_LINK) botoes.push(btnUrl('👥 Entrar no Grupo', CONFIG.GRUPO_LINK));
  botoes.push(btnReply('✅ Verificar Participação', 'verificar_participacao'));

  await sock.sendMessage(jid, {
    text: CONFIG.MSG_NAO_INSCRITO(faltando),
    footer: CONFIG.LOJA_NOME,
    buttons: botoes,
  });
}

async function enviarMenuPrincipal(sock, jid, usuario) {
  const texto = CONFIG.MSG_BEM_VINDO(usuario.nome, usuario.numero, usuario.saldo);
  const botoes = CONFIG.BOTOES_MENU.map(b => btnReply(b.text, b.id));

  await sock.sendMessage(jid, {
    text: texto,
    footer: CONFIG.LOJA_NOME,
    buttons: botoes,
  });
}

async function rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msgKey, usuario) {
  if (buttonId === 'verificar_participacao') {
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sock, identidades);
    if (noCanal && noGrupo) {
      usuario.verificado = true;
      flow6.participacaoEstado.set(userJid, { verificado: true, ultimaVerificacao: Date.now() });
      await enviarMenuPrincipal(sock, jid, usuario);
    } else {
      await enviarNaoInscrito(sock, jid, { canal: !noCanal, grupo: !noGrupo });
    }
    return;
  }

  if (buttonId === 'menu_principal') return enviarMenuPrincipal(sock, jid, usuario);

  if (buttonId === 'menu_adicionar_saldo' || (buttonId && buttonId.startsWith('pix_')) || buttonId === 'menu_pix') {
    return flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey);
  }
  if (!buttonId && texto && flow2.estadosUsuario?.get?.(userJid)?.aguardandoValor) {
    return flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, null, texto, msgKey);
  }

  if (buttonId === 'menu_assinaturas' || (buttonId && buttonId.startsWith('premium_'))) {
    return flow3.processarFluxoPremium(sock, jid, userJid, buttonId, texto, usuario);
  }
  if (!buttonId && texto && flow3.estadosPremium?.get?.(userJid)?.aguardandoCodigo && /^\d{6}$/.test(texto.trim())) {
    return flow3.processarFluxoPremium(sock, jid, userJid, null, texto, usuario);
  }

  if (buttonId === 'menu_minha_conta' || (buttonId && buttonId.startsWith('conta_'))) {
    return flow4.processarFluxoConta(sock, jid, userJid, buttonId, texto, usuario);
  }
  if (!buttonId && texto && flow4.estadosBonus?.get?.(userJid)?.aguardandoValorBonus) {
    return flow4.processarFluxoConta(sock, jid, userJid, null, texto, usuario);
  }

  if (buttonId === 'menu_associados' || buttonId === 'menu_suporte' || (buttonId && buttonId.startsWith('associados_'))) {
    return flow5.processarFluxoAssociados(sock, jid, userJid, buttonId, texto, usuario);
  }

  if (buttonId === 'menu_aviso_estoque' || (buttonId && buttonId.startsWith('aviso_'))) {
    return flow6.processarFluxoSeguranca(sock, jid, userJid, buttonId, texto, usuario);
  }

  if (!buttonId && texto) return enviarMenuPrincipal(sock, jid, usuario);
  if (buttonId) {
    await sock.sendMessage(jid, { text: '⚠️ Opção não reconhecida. Retornando ao menu...' });
    await enviarMenuPrincipal(sock, jid, usuario);
  }
}

async function processarMensagem(sock, msg) {
  try {
    if (!msg.message || msg.key.fromMe) return;

    const jid = msg.key.remoteJid;
    if (!jid || isJidGroup(jid) || isJidNewsletter(jid)) return;

    const identidades = extrairIdentidadesMensagem(msg);
    const userJid = identidades.ids[0] || jidNormalizedUser(jid);
    const usuario = obterUsuario(userJid, msg.pushName || 'Usuário');

    if (msg.pushName) usuario.nome = msg.pushName;
    identidades.ids.forEach(id => usuario.identidades.add(id));
    identidades.numeros.forEach(n => usuariosPorNumero.set(n, userJid));

    // Voto de enquete (Aviso de Estoque multi-seleção)
    if (msg.message.pollUpdateMessage) {
      if (!usuario.verificado) return enviarAcessoRestrito(sock, jid);
      return flow6.processarVotoEnquete(sock, msg, userJid);
    }

    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) return flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);

    const buttonId = extrairButtonId(msg);
    const texto = extrairTexto(msg);

    if (!usuario.verificado) {
      if (buttonId === 'verificar_participacao') {
        await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
      } else {
        await enviarAcessoRestrito(sock, jid);
      }
      return;
    }

    await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
  } catch (error) {
    console.error('[PROCESSAR MENSAGEM] Erro:', error);
    try {
      const jid = msg?.key?.remoteJid;
      if (jid) await sock.sendMessage(jid, { text: CONFIG.MSG_ERRO_GENERICO });
    } catch (_) {}
  }
}

async function iniciarBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: !USE_PAIRING_CODE,
    logger: pino({ level: 'silent' }),
    browser: ['Doguinha Store', 'Chrome', '1.0.0'],
    markOnlineOnConnect: true,
    syncFullHistory: false,
  });

  sockGlobal = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode !== DisconnectReason.loggedOut) {
        setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
      }
    } else if (connection === 'open') {
      console.log(`✅ [CONEXÃO] Conectado como ${sock.user?.name || 'Bot'}`);
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram.sendMessage(OWNER_TELEGRAM_ID, '✅ *WhatsApp conectado!*', { parse_mode: 'Markdown' }).catch(() => {});
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) await processarMensagem(sock, msg);
  });

  return sock;
}

const httpsAgentIPv4 = new https.Agent({ family: 4, keepAlive: true, keepAliveMsecs: 10000 });

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN || tgBotIniciando) return;
  tgBotIniciando = true;

  try {
    const bot = new Telegraf(TELEGRAM_TOKEN, { telegram: { agent: httpsAgentIPv4 } });
    const isOwner = (ctx) => !OWNER_TELEGRAM_ID || String(ctx.from.id) === String(OWNER_TELEGRAM_ID);

    bot.start((ctx) => {
      ctx.reply(
        `🤖 *Doguinha Store Bot*\n\n` +
        `• \`/pair 554499564227\` — parear WhatsApp\n` +
        `• \`/setgrupo <link>\` — configurar grupo\n` +
        `• \`/setcanaljid <jid@newsletter>\` — configurar canal\n` +
        `• \`/status\` — status`,
        { parse_mode: 'Markdown' }
      );
    });

    bot.hears(/^\/?pair\s*(\d{10,15})$/i, async (ctx) => {
      if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
      try {
        const numeroLimpo = String(ctx.match[1]).replace(/\D/g, '');
        const code = await sockGlobal.requestPairingCode(numeroLimpo);
        await ctx.reply(`🔑 *Código:*\n\n\`${code}\``, { parse_mode: 'Markdown' });
      } catch (err) {
        await ctx.reply(`❌ Erro: ${err.message}`);
      }
    });

    bot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
      if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
      try {
        const link = ctx.match[1].trim();
        const jid = await resolverJidGrupo(sockGlobal, link);
        CONFIG.GRUPO_LINK = link;
        CONFIG.GRUPO_JID = jid;
        salvarConfigLinks();
        await ctx.reply(`✅ Grupo configurado!\n\`${jid}\``, { parse_mode: 'Markdown' });
      } catch (e) { await ctx.reply(`❌ ${e.message}`); }
    });

    bot.hears(/^\/setcanaljid\s+(.+)$/i, async (ctx) => {
      if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
      CONFIG.CANAL_JID = ctx.match[1].trim();
      salvarConfigLinks();
      await ctx.reply(`✅ Canal JID salvo.`);
    });

    bot.command('status', (ctx) => {
      if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
      ctx.reply(`📊 WhatsApp: ${sockGlobal?.user ? '✅' : '❌'}\nUsuários: ${usuarios.size}`);
    });

    bot.launch({ dropPendingUpdates: true }).catch((err) => {
      console.error('[TELEGRAM] launch erro:', err?.message || err);
      tgBotIniciando = false;
      setTimeout(() => iniciarTelegramBot(), 10000);
    });

    tgBot = bot;
  } catch (err) {
    console.error('[TELEGRAM] erro:', err?.message || err);
    tgBotIniciando = false;
    setTimeout(() => iniciarTelegramBot(), 10000);
  }
}

function iniciarServidorHttp() {
  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, whatsapp: !!sockGlobal?.user, usuarios: usuarios.size }));
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });
  server.listen(PORT, '0.0.0.0', () => console.log(`🌐 [HTTP] Porta ${PORT}`));
}

async function boot() {
  carregarConfigLinks();
  iniciarServidorHttp();
  iniciarBot().catch((err) => {
    console.error('[BOOT] Erro WhatsApp:', err);
    setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
  });
  iniciarTelegramBot();
}

if (require.main === module) {
  boot().catch((err) => {
    console.error('[BOOT] Erro fatal:', err);
    process.exit(1);
  });
}

module.exports = {
  iniciarBot,
  iniciarTelegramBot,
  iniciarServidorHttp,
  enviarMenuPrincipal,
  enviarAcessoRestrito,
  enviarNaoInscrito,
  verificarParticipacao,
  resolverJidGrupo,
  carregarConfigLinks,
  salvarConfigLinks,
  obterUsuario,
  extrairButtonId,
  extrairTexto,
  extrairIdentidadesMensagem,
  CONFIG,
  usuarios,
};
