// membro_flow_1.js
// ============================================================================
// FLUXO 1 - PONTO DE ENTRADA PRINCIPAL DO BOT
// ============================================================================

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  delay,
  jidNormalizedUser,
  isJidGroup,
  isJidNewsletter,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');
const { Telegraf } = require('telegraf');
const pino = require('pino');
const http = require('http');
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

  FLOW_AVISO_ID: process.env.FLOW_AVISO_ID || '',
  FLOW_BANNER_URL: process.env.FLOW_BANNER_URL || '',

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
    { text: '💸 Adicionar Saldo',     id: 'menu_adicionar_saldo' },
    { text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
    { text: '📋 Minha Conta',         id: 'menu_minha_conta' },
    { text: '🤝 Área de Associados',  id: 'menu_associados' },
    { text: '🆘 Contato de Suporte',  id: 'menu_suporte' },
    { text: '📦 Aviso de Estoque',    id: 'menu_aviso_estoque' },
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
      if (data.FLOW_AVISO_ID) {
        CONFIG.FLOW_AVISO_ID = data.FLOW_AVISO_ID;
        flow6.SEGURANCA_CONFIG.FLOW_AVISO_ID = data.FLOW_AVISO_ID;
      }
      if (data.FLOW_BANNER_URL) {
        CONFIG.FLOW_BANNER_URL = data.FLOW_BANNER_URL;
        flow6.SEGURANCA_CONFIG.FLOW_BANNER_URL = data.FLOW_BANNER_URL;
      }
      console.log('[CONFIG] Configurações carregadas.');
    }
  } catch (e) {
    console.warn('[CONFIG] Erro ao carregar config_links.json:', e.message);
  }
}

function salvarConfigLinks() {
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      CONFIG_FILE,
      JSON.stringify(
        {
          CANAL_LINK: CONFIG.CANAL_LINK,
          GRUPO_LINK: CONFIG.GRUPO_LINK,
          CANAL_JID: CONFIG.CANAL_JID,
          GRUPO_JID: CONFIG.GRUPO_JID,
          CANAL_MODO: CONFIG.CANAL_MODO,
          FLOW_AVISO_ID: CONFIG.FLOW_AVISO_ID,
          FLOW_BANNER_URL: CONFIG.FLOW_BANNER_URL,
        },
        null,
        2
      )
    );
  } catch (e) {
    console.warn('[CONFIG] Erro ao salvar:', e.message);
  }
}

const usuarios = new Map();
const usuariosPorNumero = new Map();

let sockGlobal = null;
let tgBot = null;

