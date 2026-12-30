// admin_store.js
// ============================================================================
// ARMAZENAMENTO CENTRAL DO PAINEL ADMIN (JSON no disco do Render)
// ============================================================================

const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const CONFIG_FILE = path.join(AUTH_FOLDER, 'admin_config.json');
const STATS_FILE  = path.join(AUTH_FOLDER, 'admin_stats.json');
const ADMINS_FILE = path.join(AUTH_FOLDER, 'admin_list.json');

function deepMerge(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (typeof base !== 'object' || base === null) return extra !== undefined ? extra : base;
  const out = { ...base };
  for (const k of Object.keys(extra || {})) {
    out[k] = deepMerge(base[k], extra[k]);
  }
  return out;
}

function lerJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {
    console.warn(`[ADMIN_STORE] Erro lendo ${path.basename(file)}:`, e.message);
  }
  return fallback;
}

function salvarJson(file, obj) {
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  } catch (e) {
    console.warn(`[ADMIN_STORE] Erro salvando ${path.basename(file)}:`, e.message);
  }
}

// ============================================================================
// DEFAULTS
// ============================================================================

const DEFAULT_CONFIG = {
  loja: {
    nome: 'DOGUINHA STORE',
    manutencao: false,
    mensagemManutencao:
      '🛠️ *EM MANUTENÇÃO*\n\nEstamos realizando melhorias no sistema.\nTente novamente em alguns instantes.',
    suporteLink: process.env.SUPORTE_LINK || 'https://t.me/seu_suporte',
    suporteTipo: process.env.SUPORTE_TIPO || 'WhatsApp',
    vencimentoBot: null, // timestamp ms ou null (sem vencimento)
  },
  pix: {
    chave: process.env.PIX_KEY || 'pix@doguinhastore.com',
    nome: 'DOGUINHA STORE',
    cidade: 'SAO PAULO',
    valoresMenu: [500, 1000, 800, 2000],
    valorMinimo: 500,
    valorMaximo: 50000,
    expiracaoMinutos: 2,
    mercadoPagoEmail: '',
    mercadoPagoToken: '',
  },
  bonus: {
    registroAtivo: false,
    registroValor: 0, // centavos
    depositoAtivo: false,
    depositoPorcentagem: 0,
    mensagemPrimeiroAcesso: '', // se preenchida, envia no 1º acesso
  },
  afiliados: {
    ativo: true,
    porcentagem: 10,
    comissaoTipo: 'venda', // 'venda' | 'pix'
    minConversao: 100,
  },
  mensagens: {
    acessoRestrito: '',
    naoInscrito: '',
    bemVindo: '',
    bloqueioTemporario: '',
    bloqueioSaida: '',
    canalAbastecimento: '',
    fakeVenda: '🛒 *NOVA VENDA!*\n\n📦 {produto}\n💰 R$ {valor}',
    fakePix: '💸 *PIX RECEBIDO!*\n\n💰 R$ {valor}',
  },
  botoes: {
    menuPrincipal: [], // [{ text, id }]
  },
  notificacoes: {
    alertaAbastecimento: true,
    fakeVenda: false,
    fakePix: false,
    canalNotificacoes: '', // JID para notificações fake
  },
  seguranca: {
    rateLimitMax: 8,
    rateLimitJanelaSeg: 10,
    bloqueioSeg: 497,
  },
  estoque: {}, // { [produtoId]: quantidade }
};

const DEFAULT_STATS = {
  dia: '',        // YYYY-MM-DD
  mes: '',        // YYYY-MM
  usuariosRegistrados: 0,
  pixRecebidosHoje: 0,
  pixValorHoje: 0,
  vendasHoje: 0,
  vendasValorHoje: 0,
  receitaMes: 0,
  receitaTotal: 0,
  vendasTotal: 0,
};

// ============================================================================
// ESTADO INTERNO
// ============================================================================

let config = deepMerge(DEFAULT_CONFIG, lerJson(CONFIG_FILE, {}));
let stats  = deepMerge(DEFAULT_STATS,  lerJson(STATS_FILE,  {}));

const OWNER_ID = String(process.env.OWNER_TELEGRAM_ID || '').trim();
let admins = lerJson(ADMINS_FILE, OWNER_ID ? [OWNER_ID] : []);
if (OWNER_ID && !admins.includes(OWNER_ID)) admins.unshift(OWNER_ID);
admins = admins.map(String);

