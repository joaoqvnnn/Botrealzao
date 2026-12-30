// painel_flow_6.js
// ============================================================================
// PAINEL 6 — SEGURANÇA, VENCIMENTO, BACKUP AGENDADO, LOGS E SISTEMA
// ============================================================================

const { Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');
const adminStore = require('./admin_store');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const LOGS_FILE     = path.join(AUTH_FOLDER, 'logs_sistema.json');
const BACKUP_AG_FILE = path.join(AUTH_FOLDER, 'backup_agendado.json');

const estadosAdminP6 = new Map();
let H = null;
let rotinasInterval = null;
let backupInterval = null;

// Ring buffer de logs (em memória + persistido)
let logsMemoria = [];
try {
  if (fs.existsSync(LOGS_FILE)) {
    logsMemoria = JSON.parse(fs.readFileSync(LOGS_FILE, 'utf8')) || [];
  }
} catch (_) { logsMemoria = []; }

// ============================================================================
// HELPERS
// ============================================================================

function money(c) { return `R$ ${((Number(c) || 0) / 100).toFixed(2).replace('.', ',')}`; }
function sock() { return H?.getSock?.() || null; }
function usuariosMap() { return H?.getUsuarios?.() || new Map(); }
function salvarUsuarios() { H?.salvarUsuarios?.(); }
function isAdmin(ctx) {
  const id = String(ctx.from?.id || '');
  return adminStore.isAdminTelegram(id) || (H?.OWNER_TELEGRAM_ID && id === String(H.OWNER_TELEGRAM_ID));
}

function lerJson(file, fallback) {
  try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
  return fallback;
}
function salvarJson(file, obj) {
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  } catch (_) {}
}

// ============================================================================
// LOGS DO SISTEMA
// ============================================================================

function logar(tipo, texto) {
  const item = { em: Date.now(), tipo: tipo || 'info', texto: String(texto || '').slice(0, 400) };
  logsMemoria.unshift(item);
  if (logsMemoria.length > 200) logsMemoria = logsMemoria.slice(0, 200);
  salvarJson(LOGS_FILE, logsMemoria);
}

function formatarHora(ts) {
  try { return new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }); }
  catch (_) { return String(ts); }
}

function formatarUptime(seg) {
  seg = Math.floor(Number(seg) || 0);
  const d = Math.floor(seg / 86400);
  const h = Math.floor((seg % 86400) / 3600);
  const m = Math.floor((seg % 3600) / 60);
  const s = seg % 60;
  const partes = [];
  if (d) partes.push(`${d}d`);
  if (h) partes.push(`${h}h`);
  if (m) partes.push(`${m}m`);
  partes.push(`${s}s`);
  return partes.join(' ');
}

// ============================================================================
// VENCIMENTO DO BOT
// ============================================================================

function botVencido() {
  const cfg = adminStore.getConfig();
  const venc = cfg?.loja?.vencimentoBot;
  if (!venc) return false;
  return Date.now() > Number(venc);
}

function diasParaVencer() {
  const cfg = adminStore.getConfig();
  const venc = cfg?.loja?.vencimentoBot;
  if (!venc) return null;
  const diff = Number(venc) - Date.now();
  return Math.ceil(diff / 86400000);
}

function textoVencimento() {
  const cfg = adminStore.getConfig();
  const venc = cfg?.loja?.vencimentoBot;
  if (!venc) return '♾️ Sem vencimento';
  const data = formatarHora(venc);
  const dias = diasParaVencer();
  if (dias < 0) return `🚫 EXPIRADO em ${data}`;
  return `⏳ ${data} (${dias} dia(s))`;
}

// ============================================================================
// BACKUP AGENDADO
// ============================================================================

function lerConfigBackupAgendado() {
  return lerJson(BACKUP_AG_FILE, {
    ativo: false,
    frequencia: 'diario', // diario | semanal
    horario: '03:00',
    diaSemana: 0, // 0=domingo ... 6=sábado (para semanal)
    destinoJid: '',
    ultimoEnvio: null,
  });
}

