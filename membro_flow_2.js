// membro_flow_2.js
const { delay } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const zlib = require('zlib');

const PIX_CONFIG = {
  VALORES_MENU: [500, 1000, 800, 2000],
  VALOR_MINIMO: 500,
  VALOR_MAXIMO: 50000,
  PIX_KEY: process.env.PIX_KEY || 'pix@doguinhastore.com',
  PIX_NOME: 'DOGUINHA STORE',
  PIX_CIDADE: 'SAO PAULO',
  EXPIRACAO_MINUTOS: 2,
  DELAY_GERACAO_MS: 1200,
  MSG_MENU_PIX: `💸 *MENU DE OPÇÕES DE PIX* 💸\n\nEscolha um dos valores disponíveis para recarregar sua conta ou selecione "Digite outro valor" para inserir um valor personalizado.`,
  MSG_GERANDO_PAGAMENTO: `⏳ *Gerando pagamento...*\n\nAguarde um momento enquanto criamos seu PIX.`,
  MSG_PAGAMENTO_GERADO: `✅ *Pagamento gerado com sucesso!*`,
  MSG_PAGAMENTO_PENDENTE: (id, valor) =>
    `⚠️ *PAGAMENTO PENDENTE!*\n\nDesculpe, você já possui um pagamento em aberto.\nPague a cobrança anterior ou aguarde o vencimento para gerar um novo pagamento.\n\n🆔 *ID:* ${id}\n💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,
  MSG_PIX_INFO: (id, valor, vencimento, expiracaoMin) =>
    `💰 *ADICIONAR SALDO COM PIX AUTOMÁTICO* 💠\n\n⚠️ Você está prestes a adicionar saldo ao bot!\n\nEscaneie o QR Code acima ou utilize o código PIX enviado abaixo.\n\nO PIX expira em ${expiracaoMin} minutos.\n\nO saldo será creditado automaticamente após a confirmação do pagamento.\n\n⚠️ *ADICIONE APENAS O QUE FOR USAR!*\nNão realizamos reembolsos.\n\n━━━━━━━━❪❃❫━━━━━━━━\n🆔 *ID da Compra:* ${id}\n💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}\n📅 *Vencimento:* ${vencimento}\n━━━━━━━━❪❃❫━━━━━━━━\n\n🔑 *O código PIX foi enviado abaixo para facilitar o pagamento!*`,
  MSG_CODIGO_PRONTO: `📋 *Seu código de pagamento está pronto.*\n\nClique abaixo para copiar.`,
  MSG_DIGITAR_VALOR: (min, max) =>
    `💰 *ADICIONAR SALDO*\n\nQual valor deseja recarregar?\n\nInforme um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.\n\nDigite o valor desejado abaixo.\n\n⏳ Aguardando sua resposta...`,
  MSG_VALOR_INVALIDO: (min, max) =>
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.`,
  MSG_CANCELADO: `❌ *Operação cancelada com sucesso.*\n\nNada foi descontado do seu saldo.`,
  PALAVRAS_CANCELAR: ['cancelar', 'cancel', 'sair', 'voltar'],
  BOTAO_DIGITAR_OUTRO: '✏️ Digitar outro valor',
  BOTAO_MENU_PRINCIPAL: '🏠 Menu Principal',
  BOTAO_MENU_PIX: '💸 Menu PIX',
  BOTAO_COPIAR_PIX: '📋 Copiar código',
  BOTAO_CANCELAR: '❌ Cancelar',
};

const pagamentosPendentes = new Map();
const estadosUsuario = new Map();

// ============================================================================
// GERADOR DE BANNER ESCURO LIMPO (PNG nativo, sem quadrado verde)
// ============================================================================

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function gerarBannerPng(titulo = 'DOGUINHA STORE') {
  const w = 600, h = 140;
  const raw = Buffer.alloc((w * 4 + 1) * h);

  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      // Fundo escuro (#0b141a) com borda fina verde-água
      let r = 11, g = 20, b = 26;
      if (y < 4 || y > h - 5 || x < 4 || x > w - 5) { r = 0; g = 168; b = 132; }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }

  // Ícone de clipboard à esquerda (x 36..100, y 34..106)
  for (let y = 34; y <= 106; y++) {
    for (let x = 36; x <= 100; x++) {
      const borda = (x <= 39 || x >= 97 || y <= 37 || y >= 103);
      const clipe = (x >= 54 && x <= 82 && y >= 28 && y <= 38);
      const linha = (x >= 48 && x <= 88 && y >= 56 && y <= 60) ||
                    (x >= 48 && x <= 78 && y >= 72 && y <= 76);
      if (borda || clipe || linha) {
        const i = (y * (w * 4 + 1)) + 1 + x * 4;
        raw[i] = 83; raw[i + 1] = 189; raw[i + 2] = 235; raw[i + 3] = 255;
      }
    }
  }

  // Faixa decorativa azul ao lado do título
  for (let y = 46; y <= 94; y++) {
    for (let x = 124; x <= 128; x++) {
      const i = (y * (w * 4 + 1)) + 1 + x * 4;
      raw[i] = 83; raw[i + 1] = 189; raw[i + 2] = 235; raw[i + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const PIX_BANNER_PNG = gerarBannerPng('PIX');

// ============================================================================
// UTILITÁRIOS
// ============================================================================

function gerarIdPagamento() {
  return Math.floor(100000000000 + Math.random() * 900000000000).toString();
}

function formatarValor(centavos) {
  return `R$ ${(centavos / 100).toFixed(2).replace('.', ',')}`;
}

function limparAscii(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9@._\- ]/g, '').trim();
}

function crc16CCITT(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
  }
  return crc & 0xFFFF;
}

