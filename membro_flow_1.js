// membro_flow_1.js
// ============================================================================
// FLUXO 1 - PONTO DE ENTRADA PRINCIPAL DO BOT
// ============================================================================
// • Verificação Canal/Grupo + Menu Principal
// • Roteamento para fluxos 2-6
// • Pairing Code via Telegram
// • /setcanal e /setgrupo (você cola o link, o bot resolve o JID)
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

// Arquivo onde os links (canal/grupo) são salvos
const CONFIG_FILE = path.join(AUTH_FOLDER, 'config_links.json');

// ============================================================================
// CONFIGURAÇÕES GLOBAIS
// ============================================================================
const CONFIG = {
  // -------- JIDs do Canal e Grupo (serão resolvidos via /setcanal e /setgrupo) --------
  CANAL_JID: process.env.CANAL_JID || '',
  GRUPO_JID: process.env.GRUPO_JID || '',

  // -------- Links (serão configurados via Telegram) --------
  CANAL_LINK: process.env.CANAL_LINK || '',
  GRUPO_LINK: process.env.GRUPO_LINK || '',

  // -------- Identidade da loja --------
  LOJA_NOME: 'DOGUINHA STORE',

  // -------- Reconexão --------
  RECONNECT_DELAY_MS: 5000,

  // -------- Participação: intervalo de re-verificação (5 min) --------
  PARTICIPACAO_CHECK_MS: 5 * 60 * 1000,

  // ========== MENSAGENS EDITÁVEIS ==========

  MSG_ACESSO_RESTRITO:
    `🔒 *ACESSO RESTRITO*\n\n` +
    `Para utilizar nosso serviço é obrigatório se inscrever no nosso *Canal* e no nosso *Grupo*.\n\n` +
    `1️⃣ Entre no Canal\n` +
    `2️⃣ Entre no Grupo\n\n` +
    `⚡ A liberação é automática assim que você entrar nos dois!`,

  MSG_NAO_INSCRITO:
    `⚠️ Você ainda não está inscrito no *Canal* e no *Grupo*.\n\n` +
    `Entre nos dois e clique em *Verificar Participação* novamente.`,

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

  // Rótulos dos botões do menu principal
  BOTOES_MENU: [
    { text: '💸 Adicionar Saldo',       id: 'menu_adicionar_saldo' },
    { text: '📁 Assinaturas Premium',   id: 'menu_assinaturas' },
    { text: '📋 Minha Conta',           id: 'menu_minha_conta' },
    { text: '🤝 Área de Associados',    id: 'menu_associados' },
    { text: '🆘 Contato de Suporte',    id: 'menu_suporte' },
    { text: '📦 Aviso de Estoque',      id: 'menu_aviso_estoque' },
  ],
};

// ============================================================================
// PERSISTÊNCIA DOS LINKS (config_links.json)
// ============================================================================

function carregarConfigLinks() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (data.CANAL_LINK) CONFIG.CANAL_LINK = data.CANAL_LINK;
      if (data.GRUPO_LINK) CONFIG.GRUPO_LINK = data.GRUPO_LINK;
      if (data.CANAL_JID) CONFIG.CANAL_JID = data.CANAL_JID;
      if (data.GRUPO_JID) CONFIG.GRUPO_JID = data.GRUPO_JID;
      console.log('[CONFIG] Links carregados:', {
        canal: CONFIG.CANAL_LINK || '(vazio)',
        grupo: CONFIG.GRUPO_LINK || '(vazio)',
      });
    } else {
      console.log('[CONFIG] Nenhum config_links.json encontrado (primeiro boot).');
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
// ESTADO EM MEMÓRIA (substituir por DB em produção)
// ============================================================================
const usuarios = new Map();

// Instâncias globais
let sockGlobal = null;
let tgBot = null;

// ============================================================================
// UTILITÁRIOS GERAIS
// ============================================================================

function obterUsuario(userJid, pushName = 'Usuário') {
  const numero = userJid.split('@')[0];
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
    });
  }
  return usuarios.get(userJid);
}

