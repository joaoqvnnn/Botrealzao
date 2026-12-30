// painel_flow_3.js
// ============================================================================
// PAINEL 3 — PAGAMENTOS (PIX/MERCADO PAGO), BÔNUS E AFILIADOS
// ============================================================================

const { Markup } = require('telegraf');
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

const estadosAdminP3 = new Map();
let H = null;

// ============================================================================
// HELPERS
// ============================================================================

function money(c) { return `R$ ${((Number(c) || 0) / 100).toFixed(2).replace('.', ',')}`; }
function isAdmin(ctx) {
  const id = String(ctx.from?.id || '');
  return adminStore.isAdminTelegram(id) || (H?.OWNER_TELEGRAM_ID && id === String(H.OWNER_TELEGRAM_ID));
}

function parseReais(txt) {
  const limpo = String(txt || '').replace(/R\$/gi, '').replace(/\s/g, '').replace(',', '.').trim();
  const n = parseFloat(limpo);
  if (isNaN(n) || n < 0) return null;
  return Math.round(n * 100);
}

function parsePorcentagem(txt) {
  const limpo = String(txt || '').replace('%', '').replace(',', '.').trim();
  const n = parseFloat(limpo);
  if (isNaN(n) || n < 0 || n > 100) return null;
  return n;
}

// ============================================================================
// SINCRONIZAÇÃO
// ============================================================================

function sincronizarComFluxos() {
  const cfg = adminStore.getConfig();
  const f2 = getFlow(2);
  const f5 = getFlow(5);

  if (f2?.PIX_CONFIG && cfg?.pix) {
    if (cfg.pix.chave) f2.PIX_CONFIG.PIX_KEY = cfg.pix.chave;
    if (cfg.pix.nome) f2.PIX_CONFIG.PIX_NOME = cfg.pix.nome;
    if (cfg.pix.cidade) f2.PIX_CONFIG.PIX_CIDADE = cfg.pix.cidade;
    if (Array.isArray(cfg.pix.valoresMenu) && cfg.pix.valoresMenu.length) {
      f2.PIX_CONFIG.VALORES_MENU = cfg.pix.valoresMenu;
    }
    if (typeof cfg.pix.valorMinimo === 'number') f2.PIX_CONFIG.VALOR_MINIMO = cfg.pix.valorMinimo;
    if (typeof cfg.pix.valorMaximo === 'number') f2.PIX_CONFIG.VALOR_MAXIMO = cfg.pix.valorMaximo;
    if (typeof cfg.pix.expiracaoMinutos === 'number') f2.PIX_CONFIG.EXPIRACAO_MINUTOS = cfg.pix.expiracaoMinutos;
  }

  if (f5?.ASSOCIADOS_CONFIG && cfg?.afiliados) {
    if (typeof cfg.afiliados.minConversao === 'number') {
      f5.ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO = cfg.afiliados.minConversao;
    }
  }
}

// ============================================================================
// CÁLCULOS
// ============================================================================

function calcularBonusDeposito(valorCentavos) {
  const cfg = adminStore.getConfig();
  if (!cfg.bonus?.depositoAtivo) return 0;
  const pct = Number(cfg.bonus?.depositoPorcentagem || 0);
  if (pct <= 0) return 0;
  return Math.round((Number(valorCentavos) || 0) * (pct / 100));
}

function calcularComissaoAfiliado(valorCentavos) {
  const cfg = adminStore.getConfig();
  if (!cfg.afiliados?.ativo) return 0;
  const pct = Number(cfg.afiliados?.porcentagem || 0);
  if (pct <= 0) return 0;
  return Math.round((Number(valorCentavos) || 0) * (pct / 100));
}

