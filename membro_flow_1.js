// membro_flow_1.js
// ============================================================================
// PONTO DE ENTRADA PRINCIPAL DO BOT
// Fluxos 1-6 + Painéis Admin 1-6 + Pairing via Telegram + Render
// ============================================================================

const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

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
const https = require('https');
const fs = require('fs');
const path = require('path');

// Fluxos do membro
const flow2 = require('./membro_flow_2');
const flow3 = require('./membro_flow_3');
const flow4 = require('./membro_flow_4');
const flow5 = require('./membro_flow_5');
const flow6 = require('./membro_flow_6');

// Admin
const adminStore = require('./admin_store');
const painel1 = require('./painel_flow_1');
const painel2 = require('./painel_flow_2');
const painel3 = require('./painel_flow_3');
const painel4 = require('./painel_flow_4');
const painel5 = require('./painel_flow_5');
const painel6 = require('./painel_flow_6');

// ============================================================================
// VARIÁVEIS DE AMBIENTE
// ============================================================================
const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const USE_PAIRING_CODE = process.env.USE_PAIRING_CODE === 'true';
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN || '';
const OWNER_TELEGRAM_ID = process.env.OWNER_TELEGRAM_ID || '';
const OWNER_WHATSAPP_NUMBER = process.env.OWNER_WHATSAPP_NUMBER || '';
const PORT = parseInt(process.env.PORT || '3000', 10);

const CONFIG_FILE = path.join(AUTH_FOLDER, 'config_links.json');
const USUARIOS_FILE = path.join(AUTH_FOLDER, 'usuarios.json');

// ============================================================================
// CONFIGURAÇÕES GLOBAIS
// ============================================================================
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
    { text: '💸 Adicionar Saldo', id: 'menu_adicionar_saldo' },
    { text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
    { text: '📋 Minha Conta', id: 'menu_minha_conta' },
    { text: '🤝 Área de Associados', id: 'menu_associados' },
    { text: '🆘 Contato de Suporte', id: 'menu_suporte' },
    { text: '📦 Aviso de Estoque', id: 'menu_aviso_estoque' },
  ],
};

// ============================================================================
// ESTADO EM MEMÓRIA
// ============================================================================
const usuarios = new Map();
const usuariosPorNumero = new Map();

let sockGlobal = null;
let tgBot = null;
let tgBotIniciando = false;

// ============================================================================
// PERSISTÊNCIA: LINKS
// ============================================================================

function carregarConfigLinks() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (data.CANAL_LINK) CONFIG.CANAL_LINK = data.CANAL_LINK;
      if (data.GRUPO_LINK) CONFIG.GRUPO_LINK = data.GRUPO_LINK;
      if (data.CANAL_JID) CONFIG.CANAL_JID = data.CANAL_JID;
      if (data.GRUPO_JID) CONFIG.GRUPO_JID = data.GRUPO_JID;
      if (data.CANAL_MODO) CONFIG.CANAL_MODO = data.CANAL_MODO;
      if (data.FLOW_AVISO_ID) CONFIG.FLOW_AVISO_ID = data.FLOW_AVISO_ID;
      if (data.FLOW_BANNER_URL) CONFIG.FLOW_BANNER_URL = data.FLOW_BANNER_URL;

      if (flow6?.SEGURANCA_CONFIG) {
        if (CONFIG.FLOW_AVISO_ID) flow6.SEGURANCA_CONFIG.FLOW_AVISO_ID = CONFIG.FLOW_AVISO_ID;
        if (CONFIG.FLOW_BANNER_URL) flow6.SEGURANCA_CONFIG.FLOW_BANNER_URL = CONFIG.FLOW_BANNER_URL;
      }
      console.log('[CONFIG] Links carregados.');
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
    console.warn('[CONFIG] Erro ao salvar config_links.json:', e.message);
  }
}

// ============================================================================
// PERSISTÊNCIA: USUÁRIOS
// ============================================================================

function carregarUsuarios() {
  try {
    if (fs.existsSync(USUARIOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(USUARIOS_FILE, 'utf8'));
      for (const [jid, u] of Object.entries(data || {})) {
        if (Array.isArray(u.identidades)) u.identidades = new Set(u.identidades);
        else u.identidades = new Set([jid]);
        if (!Array.isArray(u.compras)) u.compras = [];
        if (typeof u.banned !== 'boolean') u.banned = false;
        usuarios.set(jid, u);

        if (u.numero) usuariosPorNumero.set(String(u.numero).replace(/\D/g, ''), jid);
        for (const id of u.identidades) {
          const p = String(id).split('@')[0].split(':')[0];
          if (/^\d{8,15}$/.test(p)) usuariosPorNumero.set(p, jid);
        }
      }
      console.log(`[USUARIOS] ${usuarios.size} usuário(s) carregado(s).`);
    }
  } catch (e) {
    console.warn('[USUARIOS] Erro ao carregar usuarios.json:', e.message);
  }
}

function salvarUsuarios() {
  try {
    const dir = path.dirname(USUARIOS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [jid, u] of usuarios.entries()) {
      obj[jid] = { ...u, identidades: Array.from(u.identidades || [jid]) };
    }
    fs.writeFileSync(USUARIOS_FILE, JSON.stringify(obj, null, 2));
  } catch (e) {
    console.warn('[USUARIOS] Erro ao salvar usuarios.json:', e.message);
  }
}

// ============================================================================
// RESOLUÇÃO DE LID -> PN (NÚMERO REAL)
// ============================================================================

async function resolverPnDeLid(sock, lidJid) {
  if (!lidJid || !String(lidJid).includes('@lid')) return null;
  try {
    const normLid = jidNormalizedUser(lidJid);
    if (sock?.signalRepository?.lidMapping?.getPNForLID) {
      const pn = await sock.signalRepository.lidMapping.getPNForLID(normLid);
      if (pn) return jidNormalizedUser(pn);
    }
  } catch (_) {}
  try {
    if (sock?.lidMapping?.getPNForLID) {
      const pn = await sock.lidMapping.getPNForLID(lidJid);
      if (pn) return jidNormalizedUser(pn);
    }
  } catch (_) {}
  return null;
}

// ============================================================================
// UTILITÁRIOS DE USUÁRIO
// ============================================================================

function criarRegistroUsuario(userJid, pushName = 'Usuário') {
  const parte = (userJid || '').split('@')[0].split(':')[0];
  const isPn = /^\d{10,13}$/.test(parte) && String(userJid).endsWith('@s.whatsapp.net');
  return {
    verificado: false,
    nome: pushName,
    numero: isPn ? parte : null,
    chatJid: userJid,
    saldo: 100, // R$ 1,00 inicial de teste (ajuste para 0 se quiser)
    bonus: 0,
    comissoes: 0,
    cargo: 'Cliente',
    indicador: null,
    telegramId: null,
    compras: [],
    banned: false,
    identidades: new Set([jidNormalizedUser(userJid)]),
  };
}

/**
 * Cria usuário novo com bônus de registro e incrementa estatística.
 * Usado apenas no recebimento de mensagens reais no WhatsApp.
 */
