// membro_flow_3.js
const { delay } = require('@whiskeysockets/baileys');

const PREMIUM_CONFIG = {
  PRODUTOS: [
    { id: 'audible', nome: 'AUDIBLE [AUDIOLIVROS]', preco: 400, estoque: 2 },
    { id: 'netflix', nome: 'NETFLIX PREMIUM', preco: 1500, estoque: 10 },
    { id: 'spotify', nome: 'SPOTIFY FAMÍLIA', preco: 1200, estoque: 5 },
    { id: 'disney', nome: 'DISNEY+', preco: 900, estoque: 8 },
    { id: 'hbo', nome: 'HBO MAX', preco: 1100, estoque: 3 },
    { id: 'prime', nome: 'PRIME VIDEO', preco: 800, estoque: 15 },
    { id: 'tidal', nome: 'TIDAL MUSIC (INDIVIDUAL)', preco: 400, estoque: 6 },
    { id: 'viki', nome: 'VIKI RAKUTEN (STANDART)', preco: 400, estoque: 2 },
  ],
  ITENS_POR_PAGINA: 6,
  EXPIRACAO_CODIGO_MINUTOS: 5,
  MAX_TENTATIVAS: 3,
  MSG_LISTA_TITLE: '📁 Ver Serviços',
  MSG_LISTA_BODY: `👇 *Clique em Ver Serviços e confira nossas assinaturas premium!* 📺 🎧\n\n💎 Qualidade, variedade e preços especiais em um só lugar!`,
  MSG_LISTA_FOOTER: 'DOGUINHA STORE',
  MSG_LISTA_BOTAO: '📁 Ver Serviços',
  MSG_DETALHE: (nome, preco, saldo, estoque) => `🛍️ *SERVIÇO:* ${nome} 🛍️\n\n├💸┤ *VALOR:* R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n├💰┤ *SEU SALDO:* R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n└📦┘ *ESTOQUE:* ${estoque}`,
  MSG_CONFIRMACAO: (nome, preco, saldo) => `🛍️ *CONFIRMAÇÃO DO PEDIDO*\n\n📦 Produto: ${nome}\n💰 Valor: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Seu saldo: R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\nDeseja confirmar a compra?\n\nAo confirmar, o valor será descontado automaticamente da sua carteira.`,
  MSG_COMPRA_SUCESSO: (nome, preco, saldoRestante) => `🎉 *COMPRA REALIZADA COM SUCESSO!*\n\n📦 Produto: ${nome}\n💰 Valor pago: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Saldo restante: R$ ${(saldoRestante / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\n✅ Seu produto está sendo processado para entrega.\n\nObrigado por comprar na DOGUINHA STORE! 🐶`,
  MSG_COMPRA_CANCELADA: `❌ *Compra cancelada com sucesso.*\n\nSeu saldo não foi descontado.`,
  MSG_SALDO_INSUFICIENTE: `⚠️ *Saldo insuficiente!*\n\nVocê não tem saldo suficiente para realizar esta compra. Adicione saldo e tente novamente.`,
  MSG_ESTOQUE_ESGOTADO: `⚠️ *Estoque esgotado!*\n\nEste produto não está mais disponível.`,
  MSG_PEDIR_CODIGO: `📧 *Digite o código que enviei por e-mail para receber seu produto.*\n\nToque no botão abaixo para validar o código.`,
  MSG_CODIGO_INCORRETO: (tentativas) => `❌ *Código incorreto.*\n\nVocê ainda tem ${tentativas} tentativa(s).\nToque abaixo e digite o novo código.`,
  MSG_CODIGO_EXPIRADO: `⏰ *Código expirado.*\n\nVamos recomeçar quando quiser.`,
  MSG_EMAIL_CONFIRMADO: (emailMascarado) => `✅ *E-mail confirmado!*\n\nSua identidade foi validada com sucesso.\nSuas credenciais foram enviadas para seu e-mail cadastrado.\nE-mail: ${emailMascarado}`,
};

const estadosPremium = new Map();

function gerarCodigo() { return Math.floor(100000 + Math.random() * 900000).toString(); }
function mascararEmail(email) {
  const [user, domain] = String(email || 'usuario@email.com').split('@');
  if (!domain) return 'us***@email.com';
  return `${user.slice(0, 2)}***@${domain}`;
}
function obterProdutosPaginados(pagina) {
  const inicio = pagina * PREMIUM_CONFIG.ITENS_POR_PAGINA;
  const fim = inicio + PREMIUM_CONFIG.ITENS_POR_PAGINA;
  return { itens: PREMIUM_CONFIG.PRODUTOS.slice(inicio, fim), temProxima: fim < PREMIUM_CONFIG.PRODUTOS.length };
}
function btnReply(text, id) { return { type: 'quick_reply', id, text }; }
function btnUrl(text, url) { return { type: 'cta_url', text, url }; }