function aplicarBonusRegistro(usuario) {
  try {
    const cfg = adminStore.getConfig();
    if (!cfg.bonus?.registroAtivo) return { aplicado: false, valor: 0, mensagem: '' };
    const valor = Number(cfg.bonus?.registroValor || 0);
    if (valor <= 0) return { aplicado: false, valor: 0, mensagem: '' };
    if (usuario._bonusRegistroAplicado) return { aplicado: false, valor: 0, mensagem: '' };

    usuario.bonus = (usuario.bonus || 0) + valor;
    usuario._bonusRegistroAplicado = true;
    return {
      aplicado: true,
      valor,
      mensagem: cfg.bonus?.mensagemPrimeiroAcesso || '',
    };
  } catch (_) {
    return { aplicado: false, valor: 0, mensagem: '' };
  }
}

// ============================================================================
// MENUS
// ============================================================================

function menuP3() {
  const cfg = adminStore.getConfig();
  const pix = cfg.pix || {};
  const bonus = cfg.bonus || {};
  const afi = cfg.afiliados || {};

  const valoresTxt = (pix.valoresMenu || []).map(v => money(v)).join(' • ');

  const texto =
    `💳 *PAINEL 3 — PAGAMENTOS, BÔNUS & AFILIADOS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔑 Chave PIX: \`${pix.chave || '-'}\`\n` +
    `👤 Nome: *${pix.nome || '-'}*\n` +
    `🏙️ Cidade: *${pix.cidade || '-'}*\n` +
    `⏱️ Expiração: *${pix.expiracaoMinutos || 2} min*\n\n` +
    `💵 Valores menu: ${valoresTxt || '(vazio)'}\n` +
    `📉 Mínimo: *${money(pix.valorMinimo)}* | 📈 Máximo: *${money(pix.valorMaximo)}*\n\n` +
    `🎁 Bônus Registro: *${bonus.registroAtivo ? `ON (${money(bonus.registroValor)})` : 'OFF'}*\n` +
    `💰 Bônus Depósito: *${bonus.depositoAtivo ? `ON (${bonus.depositoPorcentagem}%)` : 'OFF'}*\n` +
    `🤝 Afiliados: *${afi.ativo ? `ON (${afi.porcentagem}% • ${afi.comissaoTipo})` : 'OFF'}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('🔑 Chave PIX', 'p3:pix_chave'), Markup.button.callback('👤 Nome PIX', 'p3:pix_nome')],
    [Markup.button.callback('🏙️ Cidade PIX', 'p3:pix_cidade'), Markup.button.callback('⏱️ Expiração', 'p3:pix_exp')],
    [Markup.button.callback('💵 Valores do Menu', 'p3:pix_valmenu')],
    [Markup.button.callback('📉 Valor Mínimo', 'p3:pix_min'), Markup.button.callback('📈 Valor Máximo', 'p3:pix_max')],
    [Markup.button.callback('🏦 Mercado Pago', 'p3:mp_home')],
    [Markup.button.callback('🎁 Bônus de Registro', 'p3:bonus_reg')],
    [Markup.button.callback('💰 Bônus de Depósito', 'p3:bonus_dep')],
    [Markup.button.callback('🤝 Afiliados', 'p3:afiliados')],
    [Markup.button.callback('⬅️ Menu Admin', 'admin:home')],
  ]);

  return { texto, kb };
}

function menuMercadoPago() {
  const cfg = adminStore.getConfig();
  const mpEmail = cfg.pix?.mercadoPagoEmail || '(não configurado)';
  const mpToken = cfg.pix?.mercadoPagoToken || '';
  const tokenMask = mpToken ? `${mpToken.slice(0, 8)}...(${mpToken.length} chars)` : '(não configurado)';

  const texto =
    `🏦 *MERCADO PAGO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📧 E-mail: \`${mpEmail}\`\n` +
    `🔑 Token: \`${tokenMask}\`\n\n` +
    `Use o Access Token de produção do Mercado Pago para consultar PIX e webhooks.`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('📧 Editar e-mail', 'p3:mp_email')],
    [Markup.button.callback('🔑 Editar Token', 'p3:mp_token')],
    [Markup.button.callback('🗑️ Limpar Token', 'p3:mp_clear')],
    [Markup.button.callback('⬅️ Painel 3', 'p3:home')],
  ]);
  return { texto, kb };
}

