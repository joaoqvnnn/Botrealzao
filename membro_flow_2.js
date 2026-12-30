// membro_flow_2.js
// ============================================================================
// FLUXO 2 — ADICIONAR SALDO COM PIX AUTOMÁTICO
// ============================================================================

const { delay } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const adminStore = require('./admin_store');

let painel3 = null, painel4 = null;
try { painel3 = require('./painel_flow_3'); } catch (_) {}
try { painel4 = require('./painel_flow_4'); } catch (_) {}

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const PENDENTES_FILE = path.join(AUTH_FOLDER, 'pagamentos_pendentes.json');

// ============================================================================
// CONFIGURAÇÕES PADRÃO (sobrescritas por admin_store/painel3)
// ============================================================================

const PIX_CONFIG = {
  VALORES_MENU: [500, 1000, 800, 2000],
  VALOR_MINIMO: 500,
  VALOR_MAXIMO: 50000,

  PIX_KEY: process.env.PIX_KEY || 'pix@doguinhastore.com',
  PIX_NOME: 'DOGUINHA STORE',
  PIX_CIDADE: 'SAO PAULO',

  EXPIRACAO_MINUTOS: 2,
  DELAY_GERACAO_MS: 1200,

  MSG_MENU_PIX:
    `💸 *MENU DE OPÇÕES DE PIX* 💸\n\n` +
    `Escolha um dos valores disponíveis para recarregar sua conta ou selecione "Digite outro valor" para inserir um valor personalizado.`,

  MSG_GERANDO_PAGAMENTO:
    `⏳ *Gerando pagamento...*\n\nAguarde um momento enquanto criamos seu PIX.`,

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
    `📋 *Seu código de pagamento está pronto.*\n\nClique abaixo para copiar.`,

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
    `❌ *Operação cancelada com sucesso.*\n\nNada foi descontado do seu saldo.`,

  PALAVRAS_CANCELAR: ['cancelar', 'cancel', 'sair', 'voltar'],

  BOTAO_DIGITAR_OUTRO: '✏️ Digitar outro valor',
  BOTAO_MENU_PRINCIPAL: '🏠 Menu Principal',
  BOTAO_MENU_PIX: '💸 Menu PIX',
  BOTAO_COPIAR_PIX: '📋 Copiar código',
  BOTAO_CANCELAR: '❌ Cancelar',
};

// ============================================================================
// ESTADO EM MEMÓRIA / PERSISTÊNCIA
// ============================================================================

const pagamentosPendentes = new Map(); // userJid -> { id, valor, pixCode, expiraEm, criadoEm }
const estadosUsuario = new Map();      // userJid -> { aguardandoValor: true, ... }

function carregarPendentes() {
  try {
    if (fs.existsSync(PENDENTES_FILE)) {
      const data = JSON.parse(fs.readFileSync(PENDENTES_FILE, 'utf8'));
      const agora = Date.now();
      for (const [k, v] of Object.entries(data || {})) {
        if (v && v.expiraEm && v.expiraEm > agora) {
          pagamentosPendentes.set(k, v);
        }
      }
    }
  } catch (e) {
    console.warn('[FLOW2] Erro ao carregar pagamentos_pendentes.json:', e.message);
  }
}

function salvarPendentes() {
  try {
    const dir = path.dirname(PENDENTES_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [k, v] of pagamentosPendentes.entries()) obj[k] = v;
    fs.writeFileSync(PENDENTES_FILE, JSON.stringify(obj, null, 2));
  } catch (e) {
    console.warn('[FLOW2] Erro ao salvar pagamentos_pendentes.json:', e.message);
  }
}

carregarPendentes();

// ============================================================================
// LEITURA DINÂMICA DO ADMIN_STORE + PAINEL 4
// ============================================================================

function getPixRuntime() {
  const cfg = adminStore.getConfig();
  const p = cfg?.pix || {};

  return {
    chave: p.chave || PIX_CONFIG.PIX_KEY,
    nome: p.nome || PIX_CONFIG.PIX_NOME,
    cidade: p.cidade || PIX_CONFIG.PIX_CIDADE,
    valoresMenu: Array.isArray(p.valoresMenu) && p.valoresMenu.length
      ? p.valoresMenu
      : PIX_CONFIG.VALORES_MENU,
    valorMinimo: typeof p.valorMinimo === 'number' ? p.valorMinimo : PIX_CONFIG.VALOR_MINIMO,
    valorMaximo: typeof p.valorMaximo === 'number' ? p.valorMaximo : PIX_CONFIG.VALOR_MAXIMO,
    expiracaoMinutos: typeof p.expiracaoMinutos === 'number' ? p.expiracaoMinutos : PIX_CONFIG.EXPIRACAO_MINUTOS,
  };
}

