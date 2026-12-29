// membro_flow_1.js
// ============================================================================
// FLUXO 1 - PONTO DE ENTRADA PRINCIPAL DO BOT (COMPLETO E ATUALIZADO)
// ============================================================================
// • Verificação Canal/Grupo com suporte a LID/PN e fallback de canal
// • Botões na mensagem de "não inscrito" para tentar novamente
// • Roteamento para fluxos 2-6
// • Pairing Code via Telegram
// • /setcanal, /setcanaljid, /setgrupo, /setgrupojid, /diag, /canalmodo
// • Servidor HTTP /health (Render)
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

// ---------- IMPORTAÇÃO DOS FLUXOS ----------
const flow2 = require('./membro_flow_2'); // Adicionar Saldo / PIX
const flow3 = require('./membro_flow_3'); // Assinaturas Premium
const flow4 = require('./membro_flow_4'); // Minha Conta / Compras / Bônus
const flow5 = require('./membro_flow_5'); // Associados / Suporte
const flow6 = require('./membro_flow_6'); // Aviso Estoque / Segurança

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

// ============================================================================
// CONFIGURAÇÕES GLOBAIS
// ============================================================================
const CONFIG = {
  // JIDs (resolvidos via /setgrupo, /setcanal ou /setcanaljid)
  CANAL_JID: process.env.CANAL_JID || '',
  GRUPO_JID: process.env.GRUPO_JID || '',

  // Links (configurados via Telegram)
  CANAL_LINK: process.env.CANAL_LINK || '',
  GRUPO_LINK: process.env.GRUPO_LINK || '',

  // Modo de verificação do canal:
  // 'auto'     = tenta newsletterFollowers; se API falhar/sem suporte, usa fallback do bot inscrito
  // 'strict'   = exige que newsletterFollowers confirme o usuário
  // 'liberado' = considera canal sempre OK (só valida grupo)
  CANAL_MODO: process.env.CANAL_MODO || 'auto',

  // Identidade da loja
  LOJA_NOME: 'DOGUINHA STORE',

  // Reconexão
  RECONNECT_DELAY_MS: 5000,

  // Participação: intervalo de re-verificação (5 min)
  PARTICIPACAO_CHECK_MS: 5 * 60 * 1000,

  // ========== MENSAGENS EDITÁVEIS ==========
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

  MSG_ERRO_GENERICO:
    `⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.`,

  MSG_LINKS_NAO_CONFIGURADOS:
    `⚠️ O administrador ainda não configurou o Canal e o Grupo. Tente novamente mais tarde.`,

  BOTOES_MENU: [
    { text: '💸 Adicionar Saldo',     id: 'menu_adicionar_saldo' },
    { text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
    { text: '📋 Minha Conta',         id: 'menu_minha_conta' },
    { text: '🤝 Área de Associados',  id: 'menu_associados' },
    { text: '🆘 Contato de Suporte',  id: 'menu_suporte' },
    { text: '📦 Aviso de Estoque',    id: 'menu_aviso_estoque' },
  ],
};

// ============================================================================
// PERSISTÊNCIA DOS LINKS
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
      console.log('[CONFIG] Links carregados:', {
        canal: CONFIG.CANAL_LINK || CONFIG.CANAL_JID || '(vazio)',
        grupo: CONFIG.GRUPO_LINK || CONFIG.GRUPO_JID || '(vazio)',
        canalModo: CONFIG.CANAL_MODO,
      });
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
// ESTADO EM MEMÓRIA
// ============================================================================
const usuarios = new Map(); // userJid -> dados
const usuariosPorNumero = new Map(); // dígitos -> userJid (para LID/PN)

let sockGlobal = null;
let tgBot = null;

// ============================================================================
// UTILITÁRIOS
// ============================================================================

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

/**
 * Extrai TODAS as identidades possíveis do usuário (remoteJid, remoteJidAlt, senderPn, dígitos).
 * Resolve o problema de LID vs PN no Baileys 7.x.
 */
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
// RESOLUÇÃO DE JIDs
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

  // Tentativa 1: newsletterMetadata com o código
  if (typeof sock.newsletterMetadata === 'function') {
    try {
      const meta = await sock.newsletterMetadata('invite', codigo);
      if (meta?.id) return meta.id;
    } catch (_) {}

    // Tentativa 2: newsletterMetadata com link completo
    try {
      const meta = await sock.newsletterMetadata('invite', link);
      if (meta?.id) return meta.id;
    } catch (_) {}

    // Tentativa 3: procurar entre canais inscritos pelo bot
    try {
      const inscritos = await sock.newsletterSubscribed();
      for (const c of (inscritos || [])) {
        if (!c?.id) continue;
        try {
          const meta = await sock.newsletterMetadata('jid', c.id);
          const invite = meta?.preview?.invite || meta?.invite || meta?.inviteCode || meta?.thread_metadata?.invite;
          if (invite && invite.includes(codigo)) return c.id;
        } catch (_) {}
      }
    } catch (_) {}
  }

  throw new Error(
    'Não foi possível resolver o JID do canal a partir do link.\n' +
    'Use /setcanaljid <JID> (ex: 1203630xxxx@newsletter).\n' +
    'Dica: o bot precisa estar seguindo o canal para facilitar.'
  );
}