function menuBonusRegistro() {
  const cfg = adminStore.getConfig();
  const b = cfg.bonus || {};
  const texto =
    `🎁 *BÔNUS DE REGISTRO (1º ACESSO)*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Status: *${b.registroAtivo ? 'ATIVADO' : 'DESATIVADO'}*\n` +
    `Valor: *${money(b.registroValor)}*\n\n` +
    `📝 Mensagem do 1º acesso:\n\`${b.mensagemPrimeiroAcesso || '(vazia)'}\``;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(b.registroAtivo ? '🔴 Desativar' : '🟢 Ativar', 'p3:bonus_reg_toggle')],
    [Markup.button.callback('💰 Editar valor', 'p3:bonus_reg_val')],
    [Markup.button.callback('📝 Editar mensagem', 'p3:bonus_reg_msg')],
    [Markup.button.callback('⬅️ Painel 3', 'p3:home')],
  ]);
  return { texto, kb };
}

function menuBonusDeposito() {
  const cfg = adminStore.getConfig();
  const b = cfg.bonus || {};
  const texto =
    `💰 *BÔNUS DE DEPÓSITO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Status: *${b.depositoAtivo ? 'ATIVADO' : 'DESATIVADO'}*\n` +
    `Porcentagem: *${b.depositoPorcentagem || 0}%*\n\n` +
    `A cada PIX confirmado, o cliente ganha essa % em bônus.`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(b.depositoAtivo ? '🔴 Desativar' : '🟢 Ativar', 'p3:bonus_dep_toggle')],
    [Markup.button.callback('📊 Editar %', 'p3:bonus_dep_pct')],
    [Markup.button.callback('⬅️ Painel 3', 'p3:home')],
  ]);
  return { texto, kb };
}

