// membro_flow_6.js
const { jidNormalizedUser } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const AVISOS_FILE = path.join(AUTH_FOLDER, 'avisos_estoque.json');

const SEGURANCA_CONFIG = {
  LOJA_NOME: process.env.LOJA_NOME || 'DOGUINHA STORE',
  RATE_LIMIT_MAX_MENSAGENS: 8,
  RATE_LIMIT_JANELA_SEGUNDOS: 10,
  RATE_LIMIT_BLOQUEIO_SEGUNDOS: 497,
  PRODUTOS_AVISO: [
    { id: 'netflix', nome: '🎬 Netflix Premium', preco: 1500, estoque: 10 },
    { id: 'spotify', nome: '🟢 Spotify Premium', preco: 1200, estoque: 5 },
    { id: 'disney', nome: '🏰 Disney+', preco: 900, estoque: 8 },
    { id: 'hbo', nome: '🟣 HBO Max', preco: 1100, estoque: 3 },
    { id: 'prime', nome: '🔵 Prime Video', preco: 800, estoque: 15 },
    { id: 'youtube', nome: '🔴 YouTube Premium', preco: 1000, estoque: 6 },
  ],
  MSG_BLOQUEIO_TEMPORARIO: (t) =>
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\nIdentificamos um excesso de solicitações na sua conta.\nPor segurança, seu acesso foi temporariamente limitado.\n\n⏳ Tente novamente em: *${t}*\n\nO acesso será liberado automaticamente.`,
  MSG_BLOQUEIO_SAIDA:
    `🚫 *ACESSO REVOGADO*\n\nDetectamos que você saiu do nosso *Canal* ou *Grupo*.\n\nPara continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\nEntre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,
  MSG_AVISO_SALVO: (ativos, acao) =>
    `✅ *Preferências salvas!*\n\nAção: *${acao === 'desativar' ? 'Não quero receber (Desativado)' : 'Quero receber avisos (Ativado)'}*\n\n` +
    (ativos.length > 0
      ? `Produtos com aviso ativo:\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}`
      : `Nenhum produto com aviso ativo.`),
};

const rateLimitEstado = new Map();
const avisosEstoqueEstado = new Map();
const participacaoEstado = new Map();

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

function carregarAvisosEstoque() {
  try {
    if (fs.existsSync(AVISOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(AVISOS_FILE, 'utf8'));
      for (const [k, v] of Object.entries(data || {})) avisosEstoqueEstado.set(k, v);
    }
  } catch (_) {}
}

function salvarAvisosEstoque() {
  try {
    const dir = path.dirname(AVISOS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [k, v] of avisosEstoqueEstado.entries()) obj[k] = v;
    fs.writeFileSync(AVISOS_FILE, JSON.stringify(obj, null, 2));
  } catch (_) {}
}

function verificarRateLimit(userJid) {
  const agora = Date.now();
  const estado = rateLimitEstado.get(userJid) || { mensagens: [], bloqueadoAte: null };
  if (estado.bloqueadoAte && agora < estado.bloqueadoAte) {
    return { bloqueado: true, tempoRestante: Math.ceil((estado.bloqueadoAte - agora) / 1000) };
  }
  if (estado.bloqueadoAte && agora >= estado.bloqueadoAte) {
    estado.bloqueadoAte = null;
    estado.mensagens = [];
  }
  estado.mensagens.push(agora);
  const janelaMs = SEGURANCA_CONFIG.RATE_LIMIT_JANELA_SEGUNDOS * 1000;
  estado.mensagens = estado.mensagens.filter(t => agora - t < janelaMs);
  if (estado.mensagens.length > SEGURANCA_CONFIG.RATE_LIMIT_MAX_MENSAGENS) {
    estado.bloqueadoAte = agora + SEGURANCA_CONFIG.RATE_LIMIT_BLOQUEIO_SEGUNDOS * 1000;
    estado.mensagens = [];
    rateLimitEstado.set(userJid, estado);
    return { bloqueado: true, tempoRestante: SEGURANCA_CONFIG.RATE_LIMIT_BLOQUEIO_SEGUNDOS };
  }
  rateLimitEstado.set(userJid, estado);
  return { bloqueado: false, tempoRestante: null };
}