function salvarConfigBackupAgendado(cfg) {
  salvarJson(BACKUP_AG_FILE, cfg);
}

function gerarSnapshotUsuarios() {
  const snap = {};
  for (const [k, u] of usuariosMap().entries()) {
    snap[k] = { ...u, identidades: u.identidades ? Array.from(u.identidades) : [] };
  }
  return snap;
}

async function executarBackupAgendado(forcar = false) {
  const cfg = lerConfigBackupAgendado();
  if (!cfg.ativo && !forcar) return { ok: false, erro: 'Backup agendado desativado.' };
  if (!cfg.destinoJid) return { ok: false, erro: 'JID de destino não configurado.' };

  const s = sock();
  if (!s?.user) return { ok: false, erro: 'WhatsApp não conectado.' };

  const buf = adminStore.gerarBackupBuffer(gerarSnapshotUsuarios());
  const nome = `backup_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.json`;

  try {
    await s.sendMessage(cfg.destinoJid, {
      document: buf,
      fileName: nome,
      mimetype: 'application/json',
      caption: `💾 *Backup automático* • ${formatarHora(Date.now())}\n👥 Usuários: ${usuariosMap().size}`,
    });
    cfg.ultimoEnvio = Date.now();
    salvarConfigBackupAgendado(cfg);
    logar('backup', `Backup agendado enviado (${nome})`);
    return { ok: true, arquivo: nome };
  } catch (e) {
    logar('erro', `Falha backup agendado: ${e.message}`);
    return { ok: false, erro: e.message };
  }
}

function deveExecutarBackupAgora() {
  const cfg = lerConfigBackupAgendado();
  if (!cfg.ativo || !cfg.destinoJid) return false;

  const agora = new Date();
  const [hh, mm] = String(cfg.horario || '03:00').split(':').map(n => parseInt(n, 10) || 0);
  const horaAgora = agora.getHours();
  const minAgora = agora.getMinutes();

  // tolerância de 1 minuto
  if (horaAgora !== hh || Math.abs(minAgora - mm) > 1) return false;

  if (cfg.frequencia === 'semanal') {
    if (agora.getDay() !== Number(cfg.diaSemana || 0)) return false;
  }

  // já enviou hoje?
  if (cfg.ultimoEnvio) {
    const ultimo = new Date(cfg.ultimoEnvio);
    if (
      ultimo.getDate() === agora.getDate() &&
      ultimo.getMonth() === agora.getMonth() &&
      ultimo.getFullYear() === agora.getFullYear()
    ) {
      return false;
    }
  }

  return true;
}

// ============================================================================
// ROTINAS DE SISTEMA
// ============================================================================

function iniciarRotinas() {
  if (rotinasInterval) return;
  rotinasInterval = setInterval(async () => {
    try {
      // 1. Backup agendado
      if (deveExecutarBackupAgora()) {
        await executarBackupAgendado(false);
      }
    } catch (e) {
      console.error('[P6] Erro rotina backup:', e.message);
    }
  }, 60 * 1000);

  // 2. Aviso de vencimento (a cada 6h)
  if (backupInterval) clearInterval(backupInterval);
  backupInterval = setInterval(async () => {
    try {
      const dias = diasParaVencer();
      if (dias === null) return;
      if (dias > 3 || dias < 0) return;

      const s = sock();
      if (!s?.user) return;
      const ownerTgId = H?.OWNER_TELEGRAM_ID;
      const tg = H?.getTgBot?.();
      if (!tg || !ownerTgId) return;

      const key = `aviso_venc_${dias}`;
      const cfg = adminStore.getConfig();
      cfg._avisosEnviados = cfg._avisosEnviados || {};
      if (cfg._avisosEnviados[key]) return;

      const data = formatarHora(cfg.loja.vencimentoBot);
      await tg.telegram.sendMessage(
        ownerTgId,
        `⏰ *AVISO DE VENCIMENTO*\n\nSeu bot expira em *${dias} dia(s)* (${data}).\n\nRenove para evitar bloqueio dos clientes.`,
        { parse_mode: 'Markdown' }
      );

      cfg._avisosEnviados[key] = Date.now();
      adminStore.setConfigPath('_avisosEnviados', cfg._avisosEnviados);
    } catch (e) {
      console.error('[P6] Erro aviso venc:', e.message);
    }
  }, 6 * 60 * 60 * 1000);

  console.log('[P6] Rotinas de sistema iniciadas (backup 60s, vencimento 6h).');
}

