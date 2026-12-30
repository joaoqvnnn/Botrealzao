// membro_flow_1.js
// ============================================================================
// FLUXO 1 — PONTO DE ENTRADA PRINCIPAL DO BOT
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
const { Telegraf, Markup } = require('telegraf');
const pino = require('pino');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

// Fluxos
const flow2 = require('./membro_flow_2');
const flow3 = require('./membro_flow_3');
const flow4 = require('./membro_flow_4');
const flow5 = require('./membro_flow_5');
const flow6 = require('./membro_flow_6');

// Admin
const adminStore = require('./admin_store');

function safeRequire(mod) {
  try { return require(mod); }
  catch (e) {
    console.warn(`[BOOT] Falha ao carregar ${mod}: ${e.code || e.message}`);
    return null;
  }
}
const painel1 = safeRequire('./painel_flow_1');
const painel2 = safeRequire('./painel_flow_2');
const painel3 = safeRequire('./painel_flow_3');
const painel4 = safeRequire('./painel_flow_4');
const painel5 = safeRequire('./painel_flow_5');
const painel6 = safeRequire('./painel_flow_6');

// ============================================================================
// AMBIENTE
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
// CONFIG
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
// ESTADO
// ============================================================================
const usuarios = new Map();
const usuariosPorNumero = new Map();
let sockGlobal = null;
let tgBot = null;
let tgBotIniciando = false;

// ============================================================================
// PERSISTÊNCIA DE LINKS
// ============================================================================
function carregarConfigLinks() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      Object.assign(CONFIG, data);
      if (flow6?.SEGURANCA_CONFIG) {
        if (CONFIG.FLOW_AVISO_ID) flow6.SEGURANCA_CONFIG.FLOW_AVISO_ID = CONFIG.FLOW_AVISO_ID;
        if (CONFIG.FLOW_BANNER_URL) flow6.SEGURANCA_CONFIG.FLOW_BANNER_URL = CONFIG.FLOW_BANNER_URL;
      }
      console.log('[CONFIG] Links carregados.');
    }
  } catch (e) { console.warn('[CONFIG] Erro ao carregar:', e.message); }
}

function salvarConfigLinks() {
  try {
    const dir = path.dirname(CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify({
      CANAL_LINK: CONFIG.CANAL_LINK,
      GRUPO_LINK: CONFIG.GRUPO_LINK,
      CANAL_JID: CONFIG.CANAL_JID,
      GRUPO_JID: CONFIG.GRUPO_JID,
      CANAL_MODO: CONFIG.CANAL_MODO,
      FLOW_AVISO_ID: CONFIG.FLOW_AVISO_ID,
      FLOW_BANNER_URL: CONFIG.FLOW_BANNER_URL,
    }, null, 2));
  } catch (e) { console.warn('[CONFIG] Erro ao salvar:', e.message); }
}

// ============================================================================
// PERSISTÊNCIA DE USUÁRIOS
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
  } catch (e) { console.warn('[USUARIOS] Erro ao carregar:', e.message); }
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
  } catch (e) { console.warn('[USUARIOS] Erro ao salvar:', e.message); }
}

