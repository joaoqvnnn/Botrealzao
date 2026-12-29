// membro_flow_2.js
// Fluxo 2: Adicionar Saldo com PIX Automático
// Depende do membro_flow_1 (usuários já verificados)

const { makePixCode } = require('baileys');
const { delay } = require('@whiskeysockets/baileys');

// ========== CONFIGURAÇÕES (virão do painel admin depois) ==========
const PIX_CONFIG = {
  // Valores predefinidos no menu (em centavos)
  VALORES_MENU: [500, 1000, 2000], // R$ 5,00 | R$ 10,00 | R$ 20,00
  VALOR_MINIMO: 500,   // R$ 5,00
  VALOR_MAXIMO: 50000, // R$ 500,00
  // Dados da chave PIX (substitua pela sua chave real)
  PIX_KEY: 'pix@doguinhastore.com',
  PIX_NOME: 'DOGUINHA STORE',
  // Tempo de expiração do PIX (minutos)
  EXPIRACAO_MINUTOS: 2,
  // Mensagens editáveis
  MSG_MENU_PIX: `💸 *MENU DE OPÇÕES DE PIX* 💸\n\nEscolha um dos valores disponíveis para recarregar sua conta ou selecione "Digite outro valor" para inserir um valor personalizado.`,
  MSG_GERANDO_PAGAMENTO: `⏳ *Gerando pagamento...*\n\nAguarde um momento enquanto criamos seu PIX.`,
  MSG_PAGAMENTO_GERADO: `✅ *Pagamento gerado com sucesso!*`,
  MSG_PAGAMENTO_PENDENTE: (id, valor) => `⚠️ *PAGAMENTO PENDENTE!*\n\nDesculpe, você já possui um pagamento em aberto.\nPague a cobrança anterior ou aguarde o vencimento para gerar um novo pagamento.\n\n🆔 *ID:* ${id}\n💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,
  MSG_DIGITAR_VALOR: (min, max) => `💰 *ADICIONAR SALDO*\n\nQual valor deseja recarregar?\n\nInforme um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.\n\nDigite o valor desejado abaixo.\n\n⏳ Aguardando sua resposta...`,
  MSG_VALOR_INVALIDO: (min, max) => `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ ${(min / 100).toFixed(2).replace('.', ',')} e R$ ${(max / 100).toFixed(2).replace('.', ',')}.`,
  MSG_CANCELADO: `❌ *Operação cancelada.*\n\nNada foi descontado do seu saldo.`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia userJid -> { pagamentoPendente: { id, valor, expiraEm } | null }
const pagamentosPendentes = new Map();

// Mapeia userJid -> { aguardandoValor: boolean, msgKey?: any }
const estadosUsuario = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Gera um ID único para o pagamento (simulação).
 */
function gerarIdPagamento() {
  return Math.floor(100000000000 + Math.random() * 900000000000).toString();
}

/**
 * Verifica se o usuário já tem um pagamento pendente e ainda não expirou.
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
 * Envia o menu de valores PIX com botões.
 */
async function enviarMenuPix(sock, jid) {
  const botoes = PIX_CONFIG.VALORES_MENU.map(valor => ({
    type: 'quick_reply',
    text: `R$ ${(valor / 100).toFixed(2).replace('.', ',')}`,
    id: `pix_valor_${valor}`,
  }));
  botoes.push({
    type: 'quick_reply',
    text: '✏️ Digitar outro valor',
    id: 'pix_digitar_valor',
  });

  await sock.sendMessage(jid, {
    interactive: {
      body: PIX_CONFIG.MSG_MENU_PIX,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Envia a mensagem de pagamento pendente com botões de copiar código e menu.
 */
async function enviarPagamentoPendente(sock, jid, pendente) {
  const texto = PIX_CONFIG.MSG_PAGAMENTO_PENDENTE(pendente.id, pendente.valor);
  const botoes = [
    { type: 'cta_copy', text: '📋 Copiar código PIX', code: pendente.pixCode },
    { type: 'quick_reply', text: '💸 Menu PIX', id: 'menu_pix' },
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
 * Gera o PIX e envia as mensagens (QR + código copia e cola).
 * Retorna o objeto do pagamento criado.
 */
async function gerarEEnviarPix(sock, jid, userJid, valor) {
  // 1. Envia mensagem "Gerando pagamento..."
  const msgGerando = await sock.sendMessage(jid, {
    text: PIX_CONFIG.MSG_GERANDO_PAGAMENTO,
  });

  // 2. Simula tempo de processamento
  await delay(1500);

  // 3. Gera o código PIX usando makePixCode do Baileys
  const idPagamento = gerarIdPagamento();
  const pixCode = makePixCode({
    name: PIX_CONFIG.PIX_NOME,
    key: PIX_CONFIG.PIX_KEY,
    total: valor,
    referenceId: idPagamento,
  });

  // 4. Edita a mensagem "Gerando pagamento" para "Pagamento gerado com sucesso"
  await sock.sendMessage(jid, {
    text: PIX_CONFIG.MSG_PAGAMENTO_GERADO,
    edit: msgGerando.key,
  });

  // 5. Calcula vencimento
  const agora = new Date();
  const vencimento = new Date(agora.getTime() + PIX_CONFIG.EXPIRACAO_MINUTOS * 60000);
  const dataVenc = vencimento.toLocaleDateString('pt-BR');
  const horaVenc = vencimento.toLocaleTimeString('pt-BR');

  // 6. Envia mensagem com o QR Code (ou texto) e instruções
  const textoPix = `💰 *ADICIONAR SALDO COM PIX AUTOMÁTICO* 💠\n\n⚠️ Você está prestes a adicionar saldo ao bot!\n\nEscaneie o QR Code acima ou utilize o código PIX enviado abaixo.\n\nO PIX expira em ${PIX_CONFIG.EXPIRACAO_MINUTOS} minutos.\n\nO saldo será creditado automaticamente após a confirmação do pagamento.\n\n⚠️ *ADICIONE APENAS O QUE FOR USAR!*\nNão realizamos reembolsos.\n\n━━━━━━━━❪❃❫━━━━━━━━\n🆔 *ID da Compra:* ${idPagamento}\n💰 *Valor:* R$ ${(valor / 100).toFixed(2).replace('.', ',')}\n📅 *Vencimento:* ${dataVenc}, às ${horaVenc}\n━━━━━━━━❪❃❫━━━━━━━━\n\n🔑 *O código PIX foi enviado abaixo para facilitar o pagamento!*`;

  // Envia como mensagem de texto (o QR Code pode ser gerado externamente e enviado como imagem)
  await sock.sendMessage(jid, { text: textoPix });

  // 7. Envia mensagem separada com o código PIX + botão cta_copy
  await sock.sendMessage(jid, {
    interactive: {
      body: `📋 *Seu código de pagamento está pronto.*\n\nClique abaixo para copiar.`,
      nativeFlow: {
        buttons: [
          {
            type: 'cta_copy',
            text: '📋 Copiar código PIX',
            code: pixCode,
          },
        ],
      },
    },
  });

  // 8. Salva o pagamento como pendente
  const pagamento = {
    id: idPagamento,
    valor: valor,
    pixCode: pixCode,
    expiraEm: vencimento.getTime(),
    criadoEm: agora.getTime(),
  };
  pagamentosPendentes.set(userJid, pagamento);

  return pagamento;
}

// ========== HANDLER PRINCIPAL DO FLUXO 2 ==========

/**
 * Processa cliques nos botões do fluxo de adicionar saldo.
 * Deve ser chamado pelo handler principal do bot (membro_flow_1) quando
 * o buttonId começar com "pix_" ou for "menu_adicionar_saldo".
 */
async function processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, textoRecebido, msgKey) {
  // --- 1. Clique no botão "Adicionar Saldo" do menu principal ---
  if (buttonId === 'menu_adicionar_saldo') {
    // Verifica se já existe pagamento pendente
    const pendente = verificarPagamentoPendente(userJid);
    if (pendente) {
      await enviarPagamentoPendente(sock, jid, pendente);
      return;
    }
    await enviarMenuPix(sock, jid);
    return;
  }

  // --- 2. Clique em um valor predefinido (ex: pix_valor_500) ---
  if (buttonId && buttonId.startsWith('pix_valor_')) {
    const valor = parseInt(buttonId.replace('pix_valor_', ''));
    const pendente = verificarPagamentoPendente(userJid);
    if (pendente) {
      await enviarPagamentoPendente(sock, jid, pendente);
      return;
    }
    await gerarEEnviarPix(sock, jid, userJid, valor);
    return;
  }

  // --- 3. Clique em "Digitar outro valor" ---
  if (buttonId === 'pix_digitar_valor') {
    const pendente = verificarPagamentoPendente(userJid);
    if (pendente) {
      await enviarPagamentoPendente(sock, jid, pendente);
      return;
    }
    estadosUsuario.set(userJid, { aguardandoValor: true });
    await sock.sendMessage(jid, {
      text: PIX_CONFIG.MSG_DIGITAR_VALOR(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
      footer: 'Digite o valor ou cancele a operação.',
      buttons: [
        { buttonId: 'pix_cancelar', buttonText: { displayText: '❌ Cancelar' }, type: 1 },
      ],
    });
    return;
  }

  // --- 4. Usuário digitou um valor (texto) ---
  if (estadosUsuario.get(userJid)?.aguardandoValor && textoRecebido) {
    const valorTexto = textoRecebido.replace(',', '.').replace('R$', '').trim();
    const valor = Math.round(parseFloat(valorTexto) * 100);

    // Validação
    if (isNaN(valor) || valor < PIX_CONFIG.VALOR_MINIMO || valor > PIX_CONFIG.VALOR_MAXIMO) {
      await sock.sendMessage(jid, {
        text: PIX_CONFIG.MSG_VALOR_INVALIDO(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
      });
      // Continua aguardando (não remove o estado)
      return;
    }

    // Valor válido: verifica pendência e gera PIX
    estadosUsuario.delete(userJid);
    const pendente = verificarPagamentoPendente(userJid);
    if (pendente) {
      await enviarPagamentoPendente(sock, jid, pendente);
      return;
    }
    await gerarEEnviarPix(sock, jid, userJid, valor);
    return;
  }

  // --- 5. Clique em "Cancelar" no estado de digitação ---
  if (buttonId === 'pix_cancelar') {
    estadosUsuario.delete(userJid);
    await sock.sendMessage(jid, { text: PIX_CONFIG.MSG_CANCELADO });
    return;
  }

  // --- 6. Botão "Menu PIX" (voltar ao menu de valores) ---
  if (buttonId === 'menu_pix') {
    await enviarMenuPix(sock, jid);
    return;
  }

  // --- 7. Botão "Menu Principal" (voltar ao menu do fluxo 1) ---
  if (buttonId === 'menu_principal') {
    // Chama a função do fluxo 1 para reenviar o menu principal
    // (você pode importar ou chamar a função enviarMenuPrincipal do membro_flow_1)
    // Exemplo: await enviarMenuPrincipal(sock, jid, usuario.nome, usuario.numero, usuario.saldo);
    // Por enquanto, envia um placeholder:
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    return;
  }
}

// ========== EXPORT ==========
module.exports = {
  processarFluxoAdicionarSaldo,
  enviarMenuPix,
  gerarEEnviarPix,
  verificarPagamentoPendente,
  pagamentosPendentes,
  PIX_CONFIG,
};
