// membro_flow_5.js
// Fluxo 5: Área de Associados e Contato de Suporte
// Depende de: membro_flow_1 (menu principal)

const { delay, jidNormalizedUser } = require('@whiskeysockets/baileys');

// ========== CONFIGURAÇÕES (virão do painel admin depois) ==========
const ASSOCIADOS_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',
  // URL base do link de indicação (ex: https://wa.me/NUMERO?text=...)
  LINK_BASE: 'https://wa.me/',
  // Número do bot para o link de indicação (somente dígitos, com DDI)
  NUMERO_BOT: '554499564227',
  // Texto pré-preenchido no link de indicação
  TEXTO_CONVITE: 'Olha essa loja incrível:',
  // Link de suporte (WhatsApp ou Telegram)
  SUPORTE_LINK: 'https://t.me/seu_suporte',
  SUPORTE_TIPO: 'WhatsApp', // ou 'Telegram'
  // Mínimo de comissão para converter (em centavos)
  MIN_COMISSAO_CONVERSAO: 100, // R$ 1,00

  // ========== MENSAGENS EDITÁVEIS ==========
  MSG_AREA_ASSOCIADOS: (link, comissoes) =>
    `🤝 *ÁREA DE ASSOCIADOS*\n\n🔗 Seu link exclusivo:\n${link}\n\n💰 Comissões disponíveis: R$ ${(comissoes / 100).toFixed(2).replace('.', ',')}\n\nCompartilhe seu link e acumule comissões através das compras realizadas pelos seus indicados!`,

  MSG_SEM_COMISSAO: `💵 *Você não possui comissões disponíveis para conversão.*`,
  MSG_COMISSAO_INSUFICIENTE: (min) =>
    `⚠️ *Comissão insuficiente.*\n\nVocê precisa de pelo menos R$ ${(min / 100).toFixed(2).replace('.', ',')} em comissões para converter.`,
  MSG_CONFIRMAR_CONVERSAO: (comissao) =>
    `💵 *CONVERTER COMISSÃO*\n\n💰 Valor disponível: R$ ${(comissao / 100).toFixed(2).replace('.', ',')}\n\nDeseja converter *todo* o valor em saldo?\n\nAo confirmar, o valor será creditado automaticamente na sua carteira.`,
  MSG_CONVERSAO_SUCESSO: (convertido, saldoAnterior, saldoAtual) =>
    `🎉 *COMISSÃO CONVERTIDA COM SUCESSO!*\n\n💰 Valor convertido: R$ ${(convertido / 100).toFixed(2).replace('.', ',')}\n👛 Saldo anterior: R$ ${(saldoAnterior / 100).toFixed(2).replace('.', ',')}\n💳 Saldo atual: R$ ${(saldoAtual / 100).toFixed(2).replace('.', ',')}\n\n✅ O valor já está disponível para utilização!`,
  MSG_CONVERSAO_CANCELADA: `❌ *Operação cancelada com sucesso.*\n\nNenhuma comissão foi convertida.`,

  MSG_SUPORTE: (tipo) =>
    `🆘 *CENTRAL DE ATENDIMENTO*\n\nPrecisa de ajuda? Nossa equipe está disponível para atender você.\n\nClique no botão abaixo para falar diretamente com o suporte.`,
  MSG_SUPORTE_BOTAO: (tipo) => `💬 Falar com Suporte (${tipo})`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia userJid -> { aguardandoConfirmacaoComissao: boolean, comissaoDisponivel: number }
const estadosAssociados = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Gera o link exclusivo de indicação para o usuário.
 * Formato: https://wa.me/NUMERO_BOT?text=Mensagem%20com%20ref%3DNUMERO_USUARIO
 */
function gerarLinkIndicacao(usuario) {
  const numeroUsuario = usuario.numero || '000';
  const textoConvite = encodeURIComponent(
    `${ASSOCIADOS_CONFIG.TEXTO_CONVITE} ${ASSOCIADOS_CONFIG.LOJA_NOME} (ref: ${numeroUsuario})`
  );
  return `${ASSOCIADOS_CONFIG.LINK_BASE}${ASSOCIADOS_CONFIG.NUMERO_BOT}?text=${textoConvite}`;
}

/**
 * Retorna o valor de comissões disponíveis do usuário.
 * Em produção, isso viria do banco de dados.
 */
function obterComissoes(usuario) {
  return usuario.comissoes || 0;
}

/**
 * Envia a mensagem da Área de Associados com botões.
 */