// ============================================================================
// VERIFICAÇÃO DE PARTICIPAÇÃO
// ============================================================================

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
  const candidatos = [
    participante?.id,
    participante?.phoneNumber,
    participante?.lid,
    participante?.jid,
  ].filter(Boolean);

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
    typeof identidades === 'string'
      ? { ids: [identidades], numeros: [] }
      : identidades
  );

  const debug = {};
  let noGrupo = false;
  let noCanal = false;

  // ---------- 1. GRUPO ----------
  if (CONFIG.GRUPO_JID) {
    try {
      const grupos = await sock.groupFetchAllParticipating();
      const chaves = Object.keys(grupos || {});
      debug.totalGruposBot = chaves.length;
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
    } catch (e) {
      debug.erroGrupo = e.message;
    }
  } else {
    debug.erroGrupo = 'GRUPO_JID não configurado.';
  }

  // ---------- 2. CANAL ----------
  if (CONFIG.CANAL_MODO === 'liberado') {
    noCanal = true;
    debug.canalCheck = 'modo_liberado';
  } else if (CONFIG.CANAL_JID) {
    try {
      let followersList = null;

      if (typeof sock.newsletterFollowers === 'function') {
        try {
          const res = await sock.newsletterFollowers(CONFIG.CANAL_JID);
          followersList = res?.followers || res || [];
          debug.canalFollowersCount = Array.isArray(followersList) ? followersList.length : 0;
        } catch (e) {
          debug.erroFollowers = e.message;
        }
      } else {
        debug.erroFollowers = 'newsletterFollowers indisponível';
      }

      // Se temos lista real de seguidores, tenta casar
      if (Array.isArray(followersList) && followersList.length > 0) {
        noCanal = followersList.some(f => {
          const cand = [
            f?.jid, f?.id, f?.phoneNumber, f?.lid,
          ].filter(Boolean);
          if (cand.length === 0) return false;
          for (const c of cand) {
            try {
              const norm = jidNormalizedUser(c);
              if (alvo.ids.has(norm)) return true;
            } catch (_) {}
            const parte = (String(c).split('@')[0] || '').split(':')[0];
            if (/^\d{8,15}$/.test(parte) && alvo.nums.has(parte)) return true;
          }
          return false;
        });
        debug.canalCheck = 'newsletterFollowers';
      }

      // Fallback conforme o modo
      if (!noCanal && CONFIG.CANAL_MODO === 'auto') {
        try {
          const canaisBot = await sock.newsletterSubscribed();
          const botNoCanal = (canaisBot || []).some(c => c.id === CONFIG.CANAL_JID);
          if (botNoCanal) {
            noCanal = true;
            debug.canalCheck = 'fallback_bot_inscrito_auto';
            debug.aviso =
              'API newsletterFollowers não retornou seguidores; ' +
              'fallback auto aprovou o canal porque o bot está inscrito. ' +
              'Use /canalmodo strict para exigir verificação real.';
          } else {
            debug.erroCanal =
              'Bot não está inscrito no canal configurado e newsletterFollowers não confirmou.';
          }
        } catch (e) {
          debug.erroCanalFallback = e.message;
        }
      }

      if (!noCanal && CONFIG.CANAL_MODO === 'strict') {
        debug.canalModo = 'strict';
        if (!debug.erroCanal) {
          debug.erroCanal = 'Modo strict: usuário não encontrado em newsletterFollowers.';
        }
      }
    } catch (e) {
      debug.erroCanal = e.message;
    }
  } else {
    debug.erroCanal = 'CANAL_JID não configurado.';
  }

  return { noCanal, noGrupo, debug };
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