async function enviarBloqueioTemporario(sock, jid, tempoRestante) {
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(tempoRestante)) });
}

async function verificarParticipacaoContinua(sock, userJid, grupoJid) {
  try {
    let noGrupo = false;
    const grupos = await sock.groupFetchAllParticipating();
    for (const [gJid, metadata] of Object.entries(grupos || {})) {
      if (gJid === grupoJid) {
        const membros = (metadata.participants || []).map(p => jidNormalizedUser(p.id));
        noGrupo = membros.includes(jidNormalizedUser(userJid));
        break;
      }
    }
    return { noGrupo, noCanal: true, ok: noGrupo };
  } catch (_) {
    return { noGrupo: false, noCanal: false, ok: false };
  }
}

async function revogarAcesso(sock, jid, userJid) {
  participacaoEstado.set(userJid, { verificado: false, ultimaVerificacao: Date.now() });
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_SAIDA });
}

// ============================================================================
// CENTRAL DE AVISOS — LISTA (marcar produtos + escolher ação embaixo)
// ============================================================================

async function enviarAvisoEstoque(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], selecionados: [] };
  const selecionados = estado.selecionados || [];

  const rowsProdutos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => {
    const marcado = selecionados.includes(p.id);
    const ativo = estado.produtosAtivos.includes(p.id);
    return {
      id: `aviso_toggle_${p.id}`,
      title: `${marcado ? '✅' : '⬜'} ${p.nome}`,
      description: `${ativo ? '🔔 Ativo' : '🔕 Inativo'} • 📦 Estoque: ${p.estoque}`,
    };
  });

  const sections = [
    {
      title: '1️⃣ Marque os produtos',
      rows: rowsProdutos,
    },
    {
      title: '2️⃣ O que deseja com os marcados?',
      rows: [
        {
          id: 'aviso_aplicar_ativar',
          title: '🔔 Quero receber avisos (Ativar)',
          description: 'Ativar notificações dos produtos marcados acima',
        },
        {
          id: 'aviso_aplicar_desativar',
          title: '🔕 Não quero receber (Desativar)',
          description: 'Desativar notificações dos produtos marcados acima',
        },
      ],
    },
    {
      title: '3️⃣ Extras',
      rows: [
        { id: 'aviso_ativar_todos', title: '✅ Marcar Todos', description: 'Marcar todos os produtos' },
        { id: 'aviso_desativar_todos', title: '⬜ Desmarcar Todos', description: 'Limpar seleção' },
        { id: 'menu_principal', title: '🏠 Menu Principal', description: 'Voltar ao início' },
      ],
    },
  ];

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  await sock.sendMessage(jid, {
    list: {
      title: 'Central de Avisos',
      body:
        `📦 *CENTRAL DE AVISOS*\n\n` +
        `Selecione os produtos na lista e depois escolha abaixo se deseja *receber* ou *não receber* avisos.\n\n` +
        `Marcados agora: *${selecionados.length}*\n` +
        `Ativos salvos: *${ativos.length}*`,
      footer: SEGURANCA_CONFIG.LOJA_NOME,
      buttonText: '🔔 Abrir Central de Avisos',
      sections,
    },
  });
}

