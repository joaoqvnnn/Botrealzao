// painel_flow_1.js
// ============================================================================
// PAINEL 1 — DASHBOARD & ESTATÍSTICAS + USUÁRIOS/SALDOS/BAN
//             + MANUTENÇÃO + REINICIAR + BACKUP + ADMINS + ESTOQUE
// ============================================================================

const { Markup } = require('telegraf');
const adminStore = require('./admin_store');
const flow3 = require('./membro_flow_3');

// Estados de entrada de texto do admin (por telegramId)
// { acao: 'buscar'|'addsaldo_num'|'addsaldo_val'|'setsaldo_val'|'banir'|'admin_add' }
const estadosAdmin = new Map();

// Cache de listas para callbacks curtos
const cacheListas = new Map(); // telegramId -> { users: [keys...], admins: [...] }

let H = null; // helpers injetados

// ============================================================================
// HELPERS
// ============================================================================

function money(cents) {
  return `R$ ${((Number(cents) || 0) / 100).toFixed(2).replace('.', ',')}`;
}

function sock() {
  return H?.getSock?.() || null;
}

function usuariosMap() {
  return H?.getUsuarios?.() || new Map();
}

function usuariosPorNumeroMap() {
  return H?.getUsuariosPorNumero?.() || new Map();
}

function salvarUsuarios() {
  H?.salvarUsuarios?.();
}

function isAdmin(ctx) {
  const id = String(ctx.from?.id || '');
  return adminStore.isAdminTelegram(id) || (H?.OWNER_TELEGRAM_ID && id === String(H.OWNER_TELEGRAM_ID));
}

function encontrarUsuarioKey(numeroOuTexto) {
  const limpo = String(numeroOuTexto || '').replace(/\D/g, '');
  const uMap = usuariosMap();
  const nMap = usuariosPorNumeroMap();

  if (limpo && nMap.has(limpo)) {
    const k = nMap.get(limpo);
    if (uMap.has(k)) return k;
  }

  for (const [jid, u] of uMap.entries()) {
    const num = String(u.numero || '').replace(/\D/g, '');
    if (limpo && (num === limpo || num.includes(limpo) || limpo.includes(num))) return jid;
    if (String(jid).includes(limpo)) return jid;
    if (u.identidades) {
      for (const id of u.identidades) {
        const p = String(id).split('@')[0].split(':')[0];
        if (limpo && (p === limpo || p.includes(limpo) || limpo.includes(p))) return jid;
      }
    }
    if (u.nome && !limpo && String(u.nome).toLowerCase().includes(String(numeroOuTexto).toLowerCase())) {
      return jid;
    }
  }
  return null;
}

// ============================================================================
// MENUS
// ============================================================================

function menuAdminPrincipal() {
  const linhas = [
    [Markup.button.callback('📊 Painel 1 — Dashboard & Usuários', 'p1:home')],
    [Markup.button.callback('📦 Painel 2 — Produtos & Deep Links', 'p2:home')],
    [Markup.button.callback('💳 Painel 3 — Pagamentos & Bônus', 'p3:home')],
    [Markup.button.callback('✏️ Painel 4 — Mensagens & Botões', 'p4:home')],
    [Markup.button.callback('📢 Painel 5 — Canais & Transmissão', 'p5:home')],
    [Markup.button.callback('⚙️ Painel 6 — Segurança & Sistema', 'p6:home')],
  ];
  return Markup.inlineKeyboard(linhas);
}

function textoMenuAdmin() {
  const st = adminStore.getStats();
  const cfg = adminStore.getConfig();
  return (
    `🤖 *PAINEL ADMINISTRADOR*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👥 Usuários: *${st.usuariosRegistrados}*\n` +
    `💸 PIX hoje: *${st.pixRecebidosHoje}* (${money(st.pixValorHoje)})\n` +
    `🛒 Vendas hoje: *${st.vendasHoje}* (${money(st.vendasValorHoje)})\n` +
    `📅 Receita mês: *${money(st.receitaMes)}*\n` +
    `💰 Receita total: *${money(st.receitaTotal)}*\n` +
    `🛠️ Manutenção: *${cfg.loja.manutencao ? 'ATIVADA' : 'desativada'}*\n\n` +
    `Escolha um painel abaixo:`
  );
}