function obterUsuarioComBonus(userJid, pushName = 'Usuário') {
  if (!usuarios.has(userJid)) {
    const novo = criarRegistroUsuario(userJid, pushName);
    try { painel3.aplicarBonusRegistro(novo); } catch (_) {}
    usuarios.set(userJid, novo);
    try { adminStore.registrarUsuario(); } catch (_) {}
  }
  return usuarios.get(userJid);
}

function obterUsuario(userJid, pushName = 'Usuário') {
  if (!usuarios.has(userJid)) {
    usuarios.set(userJid, criarRegistroUsuario(userJid, pushName));
  }
  return usuarios.get(userJid);
}

function extrairIdentidadesMensagem(msg) {
  const ids = new Set();
  const numeros = new Set();

  const candidatos = [
    msg.key?.remoteJidAlt,
    msg.key?.participantAlt,
    msg.key?.senderPn,
    msg.key?.remoteJid,
    msg.key?.participant,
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

  const idsArr = Array.from(ids);
  idsArr.sort((a, b) => {
    const aPn = a.endsWith('@s.whatsapp.net');
    const bPn = b.endsWith('@s.whatsapp.net');
    if (aPn && !bPn) return -1;
    if (!aPn && bPn) return 1;
    return 0;
  });

  return { ids: idsArr, numeros: Array.from(numeros) };
}

function resolverOuCriarUsuario(jidChat, identidades, pushName) {
  let userKeyExistente = null;

  for (const id of identidades.ids) {
    if (usuarios.has(id)) { userKeyExistente = id; break; }
  }
  if (!userKeyExistente) {
    for (const n of identidades.numeros) {
      if (usuariosPorNumero.has(n)) {
        const k = usuariosPorNumero.get(n);
        if (usuarios.has(k)) { userKeyExistente = k; break; }
      }
    }
  }

  const pnId = identidades.ids.find(i => i.endsWith('@s.whatsapp.net'));
  const chaveCanonica = userKeyExistente || pnId || jidChat;
  const isNovo = !usuarios.has(chaveCanonica);

  const usuario = isNovo
    ? obterUsuarioComBonus(chaveCanonica, pushName || 'Usuário')
    : usuarios.get(chaveCanonica);

  if (pushName) usuario.nome = pushName;
  usuario.chatJid = jidChat;

  for (const id of identidades.ids) usuario.identidades.add(id);

  const pnNumero = pnId
    ? pnId.split('@')[0].split(':')[0]
    : identidades.numeros.find(n => /^55\d{10,11}$/.test(n)) ||
      identidades.numeros.find(n => /^\d{10,13}$/.test(n)) ||
      null;

  if (pnNumero && (!usuario.numero || /^\d{14,}$/.test(String(usuario.numero)))) {
    usuario.numero = pnNumero;
  }

  for (const id of identidades.ids) {
    const parte = id.split('@')[0].split(':')[0];
    if (/^\d{8,15}$/.test(parte)) usuariosPorNumero.set(parte, chaveCanonica);
  }
  if (usuario.numero) usuariosPorNumero.set(String(usuario.numero), chaveCanonica);
  usuariosPorNumero.set(chaveCanonica.split('@')[0].split(':')[0], chaveCanonica);
  if (chaveCanonica !== jidChat && !usuarios.has(jidChat)) {
    usuariosPorNumero.set(jidChat.split('@')[0].split(':')[0], chaveCanonica);
  }

  return { usuario, chaveCanonica, isNovo };
}

// ============================================================================
// EXTRAÇÃO DE MENSAGEM
// ============================================================================

function extrairButtonId(msg) {
  const m = msg.message;
  if (!m) return null;

  if (m.buttonsResponseMessage?.selectedButtonId) return m.buttonsResponseMessage.selectedButtonId;
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) return m.listResponseMessage.singleSelectReply.selectedRowId;
  if (m.templateButtonReplyMessage?.selectedId) return m.templateButtonReplyMessage.selectedId;

  const paramsJson =
    m.nativeFlowResponseMessage?.paramsJson ||
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    m.interactiveResponseMessage?.nativeFlowMessage?.buttonsResponseMessage?.paramsJson;

  if (paramsJson) {
    try {
      const p = JSON.parse(paramsJson);
      return p.id || p.selected_id || p.selectedId || p.buttonId || p.row_id || p.selected_row_id || null;
    } catch (_) { return null; }
  }
  return null;
}

