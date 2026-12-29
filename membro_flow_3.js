// membro_flow_3.js
// Fluxo 3: Assinaturas Premium (Lista de Serviços, Compra e Credenciais)
// Depende de: membro_flow_1 (menu principal) e membro_flow_2 (adicionar saldo)

const { delay, jidNormalizedUser } = require('@whiskeysockets/baileys');

// ========== CONFIGURAÇÕES (virão do painel admin depois) ==========
const PREMIUM_CONFIG = {
  // Lista de produtos (simulação — no futuro virá do banco de dados)
  PRODUTOS: [
    { id: 'audible', nome: 'AUDIBLE [AUDIOLIVROS]', preco: 400, estoque: 2 },
    { id: 'netflix', nome: 'NETFLIX PREMIUM', preco: 1500, estoque: 10 },
    { id: 'spotify', nome: 'SPOTIFY FAMÍLIA', preco: 1200, estoque: 5 },
    { id: 'disney', nome: 'DISNEY+', preco: 900, estoque: 8 },
    { id: 'hbo', nome: 'HBO MAX', preco: 1100, estoque: 3 },
    { id: 'prime', nome: 'PRIME VIDEO', preco: 800, estoque: 15 },
  ],
  // Itens por página na lista
  ITENS_POR_PAGINA: 4,
  // Tempo de expiração do código de verificação (minutos)
  EXPIRACAO_CODIGO_MINUTOS: 5,
  // Máximo de tentativas de código
  MAX_TENTATIVAS: 3,

  // ========== MENSAGENS EDITÁVEIS ==========
  MSG_LISTA_HEADER: '📁 *Ver Serviços*',
  MSG_LISTA_BODY: 'Escolha um dos serviços abaixo para ver os detalhes:\n\nToque para selecionar um item.',
  MSG_LISTA_FOOTER: 'DOGUINHA STORE',
  MSG_LISTA_BOTAO: 'Ver Serviços',

  MSG_DETALHE: (nome, preco, saldo, estoque) =>
    `🛍️ *SERVIÇO:* ${nome} 🛍️\n\n├💸┤ *VALOR:* R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n├💰┤ *SEU SALDO:* R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n└📦┘ *ESTOQUE:* ${estoque}`,

  MSG_CONFIRMACAO: (nome, preco, saldo) =>
    `🛍️ *CONFIRMAÇÃO DO PEDIDO*\n\n📦 Produto: ${nome}\n💰 Valor: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Seu saldo: R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\nDeseja confirmar a compra?\n\nAo confirmar, o valor será descontado automaticamente da sua carteira.`,

  MSG_COMPRA_SUCESSO: (nome, preco, saldoRestante) =>
    `🎉 *COMPRA REALIZADA COM SUCESSO!*\n\n📦 Produto: ${nome}\n💰 Valor pago: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Saldo restante: R$ ${(saldoRestante / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\n✅ Seu produto está sendo processado para entrega.\n\nObrigado por comprar na DOGUINHA STORE! 🐶`,

  MSG_COMPRA_CANCELADA: `❌ *Compra cancelada com sucesso.*\n\nSeu saldo não foi descontado.`,
  MSG_SALDO_INSUFICIENTE: `⚠️ *Saldo insuficiente!*\n\nVocê não tem saldo suficiente para realizar esta compra. Adicione saldo e tente novamente.`,
  MSG_ESTOQUE_ESGOTADO: `⚠️ *Estoque esgotado!*\n\nEste produto não está mais disponível.`,

  // Credenciais / Flow
  MSG_PEDIR_CODIGO: `📧 *Digite o código que enviei por e-mail para receber seu produto.*\n\nToque no botão abaixo para validar o código.`,
  MSG_CODIGO_INCORRETO: (tentativas) =>
    `❌ *Código incorreto.*\n\nVocê ainda tem ${tentativas} tentativa(s).\nToque abaixo e digite o novo código.`,
  MSG_CODIGO_EXPIRADO: `⏰ *Código expirado.*\n\nVamos recomeçar quando quiser.`,
  MSG_EMAIL_CONFIRMADO: (emailMascarado) =>
    `✅ *E-mail confirmado!*\n\nSua identidade foi validada com sucesso.\nSuas credenciais foram enviadas para seu e-mail cadastrado.\nE-mail: ${emailMascarado}`,
  MSG_CREDENCIAIS_ENVIADAS: `📧 *Credenciais enviadas!*\n\nVerifique seu e-mail para acessar o produto.`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia userJid -> { paginaAtual: number, produtoSelecionado: object | null, aguardandoCodigo: boolean, codigo: string | null, tentativas: number, expiraEm: number | null }
const estadosPremium = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Gera um código de verificação de 6 dígitos.
 */
function gerarCodigo() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Mascara o e-mail para exibição (ex: jo***@gmail.com).
 */
function mascararEmail(email) {
  const [user, domain] = email.split('@');
  if (user.length <= 2) return `${user}***@${domain}`;
  return `${user.slice(0, 2)}***@${domain}`;
}

/**
 * Retorna a lista de produtos paginada.
 */
function obterProdutosPaginados(pagina) {
  const inicio = pagina * PREMIUM_CONFIG.ITENS_POR_PAGINA;
  const fim = inicio + PREMIUM_CONFIG.ITENS_POR_PAGINA;
  return {
    itens: PREMIUM_CONFIG.PRODUTOS.slice(inicio, fim),
    temProxima: fim < PREMIUM_CONFIG.PRODUTOS.length,
    totalPaginas: Math.ceil(PREMIUM_CONFIG.PRODUTOS.length / PREMIUM_CONFIG.ITENS_POR_PAGINA),
  };
}

/**
 * Envia a lista de serviços (listMessage) com paginação.
 */
async function enviarListaServicos(sock, jid, pagina = 0) {
  const { itens, temProxima } = obterProdutosPaginados(pagina);
  const sections = itens.map(produto => ({
    title: produto.nome,
    rows: [
      {
        rowId: `premium_prod_${produto.id}`,
        title: `${produto.nome}`,
        description: `💰 R$ ${(produto.preco / 100).toFixed(2).replace('.', ',')} | 📦 Estoque: ${produto.estoque}`,
      },
    ],
  }));

  // Adiciona seção de navegação
  const navRows = [];
  if (pagina > 0) {
    navRows.push({ rowId: 'premium_pagina_anterior', title: '⬅️ Página Anterior', description: '' });
  }
  if (temProxima) {
    navRows.push({ rowId: 'premium_proxima_pagina', title: '➡️ Próxima Página', description: '' });
  }
  navRows.push({ rowId: 'premium_menu_principal', title: '🏠 Menu Principal', description: '' });
  sections.push({ title: 'Navegação', rows: navRows });

  await sock.sendMessage(jid, {
    listMessage: {
      title: PREMIUM_CONFIG.MSG_LISTA_HEADER,
      description: PREMIUM_CONFIG.MSG_LISTA_BODY,
      footerText: PREMIUM_CONFIG.MSG_LISTA_FOOTER,
      buttonText: PREMIUM_CONFIG.MSG_LISTA_BOTAO,
      listType: 1, // SINGLE_SELECT
      sections: sections,
    },
  });

  // Atualiza estado da página
  const estado = estadosPremium.get(jid) || {};
  estado.paginaAtual = pagina;
  estadosPremium.set(jid, estado);
}

/**
 * Envia os detalhes de um produto específico.
 */
async function enviarDetalhesProduto(sock, jid, produto, saldoUsuario) {
  const texto = PREMIUM_CONFIG.MSG_DETALHE(produto.nome, produto.preco, saldoUsuario, produto.estoque);

  const botoes = [
    { type: 'quick_reply', text: '🛒 Comprar', id: `premium_comprar_${produto.id}` },
    { type: 'quick_reply', text: '💸 Adicionar Saldo', id: 'menu_adicionar_saldo' },
    { type: 'quick_reply', text: '🏠 Menu Inicial', id: 'menu_principal' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Envia a confirmação do pedido.
 */
async function enviarConfirmacaoPedido(sock, jid, produto, saldoUsuario) {
  const texto = PREMIUM_CONFIG.MSG_CONFIRMACAO(produto.nome, produto.preco, saldoUsuario);
  const botoes = [
    { type: 'quick_reply', text: '✅ Confirmar Compra', id: `premium_confirmar_${produto.id}` },
    { type: 'quick_reply', text: '❌ Cancelar', id: 'premium_cancelar' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });
}

/**
 * Processa a compra: verifica saldo, estoque, deduz e envia mensagem de sucesso.
 * Retorna true se a compra foi realizada com sucesso.
 */
async function processarCompra(sock, jid, userJid, produto, usuario) {
  // Verificar estoque
  if (produto.estoque <= 0) {
    await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_ESTOQUE_ESGOTADO });
    return false;
  }

  // Verificar saldo
  if (usuario.saldo < produto.preco) {
    await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_SALDO_INSUFICIENTE });
    return false;
  }

  // Deduzir saldo e estoque (em produção, isso seria uma transação no DB)
  usuario.saldo -= produto.preco;
  produto.estoque -= 1;

  // Enviar mensagem de sucesso
  const texto = PREMIUM_CONFIG.MSG_COMPRA_SUCESSO(produto.nome, produto.preco, usuario.saldo);
  const botoes = [
    { type: 'quick_reply', text: '🔗 Ativar Produto', id: `premium_ativar_${produto.id}` },
    { type: 'quick_reply', text: '🔑 Ver Credenciais', id: `premium_credenciais_${produto.id}` },
    { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
  ];

  await sock.sendMessage(jid, {
    interactive: {
      body: texto,
      nativeFlow: { buttons: botoes },
    },
  });

  // Salva o produto comprado no estado do usuário
  const estado = estadosPremium.get(userJid) || {};
  estado.ultimoProdutoComprado = produto;
  estadosPremium.set(userJid, estado);

  return true;
}

/**
 * Inicia o fluxo de credenciais (envia mensagem pedindo código).
 */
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

  // Simula envio de e-mail (em produção, integrar com serviço de e-mail)
  console.log(`[SIMULAÇÃO] Código ${codigo} enviado para o e-mail do usuário ${userJid}`);

  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_PEDIR_CODIGO,
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '🔢 Validar Código', id: 'premium_validar_codigo' },
        ],
      },
    },
  });
}

