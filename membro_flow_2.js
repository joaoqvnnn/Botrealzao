// painel_flow_2.js
// ============================================================================
// PAINEL 2 — PRODUTOS, ESTOQUE, DEEP LINKS, CARROSSEL E CANAL
// ============================================================================

const { Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');
const adminStore = require('./admin_store');

// Lazy require (evita dependência circular)
const _flowsCache = {};
function getFlow(n) {
  if (!(n in _flowsCache)) {
    try { _flowsCache[n] = require(`./membro_flow_${n}`); }
    catch (_) { _flowsCache[n] = null; }
  }
  return _flowsCache[n];
}

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const PRODUTOS_FILE = path.join(AUTH_FOLDER, 'produtos.json');
const CARDS_FILE    = path.join(AUTH_FOLDER, 'categorias_deeplink.json');

const estadosAdminP2 = new Map();
const cacheP2 = new Map();

let H = null;

// ============================================================================
// HELPERS
// ============================================================================

function money(c) { return `R$ ${((Number(c) || 0) / 100).toFixed(2).replace('.', ',')}`; }
function sock() { return H?.getSock?.() || null; }
function usuariosMap() { return H?.getUsuarios?.() || new Map(); }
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
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.warn(`[P2] Erro lendo ${path.basename(file)}:`, e.message); }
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
// PRODUTOS
// ============================================================================