function extrairRespostaFlow(msg) {
  const m = msg.message;
  if (!m) return null;
  const paramsJson =
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    m.nativeFlowResponseMessage?.paramsJson;
  if (!paramsJson) return null;
  try {
    const obj = JSON.parse(paramsJson);
    if (obj.flow_token || obj.response_json || obj.produtos || obj.produtos_selecionados || obj.acao) return obj;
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

// ============================================================================
// RESOLUÇÃO DE LINKS -> JIDs
// ============================================================================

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
  if (!codigo) throw new Error('Link de grupo inválido. Use https://chat.whatsapp.com/...');
  const info = await sock.groupGetInviteInfo(codigo);
  if (!info?.id) throw new Error('Não foi possível obter o JID do grupo.');
  return info.id;
}

async function resolverJidCanal(sock, link) {
  const codigo = extrairCodigoDoLink(link, 'canal');
  if (!codigo) throw new Error('Link de canal inválido. Use https://whatsapp.com/channel/...');
  if (typeof sock.newsletterMetadata === 'function') {
    try {
      const meta = await sock.newsletterMetadata('invite', codigo);
      if (meta?.id) return meta.id;
    } catch (_) {}
    try {
      const meta = await sock.newsletterMetadata('invite', link);
      if (meta?.id) return meta.id;
    } catch (_) {}
  }
  throw new Error(
    'Não foi possível resolver o JID do canal pelo link.\n' +
    'Use /setcanaljid <JID> (ex: 1203630xxxx@newsletter).'
  );
}

// ============================================================================
// VERIFICAÇÃO DE PARTICIPAÇÃO
// ============================================================================

function montarConjuntosUsuario(identidades, usuario) {
  const ids = new Set();
  const nums = new Set();
  const listaIds = [...(identidades?.ids || []), ...(usuario?.identidades ? Array.from(usuario.identidades) : [])];
  const listaNums = [...(identidades?.numeros || [])];
  if (usuario?.numero) listaNums.push(String(usuario.numero));

  for (const i of listaIds) {
    try { ids.add(jidNormalizedUser(i)); } catch (_) {}
    const p = (String(i).split('@')[0] || '').split(':')[0];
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

async function verificarParticipacao(sock, identidades, usuario = null) {
  const alvo = montarConjuntosUsuario(identidades, usuario);
  const debug = {};
  let noGrupo = false;
  let noCanal = false;

  if (CONFIG.GRUPO_JID) {
    try {
      const grupos = await sock.groupFetchAllParticipating();
      debug.totalGruposBot = Object.keys(grupos || {}).length;
      debug.grupoJidConfigurado = CONFIG.GRUPO_JID;
      const metadata = grupos[CONFIG.GRUPO_JID];
      if (!metadata) {
        debug.erroGrupo = 'Bot não está no grupo configurado (ou JID errado).';
      } else {
        const participantes = metadata.participants || [];
        debug.totalMembrosGrupo = participantes.length;
        noGrupo = participantes.some(p => participanteCorresponde(p, alvo));
        debug.usuarioNoGrupo = noGrupo;
      }
    } catch (e) { debug.erroGrupo = e.message; }
  } else {
    debug.erroGrupo = 'GRUPO_JID não configurado.';
  }

  if (CONFIG.CANAL_MODO === 'liberado') {
    noCanal = true;
    debug.canalCheck = 'modo_liberado';
  } else if (CONFIG.CANAL_JID) {
    if (typeof sock.newsletterFollowers === 'function') {
      try {
        const res = await sock.newsletterFollowers(CONFIG.CANAL_JID);
        const followersList = res?.followers || res || [];
        debug.canalFollowersCount = Array.isArray(followersList) ? followersList.length : 0;
        if (Array.isArray(followersList) && followersList.length > 0) {
          noCanal = followersList.some(f => {
            const cand = [f?.jid, f?.id, f?.phoneNumber, f?.lid].filter(Boolean);
            for (const c of cand) {
              try { if (alvo.ids.has(jidNormalizedUser(c))) return true; } catch (_) {}
              const parte = (String(c).split('@')[0] || '').split(':')[0];
              if (/^\d{8,15}$/.test(parte) && alvo.nums.has(parte)) return true;
            }
            return false;
          });
          debug.canalCheck = 'newsletterFollowers';
        } else {
          debug.erroFollowers = 'Lista de seguidores vazia.';
        }
      } catch (e) { debug.erroFollowers = e.message; }
    } else {
      debug.erroFollowers = 'newsletterFollowers indisponível nesta versão do Baileys.';
    }
    if (!noCanal && CONFIG.CANAL_MODO === 'auto') {
      noCanal = true;
      debug.canalCheck = 'fallback_auto';
      debug.aviso = 'Fallback auto ativo (Baileys sem suporte a newsletterFollowers).';
    }
    if (!noCanal && CONFIG.CANAL_MODO === 'strict') {
      debug.canalModo = 'strict';
      if (!debug.erroCanal) debug.erroCanal = 'Modo strict: usuário não confirmado no canal.';
    }
  } else {
    if (CONFIG.CANAL_MODO === 'auto' || CONFIG.CANAL_MODO === 'liberado') {
      noCanal = true;
      debug.canalCheck = 'sem_jid_fallback_auto';
    } else {
      debug.erroCanal = 'CANAL_JID não configurado.';
    }
  }

  return { noCanal, noGrupo, debug };
}

// ============================================================================
// HELPERS DE BOTÃO (compatíveis com iOS + labels dinâmicos do painel 4)
// ============================================================================

function btnReply(text, id) {
  const label = painel4?.obterLabelBotao?.(id, text) || text;
  const params = JSON.stringify({ display_text: label, id });
  return {
    type: 'quick_reply',
    name: 'quick_reply',
    text: label,
    id,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

function btnUrl(text, url) {
  const label = painel4?.obterLabelBotao?.(text, text) || text;
  const params = JSON.stringify({ display_text: label, url, merchant_url: url });
  return {
    type: 'cta_url',
    name: 'cta_url',
    text: label,
    url,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

function montarBotoesAcesso() {
  const botoes = [];
  if (CONFIG.CANAL_LINK) {
    botoes.push({
      type: 'cta_url',
      name: 'cta_url',
      text: painel4?.obterLabelBotao?.('btn_entrar_canal', '📢 Entrar no Canal') || '📢 Entrar no Canal',
      url: CONFIG.CANAL_LINK,
      buttonParamsJson: JSON.stringify({ display_text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK, merchant_url: CONFIG.CANAL_LINK }),
      paramsJson: JSON.stringify({ display_text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK, merchant_url: CONFIG.CANAL_LINK }),
    });
  }
  if (CONFIG.GRUPO_LINK) {
    botoes.push({
      type: 'cta_url',
      name: 'cta_url',
      text: painel4?.obterLabelBotao?.('btn_entrar_grupo', '👥 Entrar no Grupo') || '👥 Entrar no Grupo',
      url: CONFIG.GRUPO_LINK,
      buttonParamsJson: JSON.stringify({ display_text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK, merchant_url: CONFIG.GRUPO_LINK }),
      paramsJson: JSON.stringify({ display_text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK, merchant_url: CONFIG.GRUPO_LINK }),
    });
  }
  botoes.push(btnReply('✅ Verificar Participação', 'verificar_participacao'));
  return botoes;
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

async function enviarAcessoRestrito(sock, jid) {
  if (!CONFIG.CANAL_LINK && !CONFIG.GRUPO_LINK && !CONFIG.CANAL_JID && !CONFIG.GRUPO_JID) {
    await sock.sendMessage(jid, { text: CONFIG.MSG_LINKS_NAO_CONFIGURADOS });
    return;
  }
  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_ACESSO_RESTRITO,
      footer: CONFIG.LOJA_NOME,
      nativeFlow: { buttons: montarBotoesAcesso() },
    },
  });
}

async function enviarNaoInscrito(sock, jid, faltando = { canal: true, grupo: true }) {
  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_NAO_INSCRITO(faltando),
      footer: CONFIG.LOJA_NOME,
      nativeFlow: { buttons: montarBotoesAcesso() },
    },
  });
}

async function enviarMenuPrincipal(sock, jid, usuario) {
  const texto = CONFIG.MSG_BEM_VINDO(usuario.nome, usuario.numero || '-', usuario.saldo || 0);
  const botoes = CONFIG.BOTOES_MENU.map(b => btnReply(b.text, b.id));
  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      footer: CONFIG.LOJA_NOME,
      nativeFlow: { buttons: botoes },
    },
  });
}

// ============================================================================
// ROTEADOR PRINCIPAL
// ============================================================================

