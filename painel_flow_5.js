// painel_flow_5.js
// ============================================================================
// PAINEL 5 — CANAIS, TRANSMISSÃO, NOTIFICAÇÕES FAKE, GIFT/PIX E AGENDAMENTO
// ============================================================================

const { Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');
const adminStore = require('./admin_store');

let flow2 = null, flow6 = null, flow3 = null;
try { flow2 = require('./membro_flow_2'); } catch (_) {}
try { flow3 = require('./membro_flow_3'); } catch (_) {}
try { flow6 = require('./membro_flow_6'); } catch (_) {}

let painel4 = null;
try { painel4 = require('./painel_flow_4'); } catch (_) {}

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const AGEND_FILE = path.join(AUTH_FOLDER, 'agendamentos.json');
const HIST_FILE   = path.join(AUTH_FOLDER, 'transmissoes_hist.json');

const estadosAdminP5 = new Map(); // telegramId -> { acao, ... }
const cacheP5 = new Map();        // telegramId -> { msg, tipo }

let H = null;
let schedulerInterval = null;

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

function lerJson(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { console.warn(`[P5] Erro lendo ${path.basename(file)}:`, e.message); }
  return fallback;
}

function salvarJson(file, obj) {
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  } catch (e) { console.warn(`[P5] Erro salvando ${path.basename(file)}:`, e.message); }
}

function render(tpl, vars = {}) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => {
    return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m;
  });
}

// ============================================================================
// PERSISTÊNCIA: AGENDAMENTOS E HISTÓRICO
// ============================================================================

function lerAgendamentos() {
  return lerJson(AGEND_FILE, []);
}

function salvarAgendamentos(list) {
  salvarJson(AGEND_FILE, list);
}

function lerHistorico() {
  return lerJson(HIST_FILE, []);
}

function adicionarHistorico(item) {
  const hist = lerHistorico();
  hist.unshift({ ...item, em: Date.now() });
  salvarJson(HIST_FILE, hist.slice(0, 100));
}

// ============================================================================
// HELPERS DE DESTINATÁRIOS
// ============================================================================

function listarDestinos(modo) {
  const uMap = usuariosMap();
  const destinos = [];
  for (const [key, u] of uMap.entries()) {
    if (!u) continue;
    const destino = u.chatJid || key;
    if (!destino) continue;

    if (modo === 'todos') {
      if (u.banned) continue;
    } else if (modo === 'nao_afiliados') {
      if (u.banned) continue;
      if (u.indicador) continue;
    } else if (modo === 'banidos') {
      if (!u.banned) continue;
    } else if (modo === 'verificados') {
      if (!u.verificado) continue;
    } else if (modo === 'nao_verificados') {
      if (u.verificado) continue;
    }
    destinos.push({ key, destino, nome: u.nome || '-', numero: u.numero || '-' });
  }
  return destinos;
}