function obterProdutosBase() {
  const salvos = lerJson(PRODUTOS_FILE, null);
  if (Array.isArray(salvos) && salvos.length) return salvos;

  const f3 = getFlow(3);
  const base = f3?.PREMIUM_CONFIG?.PRODUTOS || [];
  return base.map(p => ({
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

function obterProdutos() { return obterProdutosBase(); }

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

function aplicarProdutosNoFlow3() {
  const lista = obterProdutos();
  const f3 = getFlow(3);
  if (!f3?.PREMIUM_CONFIG) return;
  f3.PREMIUM_CONFIG.PRODUTOS = lista.map(p => ({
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
// CARDS / DEEP LINKS
// ============================================================================

function obterCards() {
  const obj = lerJson(CARDS_FILE, {});
  if (typeof obj !== 'object' || Array.isArray(obj)) return {};
  return obj;
}

function salvarCards(obj) { salvarJson(CARDS_FILE, obj); }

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
    `Edite preços, estoque, links e imagens. Cada produto vira uma categoria de deep links/carrossel.`;

  const linhas = [];
  prods.slice(0, 8).forEach((p, idx) => {
    linhas.push([
      Markup.button.callback(`📦 ${p.nome} • ${money(p.preco)} • Est: ${p.estoque}`, `p2:prod:${idx}`),
    ]);
  });
  if (prods.length > 8) linhas.push([Markup.button.callback('➡️ Ver todos os produtos', 'p2:prods:1')]);

  linhas.push([
    Markup.button.callback('➕ Novo produto', 'p2:novo'),
    Markup.button.callback('🧹 Zerar estoque', 'p2:stock_zero'),
  ]);
  linhas.push([
    Markup.button.callback('🎠 Carrossel / Deep Link', 'p2:carrossel'),
    Markup.button.callback('📢 Canal Abastecimento', 'p2:canal'),
  ]);
  linhas.push([Markup.button.callback('⬅️ Menu Admin', 'admin:home')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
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
    return [Markup.button.callback(`📦 ${prod.nome} • ${money(prod.preco)} • Est: ${prod.estoque}`, `p2:prod:${idx}`)];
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
  return {
    texto:
      `➕ *NOVO PRODUTO*\n\n` +
      `Envie no formato:\n` +
      `\`Nome | Preço | Estoque | Link | Imagem | Descrição\`\n\n` +
      `Exemplo:\n` +
      `\`Google Play | 15,00 | 20 | https://wa.me/... | https://i.imgur.com/abc.png | Conta Google Play\`\n\n` +
      `• Preço pode ser 15 ou 15,50\n` +
      `• Link, Imagem e Descrição são opcionais (use \`-\` para pular)`,
    kb: Markup.inlineKeyboard([[Markup.button.callback('❌ Cancelar', 'p2:home')]]),
  };
}

// ============================================================================
// CARROSSEL
// ============================================================================

function telaCarrossel() {
  const prods = obterProdutos();
  const texto =
    `🎠 *CARROSSEL / DEEP LINK*\n\n` +
    `Escolha uma categoria (produto) para gerenciar os cartões de imagem + botão.`;

  const linhas = prods.map(p => [Markup.button.callback(`📦 ${p.nome}`, `p2:cards:${p.id}:0`)]);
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
    `Cartões: *${total}*\n\n` +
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
// ENVIO DE CARD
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
      footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
      templateButtons: [
        { index: 1, nativeFlowInfo: { name: 'cta_url', paramsJson: params } },
      ],
    });
  } else {
    await sock.sendMessage(jid, {
      interactive: {
        body: `${card.titulo ? `*${card.titulo}*\n\n` : ''}${card.descricao || ''}`.trim(),
        footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
        nativeFlow: {
          buttons: [{
            type: 'cta_url',
            name: 'cta_url',
            text: card.botaoTexto || '🔗 Abrir',
            url: card.link,
            buttonParamsJson: params,
            paramsJson: params,
          }],
        },
      },
    });
  }
}

async function enviarCarrosselParaJid(sock, jid, cards) {
  for (const card of cards) {
    try { await enviarCardWhats(sock, jid, card); }
    catch (e) { console.warn('[P2] Falha enviar card:', e.message); }
  }
}

function listarDestinatarios(modo) {
  const uMap = usuariosMap();
  const lista = [];
  for (const [key, u] of uMap.entries()) {
    if (!u || u.banned) continue;
    if (modo === 'nao_afiliado' && u.indicador) continue;
    const destino = u.chatJid || key;
    if (destino) lista.push({ key, destino, nome: u.nome || '-', numero: u.numero || '-' });
  }
  return lista;
}

// ============================================================================
// CANAL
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

async function mostrar(ctx, texto, kb, edit = true) {
  try {
    if (edit) await ctx.editMessageText(texto, { parse_mode: 'Markdown', ...kb });
    else await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
  } catch (_) {
    try { await ctx.reply(texto, { parse_mode: 'Markdown', ...kb }); } catch (_) {}
  }
}

// ============================================================================
// REGISTRO
// ============================================================================

function registrar(bot, helpers) {
  H = helpers || {};

  bot.action('p2:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuP2();
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:prods:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = listarProdutosPaginado(parseInt(ctx.match[1], 10) || 0);
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:prod:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const prods = obterProdutos();
    const prod = prods[parseInt(ctx.match[1], 10)];
    if (!prod) return ctx.answerCbQuery('Produto não encontrado');
    const { texto, kb } = cardProduto(prod.id);
    await mostrar(ctx, texto, kb);
  });

  bot.action('p2:novo', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'novo_produto' });
    const { texto, kb } = telaNovoProduto();
    await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
  });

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
      estoque: 'Estoque (inteiro)',
      link: 'Link (https://...)',
      imagem: 'URL da imagem (https://...)',
      desc: 'Descrição',
    };
    await ctx.reply(
      `✏️ *Editar ${campo}*\n\nProduto: *${prod.nome}*\nAtual: \`${String(prod[campo === 'desc' ? 'descricao' : campo] || '')}\`\n\nNovo valor (${labels[campo]}):`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action(/^p2:del:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const prod = getProduto(id);
    if (!prod) return ctx.reply('Produto não encontrado.');
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Confirmar exclusão', `p2:del_yes:${id}`)],
      [Markup.button.callback('❌ Cancelar', `p2:prod:0`)],
    ]);
    await ctx.reply(`🗑️ *Remover produto*\n\nConfirmar remoção de *${prod.nome}*?`, { parse_mode: 'Markdown', ...kb });
  });

  bot.action(/^p2:del_yes:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️ Removido');
    removerProduto(ctx.match[1]);
    aplicarProdutosNoFlow3();
    const { texto, kb } = menuP2();
    await mostrar(ctx, texto, kb);
  });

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

  bot.action('p2:carrossel', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = telaCarrossel();
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:cards:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = telaCardsCategoria(ctx.match[1], parseInt(ctx.match[2], 10) || 0);
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:card_new:([^:]+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    estadosAdminP2.set(String(ctx.from.id), { acao: 'novo_card', produtoId: id });
    await ctx.reply(
      `➕ *NOVO CARTÃO DE DEEP LINK*\n\nEnvie:\n` +
      `\`Título | Descrição | Link | Imagem | Botão\`\n\n` +
      `Exemplo:\n\`Netflix 4K | Assista em qualquer lugar | https://wa.me/... | https://i.imgur.com/abc.png | Ver oferta\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action(/^p2:card:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const idx = parseInt(ctx.match[2], 10);
    const c = listarCards(id)[idx];
    if (!c) return ctx.answerCbQuery('Cartão não encontrado');

    const texto =
      `🖼️ *CARTÃO #${idx + 1}*\n━━━━━━━━━━━━━━━━━━━━\n` +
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
    const c = listarCards(id)[idx];
    if (!c) return;
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    const jidDono = H?.OWNER_WHATSAPP_NUMBER ? `${String(H.OWNER_WHATSAPP_NUMBER).replace(/\D/g, '')}@s.whatsapp.net` : null;
    if (!jidDono) return ctx.reply('❌ OWNER_WHATSAPP_NUMBER não configurado.');
    try {
      await enviarCardWhats(s, jidDono, c);
      await ctx.reply('✅ Cartão enviado!');
    } catch (e) { await ctx.reply(`❌ Erro: ${e.message}`); }
  });

  bot.action(/^p2:card_del:([^:]+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️ Removido');
    const id = ctx.match[1];
    removerCard(id, parseInt(ctx.match[2], 10));
    const { texto, kb } = telaCardsCategoria(id, 0);
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p2:send_cards:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const id = ctx.match[1];
    const cards = listarCards(id);
    if (!cards.length) return ctx.reply('⚠️ Nenhum cartão cadastrado.');

    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('👥 Todos os usuários', `p2:send_go:${id}:todos`)],
      [Markup.button.callback('🚫 Só não afiliados', `p2:send_go:${id}:nao_afiliado`)],
      [Markup.button.callback('⬅️ Cartões', `p2:cards:${id}:0`)],
    ]);
    await mostrar(ctx, `📤 *Enviar ${cards.length} cartão(ões) para:*`, kb);
  });

  bot.action('p2:send_single', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP2.set(String(ctx.from.id), { acao: 'single_card' });
    await ctx.reply(
      `📤 *ENVIAR IMAGEM + BOTÃO AVULSO*\n\nEnvie:\n` +
      `\`Título | Descrição | Link | Imagem | Botão\``,
      { parse_mode: 'Markdown' }
    );
  });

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
    if (!destinos.length) return ctx.reply('⚠️ Nenhum destinatário.');

    let enviados = 0, falhas = 0;
    for (const d of destinos) {
      try {
        await enviarCarrosselParaJid(s, d.destino, cards);
        enviados++;
        await new Promise(r => setTimeout(r, 900));
      } catch (_) { falhas++; }
    }
    await ctx.reply(`✅ *Envio concluído!*\n\nEnviados: ${enviados}\nFalhas: ${falhas}`);
  });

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
      `📝 *Template de Abastecimento*\n\nUse:\n{usuario} {produto} {valor} {data} {hora}\n\nExemplo:\n\`🛍 LOGIN COMPRADO\n\n👤 Usuário: {usuario}\n📺 Serviço: {produto}\n💰 Valor: R$ {valor}\n📅 {data} {hora}\``,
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
    } catch (e) { await ctx.reply(`❌ Erro: ${e.message}`); }
  });

  // ---------- TEXTOS ----------
  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP2.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt.startsWith('/')) { estadosAdminP2.delete(tgId); return next(); }

    try {
      if (estado.acao === 'novo_produto') {
        estadosAdminP2.delete(tgId);
        const partes = txt.split('|').map(p => p.trim());
        const nome = partes[0];
        if (!nome) return ctx.reply('❌ Nome obrigatório.');
        const preco = Math.max(0, Math.round(parseFloat((partes[1] || '0').replace(',', '.')) * 100)) || 0;
        const estoque = parseInt(partes[2] || '0', 10) || 0;
        const link = partes[3] && partes[3] !== '-' ? partes[3] : '';
        const imagem = partes[4] && partes[4] !== '-' ? partes[4] : '';
        const descricao = partes[5] || '';

        const lista = obterProdutos();
        let id = slugify(nome);
        while (lista.some(p => p.id === id)) id = `${id}_${Math.floor(Math.random() * 99)}`;

        lista.push({ id, nome, descricao, preco, estoque, link, imagem });
        salvarProdutosLista(lista);
        aplicarProdutosNoFlow3();

        return ctx.reply(
          `✅ *Produto criado!*\n\nID: \`${id}\`\nNome: *${nome}*\n💰 ${money(preco)}\n📦 Est: ${estoque}`,
          { parse_mode: 'Markdown', ...cardProduto(id).kb }
        );
      }

      if (estado.acao && estado.acao.startsWith('edit_')) {
        estadosAdminP2.delete(tgId);
        const campo = estado.acao.replace('edit_', '');
        const id = estado.produtoId;
        const prod = getProduto(id);
        if (!prod) return ctx.reply('Produto não encontrado.');

        const patch = {};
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

      if (estado.acao === 'novo_card') {
        estadosAdminP2.delete(tgId);
        const partes = txt.split('|').map(p => p.trim());
        const titulo = partes[0] || 'Promoção';
        const descricao = partes[1] && partes[1] !== '-' ? partes[1] : '';
        const link = partes[2] && partes[2] !== '-' ? partes[2] : '';
        const imagem = partes[3] && partes[3] !== '-' ? partes[3] : '';
        const botaoTexto = partes[4] && partes[4] !== '-' ? partes[4] : '🔗 Abrir';
        if (!link) return ctx.reply('❌ Link obrigatório.');

        adicionarCard(estado.produtoId, { titulo, descricao, link, imagem, botaoTexto });
        const { texto, kb } = telaCardsCategoria(estado.produtoId, 0);
        return ctx.reply(`✅ Cartão adicionado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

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
        return ctx.reply('📤 Para quem enviar?', { parse_mode: 'Markdown', ...kb });
      }

      if (estado.acao === 'canal_jid') {
        estadosAdminP2.delete(tgId);
        adminStore.setConfigPath('notificacoes.canalNotificacoes', txt);
        const { texto, kb } = telaCanal();
        return ctx.reply(`✅ JID salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      if (estado.acao === 'canal_template') {
        estadosAdminP2.delete(tgId);
        adminStore.setConfigPath('mensagens.canalAbastecimento', txt);
        const { texto, kb } = telaCanal();
        return ctx.reply(`✅ Template salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      if (estado.acao === 'single_numero') {
        estadosAdminP2.delete(tgId);
        const card = cacheP2.get(tgId)?.singleCard;
        if (!card) return ctx.reply('❌ Cartão não encontrado.');
        const numero = txt.replace(/\D/g, '');
        const s = sock();
        if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
        try {
          await enviarCardWhats(s, `${numero}@s.whatsapp.net`, card);
          return ctx.reply('✅ Enviado!');
        } catch (e) { return ctx.reply(`❌ Erro: ${e.message}`); }
      }

      return next();
    } catch (e) {
      console.error('[PAINEL2] Erro:', e);
      estadosAdminP2.delete(tgId);
      return ctx.reply('⚠️ Erro.');
    }
  });

  bot.action(/^p2:single_go:(todos|nao_afiliado|numero)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const modo = ctx.match[1];
    const tgId = String(ctx.from.id);
    const card = cacheP2.get(tgId)?.singleCard;
    if (!card) return ctx.answerCbQuery('Card não encontrado');

    if (modo === 'numero') {
      estadosAdminP2.set(tgId, { acao: 'single_numero' });
      await ctx.answerCbQuery();
      return ctx.reply('👤 Envie o número (DDI + DDD):');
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
// FLUXO WHATSAPP — ADICIONAR SALDO / PIX (ADICIONADO PARA CORRIGIR O ERRO)
// ============================================================================

const estadosUsuario = new Map();

const PIX_CONFIG = {
  PIX_KEY: process.env.PIX_KEY || '',
  PIX_NOME: process.env.PIX_NOME || 'DOGUINHA STORE',
  PIX_CIDADE: process.env.PIX_CIDADE || 'SAO PAULO',
  VALORES_MENU: [500, 1000, 2000, 5000, 10000],
  VALOR_MINIMO: 500,
  VALOR_MAXIMO: 50000,
  EXPIRACAO_MINUTOS: 5,
  MSG_MENU_PIX: '💸 *MENU DE OPÇÕES DE PIX* 💸\n\nEscolha um dos valores abaixo ou digite outro valor:',
  MSG_GERANDO_PAGAMENTO: '⏳ *Gerando pagamento...*',
  MSG_PAGAMENTO_GERADO: '✅ *Pagamento gerado com sucesso!*',
  MSG_PAGAMENTO_PENDENTE: (id, valor) => `⚠️ *PAGAMENTO PENDENTE!*\n\n🆔 ID: ${id}\n💰 Valor: ${money(valor)}`,
  MSG_PIX_INFO: (id, valor, vencimento, expiracao) =>
    `💰 *ADICIONAR SALDO COM PIX* 💠\n\nChave PIX: *${PIX_CONFIG.PIX_KEY || '(não configurada)'}*\nNome: *${PIX_CONFIG.PIX_NOME}*\n\n🆔 ID: ${id}\n💰 Valor: ${money(valor)}\n⏱️ Expira em: ${expiracao} min\n📅 Vencimento: ${vencimento}`,
  MSG_CODIGO_PRONTO: '📋 *Seu código de pagamento está pronto.*',
  MSG_DIGITAR_VALOR: (min, max) => `💰 *ADICIONAR SALDO*\n\nQual valor deseja recarregar?\n\nInforme um valor entre ${money(min)} e ${money(max)}:`,
  MSG_VALOR_INVALIDO: (min, max) => `⚠️ *Valor inválido.*\n\nDigite um valor entre ${money(min)} e ${money(max)}.`,
  MSG_CANCELADO: '❌ *Operação cancelada com sucesso.*',
  BOTAO_DIGITAR_OUTRO: '✏️ Digitar outro valor',
  BOTAO_MENU_PRINCIPAL: '🏠 Menu Principal',
  BOTAO_MENU_PIX: '💸 Menu PIX',
  BOTAO_COPIAR_PIX: '📋 Copiar código',
  BOTAO_CANCELAR: '❌ Cancelar',
};

function gerarBannerPng() {
  return null;
}

function btnReplyWhats(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

async function processarFluxoAdicionarSaldo(sock, jid, userJid, buttonId, textoRecebido, usuarioOuMsgKey) {
  try {
    const loja = adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE';
    const usuario = (usuarioOuMsgKey && typeof usuarioOuMsgKey === 'object' && ('saldo' in usuarioOuMsgKey || 'nome' in usuarioOuMsgKey))
      ? usuarioOuMsgKey
      : { saldo: 0, nome: 'Usuário' };

    const cfg = adminStore.getConfig();
    if (cfg?.pix) {
      if (cfg.pix.chave) PIX_CONFIG.PIX_KEY = cfg.pix.chave;
      if (cfg.pix.nome) PIX_CONFIG.PIX_NOME = cfg.pix.nome;
      if (cfg.pix.cidade) PIX_CONFIG.PIX_CIDADE = cfg.pix.cidade;
      if (Array.isArray(cfg.pix.valoresMenu) && cfg.pix.valoresMenu.length) PIX_CONFIG.VALORES_MENU = cfg.pix.valoresMenu;
      if (typeof cfg.pix.valorMinimo === 'number') PIX_CONFIG.VALOR_MINIMO = cfg.pix.valorMinimo;
      if (typeof cfg.pix.valorMaximo === 'number') PIX_CONFIG.VALOR_MAXIMO = cfg.pix.valorMaximo;
      if (typeof cfg.pix.expiracaoMinutos === 'number') PIX_CONFIG.EXPIRACAO_MINUTOS = cfg.pix.expiracaoMinutos;
    }

    if (buttonId === 'menu_adicionar_saldo' || buttonId === 'menu_pix') {
      const valores = PIX_CONFIG.VALORES_MENU || [];
      const botoes = valores.map(v => btnReplyWhats(`💵 ${money(v)}`, `pix_val_${v}`));
      botoes.push(btnReplyWhats(PIX_CONFIG.BOTAO_DIGITAR_OUTRO, 'pix_digitar_valor'));
      botoes.push(btnReplyWhats(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'));
      await sock.sendMessage(jid, {
        interactive: {
          body: PIX_CONFIG.MSG_MENU_PIX,
          footer: loja,
          nativeFlow: { buttons: botoes },
        },
      });
      return;
    }

    if (buttonId === 'pix_digitar_valor') {
      const estado = estadosUsuario.get(userJid) || {};
      estado.aguardandoValor = true;
      estadosUsuario.set(userJid, estado);
      const msg = PIX_CONFIG.MSG_DIGITAR_VALOR(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO);
      await sock.sendMessage(jid, {
        interactive: {
          body: msg,
          footer: loja,
          nativeFlow: {
            buttons: [
              btnReplyWhats(PIX_CONFIG.BOTAO_CANCELAR, 'pix_cancelar'),
              btnReplyWhats(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'),
            ],
          },
        },
      });
      return;
    }

    if (buttonId === 'pix_cancelar') {
      const estado = estadosUsuario.get(userJid) || {};
      estado.aguardandoValor = false;
      estadosUsuario.set(userJid, estado);
      await sock.sendMessage(jid, {
        interactive: {
          body: PIX_CONFIG.MSG_CANCELADO,
          footer: loja,
          nativeFlow: { buttons: [btnReplyWhats(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal')] },
        },
      });
      return;
    }

    if (buttonId && buttonId.startsWith('pix_val_')) {
      const valor = parseInt(buttonId.replace('pix_val_', ''), 10);
      if (valor && valor >= PIX_CONFIG.VALOR_MINIMO && valor <= PIX_CONFIG.VALOR_MAXIMO) {
        const txid = Date.now().toString().slice(-8);
        const venc = new Date(Date.now() + (PIX_CONFIG.EXPIRACAO_MINUTOS * 60000)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const msg = PIX_CONFIG.MSG_PIX_INFO(txid, valor, venc, PIX_CONFIG.EXPIRACAO_MINUTOS);
        await sock.sendMessage(jid, {
          interactive: {
            body: msg,
            footer: loja,
            nativeFlow: {
              buttons: [
                btnReplyWhats(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal'),
              ],
            },
          },
        });
        return;
      }
    }

    const estado = estadosUsuario.get(userJid);
    if (!buttonId && textoRecebido && estado?.aguardandoValor) {
      const limpo = String(textoRecebido).replace(/R\$/gi, '').replace(/\s/g, '').replace(',', '.').trim();
      const num = parseFloat(limpo);
      const centavos = Math.round(num * 100);
      if (isNaN(num) || centavos < PIX_CONFIG.VALOR_MINIMO || centavos > PIX_CONFIG.VALOR_MAXIMO) {
        await sock.sendMessage(jid, {
          text: PIX_CONFIG.MSG_VALOR_INVALIDO(PIX_CONFIG.VALOR_MINIMO, PIX_CONFIG.VALOR_MAXIMO),
        });
        return;
      }
      estado.aguardandoValor = false;
      estadosUsuario.set(userJid, estado);
      const txid = Date.now().toString().slice(-8);
      const venc = new Date(Date.now() + (PIX_CONFIG.EXPIRACAO_MINUTOS * 60000)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const msg = PIX_CONFIG.MSG_PIX_INFO(txid, centavos, venc, PIX_CONFIG.EXPIRACAO_MINUTOS);
      await sock.sendMessage(jid, {
        interactive: {
          body: msg,
          footer: loja,
          nativeFlow: {
            buttons: [btnReplyWhats(PIX_CONFIG.BOTAO_MENU_PRINCIPAL, 'menu_principal')],
          },
        },
      });
      return;
    }
  } catch (error) {
    console.error('[FLOW2] Erro:', error);
    try {
      await sock.sendMessage(jid, { text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.' });
    } catch (_) {}
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

Object.assign(module.exports, {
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
  // Adicionados para o fluxo WhatsApp:
  processarFluxoAdicionarSaldo,
  estadosUsuario,
  PIX_CONFIG,
  gerarBannerPng,
});
