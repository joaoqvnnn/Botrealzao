// painel_flow_2.js
// ============================================================================
// PAINEL 2 — PRODUTOS, ESTOQUE, DEEP LINKS E CARROSSEL DE CARTÕES
// ============================================================================

const { Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');
const adminStore = require('./admin_store');
const flow3 = require('./membro_flow_3');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const PRODUTOS_FILE = path.join(AUTH_FOLDER, 'produtos.json');
const CARDS_FILE    = path.join(AUTH_FOLDER, 'categorias_deeplink.json');

// Estados de digitação do admin no painel 2
const estadosAdminP2 = new Map(); // telegramId -> { acao, ... }

// Cache local
const cacheP2 = new Map(); // telegramId -> { produtos, cards, idx }

let H = null;

// ============================================================================
// HELPERS
// ============================================================================

function money(c) {
  return `R$ ${((Number(c) || 0) / 100).toFixed(2).replace('.', ',')}`;
}

function sock() { return H?.getSock?.() || null; }
function usuariosMap() { return H?.getUsuarios?.() || new Map(); }
function salvarUsuarios() { H?.salvarUsuarios?.(); }

function isAdmin(ctx) {
  const id = String(ctx.from?.id || '');
  return adminStore.isAdminTelegram(id) || (H?.OWNER_TELEGRAM_ID && id === String(H.OWNER_TELEGRAM_ID));
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || `prod_${Date.now()}`;
}

function lerJson(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { console.warn(`[P2] Erro lendo ${path.basename(file)}:`, e.message); }
  return fallback;
}

function salvarJson(file, obj) {
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  } catch (e) { console.warn(`[P2] Erro salvando ${path.basename(file)}:`, e.message); }
}

// ============================================================================
// PRODUTOS (persistência própria + integração com flow3)
// ============================================================================

function obterProdutosBase() {
  const salvos = lerJson(PRODUTOS_FILE, null);
  if (Array.isArray(salvos) && salvos.length) return salvos;
  // fallback: produtos default do flow3
  return (flow3.PREMIUM_CONFIG?.PRODUTOS || []).map(p => ({
    id: p.id,
    nome: p.nome,
    descricao: p.descricao || '',
    preco: p.preco || 0,
    estoque: p.estoque || 0,
    link: p.link || '',
    imagem: p.imagem || '',
  }));
}

function salvarProdutosLista(lista) {
  salvarJson(PRODUTOS_FILE, lista);
}

function obterProdutos() {
  return obterProdutosBase();
}

function getProduto(id) {
  return obterProdutos().find(p => p.id === id) || null;
}

function atualizarProduto(id, patch) {
  const lista = obterProdutos();
  const idx = lista.findIndex(p => p.id === id);
  if (idx < 0) return null;
  lista[idx] = { ...lista[idx], ...patch };
  salvarProdutosLista(lista);
  return lista[idx];
}

function removerProduto(id) {
  const lista = obterProdutos().filter(p => p.id !== id);
  salvarProdutosLista(lista);
  return lista;
}

// Carrega produtos do admin para o flow3 na memória (estoque/preço/link/imagem)
function aplicarProdutosNoFlow3() {
  const lista = obterProdutos();
  if (!flow3?.PREMIUM_CONFIG) return;
  flow3.PREMIUM_CONFIG.PRODUTOS = lista.map(p => ({
    id: p.id,
    nome: p.nome,
    descricao: p.descricao || '',
    preco: Number(p.preco) || 0,
    estoque: Number(p.estoque) || 0,
    link: p.link || '',
    imagem: p.imagem || '',
  }));
}

// ============================================================================
// CATEGORIAS DE DEEP LINK / CARROSSEL (cada produto vira uma categoria)
// ============================================================================

function obterCards() {
  const obj = lerJson(CARDS_FILE, {});
  if (typeof obj !== 'object' || Array.isArray(obj)) return {};
  return obj;
}

function salvarCards(obj) {
  salvarJson(CARDS_FILE, obj);
}

function listarCards(produtoId) {
  const all = obterCards();
  return Array.isArray(all[produtoId]) ? all[produtoId] : [];
}