function menuAfiliados() {
  const cfg = adminStore.getConfig();
  const a = cfg.afiliados || {};
  const texto =
    `🤝 *AFILIADOS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Status: *${a.ativo ? 'ATIVADO' : 'DESATIVADO'}*\n` +
    `Porcentagem: *${a.porcentagem || 0}%*\n` +
    `Tipo de comissão: *${a.comissaoTipo || 'venda'}*\n` +
    `Mínimo p/ conversão: *${money(a.minConversao)}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(a.ativo ? '🔴 Desativar' : '🟢 Ativar', 'p3:afiliados_toggle')],
    [Markup.button.callback('📊 Editar %', 'p3:afiliados_pct')],
    [Markup.button.callback(`🔁 Tipo: ${a.comissaoTipo === 'pix' ? 'PIX' : 'Venda'}`, 'p3:afiliados_tipo')],
    [Markup.button.callback('📉 Mínimo conversão', 'p3:afiliados_min')],
    [Markup.button.callback('⬅️ Painel 3', 'p3:home')],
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

  bot.action('p3:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    sincronizarComFluxos();
    const { texto, kb } = menuP3();
    await mostrar(ctx, texto, kb);
  });

  // PIX
  bot.action('p3:pix_chave', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_chave' });
    await ctx.reply('🔑 *Chave PIX*\n\nEnvie a nova chave PIX:', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_nome', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_nome' });
    await ctx.reply('👤 *Nome PIX*\n\nEnvie o nome do recebedor (máx 25):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_cidade', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_cidade' });
    await ctx.reply('🏙️ *Cidade PIX*\n\nEnvie a cidade (máx 15):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_exp', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_exp' });
    await ctx.reply('⏱️ *Expiração do PIX*\n\nEnvie o tempo em minutos (ex: 2):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_valmenu', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_valmenu' });
    await ctx.reply('💵 *Valores do Menu PIX*\n\nEnvie separados por vírgula:\n`5, 10, 8, 20`', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_min', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_min' });
    await ctx.reply('📉 *Valor Mínimo*\n\nEm reais (ex: 5,00):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_max', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_max' });
    await ctx.reply('📈 *Valor Máximo*\n\nEm reais (ex: 500):', { parse_mode: 'Markdown' });
  });

  // MERCADO PAGO
  bot.action('p3:mp_home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuMercadoPago();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:mp_email', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'mp_email' });
    await ctx.reply('📧 Envie o e-mail Mercado Pago:', { parse_mode: 'Markdown' });
  });

  bot.action('p3:mp_token', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'mp_token' });
    await ctx.reply('🔑 Envie o Access Token (APP_USR-...):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:mp_clear', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️');
    adminStore.setConfigPath('pix.mercadoPagoToken', '');
    const { texto, kb } = menuMercadoPago();
    await mostrar(ctx, texto, kb);
  });

  // BÔNUS REGISTRO
  bot.action('p3:bonus_reg', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuBonusRegistro();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:bonus_reg_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const novo = !cfg.bonus.registroAtivo;
    adminStore.setConfigPath('bonus.registroAtivo', novo);
    await ctx.answerCbQuery(novo ? '🟢 Ativado' : '🔴 Desativado');
    const { texto, kb } = menuBonusRegistro();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:bonus_reg_val', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'bonus_reg_val' });
    await ctx.reply('💰 *Valor do Bônus de Registro*\n\nEm reais (ex: 2,00):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:bonus_reg_msg', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'bonus_reg_msg' });
    await ctx.reply('📝 Envie a mensagem que o cliente verá no 1º acesso:', { parse_mode: 'Markdown' });
  });

  // BÔNUS DEPÓSITO
  bot.action('p3:bonus_dep', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuBonusDeposito();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:bonus_dep_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const novo = !cfg.bonus.depositoAtivo;
    adminStore.setConfigPath('bonus.depositoAtivo', novo);
    await ctx.answerCbQuery(novo ? '🟢 Ativado' : '🔴 Desativado');
    const { texto, kb } = menuBonusDeposito();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:bonus_dep_pct', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'bonus_dep_pct' });
    await ctx.reply('📊 *Porcentagem do Bônus de Depósito*\n\n0 a 100 (ex: 10):', { parse_mode: 'Markdown' });
  });

  // AFILIADOS
  bot.action('p3:afiliados', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuAfiliados();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:afiliados_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const novo = !cfg.afiliados.ativo;
    adminStore.setConfigPath('afiliados.ativo', novo);
    await ctx.answerCbQuery(novo ? '🟢 Ativado' : '🔴 Desativado');
    const { texto, kb } = menuAfiliados();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:afiliados_pct', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'afiliados_pct' });
    await ctx.reply('📊 *Porcentagem de Comissão*\n\n0 a 100 (ex: 10):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:afiliados_tipo', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const atual = cfg.afiliados.comissaoTipo || 'venda';
    const novo = atual === 'venda' ? 'pix' : 'venda';
    adminStore.setConfigPath('afiliados.comissaoTipo', novo);
    await ctx.answerCbQuery(`Tipo: ${novo.toUpperCase()}`);
    const { texto, kb } = menuAfiliados();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p3:afiliados_min', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'afiliados_min' });
    await ctx.reply('📉 *Mínimo para Conversão*\n\nEm reais (ex: 1,00):', { parse_mode: 'Markdown' });
  });

  // ---------- TEXTOS ----------
  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP3.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt.startsWith('/')) { estadosAdminP3.delete(tgId); return next(); }

    try {
      if (estado.acao === 'pix_chave') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.chave', txt);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Chave atualizada!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_nome') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.nome', txt.slice(0, 25));
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Nome atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_cidade') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.cidade', txt.slice(0, 15));
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Cidade atualizada!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_exp') {
        estadosAdminP3.delete(tgId);
        const min = parseInt(txt.replace(/\D/g, ''), 10);
        if (isNaN(min) || min <= 0 || min > 60) return ctx.reply('❌ 1 a 60 minutos.');
        adminStore.setConfigPath('pix.expiracaoMinutos', min);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Expiração: ${min} min\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_valmenu') {
        estadosAdminP3.delete(tgId);
        const partes = txt.split(',').map(s => s.trim()).filter(Boolean);
        const valores = [];
        for (const p of partes) {
          const v = parseReais(p);
          if (v !== null && v >= 50) valores.push(v);
        }
        if (!valores.length) return ctx.reply('❌ Envie valores válidos.');
        adminStore.setConfigPath('pix.valoresMenu', valores);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Valores: ${valores.map(money).join(' • ')}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_min') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null || v < 50) return ctx.reply('❌ Mínimo R$ 0,50.');
        adminStore.setConfigPath('pix.valorMinimo', v);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Mínimo: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'pix_max') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null || v < 100) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('pix.valorMaximo', v);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Máximo: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'mp_email') {
        estadosAdminP3.delete(tgId);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt)) return ctx.reply('❌ E-mail inválido.');
        adminStore.setConfigPath('pix.mercadoPagoEmail', txt);
        const { texto, kb } = menuMercadoPago();
        return ctx.reply(`✅ Salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'mp_token') {
        estadosAdminP3.delete(tgId);
        if (txt.length < 10) return ctx.reply('❌ Token inválido.');
        adminStore.setConfigPath('pix.mercadoPagoToken', txt);
        const { texto, kb } = menuMercadoPago();
        return ctx.reply(`✅ Salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'bonus_reg_val') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('bonus.registroValor', v);
        const { texto, kb } = menuBonusRegistro();
        return ctx.reply(`✅ Valor: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'bonus_reg_msg') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('bonus.mensagemPrimeiroAcesso', txt);
        const { texto, kb } = menuBonusRegistro();
        return ctx.reply(`✅ Mensagem salva!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'bonus_dep_pct') {
        estadosAdminP3.delete(tgId);
        const pct = parsePorcentagem(txt);
        if (pct === null) return ctx.reply('❌ 0 a 100.');
        adminStore.setConfigPath('bonus.depositoPorcentagem', pct);
        const { texto, kb } = menuBonusDeposito();
        return ctx.reply(`✅ ${pct}%\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'afiliados_pct') {
        estadosAdminP3.delete(tgId);
        const pct = parsePorcentagem(txt);
        if (pct === null) return ctx.reply('❌ 0 a 100.');
        adminStore.setConfigPath('afiliados.porcentagem', pct);
        sincronizarComFluxos();
        const { texto, kb } = menuAfiliados();
        return ctx.reply(`✅ ${pct}%\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }
      if (estado.acao === 'afiliados_min') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('afiliados.minConversao', v);
        sincronizarComFluxos();
        const { texto, kb } = menuAfiliados();
        return ctx.reply(`✅ Mínimo: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      return next();
    } catch (e) {
      console.error('[PAINEL3] Erro:', e);
      estadosAdminP3.delete(tgId);
      return ctx.reply('⚠️ Erro.');
    }
  });

  console.log('[PAINEL3] Handlers registrados.');
}