// ============================================================================
// LID -> PN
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
// USUÁRIOS
// ============================================================================
function criarRegistroUsuario(userJid, pushName = 'Usuário') {
  const parte = (userJid || '').split('@')[0].split(':')[0];
  const isPn = /^\d{10,13}$/.test(parte) && String(userJid).endsWith('@s.whatsapp.net');
  return {
    verificado: false,
    nome: pushName,
    numero: isPn ? parte : null,
    chatJid: userJid,
    saldo: 100,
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

function obterUsuarioComBonus(userJid, pushName = 'Usuário') {
  if (!usuarios.has(userJid)) {
    const novo = criarRegistroUsuario(userJid, pushName);
    try { painel3?.aplicarBonusRegistro?.(novo); } catch (_) {}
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
  const idsArr = Array.from(ids).sort((a, b) => {
    const aPn = a.endsWith('@s.whatsapp.net');
    const bPn = b.endsWith('@s.whatsapp.net');
    return aPn && !bPn ? -1 : (!aPn && bPn ? 1 : 0);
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
      identidades.numeros.find(n => /^\d{10,13}$/.test(n)) || null;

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
// EXTRAÇÃO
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
    m.listResponseMessage?.title || ''
  );
}

// ============================================================================
// LINKS -> JIDs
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
    try {
      const meta = await sock.newsletterMetadata('invite', link);
      if (meta?.id) return meta.id;
    } catch (_) {}
  }
  throw new Error('Não foi possível resolver o JID do canal pelo link. Use /setcanaljid <JID>.');
}

// ============================================================================
// PARTICIPAÇÃO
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
      const metadata = grupos[CONFIG.GRUPO_JID];
      if (!metadata) {
        debug.erroGrupo = 'Bot não está no grupo configurado.';
      } else {
        const participantes = metadata.participants || [];
        noGrupo = participantes.some(p => participanteCorresponde(p, alvo));
        debug.usuarioNoGrupo = noGrupo;
      }
    } catch (e) { debug.erroGrupo = e.message; }
  } else { debug.erroGrupo = 'GRUPO_JID não configurado.'; }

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
            for (const c of cand) {
              try { if (alvo.ids.has(jidNormalizedUser(c))) return true; } catch (_) {}
              const parte = (String(c).split('@')[0] || '').split(':')[0];
              if (/^\d{8,15}$/.test(parte) && alvo.nums.has(parte)) return true;
            }
            return false;
          });
          debug.canalCheck = 'newsletterFollowers';
        } else {
          debug.erroFollowers = 'Lista vazia.';
        }
      } catch (e) { debug.erroFollowers = e.message; }
    } else { debug.erroFollowers = 'newsletterFollowers indisponível'; }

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

// ============================================================================
// BOTÕES
// ============================================================================
function btnReply(text, id) {
  const label = painel4?.obterLabelBotao?.(id, text) || text;
  const params = JSON.stringify({ display_text: label, id });
  return { type: 'quick_reply', name: 'quick_reply', text: label, id, buttonParamsJson: params, paramsJson: params };
}

function btnUrl(text, url) {
  const label = painel4?.obterLabelBotao?.(text, text) || text;
  const params = JSON.stringify({ display_text: label, url, merchant_url: url });
  return { type: 'cta_url', name: 'cta_url', text: label, url, buttonParamsJson: params, paramsJson: params };
}

function montarBotoesAcesso() {
  const botoes = [];
  if (CONFIG.CANAL_LINK) botoes.push(btnUrl('📢 Entrar no Canal', CONFIG.CANAL_LINK));
  if (CONFIG.GRUPO_LINK) botoes.push(btnUrl('👥 Entrar no Grupo', CONFIG.GRUPO_LINK));
  botoes.push(btnReply('✅ Verificar Participação', 'verificar_participacao'));
  return botoes;
}

// ============================================================================
// ENVIO
// ============================================================================
async function enviarAcessoRestrito(sock, jid) {
  if (!CONFIG.CANAL_LINK && !CONFIG.GRUPO_LINK && !CONFIG.CANAL_JID && !CONFIG.GRUPO_JID) {
    await sock.sendMessage(jid, { text: CONFIG.MSG_LINKS_NAO_CONFIGURADOS });
    return;
  }
  await sock.sendMessage(jid, {
    interactive: { body: CONFIG.MSG_ACESSO_RESTRITO, footer: CONFIG.LOJA_NOME, nativeFlow: { buttons: montarBotoesAcesso() } },
  });
}

async function enviarNaoInscrito(sock, jid, faltando = { canal: true, grupo: true }) {
  await sock.sendMessage(jid, {
    interactive: { body: CONFIG.MSG_NAO_INSCRITO(faltando), footer: CONFIG.LOJA_NOME, nativeFlow: { buttons: montarBotoesAcesso() } },
  });
}

async function enviarMenuPrincipal(sock, jid, usuario) {
  const texto = CONFIG.MSG_BEM_VINDO(usuario.nome, usuario.numero || '-', usuario.saldo || 0);
  const botoes = CONFIG.BOTOES_MENU.map(b => btnReply(b.text, b.id));
  await sock.sendMessage(jid, { interactive: { body: texto, footer: CONFIG.LOJA_NOME, nativeFlow: { buttons: botoes } } });
}