// ============================================================================
// RESET DIÁRIO / MENSAL
// ============================================================================

function hojeStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mesStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function garantirReset() {
  let mudou = false;

  if (stats.dia !== hojeStr()) {
    stats.dia = hojeStr();
    stats.pixRecebidosHoje = 0;
    stats.pixValorHoje = 0;
    stats.vendasHoje = 0;
    stats.vendasValorHoje = 0;
    mudou = true;
  }

  if (stats.mes !== mesStr()) {
    stats.mes = mesStr();
    stats.receitaMes = 0;
    mudou = true;
  }

  if (mudou) salvarStats();
  return mudou;
}

// ============================================================================
// GETTERS / SETTERS
// ============================================================================

function getConfig() {
  garantirReset();
  return config;
}

function setConfigPath(caminho, valor) {
  // ex: 'loja.nome', 'pix.chave', 'bonus.registroAtivo'
  const partes = String(caminho).split('.');
  let alvo = config;
  for (let i = 0; i < partes.length - 1; i++) {
    const k = partes[i];
    if (typeof alvo[k] !== 'object' || alvo[k] === null) alvo[k] = {};
    alvo = alvo[k];
  }
  alvo[partes[partes.length - 1]] = valor;
  salvarConfig();
  return config;
}

function salvarConfig() { salvarJson(CONFIG_FILE, config); }

function getStats() { garantirReset(); return stats; }
function salvarStats() { salvarJson(STATS_FILE, stats); }

function getAdmins() { return [...admins]; }
function isAdminTelegram(id) { return admins.includes(String(id)); }

function adicionarAdmin(id) {
  const s = String(id).trim();
  if (!/^\d{5,20}$/.test(s)) return false;
  if (!admins.includes(s)) {
    admins.push(s);
    salvarJson(ADMINS_FILE, admins);
  }
  return true;
}

function removerAdmin(id) {
  const s = String(id).trim();
  if (s === OWNER_ID) return false; // owner nunca sai
  const idx = admins.indexOf(s);
  if (idx >= 0) {
    admins.splice(idx, 1);
    salvarJson(ADMINS_FILE, admins);
    return true;
  }
  return false;
}

// ============================================================================
// ESTATÍSTICAS
// ============================================================================

function registrarUsuario() {
  garantirReset();
  stats.usuariosRegistrados += 1;
  salvarStats();
}

function registrarPix(valorCentavos) {
  garantirReset();
  const v = Number(valorCentavos) || 0;
  stats.pixRecebidosHoje += 1;
  stats.pixValorHoje += v;
  stats.receitaMes += v;
  stats.receitaTotal += v;
  salvarStats();
}

function registrarVenda(valorCentavos) {
  garantirReset();
  const v = Number(valorCentavos) || 0;
  stats.vendasHoje += 1;
  stats.vendasValorHoje += v;
  stats.vendasTotal += 1;
  stats.receitaMes += v;
  stats.receitaTotal += v;
  salvarStats();
}

// ============================================================================
// ESTOQUE (persistido em admin_config.estoque)
// ============================================================================

function getEstoqueOverride(id) {
  const v = config.estoque && config.estoque[id];
  return typeof v === 'number' ? v : null;
}

function setEstoqueOverride(id, qtd) {
  if (!config.estoque) config.estoque = {};
  config.estoque[id] = Math.max(0, Number(qtd) || 0);
  salvarConfig();
}

function limparTodoEstoque(ids) {
  if (!config.estoque) config.estoque = {};
  for (const id of ids) config.estoque[id] = 0;
  salvarConfig();
}

// ============================================================================
// BACKUP
// ============================================================================

function gerarBackupBuffer(usuariosSnapshot = {}) {
  return Buffer.from(
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        config,
        stats,
        admins,
        usuarios: usuariosSnapshot,
      },
      null,
      2
    ),
    'utf8'
  );
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  getConfig,
  setConfigPath,
  salvarConfig,
  getStats,
  salvarStats,
  registrarUsuario,
  registrarPix,
  registrarVenda,
  getAdmins,
  isAdminTelegram,
  adicionarAdmin,
  removerAdmin,
  getEstoqueOverride,
  setEstoqueOverride,
  limparTodoEstoque,
  gerarBackupBuffer,
  garantirReset,
  DEFAULT_CONFIG,
  DEFAULT_STATS,
};