function getMsg(key, fallbackFn) {
  if (painel4?.getMsg) {
    const m = painel4.getMsg(key);
    if (m) return m;
  }
  return typeof fallbackFn === 'function' ? fallbackFn() : (fallbackFn || '');
}

function getLabel(id, fallback) {
  if (painel4?.obterLabelBotao) {
    const l = painel4.obterLabelBotao(id, fallback);
    if (l) return l;
  }
  return fallback;
}

// ============================================================================
// BANNER PNG ESCURO LIMPO (evita quadrado verde gigante e mantém botão embaixo)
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

function gerarBannerPng() {
  const w = 600, h = 140;
  const raw = Buffer.alloc((w * 4 + 1) * h);

  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      let r = 11, g = 20, b = 26;
      // borda fina azul-petróleo
      if (y < 4 || y > h - 5 || x < 4 || x > w - 5) {
        r = 0; g = 168; b = 132;
      }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }

  // Ícone de clipboard (x 36..100, y 34..106)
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

  // Faixa lateral azul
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

const PIX_BANNER_PNG = gerarBannerPng();

// ============================================================================
// UTILITÁRIOS PIX
// ============================================================================

function gerarIdPagamento() {
  return Math.floor(100000000000 + Math.random() * 900000000000).toString();
}

function formatarValor(centavos) {
  return `R$ ${(Number(centavos) / 100).toFixed(2).replace('.', ',')}`;
}

function limparAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9@._\- ]/g, '')
    .trim();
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
    salvarPendentes();
    return null;
  }
  return pendente;
}

function parseValor(texto) {
  if (!texto) return null;
  const limpo = String(texto)
    .replace(/R\$/gi, '')
    .replace(/\s/g, '')
    .replace(',', '.')
    .trim();
  const numero = parseFloat(limpo);
  if (isNaN(numero) || numero <= 0) return null;
  return Math.round(numero * 100);
}

// ============================================================================
// BOTÕES COMPATÍVEIS COM iOS + LABELS DINÂMICOS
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