function menuP1() {
  const st = adminStore.getStats();
  const cfg = adminStore.getConfig();
  const uTotal = usuariosMap().size;

  const texto =
    `📊 *PAINEL 1 — DASHBOARD & USUÁRIOS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👥 Usuários registrados: *${st.usuariosRegistrados}*\n` +
    `🗂️ Registros em memória: *${uTotal}*\n\n` +
    `💸 PIX hoje: *${st.pixRecebidosHoje}* — ${money(st.pixValorHoje)}\n` +
    `🛒 Vendas hoje: *${st.vendasHoje}* — ${money(st.vendasValorHoje)}\n` +
    `🛒 Vendas totais: *${st.vendasTotal}*\n\n` +
    `📅 Receita do mês: *${money(st.receitaMes)}*\n` +
    `💰 Receita total: *${money(st.receitaTotal)}*\n\n` +
    `🛠️ Manutenção: *${cfg.loja.manutencao ? 'ATIVADA' : 'desativada'}*\n` +
    `⏳ Vencimento bot: *${cfg.loja.vencimentoBot ? new Date(cfg.loja.vencimentoBot).toLocaleString('pt-BR') : 'sem vencimento'}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('👥 Usuários', 'p1:users:0'), Markup.button.callback('🔍 Pesquisar', 'p1:search')],
    [Markup.button.callback('💰 Add Saldo', 'p1:addsaldo'), Markup.button.callback('🚫 Banir/Desbanir', 'p1:ban')],
    [Markup.button.callback(`🛠️ Manutenção: ${cfg.loja.manutencao ? 'ON' : 'OFF'}`, 'p1:manut_toggle')],
    [Markup.button.callback('🔄 Reiniciar bot', 'p1:restart'), Markup.button.callback('💾 Backup DB', 'p1:backup')],
    [Markup.button.callback('👑 Admins', 'p1:admins'), Markup.button.callback('📦 Estoque detalhado', 'p1:stock')],
    [Markup.button.callback('🧹 Limpar estoque', 'p1:stock_clear')],
    [Markup.button.callback('⬅️ Voltar ao Menu Admin', 'admin:home')],
  ]);

  return { texto, kb };
}

// ============================================================================
// USUÁRIOS (LISTA PAGINADA + CARD)
// ============================================================================

function montarListaUsuarios(telegramId, pagina = 0) {
  const keys = Array.from(usuariosMap().keys());
  cacheListas.set(String(telegramId), { users: keys });

  const POR_PAGINA = 8;
  const total = keys.length;
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const p = Math.min(Math.max(0, pagina), totalPaginas - 1);
  const inicio = p * POR_PAGINA;
  const fatia = keys.slice(inicio, inicio + POR_PAGINA);

  const linhas = [];
  fatia.forEach((key, i) => {
    const u = usuariosMap().get(key);
    if (!u) return;
    const idx = inicio + i;
    const nome = (u.nome || 'Usuário').slice(0, 16);
    const num = u.numero || '-';
    const status = u.banned ? '🚫' : (u.verificado ? '✅' : '⏳');
    linhas.push([
      Markup.button.callback(`${status} ${nome} • ${num} • ${money(u.saldo)}`, `p1:u:${idx}`),
    ]);
  });

  const nav = [];
  if (p > 0) nav.push(Markup.button.callback('⬅️ Anterior', `p1:users:${p - 1}`));
  if (p < totalPaginas - 1) nav.push(Markup.button.callback('Próxima ➡️', `p1:users:${p + 1}`));
  if (nav.length) linhas.push(nav);

  linhas.push([Markup.button.callback('⬅️ Voltar ao Painel 1', 'p1:home')]);

  const texto =
    `👥 *USUÁRIOS* (${total})\n` +
    `Página ${p + 1}/${totalPaginas}\n\n` +
    `Toque em um usuário para ver detalhes e ações.`;

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

function textoCardUsuario(key) {
  const u = usuariosMap().get(key);
  if (!u) return 'Usuário não encontrado.';
  const ids = u.identidades ? Array.from(u.identidades).join(', ') : key;

  return (
    `👤 *DETALHES DO USUÁRIO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Nome: *${u.nome || '-'}*\n` +
    `Número: *${u.numero || '-'}*\n` +
    `JID atual: \`${u.chatJid || '-'}\`\n` +
    `IDs: \`${String(ids).slice(0, 80)}\`\n\n` +
    `💰 Saldo: *${money(u.saldo)}*\n` +
    `💎 Bônus: *${money(u.bonus)}*\n` +
    `🤝 Comissões: *${money(u.comissoes)}*\n` +
    `🏷️ Cargo: *${u.cargo || 'Cliente'}*\n` +
    `🛍️ Compras: *${Array.isArray(u.compras) ? u.compras.length : 0}*\n\n` +
    `✅ Verificado: *${u.verificado ? 'Sim' : 'Não'}*\n` +
    `🚫 Banido: *${u.banned ? 'Sim' : 'Não'}*`
  );
}