function extrairButtonId(msg) {
  const m = msg.message;
  if (!m) return null;

  if (m.buttonsResponseMessage?.selectedButtonId) {
    return m.buttonsResponseMessage.selectedButtonId;
  }
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return m.listResponseMessage.singleSelectReply.selectedRowId;
  }
  if (m.templateButtonReplyMessage?.selectedId) {
    return m.templateButtonReplyMessage.selectedId;
  }
  if (m.nativeFlowResponseMessage?.paramsJson) {
    try {
      const params = JSON.parse(m.nativeFlowResponseMessage.paramsJson);
      return params.id || params.buttonId || null;
    } catch (e) { return null; }
  }
  if (m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
    try {
      const params = JSON.parse(
        m.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson
      );
      return params.id || params.buttonId || null;
    } catch (e) { return null; }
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
// RESOLUÇÃO DE JIDs A PARTIR DOS LINKS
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
  if (typeof sock.newsletterMetadata !== 'function') {
    throw new Error('Sua versão do Baileys não suporta newsletterMetadata.');
  }
  const meta = await sock.newsletterMetadata('invite', codigo);
  if (!meta?.id) throw new Error('Não foi possível obter o JID do canal.');
  return meta.id;
}

// ============================================================================
// VERIFICAÇÃO DE PARTICIPAÇÃO (CANAL + GRUPO)
// ============================================================================

