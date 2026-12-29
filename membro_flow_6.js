// membro_flow_6.js
// FLUXO 6: Central de Avisos em Lista Nativa (single_select) + Rate Limit + Bloqueio

const { jidNormalizedUser } = require('@whiskeysockets/baileys');

const SEGURANCA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',

  RATE_LIMIT_MAX_MENSAGENS: 6,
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

  MSG_AVISO_BODY:
    `📦 *CENTRAL DE AVISOS*\n\n` +
    `Gerencie suas notificações de estoque.\n\n` +
    `Escolha os produtos e a ação desejada tocando no botão abaixo:`,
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

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

function btnReply(text, id) {
  const params = JSON.stringify({ display_text: text, id });
  return { type: 'quick_reply', name: 'quick_reply', text, id, buttonParamsJson: params, paramsJson: params };
}

// ============================================================================
// RATE LIMIT
// ============================================================================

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
  await sock.sendMessage(jid, {
    text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(tempoRestante)),
  });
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
    // Canal em fallback auto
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
// CENTRAL DE AVISOS (LISTA NATIVA)
// ============================================================================

async function enviarAvisoEstoque(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };

  const rowsProdutos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => {
    const marcado = estado.produtosAtivos.includes(p.id);
    return {
      header: p.nome,
      title: `${marcado ? '✅' : '⬜'} ${p.nome}`,
      description: `📦 Estoque: ${p.estoque} • R$ ${(p.preco / 100).toFixed(2).replace('.', ',')}`,
      id: `aviso_toggle_${p.id}`,
    };
  });

  const sections = [
    {
      title: '📦 Produtos (Toque para marcar/desmarcar)',
      rows: rowsProdutos,
    },
    {
      title: '⚙️ Ação nos avisos',
      rows: [
        {
          header: 'Ativar avisos',
          title: '✅ Ativar avisos',
          description: `Ativar notificações dos produtos marcados`,
          id: 'aviso_acao_ativar',
        },
        {
          header: 'Desativar avisos',
          title: '❌ Desativar avisos',
          description: `Desativar notificações dos produtos marcados`,
          id: 'aviso_acao_desativar',
        },
        {
          header: 'Ativar todos',
          title: '🔔 Ativar Todos',
          description: 'Marcar todos os produtos',
          id: 'aviso_ativar_todos',
        },
        {
          header: 'Desativar todos',
          title: '🔕 Desativar Todos',
          description: 'Desmarcar todos os produtos',
          id: 'aviso_desativar_todos',
        },
      ],
    },
    {
      title: '✅ Finalizar',
      rows: [
        {
          header: 'Continuar',
          title: '💾 Continuar / Salvar',
          description: 'Salvar preferências de aviso',
          id: 'aviso_continuar',
        },
        {
          header: 'Menu Principal',
          title: '🏠 Menu Principal',
          description: 'Voltar ao menu inicial',
          id: 'menu_principal',
        },
      ],
    },
  ];

  const paramsJson = JSON.stringify({
    title: 'Central de Avisos',
    sections,
  });

  await sock.sendMessage(jid, {
    interactive: {
      body: `${SEGURANCA_CONFIG.MSG_AVISO_BODY}\n\nAção atual: *${estado.acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*`,
      footer: SEGURANCA_CONFIG.LOJA_NOME,
      nativeFlow: {
        buttons: [
          {
            type: 'single_select',
            name: 'single_select',
            text: '🔔 Abrir Central de Avisos',
            buttonParamsJson: paramsJson,
            paramsJson,
          },
        ],
      },
    },
  });
}

async function toggleAvisoProduto(sock, jid, userJid, produtoId) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const idx = estado.produtosAtivos.indexOf(produtoId);
  if (idx >= 0) estado.produtosAtivos.splice(idx, 1);
  else estado.produtosAtivos.push(produtoId);
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function ativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || {};
  estado.produtosAtivos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id);
  estado.acao = 'ativar';
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function desativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || {};
  estado.produtosAtivos = [];
  estado.acao = 'desativar';
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  await sock.sendMessage(jid, {
    interactive: {
      body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao || 'ativar'),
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
// HANDLER PRINCIPAL DO FLUXO 6
// ============================================================================

async function processarFluxoSeguranca(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_aviso_estoque') return enviarAvisoEstoque(sock, jid, userJid);

    if (buttonId && buttonId.startsWith('aviso_toggle_')) {
      return toggleAvisoProduto(sock, jid, userJid, buttonId.replace('aviso_toggle_', ''));
    }

    if (buttonId === 'aviso_ativar_todos') return ativarTodosAvisos(sock, jid, userJid);
    if (buttonId === 'aviso_desativar_todos') return desativarTodosAvisos(sock, jid, userJid);

    if (buttonId === 'aviso_acao_ativar') {
      const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
      estado.acao = 'ativar';
      avisosEstoqueEstado.set(userJid, estado);
      return enviarAvisoEstoque(sock, jid, userJid);
    }

    if (buttonId === 'aviso_acao_desativar') {
      const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
      estado.acao = 'desativar';
      avisosEstoqueEstado.set(userJid, estado);
      return enviarAvisoEstoque(sock, jid, userJid);
    }

    if (buttonId === 'aviso_continuar') return salvarAvisos(sock, jid, userJid);

    if (buttonId === 'menu_principal') {
      await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
      return;
    }
  } catch (error) {
    console.error('[FLOW6] Erro:', error);
    try {
      await sock.sendMessage(jid, { text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.' });
    } catch (_) {}
  }
}

module.exports = {
  processarFluxoSeguranca,
  verificarRateLimit,
  enviarBloqueioTemporario,
  verificarParticipacaoContinua,
  revogarAcesso,
  enviarAvisoEstoque,
  salvarAvisos,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
};