function montarBotoesAcesso() {
  const botoes = [];
  if (CONFIG.CANAL_LINK) {
    botoes.push({ type: 'cta_url', text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK });
  }
  if (CONFIG.GRUPO_LINK) {
    botoes.push({ type: 'cta_url', text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK });
  }
  botoes.push({
    type: 'quick_reply',
    text: '✅ Verificar Participação',
    id: 'verificar_participacao',
  });
  return botoes;
}

async function enviarAcessoRestrito(sock, jid) {
  if (!CONFIG.CANAL_LINK || !CONFIG.GRUPO_LINK) {
    // Ainda assim permite verificar se os JIDs existirem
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

// ============================================================================
// ROTEADOR PRINCIPAL
// ============================================================================

async function rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msgKey, usuario) {
  // ---------- Verificar Participação ----------
  if (buttonId === 'verificar_participacao') {
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sock, identidades);
    console.log('[PARTICIPAÇÃO]', {
      userJid,
      numeros: identidades.numeros,
      noCanal,
      noGrupo,
      debug,
    });

    if (noCanal && noGrupo) {
      usuario.verificado = true;
      flow6.participacaoEstado.set(userJid, {
        verificado: true,
        ultimaVerificacao: Date.now(),
      });
      await enviarMenuPrincipal(sock, jid, usuario);
    } else {
      await enviarNaoInscrito(sock, jid, {
        canal: !noCanal,
        grupo: !noGrupo,
      });

      // Opcional: avisar dono no Telegram sobre falha (para facilitar /diag)
      if (tgBot && OWNER_TELEGRAM_ID) {
        tgBot.telegram
          .sendMessage(
            OWNER_TELEGRAM_ID,
            `🔎 *Verificação falhou*\n` +
            `Usuário: ${usuario.numero}\n` +
            `Canal OK: ${noCanal ? '✅' : '❌'}\n` +
            `Grupo OK: ${noGrupo ? '✅' : '❌'}\n\n` +
            `Debug:\n\`${JSON.stringify(debug, null, 2).slice(0, 3500)}\``,
            { parse_mode: 'Markdown' }
          )
          .catch(() => {});
      }
    }
    return;
  }

  // ---------- Menu Principal ----------
  if (buttonId === 'menu_principal') {
    await enviarMenuPrincipal(sock, jid, usuario);
    return;
  }

  // ---------- Fluxo 2: PIX / Adicionar Saldo ----------
  if (
    buttonId === 'menu_adicionar_saldo' ||
    (buttonId && buttonId.startsWith('pix_')) ||
    buttonId === 'menu_pix'
  ) {
    await flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey);
    return;
  }
  if (!buttonId && texto && flow2.estadosUsuario?.get?.(userJid)?.aguardandoValor) {
    await flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, null, texto, msgKey);
    return;
  }

  // ---------- Fluxo 3: Assinaturas Premium ----------
  if (
    buttonId === 'menu_assinaturas' ||
    (buttonId && buttonId.startsWith('premium_'))
  ) {
    await flow3.processarFluxoPremium(sock, jid, userJid, buttonId, texto, usuario);
    return;
  }
  if (
    !buttonId && texto &&
    flow3.estadosPremium?.get?.(userJid)?.aguardandoCodigo &&
    /^\d{6}$/.test(texto.trim())
  ) {
    await flow3.processarFluxoPremium(sock, jid, userJid, null, texto, usuario);
    return;
  }

  // ---------- Fluxo 4: Minha Conta / Compras / Bônus ----------
  if (
    buttonId === 'menu_minha_conta' ||
    (buttonId && buttonId.startsWith('conta_'))
  ) {
    await flow4.processarFluxoConta(sock, jid, userJid, buttonId, texto, usuario);
    return;
  }
  if (!buttonId && texto && flow4.estadosBonus?.get?.(userJid)?.aguardandoValorBonus) {
    await flow4.processarFluxoConta(sock, jid, userJid, null, texto, usuario);
    return;
  }

  // ---------- Fluxo 5: Associados / Suporte ----------
  if (
    buttonId === 'menu_associados' ||
    buttonId === 'menu_suporte' ||
    (buttonId && buttonId.startsWith('associados_'))
  ) {
    await flow5.processarFluxoAssociados(sock, jid, userJid, buttonId, texto, usuario);
    return;
  }

  // ---------- Fluxo 6: Aviso de Estoque / Segurança ----------
  if (
    buttonId === 'menu_aviso_estoque' ||
    (buttonId && buttonId.startsWith('aviso_'))
  ) {
    await flow6.processarFluxoSeguranca(sock, jid, userJid, buttonId, texto, usuario);
    return;
  }

  // ---------- Fallbacks ----------
  if (!buttonId && texto) {
    await enviarMenuPrincipal(sock, jid, usuario);
    return;
  }
  if (buttonId) {
    await sock.sendMessage(jid, {
      text: '⚠️ Opção não reconhecida. Retornando ao menu...',
    });
    await enviarMenuPrincipal(sock, jid, usuario);
  }
}