// ============================================================================
// ROTEADOR
// ============================================================================
async function rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msgKey, usuario) {
  if (buttonId === 'verificar_participacao') {
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sock, identidades, usuario);
    if (noCanal && noGrupo) {
      usuario.verificado = true;
      flow6.participacaoEstado.set(userJid, { verificado: true, ultimaVerificacao: Date.now() });
      salvarUsuarios();
      await enviarMenuPrincipal(sock, jid, usuario);
    } else {
      await enviarNaoInscrito(sock, jid, { canal: !noCanal, grupo: !noGrupo });
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram.sendMessage(
          OWNER_TELEGRAM_ID,
          `🔎 *Verificação falhou*\nUsuário: ${usuario.numero || usuario.nome}\nCanal OK: ${noCanal ? '✅' : '❌'}\nGrupo OK: ${noGrupo ? '✅' : '❌'}\n\n\`${JSON.stringify(debug).slice(0, 1500)}\``,
          { parse_mode: 'Markdown' }
        ).catch(() => {});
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
  if (!buttonId && texto &&
      (flow3.estadosPremium?.get?.(userJid)?.aguardandoCampoCredenciais ||
       flow3.estadosPremium?.get?.(userJid)?.aguardandoCodigo)) {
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
  if (!buttonId && texto && flow5.estadosAssociados?.get?.(userJid)?.aguardandoValorComissao) {
    return flow5.processarFluxoAssociados(sock, jid, userJid, null, texto, usuario);
  }

  if (buttonId === 'menu_aviso_estoque' || (buttonId && buttonId.startsWith('aviso_'))) {
    return flow6.processarFluxoSeguranca(sock, jid, userJid, buttonId, texto, usuario);
  }

  if (!buttonId && texto) return enviarMenuPrincipal(sock, jid, usuario);
  if (buttonId) {
    await sock.sendMessage(jid, { text: '⚠️ Opção não reconhecida. Retornando ao menu...' });
    return enviarMenuPrincipal(sock, jid, usuario);
  }
}

// ============================================================================
// PROCESSAR MENSAGEM
// ============================================================================
async function processarMensagem(sock, msg) {
  try {
    if (!msg.message || msg.key.fromMe) return;
    const jid = msg.key.remoteJid;
    if (!jid || isJidGroup(jid) || isJidNewsletter(jid)) return;

    const identidades = extrairIdentidadesMensagem(msg);
    const pushName = msg.pushName || 'Usuário';

    const temPn = identidades.ids.some(i => i.endsWith('@s.whatsapp.net'));
    if (!temPn) {
      const lidId = identidades.ids.find(i => i.endsWith('@lid')) || jid;
      const pnResolvido = await resolverPnDeLid(sock, lidId);
      if (pnResolvido) {
        identidades.ids.unshift(pnResolvido);
        const pnNum = pnResolvido.split('@')[0].split(':')[0];
        if (/^\d{10,13}$/.test(pnNum) && !identidades.numeros.includes(pnNum)) identidades.numeros.unshift(pnNum);
      }
    }

    const { usuario, chaveCanonica: userJid } = resolverOuCriarUsuario(jid, identidades, pushName);

    try { await sock.sendPresenceUpdate('composing', jid); await delay(400); } catch (_) {}

    if (usuario.banned) {
      try { await sock.sendMessage(jid, { text: '🚫 *Você foi banido deste bot.*' }); } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    if (painel6?.botVencido?.()) {
      try { await sock.sendMessage(jid, { text: `⚠️ *BOT EXPIRADO*\n\nExpirou em ${painel6.textoVencimento?.() || '-'}.` }); } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    const adminCfg = adminStore.getConfig();
    if (adminCfg?.loja?.manutencao) {
      try { await sock.sendMessage(jid, { text: adminCfg.loja.mensagemManutencao || '🛠️ Em manutenção.' }); } catch (_) {}
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) {
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);
    }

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

    const flowPayload = extrairRespostaFlow(msg);
    if (flowPayload) {
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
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
      salvarUsuarios();
      try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}
      return;
    }

    await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
    salvarUsuarios();
    try { await sock.sendPresenceUpdate('paused', jid); } catch (_) {}

  } catch (error) {
    console.error('[PROCESSAR MENSAGEM] Erro:', error);
    try { painel6?.logar?.('erro', error.message); } catch (_) {}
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
// BAILEYS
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
      try { painel6?.logar?.('conexao', `Desconectado (${statusCode || '?'})`); } catch (_) {}
      if (shouldReconnect) setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
    } else if (connection === 'open') {
      console.log(`✅ [CONEXÃO] Conectado como ${sock.user?.name || 'Bot'}`);
      try { painel6?.logar?.('conexao', `Conectado como ${sock.user?.name || 'Bot'}`); } catch (_) {}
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

// ============================================================================
// TELEGRAM
// ============================================================================
const httpsAgentIPv4 = new https.Agent({ family: 4, keepAlive: true, keepAliveMsecs: 10000 });

function isAdminTelegram(ctx) {
  const id = String(ctx.from?.id || '');
  if (!id) return false;
  return adminStore.isAdminTelegram(id) || (OWNER_TELEGRAM_ID && id === String(OWNER_TELEGRAM_ID));
}

async function gerarCodigoPareamento(ctx, numero) {
  try {
    if (!sockGlobal) return ctx.reply('⏳ Socket ainda não pronto.');
    if (sockGlobal.authState?.creds?.registered) return ctx.reply('✅ Já pareado.');
    const numeroLimpo = String(numero).replace(/\D/g, '');
    if (numeroLimpo.length < 10 || numeroLimpo.length > 15) return ctx.reply('❌ Número inválido.');
    await ctx.reply(`⏳ Gerando código para ${numeroLimpo}...`);
    const code = await sockGlobal.requestPairingCode(numeroLimpo);
    await ctx.reply(`🔑 *Código:*\n\n\`${code}\`\n\nWhatsApp → Dispositivos Conectados → Conectar com número de telefone.`, { parse_mode: 'Markdown' });
  } catch (err) {
    await ctx.reply(`❌ Erro: ${err.message}`);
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

// Parser flexível para /addsaldo (junta número quebrado em linhas)
function parseNumeroValor(rawText, cmd) {
  const raw = String(rawText || '').replace(new RegExp(`^\\/${cmd}\\b`, 'i'), '').trim();
  const tokens = raw.split(/[\s\n\r]+/).filter(Boolean);
  if (!tokens.length) return { numero: null, valor: null };

  let numero = tokens[0].replace(/\D/g, '');
  let i = 1;

  // Junta dígitos quebrados (ex: 55449956422 + 7 -> 554499564227)
  while (i < tokens.length - 1 && /^\d+$/.test(tokens[i]) && numero.length < 12) {
    const prox = tokens[i];
    if (numero.length + prox.length <= 13) {
      numero += prox;
      i++;
    } else break;
  }

  const valorTxt = tokens.slice(i).join(' ').trim().replace(',', '.');
  const valorNum = parseFloat(valorTxt);
  if (isNaN(valorNum) || valorNum <= 0) return { numero, valor: null };
  return { numero, valor: Math.round(valorNum * 100) };
}

function registrarHandlersTelegram(bot) {
  bot.start((ctx) => {
    if (!isAdminTelegram(ctx)) {
      return ctx.reply(
        `🤖 *Doguinha Store Bot*\n\nVocê não é administrador. Use /myid para descobrir seu ID.`,
        { parse_mode: 'Markdown' }
      );
    }

    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('📊 Abrir Painel Admin', 'admin:home')],
    ]);

    ctx.reply(
      `🤖 *Doguinha Store Bot — Admin*\n\n` +
      `Use o botão abaixo ou os comandos:\n` +
      `• \`/admin\` — abrir painel\n` +
      `• \`/pair 554499564227\` — parear WhatsApp\n` +
      `• \`/addsaldo 554499564227 50\` — adicionar saldo\n` +
      `• \`/setsaldo 554499564227 100\` — definir saldo\n` +
      `• \`/listusers\` — listar usuários\n` +
      `• \`/listchannels\` — descobrir JIDs\n` +
      `• \`/status\` — status\n` +
      `• \`/ping\` — ping rápido\n` +
      `• \`/myid\` — seu Telegram ID`,
      { parse_mode: 'Markdown', ...kb }
    );
  });

  bot.hears(/^\/?pair\s+(\d{10,15})$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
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
    if (!produto) return ctx.reply(`❌ Produto não encontrado. IDs: ${flow3.PREMIUM_CONFIG.PRODUTOS.map(p => p.id).join(', ')}`);
    produto.link = url;
    if (typeof flow3.salvarLinksProdutos === 'function') flow3.salvarLinksProdutos();
    await ctx.reply(`✅ Link de *${produto.nome}*:\n${url}`, { parse_mode: 'Markdown' });
  });

  // /addsaldo flexível
  bot.hears(/^\/addsaldo\b/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const { numero, valor } = parseNumeroValor(ctx.message.text, 'addsaldo');
    if (!numero || numero.length < 10) return ctx.reply('❌ Número inválido. Ex: `/addsaldo 554499564227 50`', { parse_mode: 'Markdown' });
    if (!valor) return ctx.reply('❌ Valor inválido. Ex: `/addsaldo 554499564227 50`', { parse_mode: 'Markdown' });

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
            body: `💰 *SALDO ADICIONADO!*\n\nVocê recebeu R$ ${(valor / 100).toFixed(2).replace('.', ',')} de saldo.\n💳 Saldo atual: R$ ${(usuario.saldo / 100).toFixed(2).replace('.', ',')}`,
            footer: CONFIG.LOJA_NOME,
            nativeFlow: { buttons: [btnReply('🏠 Menu Principal', 'menu_principal')] },
          },
        });
      }
    } catch (_) {}
  });

  // /setsaldo flexível
  bot.hears(/^\/setsaldo\b/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    const { numero, valor } = parseNumeroValor(ctx.message.text, 'setsaldo');
    if (!numero || numero.length < 10) return ctx.reply('❌ Número inválido.');
    if (valor === null || valor < 0) return ctx.reply('❌ Valor inválido.');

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
      if (Array.isArray(existente.compras)) usuario.compras = [...(usuario.compras || []), ...existente.compras];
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
    await ctx.reply(`✅ Vínculo realizado!\n\n🆔 \`${idLimpo}\`\n📱 ${numero}\n👛 R$ ${((usuario.saldo || 0) / 100).toFixed(2).replace('.', ',')}`, { parse_mode: 'Markdown' });
  });

  bot.command('listusers', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (usuarios.size === 0) return ctx.reply('Nenhum usuário ainda.');
    const linhas = [];
    let i = 1;
    for (const [jid, u] of usuarios.entries()) {
      const ids = u.identidades ? Array.from(u.identidades).join(', ') : jid;
      linhas.push(
        `${i}. *${u.nome || 'Usuário'}*\n📱 ${u.numero || '-'}\n💬 \`${u.chatJid || '-'}\`\n🔗 \`${String(ids).slice(0, 70)}\`\n💰 R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')}\n💎 R$ ${((u.bonus || 0) / 100).toFixed(2).replace('.', ',')}\n🚫 ${u.banned ? 'Banido' : 'Ativo'} • ✅ ${u.verificado ? 'Verif.' : 'Não'}`
      );
      i++;
    }
    await ctx.reply(linhas.slice(0, 25).join('\n\n').slice(0, 4000), { parse_mode: 'Markdown' });
  });

  bot.command('listchannels', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp não conectado.');
    try {
      const linhas = [];
      if (typeof sockGlobal.newsletterSubscribed === 'function') {
        try {
          const canais = await sockGlobal.newsletterSubscribed();
          if (Array.isArray(canais) && canais.length) {
            linhas.push('📢 *Canais:*');
            canais.slice(0, 10).forEach(c => linhas.push(`• ${c.name || 'Sem nome'} — \`${c.id}\``));
          }
        } catch (_) {}
      }
      try {
        const grupos = await sockGlobal.groupFetchAllParticipating();
        if (Object.keys(grupos).length) {
          linhas.push('\n👥 *Grupos:*');
          Object.entries(grupos).slice(0, 10).forEach(([jid, m]) => linhas.push(`• ${m.subject || 'Sem nome'} — \`${jid}\``));
        }
      } catch (_) {}
      await ctx.reply(linhas.length ? linhas.join('\n') : 'Nenhum canal/grupo encontrado.', { parse_mode: 'Markdown' });
    } catch (e) { await ctx.reply(`❌ Erro: ${e.message}`); }
  });

  bot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp não conectado.');
    try {
      const link = ctx.match[1].trim();
      const jid = await resolverJidGrupo(sockGlobal, link);
      CONFIG.GRUPO_LINK = link;
      CONFIG.GRUPO_JID = jid;
      adminStore.setConfigPath('GRUPO_LINK', link);
      adminStore.setConfigPath('GRUPO_JID', jid);
      salvarConfigLinks();
      await ctx.reply(`✅ Grupo configurado!\n\`${jid}\``, { parse_mode: 'Markdown' });
    } catch (e) { await ctx.reply(`❌ ${e.message}`); }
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

  bot.command('links', async (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    await ctx.reply(
      `🔗 *LINKS*\n\n📢 Canal: ${CONFIG.CANAL_LINK || '-'}\n\`${CONFIG.CANAL_JID || '-'}\` (${CONFIG.CANAL_MODO})\n\n👥 Grupo: ${CONFIG.GRUPO_LINK || '-'}\n\`${CONFIG.GRUPO_JID || '-'}\`\n\n📦 Flow: \`${CONFIG.FLOW_AVISO_ID || '-'}\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('myid', (ctx) => {
    ctx.reply(`Seu Telegram ID: \`${ctx.from.id}\``, { parse_mode: 'Markdown' });
  });

  bot.command('status', (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    ctx.reply(
      `📊 *Status*\n\nWhatsApp: ${sockGlobal?.user ? '✅' : '❌'}\nPareado: ${sockGlobal?.authState?.creds?.registered ? '✅' : '❌'}\nUsuários: ${usuarios.size}\nCanal: \`${CONFIG.CANAL_JID || '-'}\`\nGrupo: \`${CONFIG.GRUPO_JID || '-'}\`\nManutenção: ${adminStore.getConfig()?.loja?.manutencao ? '🔴 ON' : '🟢 OFF'}`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('ping', (ctx) => {
    if (!isAdminTelegram(ctx)) return ctx.reply('⛔');
    ctx.reply(`🏓 Pong! Uptime: ${Math.floor(process.uptime())}s`);
  });
}

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN) { console.warn('[TELEGRAM] TOKEN ausente'); return; }
  if (tgBotIniciando) return;
  tgBotIniciando = true;

  try {
    const bot = new Telegraf(TELEGRAM_TOKEN, { telegram: { agent: httpsAgentIPv4 } });

    registrarHandlersTelegram(bot);

    const helpersAdmin = {
      OWNER_TELEGRAM_ID,
      OWNER_WHATSAPP_NUMBER,
      getSock: () => sockGlobal,
      getTgBot: () => tgBot,
      getUsuarios: () => usuarios,
      getUsuariosPorNumero: () => usuariosPorNumero,
      salvarUsuarios,
      reiniciarBot: () => { console.log('[ADMIN] Reiniciando...'); setTimeout(() => process.exit(0), 500); },
    };

    const registrarPainel = (nome, mod) => {
      if (!mod || typeof mod.registrar !== 'function') {
        console.warn(`[PAINEL] ${nome} ausente — pulando.`);
        return;
      }
      try {
        mod.registrar(bot, helpersAdmin);
        console.log(`[PAINEL] ${nome} registrado ✅`);
      } catch (e) {
        console.error(`[PAINEL] Erro em ${nome}:`, e.message);
      }
    };

    registrarPainel('painel1', painel1);
    registrarPainel('painel2', painel2);
    registrarPainel('painel3', painel3);
    registrarPainel('painel4', painel4);
    registrarPainel('painel5', painel5);
    registrarPainel('painel6', painel6);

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
      console.warn('[TELEGRAM] getMe falhou:', err?.message || err);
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
// HTTP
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
        manutencao: adminStore.getConfig()?.loja?.manutencao || false,
        timestamp: new Date().toISOString(),
      }));
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });
  server.listen(PORT, '0.0.0.0', () => console.log(`🌐 [HTTP] Porta ${PORT}`));
  return server;
}

