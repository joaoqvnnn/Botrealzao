// membro_flow_6.js
// ============================================================================
// FLUXO 6: Central de Avisos (List multi-seleção / Flow opcional)
//          + Rate Limit + Bloqueio por Saída
// ============================================================================

const { jidNormalizedUser } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const AVISOS_FILE = path.join(AUTH_FOLDER, 'avisos_estoque.json');

const SEGURANCA_CONFIG = {
  LOJA_NOME: process.env.LOJA_NOME || 'DOGUINHA STORE',

  // Opcional: se tiver um Flow ID oficial da Meta, use /setflowaviso.
  // Sem ele, o bot usa a Lista nativa automática.
  FLOW_AVISO_ID: process.env.FLOW_AVISO_ID || '',
  FLOW_BANNER_URL: process.env.FLOW_BANNER_URL || '',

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

  MSG_BLOQUEIO_TEMPORARIO: (tempoFormatado) =>
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\n` +
    `Identificamos um excesso de solicitações na sua conta.\n` +
    `Por segurança, seu acesso foi temporariamente limitado.\n\n` +
    `⏳ Tente novamente em: *${tempoFormatado}*\n\n` +
    `O acesso será liberado automaticamente.`,

  MSG_BLOQUEIO_SAIDA:
    `🚫 *ACESSO REVOGADO*\n\n` +
    `Detectamos que você saiu do nosso *Canal* ou *Grupo*.\n\n` +
    `Para continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\n` +
    `Entre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,

  MSG_AVISO_SALVO: (ativos, acao) =>
    `✅ *Preferências salvas!*\n\n` +
    `Ação: *${acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*\n\n` +
    (ativos.length > 0
      ? `Produtos monitorados:\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}`
      : `Nenhum produto selecionado para aviso.`),
};

const rateLimitEstado = new Map();
const avisosEstoqueEstado = new Map();
const participacaoEstado = new Map();

// ============================================================================
// UTILITÁRIOS
// ============================================================================

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

// Botão compatível com iOS (Baileys 7.3.0)
function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return {
    type: 'quick_reply',
    name: 'quick_reply',
    text,
    id,
    buttonParamsJson: params,
    paramsJson: params,
  };
}

// ============================================================================
// PERSISTÊNCIA DOS AVISOS
// ============================================================================

function carregarAvisosEstoque() {
  try {
    if (fs.existsSync(AVISOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(AVISOS_FILE, 'utf8'));
      for (const [k, v] of Object.entries(data || {})) {
        avisosEstoqueEstado.set(k, v);
      }
    }
  } catch (e) {
    console.warn('[FLOW6] Erro ao carregar avisos_estoque.json:', e.message);
  }
}

function salvarAvisosEstoque() {
  try {
    const dir = path.dirname(AVISOS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [k, v] of avisosEstoqueEstado.entries()) obj[k] = v;
    fs.writeFileSync(AVISOS_FILE, JSON.stringify(obj, null, 2));
  } catch (e) {
    console.warn('[FLOW6] Erro ao salvar avisos_estoque.json:', e.message);
  }
}

// ============================================================================
// RATE LIMIT (ANTI-SPAM)
// ============================================================================

function verificarRateLimit(userJid) {
  const agora = Date.now();
  const estado = rateLimitEstado.get(userJid) || { mensagens: [], bloqueadoAte: null };

  if (estado.bloqueadoAte && agora < estado.bloqueadoAte) {
    return {
      bloqueado: true,
      tempoRestante: Math.ceil((estado.bloqueadoAte - agora) / 1000),
    };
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
    return {
      bloqueado: true,
      tempoRestante: SEGURANCA_CONFIG.RATE_LIMIT_BLOQUEIO_SEGUNDOS,
    };
  }

  rateLimitEstado.set(userJid, estado);
  return { bloqueado: false, tempoRestante: null };
}

async function enviarBloqueioTemporario(sock, jid, tempoRestante) {
  await sock.sendMessage(jid, {
    text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(tempoRestante)),
  });
}

// ============================================================================
// VERIFICAÇÃO CONTÍNUA DE PARTICIPAÇÃO
// ============================================================================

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
    // Canal em modo fallback auto (compatível com Baileys sem newsletterFollowers)
    return { noGrupo, noCanal: true, ok: noGrupo };
  } catch (e) {
    return { noGrupo: false, noCanal: false, ok: false };
  }
}

async function revogarAcesso(sock, jid, userJid) {
  participacaoEstado.set(userJid, { verificado: false, ultimaVerificacao: Date.now() });
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_SAIDA });
}

// ============================================================================
// CENTRAL DE AVISOS — LISTA NATIVA (sem Flow ID) + FLOW OPCIONAL
// ============================================================================

/**
 * Monta e envia a Central de Avisos no formato de Lista Nativa.
 */