// ============================================================================
// MENUS
// ============================================================================

function menuP6() {
  const cfg = adminStore.getConfig();
  const seg = cfg.seguranca || {};
  const bkp = lerConfigBackupAgendado();

  const texto =
    `⚙️ *PAINEL 6 — SEGURANÇA & SISTEMA*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🛡️ Rate limit: *${seg.rateLimitMax || 8}* msgs / *${seg.rateLimitJanelaSeg || 10}*s\n` +
    `⏳ Bloqueio: *${seg.bloqueioSeg || 497}*s (${formatarUptime(seg.bloqueioSeg || 497)})\n` +
    `⏰ Vencimento: *${textoVencimento()}*\n` +
    `🛠️ Manutenção: *${cfg.loja.manutencao ? 'ATIVADA' : 'desativada'}*\n\n` +
    `💾 Backup agendado: *${bkp.ativo ? `ON (${bkp.frequencia} ${bkp.horario})` : 'OFF'}*\n` +
    `📡 Destino backup: \`${bkp.destinoJid || '(não configurado)'}\`\n\n` +
    `⏱️ Uptime: *${formatarUptime(process.uptime())}*\n` +
    `🧠 Memória: *${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)} MB*\n` +
    `💻 Node: *${process.version}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('🛡️ Anti-spam / Rate limit', 'p6:seg')],
    [Markup.button.callback('⏰ Vencimento do bot', 'p6:venc')],
    [Markup.button.callback('💾 Backup agendado', 'p6:bkp_ag')],
    [Markup.button.callback('🛠️ Manutenção', 'p6:manut')],
    [Markup.button.callback('🔄 Forçar reconexão', 'p6:reconnect')],
    [Markup.button.callback('🚪 Logout WhatsApp', 'p6:logout')],
    [Markup.button.callback('📜 Logs do sistema', 'p6:logs')],
    [Markup.button.callback('📡 Descobrir JIDs', 'p6:listchannels')],
    [Markup.button.callback('⬅️ Menu Admin', 'admin:home')],
  ]);

  return { texto, kb };
}

function menuSeguranca() {
  const cfg = adminStore.getConfig();
  const seg = cfg.seguranca || {};
  const texto =
    `🛡️ *ANTI-SPAM / RATE LIMIT*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📨 Máx. mensagens: *${seg.rateLimitMax || 8}*\n` +
    `🕒 Janela: *${seg.rateLimitJanelaSeg || 10}* segundos\n` +
    `⏳ Bloqueio: *${seg.bloqueioSeg || 497}*s (${formatarUptime(seg.bloqueioSeg || 497)})\n\n` +
    `O cliente que enviar mais mensagens que o limite dentro da janela ` +
    `será bloqueado temporariamente.`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('📨 Editar máx. msgs', 'p6:seg_max')],
    [Markup.button.callback('🕒 Editar janela (s)', 'p6:seg_jan')],
    [Markup.button.callback('⏳ Editar bloqueio (s)', 'p6:seg_bloq')],
    [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
  ]);
  return { texto, kb };
}

function menuVencimento() {
  const cfg = adminStore.getConfig();
  const venc = cfg.loja?.vencimentoBot;
  const texto =
    `⏰ *VENCIMENTO DO BOT*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Status: *${textoVencimento()}*\n\n` +
    `Quando vencer, todos os clientes ficam bloqueados com a mensagem ` +
    `de expiração. Você receberá avisos no Telegram 3 dias antes.`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('📅 Definir data/hora', 'p6:venc_set')],
    [Markup.button.callback('➕ +30 dias', 'p6:venc_add30')],
    [Markup.button.callback('➕ +7 dias', 'p6:venc_add7')],
    [Markup.button.callback('♾️ Remover vencimento', 'p6:venc_remove')],
    [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
  ]);
  return { texto, kb };
}

function menuBackupAgendado() {
  const bkp = lerConfigBackupAgendado();
  const texto =
    `💾 *BACKUP AGENDADO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Status: *${bkp.ativo ? 'ATIVADO' : 'DESATIVADO'}*\n` +
    `📅 Frequência: *${bkp.frequencia}*\n` +
    (bkp.frequencia === 'semanal' ? `📆 Dia: *${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][Number(bkp.diaSemana||0)]}*\n` : '') +
    `🕒 Horário: *${bkp.horario}*\n` +
    `📡 Destino: \`${bkp.destinoJid || '(não configurado)'}\`\n` +
    `🕐 Último envio: *${bkp.ultimoEnvio ? formatarHora(bkp.ultimoEnvio) : 'nunca'}*`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(bkp.ativo ? '🔴 Desativar' : '🟢 Ativar', 'p6:bkp_toggle')],
    [Markup.button.callback('📅 Frequência', 'p6:bkp_freq')],
    [Markup.button.callback('🕒 Horário', 'p6:bkp_horario')],
    [Markup.button.callback('📡 Destino JID', 'p6:bkp_dest')],
    [Markup.button.callback('💾 Backup AGORA', 'p6:bkp_now')],
    [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
  ]);
  return { texto, kb };
}

