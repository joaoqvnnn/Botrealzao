// membro_flow_4.js
// Fluxo 4: Minha Conta, Histórico de Compras (PDF) e Resgate de Bônus
// Depende de: membro_flow_1 (menu principal) e membro_flow_3 (produtos/credenciais)

const { delay } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

// ========== CONFIGURAÇÕES (virão do painel admin depois) ==========
const CONTA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',
  // Tempo de expiração do resgate de bônus (segundos)
  TIMEOUT_BONUS_SEGUNDOS: 80,
  // Tempo de expiração do PDF de compras (simulação)
  PDF_DIR: './pdfs', // Diretório onde os PDFs serão salvos temporariamente

  // ========== MENSAGENS EDITÁVEIS ==========
  MSG_MINHA_CONTA: (dados) =>
    `📋 *SUA CONTA*\n━━━━━━━━━━━━━━\n👤 Nome: ${dados.nome}\n🆔 Telegram ID: ${dados.telegramId || '-'}\n📱 Número: ${dados.numero}\n\n📢 Indicador: ${dados.indicador || '-'}\n🏷 Cargo: ${dados.cargo || 'Cliente'}\n💰 Saldo: R$ ${(dados.saldo / 100).toFixed(2).replace('.', ',')}\n💎 Bônus: R$ ${(dados.bonus / 100).toFixed(2).replace('.', ',')}`,

  MSG_HISTORICO_HEADER: `🛍️ *Histórico de Compras*\n\nSegue em anexo o PDF com todas as suas compras e credenciais.`,
  MSG_HISTORICO_VAZIO: `🛍️ *Histórico de Compras*\n\nVocê ainda não realizou nenhuma compra.`,

  MSG_RESGATAR_BONUS_SEM_SALDO: `⚠️ *SALDO INSUFICIENTE!*\n💎 Seu bônus atual: R$ 0,00`,
  MSG_RESGATAR_BONUS_PERGUNTA: (bonus) =>
    `💎 *RESGATAR BÔNUS*\n\n⏳ Você possui R$ ${(bonus / 100).toFixed(2).replace('.', ',')} em bônus.\n\nInforme a quantidade que deseja converter em saldo.\n\nVocê tem ${CONTA_CONFIG.TIMEOUT_BONUS_SEGUNDOS} segundos para responder.`,
  MSG_BONUS_CANCELADO: `❌ *Operação cancelada com sucesso.*\n\nNada foi creditado ao seu saldo.`,
  MSG_BONUS_EXPIRADO: `⏰ *Bônus expirado.*\n\nTente gerar novamente.`,
  MSG_BONUS_VALOR_INVALIDO: (bonus) =>
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ 0,01 e R$ ${(bonus / 100).toFixed(2).replace('.', ',')}.`,
  MSG_BONUS_CONVERTIDO: (convertido, saldoAnterior, saldoAtual) =>
    `🎉 *BÔNUS CONVERTIDO COM SUCESSO!*\n\n💰 Valor convertido: R$ ${(convertido / 100).toFixed(2).replace('.', ',')}\n👛 Saldo anterior: R$ ${(saldoAnterior / 100).toFixed(2).replace('.', ',')}\n💳 Saldo atual: R$ ${(saldoAtual / 100).toFixed(2).replace('.', ',')}\n\n✅ O valor já está disponível para utilização!`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia userJid -> { aguardandoValorBonus: boolean, timer: NodeJS.Timeout | null, bonusDisponivel: number }
const estadosBonus = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Retorna os dados completos da conta do usuário.
 * Em produção, isso viria do banco de dados.
 */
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
 * Envia a mensagem de "Minha Conta" com botões.
 */
async function enviarMinhaConta(sock, jid, usuario) {
  const dados = obterDadosConta(usuario);
  const texto = CONTA_CONFIG.MSG_MINHA_CONTA(dados);

  const botoes = [
    { type: 'quick_reply', text: '💎 Resgatar Bônus', id: 'conta_resgatar_bonus' },
    { type: 'quick_reply', text: '🛍️ Minhas Compras', id: 'conta_minhas_compras' },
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
 * Gera o PDF do histórico de compras (simulação).
 * Em produção, use pdfkit ou puppeteer para gerar o PDF real.
 */
async function gerarPdfHistorico(usuario) {
  // Simulação de geração de PDF
  const nomeArquivo = `compras_${usuario.numero || '000'}.pdf`;
  const caminhoCompleto = path.join(CONTA_CONFIG.PDF_DIR, nomeArquivo);

  // Garante que o diretório existe
  if (!fs.existsSync(CONTA_CONFIG.PDF_DIR)) {
    fs.mkdirSync(CONTA_CONFIG.PDF_DIR, { recursive: true });
  }

  // Em produção, aqui você usaria pdfkit para gerar o PDF real com:
  // - Nome da loja
  // - Horário solicitado, dia/hora da compra, dia/hora de expiração
  // - Dados do usuário (ID, nome, telefone)
  // - Credenciais (e-mail, senha) de cada compra
  // - Horário de Brasília

  // Por enquanto, criamos um arquivo de texto simulando o PDF
  const conteudoSimulado = `
========================================
${CONTA_CONFIG.LOJA_NOME} - HISTÓRICO DE COMPRAS
========================================
ID: ${usuario.numero}
Nome: ${usuario.nome}
Telefone: ${usuario.numero}
Data/Hora: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
Horário de Brasília
========================================