async function rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msgKey, usuario) {
  if (buttonId === 'verificar_participacao') {
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sock, identidades, usuario);
    console.log('[PARTICIPAÇÃO]', { userJid, noCanal, noGrupo, debug });

    if (noCanal && noGrupo) {
      usuario.verificado = true;
      flow6.participacaoEstado.set(userJid, { verificado: true, ultimaVerificacao: Date.now() });
      salvarUsuarios();
      await enviarMenuPrincipal(sock, jid, usuario);
    } else {
      await enviarNaoInscrito(sock, jid, { canal: !noCanal, grupo: !noGrupo });
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram
          .sendMessage(
            OWNER_TELEGRAM_ID,
            `🔎 *Verificação falhou*\nUsuário: ${usuario.numero || usuario.nome}\nCanal OK: ${noCanal ? '✅' : '❌'}\nGrupo OK: ${noGrupo ? '✅' : '❌'}\n\n\`${JSON.stringify(debug, null, 2).slice(0, 2500)}\``,
            { parse_mode: 'Markdown' }
          )
          .catch(() => {});
      }
    }
    return;
  }

  if (buttonId === 'menu_principal') {
    return enviarMenuPrincipal(sock, jid, usuario);
  }

  // Fluxo 2 — PIX
  if (
    buttonId === 'menu_adicionar_saldo' ||
    (buttonId && buttonId.startsWith('pix_')) ||
    buttonId === 'menu_pix'
  ) {
    return flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey);
  }
  if (!buttonId && texto && flow2.estadosUsuario?.get?.(userJid)?.aguardandoValor) {
    return flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, null, texto, msgKey);
  }

  // Fluxo 3 — Premium
  if (
    buttonId === 'menu_assinaturas' ||
    (buttonId && buttonId.startsWith('premium_'))
  ) {
    return flow3.processarFluxoPremium(sock, jid, userJid, buttonId, texto, usuario);
  }
  if (
    !buttonId && texto &&
    (flow3.estadosPremium?.get?.(userJid)?.aguardandoCampoCredenciais ||
     flow3.estadosPremium?.get?.(userJid)?.aguardandoCodigo)
  ) {
    return flow3.processarFluxoPremium(sock, jid, userJid, null, texto, usuario);
  }

  // Fluxo 4 — Conta & Bônus
  if (
    buttonId === 'menu_minha_conta' ||
    (buttonId && buttonId.startsWith('conta_'))
  ) {
    return flow4.processarFluxoConta(sock, jid, userJid, buttonId, texto, usuario);
  }
  if (!buttonId && texto && flow4.estadosBonus?.get?.(userJid)?.aguardandoValorBonus) {
    return flow4.processarFluxoConta(sock, jid, userJid, null, texto, usuario);
  }

  // Fluxo 5 — Associados & Suporte
  if (
    buttonId === 'menu_associados' ||
    buttonId === 'menu_suporte' ||
    (buttonId && buttonId.startsWith('associados_'))
  ) {
    return flow5.processarFluxoAssociados(sock, jid, userJid, buttonId, texto, usuario);
  }
  if (!buttonId && texto && flow5.estadosAssociados?.get?.(userJid)?.aguardandoValorComissao) {
    return flow5.processarFluxoAssociados(sock, jid, userJid, null, texto, usuario);
  }

  // Fluxo 6 — Avisos & Segurança
  if (
    buttonId === 'menu_aviso_estoque' ||
    (buttonId && buttonId.startsWith('aviso_'))
  ) {
    return flow6.processarFluxoSeguranca(sock, jid, userJid, buttonId, texto, usuario);
  }

  // Fallbacks
  if (!buttonId && texto) return enviarMenuPrincipal(sock, jid, usuario);
  if (buttonId) {
    await sock.sendMessage(jid, { text: '⚠️ Opção não reconhecida. Retornando ao menu...' });
    return enviarMenuPrincipal(sock, jid, usuario);
  }
}

// ============================================================================
// HANDLER DE MENSAGENS WHATSAPP
// ============================================================================

async function processarMensagem(sock, msg) {
  try {
    if (!msg.message || msg.key.fromMe) return;
    const jid = msg.key.remoteJid;
    if (!jid) return;
    if (isJidGroup(jid) || isJidNewsletter(jid)) return;

    const identidades = extrairIdentidadesMensagem(msg);
    const pushName = msg.pushName || 'Usuário';

    // Resolve LID -> PN se necessário
    const temPn = identidades.ids.some(i => i.endsWith('@s.whatsapp.net'));
    if (!temPn) {
      const lidId = identidades.ids.find(i => i.endsWith('@lid')) || jid;
      const pnResolvido = await resolverPnDeLid(sock, lidId);
      if (pnResolvido) {
        identidades.ids.unshift(pnResolvido);
        const pnNum = pnResolvido.split('@')[0].split(':')[0];
        if (/^\d{10,13}$/.test(pnNum) && !identidades.numeros.includes(pnNum)) {
          identidades.numeros.unshift(pnNum);
        }
      }
    }

    const { usuario, chaveCanonica: userJid } = resolverOuCriarUsuario(jid, identidades, pushName);

    // Digitando...
    try {
      await sock.sendPresenceUpdate('composing', jid);
      await delay(400);
    } catch (_) {}

    // ---------- Banido ----------
    if (usuario.banned) {
      try { await sock.sendMessage(jid, { text: '🚫 *Você foi banido deste bot.*\n\nSe acredita que foi um erro, entre em contato com o suporte.' }); } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    // ---------- Vencimento do bot ----------
    if (painel6?.botVencido?.()) {
      try {
        await sock.sendMessage(jid, {
          text: `⚠️ *BOT EXPIRADO*\n\nEste bot expirou em ${painel6.textoVencimento?.() || 'data passada'}.\n\nEntre em contato com o suporte.`,
        });
      } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    // ---------- Manutenção ----------
    const adminCfg = adminStore.getConfig();
    if (adminCfg?.loja?.manutencao) {
      try {
        await sock.sendMessage(jid, { text: adminCfg.loja.mensagemManutencao || '🛠️ Em manutenção.' });
      } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    // ---------- Rate limit ----------
    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) {
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);
    }

    // ---------- Verificação contínua ----------
    if (usuario.verificado) {
      const estadoPart = flow6.participacaoEstado.get(userJid);
      const agora = Date.now();
      if (!estadoPart || agora - estadoPart.ultimaVerificacao > CONFIG.PARTICIPACAO_CHECK_MS) {
        const { noCanal, noGrupo } = await verificarParticipacao(sock, identidades, usuario);
        const ok = noCanal && noGrupo;
        flow6.participacaoEstado.set(userJid, { verificado: ok, ultimaVerificacao: agora });
        if (!ok) {
          usuario.verificado = false;
          salvarUsuarios();
          try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
          await flow6.revogarAcesso(sock, jid, userJid);
          return;
        }
      }
    }

    // ---------- Resposta de Flow ----------
    const flowPayload = extrairRespostaFlow(msg);
    if (flowPayload) {
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      if (!usuario.verificado) return enviarAcessoRestrito(sock, jid);
      return flow6.processarRespostaFlowAviso(sock, jid, userJid, flowPayload);
    }

    const buttonId = extrairButtonId(msg);
    const texto = extrairTexto(msg);

    // ---------- Não verificado ----------
    if (!usuario.verificado) {
      if (buttonId === 'verificar_participacao') {
        await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
      } else {
        await enviarAcessoRestrito(sock, jid);
      }
      salvarUsuarios();
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    // ---------- Rotear ----------
    await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
    salvarUsuarios();
    try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}

  } catch (error) {
    console.error('[PROCESSAR MENSAGEM] Erro:', error);
    try { painel6?.logar?.('erro', `processarMensagem: ${error.message}`); } catch (_) {}
    try {
      const jid = msg?.key?.remoteJid;
      if (jid) {
        try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
        await sock.sendMessage(jid, { text: CONFIG.MSG_ERRO_GENERICO });
      }
    } catch (_) {}
  }
}

// ============================================================================
// BAILEYS (WHATSAPP)
// ============================================================================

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

  // Atualiza mapeamento LID <-> PN automaticamente
  sock.ev.on('lid-mapping.update', (mapping) => {
    try {
      if (mapping?.lid && mapping?.pn) {
        const lid = jidNormalizedUser(mapping.lid);
        const pn = jidNormalizedUser(mapping.pn);
        const pnNum = pn.split('@')[0].split(':')[0];
        const lidNum = lid.split('@')[0].split(':')[0];

        let chave = usuarios.has(pn) ? pn : (usuarios.has(lid) ? lid : null);
        if (!chave) {
          const porNum = usuariosPorNumero.get(pnNum) || usuariosPorNumero.get(lidNum);
          if (porNum && usuarios.has(porNum)) chave = porNum;
        }

        const u = chave ? usuarios.get(chave) : null;
        if (u) {
          u.identidades.add(lid);
          u.identidades.add(pn);
          if (/^\d{10,13}$/.test(pnNum)) u.numero = pnNum;
          usuariosPorNumero.set(pnNum, chave);
          usuariosPorNumero.set(lidNum, chave);
          salvarUsuarios();
        }
      }
    } catch (_) {}
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(`[CONEXÃO] Fechada. Código: ${statusCode}. Reconectar: ${shouldReconnect}`);
      try { painel6?.logar?.('conexao', `Desconectado (código ${statusCode || '?'})`); } catch (_) {}
      if (shouldReconnect) {
        setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
      }
    } else if (connection === 'open') {
      console.log(`✅ [CONEXÃO] Bot conectado como ${sock.user?.name || 'Bot'} (${sock.user?.id || '?'})`);
      try { painel6?.logar?.('conexao', `Conectado como ${sock.user?.name || 'Bot'}`); } catch (_) {}
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram
          .sendMessage(OWNER_TELEGRAM_ID, '✅ *WhatsApp conectado com sucesso!*', { parse_mode: 'Markdown' })
          .catch(() => {});
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      await processarMensagem(sock, msg);
    }
  });

  return sock;
}