/**
 * Valida o código enviado pelo usuário.
 */
async function validarCodigo(sock, jid, userJid, codigoDigitado) {
  const estado = estadosPremium.get(userJid);
  if (!estado || !estado.aguardandoCodigo) return;

  // Verificar expiração
  if (Date.now() > estado.expiraEm) {
    estado.aguardandoCodigo = false;
    estadosPremium.set(userJid, estado);
    await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
    return;
  }

  if (codigoDigitado === estado.codigo) {
    // Código correto
    estado.aguardandoCodigo = false;
    estadosPremium.set(userJid, estado);

    // Simula envio de credenciais por e-mail (PDF)
    const emailMascarado = mascararEmail('usuario@email.com'); // Substituir pelo e-mail real do usuário
    await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_EMAIL_CONFIRMADO(emailMascarado) });

    // Em produção, aqui você geraria o PDF com as credenciais e enviaria por e-mail.
    console.log(`[SIMULAÇÃO] Credenciais do produto ${estado.produtoCredenciais?.nome} enviadas para o e-mail.`);
  } else {
    // Código incorreto
    estado.tentativas -= 1;
    if (estado.tentativas <= 0) {
      estado.aguardandoCodigo = false;
      estadosPremium.set(userJid, estado);
      await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
    } else {
      await sock.sendMessage(jid, {
        interactive: {
          body: PREMIUM_CONFIG.MSG_CODIGO_INCORRETO(estado.tentativas),
          nativeFlow: {
            buttons: [
              { type: 'quick_reply', text: '🔢 Tentar Novamente', id: 'premium_validar_codigo' },
            ],
          },
        },
      });
    }
  }
}