function btnCopy(text, code) {
  const label = getLabel('btn_copiar_pix', text);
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

async function enviarMenuPix(sock, jid) {
  const pix = getPixRuntime();
  const msgMenu = getMsg('f2_menu_pix', PIX_CONFIG.MSG_MENU_PIX);
  const msgGerando = getMsg('f2_gerando', PIX_CONFIG.MSG_GERANDO_PAGAMENTO);
  const msgCodigo = getMsg('f2_codigo_pronto', PIX_CONFIG.MSG_CODIGO_PRONTO);
  const msgCancelado = getMsg('f2_cancelado', PIX_CONFIG.MSG_CANCELADO);

  PIX_CONFIG.MSG_MENU_PIX = msgMenu;
  PIX_CONFIG.MSG_GERANDO_PAGAMENTO = msgGerando;
  PIX_CONFIG.MSG_CODIGO_PRONTO = msgCodigo;
  PIX_CONFIG.MSG_CANCELADO = msgCancelado;

  const botoes = pix.valoresMenu.map(valor =>
    btnReply(formatarValor(valor), `pix_valor_${valor}`)
  );
  botoes.push(btnReply(PIX_CONFIG.BOTAO_DIGITAR_OUTRO, 'pix_digitar_valor'));
  botoes.push(btnReply(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'));

  await sock.sendMessage(jid, {
    interactive: {
      body: msgMenu,
      footer: pix.nome || PIX_CONFIG.PIX_NOME,
      nativeFlow: { buttons: botoes },
    },
  });
}

async function enviarPagamentoPendente(sock, jid, pendente) {
  const pix = getPixRuntime();
  const tpl = getMsg('f2_pendente', null);
  const texto = tpl
    ? (painel4?.render
        ? painel4.render(tpl, { id: pendente.id, valor: formatarValor(pendente.valor).replace('R$ ', '') })
        : PIX_CONFIG.MSG_PAGAMENTO_PENDENTE(pendente.id, pendente.valor))
    : PIX_CONFIG.MSG_PAGAMENTO_PENDENTE(pendente.id, pendente.valor);

  await sock.sendMessage(jid, {
    interactive: {
      header: {
        image: PIX_BANNER_PNG,
        mimetype: 'image/png',
        hasMediaAttachment: true,
      },
      body: texto,
      footer: pix.nome || PIX_CONFIG.PIX_NOME,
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
  const pix = getPixRuntime();
  const msgGerando = getMsg('f2_gerando', PIX_CONFIG.MSG_GERANDO_PAGAMENTO);
  const msgGerado = getMsg('f2_gerado', PIX_CONFIG.MSG_PAGAMENTO_GERADO);

  const msgGerandoResp = await sock.sendMessage(jid, { text: msgGerando });
  await delay(PIX_CONFIG.DELAY_GERACAO_MS);

  const idPagamento = gerarIdPagamento();
  const pixCode = gerarPixCode({
    chave: pix.chave,
    nome: pix.nome,
    cidade: pix.cidade,
    valor,
    txid: idPagamento,
  });

  try {
    await sock.sendMessage(jid, {
      text: msgGerado,
      edit: msgGerandoResp.key,
    });
  } catch (_) {}

  const agora = new Date();
  const expMin = pix.expiracaoMinutos || 2;
  const vencimento = new Date(agora.getTime() + expMin * 60000);
  const dataVenc = vencimento.toLocaleDateString('pt-BR');
  const horaVenc = vencimento.toLocaleTimeString('pt-BR', { hour12: false });
  const vencimentoStr = `${dataVenc}, às ${horaVenc}`;

  let qrBuffer = null;
  try {
    qrBuffer = await QRCode.toBuffer(pixCode, {
      type: 'png',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
  } catch (_) {}

  const tplInfo = getMsg('f2_pix_info', null);
  const textoPix = tplInfo && painel4?.render
    ? painel4.render(tplInfo, {
        id: idPagamento,
        valor: formatarValor(valor).replace('R$ ', ''),
        vencimento: vencimentoStr,
        expiracao: expMin,
      })
    : PIX_CONFIG.MSG_PIX_INFO(idPagamento, valor, vencimentoStr, expMin);

  if (qrBuffer) {
    await sock.sendMessage(jid, {
      image: qrBuffer,
      caption: textoPix,
      mimetype: 'image/png',
    });
  } else {
    await sock.sendMessage(jid, { text: textoPix });
  }

  // Botão Copiar código embaixo (banner escuro + wrapped)
  const msgCodigo = getMsg('f2_codigo_pronto', PIX_CONFIG.MSG_CODIGO_PRONTO);
  await sock.sendMessage(jid, {
    interactive: {
      header: {
        image: PIX_BANNER_PNG,
        mimetype: 'image/png',
        hasMediaAttachment: true,
      },
      body: msgCodigo,
      footer: pix.nome || PIX_CONFIG.PIX_NOME,
      nativeFlow: {
        buttons: [btnCopy(PIX_CONFIG.BOTAO_COPIAR_PIX, pixCode)],
        copyButtonFormat: 'wrapped',
      },
    },
  });

  const pagamento = {
    id: idPagamento,
    valor,
    pixCode,
    expiraEm: vencimento.getTime(),
    criadoEm: agora.getTime(),
  };
  pagamentosPendentes.set(userJid, pagamento);
  salvarPendentes();

  setTimeout(() => {
    const atual = pagamentosPendentes.get(userJid);
    if (atual && atual.id === idPagamento) {
      pagamentosPendentes.delete(userJid);
      salvarPendentes();
    }
  }, expMin * 60000 + 5000);

  return pagamento;
}

async function enviarPedirValor(sock, jid) {
  const pix = getPixRuntime();
  const msg = getMsg('f2_digitar_valor', null);
  const texto = msg && painel4?.render
    ? painel4.render(msg, {
        min: formatarValor(pix.valorMinimo).replace('R$ ', ''),
        max: formatarValor(pix.valorMaximo).replace('R$ ', ''),
      })
    : PIX_CONFIG.MSG_DIGITAR_VALOR(pix.valorMinimo, pix.valorMaximo);

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      footer: pix.nome || PIX_CONFIG.PIX_NOME,
      nativeFlow: {
        buttons: [btnReply(PIX_CONFIG.BOTAO_CANCELAR, 'pix_cancelar')],
      },
    },
  });
}

async function enviarCancelado(sock, jid) {
  const pix = getPixRuntime();
  const msg = getMsg('f2_cancelado', PIX_CONFIG.MSG_CANCELADO);
  await sock.sendMessage(jid, {
    interactive: {
      body: msg,
      footer: pix.nome || PIX_CONFIG.PIX_NOME,
      nativeFlow: {
        buttons: [btnReply(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal')],
      },
    },
  });
}

// ============================================================================
// CONFIRMAÇÃO DE PAGAMENTO (crédito + bônus + afiliado + estatísticas)
// ============================================================================

/**
 * Confirma um PIX e credita o saldo no usuário.
 * Pode ser chamada por webhook do Mercado Pago, comando admin ou auto-confirmação.
 */
async function confirmarPagamentoPix(sock, userJid, idPagamentoOuUser, usuarioObj = null) {
  try {
    const pendente = pagamentosPendentes.get(userJid);
    if (!pendente) {
      return { ok: false, erro: 'Nenhum pagamento pendente para este usuário.' };
    }

    const id = pendente.id;
    const valor = pendente.valor;

    // Remove pendente
    pagamentosPendentes.delete(userJid);
    salvarPendentes();

    // Se o módulo membro_flow_1 foi injetado em H (ou tem usuários globais), tenta achar o usuário
    let usuario = usuarioObj;
    if (!usuario) {
      const usuarios = global.__USUARIOS_MAP__;
      if (usuarios && usuarios.has(userJid)) usuario = usuarios.get(userJid);
    }

    if (!usuario) {
      return { ok: false, erro: 'Usuário não encontrado para creditar.' };
    }

    const saldoAnterior = Number(usuario.saldo || 0);
    usuario.saldo = saldoAnterior + valor;

    // Estatísticas
    try { adminStore.registrarPix(valor); } catch (_) {}

    // Bônus de depósito
    let bonusAplicado = 0;
    try {
      const bonus = painel3?.calcularBonusDeposito?.(valor) || 0;
      if (bonus > 0) {
        usuario.bonus = (usuario.bonus || 0) + bonus;
        bonusAplicado = bonus;
      }
    } catch (_) {}

    // Comissão de afiliado
    let comissaoAplicada = 0;
    try {
      const comissao = painel3?.calcularComissaoAfiliado?.(valor) || 0;
      if (comissao > 0 && usuario.indicador) {
        const indKey = String(usuario.indicador);
        const usuarios = global.__USUARIOS_MAP__;
        if (usuarios && typeof usuarios.entries === 'function') {
          for (const [k, u] of usuarios.entries()) {
            const num = String(u.numero || '');
            const ids = u.identidades ? Array.from(u.identidades).join(',') : '';
            if (k.includes(indKey) || num.includes(indKey) || ids.includes(indKey)) {
              u.comissoes = (u.comissoes || 0) + comissao;
              comissaoAplicada = comissao;
              break;
            }
          }
        }
      }
    } catch (_) {}

    // Notifica usuário
    const pix = getPixRuntime();
    const texto =
      `✅ *PAGAMENTO CONFIRMADO!*\n\n` +
      `🆔 ID: ${id}\n` +
      `💰 Valor creditado: R$ ${formatarValor(valor).replace('R$ ', '')}\n` +
      (bonusAplicado > 0
        ? `🎁 Bônus de depósito: +R$ ${formatarValor(bonusAplicado).replace('R$ ', '')}\n`
        : '') +
      `💳 Saldo atual: R$ ${formatarValor(usuario.saldo).replace('R$ ', '')}\n` +
      `💎 Bônus atual: R$ ${formatarValor(usuario.bonus || 0).replace('R$ ', '')}\n\n` +
      `Obrigado por recarregar na ${pix.nome}! 🐶`;

    if (sock?.user && userJid) {
      try {
        await sock.sendMessage(userJid, {
          interactive: {
            body: texto,
            footer: pix.nome,
            nativeFlow: {
              buttons: [
                btnReply('🏠 Menu Principal', 'menu_principal'),
                btnReply('📋 Minha Conta', 'menu_minha_conta'),
              ],
            },
          },
        });
      } catch (_) {}
    }

    return {
      ok: true,
      id,
      valor,
      bonusAplicado,
      comissaoAplicada,
      saldoAtual: usuario.saldo,
    };
  } catch (e) {
    console.error('[FLOW2] Erro confirmarPagamentoPix:', e);
    return { ok: false, erro: e.message };
  }
}

function listarPendentes() {
  const agora = Date.now();
  const lista = [];
  for (const [userJid, p] of pagamentosPendentes.entries()) {
    if (p.expiraEm > agora) lista.push({ userJid, ...p });
  }
  return lista;
}

function cancelarPendente(userJid) {
  if (pagamentosPendentes.has(userJid)) {
    pagamentosPendentes.delete(userJid);
    salvarPendentes();
    return true;
  }
  return false;
}

// ============================================================================
// HANDLER PRINCIPAL DO FLUXO 2
// ============================================================================

async function processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, texto, msgKey) {
  try {
    const pix = getPixRuntime();

    // 1. Clique em "Adicionar Saldo" no menu principal
    if (buttonId === 'menu_adicionar_saldo') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return enviarMenuPix(sock, jid);
    }

    // 2. Menu PIX
    if (buttonId === 'menu_pix') {
      return enviarMenuPix(sock, jid);
    }

    // 3. Valores predefinidos (pix_valor_500, etc.)
    if (buttonId && buttonId.startsWith('pix_valor_')) {
      const valor = parseInt(buttonId.replace('pix_valor_', ''), 10);
      if (isNaN(valor) || valor <= 0) {
        return sock.sendMessage(jid, { text: '⚠️ Valor inválido.' });
      }
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return gerarEEnviarPix(sock, jid, userJid, valor);
    }

    // 4. Digitar outro valor
    if (buttonId === 'pix_digitar_valor') {
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      estadosUsuario.set(userJid, { aguardandoValor: true, msgOriginalKey: msgKey });
      return enviarPedirValor(sock, jid);
    }

    // 5. Cancelar pelo botão
    if (buttonId === 'pix_cancelar') {
      estadosUsuario.delete(userJid);
      return enviarCancelado(sock, jid);
    }

    // 6. Texto digitado enquanto aguarda valor
    const estado = estadosUsuario.get(userJid);
    if (estado && estado.aguardandoValor && texto) {
      const textoLimpo = texto.trim().toLowerCase();

      if (PIX_CONFIG.PALAVRAS_CANCELAR.some(p => textoLimpo === p || textoLimpo.includes(p))) {
        estadosUsuario.delete(userJid);
        return enviarCancelado(sock, jid);
      }

      const valor = parseValor(texto);
      if (valor === null || valor < pix.valorMinimo || valor > pix.valorMaximo) {
        const tpl = getMsg('f2_valor_invalido', null);
        const msg = tpl && painel4?.render
          ? painel4.render(tpl, {
              min: formatarValor(pix.valorMinimo).replace('R$ ', ''),
              max: formatarValor(pix.valorMaximo).replace('R$ ', ''),
            })
          : PIX_CONFIG.MSG_VALOR_INVALIDO(pix.valorMinimo, pix.valorMaximo);

        await sock.sendMessage(jid, { text: msg });
        // Mantém aguardandoValor=true para o cliente tentar de novo
        return;
      }

      estadosUsuario.delete(userJid);
      const pendente = verificarPagamentoPendente(userJid);
      if (pendente) return enviarPagamentoPendente(sock, jid, pendente);
      return gerarEEnviarPix(sock, jid, userJid, valor);
    }

    // 7. Menu principal
    if (buttonId === 'menu_principal') {
      return sock.sendMessage(jid, { text: '🏠 Retornando ao menu principal...' });
    }

    // 8. Fallback
    if (buttonId) return enviarMenuPix(sock, jid);

  } catch (error) {
    console.error('[FLOW2] Erro:', error);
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
  processarFluxoAdicionarSaldo,
  enviarMenuPix,
  enviarPagamentoPendente,
  gerarEEnviarPix,
  verificarPagamentoPendente,
  confirmarPagamentoPix,
  listarPendentes,
  cancelarPendente,
  gerarPixCode,
  gerarBannerPng,
  gerarIdPagamento,
  parseValor,
  formatarValor,
  pagamentosPendentes,
  estadosUsuario,
  PIX_CONFIG,
};
