// painel_flow_3.js
// ============================================================================
// PAINEL 3 — PAGAMENTOS (PIX/MERCADO PAGO), BÔNUS E AFILIADOS
// ============================================================================

const { Markup } = require('telegraf');
const adminStore = require('./admin_store');
const flow2 = require('./membro_flow_2');
const flow5 = require('./membro_flow_5');

// Estados de digitação do admin no painel 3
const estadosAdminP3 = new Map();

let H = null;

// ============================================================================
// HELPERS
// ============================================================================

function money(c) {
  return `R$ ${((Number(c) || 0) / 100).toFixed(2).replace('.', ',')}`;
}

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
// SINCRONIZAÇÃO COM OS FLUXOS DO MEMBRO
// ============================================================================

function sincronizarComFluxos() {
  const cfg = adminStore.getConfig();

  // ---- Flow 2 (PIX) ----
  if (flow2?.PIX_CONFIG && cfg?.pix) {
    if (cfg.pix.chave) flow2.PIX_CONFIG.PIX_KEY = cfg.pix.chave;
    if (cfg.pix.nome) flow2.PIX_CONFIG.PIX_NOME = cfg.pix.nome;
    if (cfg.pix.cidade) flow2.PIX_CONFIG.PIX_CIDADE = cfg.pix.cidade;
    if (Array.isArray(cfg.pix.valoresMenu) && cfg.pix.valoresMenu.length) {
      flow2.PIX_CONFIG.VALORES_MENU = cfg.pix.valoresMenu;
    }
    if (typeof cfg.pix.valorMinimo === 'number') flow2.PIX_CONFIG.VALOR_MINIMO = cfg.pix.valorMinimo;
    if (typeof cfg.pix.valorMaximo === 'number') flow2.PIX_CONFIG.VALOR_MAXIMO = cfg.pix.valorMaximo;
    if (typeof cfg.pix.expiracaoMinutos === 'number') flow2.PIX_CONFIG.EXPIRACAO_MINUTOS = cfg.pix.expiracaoMinutos;
  }

  // ---- Flow 5 (Associados) ----
  if (flow5?.ASSOCIADOS_CONFIG && cfg?.afiliados) {
    if (typeof cfg.afiliados.minConversao === 'number') {
      flow5.ASSOCIADOS_CONFIG.MIN_COMISSAO_CONVERSAO = cfg.afiliados.minConversao;
    }
  }
}

// ============================================================================
// CÁLCULOS DE BÔNUS E COMISSÃO (para usar nos fluxos)
// ============================================================================

/**
 * Calcula o bônus de depósito (em centavos) para um valor de PIX confirmado.
 */
function calcularBonusDeposito(valorCentavos) {
  const cfg = adminStore.getConfig();
  if (!cfg.bonus?.depositoAtivo) return 0;
  const pct = Number(cfg.bonus?.depositoPorcentagem || 0);
  if (pct <= 0) return 0;
  return Math.round((Number(valorCentavos) || 0) * (pct / 100));
}

/**
 * Calcula a comissão de afiliado (em centavos) para uma venda/PIX.
 */
function calcularComissaoAfiliado(valorCentavos) {
  const cfg = adminStore.getConfig();
  if (!cfg.afiliados?.ativo) return 0;
  const pct = Number(cfg.afiliados?.porcentagem || 0);
  if (pct <= 0) return 0;
  return Math.round((Number(valorCentavos) || 0) * (pct / 100));
}