async function verificarParticipacao(sock, userJid) {
  const userNorm = jidNormalizedUser(userJid);
  let noGrupo = false;
  let noCanal = false;
  const debug = {};

  try {
    // Se os JIDs ainda não foram resolvidos, tenta resolver agora
    if (!CONFIG.GRUPO_JID && CONFIG.GRUPO_LINK) {
      try {
        CONFIG.GRUPO_JID = await resolverJidGrupo(sock, CONFIG.GRUPO_LINK);
        salvarConfigLinks();
      } catch (e) { debug.erroGrupo = e.message; }
    }
    if (!CONFIG.CANAL_JID && CONFIG.CANAL_LINK) {
      try {
        CONFIG.CANAL_JID = await resolverJidCanal(sock, CONFIG.CANAL_LINK);
        salvarConfigLinks();
      } catch (e) { debug.erroCanal = e.message; }
    }

    // --- 1. Checar GRUPO ---
    if (CONFIG.GRUPO_JID) {
      try {
        const grupos = await sock.groupFetchAllParticipating();
        for (const [gJid, metadata] of Object.entries(grupos)) {
          if (gJid === CONFIG.GRUPO_JID) {
            const membros = (metadata.participants || []).map(p => jidNormalizedUser(p.id));
            noGrupo = membros.includes(userNorm);
            debug.grupoEncontrado = true;
            debug.totalMembrosGrupo = membros.length;
            break;
          }
        }
        if (!debug.grupoEncontrado) {
          debug.erroGrupo = 'Bot não está no grupo configurado ou JID inválido.';
        }
      } catch (e) {
        debug.erroGrupo = e.message;
      }
    } else {
      debug.erroGrupo = 'GRUPO_JID não configurado.';
    }

    // --- 2. Checar CANAL ---
    if (CONFIG.CANAL_JID) {
      try {
        if (typeof sock.newsletterFollowers === 'function') {
          const res = await sock.newsletterFollowers(CONFIG.CANAL_JID);
          const seguidores = (res?.followers || res || []).map(f =>
            jidNormalizedUser(f.jid || f.id || f)
          );
          noCanal = seguidores.includes(userNorm);
          debug.canalCheck = 'newsletterFollowers';
        } else {
          debug.canalCheck = 'newsletterFollowers indisponível';
        }
      } catch (e) {
        debug.erroCanal = e.message;
        // Fallback: se a API não expõe seguidores, considera o canal validado
        // desde que o próprio bot esteja inscrito nele.
        try {
          const canaisBot = await sock.newsletterSubscribed();
          const botNoCanal = (canaisBot || []).some(c => c.id === CONFIG.CANAL_JID);
          if (botNoCanal) {
            noCanal = true;
            debug.canalCheck = 'fallback_bot_inscrito';
          }
        } catch (e2) {
          debug.erroCanalFallback = e2.message;
        }
      }
    } else {
      debug.erroCanal = 'CANAL_JID não configurado.';
    }

    return { noCanal, noGrupo, debug };
  } catch (error) {
    console.error('[VERIFICAR PARTICIPAÇÃO] Erro:', error);
    return { noCanal: false, noGrupo: false, debug: { erro: error.message } };
  }
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

async function enviarAcessoRestrito(sock, jid) {
  // Se admin ainda não configurou os links, avisa
  if (!CONFIG.CANAL_LINK || !CONFIG.GRUPO_LINK) {
    await sock.sendMessage(jid, { text: CONFIG.MSG_LINKS_NAO_CONFIGURADOS });
    return;
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_ACESSO_RESTRITO,
      nativeFlow: {
        buttons: [
          { type: 'cta_url', text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK },
          { type: 'cta_url', text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK },
          { type: 'quick_reply', text: '✅ Verificar Participação', id: 'verificar_participacao' },
        ],
      },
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

async function rotearMensagem(sock, jid, userJid, buttonId, texto, msgKey, usuario) {
  // ---------- Verificar Participação (fluxo 1) ----------
  if (buttonId === 'verificar_participacao') {
    const { noCanal, noGrupo, debug } = await verificarParticipacao(sock, userJid);
    console.log('[PARTICIPAÇÃO]', { userJid, noCanal, noGrupo, debug });

    if (noCanal && noGrupo) {
      usuario.verificado = true;
      flow6.participacaoEstado.set(userJid, {
        verificado: true,
        ultimaVerificacao: Date.now(),
      });
      await enviarMenuPrincipal(sock, jid, usuario);
    } else {
      await sock.sendMessage(jid, { text: CONFIG.MSG_NAO_INSCRITO });
    }
    return;
  }

  // ---------- Menu Principal (volta ao bem-vindo) ----------
  if (buttonId === 'menu_principal') {
    await enviarMenuPrincipal(sock, jid, usuario);
    return;
  }

  // ---------- Fluxo 2: Adicionar Saldo / PIX ----------
  if (
    buttonId === 'menu_adicionar_saldo' ||
    (buttonId && buttonId.startsWith('pix_')) ||
    buttonId === 'menu_pix'
  ) {
    await flow2.processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey);
    return;
  }

  if (
    !buttonId &&
    texto &&
    flow2.estadosUsuario?.get?.(userJid)?.aguardandoValor
  ) {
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
    !buttonId &&
    texto &&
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

  if (
    !buttonId &&
    texto &&
    flow4.estadosBonus?.get?.(userJid)?.aguardandoValorBonus
  ) {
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

  // ---------- Fallback: texto solto ----------
  if (!buttonId && texto) {
    await enviarMenuPrincipal(sock, jid, usuario);
    return;
  }

  // ---------- Botão desconhecido ----------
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

    const userJid = jidNormalizedUser(jid);
    const pushName = msg.pushName || 'Usuário';
    const usuario = obterUsuario(userJid, pushName);
    if (msg.pushName) usuario.nome = msg.pushName;

    // ---- 1. RATE LIMIT ----
    const { bloqueado, tempoRestante } = flow6.verificarRateLimit(userJid);
    if (bloqueado) {
      await flow6.enviarBloqueioTemporario(sock, jid, tempoRestante);
      return;
    }

    // ---- 2. Verificação contínua de participação ----
    if (usuario.verificado) {
      const estadoPart = flow6.participacaoEstado.get(userJid);
      const agora = Date.now();
      if (!estadoPart || agora - estadoPart.ultimaVerificacao > CONFIG.PARTICIPACAO_CHECK_MS) {
        const { ok } = await flow6.verificarParticipacaoContinua(
          sock,
          userJid,
          CONFIG.GRUPO_JID,
          CONFIG.CANAL_JID
        );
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

    // ---- 3. Extrair buttonId e texto ----
    const buttonId = extrairButtonId(msg);
    const texto = extrairTexto(msg);

    // ---- 4. Se não verificado, força verificação ----
    if (!usuario.verificado) {
      if (buttonId === 'verificar_participacao') {
        await rotearMensagem(sock, jid, userJid, buttonId, texto, msg.key, usuario);
      } else {
        await enviarAcessoRestrito(sock, jid);
      }
      return;
    }

    // ---- 5. Rotear para o fluxo correto ----
    await rotearMensagem(sock, jid, userJid, buttonId, texto, msg.key, usuario);

  } catch (error) {
    console.error('[PROCESSAR MENSAGEM] Erro:', error);
    try {
      const jid = msg?.key?.remoteJid;
      if (jid) {
        await sock.sendMessage(jid, { text: CONFIG.MSG_ERRO_GENERICO });
      }
    } catch (e) { /* ignore */ }
  }
}

// ============================================================================
// INICIALIZAÇÃO DO BAILEYS (WHATSAPP)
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
      } else {
        console.log('[CONEXÃO] Sessão encerrada (logout). Apague a pasta auth e reconecte.');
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
// BOT DO TELEGRAM (PAIRING + CONFIG DE LINKS)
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
    await ctx.reply(
      `❌ Erro ao gerar código: ${err.message}\n\n` +
      `Verifique se:\n` +
      `• O número tem DDI (ex: 55 para Brasil)\n` +
      `• Só dígitos, sem espaços ou traços\n` +
      `• O WhatsApp ainda não está pareado neste bot`
    );
  }
}

async function iniciarTelegramBot() {
  if (!TELEGRAM_TOKEN) {
    console.warn('[TELEGRAM] TELEGRAM_TOKEN não definido. Pairing via Telegram DESABILITADO.');
    return;
  }

  tgBot = new Telegraf(TELEGRAM_TOKEN);

  // /start → instruções
  tgBot.start((ctx) => {
    ctx.reply(
      `🤖 *Doguinha Store Bot*\n\n` +
      `📌 *Comandos disponíveis:*\n` +
      `• \`/pair 554499564227\` — parear WhatsApp\n` +
      `• \`/setcanal <link>\` — configurar link do Canal\n` +
      `• \`/setgrupo <link>\` — configurar link do Grupo\n` +
      `• \`/links\` — ver links configurados\n` +
      `• \`/preview\` — enviar preview no seu WhatsApp\n` +
      `• \`/status\` — status da conexão\n` +
      `• \`/myid\` — ver seu Telegram ID\n\n` +
      `📱 *Para parear:*\n` +
      `1️⃣ Envie \`/pair SEU_NUMERO\` (com DDI)\n` +
      `2️⃣ Copie o código de 8 dígitos\n` +
      `3️⃣ WhatsApp → Dispositivos Conectados → Conectar com número de telefone\n` +
      `4️⃣ Digite o código`,
      { parse_mode: 'Markdown' }
    );
  });

  // /pair <numero>
  tgBot.hears(/^\/?pair\s*(\d{10,15})$/i, async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono pode parear.');
    }
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  // Número puro
  tgBot.hears(/^(\d{10,15})$/, async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono pode parear.');
    }
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  // /setgrupo <link>
  tgBot.hears(/^\/setgrupo\s+(.+)$/i, async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono.');
    }
    const link = ctx.match[1].trim();
    if (!sockGlobal || !sockGlobal.user) {
      return ctx.reply('❌ O WhatsApp ainda não está conectado. Pareie primeiro com /pair.');
    }
    try {
      await ctx.reply('⏳ Resolvendo link do grupo...');
      const jid = await resolverJidGrupo(sockGlobal, link);
      CONFIG.GRUPO_LINK = link;
      CONFIG.GRUPO_JID = jid;
      salvarConfigLinks();
      await ctx.reply(
        `✅ *Grupo configurado!*\n\n🔗 Link: ${link}\n🆔 JID: \`${jid}\``,
        { parse_mode: 'Markdown' }
      );
    } catch (err) {
      await ctx.reply(`❌ Erro ao configurar grupo: ${err.message}`);
    }
  });

  // /setcanal <link>
  tgBot.hears(/^\/setcanal\s+(.+)$/i, async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono.');
    }
    const link = ctx.match[1].trim();
    if (!sockGlobal || !sockGlobal.user) {
      return ctx.reply('❌ O WhatsApp ainda não está conectado. Pareie primeiro com /pair.');
    }
    try {
      await ctx.reply('⏳ Resolvendo link do canal...');
      const jid = await resolverJidCanal(sockGlobal, link);
      CONFIG.CANAL_LINK = link;
      CONFIG.CANAL_JID = jid;
      salvarConfigLinks();
      await ctx.reply(
        `✅ *Canal configurado!*\n\n🔗 Link: ${link}\n🆔 JID: \`${jid}\``,
        { parse_mode: 'Markdown' }
      );
    } catch (err) {
      await ctx.reply(`❌ Erro ao configurar canal: ${err.message}`);
    }
  });

  // /links → mostra os links atuais
  tgBot.command('links', async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono.');
    }
    await ctx.reply(
      `🔗 *LINKS CONFIGURADOS*\n\n` +
      `📢 *Canal:*\n${CONFIG.CANAL_LINK || '(não configurado)'}\n\`${CONFIG.CANAL_JID || '-'}\`\n\n` +
      `👥 *Grupo:*\n${CONFIG.GRUPO_LINK || '(não configurado)'}\n\`${CONFIG.GRUPO_JID || '-'}\``,
      { parse_mode: 'Markdown' }
    );
  });

  // /preview → envia no WhatsApp do dono a mensagem ACESSO RESTRITO
  tgBot.command('preview', async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono.');
    }
    if (!OWNER_WHATSAPP_NUMBER) {
      return ctx.reply('❌ Configure OWNER_WHATSAPP_NUMBER no Render.');
    }
    if (!sockGlobal || !sockGlobal.user) {
      return ctx.reply('❌ O WhatsApp ainda não está conectado.');
    }
    if (!CONFIG.CANAL_LINK || !CONFIG.GRUPO_LINK) {
      return ctx.reply('❌ Configure o Canal e o Grupo primeiro com /setcanal e /setgrupo.');
    }
    try {
      const jidDono = `${OWNER_WHATSAPP_NUMBER.replace(/\D/g, '')}@s.whatsapp.net`;
      await enviarAcessoRestrito(sockGlobal, jidDono);
      await ctx.reply('✅ Preview enviado no seu WhatsApp!');
    } catch (err) {
      await ctx.reply(`❌ Erro ao enviar preview: ${err.message}`);
    }
  });

  // /myid
  tgBot.command('myid', (ctx) => {
    ctx.reply(
      `Seu Telegram ID: \`${ctx.from.id}\`\n\n` +
      `Adicione este valor na variável *OWNER_TELEGRAM_ID* do Render.`,
      { parse_mode: 'Markdown' }
    );
  });

  // /status
  tgBot.command('status', (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono.');
    }
    const conectado = !!sockGlobal?.user;
    const pareado = !!sockGlobal?.authState?.creds?.registered;
    ctx.reply(
      `📊 *Status do Bot*\n\n` +
      `• WhatsApp conectado: ${conectado ? '✅ Sim' : '❌ Não'}\n` +
      `• Pareado: ${pareado ? '✅ Sim' : '❌ Não'}\n` +
      `• Usuário: ${sockGlobal?.user?.name || '-'}\n` +
      `• Número: ${sockGlobal?.user?.id?.split(':')[0] || '-'}\n` +
      `• Usuários registrados: ${usuarios.size}\n` +
      `• Canal: ${CONFIG.CANAL_JID || '(não configurado)'}\n` +
      `• Grupo: ${CONFIG.GRUPO_JID || '(não configurado)'}`,
      { parse_mode: 'Markdown' }
    );
  });

  // /pair sem número
  tgBot.command('pair', (ctx) => {
    ctx.reply('Use: `/pair 554499564227` (DDI + DDD + número, só dígitos)', {
      parse_mode: 'Markdown',
    });
  });

  tgBot.launch();
  console.log('[TELEGRAM] Bot do Telegram iniciado.');
}