async function enviarAvisoEstoqueList(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };

  const rowsProdutos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => {
    const marcado = estado.produtosAtivos.includes(p.id);
    return {
      id: `aviso_toggle_${p.id}`,
      title: `${marcado ? '✅' : '⬜'} ${p.nome}`,
      description: `📦 Estoque: ${p.estoque} • R$ ${(p.preco / 100).toFixed(2).replace('.', ',')}`,
    };
  });

  const sections = [
    {
      title: '📦 Produtos (toque para marcar/desmarcar)',
      rows: rowsProdutos,
    },
    {
      title: '⚙️ Ação nos avisos',
      rows: [
        {
          id: 'aviso_acao_ativar',
          title: `${estado.acao === 'ativar' ? '✅' : '🔘'} Ativar avisos`,
          description: 'Ativar notificações dos produtos marcados',
        },
        {
          id: 'aviso_acao_desativar',
          title: `${estado.acao === 'desativar' ? '✅' : '🔘'} Desativar avisos`,
          description: 'Desativar notificações dos produtos marcados',
        },
        {
          id: 'aviso_ativar_todos',
          title: '🔔 Ativar Todos',
          description: 'Marcar todos os produtos',
        },
        {
          id: 'aviso_desativar_todos',
          title: '🔕 Desativar Todos',
          description: 'Desmarcar todos os produtos',
        },
      ],
    },
    {
      title: '✅ Finalizar',
      rows: [
        {
          id: 'aviso_continuar',
          title: '💾 Continuar / Salvar',
          description: 'Salvar preferências de aviso',
        },
        {
          id: 'menu_principal',
          title: '🏠 Menu Principal',
          description: 'Voltar ao menu inicial',
        },
      ],
    },
  ];

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  const body =
    `📦 *CENTRAL DE AVISOS*\n\n` +
    `Gerencie suas notificações de estoque.\n\n` +
    `Ação atual: *${estado.acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*\n` +
    `Marcados: *${ativos.length}/${SEGURANCA_CONFIG.PRODUTOS_AVISO.length}*`;

  await sock.sendMessage(jid, {
    list: {
      title: 'Central de Avisos',
      body,
      footer: SEGURANCA_CONFIG.LOJA_NOME,
      buttonText: '🔔 Abrir Central de Avisos',
      sections,
    },
  });
}

/**
 * Envia o Flow oficial (caso FLOW_AVISO_ID esteja configurado).
 */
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

/**
 * Decide entre Flow oficial (se tiver ID) e Lista nativa (padrão).
 */
async function enviarAvisoEstoque(sock, jid, userJid) {
  const temFlowId =
    SEGURANCA_CONFIG.FLOW_AVISO_ID &&
    String(SEGURANCA_CONFIG.FLOW_AVISO_ID).trim().length >= 5;

  if (temFlowId) {
    try {
      return await enviarAvisoEstoqueFlow(sock, jid, userJid);
    } catch (e) {
      console.warn('[FLOW6] Falha no Flow, usando lista nativa:', e.message);
    }
  }

  return enviarAvisoEstoqueList(sock, jid, userJid);
}

// ============================================================================
// AÇÕES DA CENTRAL DE AVISOS
// ============================================================================

async function toggleAvisoProduto(sock, jid, userJid, produtoId) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const idx = estado.produtosAtivos.indexOf(produtoId);
  if (idx >= 0) estado.produtosAtivos.splice(idx, 1);
  else estado.produtosAtivos.push(produtoId);

  avisosEstoqueEstado.set(userJid, estado);
  salvarAvisosEstoque();

  await enviarAvisoEstoque(sock, jid, userJid);
}

async function ativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  estado.produtosAtivos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id);
  estado.acao = 'ativar';
  avisosEstoqueEstado.set(userJid, estado);
  salvarAvisosEstoque();
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function desativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  estado.produtosAtivos = [];
  estado.acao = 'desativar';
  avisosEstoqueEstado.set(userJid, estado);
  salvarAvisosEstoque();
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function definirAcaoAvisos(sock, jid, userJid, acao) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  estado.acao = acao === 'desativar' ? 'desativar' : 'ativar';
  avisosEstoqueEstado.set(userJid, estado);
  salvarAvisosEstoque();
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  salvarAvisosEstoque();

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p =>
    estado.produtosAtivos.includes(p.id)
  );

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

// ============================================================================
// PROCESSAR RESPOSTA DO WHATSAPP FLOW (quando configurado)
// ============================================================================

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

    const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p =>
      estado.produtosAtivos.includes(p.id)
    );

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
    console.error('[FLOW6] Erro ao processar resposta Flow:', e);
  }
}

// ============================================================================
// HANDLER PRINCIPAL DO FLUXO 6
// ============================================================================

async function processarFluxoSeguranca(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_aviso_estoque') {
      return enviarAvisoEstoque(sock, jid, userJid);
    }

    if (buttonId && buttonId.startsWith('aviso_toggle_')) {
      return toggleAvisoProduto(sock, jid, userJid, buttonId.replace('aviso_toggle_', ''));
    }

    if (buttonId === 'aviso_ativar_todos') {
      return ativarTodosAvisos(sock, jid, userJid);
    }

    if (buttonId === 'aviso_desativar_todos') {
      return desativarTodosAvisos(sock, jid, userJid);
    }

    if (buttonId === 'aviso_acao_ativar') {
      return definirAcaoAvisos(sock, jid, userJid, 'ativar');
    }

    if (buttonId === 'aviso_acao_desativar') {
      return definirAcaoAvisos(sock, jid, userJid, 'desativar');
    }

    if (buttonId === 'aviso_continuar') {
      return salvarAvisos(sock, jid, userJid);
    }

    if (buttonId === 'menu_principal') {
      return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    }
  } catch (error) {
    console.error('[FLOW6] Erro:', error);
    try {
      await sock.sendMessage(jid, {
        text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.',
      });
    } catch (_) {}
  }
}

// Carrega avisos salvos ao iniciar
carregarAvisosEstoque();

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  processarFluxoSeguranca,
  processarRespostaFlowAviso,
  verificarRateLimit,
  enviarBloqueioTemporario,
  verificarParticipacaoContinua,
  revogarAcesso,
  enviarAvisoEstoque,
  enviarAvisoEstoqueList,
  enviarAvisoEstoqueFlow,
  toggleAvisoProduto,
  ativarTodosAvisos,
  desativarTodosAvisos,
  definirAcaoAvisos,
  salvarAvisos,
  carregarAvisosEstoque,
  salvarAvisosEstoque,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
};
