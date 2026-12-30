// membro_flow_3.js
const { delay } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const LINKS_PRODUTOS_FILE = path.join(AUTH_FOLDER, 'produtos_links.json');

const PREMIUM_CONFIG = {
  PRODUTOS: [
    { id: 'audible', nome: 'AUDIBLE [AUDIOLIVROS]', preco: 400, estoque: 2, link: 'https://www.audible.com.br' },
    { id: 'netflix', nome: 'NETFLIX PREMIUM', preco: 1500, estoque: 10, link: 'https://www.netflix.com' },
    { id: 'spotify', nome: 'SPOTIFY FAMÍLIA', preco: 1200, estoque: 5, link: 'https://www.spotify.com' },
    { id: 'disney', nome: 'DISNEY+', preco: 900, estoque: 8, link: 'https://www.disneyplus.com' },
    { id: 'hbo', nome: 'HBO MAX', preco: 1100, estoque: 3, link: 'https://www.max.com' },
    { id: 'prime', nome: 'PRIME VIDEO', preco: 800, estoque: 15, link: 'https://www.primevideo.com' },
    { id: 'tidal', nome: 'TIDAL MUSIC (INDIVIDUAL)', preco: 400, estoque: 6, link: 'https://tidal.com' },
    { id: 'viki', nome: 'VIKI RAKUTEN (STANDART)', preco: 400, estoque: 2, link: 'https://www.viki.com' },
  ],
  ITENS_POR_PAGINA: 6,
  EXPIRACAO_CODIGO_MINUTOS: 5,
  MAX_TENTATIVAS: 3,

  MSG_LISTA_TITLE: '📁 Ver Serviços',
  MSG_LISTA_BODY: `👇 *Clique em Ver Serviços e confira nossas assinaturas premium!* 📺 🎧\n\n💎 Qualidade, variedade e preços especiais em um só lugar!`,
  MSG_LISTA_FOOTER: 'DOGUINHA STORE',
  MSG_LISTA_BOTAO: '📁 Ver Serviços',

  MSG_DETALHE: (nome, preco, saldo, estoque) =>
    `🛍️ *SERVIÇO:* ${nome} 🛍️\n\n├💸┤ *VALOR:* R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n├💰┤ *SEU SALDO:* R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n└📦┘ *ESTOQUE:* ${estoque}`,

  MSG_CONFIRMACAO: (nome, preco, saldo) =>
    `🛍️ *CONFIRMAÇÃO DO PEDIDO*\n\n📦 Produto: ${nome}\n💰 Valor: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Seu saldo: R$ ${(saldo / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\nDeseja confirmar a compra?\n\nAo confirmar, o valor será descontado automaticamente da sua carteira.`,

  MSG_COMPRA_SUCESSO: (nome, preco, saldoRestante) =>
    `🎉 *COMPRA REALIZADA COM SUCESSO!*\n\n📦 Produto: ${nome}\n💰 Valor pago: R$ ${(preco / 100).toFixed(2).replace('.', ',')}\n👛 Saldo restante: R$ ${(saldoRestante / 100).toFixed(2).replace('.', ',')}\n\n━━━━━━━━━━━━━━━━━━\n✅ Seu produto está sendo processado para entrega.\n\nObrigado por comprar na DOGUINHA STORE! 🐶`,

  MSG_COMPRA_CANCELADA: `❌ *Compra cancelada com sucesso.*\n\nSeu saldo não foi descontado.`,
  MSG_SALDO_INSUFICIENTE: `⚠️ *Saldo insuficiente!*\n\nVocê não tem saldo suficiente para realizar esta compra. Adicione saldo e tente novamente.`,
  MSG_ESTOQUE_ESGOTADO: `⚠️ *Estoque esgotado!*\n\nEste produto não está mais disponível.`,

  MSG_PEDIR_CODIGO: `📧 *Digite o código que enviei por e-mail para receber seu produto.*\n\nToque no botão abaixo para validar o código.`,
  MSG_CODIGO_INCORRETO: (tentativas) =>
    `❌ *Código incorreto.*\n\nVocê ainda tem ${tentativas} tentativa(s).\nToque abaixo e digite o novo código.`,
  MSG_CODIGO_EXPIRADO: `⏰ *Código expirado.*\n\nVamos recomeçar quando quiser.`,
  MSG_EMAIL_CONFIRMADO: (emailMascarado) =>
    `✅ *E-mail confirmado!*\n\nSua identidade foi validada com sucesso.\nSuas credenciais foram enviadas para seu e-mail cadastrado.\nE-mail: ${emailMascarado}`,
};

const estadosPremium = new Map();

function carregarLinksProdutos() {
  try {
    if (fs.existsSync(LINKS_PRODUTOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(LINKS_PRODUTOS_FILE, 'utf8'));
      for (const p of PREMIUM_CONFIG.PRODUTOS) {
        if (data[p.id]) p.link = data[p.id];
      }
    }
  } catch (_) {}
}