function gerarPixCode({ chave, nome, cidade, valor, txid }) {
  const emv = (id, value) => {
    const v = String(value);
    return id + String(v.length).padStart(2, '0') + v;
  };
  const chaveLimpa = limparAscii(chave);
  const nomeLimpo = limparAscii(nome).toUpperCase().substring(0, 25);
  const cidadeLimpa = limparAscii(cidade).toUpperCase().substring(0, 15);
  const txidLimpo = (txid || '***').replace(/[^A-Za-z0-9]/g, '').substring(0, 25) || '***';
  const gui = emv('00', 'BR.GOV.BCB.PIX');
  const pixKey = emv('01', chaveLimpa);
  const merchantAccount = emv('26', gui + pixKey);
  const additionalData = emv('62', emv('05', txidLimpo));
  let payload = '';
  payload += emv('00', '01');
  payload += merchantAccount;
  payload += emv('52', '0000');
  payload += emv('53', '986');
  if (valor > 0) payload += emv('54', (valor / 100).toFixed(2));
  payload += emv('58', 'BR');
  payload += emv('59', nomeLimpo);
  payload += emv('60', cidadeLimpa);
  payload += additionalData;
  payload += '6304';
  const crc = crc16CCITT(payload).toString(16).toUpperCase().padStart(4, '0');
  return payload + crc;
}

function verificarPagamentoPendente(userJid) {
  const pendente = pagamentosPendentes.get(userJid);
  if (!pendente) return null;
  if (Date.now() > pendente.expiraEm) {
    pagamentosPendentes.delete(userJid);
    return null;
  }
  return pendente;
}

function parseValor(texto) {
  if (!texto) return null;
  const limpo = texto.toString().replace(/R\$/gi, '').replace(/\s/g, '').replace(',', '.').trim();
  const numero = parseFloat(limpo);
  if (isNaN(numero) || numero <= 0) return null;
  return Math.round(numero * 100);
}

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
// ENVIO DE MENSAGENS
// ============================================================================

async function enviarMenuPix(sock, jid) {
  const botoes = PIX_CONFIG.VALORES_MENU.map(valor =>
    btnReply(formatarValor(valor), `pix_valor_${valor}`)
  );
  botoes.push(btnReply(PIX_CONFIG.BOTAO_DIGITAR_OUTRO, 'pix_digitar_valor'));
  botoes.push(btnReply(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'));

  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_MENU_PIX,
      footer: PIX_CONFIG.PIX_NOME,
      nativeFlow: { buttons: botoes },
    },
  });
}

