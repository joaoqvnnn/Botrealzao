// membro_flow_1.js
// Fluxo 1: Verificação de Canal/Grupo e Menu Principal
// Autor: Doguinha Store Bot

const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, delay, jidNormalizedUser, isJidGroup, isJidNewsletter } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');

// ========== CONFIGURAÇÕES ==========
const CONFIG = {
  // Substitua pelos JIDs reais do seu Canal e Grupo
  CANAL_JID: '1234567890@newsletter', // ex: '1234567890@newsletter'
  GRUPO_JID: '1234567890@g.us',       // ex: '1234567890@g.us'
  // Link do Canal e do Grupo para os botões
  CANAL_LINK: 'https://whatsapp.com/channel/SEU_CODIGO',
  GRUPO_LINK: 'https://chat.whatsapp.com/SEU_CODIGO',
  // Nome da loja
  LOJA_NOME: 'DOGUINHA STORE',
  // Mensagens editáveis (depois virão do painel admin)
  MSG_ACESSO_RESTRITO: `🔒 *ACESSO RESTRITO*\n\nPara utilizar nosso serviço é obrigatório se inscrever no nosso *Canal* e no nosso *Grupo*.\n\n1️⃣ Entre no Canal\n2️⃣ Entre no Grupo\n\n⚡ A liberação é automática assim que você entrar nos dois!`,
  MSG_BEM_VINDO: (nome, numero, saldo) => `🎉 *BEM-VINDO(A) À ${CONFIG.LOJA_NOME}!*\n🙆. ${nome}\n👤 *NÚMERO:* ${numero}\n💰 *SALDO:* R$ ${saldo}\n━━━━━━━━━━━━━━━━━━━━\n\n🚀 *STREAMINGS COM PREÇO DE REVENDA!*\n\nTenha acesso a contas de diversos serviços com preços especiais para uso próprio ou revenda. 💰\n\n⚠️ Reembolso somente em saldo no bot.`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia JID do usuário -> { verificado: bool, nome: string, numero: string, saldo: number }
const usuarios = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Verifica se o usuário está no canal e no grupo.
 * Usa os JIDs configurados. Em produção, você pode usar
 * sock.groupFetchAllParticipating() e sock.newsletterSubscribed() para validar.
 */
async function verificarParticipacao(sock, userJid) {
  try {
    // 1. Verificar grupo: busca todos os grupos participantes e checa se o userJid está na lista de membros
    const grupos = await sock.groupFetchAllParticipating();
    let noGrupo = false;
    for (const [grupoJid, metadata] of Object.entries(grupos)) {
      if (grupoJid === CONFIG.GRUPO_JID) {
        const membros = metadata.participants.map(p => jidNormalizedUser(p.id));
        noGrupo = membros.includes(jidNormalizedUser(userJid));
        break;
      }
    }

    // 2. Verificar canal: o Baileys não expõe diretamente "sou membro de X canal" de forma síncrona.
    //    Uma abordagem comum é usar sock.newsletterSubscribed() e verificar se o JID do canal está na lista.
    let noCanal = false;
    try {
      const canais = await sock.newsletterSubscribed();
      noCanal = canais.some(c => c.id === CONFIG.CANAL_JID);
    } catch (e) {
      // Fallback: se a API não estiver disponível, assume que está no canal (ou trate como false)
      console.warn('Não foi possível verificar canal via newsletterSubscribed:', e.message);
      noCanal = false;
    }

    return { noCanal, noGrupo };
  } catch (error) {
    console.error('Erro ao verificar participação:', error);
    return { noCanal: false, noGrupo: false };
  }
}

/**
 * Envia a mensagem de ACESSO RESTRITO com botões.
 */
async function enviarAcessoRestrito(sock, jid) {
  const botoes = [
    { type: 'cta_url', text: '📢 Entrar no Canal', url: CONFIG.CANAL_LINK },
    { type: 'cta_url', text: '👥 Entrar no Grupo', url: CONFIG.GRUPO_LINK },
    { type: 'quick_reply', text: '✅ Verificar Participação', id: 'verificar_participacao' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: CONFIG.MSG_ACESSO_RESTRITO,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Envia o menu principal (bem-vindo) com os botões padrão.
 */
async function enviarMenuPrincipal(sock, jid, nome, numero, saldo) {
  const texto = CONFIG.MSG_BEM_VINDO(nome, numero, saldo);

  const botoes = [
    { type: 'quick_reply', text: '💸 Adicionar Saldo', id: 'menu_adicionar_saldo' },
    { type: 'quick_reply', text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
    { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
    { type: 'quick_reply', text: '🤝 Área de Associados', id: 'menu_associados' },
    { type: 'quick_reply', text: '🆘 Contato de Suporte', id: 'menu_suporte' },
    { type: 'quick_reply', text: '📦 Aviso de Estoque', id: 'menu_aviso_estoque' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });
}

// ========== HANDLER PRINCIPAL ==========
async function iniciarBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: true, // Para pairing code via Telegram, veja o fluxo admin depois
    logger: pino({ level: 'silent' }),
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      console.log('Conexão fechada. Reconectando:', shouldReconnect);
      if (shouldReconnect) iniciarBot();
    } else if (connection === 'open') {
      console.log('✅ Bot conectado!');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    const jid = msg.key.remoteJid;
    if (!jid || isJidGroup(jid) || isJidNewsletter(jid)) return; // Ignora grupos/canais (o bot é 1:1)

    const userJid = jidNormalizedUser(jid);
    const texto = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
    const nomeUsuario = msg.pushName || 'Usuário';
    const numero = userJid.split('@')[0];

    // 1. Verificar se é um clique em botão
    const buttonId = msg.message.buttonsResponseMessage?.selectedButtonId
      || msg.message.listResponseMessage?.singleSelectReply?.selectedRowId
      || msg.message.nativeFlowResponseMessage?.paramsJson; // Para nativeFlow, o id vem no paramsJson (ajuste conforme necessário)

    // Se for clique no botão "Verificar Participação"
    if (buttonId === 'verificar_participacao') {
      const { noCanal, noGrupo } = await verificarParticipacao(sock, userJid);

      if (noCanal && noGrupo) {
        // Usuário verificado: salva no estado (ou DB) e envia menu principal
        usuarios.set(userJid, { verificado: true, nome: nomeUsuario, numero, saldo: 0 });
        await enviarMenuPrincipal(sock, jid, nomeUsuario, numero, 0);
      } else {
        // Não está em ambos
        await sock.sendMessage(jid, {
          text: '⚠️ Você ainda não está inscrito no *Canal* e no *Grupo*. Entre nos dois e clique em *Verificar Participação* novamente.',
        });
      }
      return;
    }

    // 2. Verificar se o usuário já está verificado
    const usuario = usuarios.get(userJid);
    if (!usuario || !usuario.verificado) {
      // Se não verificado, envia a mensagem de acesso restrito
      await enviarAcessoRestrito(sock, jid);
      return;
    }

    // 3. Roteamento do menu principal (cliques nos botões)
    if (buttonId) {
      switch (buttonId) {
        case 'menu_adicionar_saldo':
          // Aqui entra o fluxo 2 (Adicionar Saldo / PIX)
          await sock.sendMessage(jid, { text: '💸 *Menu de Adicionar Saldo* (fluxo 2 será implementado aqui)' });
          break;
        case 'menu_assinaturas':
          // Fluxo 3 (Assinaturas Premium / Lista de Serviços)
          await sock.sendMessage(jid, { text: '📁 *Assinaturas Premium* (fluxo 3 será implementado aqui)' });
          break;
        case 'menu_minha_conta':
          // Fluxo 4 (Minha Conta)
          await sock.sendMessage(jid, { text: '📋 *Minha Conta* (fluxo 4 será implementado aqui)' });
          break;
        case 'menu_associados':
          // Fluxo 5 (Área de Associados)
          await sock.sendMessage(jid, { text: '🤝 *Área de Associados* (fluxo 5 será implementado aqui)' });
          break;
        case 'menu_suporte':
          // Fluxo 6 (Suporte)
          await sock.sendMessage(jid, { text: '🆘 *Central de Atendimento* (fluxo 6 será implementado aqui)' });
          break;
        case 'menu_aviso_estoque':
          await sock.sendMessage(jid, { text: '📦 *Aviso de Estoque* (fluxo 6 será implementado aqui)' });
          break;
        default:
          await sock.sendMessage(jid, { text: 'Opção não reconhecida.' });
      }
      return;
    }

    // 4. Se o usuário digitar qualquer coisa (e já estiver verificado), reenvia o menu principal
    await enviarMenuPrincipal(sock, jid, usuario.nome, usuario.numero, usuario.saldo);
  });
}

iniciarBot().catch(console.error);
