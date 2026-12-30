// membro_flow_5.js
const { gerarBannerPng } = require('./membro_flow_2');

const ASSOCIADOS_CONFIG = {
  LOJA_NOME: process.env.LOJA_NOME || 'DOGUINHA STORE',
  LINK_BASE: 'https://wa.me/',
  NUMERO_BOT: (process.env.OWNER_WHATSAPP_NUMBER || '554499564227').replace(/\D/g, ''),
  TEXTO_CONVITE: 'Olha essa loja incrível:',
  SUPORTE_LINK: process.env.SUPORTE_LINK || 'https://t.me/seu_suporte',
  SUPORTE_TIPO: process.env.SUPORTE_TIPO || 'WhatsApp',
  MIN_COMISSAO_CONVERSAO: 100,

  MSG_AREA_ASSOCIADOS: (comissoes) =>
    `🤝 *ÁREA DE ASSOCIADOS*\n\n` +
    `🔗 *Seu link exclusivo está pronto!*\n` +
    `Toque no botão *📋 Copiar Link de Indicação* abaixo para copiar.\n\n` +
    `💰 *Comissões disponíveis:* R$ ${(comissoes / 100).toFixed(2).replace('.', ',')}\n\n` +
    `Compartilhe seu link e acumule comissões através das compras realizadas pelos seus indicados!`,

  MSG_SEM_COMISSAO: `💵 *Você não possui comissões disponíveis para conversão.*`,
  MSG_COMISSAO_INSUFICIENTE: (min) =>
    `⚠️ *Comissão insuficiente.*\n\nVocê precisa de pelo menos R$ ${(min / 100).toFixed(2).replace('.', ',')} em comissões para converter.`,
  MSG_CONVERTER_PERGUNTA: (comissao) =>
    `💵 *CONVERTER COMISSÃO*\n\n` +
    `💰 Comissões disponíveis: R$ ${(comissao / 100).toFixed(2).replace('.', ',')}\n\n` +
    `Digite o valor que deseja converter em saldo (mínimo R$ 1,00) ou toque em *Converter Tudo*:`,
  MSG_VALOR_INVALIDO_COMISSAO: (comissao) =>
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ 1,00 e R$ ${(comissao / 100).toFixed(2).replace('.', ',')}.`,
  MSG_CONVERSAO_SUCESSO: (convertido, saldoAnterior, saldoAtual) =>
    `🎉 *COMISSÃO CONVERTIDA COM SUCESSO!*\n\n💰 Valor convertido: R$ ${(convertido / 100).toFixed(2).replace('.', ',')}\n👛 Saldo anterior: R$ ${(saldoAnterior / 100).toFixed(2).replace('.', ',')}\n💳 Saldo atual: R$ ${(saldoAtual / 100).toFixed(2).replace('.', ',')}\n\n✅ O valor já está disponível para utilização!`,
  MSG_CONVERSAO_CANCELADA: `❌ *Operação cancelada com sucesso.*\n\nNenhuma comissão foi convertida.`,
  MSG_SUPORTE: `🆘 *CENTRAL DE ATENDIMENTO*\n\nPrecisa de ajuda? Nossa equipe está disponível para atender você.\n\nClique no botão abaixo para falar diretamente com o suporte.`,
  MSG_SUPORTE_BOTAO: (tipo) => `💬 Falar com Suporte (${tipo})`,
};

const ASSOCIADOS_BANNER_PNG = gerarBannerPng('ÁREA DE ASSOCIADOS');
const estadosAssociados = new Map();

function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

function btnUrl(text, url) {
  const params = JSON.stringify({ display_text: text, url, merchant_url: url });
  return { type: 'cta_url', name: 'cta_url', text, url, buttonParamsJson: params, paramsJson: params };
}

function btnCopy(text, code) {
  const params = JSON.stringify({ display_text: text, copy_code: code });
  return { type: 'cta_copy', name: 'cta_copy', text, code, copy_code: code, buttonParamsJson: params, paramsJson: params };
}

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

function parseValorReais(txt) {
  if (!txt) return null;
  const limpo = String(txt).replace(/R\$/gi, '').replace(/\s/g, '').replace(',', '.').trim();
  const n = parseFloat(limpo);
  if (isNaN(n) || n <= 0) return null;
  return Math.round(n * 100);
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
        image: ASSOCIADOS_BANNER_PNG,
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
  estado.aguardandoValorComissao = true;
  estado.comissaoDisponivel = comissoes;
  estadosAssociados.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERTER_PERGUNTA(comissoes),
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnReply('✅ Converter Tudo', 'associados_converter_tudo'),
          btnReply('❌ Cancelar', 'associados_cancelar_comissao'),
        ],
      },
    },
  });
}

async function concluirConversao(sock, jid, userJid, usuario, valor) {
  const saldoAnterior = Number(usuario.saldo || 0);
  usuario.comissoes = Math.max(0, obterComissoes(usuario) - valor);
  usuario.saldo = saldoAnterior + valor;

  const estado = estadosAssociados.get(userJid) || {};
  estado.aguardandoValorComissao = false;
  estado.comissaoDisponivel = 0;
  estadosAssociados.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERSAO_SUCESSO(valor, saldoAnterior, usuario.saldo),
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

async function converterTudoComissao(sock, jid, userJid, usuario) {
  const disponivel = obterComissoes(usuario);
  if (disponivel < ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO) {
    return iniciarConversaoComissao(sock, jid, userJid, usuario);
  }
  return concluirConversao(sock, jid, userJid, usuario, disponivel);
}

async function processarValorComissao(sock, jid, userJid, texto, usuario) {
  const estado = estadosAssociados.get(userJid);
  if (!estado || !estado.aguardandoValorComissao) return;

  const valor = parseValorReais(texto);
  const disponivel = obterComissoes(usuario);

  if (
    valor === null ||
    valor < ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO ||
    valor > disponivel
  ) {
    return sock.sendMessage(jid, {
      text: ASSOCIADOS_CONFIG.MSG_VALOR_INVALIDO_COMISSAO(disponivel),
    });
  }

  return concluirConversao(sock, jid, userJid, usuario, valor);
}

async function cancelarConversaoComissao(sock, jid, userJid) {
  const estado = estadosAssociados.get(userJid);
  if (estado) {
    estado.aguardandoValorComissao = false;
    estado.comissaoDisponivel = 0;
    estadosAssociados.set(userJid, estado);
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: ASSOCIADOS_CONFIG.MSG_CONVERSAO_CANCELADA,
      footer: ASSOCIADOS_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [btnReply('🏠 Menu Principal', 'menu_principal')],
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
          btnUrl(ASSOCIADOS_CONFIG.MSG_SUPORTE_BOTAO(ASSOCIADOS_CONFIG.SUPORTE_TIPO), ASSOCIADOS_CONFIG.SUPORTE_LINK),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });
}

// ============================================================================
// HANDLER PRINCIPAL
// ============================================================================

async function processarFluxoAssociados(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_associados') return enviarAreaAssociados(sock, jid, userJid, usuario);
    if (buttonId === 'associados_converter_comissao') return iniciarConversaoComissao(sock, jid, userJid, usuario);
    if (buttonId === 'associados_converter_tudo') return converterTudoComissao(sock, jid, userJid, usuario);
    if (buttonId === 'associados_cancelar_comissao') return cancelarConversaoComissao(sock, jid, userJid);
    if (buttonId === 'menu_suporte') return enviarContatoSuporte(sock, jid);
    if (buttonId === 'menu_principal') return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });

    const estado = estadosAssociados.get(userJid);
    if (!buttonId && textoRecebido && estado?.aguardandoValorComissao) {
      return processarValorComissao(sock, jid, userJid, textoRecebido, usuario);
    }
  } catch (error) {
    console.error('[FLOW5] Erro:', error);
  }
}

module.exports = {
  processarFluxoAssociados,
  enviarAreaAssociados,
  iniciarConversaoComissao,
  converterTudoComissao,
  processarValorComissao,
  cancelarConversaoComissao,
  enviarContatoSuporte,
  gerarLinkIndicacao,
  ASSOCIADOS_CONFIG,
  estadosAssociados,
};