function encontrarUsuarioKey(numeroOuTexto) {
  const limpo = String(numeroOuTexto || '').replace(/\D/g, '');
  const uMap = usuariosMap();
  const nMap = H?.getUsuariosPorNumero?.() || new Map();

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
// TRANSMISSÃO SEGURA (delay anti-spam)
// ============================================================================

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function transmitir(modo, texto, opts = {}) {
  const s = sock();
  if (!s?.user) return { ok: false, erro: 'WhatsApp não conectado.' };

  const destinos = listarDestinos(modo);
  if (!destinos.length) return { ok: false, erro: 'Nenhum destinatário encontrado.' };

  const delayMs = opts.delayMs || 1200;
  let enviados = 0, falhas = 0;

  for (const d of destinos) {
    try {
      if (opts.imagem) {
        await s.sendMessage(d.destino, {
          image: { url: opts.imagem },
          caption: texto || undefined,
          mimetype: 'image/jpeg',
        });
      } else if (opts.botao) {
        const params = JSON.stringify({
          display_text: opts.botao.texto || '🔗 Abrir',
          url: opts.botao.url,
          merchant_url: opts.botao.url,
        });
        await s.sendMessage(d.destino, {
          interactive: {
            body: texto,
            footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
            nativeFlow: {
              buttons: [
                {
                  type: 'cta_url',
                  name: 'cta_url',
                  text: opts.botao.texto || '🔗 Abrir',
                  url: opts.botao.url,
                  buttonParamsJson: params,
                  paramsJson: params,
                },
              ],
            },
          },
        });
      } else {
        await s.sendMessage(d.destino, { text: texto });
      }
      enviados++;
    } catch (_) {
      falhas++;
    }
    await sleep(delayMs);
  }

  adicionarHistorico({
    tipo: 'transmissao',
    modo,
    total: destinos.length,
    enviados,
    falhas,
    preview: String(texto || '').slice(0, 80),
  });

  return { ok: true, enviados, falhas, total: destinos.length };
}

// ============================================================================
// NOTIFICAÇÕES FAKE (venda / PIX)
// ============================================================================

async function publicarNoCanal(texto) {
  const s = sock();
  if (!s?.user) return { ok: false, erro: 'WhatsApp não conectado.' };

  const cfg = adminStore.getConfig();
  const jid = cfg?.notificacoes?.canalNotificacoes;
  if (!jid) return { ok: false, erro: 'Canal de notificações não configurado.' };

  try {
    await s.sendMessage(jid, { text: texto });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

function montarFakeVenda() {
  const cfg = adminStore.getConfig();
  const tpl =
    painel4?.getMsg?.('fake_venda_template') ||
    cfg?.mensagens?.fake_venda ||
    '🛒 *NOVA VENDA!*\n\n📦 {produto}\n💰 R$ {valor}\n✅ Entrega automática!';

  const produtos = (flow3?.PREMIUM_CONFIG?.PRODUTOS || []).filter(p => p.estoque > 0);
  const prod = produtos.length
    ? produtos[Math.floor(Math.random() * produtos.length)]
    : { nome: 'NETFLIX PREMIUM', preco: 1500 };

  return render(tpl, {
    produto: prod.nome,
    valor: money(prod.preco),
  });
}

function montarFakePix() {
  const cfg = adminStore.getConfig();
  const tpl =
    painel4?.getMsg?.('fake_pix_template') ||
    cfg?.mensagens?.fake_pix ||
    '💸 *PIX RECEBIDO!*\n\n💰 R$ {valor}\n⚡ Saldo creditado automaticamente!';

  const valores = cfg?.pix?.valoresMenu || [500, 1000, 2000, 5000];
  const valor = valores[Math.floor(Math.random() * valores.length)];

  return render(tpl, { valor: money(valor) });
}

// ============================================================================
// ALERTA DE ABASTECIMENTO PARA CLIENTES
// ============================================================================

async function alertarClientesAbastecimento(produto, valorCentavos) {
  const s = sock();
  if (!s?.user) return { ok: false, erro: 'WhatsApp não conectado.' };

  const estadoAvisos = flow6?.avisosEstoqueEstado;
  if (!estadoAvisos || typeof estadoAvisos.entries !== 'function') {
    return { ok: false, erro: 'Estado de avisos indisponível.' };
  }

  const uMap = usuariosMap();
  let enviados = 0, falhas = 0;

  for (const [userJid, estado] of estadoAvisos.entries()) {
    if (!estado?.produtosAtivos?.includes(produto.id)) continue;
    const u = uMap.get(userJid);
    if (!u || u.banned) continue;

    const destino = u.chatJid || userJid;
    try {
      await s.sendMessage(destino, {
        interactive: {
          body:
            `📦 *PRODUTO DE VOLTA AO ESTOQUE!*\n\n` +
            `✅ *${produto.nome}* está disponível novamente.\n` +
            `💰 Valor: R$ ${money(produto.preco)}\n` +
            `📦 Estoque: ${produto.estoque}`,
          footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
          nativeFlow: {
            buttons: [
              {
                type: 'quick_reply',
                name: 'quick_reply',
                text: '🛒 Comprar Agora',
                id: `premium_prod_${produto.id}`,
                buttonParamsJson: JSON.stringify({
                  display_text: '🛒 Comprar Agora',
                  id: `premium_prod_${produto.id}`,
                }),
                paramsJson: JSON.stringify({
                  display_text: '🛒 Comprar Agora',
                  id: `premium_prod_${produto.id}`,
                }),
              },
            ],
          },
        },
      });
      enviados++;
    } catch (_) {
      falhas++;
    }
    await sleep(1000);
  }

  if (enviados > 0) {
    adicionarHistorico({
      tipo: 'alerta_abastecimento',
      produto: produto.nome,
      enviados,
      falhas,
    });
  }

  return { ok: true, enviados, falhas };
}

// ============================================================================
// GIFT / PIX DIRETO NO PRIVADO DO CLIENTE
// ============================================================================

async function enviarGiftPrivado(numeroOuTexto, valorCentavos, mensagemPersonalizada) {
  const s = sock();
  if (!s?.user) return { ok: false, erro: 'WhatsApp não conectado.' };

  const key = encontrarUsuarioKey(numeroOuTexto);
  if (!key) return { ok: false, erro: 'Usuário não encontrado.' };

  const u = usuariosMap().get(key);
  if (!u) return { ok: false, erro: 'Usuário não encontrado.' };

  const anterior = u.saldo || 0;
  u.saldo = anterior + valorCentavos;
  salvarUsuarios();

  const destino = u.chatJid || key;
  const texto =
    mensagemPersonalizada ||
    `🎁 *VOCÊ RECEBEU UM PRESENTE!*\n\n` +
    `💰 Valor: R$ ${money(valorCentavos)}\n` +
    `👛 Saldo anterior: R$ ${money(anterior)}\n` +
    `💳 Saldo atual: R$ ${money(u.saldo)}\n\n` +
    `Aproveite seus serviços na ${adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE'}!`;

  try {
    await s.sendMessage(destino, { text: texto });
    adicionarHistorico({
      tipo: 'gift',
      destino: u.numero || u.nome,
      valor: valorCentavos,
    });
    return { ok: true, saldo: u.saldo };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

// ============================================================================
// AGENDAMENTO DE MENSAGENS
// ============================================================================

function parseQuando(txt) {
  // Formatos aceitos:
  // - "10m"        -> daqui a 10 minutos
  // - "2h"         -> daqui a 2 horas
  // - "1d"         -> daqui a 1 dia
  // - "DD/MM HH:MM"-> data específica (ano atual)
  // - "DD/MM/YYYY HH:MM"
  const s = String(txt || '').trim().toLowerCase();

  const rel = s.match(/^(\d+)\s*(m|min|minuto|minutos|h|hora|horas|d|dia|dias)$/);
  if (rel) {
    const n = parseInt(rel[1], 10);
    const u = rel[2];
    const ms =
      u.startsWith('m') ? n * 60 * 1000 :
      u.startsWith('h') ? n * 60 * 60 * 1000 :
      u.startsWith('d') ? n * 24 * 60 * 60 * 1000 : 0;
    return Date.now() + ms;
  }

  const abs = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})$/);
  if (abs) {
    const dd = parseInt(abs[1], 10);
    const mm = parseInt(abs[2], 10);
    const aa = abs[3] ? parseInt(abs[3], 10) : new Date().getFullYear();
    const hh = parseInt(abs[4], 10);
    const mi = parseInt(abs[5], 10);
    const ano = aa < 100 ? 2000 + aa : aa;
    const d = new Date(ano, mm - 1, dd, hh, mi, 0);
    return d.getTime();
  }

  return null;
}

function formatarQuando(ts) {
  try {
    return new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  } catch (_) { return String(ts); }
}

function agendarMensagem({ quando, modo, texto, opts }) {
  const lista = lerAgendamentos();
  const id = `ag_${Date.now()}_${Math.floor(Math.random() * 999)}`;
  const item = {
    id,
    quando,
    modo,
    texto,
    opts: opts || {},
    criadoEm: Date.now(),
    status: 'pendente',
  };
  lista.push(item);
  salvarAgendamentos(lista);
  return item;
}

function cancelarAgendamento(id) {
  const lista = lerAgendamentos();
  const idx = lista.findIndex(a => a.id === id);
  if (idx < 0) return false;
  lista.splice(idx, 1);
  salvarAgendamentos(lista);
  return true;
}

async function executarAgendamentosPendentes() {
  const agora = Date.now();
  const lista = lerAgendamentos();
  let executou = 0;

  for (const ag of lista) {
    if (ag.status !== 'pendente') continue;
    if (ag.quando > agora) continue;

    try {
      const res = await transmitir(ag.modo, ag.texto, ag.opts || {});
      ag.status = res.ok ? 'enviado' : 'erro';
      ag.executadoEm = Date.now();
      ag.resultado = res.ok ? `ok (${res.enviados}/${res.total})` : (res.erro || 'erro');
      executou++;
    } catch (e) {
      ag.status = 'erro';
      ag.resultado = e.message;
    }
  }

  if (executou) salvarAgendamentos(lista);
  return executou;
}

function iniciarScheduler() {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(async () => {
    try {
      const n = await executarAgendamentosPendentes();
      if (n > 0) console.log(`[P5] ${n} agendamento(s) executado(s).`);
    } catch (e) {
      console.error('[P5] Erro scheduler:', e.message);
    }
  }, 30 * 1000);
  console.log('[P5] Scheduler de agendamentos iniciado (30s).');
}

// ============================================================================
// MENUS
// ============================================================================

function menuP5() {
  const cfg = adminStore.getConfig();
  const canal = cfg?.notificacoes?.canalNotificacoes || '(não configurado)';
  const ags = lerAgendamentos().filter(a => a.status === 'pendente');
  const hist = lerHistorico().slice(0, 1)[0];

  const texto =
    `📢 *PAINEL 5 — CANAIS, TRANSMISSÃO & NOTIFICAÇÕES*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📡 Canal de notificações: \`${canal}\`\n` +
    `📅 Agendamentos pendentes: *${ags.length}*\n` +
    (hist ? `📜 Última ação: *${hist.tipo}*${hist.enviados !== undefined ? ` (${hist.enviados})` : ''}\n` : '') +
    `\nEscolha uma opção:`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('📤 Transmissão em massa', 'p5:trans')],
    [Markup.button.callback('🎭 Notificação fake (Venda / PIX)', 'p5:fake')],
    [Markup.button.callback('🔔 Alertar clientes (abastecimento)', 'p5:alertar')],
    [Markup.button.callback('🎁 Enviar Gift/PIX no privado', 'p5:gift')],
    [Markup.button.callback('📅 Agendamentos', 'p5:agend')],
    [Markup.button.callback('🖼️ Imagem + Botão avulso', 'p5:imgbtn')],
    [Markup.button.callback('🎠 Enviar Carrossel', 'p5:carrossel')],
    [Markup.button.callback('📡 Configurar canal notificações', 'p5:canal_set')],
    [Markup.button.callback('📜 Histórico', 'p5:hist')],
    [Markup.button.callback('⬅️ Menu Admin', 'admin:home')],
  ]);

  return { texto, kb };
}