// ============================================================================
// LISTA DE SERVIÇOS (usando `list` — renderiza em todos os apps)
// ============================================================================

async function enviarListaServicos(sock, jid, userJid, pagina = 0) {
  const { itens, temProxima } = obterProdutosPaginados(pagina);

  const rowsProdutos = itens.map(produto => ({
    id: `premium_prod_${produto.id}`,
    title: produto.nome,
    description: `💰 R$ ${(produto.preco / 100).toFixed(2).replace('.', ',')} | 📦 Estoque: ${produto.estoque}`,
  }));

  const sections = [
    { title: '📁 Assinaturas Premium', rows: rowsProdutos },
  ];

  const navRows = [];
  if (pagina > 0) navRows.push({ id: 'premium_pagina_anterior', title: '⬅️ Página Anterior', description: 'Voltar página' });
  if (temProxima) navRows.push({ id: 'premium_proxima_pagina', title: '➡️ Próxima Página', description: 'Ver mais serviços' });
  navRows.push({ id: 'menu_principal', title: '🏠 Menu Principal', description: 'Voltar ao início' });
  sections.push({ title: '🧭 Navegação', rows: navRows });

  await sock.sendMessage(jid, {
    list: {
      title: PREMIUM_CONFIG.MSG_LISTA_TITLE,
      body: PREMIUM_CONFIG.MSG_LISTA_BODY,
      footer: PREMIUM_CONFIG.MSG_LISTA_FOOTER,
      buttonText: PREMIUM_CONFIG.MSG_LISTA_BOTAO,
      sections,
    },
  });

  const estado = estadosPremium.get(userJid) || {};
  estado.paginaAtual = pagina;
  estadosPremium.set(userJid, estado);
}

async function enviarDetalhesProduto(sock, jid, produto, saldoUsuario) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_DETALHE(produto.nome, produto.preco, saldoUsuario, produto.estoque),
      nativeFlow: {
        buttons: [
          btnReply('🛒 Comprar', `premium_comprar_${produto.id}`),
          btnReply('💸 Adicionar Saldo', 'menu_adicionar_saldo'),
          btnReply('🏠 Menu Inicial', 'menu_principal'),
        ],
      },
    },
  });
}

async function enviarConfirmacaoPedido(sock, jid, produto, saldoUsuario) {
  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_CONFIRMACAO(produto.nome, produto.preco, saldoUsuario),
      nativeFlow: {
        buttons: [
          btnReply('✅ Confirmar Compra', `premium_confirmar_${produto.id}`),
          btnReply('❌ Cancelar', 'premium_cancelar'),
        ],
      },
    },
  });
}

async function processarCompra(sock, jid, userJid, produto, usuario) {
  if (produto.estoque <= 0) {
    return sock.sendMessage(jid, {
      interactive: {
        body: PREMIUM_CONFIG.MSG_ESTOQUE_ESGOTADO,
        nativeFlow: { buttons: [btnReply('📁 Assinaturas Premium', 'menu_assinaturas'), btnReply('🏠 Menu Principal', 'menu_principal')] },
      },
    });
  }
  if ((usuario.saldo || 0) < produto.preco) {
    return sock.sendMessage(jid, {
      interactive: {
        body: PREMIUM_CONFIG.MSG_SALDO_INSUFICIENTE,
        nativeFlow: { buttons: [btnReply('💸 Adicionar Saldo', 'menu_adicionar_saldo'), btnReply('🏠 Menu Principal', 'menu_principal')] },
      },
    });
  }

  usuario.saldo -= produto.preco;
  produto.estoque -= 1;
  if (!Array.isArray(usuario.compras)) usuario.compras = [];
  usuario.compras.push({
    produto: produto.nome,
    valor: produto.preco,
    dataCompra: Date.now(),
    expiraEm: Date.now() + 30 * 24 * 60 * 60 * 1000,
    email: 'usuario@email.com',
    senha: 'senha123',
  });

  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_COMPRA_SUCESSO(produto.nome, produto.preco, usuario.saldo),
      nativeFlow: {
        buttons: [
          btnReply('🔗 Ativar Produto', `premium_ativar_${produto.id}`),
          btnReply('🔑 Ver Credenciais', `premium_credenciais_${produto.id}`),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });

  const estado = estadosPremium.get(userJid) || {};
  estado.ultimoProdutoComprado = produto;
  estadosPremium.set(userJid, estado);
  return true;
}

async function iniciarFluxoCredenciais(sock, jid, userJid, produto) {
  const codigo = gerarCodigo();
  const expiraEm = Date.now() + PREMIUM_CONFIG.EXPIRACAO_CODIGO_MINUTOS * 60000;
  const estado = estadosPremium.get(userJid) || {};
  estado.aguardandoCodigo = true;
  estado.codigo = codigo;
  estado.tentativas = PREMIUM_CONFIG.MAX_TENTATIVAS;
  estado.expiraEm = expiraEm;
  estado.produtoCredenciais = produto;
  estadosPremium.set(userJid, estado);

  console.log(`[SIMULAÇÃO] Código ${codigo} enviado para o usuário ${userJid}`);

  await sock.sendMessage(jid, {
    interactive: {
      body: `${PREMIUM_CONFIG.MSG_PEDIR_CODIGO}\n\n🔑 _Código de teste: ${codigo}_`,
      nativeFlow: { buttons: [btnReply('🔢 Validar Código', 'premium_validar_codigo')] },
    },
  });
}