async function toggleAvisoProduto(sock, jid, userJid, produtoId) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], selecionados: [] };
  if (!Array.isArray(estado.selecionados)) estado.selecionados = [];
  const idx = estado.selecionados.indexOf(produtoId);
  if (idx >= 0) estado.selecionados.splice(idx, 1);
  else estado.selecionados.push(produtoId);
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function aplicarAcaoSelecionados(sock, jid, userJid, ativar) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], selecionados: [] };
  const selecionados = estado.selecionados || [];

  if (selecionados.length === 0) {
    return sock.sendMessage(jid, {
      interactive: {
        body: '⚠️ Marque pelo menos um produto na lista antes de escolher a ação.',
        footer: SEGURANCA_CONFIG.LOJA_NOME,
        nativeFlow: { buttons: [btnReply('🔔 Abrir Central de Avisos', 'menu_aviso_estoque')] },
      },
    });
  }

  if (ativar) {
    const set = new Set(estado.produtosAtivos || []);
    selecionados.forEach(id => set.add(id));
    estado.produtosAtivos = Array.from(set);
  } else {
    estado.produtosAtivos = (estado.produtosAtivos || []).filter(id => !selecionados.includes(id));
  }

  estado.selecionados = [];
  avisosEstoqueEstado.set(userJid, estado);
  salvarAvisosEstoque();

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  await sock.sendMessage(jid, {
    interactive: {
      body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, ativar ? 'ativar' : 'desativar'),
      footer: SEGURANCA_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          btnReply('📦 Editar Avisos', 'menu_aviso_estoque'),
          btnReply('🏠 Menu Principal', 'menu_principal'),
        ],
      },
    },
  });
}

async function marcarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], selecionados: [] };
  estado.selecionados = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id);
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function desmarcarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], selecionados: [] };
  estado.selecionados = [];
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function processarRespostaFlowAviso(sock, jid, userJid, flowPayload) {
  try {
    let payload = flowPayload;
    if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch (_) {} }
    if (payload?.response_json) {
      try { payload = typeof payload.response_json === 'string' ? JSON.parse(payload.response_json) : payload.response_json; } catch (_) {}
    }
    const produtosSel = Array.isArray(payload?.produtos) ? payload.produtos : Array.isArray(payload?.produtos_selecionados) ? payload.produtos_selecionados : [];
    const acao = String(payload?.acao || payload?.acao_avisos || 'ativar').toLowerCase();
    const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
    if (acao === 'desativar') {
      estado.produtosAtivos = estado.produtosAtivos.filter(id => !produtosSel.includes(id));
    } else {
      const set = new Set(estado.produtosAtivos);
      produtosSel.forEach(id => set.add(id));
      estado.produtosAtivos = Array.from(set);
    }
    avisosEstoqueEstado.set(userJid, estado);
    salvarAvisosEstoque();
    const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));
    await sock.sendMessage(jid, {
      interactive: {
        body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, acao),
        footer: SEGURANCA_CONFIG.LOJA_NOME,
        nativeFlow: { buttons: [btnReply('📦 Editar Avisos', 'menu_aviso_estoque'), btnReply('🏠 Menu Principal', 'menu_principal')] },
      },
    });
  } catch (e) {
    console.error('[FLOW6] Erro resposta Flow:', e);
  }
}

async function processarFluxoSeguranca(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_aviso_estoque') return enviarAvisoEstoque(sock, jid, userJid);
    if (buttonId && buttonId.startsWith('aviso_toggle_')) return toggleAvisoProduto(sock, jid, userJid, buttonId.replace('aviso_toggle_', ''));
    if (buttonId === 'aviso_aplicar_ativar') return aplicarAcaoSelecionados(sock, jid, userJid, true);
    if (buttonId === 'aviso_aplicar_desativar') return aplicarAcaoSelecionados(sock, jid, userJid, false);
    if (buttonId === 'aviso_ativar_todos') return marcarTodosAvisos(sock, jid, userJid);
    if (buttonId === 'aviso_desativar_todos') return desmarcarTodosAvisos(sock, jid, userJid);
    if (buttonId === 'menu_principal') return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
  } catch (error) {
    console.error('[FLOW6] Erro:', error);
  }
}

carregarAvisosEstoque();

module.exports = {
  processarFluxoSeguranca,
  processarRespostaFlowAviso,
  verificarRateLimit,
  enviarBloqueioTemporario,
  verificarParticipacaoContinua,
  revogarAcesso,
  enviarAvisoEstoque,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
};