function menuTransmissao() {
  const texto =
    `📤 *TRANSMISSÃO EM MASSA*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Escolha o público que deseja atingir. Depois você digita a mensagem ` +
    `(pode ter imagem ou botão na etapa seguinte).\n\n` +
    `⚠️ Será usado delay de 1,2s entre envios para evitar bloqueio.`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('👥 Todos os ativos', 'p5:t_go:todos')],
    [Markup.button.callback('🚫 Somente não-afiliados', 'p5:t_go:nao_afiliados')],
    [Markup.button.callback('✅ Somente verificados', 'p5:t_go:verificados')],
    [Markup.button.callback('⏳ Somente não-verificados', 'p5:t_go:nao_verificados')],
    [Markup.button.callback('🛑 Somente banidos', 'p5:t_go:banidos')],
    [Markup.button.callback('👤 Número específico', 'p5:t_go:numero')],
    [Markup.button.callback('⬅️ Painel 5', 'p5:home')],
  ]);

  return { texto, kb };
}

function menuFake() {
  const cfg = adminStore.getConfig();
  const canal = cfg?.notificacoes?.canalNotificacoes || '(não configurado)';
  const texto =
    `🎭 *NOTIFICAÇÕES FAKE*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Canal destino: \`${canal}\`\n\n` +
    `Escolha o tipo de notificação para publicar:`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('🛒 Fake Venda', 'p5:fake_venda')],
    [Markup.button.callback('💸 Fake PIX', 'p5:fake_pix')],
    [Markup.button.callback('🎲 Sequência aleatória (3)', 'p5:fake_seq')],
    [Markup.button.callback('📡 Configurar canal', 'p5:canal_set')],
    [Markup.button.callback('⬅️ Painel 5', 'p5:home')],
  ]);

  return { texto, kb };
}