async function validarCodigo(sock, jid, userJid, codigoDigitado) {
  const estado = estadosPremium.get(userJid);
  if (!estado || !estado.aguardandoCodigo) return;

  if (Date.now() > estado.expiraEm) {
    estado.aguardandoCodigo = false;
    estadosPremium.set(userJid, estado);
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
  }

  if (codigoDigitado === estado.codigo) {
    estado.aguardandoCodigo = false;
    estadosPremium.set(userJid, estado);
    const emailMascarado = mascararEmail('usuario@email.com');
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_EMAIL_CONFIRMADO(emailMascarado) });
  }

  estado.tentativas -= 1;
  if (estado.tentativas <= 0) {
    estado.aguardandoCodigo = false;
    estadosPremium.set(userJid, estado);
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_CODIGO_INCORRETO(estado.tentativas),
      nativeFlow: { buttons: [btnReply('🔢 Tentar Novamente', 'premium_validar_codigo')] },
    },
  });
}

// ============================================================================
// HANDLER PRINCIPAL
// ============================================================================

async function processarFluxoPremium(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_assinaturas') return enviarListaServicos(sock, jid, userJid, 0);

    if (buttonId === 'premium_proxima_pagina') {
      const estado = estadosPremium.get(userJid) || {};
      return enviarListaServicos(sock, jid, userJid, (estado.paginaAtual || 0) + 1);
    }
    if (buttonId === 'premium_pagina_anterior') {
      const estado = estadosPremium.get(userJid) || {};
      return enviarListaServicos(sock, jid, userJid, Math.max(0, (estado.paginaAtual || 0) - 1));
    }
    if (buttonId === 'premium_menu_principal' || buttonId === 'menu_principal') {
      return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    }

    if (buttonId && buttonId.startsWith('premium_prod_')) {
      const produtoId = buttonId.replace('premium_prod_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return sock.sendMessage(jid, { text: 'Produto não encontrado.' });
      const estado = estadosPremium.get(userJid) || {};
      estado.produtoSelecionado = produto;
      estadosPremium.set(userJid, estado);
      return enviarDetalhesProduto(sock, jid, produto, usuario.saldo || 0);
    }

    if (buttonId && buttonId.startsWith('premium_comprar_')) {
      const produtoId = buttonId.replace('premium_comprar_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return;
      return enviarConfirmacaoPedido(sock, jid, produto, usuario.saldo || 0);
    }

    if (buttonId && buttonId.startsWith('premium_confirmar_')) {
      const produtoId = buttonId.replace('premium_confirmar_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return;
      return processarCompra(sock, jid, userJid, produto, usuario);
    }

    if (buttonId === 'premium_cancelar') {
      return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_COMPRA_CANCELADA });
    }

    if (buttonId && buttonId.startsWith('premium_ativar_')) {
      const produtoId = buttonId.replace('premium_ativar_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return;
      return sock.sendMessage(jid, {
        interactive: {
          body: `🔗 *Ativar Produto*\n\nClique no botão abaixo para acessar a página de ativação do seu produto.`,
          nativeFlow: { buttons: [btnUrl('🌐 Abrir Site', `https://www.${produto.id}.com/ativar`)] },
        },
      });
    }

    if (buttonId && buttonId.startsWith('premium_credenciais_')) {
      const produtoId = buttonId.replace('premium_credenciais_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return;
      return iniciarFluxoCredenciais(sock, jid, userJid, produto);
    }

    if (buttonId === 'premium_validar_codigo') {
      return sock.sendMessage(jid, { text: '🔢 *Digite o código de 6 dígitos que você recebeu por e-mail.*' });
    }

    const estado = estadosPremium.get(userJid);
    if (estado && estado.aguardandoCodigo && textoRecebido) {
      if (/^\d{6}$/.test(textoRecebido.trim())) return validarCodigo(sock, jid, userJid, textoRecebido.trim());
      return sock.sendMessage(jid, { text: '⚠️ Código inválido. Digite um código de 6 dígitos.' });
    }
  } catch (error) {
    console.error('[FLOW3] Erro:', error);
    try { await sock.sendMessage(jid, { text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.' }); } catch (_) {}
  }
}

module.exports = {
  processarFluxoPremium,
  enviarListaServicos,
  enviarDetalhesProduto,
  enviarConfirmacaoPedido,
  processarCompra,
  iniciarFluxoCredenciais,
  validarCodigo,
  PREMIUM_CONFIG,
  estadosPremium,
};
