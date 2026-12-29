// membro_flow_6.js
const { jidNormalizedUser } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const AVISOS_FILE = path.join(AUTH_FOLDER, 'avisos_estoque.json');

const SEGURANCA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',
  FLOW_AVISO_ID: process.env.FLOW_AVISO_ID || '',
  FLOW_BANNER_URL: process.env.FLOW_BANNER_URL || 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1200&q=80',

  RATE_LIMIT_MAX_MENSAGENS: 8,
  RATE_LIMIT_JANELA_SEGUNDOS: 10,
  RATE_LIMIT_BLOQUEIO_SEGUNDOS: 497,

  PRODUTOS_AVISO: [
    { id: 'netflix', nome: 'Netflix Premium', preco: 1500, estoque: 10 },
    { id: 'spotify', nome: 'Spotify Premium', preco: 1200, estoque: 5 },
    { id: 'disney', nome: 'Disney+', preco: 900, estoque: 8 },
    { id: 'hbo', nome: 'HBO Max', preco: 1100, estoque: 3 },
    { id: 'prime', nome: 'Prime Video', preco: 800, estoque: 15 },
    { id: 'youtube', nome: 'YouTube Premium', preco: 1000, estoque: 6 },
  ],

  MSG_BLOQUEIO_TEMPORARIO: (t) =>
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\nIdentificamos um excesso de solicitações na sua conta.\nPor segurança, seu acesso foi temporariamente limitado.\n\n⏳ Tente novamente em: *${t}*\n\nO acesso será liberado automaticamente.`,

  MSG_BLOQUEIO_SAIDA:
    `🚫 *ACESSO REVOGADO*\n\nDetectamos que você saiu do nosso *Canal* ou *Grupo*.\n\nPara continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\nEntre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,

  MSG_AVISO_SALVO: (ativos, acao) =>
    `✅ *Preferências salvas!*\n\nAção: *${acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*\n\n` +
    (ativos.length > 0 ? `Produtos monitorados:\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}` : `Nenhum produto selecionado para aviso.`),
};

const rateLimitEstado = new Map();
const avisosEstoqueEstado = new Map();
const participacaoEstado = new Map();

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

// Formato que funciona no iOS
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
// CENTRAL DE AVISOS — WHATSAPP FLOW (igual imagem Bellamy Store)
// ============================================================================

async function enviarAvisoEstoqueFlow(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };

  const produtosPayload = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => ({
    id: p.id,
    title: p.nome,
    description: `${p.estoque > 0 ? 'Em estoque' : 'Sem estoque'} • R$ ${(p.preco / 100).toFixed(2).replace('.', ',')}`,
    selected: estado.produtosAtivos.includes(p.id),
  }));

  const flowParams = {
    flow_message_version: '3',
    flow_token: `aviso_${userJid}_${Date.now()}`,
    flow_id: SEGURANCA_CONFIG.FLOW_AVISO_ID,
    flow_cta: 'Central de Avisos',
    flow_action: 'navigate',
    flow_action_payload: {
      screen: 'CENTRAL_AVISOS',
      data: {
        banner_url: SEGURANCA_CONFIG.FLOW_BANNER_URL,
        loja_nome: SEGURANCA_CONFIG.LOJA_NOME,
        produtos: produtosPayload,
      },
    },
  };

  await sock.sendMessage(jid, {
    interactiveMessage: {
      header: {
        title: 'Central de Avisos',
        subtitle: 'Flow · Central de Avisos',
        hasMediaAttachment: false,
      },
      body: { text: `${SEGURANCA_CONFIG.LOJA_NOME}\nGerencie suas notificações de estoque` },
      footer: { text: SEGURANCA_CONFIG.LOJA_NOME },
      nativeFlowMessage: {
        buttons: [
          {
            name: 'flow',
            buttonParamsJson: JSON.stringify(flowParams),
          },
        ],
        messageVersion: '1',
      },
    },
  });
}

async function enviarAvisoEstoque(sock, jid, userJid) {
  if (!SEGURANCA_CONFIG.FLOW_AVISO_ID || SEGURANCA_CONFIG.FLOW_AVISO_ID.length < 5) {
    await sock.sendMessage(jid, {
      interactive: {
        body:
          `📦 *CENTRAL DE AVISOS*\n\n` +
          `⚠️ O administrador ainda não configurou o Flow da Central de Avisos.\n\n` +
          `No Telegram, envie:\n\`/setflowaviso SEU_FLOW_ID\``,
        footer: SEGURANCA_CONFIG.LOJA_NOME,
        nativeFlow: {
          buttons: [
            btnReply('🔄 Tentar Novamente', 'menu_aviso_estoque'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
    return;
  }

  try {
    await enviarAvisoEstoqueFlow(sock, jid, userJid);
  } catch (e) {
    console.error('[FLOW6] Erro ao enviar Flow:', e);
    await sock.sendMessage(jid, {
      interactive: {
        body: `⚠️ Não foi possível abrir a Central de Avisos agora. Tente novamente.`,
        footer: SEGURANCA_CONFIG.LOJA_NOME,
        nativeFlow: {
          buttons: [
            btnReply('🔄 Tentar Novamente', 'menu_aviso_estoque'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  }
}

// Processa a resposta do WhatsApp Flow
async function processarRespostaFlowAviso(sock, jid, userJid, flowPayload) {
  try {
    let payload = flowPayload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (_) {}
    }
    if (payload?.response_json) {
      try {
        payload = typeof payload.response_json === 'string'
          ? JSON.parse(payload.response_json)
          : payload.response_json;
      } catch (_) {}
    }

    const produtosSel = Array.isArray(payload?.produtos)
      ? payload.produtos
      : Array.isArray(payload?.produtos_selecionados)
      ? payload.produtos_selecionados
      : [];

    const acao = String(payload?.acao || payload?.acao_avisos || 'ativar').toLowerCase();
    const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };

    if (acao === 'desativar') {
      estado.produtosAtivos = estado.produtosAtivos.filter(id => !produtosSel.includes(id));
      estado.acao = 'desativar';
    } else {
      const set = new Set(estado.produtosAtivos);
      for (const id of produtosSel) set.add(id);
      estado.produtosAtivos = Array.from(set);
      estado.acao = 'ativar';
    }

    avisosEstoqueEstado.set(userJid, estado);
    salvarAvisosEstoque();

    const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

    await sock.sendMessage(jid, {
      interactive: {
        body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao),
        footer: SEGURANCA_CONFIG.LOJA_NOME,
        nativeFlow: {
          buttons: [
            btnReply('📦 Editar Avisos', 'menu_aviso_estoque'),
            btnReply('🏠 Menu Principal', 'menu_principal'),
          ],
        },
      },
    });
  } catch (e) {
    console.error('[FLOW6] Erro resposta Flow:', e);
  }
}

async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  salvarAvisosEstoque();
  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));
  await sock.sendMessage(jid, {
    interactive: {
      body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao || 'ativar'),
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

async function processarFluxoSeguranca(sock, jid, userJid, buttonId) {
  try {
    if (buttonId === 'menu_aviso_estoque') return enviarAvisoEstoque(sock, jid, userJid);
    if (buttonId === 'aviso_continuar') return salvarAvisos(sock, jid, userJid);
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
  enviarAvisoEstoqueFlow,
  salvarAvisos,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
};