// ============================================================================
// FLUXO WHATSAPP — PREMIUM (ADICIONADO PARA CORRIGIR O ERRO)
// ============================================================================

const estadosPremium = new Map();

const PREMIUM_CONFIG = {
  PRODUTOS: [
    { id: 'netflix', nome: 'NETFLIX PREMIUM', descricao: 'Conta Netflix 4K', preco: 1500, estoque: 10, link: '', imagem: '' },
    { id: 'spotify', nome: 'SPOTIFY PREMIUM', descricao: 'Conta Spotify', preco: 1200, estoque: 10, link: '', imagem: '' },
    { id: 'disney', nome: 'DISNEY+', descricao: 'Conta Disney+', preco: 900, estoque: 10, link: '', imagem: '' },
    { id: 'hbo', nome: 'HBO MAX', descricao: 'Conta HBO Max', preco: 1100, estoque: 10, link: '', imagem: '' },
    { id: 'prime', nome: 'PRIME VIDEO', descricao: 'Conta Prime Video', preco: 800, estoque: 10, link: '', imagem: '' },
    { id: 'youtube', nome: 'YOUTUBE PREMIUM', descricao: 'Conta YouTube Premium', preco: 1000, estoque: 10, link: '', imagem: '' },
  ],
  MSG_LISTA_TITLE: '📁 Ver Serviços',
  MSG_LISTA_BODY:
    `👇 *Clique em Ver Serviços e confira nossas assinaturas premium!* 📺 🎧\n\n` +
    `💎 Qualidade, variedade e preços especiais em um só lugar!`,
  MSG_LISTA_FOOTER: 'DOGUINHA STORE',
  MSG_LISTA_BOTAO: '📁 Ver Serviços',
  MSG_DETALHE: (nome, preco, saldo, estoque) =>
    `🛍️ *SERVIÇO:* ${nome} 🛍️\n\n` +
    `├💸┤ *VALOR:* ${money(preco)}\n` +
    `├💰┤ *SEU SALDO:* ${money(saldo)}\n` +
    `└📦┘ *ESTOQUE:* ${estoque}`,
  MSG_CONFIRMACAO: (nome, preco, saldo) =>
    `🛍️ *CONFIRMAÇÃO DO PEDIDO*\n\n` +
    `📦 Produto: ${nome}\n💰 Valor: ${money(preco)}\n👛 Seu saldo: ${money(saldo)}\n\n` +
    `Deseja confirmar a compra?`,
  MSG_COMPRA_SUCESSO: (nome, preco, saldoRestante) =>
    `🎉 *COMPRA REALIZADA COM SUCESSO!*\n\n` +
    `📦 Produto: ${nome}\n💰 Valor pago: ${money(preco)}\n👛 Saldo restante: ${money(saldoRestante)}\n\n` +
    `Obrigado por comprar na DOGUINHA STORE! 🐶`,
  MSG_COMPRA_CANCELADA: `❌ *Compra cancelada com sucesso.*\n\nSeu saldo não foi descontado.`,
  MSG_SALDO_INSUFICIENTE: `⚠️ *Saldo insuficiente!*\n\nVocê não tem saldo suficiente para realizar esta compra. Adicione saldo e tente novamente.`,
  MSG_ESTOQUE_ESGOTADO: `⚠️ *Estoque esgotado!*\n\nEste produto não está mais disponível.`,
  MSG_PEDIR_CODIGO: `📧 *Digite o código que enviei para receber seu produto.*`,
  MSG_CODIGO_INCORRETO: (tentativas) => `❌ *Código incorreto.*\n\nVocê ainda tem ${tentativas} tentativa(s).`,
  MSG_CODIGO_EXPIRADO: `⏰ *Código expirado.*\n\nVamos recomeçar quando quiser.`,
  MSG_EMAIL_CONFIRMADO: (email) => `✅ *E-mail confirmado!*\n\nSua identidade foi validada com sucesso.\nE-mail: ${email}`,
};