function obterUsuario(userJid, pushName = 'Usuário') {
  const numero = (userJid || '').split('@')[0];
  if (!usuarios.has(userJid)) {
    usuarios.set(userJid, {
      verificado: false,
      nome: pushName,
      numero,
      saldo: 0,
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
      const norm = jidNormalizedUser(c);
      ids.add(norm);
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

  if (m.nativeFlowResponseMessage?.paramsJson) {
    try {
      const p = JSON.parse(m.nativeFlowResponseMessage.paramsJson);
      return p.id || p.buttonId || null;
    } catch (_) { return null; }
  }
  if (m.interactiveResponseMessage?.nativeFlowMessage?.buttonsResponseMessage?.selectedButtonId) {
    return m.interactiveResponseMessage.nativeFlowMessage.buttonsResponseMessage.selectedButtonId;
  }
  if (m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
    try {
      const p = JSON.parse(m.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson);
      return p.id || p.buttonId || null;
    } catch (_) { return null; }
  }
  return null;
}

function extrairRespostaFlow(msg) {
  const m = msg.message;
  if (!m) return null;
  const params =
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    m.nativeFlowResponseMessage?.paramsJson;
  if (!params) return null;
  try {
    const obj = JSON.parse(params);
    if (obj.response_json || obj.flow_token || obj.produtos || obj.acao) return obj;
  } catch (_) {}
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
  if (!info?.id) throw new Error('Não foi possível obter o JID do grupo.');
  return info.id;
}

async function resolverJidCanal(sock, link) {
  const codigo = extrairCodigoDoLink(link, 'canal');
  if (!codigo) throw new Error('Link de canal inválido.');
  if (typeof sock.newsletterMetadata === 'function') {
    try {
      const meta = await sock.newsletterMetadata('invite', codigo);
      if (meta?.id) return meta.id;
    } catch (_) {}
  }
  throw new Error('Use /setcanaljid <JID> (ex: 1203630xxxx@newsletter).');
}

function montarConjuntosUsuario(identidades) {
  const ids = new Set();
  const nums = new Set();
  const listaIds = Array.isArray(identidades?.ids) ? identidades.ids : [];
  const listaNums = Array.isArray(identidades?.numeros) ? identidades.numeros : [];

  for (const i of listaIds) {
    try { ids.add(jidNormalizedUser(i)); } catch (_) {}
    const p = (i.split('@')[0] || '').split(':')[0];
    if (/^\d{8,15}$/.test(p)) nums.add(p);
  }
  for (const n of listaNums) nums.add(String(n).replace(/\D/g, ''));

  return { ids, nums };
}

function participanteCorresponde(participante, alvo) {
  const candidatos = [participante?.id, participante?.phoneNumber, participante?.lid, participante?.jid].filter(Boolean);
  for (const c of candidatos) {
    let norm;
    try { norm = jidNormalizedUser(c); } catch (_) { norm = c; }
    if (alvo.ids.has(norm)) return true;
    const parte = (String(c).split('@')[0] || '').split(':')[0];
    if (/^\d{8,15}$/.test(parte) && alvo.nums.has(parte)) return true;
  }
  return false;
}

async function verificarParticipacao(sock, identidades) {
  const alvo = montarConjuntosUsuario(
    typeof identidades === 'string' ? { ids: [identidades], numeros: [] } : identidades
  );

  const debug = {};
  let noGrupo = false;
  let noCanal = false;

  if (CONFIG.GRUPO_JID) {
    try {
      const grupos = await sock.groupFetchAllParticipating();
      const metadata = grupos[CONFIG.GRUPO_JID];
      if (metadata) {
        const participantes = metadata.participants || [];
        noGrupo = participantes.some(p => participanteCorresponde(p, alvo));
        debug.totalMembrosGrupo = participantes.length;
        debug.usuarioNoGrupo = noGrupo;
      } else {
        debug.erroGrupo = 'Bot não está no grupo configurado.';
      }
    } catch (e) { debug.erroGrupo = e.message; }
  }

  if (CONFIG.CANAL_MODO === 'liberado') {
    noCanal = true;
    debug.canalCheck = 'modo_liberado';
  } else if (CONFIG.CANAL_JID) {
    if (typeof sock.newsletterFollowers === 'function') {
      try {
        const res = await sock.newsletterFollowers(CONFIG.CANAL_JID);
        const followersList = res?.followers || res || [];
        if (Array.isArray(followersList) && followersList.length > 0) {
          noCanal = followersList.some(f => {
            const cand = [f?.jid, f?.id, f?.phoneNumber, f?.lid].filter(Boolean);
            return cand.some(c => {
              try { if (alvo.ids.has(jidNormalizedUser(c))) return true; } catch (_) {}
              const parte = (String(c).split('@')[0] || '').split(':')[0];
              return alvo.nums.has(parte);
            });
          });
          debug.canalCheck = 'newsletterFollowers';
        } else {
          debug.erroFollowers = 'Lista vazia';
        }
      } catch (e) { debug.erroFollowers = e.message; }
    } else {
      debug.erroFollowers = 'newsletterFollowers indisponível';
    }

    if (!noCanal && CONFIG.CANAL_MODO === 'auto') {
      noCanal = true;
      debug.canalCheck = 'fallback_auto';
    }
  } else {
    if (CONFIG.CANAL_MODO === 'auto' || CONFIG.CANAL_MODO === 'liberado') {
      noCanal = true;
      debug.canalCheck = 'sem_jid_fallback_auto';
    }
  }

  return { noCanal, noGrupo, debug };
}

function montarBotoesAcesso() {
  const botoes = [];
  if (CONFIG.CANAL_LINK) botoes.push({ type: 'cta_url', text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK });
  if (CONFIG.GRUPO_LINK) botoes.push({ type: 'cta_url', text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK });
  botoes.push({ type: 'quick_reply', text: '✅ Verificar Participação', id: 'verificar_participacao' });
  return botoes;
}

async function enviarAcessoRestrito(sock, jid) {
  if (!CONFIG.CANAL_LINK || !CONFIG.GRUPO_LINK) {
    if (!CONFIG.CANAL_JID && !CONFIG.GRUPO_JID) {
      await sock.sendMessage(jid, { text: CONFIG.MSG_LINKS_NAO_CONFIGURADOS });
      return;
    }
  }
  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_ACESSO_RESTRITO,
      nativeFlow: { buttons: montarBotoesAcesso() },
    },
  });
}