// ============================================================================
// TELEGRAM
// ============================================================================

const httpsAgentIPv4 = new https.Agent({
  family: 4,
  keepAlive: true,
  keepAliveMsecs: 10000,
});

function isAdminTelegram(ctx) {
  const id = String(ctx.from?.id || '');
  if (!id) return false;
  return adminStore.isAdminTelegram(id) || (OWNER_TELEGRAM_ID && id === String(OWNER_TELEGRAM_ID));
}

async function gerarCodigoPareamento(ctx, numero) {
  try {
    if (!sockGlobal) return ctx.reply('⏳ O socket do WhatsApp ainda não está pronto.');
    if (sockGlobal.authState?.creds?.registered) return ctx.reply('✅ Este WhatsApp já está pareado.');

    const numeroLimpo = String(numero).replace(/\D/g, '');
    if (numeroLimpo.length < 10 || numeroLimpo.length > 15) {
      return ctx.reply('❌ Número inválido. Envie com DDI e DDD, só dígitos (ex: 554499564227).');
    }

    await ctx.reply(`⏳ Gerando código de pareamento para ${numeroLimpo}...`);
    const code = await sockGlobal.requestPairingCode(numeroLimpo);

    await ctx.reply(
      `🔑 *Código de pareamento:*\n\n\`${code}\`\n\n` +
      `Digite no WhatsApp em:\n*Dispositivos Conectados → Conectar Dispositivo → Conectar com número de telefone*\n\n` +
      `⏰ O código expira em cerca de 1 minuto.`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    console.error('[PAIRING] Erro:', err);
    await ctx.reply(`❌ Erro ao gerar código: ${err.message}`);
  }
}

function encontrarUsuarioPorNumero(numero) {
  const limpo = String(numero).replace(/\D/g, '');
  if (usuariosPorNumero.has(limpo)) {
    const k = usuariosPorNumero.get(limpo);
    if (usuarios.has(k)) return k;
  }

  for (const [jid, u] of usuarios.entries()) {
    const numU = String(u.numero || '').replace(/\D/g, '');
    if (numU && (numU === limpo || numU.includes(limpo) || limpo.includes(numU))) return jid;

    if (u.identidades) {
      for (const id of u.identidades) {
        const parte = String(id).split('@')[0].split(':')[0];
        if (parte && (parte === limpo || parte.includes(limpo) || limpo.includes(parte))) return jid;
      }
    }
    if (String(jid).includes(limpo)) return jid;
  }
  return null;
}

function registrarHandlersTelegram(bot) {
  bot.start((ctx) => {
    if (!isAdminTelegram(ctx)) {
      return ctx.reply(
        `🤖 *Doguinha Store Bot*\n\n` +
        `Você não é administrador. Use /myid para descobrir seu ID e peça acesso ao dono.`,
        { parse_mode: 'Markdown' }
      );
    }
    ctx.reply(
      `🤖 *Doguinha Store Bot — Admin*\n\n` +
      `📌 *Comandos:*\n` +
      `• \`/admin\` — abrir painel administrativo\n` +
      `• \`/pair 554499564227\` — parear WhatsApp\n` +
      `• \`/setgrupo <link>\` — configurar grupo\n` +
      `• \`/setcanaljid <jid@newsletter>\` — configurar canal\n` +
      `• \`/setlinkproduto <id> <url>\` — link de "Ativar Produto"\n` +
      `• \`/addsaldo 554499564227 50\` — adicionar saldo\n` +
      `• \`/setsaldo 554499564227 100\` — definir saldo\n` +
      `• \`/vincular <lid_ou_jid> <numero>\` — vincular LID ao número\n` +
      `• \`/listusers\` — listar usuários\n` +
      `• \`/listchannels\` — descobrir JIDs de canais/grupos\n` +
      `• \`/canalmodo auto|strict|liberado\` — modo do canal\n` +
      `• \`/links\` — ver configurações\n` +
      `• \`/diag 554499564227\` — diagnosticar verificação\n` +
      `• \`/preview\` — enviar preview no WhatsApp\n` +
      `• \`/status\` — status da conexão\n` +
      `• \`/backup\` — gerar backup agora\n` +
      `• \`/ping\` — status rápido\n` +
      `• \`/myid\` — seu Telegram ID`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.hears(/^\/?pair\s+(\d{10,15})$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔ Apenas administradores.');
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  bot.command('pair', (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    ctx.reply('Use: `/pair 554499564227`', { parse_mode: 'Markdown' });
  });

  bot.hears(/^\/setlinkproduto\s+(\S+)\s+(https?:\/\/\S+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const id = ctx.match[1].toLowerCase().trim();
    const url = ctx.match[2].trim();
    const produto = flow3.PREMIUM_CONFIG.PRODUTOS.find(p => p.id === id);
    if (!produto) {
      return ctx.reply(`❌ Produto não encontrado.\nIDs: ${flow3.PREMIUM_CONFIG.PRODUTOS.map(p => p.id).join(', ')}`);
    }
    produto.link = url;
    if (typeof flow3.salvarLinksProdutos === 'function') flow3.salvarLinksProdutos();
    await ctx.reply(`✅ Link do produto *${produto.nome}* atualizado:\n${url}`, { parse_mode: 'Markdown' });
  });

  bot.hears(/^\/addsaldo\s+(\d{10,15})\s+(\d+([.,]\d+)?)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const numero = ctx.match[1].replace(/\D/g, '');
    const valor = Math.round(parseFloat(ctx.match[2].replace(',', '.')) * 100);
    if (isNaN(valor) || valor <= 0) return ctx.reply('❌ Valor inválido. Use: /addsaldo 554499564227 50');

    let userKey = encontrarUsuarioPorNumero(numero);
    if (!userKey) {
      userKey = `${numero}@s.whatsapp.net`;
      const novo = criarRegistroUsuario(userKey, 'Cliente');
      novo.verificado = true;
      novo.numero = numero;
      usuarios.set(userKey, novo);
    }

    const usuario = usuarios.get(userKey);
    const anterior = usuario.saldo || 0;
    usuario.saldo = anterior + valor;
    usuario.numero = numero;
    usuariosPorNumero.set(numero, userKey);
    if (usuario.chatJid) usuariosPorNumero.set(String(usuario.chatJid).split('@')[0].split(':')[0], userKey);
    for (const id of usuario.identidades || []) {
      const parte = String(id).split('@')[0].split(':')[0];
      if (/^\d{8,15}$/.test(parte)) usuariosPorNumero.set(parte, userKey);
    }
    salvarUsuarios();

    await ctx.reply(
      `✅ *Saldo adicionado!*\n\n📱 Número: ${usuario.numero}\n👤 Nome: ${usuario.nome || '-'}\n👛 Anterior: R$ ${(anterior / 100).toFixed(2).replace('.', ',')}\n💳 Atual: R$ ${(usuario.saldo / 100).toFixed(2).replace('.', ',')}`,
      { parse_mode: 'Markdown' }
    );

    try {
      const destino = usuario.chatJid || userKey;
      if (sockGlobal?.user && destino) {
        await sockGlobal.sendMessage(destino, {
          interactive: {
            body:
              `💰 *SALDO ADICIONADO!*\n\n` +
              `Você recebeu R$ ${(valor / 100).toFixed(2).replace('.', ',')} de saldo.\n` +
              `💳 Saldo atual: R$ ${(usuario.saldo / 100).toFixed(2).replace('.', ',')}`,
            footer: CONFIG.LOJA_NOME,
            nativeFlow: { buttons: [btnReply('🏠 Menu Principal', 'menu_principal')] },
          },
        });
      }
    } catch (e) {
      console.warn('[ADDSALDO] Falha ao notificar:', e.message);
    }
  });

  bot.hears(/^\/setsaldo\s+(\d{10,15})\s+(\d+([.,]\d+)?)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const numero = ctx.match[1].replace(/\D/g, '');
    const valor = Math.round(parseFloat(ctx.match[2].replace(',', '.')) * 100);
    if (isNaN(valor) || valor < 0) return ctx.reply('❌ Valor inválido.');

    let userKey = encontrarUsuarioPorNumero(numero);
    if (!userKey) {
      userKey = `${numero}@s.whatsapp.net`;
      const novo = criarRegistroUsuario(userKey, 'Cliente');
      novo.verificado = true;
      novo.numero = numero;
      usuarios.set(userKey, novo);
    }
    const usuario = usuarios.get(userKey);
    const anterior = usuario.saldo || 0;
    usuario.saldo = valor;
    usuario.numero = numero;
    usuariosPorNumero.set(numero, userKey);
    salvarUsuarios();

    await ctx.reply(
      `✅ *Saldo definido!*\n\n📱 Número: ${usuario.numero}\n👛 Anterior: R$ ${(anterior / 100).toFixed(2).replace('.', ',')}\n💳 Atual: R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.hears(/^\/vincular\s+(\S+)\s+(\d{10,15})$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const idInformado = ctx.match[1].trim();
    const numero = ctx.match[2].replace(/\D/g, '');
    const idLimpo = idInformado.includes('@') ? jidNormalizedUser(idInformado) : `${idInformado}@lid`;

    let userKey = encontrarUsuarioPorNumero(numero);
    if (!userKey) {
      userKey = `${numero}@s.whatsapp.net`;
      const novo = criarRegistroUsuario(userKey, 'Cliente');
      novo.verificado = true;
      usuarios.set(userKey, novo);
    }

    const existente = usuarios.get(idLimpo);
    const usuario = usuarios.get(userKey);

    if (existente && existente !== usuario) {
      usuario.saldo = (usuario.saldo || 0) + (existente.saldo || 0);
      usuario.bonus = (usuario.bonus || 0) + (existente.bonus || 0);
      usuario.comissoes = (usuario.comissoes || 0) + (existente.comissoes || 0);
      usuario.verificado = usuario.verificado || existente.verificado;
      if (Array.isArray(existente.compras)) {
        usuario.compras = [...(usuario.compras || []), ...existente.compras];
      }
      if (existente.chatJid) usuario.chatJid = existente.chatJid;
      for (const id of existente.identidades || []) usuario.identidades.add(id);
      usuarios.delete(idLimpo);
    }

    usuario.numero = numero;
    usuario.identidades.add(idLimpo);
    usuario.identidades.add(`${numero}@s.whatsapp.net`);
    usuariosPorNumero.set(numero, userKey);
    usuariosPorNumero.set(idLimpo.split('@')[0].split(':')[0], userKey);
    salvarUsuarios();

    await ctx.reply(
      `✅ *Vínculo realizado!*\n\n🆔 ID: \`${idLimpo}\`\n📱 Número: ${numero}\n👛 Saldo: R$ ${((usuario.saldo || 0) / 100).toFixed(2).replace('.', ',')}`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('listusers', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (usuarios.size === 0) return ctx.reply('Nenhum usuário registrado ainda.');
    const linhas = [];
    let i = 1;
    for (const [jid, u] of usuarios.entries()) {
      const ids = u.identidades ? Array.from(u.identidades).join(', ') : jid;
      linhas.push(
        `${i}. *${u.nome || 'Usuário'}*\n` +
        `📱 Número: ${u.numero || '-'}\n` +
        `💬 Chat JID: \`${u.chatJid || '-'}\`\n` +
        `🔗 IDs: \`${String(ids).slice(0, 80)}\`\n` +
        `💰 R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')}\n` +
        `💎 Bônus: R$ ${((u.bonus || 0) / 100).toFixed(2).replace('.', ',')}\n` +
        `🚫 ${u.banned ? 'Banido' : 'Ativo'} • ✅ ${u.verificado ? 'Verif.' : 'Não verif.'}`
      );
      i++;
    }
    const msg = linhas.slice(0, 25).join('\n\n');
    await ctx.reply(msg.slice(0, 4000), { parse_mode: 'Markdown' });
  });

  bot.command('listchannels', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      const linhas = [];
      if (typeof sockGlobal.newsletterSubscribed === 'function') {
        try {
          const canais = await sockGlobal.newsletterSubscribed();
          if (Array.isArray(canais) && canais.length) {
            linhas.push('📢 *Canais seguidos:*');
            canais.slice(0, 10).forEach(c => linhas.push(`• ${c.name || 'Sem nome'} — \`${c.id}\``));
          }
        } catch (_) {}
      }
      try {
        const grupos = await sockGlobal.groupFetchAllParticipating();
        if (Object.keys(grupos).length) {
          linhas.push('\n👥 *Grupos do bot:*');
          Object.entries(grupos).slice(0, 10).forEach(([jid, m]) =>
            linhas.push(`• ${m.subject || 'Sem nome'} — \`${jid}\``)
          );
        }
      } catch (_) {}
      await ctx.reply(linhas.length ? linhas.join('\n') : 'Nenhum canal/grupo encontrado.', { parse_mode: 'Markdown' });
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  bot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const link = ctx.match[1].trim();
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      await ctx.reply('⏳ Resolvendo link do grupo...');
      const jid = await resolverJidGrupo(sockGlobal, link);
      CONFIG.GRUPO_LINK = link;
      CONFIG.GRUPO_JID = jid;
      salvarConfigLinks();
      adminStore.setConfigPath('GRUPO_LINK', link);
      adminStore.setConfigPath('GRUPO_JID', jid);
      await ctx.reply(`✅ *Grupo configurado!*\n\n🔗 ${link}\n🆔 \`${jid}\``, { parse_mode: 'Markdown' });
    } catch (err) {
      await ctx.reply(`❌ Erro: ${err.message}`);
    }
  });

  bot.hears(/^\/setgrupojid\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const jid = ctx.match[1].trim();
    if (!jid.endsWith('@g.us')) return ctx.reply('❌ JID inválido.');
    CONFIG.GRUPO_JID = jid;
    adminStore.setConfigPath('GRUPO_JID', jid);
    salvarConfigLinks();
    await ctx.reply(`✅ Grupo configurado:\n\`${jid}\``, { parse_mode: 'Markdown' });
  });

  bot.hears(/^\/setcanal\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const link = ctx.match[1].trim();
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      await ctx.reply('⏳ Resolvendo link do canal...');
      const jid = await resolverJidCanal(sockGlobal, link);
      CONFIG.CANAL_LINK = link;
      CONFIG.CANAL_JID = jid;
      adminStore.setConfigPath('CANAL_LINK', link);
      adminStore.setConfigPath('CANAL_JID', jid);
      salvarConfigLinks();
      await ctx.reply(`✅ *Canal configurado!*\n\n🔗 ${link}\n🆔 \`${jid}\``, { parse_mode: 'Markdown' });
    } catch (err) {
      await ctx.reply(`❌ ${err.message}\n\nUse /setcanaljid <JID> se o Baileys não resolver.`);
    }
  });

  bot.hears(/^\/setcanaljid\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const jid = ctx.match[1].trim();
    if (!jid.endsWith('@newsletter')) return ctx.reply('❌ JID inválido.');
    CONFIG.CANAL_JID = jid;
    adminStore.setConfigPath('CANAL_JID', jid);
    salvarConfigLinks();
    await ctx.reply(`✅ Canal configurado:\n\`${jid}\``, { parse_mode: 'Markdown' });
  });

  bot.hears(/^\/setflowaviso\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const id = ctx.match[1].trim();
    CONFIG.FLOW_AVISO_ID = id;
    if (flow6?.SEGURANCA_CONFIG) flow6.SEGURANCA_CONFIG.FLOW_AVISO_ID = id;
    salvarConfigLinks();
    await ctx.reply(`✅ FLOW_AVISO_ID: \`${id}\``, { parse_mode: 'Markdown' });
  });

  bot.hears(/^\/setbanner\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const url = ctx.match[1].trim();
    CONFIG.FLOW_BANNER_URL = url;
    if (flow6?.SEGURANCA_CONFIG) flow6.SEGURANCA_CONFIG.FLOW_BANNER_URL = url;
    salvarConfigLinks();
    await ctx.reply('✅ Banner configurado!');
  });

  bot.hears(/^\/canalmodo\s+(auto|strict|liberado)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    CONFIG.CANAL_MODO = ctx.match[1].toLowerCase();
    salvarConfigLinks();
    await ctx.reply(`✅ Modo do canal: *${CONFIG.CANAL_MODO}*`, { parse_mode: 'Markdown' });
  });

  bot.command('links', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    await ctx.reply(
      `🔗 *LINKS CONFIGURADOS*\n\n` +
      `📢 *Canal:*\n${CONFIG.CANAL_LINK || '(sem link)'}\n\`${CONFIG.CANAL_JID || '(sem JID)'}\`\nModo: \`${CONFIG.CANAL_MODO}\`\n\n` +
      `👥 *Grupo:*\n${CONFIG.GRUPO_LINK || '(sem link)'}\n\`${CONFIG.GRUPO_JID || '(sem JID)'}\`\n\n` +
      `📦 *Flow Aviso:* \`${CONFIG.FLOW_AVISO_ID || '(sem flow)'}\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.hears(/^\/diag\s+(\d{10,15})$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp não conectado.');
    const numero = ctx.match[1].replace(/\D/g, '');
    const jidPn = `${numero}@s.whatsapp.net`;
    const userKey = encontrarUsuarioPorNumero(numero);
    const u = userKey ? usuarios.get(userKey) : null;
    const identidades = { ids: [jidPn, userKey].filter(Boolean), numeros: [numero] };
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sockGlobal, identidades, u);
    await ctx.reply(
      `🔎 *Diagnóstico para ${numero}*\n\nCanal OK: ${noCanal ? '✅' : '❌'}\nGrupo OK: ${noGrupo ? '✅' : '❌'}\n\n\`\`\`json\n${JSON.stringify(debug, null, 2).slice(0, 3500)}\n\`\`\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('preview', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (!OWNER_WHATSAPP_NUMBER) return ctx.reply('❌ Configure OWNER_WHATSAPP_NUMBER.');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp não conectado.');
    try {
      const jidDono = `${OWNER_WHATSAPP_NUMBER.replace(/\D/g, '')}@s.whatsapp.net`;
      await enviarAcessoRestrito(sockGlobal, jidDono);
      await ctx.reply('✅ Preview enviado!');
    } catch (err) {
      await ctx.reply(`❌ Erro: ${err.message}`);
    }
  });

  bot.command('myid', (ctx) => {
    ctx.reply(`Seu Telegram ID: \`${ctx.from.id}\``, { parse_mode: 'Markdown' });
  });

  bot.command('status', (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const conectado = !!sockGlobal?.user;
    const pareado = !!sockGlobal?.authState?.creds?.registered;
    ctx.reply(
      `📊 *Status*\n\n` +
      `• WhatsApp: ${conectado ? '✅' : '❌'}\n` +
      `• Pareado: ${pareado ? '✅' : '❌'}\n` +
      `• Usuário: ${sockGlobal?.user?.name || '-'}\n` +
      `• Número: ${sockGlobal?.user?.id?.split(':')[0] || '-'}\n` +
      `• Usuários: ${usuarios.size}\n` +
      `• Canal JID: \`${CONFIG.CANAL_JID || '-'}\`\n` +
      `• Grupo JID: \`${CONFIG.GRUPO_JID || '-'}\`\n` +
      `• Canal modo: \`${CONFIG.CANAL_MODO}\`\n` +
      `• Manutenção: ${adminStore.getConfig()?.loja?.manutencao ? '🔴 ATIVA' : '🟢 OFF'}`,
      { parse_mode: 'Markdown' }
    );
  });
}

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN) { console.warn('[TELEGRAM] TELEGRAM_TOKEN não definido.'); return; }
  if (tgBotIniciando) return;
  tgBotIniciando = true;

  try {
    const bot = new Telegraf(TELEGRAM_TOKEN, { telegram: { agent: httpsAgentIPv4 } });

    // Comandos do membro_flow_1
    registrarHandlersTelegram(bot);

    // Helper unificado para todos os painéis
    const helpersAdmin = {
      OWNER_TELEGRAM_ID,
      OWNER_WHATSAPP_NUMBER,
      getSock: () => sockGlobal,
      getTgBot: () => tgBot,
      getUsuarios: () => usuarios,
      getUsuariosPorNumero: () => usuariosPorNumero,
      salvarUsuarios,
      reiniciarBot: () => {
        console.log('[ADMIN] Reiniciando por comando...');
        setTimeout(() => process.exit(0), 500);
      },
    };

    // Registra painéis 1-6
    try { painel1.registrar(bot, helpersAdmin); } catch (e) { console.error('[P1] Erro:', e.message); }
    try { painel2.registrar(bot, helpersAdmin); } catch (e) { console.error('[P2] Erro:', e.message); }
    try { painel3.registrar(bot, helpersAdmin); } catch (e) { console.error('[P3] Erro:', e.message); }
    try { painel4.registrar(bot, helpersAdmin); } catch (e) { console.error('[P4] Erro:', e.message); }
    try { painel5.registrar(bot, helpersAdmin); } catch (e) { console.error('[P5] Erro:', e.message); }
    try { painel6.registrar(bot, helpersAdmin); } catch (e) { console.error('[P6] Erro:', e.message); }

    bot.catch((err) => console.error('[TELEGRAM] Erro handler:', err?.message || err));

    bot.launch({ dropPendingUpdates: true }).catch((err) => {
      console.error('[TELEGRAM] Falha launch:', err?.message || err);
      tgBotIniciando = false;
      setTimeout(() => iniciarTelegramBot(), 10000);
    });

    try {
      const me = await bot.telegram.getMe();
      console.log(`[TELEGRAM] Conectado como @${me.username}`);
      tgBot = bot;
    } catch (err) {
      console.warn('[TELEGRAM] getMe falhou, seguindo em background:', err?.message || err);
      tgBot = bot;
      tgBotIniciando = false;
      setTimeout(() => { if (!tgBot) iniciarTelegramBot(); }, 10000);
    }
  } catch (err) {
    console.error('[TELEGRAM] Erro:', err?.message || err);
    tgBotIniciando = false;
    setTimeout(() => iniciarTelegramBot(), 10000);
  }
}