// ============================================================================
// HANDLER DE MENSAGENS DO WHATSAPP
// ============================================================================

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

    // Registra todas as identidades no usuário (para buscas futuras)
    for (const id of identidades.ids) usuario.identidades.add(id);
    for (const n of identidades.numeros) usuariosPorNumero.set(n, userJid);

    // ---- 1. RATE LIMIT ----
    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) {
      await flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);
      return;
    }

    // ---- 2. Verificação contínua ----
    if (usuario.verificado) {
      const estadoPart = flow6.participacaoEstado.get(userJid);
      const agora = Date.now();
      if (!estadoPart || agora - estadoPart.ultimaVerificacao > CONFIG.PARTICIPACAO_CHECK_MS) {
        const { noCanal, noGrupo } = await verificarParticipacao(sock, identidades);
        const ok = noCanal && noGrupo;
        flow6.participacaoEstado.set(userJid, {
          verificado: ok,
          ultimaVerificacao: agora,
        });
        if (!ok) {
          usuario.verificado = false;
          await flow6.revogarAcesso(sock, jid, userJid);
          return;
        }
      }
    }

    // ---- 3. Extrair botão e texto ----
    const buttonId = extrairButtonId(msg);
    const texto = extrairTexto(msg);

    // ---- 4. Se não verificado ----
    if (!usuario.verificado) {
      if (buttonId === 'verificar_participacao') {
        await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
      } else {
        await enviarAcessoRestrito(sock, jid);
      }
      return;
    }

    // ---- 5. Rotear ----
    await rotearMensagem(sock, jid, userJid, identidades, buttonId, texto, msg.key, usuario);
  } catch (error) {
    console.error('[PROCESSAR MENSAGEM] Erro:', error);
    try {
      const jid = msg?.key?.remoteJid;
      if (jid) await sock.sendMessage(jid, { text: CONFIG.MSG_ERRO_GENERICO });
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

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log(`[CONEXÃO] Fechada. Código: ${statusCode}. Reconectar: ${shouldReconnect}`);
      if (shouldReconnect) {
        setTimeout(() => iniciarBot(), CONFIG.RECONNECT_DELAY_MS);
      }
    } else if (connection === 'open') {
      console.log(`✅ [CONEXÃO] Bot conectado como ${sock.user?.name || 'Bot'} (${sock.user?.id || '?'})`);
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

async function gerarCodigoPareamento(ctx, numero) {
  try {
    if (!sockGlobal) {
      return ctx.reply('⏳ O socket do WhatsApp ainda não está pronto. Tente novamente em alguns segundos.');
    }
    if (sockGlobal.authState?.creds?.registered) {
      return ctx.reply('✅ Este WhatsApp já está pareado. Não é necessário gerar novo código.');
    }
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

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN) {
    console.warn('[TELEGRAM] TELEGRAM_TOKEN não definido.');
    return;
  }

  tgBot = new Telegraf(TELEGRAM_TOKEN);

  const isOwner = (ctx) =>
    !OWNER_TELEGRAM_ID || String(ctx.from.id) === String(OWNER_TELEGRAM_ID);

  tgBot.start((ctx) => {
    ctx.reply(
      `🤖 *Doguinha Store Bot*\n\n` +
      `📌 *Comandos:*\n` +
      `• \`/pair 554499564227\` — parear WhatsApp\n` +
      `• \`/setgrupo <link>\` — configurar grupo pelo link\n` +
      `• \`/setgrupojid <jid@g.us>\` — configurar grupo pelo JID\n` +
      `• \`/setcanal <link>\` — configurar canal pelo link\n` +
      `• \`/setcanaljid <jid@newsletter>\` — configurar canal pelo JID\n` +
      `• \`/canalmodo auto|strict|liberado\` — modo de verificação do canal\n` +
      `• \`/links\` — ver links/JIDs configurados\n` +
      `• \`/diag 554499564227\` — diagnosticar verificação do usuário\n` +
      `• \`/preview\` — enviar preview no seu WhatsApp\n` +
      `• \`/status\` — status da conexão\n` +
      `• \`/myid\` — seu Telegram ID\n\n` +
      `⚠️ *Importante:* o número do bot precisa estar DENTRO do Grupo e SEGUINDO o Canal.`,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.hears(/^\/?pair\s*(\d{10,15})$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  tgBot.hears(/^(\d{10,15})$/, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  tgBot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const link = ctx.match[1].trim();
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      await ctx.reply('⏳ Resolvendo link do grupo...');
      const jid = await resolverJidGrupo(sockGlobal, link);
      CONFIG.GRUPO_LINK = link;
      CONFIG.GRUPO_JID = jid;
      salvarConfigLinks();
      await ctx.reply(`✅ *Grupo configurado!*\n\n🔗 ${link}\n🆔 \`${jid}\``, { parse_mode: 'Markdown' });
    } catch (err) {
      await ctx.reply(`❌ Erro ao configurar grupo: ${err.message}`);
    }
  });

  tgBot.hears(/^\/setgrupojid\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const jid = ctx.match[1].trim();
    if (!jid.endsWith('@g.us')) return ctx.reply('❌ JID de grupo inválido. Deve terminar com @g.us');
    CONFIG.GRUPO_JID = jid;
    salvarConfigLinks();
    await ctx.reply(`✅ Grupo configurado pelo JID:\n\`${jid}\``, { parse_mode: 'Markdown' });
  });

  tgBot.hears(/^\/setcanal\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const link = ctx.match[1].trim();
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      await ctx.reply('⏳ Resolvendo link do canal...');
      const jid = await resolverJidCanal(sockGlobal, link);
      CONFIG.CANAL_LINK = link;
      CONFIG.CANAL_JID = jid;
      salvarConfigLinks();
      await ctx.reply(`✅ *Canal configurado!*\n\n🔗 ${link}\n🆔 \`${jid}\``, { parse_mode: 'Markdown' });
    } catch (err) {
      await ctx.reply(
        `❌ ${err.message}\n\n` +
        `Se o bot já segue o canal, você pode pegar o JID nos logs ou usar /setcanaljid.\n` +
        `Também é possível ver os canais que o bot segue enviando /canaisbot.`
      );
    }
  });

  tgBot.hears(/^\/setcanaljid\s+(.+)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    const jid = ctx.match[1].trim();
    if (!jid.endsWith('@newsletter')) return ctx.reply('❌ JID inválido. Deve terminar com @newsletter');
    CONFIG.CANAL_JID = jid;
    salvarConfigLinks();
    await ctx.reply(`✅ Canal configurado pelo JID:\n\`${jid}\``, { parse_mode: 'Markdown' });
  });

  tgBot.command('canaisbot', async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      const lista = await sockGlobal.newsletterSubscribed();
      if (!lista || lista.length === 0) return ctx.reply('Nenhum canal seguido pelo bot.');
      const txt = lista.map((c, i) =>
        `${i + 1}. *${c.name || 'Sem nome'}*\n🆔 \`${c.id}\``
      ).join('\n\n');
      await ctx.reply(`📢 *Canais seguidos pelo bot:*\n\n${txt}`, { parse_mode: 'Markdown' });
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  tgBot.hears(/^\/canalmodo\s+(auto|strict|liberado)$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    CONFIG.CANAL_MODO = ctx.match[1].toLowerCase();
    salvarConfigLinks();
    await ctx.reply(`✅ Modo de verificação do canal: *${CONFIG.CANAL_MODO}*`, { parse_mode: 'Markdown' });
  });

  tgBot.command('links', async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    await ctx.reply(
      `🔗 *LINKS CONFIGURADOS*\n\n` +
      `📢 *Canal:*\n${CONFIG.CANAL_LINK || '(sem link)'}\n\`${CONFIG.CANAL_JID || '(sem JID)'}\`\nModo: \`${CONFIG.CANAL_MODO}\`\n\n` +
      `👥 *Grupo:*\n${CONFIG.GRUPO_LINK || '(sem link)'}\n\`${CONFIG.GRUPO_JID || '(sem JID)'}\``,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.hears(/^\/diag\s+(\d{10,15})$/i, async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    const numero = ctx.match[1].replace(/\D/g, '');
    const jidPn = `${numero}@s.whatsapp.net`;
    const userJidSalvo = usuariosPorNumero.get(numero);
    const identidades = {
      ids: [jidPn, userJidSalvo].filter(Boolean),
      numeros: [numero],
    };
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sockGlobal, identidades);
    await ctx.reply(
      `🔎 *Diagnóstico para ${numero}*\n\n` +
      `Canal OK: ${noCanal ? '✅' : '❌'}\n` +
      `Grupo OK: ${noGrupo ? '✅' : '❌'}\n\n` +
      `\`\`\`json\n${JSON.stringify(debug, null, 2).slice(0, 3800)}\n\`\`\``,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.command('preview', async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
    if (!OWNER_WHATSAPP_NUMBER) return ctx.reply('❌ Configure OWNER_WHATSAPP_NUMBER no Render.');
    if (!sockGlobal?.user) return ctx.reply('❌ WhatsApp ainda não conectado.');
    try {
      const jidDono = `${OWNER_WHATSAPP_NUMBER.replace(/\D/g, '')}@s.whatsapp.net`;
      await enviarAcessoRestrito(sockGlobal, jidDono);
      await ctx.reply('✅ Preview enviado no seu WhatsApp!');
    } catch (err) {
      await ctx.reply(`❌ Erro: ${err.message}`);
    }
  });

  tgBot.command('myid', (ctx) => {
    ctx.reply(`Seu Telegram ID: \`${ctx.from.id}\``, { parse_mode: 'Markdown' });
  });

  tgBot.command('status', (ctx) => {
    if (!isOwner(ctx)) return ctx.reply('⛔ Apenas o dono.');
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
      `• Canal modo: \`${CONFIG.CANAL_MODO}\``,
      { parse_mode: 'Markdown' }
    );
  });

  tgBot.command('pair', (ctx) => {
    ctx.reply('Use: `/pair 554499564227`', { parse_mode: 'Markdown' });
  });

  tgBot.launch();
  console.log('[TELEGRAM] Bot do Telegram iniciado.');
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
        timestamp: new Date().toISOString(),
      }));
      return;
    }
    res.writeHead(404);
    res.end('Not Found');
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🌐 [HTTP] Servidor rodando na porta ${PORT}`);
  });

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

  carregarConfigLinks();
  iniciarServidorHttp();
  await iniciarTelegramBot();
  await iniciarBot();

  if (USE_PAIRING_CODE && OWNER_TELEGRAM_ID && tgBot) {
    setTimeout(async () => {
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
            `✅ *Bot iniciado e conectado.*\n\nUse /links para ver a configuração atual.`,
            { parse_mode: 'Markdown' }
          );
        }
      } catch (_) {}
    }, 3000);
  }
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
  carregarConfigLinks,
  salvarConfigLinks,
  obterUsuario,
  extrairButtonId,
  extrairTexto,
  extrairIdentidadesMensagem,
  gerarCodigoPareamento,
  CONFIG,
  usuarios,
  getSock: () => sockGlobal,
  getTgBot: () => tgBot,
};