function menuAlertar() {
  const prods = flow3?.PREMIUM_CONFIG?.PRODUTOS || [];
  if (!prods.length) {
    return {
      texto: '⚠️ Nenhum produto cadastrado.',
      kb: Markup.inlineKeyboard([[Markup.button.callback('⬅️ Painel 5', 'p5:home')]]),
    };
  }
  const texto =
    `🔔 *ALERTAR CLIENTES*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Escolha o produto abastecido. Todos os clientes que ativaram ` +
    `aviso para este produto serão notificados automaticamente.`;

  const linhas = prods.map((p, i) => [
    Markup.button.callback(`📦 ${p.nome} • Est: ${p.estoque}`, `p5:alertar_go:${p.id}`),
  ]);
  linhas.push([Markup.button.callback('⬅️ Painel 5', 'p5:home')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

function menuGift() {
  const texto =
    `🎁 *ENVIAR GIFT / PIX NO PRIVADO*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Vai adicionar saldo e notificar o cliente no WhatsApp com ` +
    `a mensagem de presente.\n\n` +
    `Escolha uma opção:`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('👤 Número específico', 'p5:gift_num')],
    [Markup.button.callback('🎁 Todos os ativos (mesmo valor)', 'p5:gift_todos')],
    [Markup.button.callback('⬅️ Painel 5', 'p5:home')],
  ]);

  return { texto, kb };
}

function menuAgendamentos() {
  const lista = lerAgendamentos();
  const pendentes = lista.filter(a => a.status === 'pendente');
  const enviados = lista.filter(a => a.status === 'enviado').slice(-5);

  let texto =
    `📅 *AGENDAMENTOS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Pendentes: *${pendentes.length}*\n\n`;

  if (pendentes.length) {
    texto += `*Próximos:*\n`;
    pendentes.slice(0, 5).forEach(a => {
      texto += `• \`${a.id}\`\n  🕒 ${formatarQuando(a.quando)}\n  👥 ${a.modo}\n  📝 ${String(a.texto || '').slice(0, 40)}...\n\n`;
    });
  }

  if (enviados.length) {
    texto += `\n*Últimos enviados:*\n`;
    enviados.forEach(a => {
      texto += `• \`${a.id}\` — ${a.resultado || 'ok'} — ${formatarQuando(a.quando)}\n`;
    });
  }

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Novo agendamento', 'p5:agend_new')],
    [Markup.button.callback('📜 Histórico de transmissões', 'p5:hist')],
    [Markup.button.callback('⬅️ Painel 5', 'p5:home')],
  ]);

  return { texto, kb };
}

function menuHist() {
  const hist = lerHistorico().slice(0, 15);
  if (!hist.length) {
    return {
      texto: '📜 *HISTÓRICO*\n\nNenhuma ação registrada ainda.',
      kb: Markup.inlineKeyboard([[Markup.button.callback('⬅️ Painel 5', 'p5:home')]]),
    };
  }

  const linhas = hist.map(h => {
    const dt = new Date(h.em).toLocaleString('pt-BR');
    if (h.tipo === 'transmissao') {
      return `📤 ${dt}\n👥 ${h.modo}: ${h.enviados}/${h.total} ok (falhas: ${h.falhas})`;
    }
    if (h.tipo === 'gift') {
      return `🎁 ${dt}\n👤 ${h.destino} — R$ ${money(h.valor)}`;
    }
    if (h.tipo === 'alerta_abastecimento') {
      return `🔔 ${dt}\n📦 ${h.produto}: ${h.enviados} enviados`;
    }
    return `${h.tipo} — ${dt}`;
  });

  return {
    texto: `📜 *HISTÓRICO (últimas 15)*\n━━━━━━━━━━━━━━━━━━━━\n\n${linhas.join('\n\n')}`,
    kb: Markup.inlineKeyboard([[Markup.button.callback('⬅️ Painel 5', 'p5:home')]]),
  };
}