function adicionarCard(produtoId, card) {
  const all = obterCards();
  if (!Array.isArray(all[produtoId])) all[produtoId] = [];
  all[produtoId].push(card);
  salvarCards(all);
}

function removerCard(produtoId, idx) {
  const all = obterCards();
  if (!Array.isArray(all[produtoId])) return;
  all[produtoId].splice(idx, 1);
  salvarCards(all);
}

// ============================================================================
// MENUS
// ============================================================================

function menuP2() {
  const prods = obterProdutos();
  const texto =
    `📦 *PAINEL 2 — PRODUTOS & DEEP LINKS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Produtos cadastrados: *${prods.length}*\n\n` +
    `Aqui você edita preços, estoque, links e imagens. Cada produto vira uma categoria de deep links/carrossel.`;

  const linhas = [];
  prods.slice(0, 8).forEach((p, idx) => {
    linhas.push([
      Markup.button.callback(
        `📦 ${p.nome} • ${money(p.preco)} • Est: ${p.estoque}`,
        `p2:prod:${idx}`
      ),
    ]);
  });
  if (prods.length > 8) {
    linhas.push([Markup.button.callback('➡️ Ver todos os produtos', 'p2:prods:1')]);
  }

  linhas.push([
    Markup.button.callback('➕ Novo produto', 'p2:novo'),
    Markup.button.callback('🧹 Zerar estoque', 'p2:stock_zero'),
  ]);
  linhas.push([
    Markup.button.callback('🎠 Carrossel / Deep Link', 'p2:carrossel'),
    Markup.button.callback('📢 Canal Abastecimento', 'p2:canal'),
  ]);
  linhas.push([Markup.button.callback('⬅️ Menu Admin', 'admin:home')]);

  return {
    texto,
    kb: Markup.inlineKeyboard(linhas),
  };
}

function listarProdutosPaginado(pagina = 0) {
  const prods = obterProdutos();
  const POR = 10;
  const total = prods.length;
  const totalPags = Math.max(1, Math.ceil(total / POR));
  const p = Math.min(Math.max(0, pagina), totalPags - 1);
  const fatia = prods.slice(p * POR, p * POR + POR);

  const linhas = fatia.map((prod, i) => {
    const idx = p * POR + i;
    return [
      Markup.button.callback(
        `📦 ${prod.nome} • ${money(prod.preco)} • Est: ${prod.estoque}`,
        `p2:prod:${idx}`
      ),
    ];
  });

  const nav = [];
  if (p > 0) nav.push(Markup.button.callback('⬅️ Anterior', `p2:prods:${p - 1}`));
  if (p < totalPags - 1) nav.push(Markup.button.callback('Próxima ➡️', `p2:prods:${p + 1}`));
  if (nav.length) linhas.push(nav);

  linhas.push([Markup.button.callback('⬅️ Voltar ao Painel 2', 'p2:home')]);

  return {
    texto: `📦 *PRODUTOS* (${total})\nPágina ${p + 1}/${totalPags}\n\nToque em um produto para editar.`,
    kb: Markup.inlineKeyboard(linhas),
  };
}

