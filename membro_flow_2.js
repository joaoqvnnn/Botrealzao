// membro_flow_2.js
// ============================================================================
// FLUXO 2 - ADICIONAR SALDO COM PIX AUTOMÁTICO
// ============================================================================
// Depende de: membro_flow_1 (usuário autenticado)
// ============================================================================

const { delay } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');

// ============================================================================
// CONFIGURAÇÕES (EDITÁVEIS PELO PAINEL ADMIN)
// ============================================================================
const PIX_CONFIG = {
  // -------- Valores predefinidos no menu (em centavos) --------
  VALORES_MENU: [500, 1000, 800, 2000], // R$ 5,00 | R$ 10,00 | R$ 8,00 | R$ 20,00

  // -------- Limites para valor personalizado --------
  VALOR_MINIMO: 500,   // R$ 5,00
  VALOR_MAXIMO: 50000, // R$ 500,00

  // -------- Dados da chave PIX --------
  PIX_KEY: 'pix@doguinhastore.com',  // Substitua pela sua chave real
  PIX_NOME: 'DOGUINHA STORE',
  PIX_CIDADE: 'SAO PAULO',

  // -------- Expiração do pagamento (minutos) --------
  EXPIRACAO_MINUTOS: 2,

  // -------- Tempo de simulação do processamento (ms) --------
  DELAY_GERACAO_MS: 1500,

  // ========== MENSAGENS EDITÁVEIS ==========

  MSG_MENU_PIX:
    `💸 *MENU DE OPÇÕES DE PIX* 💸\n\n` +
    `Escolha um dos valores disponíveis para recarregar sua conta ou selecione "Digite outro valor" para inserir um valor personalizado.`,

  MSG_GERANDO_PAGAMENTO:
    `⏳ *Gerando pagamento...*\n\n` +
    `Aguarde um momento enquanto criamos seu PIX.`,

  MSG_PAGAMENTO_GERADO:
    `✅ *Pagamento gerado com sucesso!*`,

  MSG_PAGAMENTO_PENDENTE: (id, valor) =>
    `⚠️ *PAGAMENTO PENDENTE!*\n\n` +
    `Desculpe, você já possui um pagamento em aberto.\n` +
    `Pague a cobrança anterior ou aguarde o vencimento para gerar um novo pagamento.\n\n` +
    `🆔 *ID:* ${id}\n` +
    `💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,

  MSG_PIX_INFO: (id, valor, vencimento, expiracaoMin) =>
    `💰 *ADICIONAR SALDO COM PIX AUTOMÁTICO* 💠\n\n` +
    `⚠️ Você está prestes a adicionar saldo ao bot!\n\n` +
    `Escaneie o QR Code acima ou utilize o código PIX enviado abaixo.\n\n` +
    `O PIX expira em ${expiracaoMin} minutos.\n\n` +
    `O saldo será creditado automaticamente após a confirmação do pagamento.\n\n` +
    `⚠️ *ADICIONE APENAS O QUE FOR USAR!*\n` +
    `Não realizamos reembolsos.\n\n` +
    `━━━━━━━━❪❃❫━━━━━━━━\n` +
    `🆔 *ID da Compra:* ${id}\n` +
    `💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}\n` +
    `📅 *Vencimento:* ${vencimento}\n` +
    `━━━━━━━━❪❃❫━━━━━━━━\n\n` +
    `🔑 *O código PIX foi enviado abaixo para facilitar o pagamento!*`,

  MSG_CODIGO_PRONTO:
    `📋 *Seu código de pagamento está pronto.*\n\n` +
    `Clique abaixo para copiar.`,

  MSG_DIGITAR_VALOR: (min, max) =>
    `💰 *ADICIONAR SALDO*\n\n` +
    `Qual valor deseja recarregar?\n\n` +
    `Informe um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.\n\n` +
    `Digite o valor desejado abaixo.\n\n` +
    `⏳ Aguardando sua resposta...`,

  MSG_VALOR_INVALIDO: (min, max) =>
    `⚠️ *Valor inválido.*\n\n` +
    `Digite um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.`,

  MSG_CANCELADO:
    `❌ *Operação cancelada com sucesso.*\n\n` +
    `Nada foi descontado do seu saldo.`,

  // Palavras que o usuário pode digitar para cancelar
  PALAVRAS_CANCELAR: ['cancelar', 'cancel', 'sair', 'voltar'],

  // Rótulos dos botões
  BOTAO_DIGITAR_OUTRO: '✏️ Digitar outro valor',
  BOTAO_MENU_PRINCIPAL: '🏠 Menu Principal',
  BOTAO_MENU_PIX: '💸 Menu PIX',
  BOTAO_COPIAR_PIX: '📋 Copiar código PIX',
  BOTAO_CANCELAR: '❌ Cancelar',
};

// ============================================================================
// ESTADO EM MEMÓRIA (substituir por DB em produção)
// ============================================================================

// Mapeia userJid -> { pagamentoPendente: { id, valor, pixCode, expiraEm } | null }
const pagamentosPendentes = new Map();

// Mapeia userJid -> { aguardandoValor: boolean, msgOriginalKey?: any }
// ⚠️ ESTE É O ESTADO EXPORTADO USADO PELO membro_flow_1
const estadosUsuario = new Map();

// ============================================================================
// UTILITÁRIOS
// ============================================================================

/**
 * Gera um ID de pagamento no padrão 12 dígitos (ex: 196812540293).
 */
function gerarIdPagamento() {
  return Math.floor(100000000000 + Math.random() * 900000000000).toString();
}

/**
 * Formata valor em centavos para "R$ X,XX".
 */
function formatarValor(centavos) {
  return `R$ ${(centavos / 100).toFixed(2).replace('.', ',')}`;
}

/**
 * CRC16-CCITT (usado pelo PIX EMV).
 */
function crc16CCITT(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if (crc & 0x8000) {
        crc = (crc << 1) ^ 0x1021;
      } else {
        crc = crc << 1;
      }
    }
  }
  return crc & 0xFFFF;
}

/**
 * Gera o código PIX EMV (BR Code) completo.
 */
function gerarPixCode({ chave, nome, cidade, valor, txid }) {
  // Helper EMV: ID (2 chars) + tamanho (2 chars) + valor
  const emv = (id, value) => {
    const len = String(value.length).padStart(2, '0');
    return id + len + value;
  };

  // Merchant Account Information (ID 26)
  const gui = emv('00', 'BR.GOV.BCB.PIX');
  const pixKey = emv('01', chave);
  const merchantAccount = emv('26', gui + pixKey);

  // Additional Data (ID 62) com TXID
  const txidLimpo = (txid || '***').replace(/[^A-Za-z0-9]/g, '').substring(0, 25) || '***';
  const additionalData = emv('62', emv('05', txidLimpo));

  // Monta payload
  let payload = '';
  payload += emv('00', '01');                                   // Payload Format Indicator
  payload += merchantAccount;                                    // Merchant Account Info
  payload += emv('52', '0000');                                  // Merchant Category Code
  payload += emv('53', '986');                                   // Transaction Currency (BRL)
  if (valor > 0) {
    payload += emv('54', (valor / 100).toFixed(2));              // Transaction Amount
  }
  payload += emv('58', 'BR');                                    // Country Code
  payload += emv('59', nome.substring(0, 25).toUpperCase());     // Merchant Name
  payload += emv('60', cidade.substring(0, 15).toUpperCase());   // Merchant City
  payload += additionalData;                                     // Additional Data
  payload += '6304';                                             // CRC placeholder

  // Calcula CRC16 e adiciona
  const crc = crc16CCITT(payload).toString(16).toUpperCase().padStart(4, '0');
  payload += crc;

  return payload;
}

/**
 * Verifica se o usuário tem um pagamento pendente e ainda não expirou.
 */
function verificarPagamentoPendente(userJid) {
  const pendente = pagamentosPendentes.get(userJid);
  if (!pendente) return null;
  if (Date.now() > pendente.expiraEm) {
    pagamentosPendentes.delete(userJid);
    return null;
  }
  return pendente;
}

/**
 * Tenta parsear um valor digitado pelo usuário (retorna em centavos ou null).
 * Aceita: "50", "50,00", "50.00", "R$ 50,00", "R$50,00".
 */
function parseValor(texto) {
  if (!texto) return null;
  const limpo = texto
    .toString()
    .replace(/R\$/gi, '')
    .replace(/\s/g, '')
    .replace(',', '.')
    .trim();

  const numero = parseFloat(limpo);
  if (isNaN(numero) || numero <= 0) return null;

  return Math.round(numero * 100);
}

// ============================================================================
// ENVIO DE MENSAGENS
// ============================================================================

/**
 * Envia o MENU PIX com valores predefinidos.
 */
async function enviarMenuPix(sock, jid) {
  const botoes = PIX_CONFIG.VALORES_MENU.map(valor => ({
    type: 'quick_reply',
    text: formatarValor(valor),
    id: `pix_valor_${valor}`,
  }));

  botoes.push({
    type: 'quick_reply',
    text: PIX_CONFIG.BOTAO_DIGITAR_OUTRO,
    id: 'pix_digitar_valor',
  });

  botoes.push({
    type: 'quick_reply',
    text: PIX_CONFIG.BOTAO_MENU_PRINCIPAL,
    id: 'menu_principal',
  });

  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_MENU_PIX,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Envia a mensagem de PAGAMENTO PENDENTE com botões.
 */
async function enviarPagamentoPendente(sock, jid, pendente) {
  const texto = PIX_CONFIG.MSG_PAGAMENTO_PENDENTE(pendente.id, pendente.valor);

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: {
        buttons: [
          { type: 'cta_copy', text: PIX_CONFIG.BOTAO_COPIAR_PIX, code: pendente.pixCode },
          { type: 'quick_reply', text: PIX_CONFIG.BOTAO_MENU_PIX, id: 'menu_pix' },
          { type: 'quick_reply', text: PIX_CONFIG.BOTAO_MENU_PRINCIPAL, id: 'menu_principal' },
        ],
      },
    },
  });
}

/**
 * Gera e envia o PIX completo (QR Code + código + botão copiar).
 */
async function gerarEEnviarPix(sock, jid, userJid, valor) {
  // 1. Envia "Gerando pagamento..."
  const msgGerando = await sock.sendMessage(jid, {
    text: PIX_CONFIG.MSG_GERANDO_PAGAMENTO,
  });

  // 2. Simula tempo de processamento
  await delay(PIX_CONFIG.DELAY_GERACAO_MS);

  // 3. Gera ID e código PIX
  const idPagamento = gerarIdPagamento();
  const pixCode = gerarPixCode({
    chave: PIX_CONFIG.PIX_KEY,
    nome: PIX_CONFIG.PIX_NOME,
    cidade: PIX_CONFIG.PIX_CIDADE,
    valor,
    txid: idPagamento,
  });

  // 4. Edita "Gerando pagamento" → "Pagamento gerado com sucesso"
  try {
    await sock.sendMessage(jid, {
      text: PIX_CONFIG.MSG_PAGAMENTO_GERADO,
      edit: msgGerando.key,
    });
  } catch (e) {
    console.warn('[PIX] Erro ao editar mensagem:', e.message);
  }

  // 5. Calcula vencimento
  const agora = new Date();
  const vencimento = new Date(agora.getTime() + PIX_CONFIG.EXPIRACAO_MINUTOS * 60000);
  const dataVenc = vencimento.toLocaleDateString('pt-BR');
  const horaVenc = vencimento.toLocaleTimeString('pt-BR', { hour12: false });
  const vencimentoStr = `${dataVenc}, às ${horaVenc}`;

  // 6. Gera QR Code (imagem) a partir do código PIX
  let qrBuffer;
  try {
    qrBuffer = await QRCode.toBuffer(pixCode, {
      type: 'png',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
  } catch (e) {
    console.error('[PIX] Erro ao gerar QR Code:', e.message);
    qrBuffer = null;
  }

  // 7. Envia mensagem com QR Code + texto informativo
  const textoPix = PIX_CONFIG.MSG_PIX_INFO(idPagamento, valor, vencimentoStr, PIX_CONFIG.EXPIRACAO_MINUTOS);

  if (qrBuffer) {
    await sock.sendMessage(jid, {
      image: qrBuffer,
      caption: textoPix,
      mimetype: 'image/png',
    });
  } else {
    // Fallback: envia só o texto se o QR falhar
    await sock.sendMessage(jid, { text: textoPix });
  }

  // 8. Envia mensagem separada com botão cta_copy para copiar o código
  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_CODIGO_PRONTO,
      nativeFlow: {
        buttons: [
          { type: 'cta_copy', text: PIX_CONFIG.BOTAO_COPIAR_PIX, code: pixCode },
        ],
      },
    },
  });

  // 9. Salva o pagamento como pendente
  const pagamento = {
    id: idPagamento,
    valor,
    pixCode,
    expiraEm: vencimento.getTime(),
    criadoEm: agora.getTime(),
  };
  pagamentosPendentes.set(userJid, pagamento);

  // 10. Agenda limpeza automática após expiração
  setTimeout(() => {
    const atual = pagamentosPendentes.get(userJid);
    if (atual && atual.id === idPagamento) {
      pagamentosPendentes.delete(userJid);
    }
  }, PIX_CONFIG.EXPIRACAO_MINUTOS * 60000 + 5000);

  return pagamento;
}

/**
 * Envia a mensagem "Digite o valor" com botão Cancelar.
 */
async function enviarPedirValor(sock, jid) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_DIGITAR_VALOR(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: PIX_CONFIG.BOTAO_CANCELAR, id: 'pix_cancelar' },
        ],
      },
    },
  });
}

/**
 * Envia a mensagem de cancelamento.
 */
async function enviarCancelado(sock, jid) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_CANCELADO,
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: PIX_CONFIG.BOTAO_MENU_PRINCIPAL, id: 'menu_principal' },
        ],
      },
    },
  });
}

// ============================================================================
// HANDLER PRINCIPAL DO FLUXO 2
// ============================================================================

/**
 * Processa todas as interações do fluxo de Adicionar Saldo.
 *
 * @param {object} sock    - Instância do Baileys
 * @param {string} jid     - JID do chat (remoteJid)
 * @param {string} userJid - JID normalizado do usuário
 * @param {string|null} buttonId - ID do botão clicado (se houver)
 * @param {string} texto   - Texto da mensagem (se houver)
 * @param {object} msgKey  - Chave da mensagem original
 */
async function processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey) {
  try {
    // ---------- 1. Clique em "Adicionar Saldo" no menu principal ----------
    if (buttonId === 'menu_adicionar_saldo') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) {
        await enviarPagamentoPendente(sock, jid, pendente);
        return;
      }
      await enviarMenuPix(sock, jid);
      return;
    }

    // ---------- 2. Clique em "Menu PIX" (voltar ao menu de valores) ----------
    if (buttonId === 'menu_pix') {
      await enviarMenuPix(sock, jid);
      return;
    }

    // ---------- 3. Clique em um valor predefinido (pix_valor_500 etc.) ----------
    if (buttonId && buttonId.startsWith('pix_valor_')) {
      const valor = parseInt(buttonId.replace('pix_valor_', ''), 10);
      if (isNaN(valor) || valor <= 0) {
        await sock.sendMessage(jid, { text: '⚠️ Valor inválido.' });
        return;
      }

      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) {
        await enviarPagamentoPendente(sock, jid, pendente);
        return;
      }
      await gerarEEnviarPix(sock, jid, userJid, valor);
      return;
    }

    // ---------- 4. Clique em "Digitar outro valor" ----------
    if (buttonId === 'pix_digitar_valor') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) {
        await enviarPagamentoPendente(sock, jid, pendente);
        return;
      }

      // Marca o usuário como aguardando valor
      estadosUsuario.set(userJid, { aguardandoValor: true, msgOriginalKey: msgKey });
      await enviarPedirValor(sock, jid);
      return;
    }

    // ---------- 5. Clique em "Cancelar" ----------
    if (buttonId === 'pix_cancelar') {
      estadosUsuario.delete(userJid);
      await enviarCancelado(sock, jid);
      return;
    }

    // ---------- 6. Texto digitado quando aguardandoValor ----------
    const estado = estadosUsuario.get(userJid);
    if (estado && estado.aguardandoValor && texto) {
      const textoLimpo = texto.trim().toLowerCase();

      // 6a. Verifica se é palavra de cancelamento
      if (PIX_CONFIG.PALAVRAS_CANCELAR.some(p => textoLimpo === p || textoLimpo.includes(p))) {
        estadosUsuario.delete(userJid);
        await enviarCancelado(sock, jid);
        return;
      }

      // 6b. Tenta parsear como valor
      const valor = parseValor(texto);
      if (valor === null || valor < PIX_CONFIG.VALOR_MINIMO || valor > PIX_CONFIG.VALOR_MAXIMO) {
        // Valor inválido: envia mensagem sem botões, mantém estado ativo
        await sock.sendMessage(jid, {
          text: PIX_CONFIG.MSG_VALOR_INVALIDO(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
        });
        return;
      }

      // 6c. Valor válido: remove estado e verifica pendência
      estadosUsuario.delete(userJid);
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) {
        await enviarPagamentoPendente(sock, jid, pendente);
        return;
      }
      await gerarEEnviarPix(sock, jid, userJid, valor);
      return;
    }

    // ---------- 7. Menu Principal (delega para flow 1) ----------
    if (buttonId === 'menu_principal') {
      // O flow 1 intercepta esse botão antes de chegar aqui.
      // Se chegou aqui, é porque foi chamado manualmente.
      await sock.sendMessage(jid, { text: '🏠 Retornando ao menu principal...' });
      return;
    }

    // ---------- 8. Fallback ----------
    // Se o usuário clicou em algo desconhecido dentro do fluxo PIX
    if (buttonId) {
      await enviarMenuPix(sock, jid);
    }

  } catch (error) {
    console.error('[FLOW2] Erro:', error);
    try {
      await sock.sendMessage(jid, {
        text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.',
      });
    } catch (e) { /* ignore */ }
  }
}

// ============================================================================
// EXPORTS
// ============================================================================
module.exports = {
  processarFluxoAdicionarSaldo,
  enviarMenuPix,
  enviarPagamentoPendente,
  gerarEEnviarPix,
  verificarPagamentoPendente,
  gerarPixCode,
  gerarIdPagamento,
  parseValor,
  formatarValor,
  pagamentosPendentes,
  estadosUsuario,          // ← IMPORTANTE para o flow 1
  PIX_CONFIG,
};