// ========== HANDLER PRINCIPAL DO FLUXO 3 ==========

/**
 * Processa todas as interações do fluxo de Assinaturas Premium.
 * Deve ser chamado pelo handler principal quando buttonId ou texto
 * estiverem relacionados a "premium_" ou "menu_assinaturas".
 */
async function processarFluxoPremium(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  // --- 1. Clique no botão "Assinaturas Premium" do menu principal ---
  if (buttonId === 'menu_assinaturas') {
    await enviarListaServicos(sock, jid, 0);
    return;
  }

  // --- 2. Navegação na lista ---
  if (buttonId === 'premium_proxima_pagina') {
    const estado = estadosPremium.get(userJid) || {};
    const proxima = (estado.paginaAtual || 0) + 1;
    await enviarListaServicos(sock, jid, proxima);
    return;
  }
  if (buttonId === 'premium_pagina_anterior') {
    const estado = estadosPremium.get(userJid) || {};
    const anterior = Math.max(0, (estado.paginaAtual || 0) - 1);
    await enviarListaServicos(sock, jid, anterior);
    return;
  }
  if (buttonId === 'premium_menu_principal' || buttonId === 'menu_principal') {
    // Chama o menu principal do fluxo 1 (você pode importar ou chamar a função)
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    // Exemplo: await enviarMenuPrincipal(sock, jid, usuario.nome, usuario.numero, usuario.saldo);
    return;
  }

  // --- 3. Seleção de um produto na lista ---
  if (buttonId && buttonId.startsWith('premium_prod_')) {
    const produtoId = buttonId.replace('premium_prod_', '');
    const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
    if (!produto) {
      await sock.sendMessage(jid, { text: 'Produto não encontrado.' });
      return;
    }
    // Salva o produto selecionado no estado
    const estado = estadosPremium.get(userJid) || {};
    estado.produtoSelecionado = produto;
    estadosPremium.set(userJid, estado);

    await enviarDetalhesProduto(sock, jid, produto, usuario.saldo);
    return;
  }

  // --- 4. Clique em "Comprar" nos detalhes do produto ---
  if (buttonId && buttonId.startsWith('premium_comprar_')) {
    const produtoId = buttonId.replace('premium_comprar_', '');
    const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
    if (!produto) return;

    await enviarConfirmacaoPedido(sock, jid, produto, usuario.saldo);
    return;
  }

  // --- 5. Confirmação da compra ---
  if (buttonId && buttonId.startsWith('premium_confirmar_')) {
    const produtoId = buttonId.replace('premium_confirmar_', '');
    const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
    if (!produto) return;

    await processarCompra(sock, jid, userJid, produto, usuario);
    return;
  }

  // --- 6. Cancelamento da compra ---
  if (buttonId === 'premium_cancelar') {
    await sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_COMPRA_CANCELADA });
    return;
  }

  // --- 7. Ativar produto (link externo) ---
  if (buttonId && buttonId.startsWith('premium_ativar_')) {
    const produtoId = buttonId.replace('premium_ativar_', '');
    const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
    if (!produto) return;

    // Envia botão cta_url para o site do produto (substitua pela URL real)
    const urlAtivacao = `https://www.${produto.id}.com/ativar`;
    await sock.sendMessage(jid, {
      interactive: {
        body: `🔗 *Ativar Produto*\n\nClique no botão abaixo para acessar a página de ativação do seu produto.`,
        nativeFlow: {
          buttons: [
            { type: 'cta_url', text: '🌐 Abrir Site', url: urlAtivacao },
          ],
        },
      },
    });
    return;
  }

  // --- 8. Ver credenciais (inicia fluxo de código) ---
  if (buttonId && buttonId.startsWith('premium_credenciais_')) {
    const produtoId = buttonId.replace('premium_credenciais_', '');
    const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
    if (!produto) return;

    await iniciarFluxoCredenciais(sock, jid, userJid, produto);
    return;
  }

  // --- 9. Botão "Validar Código" (quando o usuário já está aguardando código) ---
  if (buttonId === 'premium_validar_codigo') {
    // Apenas reenvia a mensagem pedindo o código (o usuário deve digitar o código)
    await sock.sendMessage(jid, {
      text: '🔢 *Digite o código de 6 dígitos que você recebeu por e-mail.*',
    });
    return;
  }

  // --- 10. Usuário digitou um código (texto) ---
  const estado = estadosPremium.get(userJid);
  if (estado && estado.aguardandoCodigo && textoRecebido && /^\d{6}$/.test(textoRecebido.trim())) {
    await validarCodigo(sock, jid, userJid, textoRecebido.trim());
    return;
  }

  // --- 11. Se o usuário digitar qualquer outra coisa enquanto aguarda código ---
  if (estado && estado.aguardandoCodigo && textoRecebido) {
    await sock.sendMessage(jid, { text: '⚠️ Código inválido. Digite um código de 6 dígitos.' });
    return;
  }
}

// ========== EXPORT ==========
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