/**
 * Aplica o bônus de registro (1º acesso) em um usuário recém-criado.
 * Retorna { aplicado: boolean, valor: number, mensagem: string }.
 */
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

  const valoresTxt = (pix.valoresMenu || [])
    .map(v => money(v))
    .join(' • ');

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
  bot.action('p3:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    sincronizarComFluxos();
    const { texto, kb } = menuP3();
    await mostrar(ctx, texto, kb);
  });

  // ---------- PIX: campos ----------
  bot.action('p3:pix_chave', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_chave' });
    await ctx.reply('🔑 *Chave PIX*\n\nEnvie a nova chave PIX (CPF, e-mail, telefone ou aleatória):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_nome', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_nome' });
    await ctx.reply('👤 *Nome PIX*\n\nEnvie o nome do recebedor (máx. 25 caracteres):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_cidade', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_cidade' });
    await ctx.reply('🏙️ *Cidade PIX*\n\nEnvie a cidade do recebedor (máx. 15 caracteres):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_exp', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_exp' });
    await ctx.reply('⏱️ *Expiração do PIX*\n\nEnvie o tempo em minutos (ex: 2, 5, 10):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_valmenu', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_valmenu' });
    await ctx.reply(
      `💵 *Valores do Menu PIX*\n\nEnvie os valores em reais separados por vírgula:\n` +
      `\`5, 10, 8, 20\`\n\n` +
      `Isso define os botões de recarga rápida.`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action('p3:pix_min', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_min' });
    await ctx.reply('📉 *Valor Mínimo*\n\nEnvie o valor mínimo em reais (ex: 5 ou 5,00):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:pix_max', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'pix_max' });
    await ctx.reply('📈 *Valor Máximo*\n\nEnvie o valor máximo em reais (ex: 500):', { parse_mode: 'Markdown' });
  });

  // ---------- MERCADO PAGO ----------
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
    await ctx.reply('📧 *E-mail Mercado Pago*\n\nEnvie o e-mail da conta MP:', { parse_mode: 'Markdown' });
  });

  bot.action('p3:mp_token', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'mp_token' });
    await ctx.reply('🔑 *Access Token Mercado Pago*\n\nEnvie o Access Token de produção (APP_USR-...):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:mp_clear', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🗑️ Limpo');
    adminStore.setConfigPath('pix.mercadoPagoToken', '');
    const { texto, kb } = menuMercadoPago();
    await mostrar(ctx, texto, kb);
  });

  // ---------- BÔNUS DE REGISTRO ----------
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
    await ctx.reply('💰 *Valor do Bônus de Registro*\n\nEnvie o valor em reais (ex: 2,00):', { parse_mode: 'Markdown' });
  });

  bot.action('p3:bonus_reg_msg', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP3.set(String(ctx.from.id), { acao: 'bonus_reg_msg' });
    await ctx.reply('📝 *Mensagem do 1º acesso*\n\nEnvie a mensagem que o cliente verá no primeiro acesso:', { parse_mode: 'Markdown' });
  });

  // ---------- BÔNUS DE DEPÓSITO ----------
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
    await ctx.reply('📊 *Porcentagem do Bônus de Depósito*\n\nEnvie a porcentagem (0 a 100, ex: 10):', { parse_mode: 'Markdown' });
  });

  // ---------- AFILIADOS ----------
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
    await ctx.reply('📊 *Porcentagem de Comissão*\n\nEnvie a porcentagem (0 a 100, ex: 10):', { parse_mode: 'Markdown' });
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
    await ctx.reply('📉 *Mínimo para Conversão*\n\nEnvie o valor mínimo em reais (ex: 1,00):', { parse_mode: 'Markdown' });
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO DO PAINEL 3
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP3.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt.startsWith('/')) {
      estadosAdminP3.delete(tgId);
      return next();
    }

    try {
      // ---------- PIX: CHAVE ----------
      if (estado.acao === 'pix_chave') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.chave', txt);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Chave PIX atualizada!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- PIX: NOME ----------
      if (estado.acao === 'pix_nome') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.nome', txt.slice(0, 25));
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Nome PIX atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- PIX: CIDADE ----------
      if (estado.acao === 'pix_cidade') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('pix.cidade', txt.slice(0, 15));
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Cidade PIX atualizada!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- PIX: EXPIRAÇÃO ----------
      if (estado.acao === 'pix_exp') {
        estadosAdminP3.delete(tgId);
        const min = parseInt(txt.replace(/\D/g, ''), 10);
        if (isNaN(min) || min <= 0 || min > 60) return ctx.reply('❌ Informe um número de 1 a 60.');
        adminStore.setConfigPath('pix.expiracaoMinutos', min);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Expiração atualizada: ${min} min\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- PIX: VALORES DO MENU ----------
      if (estado.acao === 'pix_valmenu') {
        estadosAdminP3.delete(tgId);
        const partes = txt.split(',').map(s => s.trim()).filter(Boolean);
        const valores = [];
        for (const p of partes) {
          const v = parseReais(p);
          if (v !== null && v >= 50) valores.push(v);
        }
        if (!valores.length) return ctx.reply('❌ Envie valores válidos (ex: 5, 10, 8, 20).');
        adminStore.setConfigPath('pix.valoresMenu', valores);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(
          `✅ Valores do menu atualizados: ${valores.map(money).join(' • ')}\n\n${texto}`,
          { parse_mode: 'Markdown', ...kb }
        );
      }

      // ---------- PIX: MÍNIMO ----------
      if (estado.acao === 'pix_min') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null || v < 50) return ctx.reply('❌ Valor inválido (mínimo R$ 0,50).');
        adminStore.setConfigPath('pix.valorMinimo', v);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Mínimo atualizado: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- PIX: MÁXIMO ----------
      if (estado.acao === 'pix_max') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null || v < 100) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('pix.valorMaximo', v);
        sincronizarComFluxos();
        const { texto, kb } = menuP3();
        return ctx.reply(`✅ Máximo atualizado: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- MERCADO PAGO: EMAIL ----------
      if (estado.acao === 'mp_email') {
        estadosAdminP3.delete(tgId);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt)) return ctx.reply('❌ E-mail inválido.');
        adminStore.setConfigPath('pix.mercadoPagoEmail', txt);
        const { texto, kb } = menuMercadoPago();
        return ctx.reply(`✅ E-mail MP salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- MERCADO PAGO: TOKEN ----------
      if (estado.acao === 'mp_token') {
        estadosAdminP3.delete(tgId);
        if (txt.length < 10) return ctx.reply('❌ Token inválido.');
        adminStore.setConfigPath('pix.mercadoPagoToken', txt);
        const { texto, kb } = menuMercadoPago();
        return ctx.reply(`✅ Token MP salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- BÔNUS REGISTRO: VALOR ----------
      if (estado.acao === 'bonus_reg_val') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('bonus.registroValor', v);
        const { texto, kb } = menuBonusRegistro();
        return ctx.reply(`✅ Valor atualizado: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- BÔNUS REGISTRO: MENSAGEM ----------
      if (estado.acao === 'bonus_reg_msg') {
        estadosAdminP3.delete(tgId);
        adminStore.setConfigPath('bonus.mensagemPrimeiroAcesso', txt);
        const { texto, kb } = menuBonusRegistro();
        return ctx.reply(`✅ Mensagem salva!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- BÔNUS DEPÓSITO: % ----------
      if (estado.acao === 'bonus_dep_pct') {
        estadosAdminP3.delete(tgId);
        const pct = parsePorcentagem(txt);
        if (pct === null) return ctx.reply('❌ Porcentagem inválida (0 a 100).');
        adminStore.setConfigPath('bonus.depositoPorcentagem', pct);
        const { texto, kb } = menuBonusDeposito();
        return ctx.reply(`✅ Porcentagem atualizada: ${pct}%\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- AFILIADOS: % ----------
      if (estado.acao === 'afiliados_pct') {
        estadosAdminP3.delete(tgId);
        const pct = parsePorcentagem(txt);
        if (pct === null) return ctx.reply('❌ Porcentagem inválida (0 a 100).');
        adminStore.setConfigPath('afiliados.porcentagem', pct);
        sincronizarComFluxos();
        const { texto, kb } = menuAfiliados();
        return ctx.reply(`✅ Porcentagem atualizada: ${pct}%\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---------- AFILIADOS: MÍNIMO ----------
      if (estado.acao === 'afiliados_min') {
        estadosAdminP3.delete(tgId);
        const v = parseReais(txt);
        if (v === null) return ctx.reply('❌ Valor inválido.');
        adminStore.setConfigPath('afiliados.minConversao', v);
        sincronizarComFluxos();
        const { texto, kb } = menuAfiliados();
        return ctx.reply(`✅ Mínimo atualizado: ${money(v)}\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      return next();
    } catch (e) {
      console.error('[PAINEL3] Erro texto:', e);
      estadosAdminP3.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar.');
    }
  });

  console.log('[PAINEL3] Handlers registrados.');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  registrar,
  estadosAdminP3,
  sincronizarComFluxos,
  calcularBonusDeposito,
  calcularComissaoAfiliado,
  aplicarBonusRegistro,
};
