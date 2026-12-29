// membro_flow_5.js
// ============================================================================
// FLUXO 5 - ÁREA DE ASSOCIADOS E CONTATO DE SUPORTE
// ============================================================================

const ASSOCIADOS_CONFIG = {
  LOJA_NOME: process.env.LOJA_NOME || 'DOGUINHA STORE',
  LINK_BASE: 'https://wa.me/',
  NUMERO_BOT: (process.env.OWNER_WHATSAPP_NUMBER || '554499564227').replace(/\D/g, ''),
  TEXTO_CONVITE: 'Olha essa loja incrível:',
  SUPORTE_LINK: process.env.SUPORTE_LINK || 'https://t.me/seu_suporte',
  SUPORTE_TIPO: process.env.SUPORTE_TIPO || 'WhatsApp',
  MIN_COMISSAO_CONVERSAO: 100, // R$ 1,00

  MSG_AREA_ASSOCIADOS: (comissoes) =>
    `🤝 *ÁREA DE ASSOCIADOS*\n\n` +
    `🔗 *Seu link exclusivo está pronto!*\n` +
    `Toque no botão *📋 Copiar Link de Indicação* abaixo para copiar.\n\n` +
    `💰 *Comissões disponíveis:* R$ ${(comissoes / 100).toFixed(2).replace('.', ',')}\n\n` +
    `Compartilhe seu link e acumule comissões através das compras realizadas pelos seus indicados!`,

  MSG_SEM_COMISSAO:
    `💵 *Você não possui comissões disponíveis para conversão.*`,

  MSG_COMISSAO_INSUFICIENTE: (min) =>
    `⚠️ *Comissão insuficiente.*\n\n` +
    `Você precisa de pelo menos R$ ${(min / 100).toFixed(2).replace('.', ',')} em comissões para converter.`,

  MSG_CONFIRMAR_CONVERSAO: (comissao) =>
    `💵 *CONVERTER COMISSÃO*\n\n` +
    `💰 Valor disponível: R$ ${(comissao / 100).toFixed(2).replace('.', ',')}\n\n` +
    `Deseja converter *todo* o valor em saldo?\n\n` +
    `Ao confirmar, o valor será creditado automaticamente na sua carteira.`,

  MSG_CONVERSAO_SUCESSO: (convertido, saldoAnterior, saldoAtual) =>
    `🎉 *COMISSÃO CONVERTIDA COM SUCESSO!*\n\n` +
    `💰 Valor convertido: R$ ${(convertido / 100).toFixed(2).replace('.', ',')}\n` +
    `👛 Saldo anterior: R$ ${(saldoAnterior / 100).toFixed(2).replace('.', ',')}\n` +
    `💳 Saldo atual: R$ ${(saldoAtual / 100).toFixed(2).replace('.', ',')}\n\n` +
    `✅ O valor já está disponível para utilização!`,

  MSG_CONVERSAO_CANCELADA:
    `❌ *Operação cancelada com sucesso.*\n\nNenhuma comissão foi convertida.`,

  MSG_SUPORTE:
    `🆘 *CENTRAL DE ATENDIMENTO*\n\n` +
    `Precisa de ajuda? Nossa equipe está disponível para atender você.\n\n` +
    `Clique no botão abaixo para falar diretamente com o suporte.`,

  MSG_SUPORTE_BOTAO: (tipo) => `💬 Falar com Suporte (${tipo})`,
};

const estadosAssociados = new Map();

// PNG 1x1 transparente para forçar o botão cta_copy na parte de baixo no iPhone
const COPY_HEADER_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

// ============================================================================
// HELPERS DE BOTÃO (compatíveis com Baileys 7.3.0 no iPhone)
// ============================================================================