function cardProduto(produtoId) {
  const p = getProduto(produtoId);
  if (!p) return { texto: 'Produto não encontrado.', kb: Markup.inlineKeyboard([[Markup.button.callback('⬅️ Painel 2', 'p2:home')]]) };

  const cardsCount = listarCards(produtoId).length;

  const texto =
    `📦 *PRODUTO:* ${p.nome}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🆔 ID: \`${p.id}\`\n` +
    `💰 Preço: *${money(p.preco)}*\n` +
    `📦 Estoque: *${p.estoque}*\n` +
    `🔗 Link: ${p.link ? p.link : '(não definido)'}\n` +
    `🖼️ Imagem: ${p.imagem ? 'definida' : '(sem imagem)'}\n` +
    `📝 Descrição: ${p.descricao || '(vazia)'}\n\n` +
    `🎠 Cartões de Deep Link: *${cardsCount}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('✏️ Nome', `p2:edit:nome:${p.id}`), Markup.button.callback('💰 Preço', `p2:edit:preco:${p.id}`)],
    [Markup.button.callback('📦 Estoque', `p2:edit:estoque:${p.id}`), Markup.button.callback('🔗 Link', `p2:edit:link:${p.id}`)],
    [Markup.button.callback('🖼️ Imagem', `p2:edit:imagem:${p.id}`), Markup.button.callback('📝 Descrição', `p2:edit:desc:${p.id}`)],
    [Markup.button.callback('🎠 Cartões de Deep Link', `p2:cards:${p.id}:0`)],
    [Markup.button.callback('🗑️ Remover produto', `p2:del:${p.id}`)],
    [Markup.button.callback('⬅️ Produtos', 'p2:prods:0'), Markup.button.callback('🏠 Painel 2', 'p2:home')],
  ]);

  return { texto, kb };
}

function telaNovoProduto() {
  const texto =
    `➕ *NOVO PRODUTO*\n\n` +
    `Envie os dados no formato:\n` +
    `\`Nome | Preço | Estoque | Link | Imagem\`\n\n` +
    `Exemplo:\n` +
    `\`Google Play | 15,00 | 20 | https://wa.me/... | https://i.imgur.com/abc.png\`\n\n` +
    `• Preço pode ser 15 ou 15,50\n` +
    `• Link e Imagem são opcionais (use \`-\` para pular)`;

  return {
    texto,
    kb: Markup.inlineKeyboard([[Markup.button.callback('❌ Cancelar', 'p2:home')]]),
  };
}

// ============================================================================
// TELA DE CARROSSEL / DEEP LINK
// ============================================================================