function salvarLinksProdutos() {
  try {
    const dir = path.dirname(LINKS_PRODUTOS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const p of PREMIUM_CONFIG.PRODUTOS) obj[p.id] = p.link || '';
    fs.writeFileSync(LINKS_PRODUTOS_FILE, JSON.stringify(obj, null, 2));
  } catch (_) {}
}

carregarLinksProdutos();

function gerarCodigo() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function mascararEmail(email) {
  const [user, domain] = String(email || 'usuario@email.com').split('@');
  if (!domain) return 'us***@email.com';
  return `${user.slice(0, 2)}***@${domain}`;
}

function obterProdutosPaginados(pagina) {
  const inicio = pagina * PREMIUM_CONFIG.ITENS_POR_PAGINA;
  const fim = inicio + PREMIUM_CONFIG.ITENS_POR_PAGINA;
  return {
    itens: PREMIUM_CONFIG.PRODUTOS.slice(inicio, fim),
    temProxima: fim < PREMIUM_CONFIG.PRODUTOS.length,
  };
}

function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

function btnUrl(text, url) {
  const params = JSON.stringify({ display_text: text, url, merchant_url: url });
  return { type: 'cta_url', name: 'cta_url', text, url, buttonParamsJson: params, paramsJson: params };
}

// ============================================================================
// LISTA DE SERVIÇOS
// ============================================================================