async function enviarPagamentoPendente(sock, jid, pendente) {
  await sock.sendMessage(jid, {
    interactive: {
      header: {
        image: PIX_BANNER_PNG,
        mimetype: 'image/png',
        hasMediaAttachment: true,
      },
      body: PIX_CONFIG.MSG_PAGAMENTO_PENDENTE(pendente.id, pendente.valor),
      footer: PIX_CONFIG.PIX_NOME,
      nativeFlow: {
        buttons: [
          btnCopy(PIX_CONFIG.BOTAO_COPIAR_PIX, pendente.pixCode),
          btnReply(PIX_CONFIG.BOTAO_MENU_PIX, 'menu_pix'),
          btnReply(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'),
        ],
        copyButtonFormat: 'wrapped',
      },
    },
  });
}

async function gerarEEnviarPix(sock, jid, userJid, valor) {
  const msgGerando = await sock.sendMessage(jid, { text: PIX_CONFIG.MSG_GERANDO_PAGAMENTO });
  await delay(PIX_CONFIG.DELAY_GERACAO_MS);

  const idPagamento = gerarIdPagamento();
  const pixCode = gerarPixCode({
    chave: PIX_CONFIG.PIX_KEY,
    nome: PIX_CONFIG.PIX_NOME,
    cidade: PIX_CONFIG.PIX_CIDADE,
    valor,
    txid: idPagamento,
  });

  try {
    await sock.sendMessage(jid, { text: PIX_CONFIG.MSG_PAGAMENTO_GERADO, edit: msgGerando.key });
  } catch (_) {}

  const agora = new Date();
  const vencimento = new Date(agora.getTime() + PIX_CONFIG.EXPIRACAO_MINUTOS * 60000);
  const dataVenc = vencimento.toLocaleDateString('pt-BR');
  const horaVenc = vencimento.toLocaleTimeString('pt-BR', { hour12: false });
  const vencimentoStr = `${dataVenc}, às ${horaVenc}`;

  let qrBuffer = null;
  try {
    qrBuffer = await QRCode.toBuffer(pixCode, { type: 'png', width: 512, margin: 2, errorCorrectionLevel: 'M' });
  } catch (_) {}

  const textoPix = PIX_CONFIG.MSG_PIX_INFO(idPagamento, valor, vencimentoStr, PIX_CONFIG.EXPIRACAO_MINUTOS);

  if (qrBuffer) {
    await sock.sendMessage(jid, { image: qrBuffer, caption: textoPix, mimetype: 'image/png' });
  } else {
    await sock.sendMessage(jid, { text: textoPix });
  }

  // Banner escuro limpo + botão Copiar código embaixo
  await sock.sendMessage(jid, {
    interactive: {
      header: {
        image: PIX_BANNER_PNG,
        mimetype: 'image/png',
        hasMediaAttachment: true,
      },
      body: PIX_CONFIG.MSG_CODIGO_PRONTO,
      footer: PIX_CONFIG.PIX_NOME,
      nativeFlow: {
        buttons: [btnCopy(PIX_CONFIG.BOTAO_COPIAR_PIX, pixCode)],
        copyButtonFormat: 'wrapped',
      },
    },
  });

  const pagamento = { id: idPagamento, valor, pixCode, expiraEm: vencimento.getTime(), criadoEm: agora.getTime() };
  pagamentosPendentes.set(userJid, pagamento);
  setTimeout(() => {
    const atual = pagamentosPendentes.get(userJid);
    if (atual && atual.id === idPagamento) pagamentosPendentes.delete(userJid);
  }, PIX_CONFIG.EXPIRACAO_MINUTOS * 60000 + 5000);

  return pagamento;
}

async function enviarPedirValor(sock, jid) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_DIGITAR_VALOR(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
      footer: PIX_CONFIG.PIX_NOME,
      nativeFlow: { buttons: [btnReply(PIX_CONFIG.BOTAO_CANCELAR, 'pix_cancelar')] },
    },
  });
}

async function enviarCancelado(sock, jid) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_CANCELADO,
      footer: PIX_CONFIG.PIX_NOME,
      nativeFlow: { buttons: [btnReply(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal')] },
    },
  });
}

// ============================================================================
// HANDLER PRINCIPAL
// ============================================================================

async function processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey) {
  try {
    if (buttonId === 'menu_adicionar_saldo') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return enviarMenuPix(sock, jid);
    }
    if (buttonId === 'menu_pix') return enviarMenuPix(sock, jid);

    if (buttonId && buttonId.startsWith('pix_valor_')) {
      const valor = parseInt(buttonId.replace('pix_valor_', ''), 10);
      if (isNaN(valor) || valor <= 0) return sock.sendMessage(jid, { text: '⚠️ Valor inválido.' });
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return gerarEEnviarPix(sock, jid, userJid, valor);
    }

    if (buttonId === 'pix_digitar_valor') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      estadosUsuario.set(userJid, { aguardandoValor: true, msgOriginalKey: msgKey });
      return enviarPedirValor(sock, jid);
    }

    if (buttonId === 'pix_cancelar') {
      estadosUsuario.delete(userJid);
      return enviarCancelado(sock, jid);
    }

    const estado = estadosUsuario.get(userJid);
    if (estado && estado.aguardandoValor && texto) {
      const textoLimpo = texto.trim().toLowerCase();
      if (PIX_CONFIG.PALAVRAS_CANCELAR.some(p => textoLimpo === p || textoLimpo.includes(p))) {
        estadosUsuario.delete(userJid);
        return enviarCancelado(sock, jid);
      }
      const valor = parseValor(texto);
      if (valor === null || valor < PIX_CONFIG.VALOR_MINIMO || valor > PIX_CONFIG.VALOR_MAXIMO) {
        return sock.sendMessage(jid, { text: PIX_CONFIG.MSG_VALOR_INVALIDO(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO) });
      }
      estadosUsuario.delete(userJid);
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return gerarEEnviarPix(sock, jid, userJid, valor);
    }

    if (buttonId === 'menu_principal') return sock.sendMessage(jid, { text: '🏠 Retornando ao menu principal...' });
    if (buttonId) return enviarMenuPix(sock, jid);
  } catch (error) {
    console.error('[FLOW2] Erro:', error);
    try { await sock.sendMessage(jid, { text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.' }); } catch (_) {}
  }
}

module.exports = {
  processarFluxoAdicionarSaldo,
  enviarMenuPix,
  enviarPagamentoPendente,
  gerarEEnviarPix,
  verificarPagamentoPendente,
  gerarPixCode,
  gerarBannerPng,
  gerarIdPagamento,
  parseValor,
  formatarValor,
  pagamentosPendentes,
  estadosUsuario,
  PIX_CONFIG,
};