async function enviarAreaAssociados(sock, jid, userJid, usuario) {
  const link = gerarLinkIndicacao(usuario);
  const comissoes = obterComissoes(usuario);
  const texto = ASSOCIADOS_CONFIG.MSG_AREA_ASSOCIADOS(link, comissoes);

  const botoes = [
    { type: 'cta_copy', text: '📋 Copiar Link de Indicação', code: link },
    { type: 'quick_reply', text: '💵 Converter Comissão', id: 'associados_converter_comissao' },
    { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Inicia o fluxo de conversão de comissão.
 */
async function iniciarConversaoComissao(sock, jid, userJid, usuario) {
  const comissoes = obterComissoes(usuario);

  // Sem comissões
  if (comissoes <= 0) {
    await sock.sendMessage(jid, {
      interactive: {
        body: ASSOCIADOS_CONFIG.MSG_SEM_COMISSAO,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
    return;
  }

  // Comissão abaixo do mínimo
  if (comissoes < ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO) {
    await sock.sendMessage(jid, {
      interactive: {
        body: ASSOCIADOS_CONFIG.MSG_COMISSAO_INSUFICIENTE(ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO),
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
    return;
  }

  // Salva estado aguardando confirmação
  const estado = estadosAssociados.get(userJid) || {};
  estado.aguardandoConfirmacaoComissao = true;
  estado.comissaoDisponivel = comissoes;
  estadosAssociados.set(userJid, estado);

  // Envia mensagem de confirmação
  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONFIRMAR_CONVERSAO(comissoes),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '✅ Confirmar Conversão', id: 'associados_confirmar_comissao' },
          { type: 'quick_reply', text: '❌ Cancelar', id: 'associados_cancelar_comissao' },
        ],
      },
    },
  });
}

/**
 * Confirma a conversão da comissão em saldo.
 */
async function confirmarConversaoComissao(sock, jid, userJid, usuario) {
  const estado = estadosAssociados.get(userJid);
  if (!estado || !estado.aguardandoConfirmacaoComissao) return;

  const comissoes = estado.comissaoDisponivel;
  const saldoAnterior = usuario.saldo || 0;

  // Credita a comissão no saldo
  usuario.saldo = saldoAnterior + comissoes;
  usuario.comissoes = 0;

  // Limpa estado
  estado.aguardandoConfirmacaoComissao = false;
  estado.comissaoDisponivel = 0;
  estadosAssociados.set(userJid, estado);

  // Envia mensagem de sucesso
  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERSAO_SUCESSO(comissoes, saldoAnterior, usuario.saldo),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
        ],
      },
    },
  });
}

/**
 * Cancela a conversão de comissão.
 */
async function cancelarConversaoComissao(sock, jid, userJid) {
  const estado = estadosAssociados.get(userJid);
  if (estado) {
    estado.aguardandoConfirmacaoComissao = false;
    estado.comissaoDisponivel = 0;
    estadosAssociados.set(userJid, estado);
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERSAO_CANCELADA,
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });
}

/**
 * Envia a mensagem de Contato de Suporte.
 */
async function enviarContatoSuporte(sock, jid) {
  const texto = ASSOCIADOS_CONFIG.MSG_SUPORTE(ASSOCIADOS_CONFIG.SUPORTE_TIPO);

  const botoes = [
    {
      type: 'cta_url',
      text: ASSOCIADOS_CONFIG.MSG_SUPORTE_BOTAO(ASSOCIADOS_CONFIG.SUPORTE_TIPO),
      url: ASSOCIADOS_CONFIG.SUPORTE_LINK,
    },
    { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });
}

// ========== HANDLER PRINCIPAL DO FLUXO 5 ==========

/**
 * Processa todas as interações do fluxo de Área de Associados e Suporte.
 */
async function processarFluxoAssociados(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  // --- 1. Clique em "Área de Associados" no menu principal ---
  if (buttonId === 'menu_associados') {
    await enviarAreaAssociados(sock, jid, userJid, usuario);
    return;
  }

  // --- 2. Clique em "Converter Comissão" ---
  if (buttonId === 'associados_converter_comissao') {
    await iniciarConversaoComissao(sock, jid, userJid, usuario);
    return;
  }

  // --- 3. Clique em "Confirmar Conversão" ---
  if (buttonId === 'associados_confirmar_comissao') {
    await confirmarConversaoComissao(sock, jid, userJid, usuario);
    return;
  }

  // --- 4. Clique em "Cancelar" ---
  if (buttonId === 'associados_cancelar_comissao') {
    await cancelarConversaoComissao(sock, jid, userJid);
    return;
  }

  // --- 5. Clique em "Contato de Suporte" no menu principal ---
  if (buttonId === 'menu_suporte') {
    await enviarContatoSuporte(sock, jid);
    return;
  }

  // --- 6. Botão "Menu Principal" ---
  if (buttonId === 'menu_principal') {
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    // Exemplo: await enviarMenuPrincipal(sock, jid, usuario.nome, usuario.numero, usuario.saldo);
    return;
  }
}

// ========== EXPORT ==========
module.exports = {
  processarFluxoAssociados,
  enviarAreaAssociados,
  iniciarConversaoComissao,
  confirmarConversaoComissao,
  cancelarConversaoComissao,
  enviarContatoSuporte,
  gerarLinkIndicacao,
  ASSOCIADOS_CONFIG,
  estadosAssociados,
};