// ============================================================================
// BOOT
// ============================================================================
async function boot() {
  console.log('🚀 [BOOT] Iniciando Doguinha Store Bot...');
  console.log(`   • AUTH_FOLDER: ${AUTH_FOLDER}`);
  console.log(`   • TELEGRAM_TOKEN: ${TELEGRAM_TOKEN ? 'ok ✅' : 'ausente ❌'}`);
  console.log(`   • OWNER_TELEGRAM_ID: ${OWNER_TELEGRAM_ID || 'ausente ❌'}`);

  carregarUsuarios();
  carregarConfigLinks();

  try { painel2?.aplicarProdutosNoFlow3?.(); } catch (_) {}
  try { painel3?.sincronizarComFluxos?.(); } catch (_) {}
  try { painel4?.sincronizarComFluxos?.(); } catch (_) {}

  iniciarServidorHttp();

  iniciarBot().catch((err) => {
    console.error('[BOOT] Erro WhatsApp:', err);
    setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
  });

  iniciarTelegramBot().catch((err) => {
    console.error('[BOOT] Erro Telegram:', err?.message || err);
  });

  setTimeout(() => {
    try { painel5?.iniciarScheduler?.(); } catch (_) {}
    try { painel6?.iniciarRotinas?.(); } catch (_) {}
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
          `✅ *Bot conectado!*\n\nUse /admin ou toque no botão para abrir o painel.`,
          { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('📊 Abrir Painel Admin', 'admin:home')]]) }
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
// EXPORTS (mutando o objeto para não quebrar referências circulares)
// ============================================================================
Object.assign(module.exports, {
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
});