// ============================================================================
// SERVIDOR HTTP
// ============================================================================

function iniciarServidorHttp() {
  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        uptime: process.uptime(),
        whatsapp: !!sockGlobal?.user,
        pareado: !!sockGlobal?.authState?.creds?.registered,
        usuarios: usuarios.size,
        canal: !!CONFIG.CANAL_JID,
        grupo: !!CONFIG.GRUPO_JID,
        canalModo: CONFIG.CANAL_MODO,
        manutencao: adminStore.getConfig()?.loja?.manutencao || false,
        timestamp: new Date().toISOString(),
      }));
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });
  server.listen(PORT, '0.0.0.0', () => console.log(`🌐 [HTTP] Servidor rodando na porta ${PORT}`));
  return server;
}

// ============================================================================
// BOOT
// ============================================================================

async function boot() {
  console.log('🚀 [BOOT] Iniciando Doguinha Store Bot...');
  console.log(`   • AUTH_FOLDER: ${AUTH_FOLDER}`);
  console.log(`   • USE_PAIRING_CODE: ${USE_PAIRING_CODE}`);
  console.log(`   • TELEGRAM_TOKEN: ${TELEGRAM_TOKEN ? 'definido ✅' : 'NÃO DEFINIDO ❌'}`);
  console.log(`   • OWNER_TELEGRAM_ID: ${OWNER_TELEGRAM_ID || 'NÃO DEFINIDO ❌'}`);
  console.log(`   • PORT: ${PORT}`);
  console.log(`   • CANAL_MODO: ${CONFIG.CANAL_MODO}`);

  carregarUsuarios();
  carregarConfigLinks();

  // Sincroniza configs do admin com os fluxos em memória
  try { painel2.aplicarProdutosNoFlow3?.(); } catch (e) { console.warn('[BOOT] p2 sync:', e.message); }
  try { painel3.sincronizarComFluxos?.(); } catch (e) { console.warn('[BOOT] p3 sync:', e.message); }
  try { painel4.sincronizarComFluxos?.(); } catch (e) { console.warn('[BOOT] p4 sync:', e.message); }

  iniciarServidorHttp();

  iniciarBot().catch((err) => {
    console.error('[BOOT] Erro WhatsApp:', err);
    setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
  });

  iniciarTelegramBot().catch((err) => {
    console.error('[BOOT] Erro Telegram:', err?.message || err);
  });

  // Rotinas de sistema
  setTimeout(() => {
    try { painel5.iniciarScheduler?.(); } catch (e) { console.warn('[BOOT] scheduler:', e.message); }
    try { painel6.iniciarRotinas?.(); } catch (e) { console.warn('[BOOT] rotinas:', e.message); }
  }, 3000);

  setTimeout(async () => {
    if (!tgBot || !OWNER_TELEGRAM_ID) return;
    try {
      const pareado = !!sockGlobal?.authState?.creds?.registered;
      if (!pareado) {
        await tgBot.telegram.sendMessage(
          OWNER_TELEGRAM_ID,
          `🤖 *Bot iniciado e aguardando pareamento.*\n\nEnvie: \`/pair ${OWNER_WHATSAPP_NUMBER || 'SEU_NUMERO'}\``,
          { parse_mode: 'Markdown' }
        );
      } else {
        await tgBot.telegram.sendMessage(
          OWNER_TELEGRAM_ID,
          `✅ *Bot iniciado e conectado.*\n\nUse /admin para abrir o painel administrativo.`,
          { parse_mode: 'Markdown' }
        );
      }
    } catch (_) {}
  }, 5000);
}

if (require.main === module) {
  boot().catch((err) => {
    console.error('[BOOT] Erro fatal:', err);
    process.exit(1);
  });
}

// ============================================================================
// EXPORTS
// ============================================================================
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
  resolverPnDeLid,
  carregarConfigLinks,
  salvarConfigLinks,
  carregarUsuarios,
  salvarUsuarios,
  obterUsuario,
  resolverOuCriarUsuario,
  extrairButtonId,
  extrairTexto,
  extrairIdentidadesMensagem,
  extrairRespostaFlow,
  gerarCodigoPareamento,
  encontrarUsuarioPorNumero,
  CONFIG,
  usuarios,
  usuariosPorNumero,
  getSock: () => sockGlobal,
  getTgBot: () => tgBot,
};
