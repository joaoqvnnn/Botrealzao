// membro_flow_5.js
// ============================================================================
// FLUXO 5 — ÁREA DE ASSOCIADOS E CONTATO DE SUPORTE
// ============================================================================

const adminStore = require('./admin_store');

// Lazy require (evita dependência circular)
let _flow2 = null;
let _painel4 = null;
function getFlow2() {
  if (!_flow2) { try { _flow2 = require('./membro_flow_2'); } catch (_) {} }
  return _flow2;
}
function getPainel4() {
  if (!_painel4) { try { _painel4 = require('./painel_flow_4'); } catch (_) {} }
  return _painel4;
}

// ============================================================================
// CONFIGURAÇÕES PADRÃO (sobrescritas pelo admin_store / painel4)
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

  MSG_CONVERTER_PERGUNTA: (comissao) =>
    `💵 *CONVERTER COMISSÃO*\n\n` +
    `💰 Comissões disponíveis: R$ ${(comissao / 100).toFixed(2).replace('.', ',')}\n\n` +
    `Digite o valor que deseja converter em saldo (mínimo R$ 1,00) ou toque em *Converter Tudo*:`,

  MSG_VALOR_INVALIDO_COMISSAO: (comissao) =>
    `⚠️ *Valor inválido.*\n\n` +
    `Digite um valor entre R$ 1,00 e R$ ${(comissao / 100).toFixed(2).replace('.', ',')}.`,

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

// Cache do banner gerado pelo membro_flow_2 (lazy)
let _associadosBannerCache = null;
function getBannerAssociados() {
  if (_associadosBannerCache) return _associadosBannerCache;
  const f2 = getFlow2();
  if (f2 && typeof f2.gerarBannerPng === 'function') {
    _associadosBannerCache = f2.gerarBannerPng();
    return _associadosBannerCache;
  }
  return null;
}

// ============================================================================
// LEITURA DINÂMICA
// ============================================================================

function getAssociadosRuntime() {
  const cfg = adminStore.getConfig();
  const loja = cfg?.loja || {};
  const afi = cfg?.afiliados || {};

  return {
    lojaNome: loja.nome || ASSOCIADOS_CONFIG.LOJA_NOME,
    suporteLink: loja.suporteLink || ASSOCIADOS_CONFIG.SUPORTE_LINK,
    suporteTipo: loja.suporteTipo || ASSOCIADOS_CONFIG.SUPORTE_TIPO,
    minConversao: typeof afi.minConversao === 'number'
      ? afi.minConversao
      : ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO,
  };
}

function getMsg(key, fallback) {
  const p4 = getPainel4();
  if (p4?.getMsg) {
    const m = p4.getMsg(key);
    if (m) return m;
  }
  return typeof fallback === 'function' ? fallback() : (fallback || '');
}

function getLabel(id, fallback) {
  const p4 = getPainel4();
  if (p4?.obterLabelBotao) {
    const l = p4.obterLabelBotao(id, fallback);
    if (l) return l;
  }
  return fallback;
}

function renderTemplate(tpl, vars) {
  const p4 = getPainel4();
  if (p4?.render) return p4.render(tpl, vars);
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) =>
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m
  );
}

// ============================================================================
// UTILITÁRIOS
// ============================================================================

function formatarValor(centavos) {
  return `R$ ${(Number(centavos || 0) / 100).toFixed(2).replace('.', ',')}`;
}