function salvarLinksProdutos() {
  try {
    const fs = require('fs');
    const path = require('path');
    const dir = process.env.AUTH_FOLDER || './auth_info_baileys';
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const p of PREMIUM_CONFIG.PRODUTOS) obj[p.id] = p.link || '';
    fs.writeFileSync(path.join(dir, 'produtos_links.json'), JSON.stringify(obj, null, 2));
  } catch (_) {}
}

function getProdutoPremium(id) {
  return (PREMIUM_CONFIG.PRODUTOS || []).find(p => p.id === id) || null;
}

function btnReplyPremium(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

function btnUrlPremium(text, url) {
  const params = JSON.stringify({ display_text: text, url, merchant_url: url });
  return { type: 'cta_url', name: 'cta_url', text, url, buttonParamsJson: params, paramsJson: params };
}

async function processarFluxoPremium(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (!usuario || typeof usuario !== 'object') {
      usuario = { saldo: 0, compras: [], nome: 'Usuário' };
    }
    const loja = adminStore.getConfig()?.loja?.nome || PREMIUM_CONFIG.MSG_LISTA_FOOTER || 'DOGUINHA STORE';

    if (buttonId === 'menu_assinaturas') {
      const botoes = PREMIUM_CONFIG.PRODUTOS.map(p =>
        btnReplyPremium(`${p.nome} • ${money(p.preco)}`, `premium_comprar_${p.id}`)
      );
      botoes.push(btnReplyPremium('🏠 Menu Principal', 'menu_principal'));

      await sock.sendMessage(jid, {
        interactive: {
          body: typeof PREMIUM_CONFIG.MSG_LISTA_BODY === 'function' ? PREMIUM_CONFIG.MSG_LISTA_BODY() : PREMIUM_CONFIG.MSG_LISTA_BODY,
          footer: loja,
          nativeFlow: { buttons: botoes },
        },
      });
      return;
    }

    if (buttonId && buttonId.startsWith('premium_comprar_')) {
      const id = buttonId.replace('premium_comprar_', '');
      const prod = getProdutoPremium(id);
      if (!prod) return sock.sendMessage(jid, { text: '⚠️ Produto não encontrado.' });

      const texto = typeof PREMIUM_CONFIG.MSG_DETALHE === 'function'
        ? PREMIUM_CONFIG.MSG_DETALHE(prod.nome, prod.preco, usuario.saldo || 0, prod.estoque || 0)
        : String(PREMIUM_CONFIG.MSG_DETALHE || '');

      await sock.sendMessage(jid, {
        interactive: {
          body: texto,
          footer: loja,
          nativeFlow: {
            buttons: [
              btnReplyPremium('🛒 Comprar', `premium_confirmar_${prod.id}`),
              btnReplyPremium('❌ Cancelar', 'premium_cancelar'),
            ],
          },
        },
      });
      return;
    }

    if (buttonId && buttonId.startsWith('premium_confirmar_')) {
      const id = buttonId.replace('premium_confirmar_', '');
      const prod = getProdutoPremium(id);
      if (!prod) return sock.sendMessage(jid, { text: '⚠️ Produto não encontrado.' });

      if ((prod.estoque || 0) <= 0) {
        return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_ESTOQUE_ESGOTADO });
      }
      if ((usuario.saldo || 0) < prod.preco) {
        return sock.sendMessage(jid, {
          interactive: {
            body: PREMIUM_CONFIG.MSG_SALDO_INSUFICIENTE,
            footer: loja,
            nativeFlow: {
              buttons: [
                btnReplyPremium('💸 Adicionar Saldo', 'menu_adicionar_saldo'),
                btnReplyPremium('🏠 Menu Principal', 'menu_principal'),
              ],
            },
          },
        });
      }

      usuario.saldo = (usuario.saldo || 0) - prod.preco;
      prod.estoque = Math.max(0, (prod.estoque || 0) - 1);

      if (!Array.isArray(usuario.compras)) usuario.compras = [];
      usuario.compras.push({
        id: prod.id,
        nome: prod.nome,
        preco: prod.preco,
        data: new Date().toISOString(),
        link: prod.link || '',
      });

      const texto = typeof PREMIUM_CONFIG.MSG_COMPRA_SUCESSO === 'function'
        ? PREMIUM_CONFIG.MSG_COMPRA_SUCESSO(prod.nome, prod.preco, usuario.saldo)
        : String(PREMIUM_CONFIG.MSG_COMPRA_SUCESSO || '');

      const botoes = [];
      if (prod.link) botoes.push(btnUrlPremium('🔗 Ativar Produto', prod.link));
      botoes.push(btnReplyPremium('📋 Minha Conta', 'menu_minha_conta'));
      botoes.push(btnReplyPremium('🏠 Menu Principal', 'menu_principal'));

      await sock.sendMessage(jid, {
        interactive: {
          body: texto + (prod.link ? `\n\n🔗 *Link de ativação:* ${prod.link}` : ''),
          footer: loja,
          nativeFlow: { buttons: botoes },
        },
      });
      return;
    }

    if (buttonId === 'premium_cancelar') {
      return sock.sendMessage(jid, {
        interactive: {
          body: typeof PREMIUM_CONFIG.MSG_COMPRA_CANCELADA === 'function' ? PREMIUM_CONFIG.MSG_COMPRA_CANCELADA() : String(PREMIUM_CONFIG.MSG_COMPRA_CANCELADA || '❌ Cancelado.'),
          footer: loja,
          nativeFlow: {
            buttons: [
              btnReplyPremium('📁 Assinaturas Premium', 'menu_assinaturas'),
              btnReplyPremium('🏠 Menu Principal', 'menu_principal'),
            ],
          },
        },
      });
    }

    if (buttonId && (buttonId.startsWith('premium_ativar_') || buttonId.startsWith('premium_credenciais_'))) {
      const id = buttonId.replace(/^premium_(ativar|credenciais)_/, '');
      const prod = getProdutoPremium(id);
      if (!prod?.link) return sock.sendMessage(jid, { text: '⚠️ Link de ativação ainda não configurado.' });
      return sock.sendMessage(jid, {
        interactive: {
          body: `🔗 *${prod.nome}*\n\nClique abaixo para ativar seu produto.`,
          footer: loja,
          nativeFlow: {
            buttons: [
              btnUrlPremium('🔗 Ativar Produto', prod.link),
              btnReplyPremium('🏠 Menu Principal', 'menu_principal'),
            ],
          },
        },
      });
    }

    if (buttonId === 'premium_validar_codigo' || buttonId === 'premium_confirmar_cadastro') {
      const estado = estadosPremium.get(userJid) || {};
      estado.aguardandoCodigo = true;
      estadosPremium.set(userJid, estado);
      return sock.sendMessage(jid, { text: PREMIUM_CONFIG.MSG_PEDIR_CODIGO });
    }

    if (buttonId === 'premium_cancelar_credenciais') {
      const estado = estadosPremium.get(userJid) || {};
      estado.aguardandoCodigo = false;
      estado.aguardandoCampoCredenciais = false;
      estadosPremium.set(userJid, estado);
      return sock.sendMessage(jid, { text: '❌ Operação cancelada. Use o menu para continuar.' });
    }

    const estado = estadosPremium.get(userJid);
    if (!buttonId && textoRecebido &&
        (estado?.aguardandoCampoCredenciais || estado?.aguardandoCodigo)) {
      estado.aguardandoCodigo = false;
      estado.aguardandoCampoCredenciais = false;
      estadosPremium.set(userJid, estado);
      return sock.sendMessage(jid, {
        text: typeof PREMIUM_CONFIG.MSG_EMAIL_CONFIRMADO === 'function'
          ? PREMIUM_CONFIG.MSG_EMAIL_CONFIRMADO(textoRecebido)
          : `✅ *Confirmado!* (${textoRecebido})`,
      });
    }

  } catch (error) {
    console.error('[FLOW3] Erro:', error);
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

Object.assign(module.exports, {
  registrar,
  estadosAdminP3,
  sincronizarComFluxos,
  calcularBonusDeposito,
  calcularComissaoAfiliado,
  aplicarBonusRegistro,
  // Adicionados para o fluxo WhatsApp:
  processarFluxoPremium,
  estadosPremium,
  PREMIUM_CONFIG,
  salvarLinksProdutos,
});