async function enviarListaServicos(sock, jid, userJid, pagina = 0) {
  const { itens, temProxima } = obterProdutosPaginados(pagina);

  const rowsProdutos = itens.map(produto => ({
    id: `premium_prod_${produto.id}`,
    title: produto.nome,
    description: `💰 R$ ${(produto.preco / 100).toFixed(2).replace('.', ',')} | 📦 Estoque: ${produto.estoque}`,
  }));

  const sections = [{ title: '📁 Assinaturas Premium', rows: rowsProdutos }];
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

// ============================================================================
// COMPRA (com link direto em "Ativar Produto")
// ============================================================================

async function processarCompra(sock, jid, userJid, produto, usuario) {
  if (produto.estoque <= 0) {
    return sock.sendMessage(jid, {
      interactive: {
        body: PREMIUM_CONFIG.MSG_ESTOQUE_ESGOTADO,
        nativeFlow: {
          buttons: [
            btnReply('📁 Assinaturas Premium', 'menu_assinaturas'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  }

  if ((usuario.saldo || 0) < produto.preco) {
    return sock.sendMessage(jid, {
      interactive: {
        body: PREMIUM_CONFIG.MSG_SALDO_INSUFICIENTE,
        nativeFlow: {
          buttons: [
            btnReply('💸 Adicionar Saldo', 'menu_adicionar_saldo'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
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
    email: null,
    senha: null,
  });

  // "Ativar Produto" agora é cta_url direto (não responde nada no bot)
  const linkDireto = produto.link || 'https://www.google.com';

  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_COMPRA_SUCESSO(produto.nome, produto.preco, usuario.saldo),
      nativeFlow: {
        buttons: [
          btnUrl('🔗 Ativar Produto', linkDireto),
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

// ============================================================================
// FLUXO DE CREDENCIAIS (E-mail -> Senha -> Confirmar -> Termos -> Código 6 dígitos)
// ============================================================================

async function iniciarFluxoCredenciais(sock, jid, userJid, produto) {
  const estado = estadosPremium.get(userJid) || {};
  estado.aguardandoCodigo = false;
  estado.etapaCredenciais = 'email';
  estado.aguardandoCampoCredenciais = true;
  estado.produtoCredenciais = produto;
  estado.credDados = { email: null, senha: null, confirmar: null, mostrarSenha: false };
  estado.tentativas = PREMIUM_CONFIG.MAX_TENTATIVAS;
  estado.expiraEm = null;
  estado.codigo = null;
  estadosPremium.set(userJid, estado);

  await sock.sendMessage(jid, {
    interactive: {
      body:
        `📝 *ATIVAR CREDENCIAIS*\n\n` +
        `Produto: *${produto.nome}*\n\n` +
        `Preencha os dados abaixo para receber suas credenciais.\n\n` +
        `📧 *Digite seu E-mail:*`,
      footer: 'DOGUINHA STORE',
      nativeFlow: {
        buttons: [btnReply('❌ Cancelar', 'premium_cancelar_credenciais')],
      },
    },
  });
}

async function processarCampoCredenciais(sock, jid, userJid, texto, usuario) {
  const estado = estadosPremium.get(userJid);
  if (!estado || !estado.aguardandoCampoCredenciais) return;
  const txt = String(texto || '').trim();

  // ---------- 1. E-MAIL ----------
  if (estado.etapaCredenciais === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt)) {
      return sock.sendMessage(jid, {
        text: '⚠️ *E-mail inválido.*\n\nDigite um e-mail válido (ex: cliente@gmail.com):',
      });
    }
    estado.credDados.email = txt;
    estado.etapaCredenciais = 'senha';
    estadosPremium.set(userJid, estado);

    return sock.sendMessage(jid, {
      interactive: {
        body:
          `📧 E-mail registrado: *${mascararEmail(txt)}*\n\n` +
          `🔒 *Crie uma senha:*\n\n` +
          `Digite sua senha abaixo (mínimo 4 caracteres).`,
        footer: 'DOGUINHA STORE',
        nativeFlow: {
          buttons: [
            btnReply('👁️ Mostrar/Ocultar Senha', 'premium_toggle_senha'),
            btnReply('❌ Cancelar', 'premium_cancelar_credenciais'),
          ],
        },
      },
    });
  }

  // ---------- 2. SENHA ----------
  if (estado.etapaCredenciais === 'senha') {
    if (txt.length < 4) {
      return sock.sendMessage(jid, { text: '⚠️ A senha deve ter pelo menos 4 caracteres. Digite novamente:' });
    }
    estado.credDados.senha = txt;
    estado.credDados.mostrarSenha = false;
    estado.etapaCredenciais = 'confirmar_senha';
    estadosPremium.set(userJid, estado);

    return sock.sendMessage(jid, {
      interactive: {
        body:
          `🔒 Senha registrada: *••••••*\n\n` +
          `🔒 *Confirme a senha:*\n\n` +
          `Digite novamente a mesma senha para confirmar.`,
        footer: 'DOGUINHA STORE',
        nativeFlow: {
          buttons: [
            btnReply('👁️ Mostrar/Ocultar Senha', 'premium_toggle_senha'),
            btnReply('❌ Cancelar', 'premium_cancelar_credenciais'),
          ],
        },
      },
    });
  }

  // ---------- 3. CONFIRMAR SENHA ----------
  if (estado.etapaCredenciais === 'confirmar_senha') {
    if (txt !== estado.credDados.senha) {
      return sock.sendMessage(jid, { text: '⚠️ *As senhas não coincidem.*\n\nDigite novamente a confirmação:' });
    }
    estado.credDados.confirmar = txt;
    estado.etapaCredenciais = 'termos';
    estadosPremium.set(userJid, estado);

    return sock.sendMessage(jid, {
      interactive: {
        body:
          `✅ *Senhas conferidas!*\n\n` +
          `📧 E-mail: *${mascararEmail(estado.credDados.email)}*\n` +
          `🔒 Senha: *••••••*\n\n` +
          `📜 *Termos de Uso e Privacidade*\n` +
          `Ao continuar, você concorda com os Termos de Uso e a Política de Privacidade.\n\n` +
          `Toque em *Ativar Credenciais* para receber o código de verificação.`,
        footer: 'DOGUINHA STORE',
        nativeFlow: {
          buttons: [
            btnReply('✅ Ativar Credenciais', 'premium_confirmar_cadastro'),
            btnReply('👁️ Mostrar/Ocultar Senha', 'premium_toggle_senha'),
            btnReply('❌ Cancelar', 'premium_cancelar_credenciais'),
          ],
        },
      },
    });
  }

  // ---------- 4. CÓDIGO DE 6 DÍGITOS ----------
  if (estado.etapaCredenciais === 'codigo') {
    if (!/^\d{6}$/.test(txt)) {
      return sock.sendMessage(jid, { text: '⚠️ Digite um código de 6 dígitos numéricos.' });
    }
    return validarCodigo(sock, jid, userJid, txt);
  }
}

async function confirmarCadastroCredenciais(sock, jid, userJid) {
  const estado = estadosPremium.get(userJid);
  if (!estado || estado.etapaCredenciais !== 'termos') return;

  const codigo = gerarCodigo();
  estado.codigo = codigo;
  estado.etapaCredenciais = 'codigo';
  estado.aguardandoCodigo = true;
  estado.aguardandoCampoCredenciais = true;
  estado.tentativas = PREMIUM_CONFIG.MAX_TENTATIVAS;
  estado.expiraEm = Date.now() + PREMIUM_CONFIG.EXPIRACAO_CODIGO_MINUTOS * 60000;
  estadosPremium.set(userJid, estado);

  console.log(`[SIMULAÇÃO E-MAIL] Código ${codigo} enviado para ${estado.credDados.email}`);

  await sock.sendMessage(jid, {
    interactive: {
      body:
        `${PREMIUM_CONFIG.MSG_PEDIR_CODIGO}\n\n` +
        `📧 Enviado para: *${mascararEmail(estado.credDados.email)}*`,
      footer: 'DOGUINHA STORE',
      nativeFlow: {
        buttons: [
          btnReply('🔢 Validar Código', 'premium_validar_codigo'),
          btnReply('❌ Cancelar', 'premium_cancelar_credenciais'),
        ],
      },
    },
  });
}

async function toggleSenhaCredenciais(sock, jid, userJid) {
  const estado = estadosPremium.get(userJid);
  if (!estado || !estado.credDados) return;
  estado.credDados.mostrarSenha = !estado.credDados.mostrarSenha;
  estadosPremium.set(userJid, estado);
  const exibida = estado.credDados.mostrarSenha ? estado.credDados.senha || '(não definida)' : '••••••';
  await sock.sendMessage(jid, {
    text: `👁️ *Senha atual:* ${exibida}\n\nDigite a senha novamente se desejar alterar ou continue o preenchimento.`,
  });
}

async function cancelarCredenciais(sock, jid, userJid) {
  const estado = estadosPremium.get(userJid);
  if (estado) {
    estado.aguardandoCampoCredenciais = false;
    estado.aguardandoCodigo = false;
    estado.etapaCredenciais = null;
    estadosPremium.set(userJid, estado);
  }
  await sock.sendMessage(jid, {
    interactive: {
      body: '❌ *Cadastro de credenciais cancelado.*',
      footer: 'DOGUINHA STORE',
      nativeFlow: {
        buttons: [
          btnReply('📁 Assinaturas Premium', 'menu_assinaturas'),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });
}

async function validarCodigo(sock, jid, userJid, codigoDigitado) {
  const estado = estadosPremium.get(userJid);
  if (!estado || !estado.aguardandoCodigo) return;

  if (Date.now() > estado.expiraEm) {
    estado.aguardandoCodigo = false;
    estado.aguardandoCampoCredenciais = false;
    estadosPremium.set(userJid, estado);
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
  }

  if (codigoDigitado === estado.codigo) {
    estado.aguardandoCodigo = false;
    estado.aguardandoCampoCredenciais = false;
    estado.etapaCredenciais = null;

    // Salva credenciais na compra mais recente do usuário
    if (Array.isArray(usuario?.compras) && usuario.compras.length > 0) {
      const ultima = usuario.compras[usuario.compras.length - 1];
      ultima.email = estado.credDados?.email || usuario.email || 'cliente@email.com';
      ultima.senha = estado.credDados?.senha || '******';
    }

    estadosPremium.set(userJid, estado);
    const emailMascarado = mascararEmail(estado.credDados?.email);
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_EMAIL_CONFIRMADO(emailMascarado) });
  }

  estado.tentativas -= 1;
  if (estado.tentativas <= 0) {
    estado.aguardandoCodigo = false;
    estado.aguardandoCampoCredenciais = false;
    estadosPremium.set(userJid, estado);
    return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_CODIGO_EXPIRADO });
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: PREMIUM_CONFIG.MSG_CODIGO_INCORRETO(estado.tentativas),
      footer: 'DOGUINHA STORE',
      nativeFlow: {
        buttons: [btnReply('🔢 Tentar Novamente', 'premium_validar_codigo')],
      },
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
      const url = produto?.link || 'https://www.google.com';
      return sock.sendMessage(jid, {
        interactive: {
          body: `🔗 *Ativar Produto*\n\nClique no botão abaixo para acessar o site.`,
          nativeFlow: { buttons: [btnUrl('🌐 Abrir Site', url)] },
        },
      });
    }

    if (buttonId && buttonId.startsWith('premium_credenciais_')) {
      const produtoId = buttonId.replace('premium_credenciais_', '');
      const produto = PREMIUM_CONFIG.PRODUTOS.find(p => p.id === produtoId);
      if (!produto) return;
      return iniciarFluxoCredenciais(sock, jid, userJid, produto);
    }

    if (buttonId === 'premium_confirmar_cadastro') {
      return confirmarCadastroCredenciais(sock, jid, userJid);
    }

    if (buttonId === 'premium_toggle_senha') {
      return toggleSenhaCredenciais(sock, jid, userJid);
    }

    if (buttonId === 'premium_cancelar_credenciais') {
      return cancelarCredenciais(sock, jid, userJid);
    }

    if (buttonId === 'premium_validar_codigo') {
      return sock.sendMessage(jid, { text: '🔢 *Digite o código de 6 dígitos que você recebeu por e-mail.*' });
    }

    const estado = estadosPremium.get(userJid);
    if (!buttonId && textoRecebido && estado?.aguardandoCampoCredenciais) {
      return processarCampoCredenciais(sock, jid, userJid, textoRecebido, usuario);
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
  salvarLinksProdutos,
  PREMIUM_CONFIG,
  estadosPremium,
};