function kbCardUsuario(idx) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('💰 Add Saldo', `p1:u_add:${idx}`), Markup.button.callback('✏️ Set Saldo', `p1:u_set:${idx}`)],
    [Markup.button.callback('💎 Add Bônus', `p1:u_bonus:${idx}`), Markup.button.callback('💸 Add Comissão', `p1:u_comiss:${idx}`)],
    [Markup.button.callback('🚫 Banir/Desbanir', `p1:u_ban:${idx}`), Markup.button.callback('✉️ Enviar msg', `p1:u_msg:${idx}`)],
    [Markup.button.callback('⬅️ Usuários', 'p1:users:0'), Markup.button.callback('🏠 Painel 1', 'p1:home')],
  ]);
}

// ============================================================================
// ESTOQUE DETALHADO
// ============================================================================

function textoEstoqueDetalhado() {
  const produtos = flow3.PREMIUM_CONFIG.PRODUTOS || [];
  const linhasTxt = produtos.map((p, i) => {
    const ov = adminStore.getEstoqueOverride(p.id);
    const estoqueAtual = ov !== null ? ov : p.estoque;
    return `${i + 1}. *${p.nome}*\n   💰 ${money(p.preco)} • 📦 Estoque: *${estoqueAtual}*`;
  });

  return (
    `📦 *ESTOQUE DETALHADO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (linhasTxt.length ? linhasTxt.join('\n\n') : 'Nenhum produto cadastrado.')
  );
}

// ============================================================================
// ADMINS
// ============================================================================

function montarListaAdmins(telegramId) {
  const admins = adminStore.getAdmins();
  cacheListas.set(String(telegramId), { ...(cacheListas.get(String(telegramId)) || {}), admins });

  const linhas = admins.map((id, idx) => [
    Markup.button.callback(`👑 ${id}${id === String(H.OWNER_TELEGRAM_ID) ? ' (Owner)' : ''}`, `p1:adm_info:${idx}`),
  ]);
  linhas.push([Markup.button.callback('➕ Adicionar Admin', 'p1:adm_add')]);
  linhas.push([Markup.button.callback('⬅️ Voltar ao Painel 1', 'p1:home')]);

  return {
    texto:
      `👑 *ADMINISTRADORES* (${admins.length})\n\n` +
      `Toque em um admin para ver/remover.`,
    kb: Markup.inlineKeyboard(linhas),
  };
}

// ============================================================================
// ENVIO SEGURO (editMessageText / reply)
// ============================================================================

async function mostrar(ctx, texto, kb, edit = true) {
  try {
    if (edit) {
      await ctx.editMessageText(texto, { parse_mode: 'Markdown', ...kb });
    } else {
      await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
    }
  } catch (e) {
    // Se não mudou nada ou não dá para editar (ex: é texto digitado), envia nova
    try {
      await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
    } catch (_) {}
  }
}

// ============================================================================
// REGISTRO DE HANDLERS
// ============================================================================

function registrar(bot, helpers) {
  H = helpers || {};

  // ---------- /admin ----------
  bot.command('admin', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔ Apenas administradores.');
    await ctx.reply(textoMenuAdmin(), { parse_mode: 'Markdown', ...menuAdminPrincipal() });
  });

  // ---------- /backup ----------
  bot.command('backup', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔ Apenas administradores.');
    const snapshot = {};
    for (const [k, u] of usuariosMap().entries()) {
      snapshot[k] = { ...u, identidades: u.identidades ? Array.from(u.identidades) : [] };
    }
    const buf = adminStore.gerarBackupBuffer(snapshot);
    await ctx.replyWithDocument(
      { source: buf, filename: `backup_${Date.now()}.json` },
      { caption: '💾 *Backup do banco de dados*', parse_mode: 'Markdown' }
    );
  });

  // ---------- CALLBACKS ----------
  bot.action('admin:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    await mostrar(ctx, textoMenuAdmin(), menuAdminPrincipal());
  });

  bot.action('p1:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuP1();
    await mostrar(ctx, texto, kb);
  });

  // ---- Lista de usuários ----
  bot.action(/^p1:users:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const pagina = parseInt(ctx.match[1], 10) || 0;
    const { texto, kb } = montarListaUsuarios(ctx.from.id, pagina);
    await mostrar(ctx, texto, kb);
  });

  // ---- Card de usuário ----
  bot.action(/^p1:u:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const cache = cacheListas.get(String(ctx.from.id));
    const key = cache?.users?.[idx];
    if (!key || !usuariosMap().has(key)) return ctx.answerCbQuery('Usuário não encontrado');
    await mostrar(ctx, textoCardUsuario(key), kbCardUsuario(idx));
  });

  // ---- Ações no card ----
  bot.action(/^p1:u_ban:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    const u = key ? usuariosMap().get(key) : null;
    if (!u) return ctx.answerCbQuery('Usuário não encontrado');
    u.banned = !u.banned;
    salvarUsuarios();
    await ctx.answerCbQuery(u.banned ? '🚫 Banido' : '✅ Desbanido');
    await mostrar(ctx, textoCardUsuario(key), kbCardUsuario(idx));
  });

  bot.action(/^p1:u_add:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    if (!key) return ctx.answerCbQuery('Usuário não encontrado');
    estadosAdmin.set(String(ctx.from.id), { acao: 'addsaldo_val', userKey: key, msgIdx: idx });
    await ctx.reply(`💰 *Adicionar saldo*\n\nUsuário: *${usuariosMap().get(key)?.nome || '-'}*\n\nDigite o valor em reais (ex: 25 ou 25,50):`, { parse_mode: 'Markdown' });
  });

  bot.action(/^p1:u_set:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    if (!key) return ctx.answerCbQuery('Usuário não encontrado');
    estadosAdmin.set(String(ctx.from.id), { acao: 'setsaldo_val', userKey: key, msgIdx: idx });
    await ctx.reply(`✏️ *Definir saldo*\n\nUsuário: *${usuariosMap().get(key)?.nome || '-'}*\n\nDigite o novo saldo em reais (ex: 100):`, { parse_mode: 'Markdown' });
  });

  bot.action(/^p1:u_bonus:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    if (!key) return ctx.answerCbQuery('Usuário não encontrado');
    estadosAdmin.set(String(ctx.from.id), { acao: 'addbonus_val', userKey: key, msgIdx: idx });
    await ctx.reply(`💎 *Adicionar bônus*\n\nUsuário: *${usuariosMap().get(key)?.nome || '-'}*\n\nDigite o valor em reais:`, { parse_mode: 'Markdown' });
  });

  bot.action(/^p1:u_comiss:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    if (!key) return ctx.answerCbQuery('Usuário não encontrado');
    estadosAdmin.set(String(ctx.from.id), { acao: 'addcomiss_val', userKey: key, msgIdx: idx });
    await ctx.reply(`💸 *Adicionar comissão*\n\nUsuário: *${usuariosMap().get(key)?.nome || '-'}*\n\nDigite o valor em reais:`, { parse_mode: 'Markdown' });
  });

  bot.action(/^p1:u_msg:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const key = cacheListas.get(String(ctx.from.id))?.users?.[idx];
    if (!key) return ctx.answerCbQuery('Usuário não encontrado');
    estadosAdmin.set(String(ctx.from.id), { acao: 'send_msg', userKey: key, msgIdx: idx });
    await ctx.reply(`✉️ *Enviar mensagem privada*\n\nDigite a mensagem que deseja enviar ao usuário:`, { parse_mode: 'Markdown' });
  });

  // ---- Buscar usuário ----
  bot.action('p1:search', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdmin.set(String(ctx.from.id), { acao: 'buscar' });
    await ctx.reply('🔍 *Pesquisar usuário*\n\nEnvie o número (ex: 554499564227) ou parte do nome:', { parse_mode: 'Markdown' });
  });

  // ---- Add Saldo direto (fora do card) ----
  bot.action('p1:addsaldo', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdmin.set(String(ctx.from.id), { acao: 'addsaldo_num' });
    await ctx.reply('💰 *Adicionar saldo*\n\nEnvie o *número* do usuário (ex: 554499564227):', { parse_mode: 'Markdown' });
  });

  // ---- Banir/Desbanir direto ----
  bot.action('p1:ban', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdmin.set(String(ctx.from.id), { acao: 'banir' });
    await ctx.reply('🚫 *Banir / Desbanir*\n\nEnvie o *número* do usuário:', { parse_mode: 'Markdown' });
  });

  // ---- Manutenção ----
  bot.action('p1:manut_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const novo = !cfg.loja.manutencao;
    adminStore.setConfigPath('loja.manutencao', novo);
    await ctx.answerCbQuery(novo ? '🛠️ Manutenção ATIVADA' : '✅ Manutenção desativada');
    const { texto, kb } = menuP1();
    await mostrar(ctx, texto, kb);
  });

  // ---- Reiniciar bot ----
  bot.action('p1:restart', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔄 Reiniciando...');
    await ctx.reply('🔄 *Reiniciando o bot...*\n\nO Render vai subir novamente em alguns segundos.', { parse_mode: 'Markdown' });
    setTimeout(() => {
      try {
        if (typeof H.reiniciarBot === 'function') H.reiniciarBot();
        else process.exit(0);
      } catch (_) { process.exit(0); }
    }, 800);
  });

  // ---- Backup ----
  bot.action('p1:backup', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('💾 Gerando...');
    const snapshot = {};
    for (const [k, u] of usuariosMap().entries()) {
      snapshot[k] = { ...u, identidades: u.identidades ? Array.from(u.identidades) : [] };
    }
    const buf = adminStore.gerarBackupBuffer(snapshot);
    await ctx.replyWithDocument(
      { source: buf, filename: `backup_${Date.now()}.json` },
      { caption: '💾 *Backup completo*', parse_mode: 'Markdown' }
    );
  });

  // ---- Admins ----
  bot.action('p1:admins', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = montarListaAdmins(ctx.from.id);
    await mostrar(ctx, texto, kb);
  });

  bot.action('p1:adm_add', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdmin.set(String(ctx.from.id), { acao: 'admin_add' });
    await ctx.reply('👑 *Adicionar Admin*\n\nEnvie o *Telegram ID* numérico do novo admin (ele pode descobrir usando /myid):', { parse_mode: 'Markdown' });
  });

  bot.action(/^p1:adm_info:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const idx = parseInt(ctx.match[1], 10);
    const admins = adminStore.getAdmins();
    const id = admins[idx];
    if (!id) return ctx.answerCbQuery('Admin não encontrado');
    const isOwner = id === String(H.OWNER_TELEGRAM_ID);
    const kb = Markup.inlineKeyboard([
      !isOwner ? [Markup.button.callback('🗑️ Remover admin', `p1:adm_remove:${idx}`)] : [],
      [Markup.button.callback('⬅️ Admins', 'p1:admins')],
    ].filter(r => r.length));
    await ctx.reply(`👑 *Admin*\n\nID: \`${id}\`\nOwner: *${isOwner ? 'Sim' : 'Não'}*`, { parse_mode: 'Markdown', ...kb });
  });

  bot.action(/^p1:adm_remove:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const idx = parseInt(ctx.match[1], 10);
    const admins = adminStore.getAdmins();
    const id = admins[idx];
    if (!id) return ctx.answerCbQuery('Admin não encontrado');
    const ok = adminStore.removerAdmin(id);
    await ctx.answerCbQuery(ok ? '🗑️ Removido' : '⚠️ Não pode remover o owner');
    const { texto, kb } = montarListaAdmins(ctx.from.id);
    await mostrar(ctx, texto, kb);
  });

  // ---- Estoque detalhado ----
  bot.action('p1:stock', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('🧹 Limpar estoque', 'p1:stock_clear')],
      [Markup.button.callback('⬅️ Voltar ao Painel 1', 'p1:home')],
    ]);
    await mostrar(ctx, textoEstoqueDetalhado(), kb);
  });

  // ---- Limpar estoque ----
  bot.action('p1:stock_clear', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Confirmar limpeza', 'p1:stock_clear_yes')],
      [Markup.button.callback('❌ Cancelar', 'p1:home')],
    ]);
    await mostrar(
      ctx,
      `🧹 *LIMPAR ESTOQUE*\n\nIsso vai zerar o estoque de *todos* os produtos.\n\nConfirmar?`,
      kb
    );
  });

  bot.action('p1:stock_clear_yes', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🧹 Limpando...');
    const ids = (flow3.PREMIUM_CONFIG.PRODUTOS || []).map(p => p.id);
    adminStore.limparTodoEstoque(ids);
    for (const p of flow3.PREMIUM_CONFIG.PRODUTOS || []) p.estoque = 0;
    await mostrar(ctx, `✅ *Estoque limpo!*\n\nTodos os produtos foram zerados.`, menuP1().kb);
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO (consome entradas do admin)
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdmin.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();

    // Se começar com / cancela estado e segue fluxo normal
    if (txt.startsWith('/')) {
      estadosAdmin.delete(tgId);
      return next();
    }

    try {
      // ---------- BUSCAR ----------
      if (estado.acao === 'buscar') {
        estadosAdmin.delete(tgId);
        const key = encontrarUsuarioKey(txt);
        if (!key) return ctx.reply('❌ Usuário não encontrado.');
        const idx = Array.from(usuariosMap().keys()).indexOf(key);
        cacheListas.set(tgId, { ...(cacheListas.get(tgId) || {}), users: Array.from(usuariosMap().keys()) });
        return ctx.reply(textoCardUsuario(key), { parse_mode: 'Markdown', ...kbCardUsuario(idx) });
      }

      // ---------- ADDSALDO NUM ----------
      if (estado.acao === 'addsaldo_num') {
        const key = encontrarUsuarioKey(txt);
        if (!key) return ctx.reply('❌ Usuário não encontrado. Envie o número novamente:');
        estadosAdmin.set(tgId, { acao: 'addsaldo_val', userKey: key });
        return ctx.reply(`💰 Usuário: *${usuariosMap().get(key)?.nome || '-'}*\n\nDigite o valor em reais (ex: 25):`, { parse_mode: 'Markdown' });
      }

      // ---------- BANIR ----------
      if (estado.acao === 'banir') {
        estadosAdmin.delete(tgId);
        const key = encontrarUsuarioKey(txt);
        if (!key) return ctx.reply('❌ Usuário não encontrado.');
        const u = usuariosMap().get(key);
        u.banned = !u.banned;
        salvarUsuarios();
        return ctx.reply(
          u.banned
            ? `🚫 *${u.nome || key}* foi BANIDO.`
            : `✅ *${u.nome || key}* foi DESBANIDO.`,
          { parse_mode: 'Markdown' }
        );
      }

      // ---------- ADMIN ADD ----------
      if (estado.acao === 'admin_add') {
        estadosAdmin.delete(tgId);
        const ok = adminStore.adicionarAdmin(txt.replace(/\D/g, ''));
        return ctx.reply(ok ? `✅ Admin adicionado: \`${txt.replace(/\D/g, '')}\`` : '❌ ID inválido.', { parse_mode: 'Markdown' });
      }

      // ---------- VALORES (saldo, bônus, comissão, set saldo) ----------
      const ehValor =
        ['addsaldo_val', 'setsaldo_val', 'addbonus_val', 'addcomiss_val'].includes(estado.acao);

      if (ehValor) {
        const valor = Math.round(parseFloat(txt.replace(',', '.')) * 100);
        if (isNaN(valor) || valor < 0) {
          return ctx.reply('❌ Valor inválido. Digite novamente em reais (ex: 25):');
        }

        const key = estado.userKey;
        const u = key ? usuariosMap().get(key) : null;
        if (!u) {
          estadosAdmin.delete(tgId);
          return ctx.reply('❌ Usuário não encontrado.');
        }

        if (estado.acao === 'addsaldo_val') {
          u.saldo = (u.saldo || 0) + valor;
        } else if (estado.acao === 'setsaldo_val') {
          u.saldo = valor;
        } else if (estado.acao === 'addbonus_val') {
          u.bonus = (u.bonus || 0) + valor;
        } else if (estado.acao === 'addcomiss_val') {
          u.comissoes = (u.comissoes || 0) + valor;
        }

        salvarUsuarios();
        estadosAdmin.delete(tgId);

        // Notifica no WhatsApp se possível
        try {
          const s = sock();
          const destino = u.chatJid || key;
          if (s?.user && destino) {
            const label =
              estado.acao === 'addsaldo_val' ? '💰 *SALDO ADICIONADO!*' :
              estado.acao === 'setsaldo_val' ? '✏️ *SALDO ATUALIZADO!*' :
              estado.acao === 'addbonus_val' ? '💎 *BÔNUS ADICIONADO!*' :
              '💸 *COMISSÃO ADICIONADA!*';
            await s.sendMessage(destino, {
              text: `${label}\n\nValor: R$ ${(valor / 100).toFixed(2).replace('.', ',')}\n💳 Saldo atual: R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')}\n💎 Bônus: R$ ${((u.bonus || 0) / 100).toFixed(2).replace('.', ',')}`,
            });
          }
        } catch (_) {}

        const idx = Array.from(usuariosMap().keys()).indexOf(key);
        cacheListas.set(tgId, { ...(cacheListas.get(tgId) || {}), users: Array.from(usuariosMap().keys()) });

        return ctx.reply(
          `✅ *Atualizado!*\n\n👤 ${u.nome || '-'}\n💳 Saldo: R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')}\n💎 Bônus: R$ ${((u.bonus || 0) / 100).toFixed(2).replace('.', ',')}\n🤝 Comissões: R$ ${((u.comissoes || 0) / 100).toFixed(2).replace('.', ',')}`,
          { parse_mode: 'Markdown', ...kbCardUsuario(idx) }
        );
      }

      // ---------- ENVIAR MENSAGEM PRIVADA ----------
      if (estado.acao === 'send_msg') {
        const key = estado.userKey;
        const u = key ? usuariosMap().get(key) : null;
        estadosAdmin.delete(tgId);
        if (!u) return ctx.reply('❌ Usuário não encontrado.');
        try {
          const s = sock();
          const destino = u.chatJid || key;
          if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
          await s.sendMessage(destino, { text: txt });
          return ctx.reply('✅ Mensagem enviada!');
        } catch (e) {
          return ctx.reply(`❌ Falha ao enviar: ${e.message}`);
        }
      }

      return next();
    } catch (e) {
      console.error('[PAINEL1] Erro texto:', e);
      estadosAdmin.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar. Tente novamente.');
    }
  });

  // ---------- INLINE QUERY OPCIONAL (pesquisa de login) ----------
  bot.on('inline_query', async (ctx) => {
    const q = (ctx.inlineQuery.query || '').trim();
    if (q.length < 3) return ctx.answerInlineQuery([]);

    const resultados = [];
    const uMap = usuariosMap();
    let i = 0;
    for (const [key, u] of uMap.entries()) {
      if (i >= 10) break;
      const num = String(u.numero || '');
      const nome = String(u.nome || '');
      if (num.includes(q) || nome.toLowerCase().includes(q.toLowerCase())) {
        resultados.push({
          type: 'article',
          id: String(i),
          title: `${u.banned ? '🚫' : '👤'} ${nome || '-'} — ${num || '-'}`,
          description: `Saldo: R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')} | Bônus: R$ ${((u.bonus || 0) / 100).toFixed(2).replace('.', ',')}`,
          input_message_content: {
            message_text:
              `👤 *${nome || '-'}*\n📱 ${num || '-'}\n💰 R$ ${((u.saldo || 0) / 100).toFixed(2).replace('.', ',')}\n✅ ${u.verificado ? 'Verificado' : 'Não'}\n🚫 ${u.banned ? 'Banido' : 'Ativo'}`,
            parse_mode: 'Markdown',
          },
        });
        i++;
      }
    }
    await ctx.answerInlineQuery(resultados, { cache_time: 0 });
  });

  console.log('[PAINEL1] Handlers registrados.');
}

module.exports = {
  registrar,
  estadosAdmin,
  menuAdminPrincipal,
  textoMenuAdmin,
  menuP1,
};
