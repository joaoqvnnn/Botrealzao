// membro_flow_1.js
// ============================================================================
// FLUXO 1 - PONTO DE ENTRADA PRINCIPAL DO BOT
// ============================================================================
// Verificação Canal/Grupo + Menu Principal + Roteamento (fluxos 2-6)
// + Pairing Code via Telegram + Servidor HTTP /health (Render)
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

// ============================================================================
// CONFIGURAÇÕES GLOBAIS
// ============================================================================
const CONFIG = {
  // -------- JIDs do Canal e Grupo (SUBSTITUA PELOS REAIS) --------
  CANAL_JID: process.env.CANAL_JID || '1234567890@newsletter',
  GRUPO_JID: process.env.GRUPO_JID || '1234567890@g.us',

  // -------- Links para os botões --------
  CANAL_LINK: process.env.CANAL_LINK || 'https://whatsapp.com/channel/SEU_CODIGO',
  GRUPO_LINK: process.env.GRUPO_LINK || 'https://chat.whatsapp.com/SEU_CODIGO',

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
// ESTADO EM MEMÓRIA (substituir por DB em produção)
// ============================================================================
// Mapeia userJid -> { verificado, nome, numero, saldo, bonus, comissoes, cargo, indicador, telegramId, compras }
const usuarios = new Map();

// Instâncias globais
let sockGlobal = null;
let tgBot = null;

// ============================================================================
// UTILITÁRIOS
// ============================================================================

/**
 * Obtém ou cria o registro de usuário.
 */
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

/**
 * Extrai o buttonId de QUALQUER tipo de resposta interativa do Baileys 7.3.0.
 */
function extrairButtonId(msg) {
  const m = msg.message;
  if (!m) return null;

  // 1. Resposta de botão simples
  if (m.buttonsResponseMessage?.selectedButtonId) {
    return m.buttonsResponseMessage.selectedButtonId;
  }

  // 2. Resposta de lista
  if (m.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return m.listResponseMessage.singleSelectReply.selectedRowId;
  }

  // 3. Template button
  if (m.templateButtonReplyMessage?.selectedId) {
    return m.templateButtonReplyMessage.selectedId;
  }

  // 4. nativeFlow (Baileys 7.x)
  if (m.nativeFlowResponseMessage?.paramsJson) {
    try {
      const params = JSON.parse(m.nativeFlowResponseMessage.paramsJson);
      return params.id || params.buttonId || null;
    } catch (e) { return null; }
  }

  // 5. interactiveResponseMessage (novo formato)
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

/**
 * Extrai o texto da mensagem (conversa, extendedText, etc.).
 */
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

/**
 * Verifica se o usuário está no Canal e no Grupo.
 */
async function verificarParticipacao(sock, userJid) {
  try {
    // --- Grupo ---
    let noGrupo = false;
    const grupos = await sock.groupFetchAllParticipating();
    for (const [gJid, metadata] of Object.entries(grupos)) {
      if (gJid === CONFIG.GRUPO_JID) {
        const membros = metadata.participants.map(p => jidNormalizedUser(p.id));
        noGrupo = membros.includes(jidNormalizedUser(userJid));
        break;
      }
    }

    // --- Canal ---
    let noCanal = false;
    try {
      const canais = await sock.newsletterSubscribed();
      noCanal = canais.some(c => c.id === CONFIG.CANAL_JID);
    } catch (e) {
      console.warn('[CANAL] newsletterSubscribed falhou:', e.message);
      noCanal = false;
    }

    return { noCanal, noGrupo };
  } catch (error) {
    console.error('[VERIFICAR PARTICIPAÇÃO] Erro:', error);
    return { noCanal: false, noGrupo: false };
  }
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

/**
 * Envia a mensagem de ACESSO RESTRITO com os 3 botões.
 */
async function enviarAcessoRestrito(sock, jid) {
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

/**
 * Envia o MENU PRINCIPAL (bem-vindo) com os 6 botões.
 */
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
    const { noCanal, noGrupo } = await verificarParticipacao(sock, userJid);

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

  // Texto pendente do fluxo 2 (usuário digitou valor de recarga)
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

  // Texto pendente do fluxo 3 (usuário digitou código de 6 dígitos)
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

  // Texto pendente do fluxo 4 (usuário digitou valor de bônus)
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

  // ---------- Fallback: texto solto sem estado pendente ----------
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
// HANDLER DE MENSAGENS
// ============================================================================

async function processarMensagem(sock, msg) {
  try {
    if (!msg.message || msg.key.fromMe) return;

    const jid = msg.key.remoteJid;
    if (!jid) return;
    if (isJidGroup(jid) || isJidNewsletter(jid)) return; // Bot é 1:1

    const userJid = jidNormalizedUser(jid);
    const pushName = msg.pushName || 'Usuário';
    const usuario = obterUsuario(userJid, pushName);
    if (msg.pushName) usuario.nome = msg.pushName;

    // ---- 1. RATE LIMIT (anti-spam) ----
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
    printQRInTerminal: !USE_PAIRING_CODE,  // desliga QR se for pairing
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
// BOT DO TELEGRAM (PAIRING CODE)
// ============================================================================

async function gerarCodigoPareamento(ctx, numero) {
  try {
    if (!sockGlobal) {
      return ctx.reply('⏳ O socket do WhatsApp ainda não está pronto. Tente novamente em alguns segundos.');
    }
    if (sockGlobal.authState?.creds?.registered) {
      return ctx.reply('✅ Este WhatsApp já está pareado. Não é necessário gerar novo código.');
    }

    // Normaliza o número (só dígitos)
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
      `Para parear seu WhatsApp:\n` +
      `1️⃣ Envie /pair seguido do número com DDI e DDD (só dígitos)\n` +
      `   Exemplo: \`/pair 554499564227\`\n` +
      `2️⃣ Copie o código de 8 dígitos que eu devolver\n` +
      `3️⃣ No WhatsApp: *Dispositivos Conectados → Conectar Dispositivo → Conectar com número de telefone*\n` +
      `4️⃣ Digite o código\n\n` +
      `Use /myid para ver seu Telegram ID.\n` +
      `Use /status para ver o status da conexão.`,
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

  // Número puro (sem comando)
  tgBot.hears(/^(\d{10,15})$/, async (ctx) => {
    if (OWNER_TELEGRAM_ID && String(ctx.from.id) !== String(OWNER_TELEGRAM_ID)) {
      return ctx.reply('⛔ Apenas o dono pode parear.');
    }
    await gerarCodigoPareamento(ctx, ctx.match[1]);
  });

  // /myid → mostra o Telegram ID
  tgBot.command('myid', (ctx) => {
    ctx.reply(
      `Seu Telegram ID: \`${ctx.from.id}\`\n\n` +
      `Adicione este valor na variável *OWNER_TELEGRAM_ID* do Render.`,
      { parse_mode: 'Markdown' }
    );
  });

  // /status → status da conexão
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
      `• Usuários registrados: ${usuarios.size}`,
      { parse_mode: 'Markdown' }
    );
  });

  // /pair (sem número) → ajuda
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
      res.end(JSON.stringify({
        ok: true,
        uptime: process.uptime(),
        whatsapp: !!sockGlobal?.user,
        pareado: !!sockGlobal?.authState?.creds?.registered,
        usuarios: usuarios.size,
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

  // 1. Sobe o servidor HTTP (necessário para health check do Render)
  iniciarServidorHttp();

  // 2. Sobe o bot do Telegram (pairing code)
  await iniciarTelegramBot();

  // 3. Sobe o Baileys (WhatsApp)
  await iniciarBot();

  // 4. Se o WhatsApp já está pareado, envia confirmação no Telegram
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
  obterUsuario,
  extrairButtonId,
  extrairTexto,
  gerarCodigoPareamento,
  CONFIG,
  usuarios,
  getSock: () => sockGlobal,
  getTgBot: () => tgBot,
};