[Compras do usuário seriam listadas aqui com credenciais]
`;

  fs.writeFileSync(caminhoCompleto, conteudoSimulado);

  return caminhoCompleto;
}

/**
 * Envia o histórico de compras (PDF + mensagem).
 */
async function enviarMinhasCompras(sock, jid, usuario) {
  // Verifica se há compras (simulação: se saldo foi alterado ou se tem compras registradas)
  const temCompras = usuario.compras && usuario.compras.length > 0;

  if (!temCompras) {
    await sock.sendMessage(jid, {
      interactive: {
        body: CONTA_CONFIG.MSG_HISTORICO_VAZIO,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
    return;
  }

  // Gera o PDF
  const caminhoPdf = await gerarPdfHistorico(usuario);

  // Envia a mensagem com o PDF em anexo
  await sock.sendMessage(jid, {
    document: fs.readFileSync(caminhoPdf),
    fileName: `compras_${usuario.numero}.pdf`,
    mimetype: 'application/pdf',
    caption: CONTA_CONFIG.MSG_HISTORICO_HEADER,
  });

  // Envia os botões em mensagem separada
  await sock.sendMessage(jid, {
    interactive: {
      body: '🛍️ *O que deseja fazer agora?*',
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '📋 Minha Conta', id: 'menu_minha_conta' },
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });

  // Limpa o PDF após envio (opcional)
  try {
    fs.unlinkSync(caminhoPdf);
  } catch (e) {
    console.warn('Erro ao deletar PDF temporário:', e.message);
  }
}

/**
 * Inicia o fluxo de resgate de bônus.
 */
async function iniciarResgateBonus(sock, jid, userJid, usuario) {
  const bonus = usuario.bonus || 0;

  // Se não tem bônus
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

  // Tem bônus: inicia o fluxo com timer
  const estado = estadosBonus.get(userJid) || {};
  estado.aguardandoValorBonus = true;
  estado.bonusDisponivel = bonus;

  // Limpa timer anterior se existir
  if (estado.timer) clearTimeout(estado.timer);

  // Configura timer de expiração
  estado.timer = setTimeout(async () => {
    const estadoAtual = estadosBonus.get(userJid);
    if (estadoAtual && estadoAtual.aguardandoValorBonus) {
      estadoAtual.aguardandoValorBonus = false;
      estadoAtual.timer = null;
      estadosBonus.set(userJid, estadoAtual);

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

  // Envia a mensagem pedindo o valor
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

/**
 * Processa o valor de bônus digitado pelo usuário.
 */
async function processarValorBonus(sock, jid, userJid, textoRecebido, usuario) {
  const estado = estadosBonus.get(userJid);
  if (!estado || !estado.aguardandoValorBonus) return;

  const valorTexto = textoRecebido.replace(',', '.').replace('R$', '').trim();
  const valor = Math.round(parseFloat(valorTexto) * 100);

  // Validação
  if (isNaN(valor) || valor <= 0 || valor > estado.bonusDisponivel) {
    await sock.sendMessage(jid, {
      text: CONTA_CONFIG.MSG_BONUS_VALOR_INVALIDO(estado.bonusDisponivel),
    });
    // Continua aguardando (o timer continua rodando)
    return;
  }

  // Valor válido: limpa timer e estado
  if (estado.timer) clearTimeout(estado.timer);
  estado.aguardandoValorBonus = false;
  estado.timer = null;
  estadosBonus.set(userJid, estado);

  // Converte o bônus em saldo
  const saldoAnterior = usuario.saldo || 0;
  usuario.saldo = saldoAnterior + valor;
  usuario.bonus = estado.bonusDisponivel - valor;

  // Envia mensagem de sucesso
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

/**
 * Cancela o resgate de bônus.
 */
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

// ========== HANDLER PRINCIPAL DO FLUXO 4 ==========

/**
 * Processa todas as interações do fluxo de Minha Conta, Compras e Bônus.
 */
async function processarFluxoConta(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  // --- 1. Clique em "Minha Conta" no menu principal ---
  if (buttonId === 'menu_minha_conta') {
    await enviarMinhaConta(sock, jid, usuario);
    return;
  }

  // --- 2. Clique em "Minhas Compras" ---
  if (buttonId === 'conta_minhas_compras') {
    await enviarMinhasCompras(sock, jid, usuario);
    return;
  }

  // --- 3. Clique em "Resgatar Bônus" ---
  if (buttonId === 'conta_resgatar_bonus') {
    await iniciarResgateBonus(sock, jid, userJid, usuario);
    return;
  }

  // --- 4. Clique em "Cancelar" no resgate de bônus ---
  if (buttonId === 'conta_cancelar_bonus') {
    await cancelarResgateBonus(sock, jid, userJid);
    return;
  }

  // --- 5. Usuário digitou um valor (está aguardando no fluxo de bônus) ---
  const estado = estadosBonus.get(userJid);
  if (estado && estado.aguardandoValorBonus && textoRecebido) {
    await processarValorBonus(sock, jid, userJid, textoRecebido, usuario);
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
  processarFluxoConta,
  enviarMinhaConta,
  enviarMinhasCompras,
  iniciarResgateBonus,
  processarValorBonus,
  cancelarResgateBonus,
  gerarPdfHistorico,
  CONTA_CONFIG,
  estadosBonus,
};