function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return {
    type: 'quick_reply',
    name: 'quick_reply',
    text,
    id,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

function btnUrl(text, url) {
  const params = JSON.stringify({ display_text: text, url, merchant_url: url });
  return {
    type: 'cta_url',
    name: 'cta_url',
    text,
    url,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

function btnCopy(text, code) {
  const params = JSON.stringify({ display_text: text, copy_code: code });
  return {
    type: 'cta_copy',
    name: 'cta_copy',
    text,
    code,
    copy_code: code,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

// ============================================================================
// UTILITÁRIOS
// ============================================================================

function gerarLinkIndicacao(usuario) {
  const numeroUsuario = usuario.numero || '000';
  const textoConvite = encodeURIComponent(
    `${ASSOCIADOS_CONFIG.TEXTO_CONVITE} ${ASSOCIADOS_CONFIG.LOJA_NOME} (ref: ${numeroUsuario})`
  );
  return `${ASSOCIADOS_CONFIG.LINK_BASE}${ASSOCIADOS_CONFIG.NUMERO_BOT}?text=${textoConvite}`;
}

function obterComissoes(usuario) {
  return Number(usuario.comissoes || 0);
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

async function enviarAreaAssociados(sock, jid, userJid, usuario) {
  const link = gerarLinkIndicacao(usuario);
  const comissoes = obterComissoes(usuario);

  await sock.sendMessage(jid, {
    interactive: {
      header: {
        image: COPY_HEADER_IMAGE,
        mimetype: 'image/png',
        hasMediaAttachment: true,
      },
      body: ASSOCIADOS_CONFIG.MSG_AREA_ASSOCIADOS(comissoes),
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnCopy('📋 Copiar Link de Indicação', link),
          btnReply('💵 Converter Comissão', 'associados_converter_comissao'),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
        copyButtonFormat: 'wrapped',
      },
    },
  });
}

async function iniciarConversaoComissao(sock, jid, userJid, usuario) {
  const comissoes = obterComissoes(usuario);

  if (comissoes <= 0) {
    return sock.sendMessage(jid, {
      interactive: {
        body: ASSOCIADOS_CONFIG.MSG_SEM_COMISSAO,
        footer: ASSOCIADOS_CONFIG.LOJA_NOME,
        nativeFlow: {
          buttons: [
            btnReply('📋 Minha Conta', 'menu_minha_conta'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  }

  if (comissoes < ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO) {
    return sock.sendMessage(jid, {
      interactive: {
        body: ASSOCIADOS_CONFIG.MSG_COMISSAO_INSUFICIENTE(ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO),
        footer: ASSOCIADOS_CONFIG.LOJA_NOME,
        nativeFlow: {
          buttons: [
            btnReply('📋 Minha Conta', 'menu_minha_conta'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  }

  const estado = estadosAssociados.get(userJid) || {};
  estado.aguardandoConfirmacaoComissao = true;
  estado.comissaoDisponivel = comissoes;
  estadosAssociados.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONFIRMAR_CONVERSAO(comissoes),
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnReply('✅ Confirmar Conversão', 'associados_confirmar_comissao'),
          btnReply('❌ Cancelar', 'associados_cancelar_comissao'),
        ],
      },
    },
  });
}

async function confirmarConversaoComissao(sock, jid, userJid, usuario) {
  const estado = estadosAssociados.get(userJid);
  if (!estado || !estado.aguardandoConfirmacaoComissao) {
    return iniciarConversaoComissao(sock, jid, userJid, usuario);
  }

  const comissoes = estado.comissaoDisponivel;
  const saldoAnterior = Number(usuario.saldo || 0);

  usuario.saldo = saldoAnterior + comissoes;
  usuario.comissoes = 0;

  estado.aguardandoConfirmacaoComissao = false;
  estado.comissaoDisponivel = 0;
  estadosAssociados.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERSAO_SUCESSO(comissoes, saldoAnterior, usuario.saldo),
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnReply('🏠 Menu Principal', 'menu_principal'),
          btnReply('📋 Minha Conta', 'menu_minha_conta'),
        ],
      },
    },
  });
}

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
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });
}

async function enviarContatoSuporte(sock, jid) {
  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_SUPORTE,
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnUrl(
            ASSOCIADOS_CONFIG.MSG_SUPORTE_BOTAO(ASSOCIADOS_CONFIG.SUPORTE_TIPO),
            ASSOCIADOS_CONFIG.SUPORTE_LINK
          ),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });
}

// ============================================================================
// HANDLER PRINCIPAL DO FLUXO 5
// ============================================================================

async function processarFluxoAssociados(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_associados') {
      return enviarAreaAssociados(sock, jid, userJid, usuario);
    }

    if (buttonId === 'associados_converter_comissao') {
      return iniciarConversaoComissao(sock, jid, userJid, usuario);
    }

    if (buttonId === 'associados_confirmar_comissao') {
      return confirmarConversaoComissao(sock, jid, userJid, usuario);
    }

    if (buttonId === 'associados_cancelar_comissao') {
      return cancelarConversaoComissao(sock, jid, userJid);
    }

    if (buttonId === 'menu_suporte') {
      return enviarContatoSuporte(sock, jid);
    }

    if (buttonId === 'menu_principal') {
      return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    }
  } catch (error) {
    console.error('[FLOW5] Erro:', error);
    try {
      await sock.sendMessage(jid, {
        text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.',
      });
    } catch (_) {}
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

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