async function enviarNaoInscrito(sock, jid, faltando = { canal: true, grupo: true }) {
  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_NAO_INSCRITO(faltando),
      nativeFlow: { buttons: montarBotoesAcesso() },
    },
  });
}

async function enviarMenuPrincipal(sock, jid, usuario) {
  const texto = CONFIG.MSG_BEM_VINDO(usuario.nome, usuario.numero, usuario.saldo);
  const botoes = CONFIG.BOTOES_MENU.map(b => ({
    type: 'quick_reply',
    text: b.text,
    id: b.id,
  }));
  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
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
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram
          .sendMessage(
            OWNER_TELEGRAM_ID,
            `🔎 *Verificação falhou*\nUsuário: ${usuario.numero}\nCanal OK: ${noCanal ? '✅' : '❌'}\nGrupo OK: ${noGrupo ? '✅' : '❌'}\n\n\`${JSON.stringify(debug).slice(0, 1500)}\``,
            { parse_mode: 'Markdown' }
          )
          .catch(() => {});
      }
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
    if (!jid) return;
    if (isJidGroup(jid) || isJidNewsletter(jid)) return;

    const identidades = extrairIdentidadesMensagem(msg);
    const userJid = identidades.ids[0] || jidNormalizedUser(jid);

    const pushName = msg.pushName || 'Usuário';
    const usuario = obterUsuario(userJid, pushName);
    if (msg.pushName) usuario.nome = msg.pushName;

    for (const id of identidades.ids) usuario.identidades.add(id);
    for (const n of identidades.numeros) usuariosPorNumero.set(n, userJid);

    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) return flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);

    if (usuario.verificado) {
      const estadoPart = flow6.participacaoEstado.get(userJid);
      const agora = Date.now();
      if (!estadoPart || agora - estadoPart.ultimaVerificacao > CONFIG.PARTICIPACAO_CHECK_MS) {
        const { noCanal, noGrupo } = await verificarParticipacao(sock, identidades);
        const ok = noCanal && noGrupo;
        flow6.participacaoEstado.set(userJid, { verificado: ok, ultimaVerificacao: agora });
        if (!ok) {
          usuario.verificado = false;
          return flow6.revogarAcesso(sock, jid, userJid);
        }
      }
    }

    // Resposta de WhatsApp Flow (Central de Avisos)
    const flowPayload = extrairRespostaFlow(msg);
    if (flowPayload) {
      if (!usuario.verificado) return enviarAcessoRestrito(sock, jid);
      return flow6.processarRespostaFlowAviso(sock, jid, userJid, flowPayload);
    }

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
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
    } else if (connection === 'open') {
      console.log(`✅ [CONEXÃO] Bot conectado como ${sock.user?.name || 'Bot'}`);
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

async function gerarCodigoPareamento(ctx, numero) {
  try {
    if (!sockGlobal) return ctx.reply('⏳ Socket ainda não pronto.');
    if (sockGlobal.authState?.creds?.registered) return ctx.reply('✅ Já pareado.');
    const numeroLimpo = String(numero).replace(/\D/g, '');
    await ctx.reply(`⏳ Gerando código para ${numeroLimpo}...`);
    const code = await sockGlobal.requestPairingCode(numeroLimpo);
    await ctx.reply(`🔑 *Código:*\n\n\`${code}\``, { parse_mode: 'Markdown' });
  } catch (err) {
    await ctx.reply(`❌ Erro: ${err.message}`);
  }
}

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN) return;
  tgBot = new Telegraf(TELEGRAM_TOKEN);
  const isOwner = (ctx) => !OWNER_TELEGRAM_ID || String(ctx.from.id) === String(OWNER_TELEGRAM_ID);

  tgBot.start((ctx) => {
    ctx.reply(
      `🤖 *Doguinha Store Bot*\n\n` +
      `• \`/pair 554499564227\` — parear\n` +
      `• \`/setgrupo <link>\` — grupo\n` +
      `• \`/setcanal <link>\` ou \`/setcanaljid <jid>\` — canal\n` +
      `• \`/setflowaviso <FLOW_ID>\` — Flow Central de Avisos\n` +
      `• \`/setbanner <URL>\` — Banner do Flow\n` +
      `• \`/canalmodo auto|liberado\` — modo canal\n` +
      `• \`/diag 554499564227\` — diagnóstico`,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.hears(/^\/?pair\s*(\d{10,15})$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  tgBot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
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

  tgBot.hears(/^\/setcanaljid\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const jid = ctx.match[1].trim();
    if (!jid.endsWith('@newsletter')) return ctx.reply('❌ Deve terminar com @newsletter');
    CONFIG.CANAL_JID = jid;
    salvarConfigLinks();
    await ctx.reply(`✅ Canal JID: \`${jid}\``, { parse_mode: 'Markdown' });
  });

  tgBot.hears(/^\/setflowaviso\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const id = ctx.match[1].trim();
    CONFIG.FLOW_AVISO_ID = id;
    flow6.SEGURANCA_CONFIG.FLOW_AVISO_ID = id;
    salvarConfigLinks();
    await ctx.reply(`✅ FLOW_AVISO_ID configurado: \`${id}\``, { parse_mode: 'Markdown' });
  });

  tgBot.hears(/^\/setbanner\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const url = ctx.match[1].trim();
    CONFIG.FLOW_BANNER_URL = url;
    flow6.SEGURANCA_CONFIG.FLOW_BANNER_URL = url;
    salvarConfigLinks();
    await ctx.reply(`✅ Banner configurado!`);
  });

  tgBot.hears(/^\/canalmodo\s+(auto|strict|liberado)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    CONFIG.CANAL_MODO = ctx.match[1].toLowerCase();
    salvarConfigLinks();
    await ctx.reply(`✅ Modo canal: *${CONFIG.CANAL_MODO}*`, { parse_mode: 'Markdown' });
  });

  tgBot.hears(/^\/diag\s+(\d{10,15})$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const numero = ctx.match[1].replace(/\D/g, '');
    const jidPn = `${numero}@s.whatsapp.net`;
    const userJidSalvo = usuariosPorNumero.get(numero);
    const identidades = { ids: [jidPn, userJidSalvo].filter(Boolean), numeros: [numero] };
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sockGlobal, identidades);
    await ctx.reply(
      `🔎 *Diag ${numero}*\nCanal: ${noCanal ? '✅' : '❌'}\nGrupo: ${noGrupo ? '✅' : '❌'}\n\n\`\`\`json\n${JSON.stringify(debug, null, 2).slice(0, 2500)}\n\`\`\``,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.launch();
  console.log('[TELEGRAM] Bot do Telegram iniciado.');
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
  await iniciarTelegramBot();
  await iniciarBot();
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
  resolverJidCanal,
  carregarConfigLinks,
  salvarConfigLinks,
  obterUsuario,
  extrairButtonId,
  extrairRespostaFlow,
  extrairTexto,
  extrairIdentidadesMensagem,
  gerarCodigoPareamento,
  CONFIG,
  usuarios,
  getSock: () => sockGlobal,
  getTgBot: () => tgBot,
};