function telaCarrossel() {
  const prods = obterProdutos();
  const texto =
    `🎠 *CARROSSEL / DEEP LINK*\n\n` +
    `Escolha uma categoria (produto) para gerenciar os cartões de imagem + botão, ou envie um carrossel direto.`;

  const linhas = prods.map((p, idx) => [
    Markup.button.callback(`📦 ${p.nome}`, `p2:cards:${p.id}:0`),
  ]);
  linhas.push([Markup.button.callback('📤 Enviar imagem + botão avulso', 'p2:send_single')]);
  linhas.push([Markup.button.callback('⬅️ Painel 2', 'p2:home')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

function telaCardsCategoria(produtoId, pagina = 0) {
  const prod = getProduto(produtoId);
  const cards = listarCards(produtoId);
  const POR = 6;
  const total = cards.length;
  const totalPags = Math.max(1, Math.ceil(total / POR));
  const p = Math.min(Math.max(0, pagina), totalPags - 1);
  const fatia = cards.slice(p * POR, p * POR + POR);

  const texto =
    `🎠 *CARTÕES DE DEEP LINK*\n` +
    `📦 Categoria: *${prod?.nome || produtoId}*\n\n` +
    `Cartões cadastrados: *${total}*\n\n` +
    `Cada cartão tem: imagem + título + descrição + link.`;

  const linhas = [];
  fatia.forEach((c, i) => {
    const idx = p * POR + i;
    linhas.push([
      Markup.button.callback(`🖼️ ${String(c.titulo || 'Card').slice(0, 28)} → ${String(c.link || '').slice(0, 30)}`, `p2:card:${produtoId}:${idx}`),
    ]);
  });

  const nav = [];
  if (p > 0) nav.push(Markup.button.callback('⬅️ Anterior', `p2:cards:${produtoId}:${p - 1}`));
  if (p < totalPags - 1) nav.push(Markup.button.callback('Próxima ➡️', `p2:cards:${produtoId}:${p + 1}`));
  if (nav.length) linhas.push(nav);

  linhas.push([Markup.button.callback('➕ Novo cartão', `p2:card_new:${produtoId}`)]);
  linhas.push([Markup.button.callback('📤 Enviar para todos', `p2:send_cards:${produtoId}`)]);
  linhas.push([Markup.button.callback('⬅️ Carrossel', 'p2:carrossel')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

// ============================================================================
// ENVIO: IMAGEM + BOTÃO DEEP LINK (individual)
// ============================================================================

async function enviarCardWhats(sock, jid, card) {
  const params = JSON.stringify({
    display_text: card.botaoTexto || '🔗 Abrir',
    url: card.link,
    merchant_url: card.link,
  });

  if (card.imagem) {
    await sock.sendMessage(jid, {
      image: { url: card.imagem },
      caption: `${card.titulo ? `*${card.titulo}*\n\n` : ''}${card.descricao || ''}`.trim(),
      mimetype: 'image/jpeg',
      footer: adminStore.getConfig().loja.nome,
      templateButtons: [
        {
          index: 1,
          nativeFlowInfo: { name: 'cta_url', paramsJson: params },
        },
      ],
    });
  } else {
    await sock.sendMessage(jid, {
      interactive: {
        body: `${card.titulo ? `*${card.titulo}*\n\n` : ''}${card.descricao || ''}`.trim(),
        footer: adminStore.getConfig().loja.nome,
        nativeFlow: {
          buttons: [
            { type: 'cta_url', name: 'cta_url', text: card.botaoTexto || '🔗 Abrir', url: card.link, buttonParamsJson: params, paramsJson: params },
          ],
        },
      },
    });
  }
}

async function enviarCarrosselParaJid(sock, jid, cards) {
  // Envia cada cartão em sequência
  for (const card of cards) {
    try {
      await enviarCardWhats(sock, jid, card);
    } catch (e) {
      console.warn('[P2] Falha enviar card:', e.message);
    }
  }
}

function listarDestinatarios(modo) {
  const uMap = usuariosMap();
  const lista = [];
  for (const [key, u] of uMap.entries()) {
    if (!u || u.banned) continue;
    if (modo === 'nao_afiliado') {
      if (u.indicador) continue;
    }
    const destino = u.chatJid || key;
    if (destino) lista.push({ key, destino, nome: u.nome || '-', numero: u.numero || '-' });
  }
  return lista;
}

// ============================================================================
// CANAL DE ABASTECIMENTO
// ============================================================================

function telaCanal() {
  const cfg = adminStore.getConfig();
  const canal = cfg.notificacoes?.canalNotificacoes || '(não configurado)';
  const template = cfg.mensagens?.canalAbastecimento || '';

  const texto =
    `📢 *CANAL DE ABASTECIMENTO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🆔 JID: \`${canal}\`\n\n` +
    `📝 Template atual:\n\`${template || '(vazio)'}\`\n\n` +
    `Use {usuario}, {produto}, {valor}, {data}, {hora}`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('🆔 Definir JID do canal', 'p2:canal_setjid')],
    [Markup.button.callback('📝 Editar template', 'p2:canal_template')],
    [Markup.button.callback('📤 Publicar teste', 'p2:canal_test')],
    [Markup.button.callback('⬅️ Painel 2', 'p2:home')],
  ]);

  return { texto, kb };
}

// ============================================================================
// ENVIO SEGURO
// ============================================================================

async function mostrar(ctx, texto, kb, edit = true) {
  try {
    if (edit) await ctx.editMessageText(texto, { parse_mode: 'Markdown', ...kb });
    else await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
  } catch (_) {
    try { await ctx.reply(texto, { parse_mode: 'Markdown', ...kb }); } catch (_) {}
  }
}

// ============================================================================
// REGISTRO DE HANDLERS
// ============================================================================

function registrar(bot, helpers) {
  H = helpers || {};

  // ---------- HOME ----------
  bot.action('p2:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuP2();
    await mostrar(ctx, texto, kb);
  });

  // ---------- LISTA PAGINADA ----------
  bot.action(/^p2:prods:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const pagina = parseInt(ctx.match[1], 10) || 0;
    const { texto, kb } = listarProdutosPaginado(pagina);
    await mostrar(ctx, texto, kb);
  });

  // ---------- CARD DO PRODUTO (índice da lista) ----------
  bot.action(/^p2:prod:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const prods = obterProdutos();
    const prod = prods[idx];
    if (!prod) return ctx.answerCbQuery('Produto não encontrado');
    const { texto, kb } = cardProduto(prod.id);
    await mostrar(ctx, texto, kb);
  });

  // ---------- NOVO PRODUTO ----------
  bot.action('p2:novo', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'novo_produto' });
    const { texto, kb } = telaNovoProduto();
    await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
  });

  // ---------- EDITAR CAMPOS ----------
  bot.action(/^p2:edit:(nome|preco|estoque|link|imagem|desc):(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const campo = ctx.match[1];
    const id = ctx.match[2];
    const prod = getProduto(id);
    if (!prod) return ctx.reply('Produto não encontrado.');

    estadosAdminP2.set(String(ctx.from.id), { acao: `edit_${campo}`, produtoId: id });
    const labels = {
      nome: 'Nome do produto',
      preco: 'Preço em reais (ex: 15 ou 15,50)',
      estoque: 'Estoque (número inteiro)',
      link: 'Link (https://...)',
      imagem: 'URL da imagem (https://...)',
      desc: 'Descrição',
    };
    await ctx.reply(
      `✏️ *Editar ${campo}*\n\nProduto: *${prod.nome}*\nAtual: \`${String(prod[campo === 'desc' ? 'descricao' : campo] || '')}\`\n\nDigite o novo valor (${labels[campo]}):`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- REMOVER PRODUTO ----------
  bot.action(/^p2:del:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const prod = getProduto(id);
    if (!prod) return ctx.reply('Produto não encontrado.');
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Confirmar exclusão', `p2:del_yes:${id}`)],
      [Markup.button.callback('❌ Cancelar', `p2:prod:${id}`)],
    ]);
    await ctx.reply(`🗑️ *Remover produto*\n\nConfirmar remoção de *${prod.nome}*?`, { parse_mode: 'Markdown', ...kb });
  });

  bot.action(/^p2:del_yes:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️ Removido');
    const id = ctx.match[1];
    removerProduto(id);
    aplicarProdutosNoFlow3();
    const { texto, kb } = menuP2();
    await mostrar(ctx, texto, kb);
  });

  // ---------- ZERAR ESTOQUE (todos) ----------
  bot.action('p2:stock_zero', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Confirmar zerar', 'p2:stock_zero_yes')],
      [Markup.button.callback('❌ Cancelar', 'p2:home')],
    ]);
    await ctx.reply('🧹 *Zerar estoque de TODOS os produtos?*', { parse_mode: 'Markdown', ...kb });
  });

  bot.action('p2:stock_zero_yes', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🧹 Zerado');
    const lista = obterProdutos().map(p => ({ ...p, estoque: 0 }));
    salvarProdutosLista(lista);
    aplicarProdutosNoFlow3();
    const { texto, kb } = menuP2();
    await mostrar(ctx, texto, kb);
  });

  // ---------- CARROSSEL ----------
  bot.action('p2:carrossel', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = telaCarrossel();
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:cards:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const pagina = parseInt(ctx.match[2], 10) || 0;
    const { texto, kb } = telaCardsCategoria(id, pagina);
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:card_new:([^:]+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    estadosAdminP2.set(String(ctx.from.id), { acao: 'novo_card', produtoId: id });
    await ctx.reply(
      `➕ *NOVO CARTÃO DE DEEP LINK*\n\nEnvie no formato:\n` +
      `\`Título | Descrição | Link | Imagem | Botão\`\n\n` +
      `Exemplo:\n\`Netflix 4K | Assista em qualquer lugar | https://wa.me/... | https://i.imgur.com/abc.png | Ver oferta\`\n\n` +
      `• Descrição, Imagem e Botão são opcionais (use \`-\` para pular).`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action(/^p2:card:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const idx = parseInt(ctx.match[2], 10);
    const cards = listarCards(id);
    const c = cards[idx];
    if (!c) return ctx.answerCbQuery('Cartão não encontrado');

    const texto =
      `🖼️ *CARTÃO #${idx + 1}*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Título: *${c.titulo || '-'}*\n` +
      `Descrição: ${c.descricao || '-'}\n` +
      `Link: ${c.link || '-'}\n` +
      `Botão: ${c.botaoTexto || '🔗 Abrir'}\n` +
      `Imagem: ${c.imagem || '(sem)'}`;

    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('📤 Enviar avulso pra mim', `p2:card_sendme:${id}:${idx}`)],
      [Markup.button.callback('🗑️ Remover cartão', `p2:card_del:${id}:${idx}`)],
      [Markup.button.callback('⬅️ Cartões', `p2:cards:${id}:0`)],
    ]);
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:card_sendme:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('📤 Enviando...');
    const id = ctx.match[1];
    const idx = parseInt(ctx.match[2], 10);
    const cards = listarCards(id);
    const c = cards[idx];
    if (!c) return;
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    const jidDono = H?.OWNER_WHATSAPP_NUMBER
      ? `${String(H.OWNER_WHATSAPP_NUMBER).replace(/\D/g, '')}@s.whatsapp.net`
      : null;
    if (!jidDono) return ctx.reply('❌ OWNER_WHATSAPP_NUMBER não configurado.');
    try {
      await enviarCardWhats(s, jidDono, c);
      await ctx.reply('✅ Cartão enviado no seu WhatsApp!');
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  bot.action(/^p2:card_del:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️ Removido');
    const id = ctx.match[1];
    const idx = parseInt(ctx.match[2], 10);
    removerCard(id, idx);
    const { texto, kb } = telaCardsCategoria(id, 0);
    await mostrar(ctx, texto, kb);
  });

  // ---------- ENVIAR CARROSSEL DA CATEGORIA ----------
  bot.action(/^p2:send_cards:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const cards = listarCards(id);
    if (!cards.length) return ctx.reply('⚠️ Nenhum cartão cadastrado nesta categoria.');

    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('👥 Todos os usuários', `p2:send_go:${id}:todos`)],
      [Markup.button.callback('🚫 Só não afiliados', `p2:send_go:${id}:nao_afiliado`)],
      [Markup.button.callback('⬅️ Cartões', `p2:cards:${id}:0`)],
    ]);
    await mostrar(ctx, `📤 *Enviar ${cards.length} cartão(ões) para:*`, kb);
  });

  // ---------- ENVIO AVULSO (IMAGEM + BOTÃO) ----------
  bot.action('p2:send_single', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'single_card' });
    await ctx.reply(
      `📤 *ENVIAR IMAGEM + BOTÃO AVULSO*\n\nEnvie no formato:\n` +
      `\`Título | Descrição | Link | Imagem | Botão\`\n\n` +
      `Depois você escolhe para quem enviar.`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- ENVIO EM MASSA (executa) ----------
  bot.action(/^p2:send_go:([^:]+):(todos|nao_afiliado)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const id = ctx.match[1];
    const modo = ctx.match[2];
    await ctx.answerCbQuery('📤 Enviando...');

    const cards = listarCards(id);
    if (!cards.length) return ctx.reply('⚠️ Nenhum cartão.');

    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');

    const destinos = listarDestinatarios(modo);
    if (!destinos.length) return ctx.reply('⚠️ Nenhum destinatário encontrado.');

    let enviados = 0, falhas = 0;
    for (const d of destinos) {
      try {
        await enviarCarrosselParaJid(s, d.destino, cards);
        enviados++;
        await new Promise(r => setTimeout(r, 900));
      } catch (e) {
        falhas++;
      }
    }
    await ctx.reply(`✅ *Envio concluído!*\n\nEnviados: ${enviados}\nFalhas: ${falhas}`);
  });

  // ---------- CANAL DE ABASTECIMENTO ----------
  bot.action('p2:canal', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = telaCanal();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p2:canal_setjid', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'canal_jid' });
    await ctx.reply('🆔 Envie o JID do canal/grupo (ex: `1203630...@newsletter` ou `1203630...@g.us`):', { parse_mode: 'Markdown' });
  });

  bot.action('p2:canal_template', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'canal_template' });
    await ctx.reply(
      `📝 *Template de Abastecimento*\n\nEnvie o texto usando:\n` +
      `{usuario} {produto} {valor} {data} {hora}\n\n` +
      `Exemplo:\n\`🛍 LOGIN COMPRADO\n\n👤 Usuário: {usuario}\n📺 Serviço: {produto}\n💰 Valor: R$ {valor}\n📅 {data} {hora}\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action('p2:canal_test', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('📤 Publicando...');
    const s = sock();
    const cfg = adminStore.getConfig();
    const canal = cfg.notificacoes?.canalNotificacoes;
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    if (!canal) return ctx.reply('❌ Configure o JID do canal primeiro.');

    const template = cfg.mensagens?.canalAbastecimento ||
      `🛍 LOGIN COMPRADO\n\n👤 Usuário: {usuario}\n📺 Serviço: {produto}\n💰 Valor: R$ {valor}\n📅 {data} {hora}`;
    const agora = new Date();
    const msg = template
      .replace(/{usuario}/g, '554499564227')
      .replace(/{produto}/g, 'NETFLIX PREMIUM')
      .replace(/{valor}/g, '15,00')
      .replace(/{data}/g, agora.toLocaleDateString('pt-BR'))
      .replace(/{hora}/g, agora.toLocaleTimeString('pt-BR', { hour12: false }));

    try {
      await s.sendMessage(canal, { text: msg });
      await ctx.reply('✅ Mensagem de teste enviada no canal!');
    } catch (e) {
      await ctx.reply(`❌ Erro ao publicar: ${e.message}`);
    }
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO DO PAINEL 2
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP2.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt.startsWith('/')) {
      estadosAdminP2.delete(tgId);
      return next();
    }

    try {
      // ---------- NOVO PRODUTO ----------
      if (estado.acao === 'novo_produto') {
        estadosAdminP2.delete(tgId);
        const partes = txt.split('|').map(p => p.trim());
        const nome = partes[0];
        if (!nome) return ctx.reply('❌ Nome obrigatório. Tente novamente.');

        const precoTxt = (partes[1] || '0').replace(',', '.');
        const preco = Math.max(0, Math.round(parseFloat(precoTxt) * 100)) || 0;
        const estoque = parseInt(partes[2] || '0', 10) || 0;
        const link = partes[3] && partes[3] !== '-' ? partes[3] : '';
        const imagem = partes[4] && partes[4] !== '-' ? partes[4] : '';
        const descricao = partes[5] || '';

        const lista = obterProdutos();
        let id = slugify(nome);
        while (lista.some(p => p.id === id)) id = `${id}_${Math.floor(Math.random() * 99)}`;

        const novo = { id, nome, descricao, preco, estoque, link, imagem };
        lista.push(novo);
        salvarProdutosLista(lista);
        aplicarProdutosNoFlow3();

        return ctx.reply(
          `✅ *Produto criado!*\n\nID: \`${id}\`\nNome: *${nome}*\n💰 ${money(preco)}\n📦 Est: ${estoque}`,
          { parse_mode: 'Markdown', ...cardProduto(id).kb }
        );
      }

      // ---------- EDITAR CAMPO ----------
      if (estado.acao && estado.acao.startsWith('edit_')) {
        estadosAdminP2.delete(tgId);
        const campo = estado.acao.replace('edit_', '');
        const id = estado.produtoId;
        const prod = getProduto(id);
        if (!prod) return ctx.reply('Produto não encontrado.');

        let patch = {};
        if (campo === 'nome') patch.nome = txt;
        else if (campo === 'preco') {
          const preco = Math.max(0, Math.round(parseFloat(txt.replace(',', '.')) * 100));
          if (isNaN(preco)) return ctx.reply('❌ Preço inválido.');
          patch.preco = preco;
        } else if (campo === 'estoque') {
          const qtd = parseInt(txt, 10);
          if (isNaN(qtd) || qtd < 0) return ctx.reply('❌ Estoque inválido.');
          patch.estoque = qtd;
        } else if (campo === 'link') patch.link = txt;
        else if (campo === 'imagem') patch.imagem = txt;
        else if (campo === 'desc') patch.descricao = txt;

        atualizarProduto(id, patch);
        aplicarProdutosNoFlow3();
        const { texto, kb } = cardProduto(id);
        return ctx.reply(`✅ Atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- NOVO CARTÃO ----------
      if (estado.acao === 'novo_card') {
        estadosAdminP2.delete(tgId);
        const partes = txt.split('|').map(p => p.trim());
        const titulo = partes[0] || 'Promoção';
        const descricao = partes[1] && partes[1] !== '-' ? partes[1] : '';
        const link = partes[2] && partes[2] !== '-' ? partes[2] : '';
        const imagem = partes[3] && partes[3] !== '-' ? partes[3] : '';
        const botaoTexto = partes[4] && partes[4] !== '-' ? partes[4] : '🔗 Abrir';

        if (!link) return ctx.reply('❌ Link obrigatório no cartão. Tente novamente.');

        adicionarCard(estado.produtoId, { titulo, descricao, link, imagem, botaoTexto });
        const { texto, kb } = telaCardsCategoria(estado.produtoId, 0);
        return ctx.reply(`✅ Cartão adicionado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- CARD AVULSO ----------
      if (estado.acao === 'single_card') {
        estadosAdminP2.delete(tgId);
        const partes = txt.split('|').map(p => p.trim());
        const card = {
          titulo: partes[0] || 'Promoção',
          descricao: partes[1] && partes[1] !== '-' ? partes[1] : '',
          link: partes[2] || '',
          imagem: partes[3] && partes[3] !== '-' ? partes[3] : '',
          botaoTexto: partes[4] && partes[4] !== '-' ? partes[4] : '🔗 Abrir',
        };
        if (!card.link) return ctx.reply('❌ Link obrigatório.');

        cacheP2.set(tgId, { singleCard: card });
        const kb = Markup.inlineKeyboard([
          [Markup.button.callback('👥 Todos', 'p2:single_go:todos')],
          [Markup.button.callback('🚫 Não afiliados', 'p2:single_go:nao_afiliado')],
          [Markup.button.callback('👤 Número específico', 'p2:single_go:numero')],
        ]);
        return ctx.reply('📤 Para quem deseja enviar este cartão?', { parse_mode: 'Markdown', ...kb });
      }

      // ---------- CANAL JID ----------
      if (estado.acao === 'canal_jid') {
        estadosAdminP2.delete(tgId);
        adminStore.setConfigPath('notificacoes.canalNotificacoes', txt);
        const { texto, kb } = telaCanal();
        return ctx.reply(`✅ JID salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- CANAL TEMPLATE ----------
      if (estado.acao === 'canal_template') {
        estadosAdminP2.delete(tgId);
        adminStore.setConfigPath('mensagens.canalAbastecimento', txt);
        const { texto, kb } = telaCanal();
        return ctx.reply(`✅ Template salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- NÚMERO ESPECÍFICO PARA CARD AVULSO ----------
      if (estado.acao === 'single_numero') {
        estadosAdminP2.delete(tgId);
        const card = cacheP2.get(tgId)?.singleCard;
        if (!card) return ctx.reply('❌ Cartão não encontrado.');
        const numero = txt.replace(/\D/g, '');
        const jid = `${numero}@s.whatsapp.net`;
        const s = sock();
        if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
        try {
          await enviarCardWhats(s, jid, card);
          return ctx.reply('✅ Enviado!');
        } catch (e) {
          return ctx.reply(`❌ Erro: ${e.message}`);
        }
      }

      return next();
    } catch (e) {
      console.error('[PAINEL2] Erro texto:', e);
      estadosAdminP2.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar.');
    }
  });

  // ---------- ENVIO AVULSO (callbacks de destino) ----------
  bot.action(/^p2:single_go:(todos|nao_afiliado|numero)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const modo = ctx.match[1];
    const tgId = String(ctx.from.id);
    const card = cacheP2.get(tgId)?.singleCard;
    if (!card) return ctx.answerCbQuery('Cartão não encontrado');

    if (modo === 'numero') {
      estadosAdminP2.set(tgId, { acao: 'single_numero' });
      await ctx.answerCbQuery();
      return ctx.reply('👤 Envie o número com DDI (ex: 554499564227):');
    }

    await ctx.answerCbQuery('📤 Enviando...');
    const destinos = listarDestinatarios(modo);
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    if (!destinos.length) return ctx.reply('⚠️ Nenhum destinatário.');

    let enviados = 0, falhas = 0;
    for (const d of destinos) {
      try {
        await enviarCardWhats(s, d.destino, card);
        enviados++;
        await new Promise(r => setTimeout(r, 900));
      } catch (_) { falhas++; }
    }
    await ctx.reply(`✅ *Envio concluído!*\n\nEnviados: ${enviados}\nFalhas: ${falhas}`);
  });

  console.log('[PAINEL2] Handlers registrados.');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  registrar,
  obterProdutos,
  getProduto,
  atualizarProduto,
  removerProduto,
  salvarProdutosLista,
  aplicarProdutosNoFlow3,
  listarCards,
  adicionarCard,
  removerCard,
  enviarCardWhats,
  enviarCarrosselParaJid,
  estadosAdminP2,
};