// ============================================================================
// SERVIDOR HTTP (HEALTH CHECK DO RENDER)
// ============================================================================

function iniciarServidorHttp() {
  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          uptime: process.uptime(),
          whatsapp: !!sockGlobal?.user,
          pareado: !!sockGlobal?.authState?.creds?.registered,
          usuarios: usuarios.size,
          canal: !!CONFIG.CANAL_JID,
          grupo: !!CONFIG.GRUPO_JID,
          timestamp: new Date().toISOString(),
        })
      );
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

  // 1. Carrega links salvos (canal/grupo)
  carregarConfigLinks();

  // 2. Sobe servidor HTTP
  iniciarServidorHttp();

  // 3. Sobe bot do Telegram
  await iniciarTelegramBot();

  // 4. Sobe Baileys (WhatsApp)
  await iniciarBot();

  // 5. Mensagem inicial no Telegram
  if (USE_PAIRING_CODE && OWNER_TELEGRAM_ID && tgBot) {
    setTimeout(async () => {
      try {
        const pareado = !!sockGlobal?.authState?.creds?.registered;
        if (!pareado) {
          await tgBot.telegram.sendMessage(
            OWNER_TELEGRAM_ID,
            `🤖 *Bot iniciado e aguardando pareamento.*\n\n` +
            `Envie: \`/pair ${OWNER_WHATSAPP_NUMBER || 'SEU_NUMERO'}\``,
            { parse_mode: 'Markdown' }
          );
        } else {
          await tgBot.telegram.sendMessage(
            OWNER_TELEGRAM_ID,
            `✅ *Bot iniciado e conectado.*\n\n` +
            `Use /setcanal e /setgrupo se ainda não configurou os links.`,
            { parse_mode: 'Markdown' }
          );
        }
      } catch (e) { /* ignore */ }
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
  verificarParticipacao,
  resolverJidGrupo,
  resolverJidCanal,
  carregarConfigLinks,
  salvarConfigLinks,
  obterUsuario,
  extrairButtonId,
  extrairTexto,
  gerarCodigoPareamento,
  CONFIG,
  usuarios,
  getSock: () => sockGlobal,
  getTgBot: () => tgBot,
};