function menuLogs() {
  const ultimos = logsMemoria.slice(0, 30);
  if (!ultimos.length) {
    return {
      texto: '📜 *LOGS DO SISTEMA*\n\nNenhum log registrado ainda.',
      kb: Markup.inlineKeyboard([
        [Markup.button.callback('🔄 Atualizar', 'p6:logs')],
        [Markup.button.callback('🗑️ Limpar logs', 'p6:logs_clear')],
        [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
      ]),
    };
  }

  const linhas = ultimos.map(l => {
    const ic = { info: 'ℹ️', erro: '❌', backup: '💾', conexao: '🔌', admin: '👑' }[l.tipo] || '•';
    return `${ic} \`${formatarHora(l.em).split(' ')[1] || ''}\` ${l.texto.slice(0, 110)}`;
  });

  return {
    texto: `📜 *LOGS DO SISTEMA (últimos 30)*\n━━━━━━━━━━━━━━━━━━━━\n\n${linhas.join('\n')}`,
    kb: Markup.inlineKeyboard([
      [Markup.button.callback('🔄 Atualizar', 'p6:logs')],
      [Markup.button.callback('🗑️ Limpar logs', 'p6:logs_clear')],
      [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
    ]),
  };
}

// ============================================================================
// MOSTRAR SEGURO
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
  bot.action('p6:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuP6();
    await mostrar(ctx, texto, kb);
  });

  // ---------- SEGURANÇA ----------
  bot.action('p6:seg', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuSeguranca();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:seg_max', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'seg_max' });
    await ctx.reply('📨 *Máx. mensagens por janela*\n\nEnvie um número inteiro (ex: 8):', { parse_mode: 'Markdown' });
  });

  bot.action('p6:seg_jan', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'seg_jan' });
    await ctx.reply('🕒 *Janela em segundos*\n\nEnvie um número (ex: 10):', { parse_mode: 'Markdown' });
  });

  bot.action('p6:seg_bloq', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'seg_bloq' });
    await ctx.reply('⏳ *Tempo de bloqueio (segundos)*\n\nEx: 497 (8m 17s) ou 600 (10 min):', { parse_mode: 'Markdown' });
  });

  // ---------- VENCIMENTO ----------
  bot.action('p6:venc', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuVencimento();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:venc_set', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'venc_set' });
    await ctx.reply(
      `📅 *Definir vencimento*\n\nEnvie no formato:\n` +
      `\`DD/MM/AAAA HH:MM\`\n\nEx: \`31/12/2026 23:59\``,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action('p6:venc_add7', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const base = cfg.loja.vencimentoBot && cfg.loja.vencimentoBot > Date.now()
      ? cfg.loja.vencimentoBot
      : Date.now();
    const novo = base + 7 * 86400000;
    adminStore.setConfigPath('loja.vencimentoBot', novo);
    await ctx.answerCbQuery('➕ +7 dias');
    logar('admin', `Vencimento do bot estendido +7 dias (${formatarHora(novo)})`);
    const { texto, kb } = menuVencimento();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:venc_add30', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const base = cfg.loja.vencimentoBot && cfg.loja.vencimentoBot > Date.now()
      ? cfg.loja.vencimentoBot
      : Date.now();
    const novo = base + 30 * 86400000;
    adminStore.setConfigPath('loja.vencimentoBot', novo);
    await ctx.answerCbQuery('➕ +30 dias');
    logar('admin', `Vencimento do bot estendido +30 dias (${formatarHora(novo)})`);
    const { texto, kb } = menuVencimento();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:venc_remove', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    adminStore.setConfigPath('loja.vencimentoBot', null);
    adminStore.setConfigPath('_avisosEnviados', {});
    await ctx.answerCbQuery('♾️ Vencimento removido');
    logar('admin', 'Vencimento do bot removido');
    const { texto, kb } = menuVencimento();
    await mostrar(ctx, texto, kb);
  });

  // ---------- BACKUP AGENDADO ----------
  bot.action('p6:bkp_ag', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuBackupAgendado();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:bkp_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = lerConfigBackupAgendado();
    cfg.ativo = !cfg.ativo;
    salvarConfigBackupAgendado(cfg);
    await ctx.answerCbQuery(cfg.ativo ? '🟢 Ativado' : '🔴 Desativado');
    logar('admin', `Backup agendado ${cfg.ativo ? 'ATIVADO' : 'DESATIVADO'}`);
    const { texto, kb } = menuBackupAgendado();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:bkp_freq', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = lerConfigBackupAgendado();
    cfg.frequencia = cfg.frequencia === 'diario' ? 'semanal' : 'diario';
    salvarConfigBackupAgendado(cfg);
    await ctx.answerCbQuery(`Frequência: ${cfg.frequencia}`);
    const { texto, kb } = menuBackupAgendado();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:bkp_horario', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'bkp_horario' });
    await ctx.reply('🕒 *Horário do backup*\n\nEnvie no formato `HH:MM` (ex: 03:00):', { parse_mode: 'Markdown' });
  });

  bot.action('p6:bkp_dest', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'bkp_dest' });
    await ctx.reply(
      `📡 *JID do destino do backup*\n\nEnvie o JID do grupo/canal/chat (ex: \`1203630...@g.us\` ou \`1203630...@newsletter\`).\n\n` +
      `Use /listchannels no Telegram para descobrir os JIDs.`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.action('p6:bkp_now', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('💾 Enviando...');
    const res = await executarBackupAgendado(true);
    if (res.ok) {
      await ctx.reply(`✅ Backup enviado (${res.arquivo})`);
    } else {
      await ctx.reply(`❌ ${res.erro}`);
    }
  });

  // ---------- MANUTENÇÃO ----------
  bot.action('p6:manut', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const cfg = adminStore.getConfig();
    const texto =
      `🛠️ *MANUTENÇÃO*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Status: *${cfg.loja.manutencao ? 'ATIVADA' : 'desativada'}*\n\n` +
      `📝 Mensagem atual:\n\`${cfg.loja.mensagemManutencao || '(vazia)'}\``;

    const kb = Markup.inlineKeyboard([
      [Markup.button.callback(cfg.loja.manutencao ? '🟢 Desativar' : '🔴 Ativar', 'p6:manut_toggle')],
      [Markup.button.callback('📝 Editar mensagem', 'p6:manut_msg')],
      [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
    ]);
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:manut_toggle', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const cfg = adminStore.getConfig();
    const novo = !cfg.loja.manutencao;
    adminStore.setConfigPath('loja.manutencao', novo);
    await ctx.answerCbQuery(novo ? '🔴 Manutenção ATIVADA' : '🟢 Manutenção desativada');
    logar('admin', `Manutenção ${novo ? 'ATIVADA' : 'DESATIVADA'}`);
    await ctx.reply(
      novo
        ? '🛠️ *Manutenção ATIVADA*\n\nTodos os clientes receberão a mensagem de manutenção.'
        : '✅ *Manutenção desativada*\n\nBot voltou ao normal.',
      { parse_mode: 'Markdown' }
    );
  });

  bot.action('p6:manut_msg', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP6.set(String(ctx.from.id), { acao: 'manut_msg' });
    await ctx.reply('📝 *Mensagem de manutenção*\n\nEnvie a nova mensagem que os clientes verão:', { parse_mode: 'Markdown' });
  });

  // ---------- RECONEXÃO / LOGOUT ----------
  bot.action('p6:reconnect', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔄 Reconectando...');
    try {
      const s = sock();
      if (s?.end) {
        await s.end(new Error('Reconnect manual'));
      }
      logar('conexao', 'Reconexão forçada pelo admin');
      await ctx.reply('🔄 *Reconexão forçada*\n\nAguarde alguns segundos.', { parse_mode: 'Markdown' });
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  bot.action('p6:logout', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Confirmar LOGOUT', 'p6:logout_yes')],
      [Markup.button.callback('❌ Cancelar', 'p6:home')],
    ]);
    await ctx.reply(
      `🚪 *LOGOUT WHATSAPP*\n\nIsso vai desconectar a sessão atual. Você precisará parear de novo com \`/pair\`.\n\nConfirmar?`,
      { parse_mode: 'Markdown', ...kb }
    );
  });

  bot.action('p6:logout_yes', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🚪 Desconectando...');
    try {
      const s = sock();
      if (s?.logout) {
        await s.logout();
      } else if (s?.end) {
        await s.end(new Error('Logout manual'));
      }
      logar('conexao', 'Logout WhatsApp pelo admin');
      await ctx.reply('🚪 *Logout realizado*\n\nO bot será desconectado. Use `/pair` para parear novamente.');
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  // ---------- LOGS ----------
  bot.action('p6:logs', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuLogs();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p6:logs_clear', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    logsMemoria = [];
    salvarJson(LOGS_FILE, logsMemoria);
    await ctx.answerCbQuery('🗑️ Logs limpos');
    const { texto, kb } = menuLogs();
    await mostrar(ctx, texto, kb);
  });

  // ---------- DESCobrir JIDs ----------
  bot.action('p6:listchannels', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔎 Buscando...');
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');

    try {
      const linhas = [];
      if (typeof s.newsletterSubscribed === 'function') {
        try {
          const canais = await s.newsletterSubscribed();
          if (Array.isArray(canais) && canais.length) {
            linhas.push('📢 *Canais:*');
            canais.slice(0, 10).forEach(c => linhas.push(`• ${c.name || 'Sem nome'} — \`${c.id}\``));
          }
        } catch (_) {}
      }
      try {
        const grupos = await s.groupFetchAllParticipating();
        if (Object.keys(grupos).length) {
          linhas.push('\n👥 *Grupos:*');
          Object.entries(grupos).slice(0, 10).forEach(([jid, m]) =>
            linhas.push(`• ${m.subject || 'Sem nome'} — \`${jid}\``)
          );
        }
      } catch (_) {}

      await ctx.reply(
        linhas.length ? linhas.join('\n') : 'Nenhum canal/grupo encontrado.',
        { parse_mode: 'Markdown' }
      );
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO DO PAINEL 6
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP6.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt.startsWith('/')) {
      estadosAdminP6.delete(tgId);
      return next();
    }

    try {
      // ---- seg_max ----
      if (estado.acao === 'seg_max') {
        estadosAdminP6.delete(tgId);
        const n = parseInt(txt.replace(/\D/g, ''), 10);
        if (isNaN(n) || n < 1 || n > 100) return ctx.reply('❌ Informe um número de 1 a 100.');
        adminStore.setConfigPath('seguranca.rateLimitMax', n);
        logar('admin', `Rate limit max atualizado para ${n}`);
        const { texto, kb } = menuSeguranca();
        return ctx.reply(`✅ Atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- seg_jan ----
      if (estado.acao === 'seg_jan') {
        estadosAdminP6.delete(tgId);
        const n = parseInt(txt.replace(/\D/g, ''), 10);
        if (isNaN(n) || n < 1 || n > 300) return ctx.reply('❌ Informe um número de 1 a 300.');
        adminStore.setConfigPath('seguranca.rateLimitJanelaSeg', n);
        logar('admin', `Janela do rate limit atualizada para ${n}s`);
        const { texto, kb } = menuSeguranca();
        return ctx.reply(`✅ Atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- seg_bloq ----
      if (estado.acao === 'seg_bloq') {
        estadosAdminP6.delete(tgId);
        const n = parseInt(txt.replace(/\D/g, ''), 10);
        if (isNaN(n) || n < 10 || n > 86400) return ctx.reply('❌ Informe entre 10 e 86400 segundos.');
        adminStore.setConfigPath('seguranca.bloqueioSeg', n);
        logar('admin', `Tempo de bloqueio atualizado para ${n}s`);
        const { texto, kb } = menuSeguranca();
        return ctx.reply(`✅ Atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- venc_set ----
      if (estado.acao === 'venc_set') {
        estadosAdminP6.delete(tgId);
        const m = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})$/);
        if (!m) return ctx.reply('❌ Formato inválido. Use `DD/MM/AAAA HH:MM`');
        const dd = parseInt(m[1], 10), mm = parseInt(m[2], 10);
        const aa = parseInt(m[3], 10), hh = parseInt(m[4], 10), mi = parseInt(m[5], 10);
        const ano = aa < 100 ? 2000 + aa : aa;
        const dt = new Date(ano, mm - 1, dd, hh, mi, 0);
        if (isNaN(dt.getTime())) return ctx.reply('❌ Data inválida.');
        adminStore.setConfigPath('loja.vencimentoBot', dt.getTime());
        adminStore.setConfigPath('_avisosEnviados', {});
        logar('admin', `Vencimento definido para ${dt.toLocaleString('pt-BR')}`);
        const { texto, kb } = menuVencimento();
        return ctx.reply(`✅ Vencimento definido!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- bkp_horario ----
      if (estado.acao === 'bkp_horario') {
        estadosAdminP6.delete(tgId);
        const m = txt.match(/^(\d{1,2}):(\d{2})$/);
        if (!m) return ctx.reply('❌ Formato inválido. Use `HH:MM`');
        const hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
        if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return ctx.reply('❌ Hora inválida.');
        const cfg = lerConfigBackupAgendado();
        cfg.horario = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        salvarConfigBackupAgendado(cfg);
        logar('admin', `Horário do backup agendado: ${cfg.horario}`);
        const { texto, kb } = menuBackupAgendado();
        return ctx.reply(`✅ Horário atualizado!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- bkp_dest ----
      if (estado.acao === 'bkp_dest') {
        estadosAdminP6.delete(tgId);
        const jid = txt.trim();
        if (!/@(newsletter|g\.us|s\.whatsapp\.net)$/.test(jid)) {
          return ctx.reply('❌ JID inválido. Use `@g.us`, `@newsletter` ou `@s.whatsapp.net`.');
        }
        const cfg = lerConfigBackupAgendado();
        cfg.destinoJid = jid;
        salvarConfigBackupAgendado(cfg);
        logar('admin', `Destino do backup agendado: ${jid}`);
        const { texto, kb } = menuBackupAgendado();
        return ctx.reply(`✅ Destino salvo!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      // ---- manut_msg ----
      if (estado.acao === 'manut_msg') {
        estadosAdminP6.delete(tgId);
        adminStore.setConfigPath('loja.mensagemManutencao', txt);
        logar('admin', `Mensagem de manutenção atualizada`);
        const cfg = adminStore.getConfig();
        const texto =
          `🛠️ *MANUTENÇÃO*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Status: *${cfg.loja.manutencao ? 'ATIVADA' : 'desativada'}*\n\n` +
          `📝 Mensagem atual:\n\`${cfg.loja.mensagemManutencao || '(vazia)'}\``;
        const kb = Markup.inlineKeyboard([
          [Markup.button.callback(cfg.loja.manutencao ? '🟢 Desativar' : '🔴 Ativar', 'p6:manut_toggle')],
          [Markup.button.callback('📝 Editar mensagem', 'p6:manut_msg')],
          [Markup.button.callback('⬅️ Painel 6', 'p6:home')],
        ]);
        return ctx.reply(`✅ Mensagem salva!\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      return next();
    } catch (e) {
      console.error('[PAINEL6] Erro texto:', e);
      estadosAdminP6.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar.');
    }
  });

  // ============================================================================
  // COMANDOS RÁPIDOS DO TELEGRAM
  // ============================================================================

  bot.command('ping', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    const inicio = Date.now();
    const msg = await ctx.reply('🏓 Calculando...');
    const ping = Date.now() - inicio;
    await ctx.telegram.editMessageText(
      ctx.chat.id,
      msg.message_id,
      undefined,
      `🏓 *Pong!*\n\n⏱️ Ping: ${ping}ms\n⏱️ Uptime: ${formatarUptime(process.uptime())}\n🧠 Memória: ${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)}MB`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('uptime', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    await ctx.reply(
      `⏱️ *UPTIME*\n\n• Sistema: ${formatarUptime(process.uptime())}\n• WhatsApp: ${sock()?.user ? '✅ Conectado' : '❌ Desconectado'}\n• Node: ${process.version}\n• Memória: ${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)}MB`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('logs', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    const { texto, kb } = menuLogs();
    await ctx.reply(texto, { parse_mode: 'Markdown', ...kb });
  });

  bot.command('reconectar', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    try {
      const s = sock();
      if (s?.end) await s.end(new Error('Reconnect manual'));
      logar('conexao', 'Reconexão manual via /reconectar');
      await ctx.reply('🔄 Reconectando...');
    } catch (e) {
      await ctx.reply(`❌ ${e.message}`);
    }
  });

  bot.command('logout', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    await ctx.reply(
      '🚪 Para confirmar o logout use o botão no Painel 6 ou envie /logout_confirmar',
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('logout_confirmar', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    try {
      const s = sock();
      if (s?.logout) await s.logout();
      else if (s?.end) await s.end(new Error('Logout manual'));
      logar('conexao', 'Logout manual via comando');
      await ctx.reply('🚪 Logout realizado. Use /pair para reconectar.');
    } catch (e) {
      await ctx.reply(`❌ ${e.message}`);
    }
  });

  bot.command('backupagora', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply('⛔');
    const res = await executarBackupAgendado(true);
    if (res.ok) await ctx.reply(`✅ Backup enviado (${res.arquivo})`);
    else await ctx.reply(`❌ ${res.erro}`);
  });

  logar('info', 'Painel 6 registrado');
  console.log('[PAINEL6] Handlers registrados.');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  registrar,
  iniciarRotinas,
  estadosAdminP6,
  logar,
  botVencido,
  diasParaVencer,
  textoVencimento,
  lerConfigBackupAgendado,
  executarBackupAgendado,
  formatarUptime,
  formatarHora,
};