function valorNumerico(centavos) {
  return (Number(centavos || 0) / 100).toFixed(2).replace('.', ',');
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
// BOTÕES COMPATÍVEIS COM iOS
// ============================================================================

function btnReply(text, id) {
  const label = getLabel(id, text);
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
  const label = getLabel(text, text);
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

function btnCopy(text, code) {
  const label = getLabel('btn_copiar_link_indicacao', text);
  const params = JSON.stringify({ display_text: label, copy_code: code });
  return {
    type: 'cta_copy',
    name: 'cta_copy',
    text: label,
    code,
    copy_code: code,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

async function enviarAreaAssociados(sock, jid, userJid, usuario) {
  const rt = getAssociadosRuntime();
  const link = gerarLinkIndicacao(usuario);
  const comissoes = obterComissoes(usuario);

  const tpl = getMsg('f5_area_associados', null);
  const texto = tpl
    ? renderTemplate(tpl, {
        comissoes: valorNumerico(comissoes),
        loja: rt.lojaNome,
      })
    : ASSOCIADOS_CONFIG.MSG_AREA_ASSOCIADOS(comissoes);

  const banner = getBannerAssociados();
  const buttons = [
    btnCopy('📋 Copiar Link de Indicação', link),
    btnReply('💵 Converter Comissão', 'associados_converter_comissao'),
    btnReply('🏠 Menu Principal', 'menu_principal'),
  ];

  const interactivePayload = {
    body: texto,
    footer: rt.lojaNome,
    nativeFlow: {
      buttons,
      copyButtonFormat: 'wrapped',
    },
  };

  if (banner) {
    interactivePayload.header = {
      image: banner,
      mimetype: 'image/png',
      hasMediaAttachment: true,
    };
  }

  await sock.sendMessage(jid, { interactive: interactivePayload });
}

async function iniciarConversaoComissao(sock, jid, userJid, usuario) {
  const rt = getAssociadosRuntime();
  const comissoes = obterComissoes(usuario);

  if (comissoes <= 0) {
    const msg = getMsg('f5_sem_comissao', ASSOCIADOS_CONFIG.MSG_SEM_COMISSAO);
    return sock.sendMessage(jid, {
      interactive: {
        body: msg,
        footer: rt.lojaNome,
        nativeFlow: {
          buttons: [
            btnReply('📋 Minha Conta', 'menu_minha_conta'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  }

  if (comissoes < rt.minConversao) {
    const tpl = getMsg('f5_comissao_insuficiente', null);
    const msg = tpl
      ? renderTemplate(tpl, { min: valorNumerico(rt.minConversao) })
      : ASSOCIADOS_CONFIG.MSG_COMISSAO_INSUFICIENTE(rt.minConversao);

    return sock.sendMessage(jid, {
      interactive: {
        body: msg,
        footer: rt.lojaNome,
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

  const tpl = getMsg('f5_converter_pergunta', null);
  const msg = tpl
    ? renderTemplate(tpl, { comissao: valorNumerico(comissoes) })
    : ASSOCIADOS_CONFIG.MSG_CONVERTER_PERGUNTA(comissoes);

  await sock.sendMessage(jid, {
    interactive: {
      body: msg,
      footer: rt.lojaNome,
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
  const rt = getAssociadosRuntime();
  const saldoAnterior = Number(usuario.saldo || 0);
  usuario.comissoes = Math.max(0, obterComissoes(usuario) - valor);
  usuario.saldo = saldoAnterior + valor;

  const estado = estadosAssociados.get(userJid) || {};
  estado.aguardandoValorComissao = false;
  estado.comissaoDisponivel = 0;
  estadosAssociados.set(userJid, estado);

  const tpl = getMsg('f5_conversao_sucesso', null);
  const msg = tpl
    ? renderTemplate(tpl, {
        convertido: valorNumerico(valor),
        saldoAnterior: valorNumerico(saldoAnterior),
        saldoAtual: valorNumerico(usuario.saldo),
      })
    : ASSOCIADOS_CONFIG.MSG_CONVERSAO_SUCESSO(valor, saldoAnterior, usuario.saldo);

  await sock.sendMessage(jid, {
    interactive: {
      body: msg,
      footer: rt.lojaNome,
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
  const rt = getAssociadosRuntime();
  const disponivel = obterComissoes(usuario);
  if (disponivel < rt.minConversao) {
    return iniciarConversaoComissao(sock, jid, userJid, usuario);
  }
  return concluirConversao(sock, jid, userJid, usuario, disponivel);
}

async function processarValorComissao(sock, jid, userJid, texto, usuario) {
  const rt = getAssociadosRuntime();
  const estado = estadosAssociados.get(userJid);
  if (!estado || !estado.aguardandoValorComissao) return;

  const valor = parseValorReais(texto);
  const disponivel = obterComissoes(usuario);

  if (valor === null || valor < rt.minConversao || valor > disponivel) {
    const tpl = getMsg('f5_valor_invalido_comissao', null);
    const msg = tpl
      ? renderTemplate(tpl, { comissao: valorNumerico(disponivel) })
      : ASSOCIADOS_CONFIG.MSG_VALOR_INVALIDO_COMISSAO(disponivel);
    return sock.sendMessage(jid, { text: msg });
  }

  return concluirConversao(sock, jid, userJid, usuario, valor);
}

async function confirmarConversaoComissao(sock, jid, userJid, usuario) {
  const estado = estadosAssociados.get(userJid);
  if (!estado || !estado.aguardandoConfirmacaoComissao) {
    return iniciarConversaoComissao(sock, jid, userJid, usuario);
  }
  return concluirConversao(sock, jid, userJid, usuario, estado.comissaoDisponivel);
}

async function cancelarConversaoComissao(sock, jid, userJid) {
  const rt = getAssociadosRuntime();
  const estado = estadosAssociados.get(userJid);
  if (estado) {
    estado.aguardandoValorComissao = false;
    estado.aguardandoConfirmacaoComissao = false;
    estado.comissaoDisponivel = 0;
    estadosAssociados.set(userJid, estado);
  }
  const msg = getMsg('f5_conversao_cancelada', ASSOCIADOS_CONFIG.MSG_CONVERSAO_CANCELADA);

  await sock.sendMessage(jid, {
    interactive: {
      body: msg,
      footer: rt.lojaNome,
      nativeFlow: {
        buttons: [btnReply('🏠 Menu Principal', 'menu_principal')],
      },
    },
  });
}

async function enviarContatoSuporte(sock, jid) {
  const rt = getAssociadosRuntime();
  const msg = getMsg('f5_suporte', ASSOCIADOS_CONFIG.MSG_SUPORTE);

  const tplBtn = getMsg('f5_suporte_botao', null);
  const labelBtn = tplBtn
    ? renderTemplate(tplBtn, { tipo: rt.suporteTipo })
    : ASSOCIADOS_CONFIG.MSG_SUPORTE_BOTAO(rt.suporteTipo);

  await sock.sendMessage(jid, {
    interactive: {
      body: msg,
      footer: rt.lojaNome,
      nativeFlow: {
        buttons: [
          btnUrl(labelBtn, rt.suporteLink),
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
    if (buttonId === 'menu_associados') return enviarAreaAssociados(sock, jid, userJid, usuario);
    if (buttonId === 'associados_converter_comissao') return iniciarConversaoComissao(sock, jid, userJid, usuario);
    if (buttonId === 'associados_converter_tudo') return converterTudoComissao(sock, jid, userJid, usuario);
    if (buttonId === 'associados_confirmar_comissao') return confirmarConversaoComissao(sock, jid, userJid, usuario);
    if (buttonId === 'associados_cancelar_comissao') return cancelarConversaoComissao(sock, jid, userJid);
    if (buttonId === 'menu_suporte') return enviarContatoSuporte(sock, jid);
    if (buttonId === 'menu_principal') return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });

    const estado = estadosAssociados.get(userJid);
    if (!buttonId && textoRecebido && estado?.aguardandoValorComissao) {
      return processarValorComissao(sock, jid, userJid, textoRecebido, usuario);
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
// EXPORTS (Object.assign evita quebra em dependência circular)
// ============================================================================

Object.assign(module.exports, {
  processarFluxoAssociados,
  enviarAreaAssociados,
  iniciarConversaoComissao,
  converterTudoComissao,
  processarValorComissao,
  confirmarConversaoComissao,
  cancelarConversaoComissao,
  enviarContatoSuporte,
  gerarLinkIndicacao,
  ASSOCIADOS_CONFIG,
  estadosAssociados,
});