// ============================================================================
// MOSTRAR / RESPOSTAS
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
  bot.action('p5:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuP5();
    await mostrar(ctx, texto, kb);
  });

  // ---------- TRANSMISSÃO ----------
  bot.action('p5:trans', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuTransmissao();
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p5:t_go:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const modo = ctx.match[1];
    const tgId = String(ctx.from.id);

    if (modo === 'numero') {
      estadosAdminP5.set(tgId, { acao: 't_num' });
      return ctx.reply('👤 *Número específico*\n\nEnvie o número com DDI (ex: 554499564227):', { parse_mode: 'Markdown' });
    }

    const destinos = listarDestinos(modo);
    estadosAdminP5.set(tgId, { acao: 't_msg', modo, destinosCount: destinos.length });

    await ctx.reply(
      `📤 *Transmissão para ${modo}* (${destinos.length} destinatários)\n\n` +
      `Envie a mensagem agora.\n\n` +
      `Você pode usar:\n` +
      `• Texto puro\n` +
      `• "TEXTO | https://link" para incluir botão de URL\n` +
      `• "TEXTO | URL_IMAGEM | https://link" para incluir imagem + botão\n\n` +
      `Digite /cancelar para abortar.`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- FAKE ----------
  bot.action('p5:fake', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuFake();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p5:fake_venda', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('📤 Publicando...');
    const msg = montarFakeVenda();
    const res = await publicarNoCanal(msg);
    if (res.ok) {
      adicionarHistorico({ tipo: 'fake_venda' });
      await ctx.reply('✅ Fake Venda publicada no canal!');
    } else {
      await ctx.reply(`❌ ${res.erro}`);
    }
  });

  bot.action('p5:fake_pix', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('📤 Publicando...');
    const msg = montarFakePix();
    const res = await publicarNoCanal(msg);
    if (res.ok) {
      adicionarHistorico({ tipo: 'fake_pix' });
      await ctx.reply('✅ Fake PIX publicada no canal!');
    } else {
      await ctx.reply(`❌ ${res.erro}`);
    }
  });

  bot.action('p5:fake_seq', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('📤 Publicando 3...');
    let ok = 0;
    for (let i = 0; i < 3; i++) {
      const msg = i % 2 === 0 ? montarFakeVenda() : montarFakePix();
      const res = await publicarNoCanal(msg);
      if (res.ok) ok++;
      await sleep(2500);
    }
    await ctx.reply(`✅ ${ok}/3 publicadas no canal!`);
  });

  // ---------- ALERTAR CLIENTES ----------
  bot.action('p5:alertar', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuAlertar();
    await mostrar(ctx, texto, kb);
  });

  bot.action(/^p5:alertar_go:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔔 Enviando alertas...');
    const produtoId = ctx.match[1];
    const prod = flow3?.PREMIUM_CONFIG?.PRODUTOS?.find(p => p.id === produtoId);
    if (!prod) return ctx.reply('Produto não encontrado.');

    const res = await alertarClientesAbastecimento(prod, prod.preco);
    if (res.ok) {
      await ctx.reply(`✅ Alertas enviados!\n\nEnviados: ${res.enviados}\nFalhas: ${res.falhas}`);
    } else {
      await ctx.reply(`❌ ${res.erro}`);
    }
  });

  // ---------- GIFT ----------
  bot.action('p5:gift', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuGift();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p5:gift_num', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP5.set(String(ctx.from.id), { acao: 'gift_num' });
    await ctx.reply('🎁 *Enviar Gift*\n\nEnvie o número do destinatário (com DDI, ex: 554499564227):', { parse_mode: 'Markdown' });
  });

  bot.action('p5:gift_todos', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP5.set(String(ctx.from.id), { acao: 'gift_todos_val' });
    await ctx.reply('🎁 *Gift para todos os ativos*\n\nEnvie o valor por pessoa em reais (ex: 2,00):', { parse_mode: 'Markdown' });
  });

  // ---------- AGENDAMENTOS ----------
  bot.action('p5:agend', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuAgendamentos();
    await mostrar(ctx, texto, kb);
  });

  bot.action('p5:agend_new', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('👥 Todos os ativos', 'p5:ag_modo:todos')],
      [Markup.button.callback('🚫 Não-afiliados', 'p5:ag_modo:nao_afiliados')],
      [Markup.button.callback('⬅️ Voltar', 'p5:agend')],
    ]);
    await ctx.reply(
      `📅 *Novo Agendamento*\n\nEscolha o público:`,
      { parse_mode: 'Markdown', ...kb }
    );
  });

  bot.action(/^p5:ag_modo:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const modo = ctx.match[1];
    estadosAdminP5.set(String(ctx.from.id), { acao: 'ag_quando', modo });
    await ctx.reply(
      `📅 *Novo Agendamento (${modo})*\n\nEnvie *quando* enviar e o *texto*, no formato:\n` +
      `\`quando | mensagem\`\n\n` +
      `Formatos aceitos para "quando":\n` +
      `• \`10m\` (daqui a 10 min)\n` +
      `• \`2h\` (2 horas)\n` +
      `• \`1d\` (1 dia)\n` +
      `• \`25/12 09:30\` (data específica)\n\n` +
      `Exemplo: \`2h | 🎁 Promoção relâmpago! Use cupom: DOGUINHA10\``,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- IMAGEM + BOTÃO AVULSO ----------
  bot.action('p5:imgbtn', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP5.set(String(ctx.from.id), { acao: 'imgbtn' });
    await ctx.reply(
      `🖼️ *Imagem + Botão avulso*\n\nEnvie no formato:\n` +
      `\`TEXTO | URL_IMAGEM | URL_BOTÃO | TEXTO_BOTÃO\`\n\n` +
      `Exemplo:\n` +
      `\`🔥 Netflix 4K por apenas R$ 15! | https://i.imgur.com/abc.png | https://wa.me/5544... | Comprar\`\n\n` +
      `Depois você escolhe para quem enviar.`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- CARROSSEL ----------
  bot.action('p5:carrossel', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    await ctx.reply('🎠 Use o Painel 2 → Carrossel / Deep Link para gerenciar e enviar carrosséis completos.');
  });

  // ---------- CANAL DE NOTIFICAÇÕES ----------
  bot.action('p5:canal_set', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    estadosAdminP5.set(String(ctx.from.id), { acao: 'canal_jid' });
    await ctx.reply(
      `📡 *Configurar canal de notificações*\n\nEnvie o JID do canal/grupo (ex: \`1203630...@newsletter\` ou \`1203630...@g.us\`).\n\n` +
      `Você pode obter usando /links ou enviando /listchannels.`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- HISTÓRICO ----------
  bot.action('p5:hist', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const { texto, kb } = menuHist();
    await mostrar(ctx, texto, kb);
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO DO PAINEL 5
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP5.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt === '/cancelar' || txt.startsWith('/')) {
      estadosAdminP5.delete(tgId);
      return ctx.reply('❌ Operação cancelada.');
    }

    try {
      // ---------- TRANSMISSÃO: NÚMERO ESPECÍFICO ----------
      if (estado.acao === 't_num') {
        const num = txt.replace(/\D/g, '');
        if (num.length < 10) return ctx.reply('❌ Número inválido.');
        estadosAdminP5.set(tgId, { acao: 't_msg_num', numero: num });
        return ctx.reply(
          `📤 *Transmissão para ${num}*\n\nEnvie a mensagem agora.\n\n` +
          `Formatos:\n` +
          `• Texto puro\n` +
          `• "TEXTO | https://link" (botão de URL)\n` +
          `• "TEXTO | URL_IMG | https://link" (imagem + botão)`,
          { parse_mode: 'Markdown' }
        );
      }

      // ---------- TRANSMISSÃO: MENSAGEM ----------
      if (estado.acao === 't_msg' || estado.acao === 't_msg_num') {
        const partes = txt.split('|').map(p => p.trim());
        const texto = partes[0] || '';
        let opts = {};

        if (partes.length === 2) {
          if (/^https?:\/\//.test(partes[1])) opts.botao = { texto: '🔗 Abrir', url: partes[1] };
        } else if (partes.length >= 3) {
          if (/^https?:\/\//.test(partes[1]) && /^https?:\/\//.test(partes[2])) {
            opts.imagem = partes[1];
            opts.botao = { texto: '🔗 Abrir', url: partes[2] };
          } else if (/^https?:\/\//.test(partes[2])) {
            opts.botao = { texto: partes[1] || '🔗 Abrir', url: partes[2] };
          }
        }

        estadosAdminP5.delete(tgId);

        if (estado.acao === 't_msg_num') {
          const s = sock();
          if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
          const jid = `${estado.numero}@s.whatsapp.net`;
          try {
            if (opts.imagem && opts.botao) {
              const params = JSON.stringify({
                display_text: opts.botao.texto,
                url: opts.botao.url,
                merchant_url: opts.botao.url,
              });
              await s.sendMessage(jid, {
                image: { url: opts.imagem },
                caption: texto,
                mimetype: 'image/jpeg',
                templateButtons: [
                  { index: 1, nativeFlowInfo: { name: 'cta_url', paramsJson: params } },
                ],
              });
            } else if (opts.botao) {
              const params = JSON.stringify({
                display_text: opts.botao.texto,
                url: opts.botao.url,
                merchant_url: opts.botao.url,
              });
              await s.sendMessage(jid, {
                interactive: {
                  body: texto,
                  footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
                  nativeFlow: {
                    buttons: [
                      {
                        type: 'cta_url',
                        name: 'cta_url',
                        text: opts.botao.texto,
                        url: opts.botao.url,
                        buttonParamsJson: params,
                        paramsJson: params,
                      },
                    ],
                  },
                },
              });
            } else {
              await s.sendMessage(jid, { text: texto });
            }
            adicionarHistorico({ tipo: 'transmissao', modo: 'numero', total: 1, enviados: 1, falhas: 0, preview: texto.slice(0, 60) });
            return ctx.reply(`✅ Mensagem enviada para ${estado.numero}!`);
          } catch (e) {
            return ctx.reply(`❌ Erro: ${e.message}`);
          }
        } else {
          // transmissão em massa
          const res = await transmitir(estado.modo, texto, opts);
          if (!res.ok) return ctx.reply(`❌ ${res.erro}`);
          return ctx.reply(
            `✅ *Transmissão concluída!*\n\n👥 Público: *${estado.modo}*\n📨 Total: ${res.total}\n✅ Enviados: ${res.enviados}\n❌ Falhas: ${res.falhas}`
          );
        }
      }

      // ---------- GIFT NÚMERO ----------
      if (estado.acao === 'gift_num') {
        const key = encontrarUsuarioKey(txt);
        if (!key) return ctx.reply('❌ Usuário não encontrado. Envie outro número:');
        estadosAdminP5.set(tgId, { acao: 'gift_val', userKey: key });
        return ctx.reply(`🎁 *Gift para:* ${usuariosMap().get(key)?.nome || key}\n\nEnvie o valor em reais (ex: 5,00):`, { parse_mode: 'Markdown' });
      }

      // ---------- GIFT VALOR (número específico) ----------
      if (estado.acao === 'gift_val') {
        const valor = Math.round(parseFloat(txt.replace(',', '.')) * 100);
        if (isNaN(valor) || valor <= 0) return ctx.reply('❌ Valor inválido. Envie novamente:');
        estadosAdminP5.set(tgId, { acao: 'gift_msg', userKey: estado.userKey, valor });
        return ctx.reply(
          `🎁 *Mensagem personalizada*\n\nEnvie a mensagem que o cliente vai receber junto com o gift, ` +
          `ou envie \`-\` para usar a mensagem padrão:`,
          { parse_mode: 'Markdown' }
        );
      }

      // ---------- GIFT MENSAGEM ----------
      if (estado.acao === 'gift_msg') {
        const msg = txt === '-' ? null : txt;
        estadosAdminP5.delete(tgId);
        const u = usuariosMap().get(estado.userKey);
        if (!u) return ctx.reply('❌ Usuário não encontrado.');

        const res = await enviarGiftPrivado(u.numero || u.chatJid || estado.userKey, estado.valor, msg);
        if (res.ok) {
          return ctx.reply(`✅ Gift enviado!\n\n👤 ${u.nome || '-'}\n💰 R$ ${money(estado.valor)}\n💳 Novo saldo: R$ ${money(res.saldo)}`);
        }
        return ctx.reply(`❌ ${res.erro}`);
      }

      // ---------- GIFT TODOS (valor) ----------
      if (estado.acao === 'gift_todos_val') {
        const valor = Math.round(parseFloat(txt.replace(',', '.')) * 100);
        if (isNaN(valor) || valor <= 0) return ctx.reply('❌ Valor inválido.');
        estadosAdminP5.delete(tgId);

        const destinos = listarDestinos('todos');
        const s = sock();
        if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');

        let enviados = 0, falhas = 0;
        for (const d of destinos) {
          const u = usuariosMap().get(d.key);
          if (!u) continue;
          u.saldo = (u.saldo || 0) + valor;
          salvarUsuarios();
          try {
            await s.sendMessage(d.destino, {
              text:
                `🎁 *VOCÊ RECEBEU UM PRESENTE!*\n\n` +
                `💰 Valor: R$ ${money(valor)}\n` +
                `💳 Saldo atual: R$ ${money(u.saldo)}\n\n` +
                `Aproveite na ${adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE'}!`,
            });
            enviados++;
          } catch (_) { falhas++; }
          await sleep(1000);
        }
        adicionarHistorico({ tipo: 'gift', destino: 'TODOS', valor, enviados });
        return ctx.reply(`✅ *Gift em massa concluído!*\n\n✅ Enviados: ${enviados}\n❌ Falhas: ${falhas}`);
      }

      // ---------- AGENDAMENTO: QUANDO + TEXTO ----------
      if (estado.acao === 'ag_quando') {
        const partes = txt.split('|').map(p => p.trim());
        if (partes.length < 2) return ctx.reply('❌ Formato inválido. Use: `quando | mensagem`');
        const quando = parseQuando(partes[0]);
        if (!quando) return ctx.reply('❌ Data/hora inválida. Use `10m`, `2h`, `1d` ou `25/12 09:30`.');
        if (quando <= Date.now()) return ctx.reply('❌ A data precisa estar no futuro.');
        const mensagem = partes.slice(1).join(' | ');

        const ag = agendarMensagem({ quando, modo: estado.modo, texto: mensagem, opts: {} });
        estadosAdminP5.delete(tgId);
        return ctx.reply(
          `✅ *Agendamento criado!*\n\n🆔 \`${ag.id}\`\n🕒 ${formatarQuando(quando)}\n👥 ${estado.modo}\n📝 ${mensagem.slice(0, 60)}...`,
          { parse_mode: 'Markdown' }
        );
      }

      // ---------- IMAGEM + BOTÃO AVULSO ----------
      if (estado.acao === 'imgbtn') {
        const partes = txt.split('|').map(p => p.trim());
        if (partes.length < 3) return ctx.reply('❌ Use: `TEXTO | URL_IMAGEM | URL_BOTÃO | TEXTO_BOTÃO`');

        const card = {
          texto: partes[0] || '',
          imagem: partes[1] || '',
          link: partes[2] || '',
          botaoTexto: partes[3] || '🔗 Abrir',
        };
        if (!/^https?:\/\//.test(card.link)) return ctx.reply('❌ URL do botão inválida.');

        cacheP5.set(tgId, { card });
        estadosAdminP5.delete(tgId);

        const kb = Markup.inlineKeyboard([
          [Markup.button.callback('👥 Todos os ativos', 'p5:img_go:todos')],
          [Markup.button.callback('🚫 Não-afiliados', 'p5:img_go:nao_afiliados')],
          [Markup.button.callback('👤 Número específico', 'p5:img_go:numero')],
          [Markup.button.callback('👁️ Só pra mim (teste)', 'p5:img_go:me')],
        ]);
        return ctx.reply('🖼️ Para quem enviar?', { parse_mode: 'Markdown', ...kb });
      }

      // ---------- IMAGEM + BOTÃO: NÚMERO ESPECÍFICO ----------
      if (estado.acao === 'img_num') {
        const num = txt.replace(/\D/g, '');
        const card = cacheP5.get(tgId)?.card;
        if (!card) return ctx.reply('❌ Card não encontrado.');
        estadosAdminP5.delete(tgId);
        return enviarCardAvulso(ctx, `${num}@s.whatsapp.net`, card);
      }

      // ---------- CANAL JID ----------
      if (estado.acao === 'canal_jid') {
        estadosAdminP5.delete(tgId);
        const jid = txt.trim();
        if (!/@(newsletter|g\.us)$/.test(jid)) {
          return ctx.reply('❌ JID inválido. Deve terminar com @newsletter ou @g.us.');
        }
        adminStore.setConfigPath('notificacoes.canalNotificacoes', jid);
        const { texto, kb } = menuP5();
        return ctx.reply(`✅ Canal de notificações salvo!\n\`${jid}\`\n\n${texto}`, { parse_mode: 'Markdown', ...kb });
      }

      return next();
    } catch (e) {
      console.error('[PAINEL5] Erro texto:', e);
      estadosAdminP5.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar.');
    }
  });

  // ---------- ENVIO DE IMAGEM + BOTÃO (callbacks) ----------
  async function enviarCardAvulso(ctx, jid, card) {
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    const params = JSON.stringify({
      display_text: card.botaoTexto || '🔗 Abrir',
      url: card.link,
      merchant_url: card.link,
    });

    try {
      if (card.imagem) {
        await s.sendMessage(jid, {
          image: { url: card.imagem },
          caption: card.texto || '',
          mimetype: 'image/jpeg',
          templateButtons: [
            { index: 1, nativeFlowInfo: { name: 'cta_url', paramsJson: params } },
          ],
        });
      } else {
        await s.sendMessage(jid, {
          interactive: {
            body: card.texto || '',
            footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
            nativeFlow: {
              buttons: [
                {
                  type: 'cta_url',
                  name: 'cta_url',
                  text: card.botaoTexto || '🔗 Abrir',
                  url: card.link,
                  buttonParamsJson: params,
                  paramsJson: params,
                },
              ],
            },
          },
        });
      }
      await ctx.reply(`✅ Enviado para ${jid}!`);
    } catch (e) {
      await ctx.reply(`❌ Erro: ${e.message}`);
    }
  }

  bot.action(/^p5:img_go:(todos|nao_afiliados|numero|me)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    const modo = ctx.match[1];
    const tgId = String(ctx.from.id);
    const card = cacheP5.get(tgId)?.card;
    if (!card) return ctx.answerCbQuery('Card não encontrado');

    if (modo === 'numero') {
      estadosAdminP5.set(tgId, { acao: 'img_num' });
      await ctx.answerCbQuery();
      return ctx.reply('👤 Envie o número (DDI + DDD, ex: 554499564227):');
    }

    if (modo === 'me') {
      await ctx.answerCbQuery();
      const jidDono = H?.OWNER_WHATSAPP_NUMBER
        ? `${String(H.OWNER_WHATSAPP_NUMBER).replace(/\D/g, '')}@s.whatsapp.net`
        : null;
      if (!jidDono) return ctx.reply('❌ OWNER_WHATSAPP_NUMBER não configurado.');
      return enviarCardAvulso(ctx, jidDono, card);
    }

    await ctx.answerCbQuery('📤 Enviando...');
    const destinos = listarDestinos(modo);
    const s = sock();
    if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
    if (!destinos.length) return ctx.reply('⚠️ Nenhum destinatário.');

    const params = JSON.stringify({
      display_text: card.botaoTexto || '🔗 Abrir',
      url: card.link,
      merchant_url: card.link,
    });

    let enviados = 0, falhas = 0;
    for (const d of destinos) {
      try {
        if (card.imagem) {
          await s.sendMessage(d.destino, {
            image: { url: card.imagem },
            caption: card.texto || '',
            mimetype: 'image/jpeg',
            templateButtons: [
              { index: 1, nativeFlowInfo: { name: 'cta_url', paramsJson: params } },
            ],
          });
        } else {
          await s.sendMessage(d.destino, {
            interactive: {
              body: card.texto || '',
              footer: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
              nativeFlow: {
                buttons: [
                  {
                    type: 'cta_url',
                    name: 'cta_url',
                    text: card.botaoTexto || '🔗 Abrir',
                    url: card.link,
                    buttonParamsJson: params,
                    paramsJson: params,
                  },
                ],
              },
            },
          });
        }
        enviados++;
      } catch (_) { falhas++; }
      await sleep(1200);
    }

    adicionarHistorico({
      tipo: 'transmissao',
      modo: `img_${modo}`,
      total: destinos.length,
      enviados,
      falhas,
      preview: card.texto.slice(0, 60),
    });

    await ctx.reply(`✅ *Envio concluído!*\n\n✅ Enviados: ${enviados}\n❌ Falhas: ${falhas}`);
  });

  console.log('[PAINEL5] Handlers registrados.');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  registrar,
  estadosAdminP5,
  transmitir,
  publicarNoCanal,
  montarFakeVenda,
  montarFakePix,
  alertarClientesAbastecimento,
  enviarGiftPrivado,
  agendarMensagem,
  cancelarAgendamento,
  lerAgendamentos,
  lerHistorico,
  iniciarScheduler,
  listarDestinos,
  parseQuando,
};
