// membro_flow_4.js
// ============================================================================
// FLUXO 4: Minha Conta, Histórico de Compras (PDF real) e Resgate de Bônus
// ============================================================================

const { delay } = require('@whiskeysockets/baileys');
const PDFDocument = require('pdfkit');

const CONTA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',
  TIMEOUT_BONUS_SEGUNDOS: 80,

  MSG_MINHA_CONTA: (dados) =>
    `📋 *SUA CONTA*\n━━━━━━━━━━━━━━\n` +
    `👤 Nome: ${dados.nome}\n` +
    `🆔 Telegram ID: ${dados.telegramId || '-'}\n` +
    `📱 Número: ${dados.numero}\n\n` +
    `📢 Indicador: ${dados.indicador || '-'}\n` +
    `🏷 Cargo: ${dados.cargo || 'Cliente'}\n` +
    `💰 Saldo: R$ ${(dados.saldo / 100).toFixed(2).replace('.', ',')}\n` +
    `💎 Bônus: R$ ${(dados.bonus / 100).toFixed(2).replace('.', ',')}`,

  MSG_HISTORICO_CAPTION:
    `🛍️ *Histórico de Compras*\n\n` +
    `Segue em anexo o PDF com todas as suas compras e credenciais.`,

  MSG_HISTORICO_BOTOES:
    `🛍️ *Histórico de Compras*\n\nO que deseja fazer agora?`,

  MSG_HISTORICO_VAZIO:
    `🛍️ *Histórico de Compras*\n\nVocê ainda não realizou nenhuma compra.`,

  MSG_RESGATAR_BONUS_SEM_SALDO: `⚠️ *SALDO INSUFICIENTE!*\n💎 Seu bônus atual: R$ 0,00`,
  MSG_RESGATAR_BONUS_PERGUNTA: (bonus) =>
    `💎 *RESGATAR BÔNUS*\n\n⏳ Você possui R$ ${(bonus / 100).toFixed(2).replace('.', ',')} em bônus.\n\nInforme a quantidade que deseja converter em saldo.\n\nVocê tem ${CONTA_CONFIG.TIMEOUT_BONUS_SEGUNDOS} segundos para responder.`,

  MSG_BONUS_CANCELADO: `❌ *Operação cancelada com sucesso.*\n\nNada foi creditado ao seu saldo.`,
  MSG_BONUS_EXPIRADO: `⏰ *Bônus expirado.*\n\nTente gerar novamente.`,
  MSG_BONUS_VALOR_INVALIDO: (bonus) =>
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ 0,01 e R$ ${(bonus / 100).toFixed(2).replace('.', ',')}.`,
  MSG_BONUS_CONVERTIDO: (convertido, saldoAnterior, saldoAtual) =>
    `🎉 *BÔNUS CONVERTIDO COM SUCESSO!*\n\n` +
    `💰 Valor convertido: R$ ${(convertido / 100).toFixed(2).replace('.', ',')}\n` +
    `👛 Saldo anterior: R$ ${(saldoAnterior / 100).toFixed(2).replace('.', ',')}\n` +
    `💳 Saldo atual: R$ ${(saldoAtual / 100).toFixed(2).replace('.', ',')}\n\n` +
    `✅ O valor já está disponível para utilização!`,
};

const estadosBonus = new Map();

function obterDadosConta(usuario) {
  return {
    nome: usuario.nome || 'Usuário',
    telegramId: usuario.telegramId || '-',
    numero: usuario.numero || '-',
    indicador: usuario.indicador || '-',
    cargo: usuario.cargo || 'Cliente',
    saldo: usuario.saldo || 0,
    bonus: usuario.bonus || 0,
  };
}

/**
 * Gera PDF real em memória usando pdfkit.
 */
function gerarPdfBuffer(usuario) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks = [];
      doc.on('data', c => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const agora = new Date();
      const dataHora = agora.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

      doc.fontSize(20).text(CONTA_CONFIG.LOJA_NOME, { align: 'center' });
      doc.moveDown(0.3);
      doc.fontSize(12).text('Histórico de Compras e Credenciais', { align: 'center' });
      doc.moveDown(1);

      doc.fontSize(10);
      doc.text(`ID / Número: ${usuario.numero || '-'}`);
      doc.text(`Nome: ${usuario.nome || '-'}`);
      doc.text(`Telefone: ${usuario.numero || '-'}`);
      doc.text(`Data/Hora da solicitação: ${dataHora} (Horário de Brasília)`);
      doc.moveDown(1);

      doc.fontSize(13).text('Compras realizadas', { underline: true });
      doc.moveDown(0.5);

      const compras = Array.isArray(usuario.compras) ? usuario.compras : [];
      if (compras.length === 0) {
        doc.fontSize(11).text('Nenhuma compra registrada até o momento.');
      } else {
        compras.forEach((c, idx) => {
          const dataCompra = c.dataCompra
            ? new Date(c.dataCompra).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
            : dataHora;
          const dataExp = c.expiraEm
            ? new Date(c.expiraEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
            : '-';

          doc.fontSize(11).text(`${idx + 1}. ${c.produto || 'Produto'}`, { continued: false });
          doc.fontSize(10);
          doc.text(`   Valor: R$ ${((c.valor || 0) / 100).toFixed(2).replace('.', ',')}`);
          doc.text(`   Solicitado em: ${dataCompra}`);
          doc.text(`   Expira em: ${dataExp}`);
          doc.text(`   E-mail: ${c.email || '-'}`);
          doc.text(`   Senha: ${c.senha || '-'}`);
          doc.moveDown(0.6);
        });
      }

      doc.moveDown(1);
      doc.fontSize(9).text('Documento gerado automaticamente pela Doguinha Store.', { align: 'center' });
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

async function enviarMinhaConta(sock, jid, usuario) {
  const dados = obterDadosConta(usuario);
  const texto = CONTA_CONFIG.MSG_MINHA_CONTA(dados);

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '🛍️ Minhas Compras', id: 'conta_minhas_compras' },
          { type: 'quick_reply', text: '💎 Resgatar Bônus', id: 'conta_resgatar_bonus' },
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });
}

async function enviarMinhasCompras(sock, jid, usuario) {
  const compras = Array.isArray(usuario.compras) ? usuario.compras : [];

  if (compras.length === 0) {
    await sock.sendMessage(jid, {
      interactive: {
        body: CONTA_CONFIG.MSG_HISTORICO_VAZIO,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
    return;
  }

  try {
    const pdfBuffer = await gerarPdfBuffer(usuario);

    await sock.sendMessage(jid, {
      document: pdfBuffer,
      fileName: `compras_${usuario.numero || '000'}.pdf`,
      mimetype: 'application/pdf',
      caption: CONTA_CONFIG.MSG_HISTORICO_CAPTION,
    });

    // Mensagem logo abaixo com os botões pedidos
    await sock.sendMessage(jid, {
      interactive: {
        body: CONTA_CONFIG.MSG_HISTORICO_BOTOES,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '📁 Assinaturas Premium', id: 'menu_assinaturas' },
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
  } catch (e) {
    console.error('[FLOW4] Erro PDF:', e);
    await sock.sendMessage(jid, {
      interactive: {
        body: '⚠️ Erro ao gerar o PDF do histórico. Tente novamente.',
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
  }
}

async function iniciarResgateBonus(sock, jid, userJid, usuario) {
  const bonus = usuario.bonus || 0;

  if (bonus <= 0) {
    await sock.sendMessage(jid, {
      interactive: {
        body: CONTA_CONFIG.MSG_RESGATAR_BONUS_SEM_SALDO,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
            { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
          ],
        },
      },
    });
    return;
  }

  const estado = estadosBonus.get(userJid) || {};
  estado.aguardandoValorBonus = true;
  estado.bonusDisponivel = bonus;
  if (estado.timer) clearTimeout(estado.timer);

  estado.timer = setTimeout(async () => {
    const atual = estadosBonus.get(userJid);
    if (atual && atual.aguardandoValorBonus) {
      atual.aguardandoValorBonus = false;
      atual.timer = null;
      estadosBonus.set(userJid, atual);

      await sock.sendMessage(jid, {
        interactive: {
          body: CONTA_CONFIG.MSG_BONUS_EXPIRADO,
          nativeFlow: {
            buttons: [
              { type: 'quick_reply', text: '🔄 Tentar Novamente', id: 'conta_resgatar_bonus' },
              { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
            ],
          },
        },
      });
    }
  }, CONTA_CONFIG.TIMEOUT_BONUS_SEGUNDOS * 1000);

  estadosBonus.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body: CONTA_CONFIG.MSG_RESGATAR_BONUS_PERGUNTA(bonus),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '❌ Cancelar', id: 'conta_cancelar_bonus' },
        ],
      },
    },
  });
}

async function processarValorBonus(sock, jid, userJid, textoRecebido, usuario) {
  const estado = estadosBonus.get(userJid);
  if (!estado || !estado.aguardandoValorBonus) return;

  const valorTexto = textoRecebido.replace(',', '.').replace('R$', '').trim();
  const valor = Math.round(parseFloat(valorTexto) * 100);

  if (isNaN(valor) || valor <= 0 || valor > estado.bonusDisponivel) {
    await sock.sendMessage(jid, {
      text: CONTA_CONFIG.MSG_BONUS_VALOR_INVALIDO(estado.bonusDisponivel),
    });
    return;
  }

  if (estado.timer) clearTimeout(estado.timer);
  estado.aguardandoValorBonus = false;
  estado.timer = null;
  estadosBonus.set(userJid, estado);

  const saldoAnterior = usuario.saldo || 0;
  usuario.saldo = saldoAnterior + valor;
  usuario.bonus = estado.bonusDisponivel - valor;

  await sock.sendMessage(jid, {
    interactive: {
      body: CONTA_CONFIG.MSG_BONUS_CONVERTIDO(valor, saldoAnterior, usuario.saldo),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
        ],
      },
    },
  });
}

async function cancelarResgateBonus(sock, jid, userJid) {
  const estado = estadosBonus.get(userJid);
  if (estado) {
    if (estado.timer) clearTimeout(estado.timer);
    estado.aguardandoValorBonus = false;
    estado.timer = null;
    estadosBonus.set(userJid, estado);
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: CONTA_CONFIG.MSG_BONUS_CANCELADO,
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });
}

async function processarFluxoConta(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  if (buttonId === 'menu_minha_conta') return enviarMinhaConta(sock, jid, usuario);
  if (buttonId === 'conta_minhas_compras') return enviarMinhasCompras(sock, jid, usuario);
  if (buttonId === 'conta_resgatar_bonus') return iniciarResgateBonus(sock, jid, userJid, usuario);
  if (buttonId === 'conta_cancelar_bonus') return cancelarResgateBonus(sock, jid, userJid);

  const estado = estadosBonus.get(userJid);
  if (estado && estado.aguardandoValorBonus && textoRecebido) {
    return processarValorBonus(sock, jid, userJid, textoRecebido, usuario);
  }

  if (buttonId === 'menu_principal') {
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    return;
  }
}

module.exports = {
  processarFluxoConta,
  enviarMinhaConta,
  enviarMinhasCompras,
  iniciarResgateBonus,
  processarValorBonus,
  cancelarResgateBonus,
  gerarPdfBuffer,
  CONTA_CONFIG,
  estadosBonus,
};
