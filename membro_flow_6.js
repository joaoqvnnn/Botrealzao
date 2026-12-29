// membro_flow_6.js
// ============================================================================
// FLUXO 6: Central de Avisos (WhatsApp Flow) + Rate Limit + Bloqueio por Saída
// ============================================================================

const { jidNormalizedUser } = require('@whiskeysockets/baileys');

const SEGURANCA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',

  // Configurados via Telegram ou ENV
  FLOW_AVISO_ID: process.env.FLOW_AVISO_ID || '',
  FLOW_BANNER_URL:
    process.env.FLOW_BANNER_URL ||
    'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1200&q=80',

  RATE_LIMIT_MAX_MENSAGENS: 5,
  RATE_LIMIT_JANELA_SEGUNDOS: 10,
  RATE_LIMIT_BLOQUEIO_SEGUNDOS: 497,

  PRODUTOS_AVISO: [
    { id: 'netflix', nome: '🎬 Netflix Premium', preco: 1500, estoque: 10, ativo: true },
    { id: 'spotify', nome: '🟢 Spotify Premium', preco: 1200, estoque: 5, ativo: true },
    { id: 'disney', nome: '🏰 Disney+', preco: 900, estoque: 8, ativo: true },
    { id: 'hbo', nome: '🟣 HBO Max', preco: 1100, estoque: 3, ativo: true },
    { id: 'prime', nome: '🔵 Prime Video', preco: 800, estoque: 15, ativo: true },
    { id: 'youtube', nome: '🔴 YouTube Premium', preco: 1000, estoque: 6, ativo: true },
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

  MSG_AVISO_HEADER: `📦 *CENTRAL DE AVISOS*\n\nGerencie suas notificações de estoque.`,
  MSG_AVISO_BODY: `Selecione os produtos abaixo para ativar ou desativar os avisos de reposição:`,
  MSG_AVISO_SALVO: (ativos, acao) =>
    `✅ *Preferências salvas!*\n\n` +
    `Ação: *${acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*\n\n` +
    (ativos.length > 0
      ? `Produtos monitorados:\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}`
      : `Nenhum produto selecionado para aviso.`),
  MSG_AVISO_NENHUM: `⚠️ Você não selecionou nenhum produto. Suas preferências foram limpas.`,

  MSG_BOTAO_ATIVAR_TODOS: `✅ Ativar Todos`,
  MSG_BOTAO_DESATIVAR_TODOS: `❌ Desativar Todos`,
  MSG_BOTAO_CONTINUAR: `✅ Continuar`,
};

const rateLimitEstado = new Map();
// userJid -> { produtosAtivos: string[], acao: 'ativar' | 'desativar' }
const avisosEstoqueEstado = new Map();
const participacaoEstado = new Map();

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

// ============================================================================
// RATE LIMIT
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
  const msg = await sock.sendMessage(jid, {
    text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(tempoRestante)),
  });

  const intervalo = setInterval(async () => {
    const agora = Date.now();
    const estado = rateLimitEstado.get(jid);
    if (!estado || !estado.bloqueadoAte || agora >= estado.bloqueadoAte) {
      clearInterval(intervalo);
      try {
        await sock.sendMessage(jid, {
          text: `✅ *Acesso liberado!* Você já pode continuar usando o bot.`,
          edit: msg.key,
        });
      } catch (_) {}
      return;
    }
    const restante = Math.ceil((estado.bloqueadoAte - agora) / 1000);
    try {
      await sock.sendMessage(jid, {
        text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(restante)),
        edit: msg.key,
      });
    } catch (_) {}
  }, 30000);
}

// ============================================================================
// VERIFICAÇÃO CONTÍNUA DE PARTICIPAÇÃO (compatível com Baileys sem newsletter*)
// ============================================================================

async function verificarParticipacaoContinua(sock, userJid, grupoJid, canalJid) {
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
    // Se o Baileys não tem newsletterFollowers, mantém canal como true para não derrubar
    let noCanal = true;
    if (typeof sock.newsletterFollowers === 'function' && canalJid) {
      try {
        const res = await sock.newsletterFollowers(canalJid);
        const seguidores = res?.followers || res || [];
        if (Array.isArray(seguidores) && seguidores.length > 0) {
          noCanal = seguidores.some(f => {
            const cand = [f?.jid, f?.id, f?.phoneNumber].filter(Boolean);
            return cand.some(c => jidNormalizedUser(c) === jidNormalizedUser(userJid));
          });
        }
      } catch (_) {
        noCanal = true;
      }
    }
    return { noGrupo, noCanal, ok: noGrupo && noCanal };
  } catch (e) {
    console.error('Erro verificarParticipacaoContinua:', e);
    return { noGrupo: false, noCanal: false, ok: false };
  }
}

async function revogarAcesso(sock, jid, userJid) {
  participacaoEstado.set(userJid, { verificado: false, ultimaVerificacao: Date.now() });
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_SAIDA });
}

// ============================================================================
// CENTRAL DE AVISOS (WHATSAPP FLOW + FALLBACK)
// ============================================================================

async function enviarAvisoEstoqueFlow(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || {
    produtosAtivos: [],
    acao: 'ativar',
  };

  const produtosPayload = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => ({
    id: p.id,
    title: p.nome,
    description: `${p.estoque > 0 ? 'Em estoque' : 'Sem estoque'} • R$ ${(p.preco / 100).toFixed(2).replace('.', ',')}`,
    selected: estado.produtosAtivos.includes(p.id),
  }));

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
            buttonParamsJson: JSON.stringify({
              flow_message_version: '3',
              flow_token: `avisos_${userJid}_${Date.now()}`,
              flow_id: SEGURANCA_CONFIG.FLOW_AVISO_ID,
              flow_cta: 'Abrir Central de Avisos',
              flow_action: 'navigate',
              flow_action_payload: {
                screen: 'CENTRAL_AVISOS',
                data: {
                  banner_url: SEGURANCA_CONFIG.FLOW_BANNER_URL,
                  loja_nome: SEGURANCA_CONFIG.LOJA_NOME,
                  produtos: produtosPayload,
                },
              },
            }),
          },
        ],
        messageVersion: '1',
      },
    },
  });
}

/**
 * Fallback interativo (quando ainda não há FLOW_AVISO_ID configurado).
 */
async function enviarAvisoEstoqueFallback(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || {
    produtosAtivos: [],
    acao: 'ativar',
  };

  const botoes = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(produto => {
    const marcado = estado.produtosAtivos.includes(produto.id);
    return {
      type: 'quick_reply',
      text: `${marcado ? '✅' : '⬜'} ${produto.nome} • Est: ${produto.estoque}`,
      id: `aviso_toggle_${produto.id}`,
    };
  });

  botoes.push(
    { type: 'quick_reply', text: SEGURANCA_CONFIG.MSG_BOTAO_ATIVAR_TODOS, id: 'aviso_ativar_todos' },
    { type: 'quick_reply', text: SEGURANCA_CONFIG.MSG_BOTAO_DESATIVAR_TODOS, id: 'aviso_desativar_todos' },
    { type: 'quick_reply', text: '🔔 Modo: Ativar avisos', id: 'aviso_acao_ativar' },
    { type: 'quick_reply', text: '🔕 Modo: Desativar avisos', id: 'aviso_acao_desativar' },
    { type: 'quick_reply', text: SEGURANCA_CONFIG.MSG_BOTAO_CONTINUAR, id: 'aviso_continuar' }
  );

  await sock.sendMessage(jid, {
    interactive: {
      body:
        `${SEGURANCA_CONFIG.MSG_AVISO_HEADER}\n\n` +
        `${SEGURANCA_CONFIG.MSG_AVISO_BODY}\n\n` +
        `Ação atual: *${estado.acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*`,
      nativeFlow: { buttons: botoes },
    },
  });
}

async function enviarAvisoEstoque(sock, jid, userJid) {
  if (SEGURANCA_CONFIG.FLOW_AVISO_ID && SEGURANCA_CONFIG.FLOW_AVISO_ID.length > 5) {
    try {
      return await enviarAvisoEstoqueFlow(sock, jid, userJid);
    } catch (e) {
      console.warn('[FLOW6] Falha ao enviar Flow, usando fallback:', e.message);
    }
  }
  return enviarAvisoEstoqueFallback(sock, jid, userJid);
}

async function toggleAvisoProduto(sock, jid, userJid, produtoId) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const idx = estado.produtosAtivos.indexOf(produtoId);
  if (idx >= 0) estado.produtosAtivos.splice(idx, 1);
  else estado.produtosAtivos.push(produtoId);
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoqueFallback(sock, jid, userJid);
}

async function ativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { acao: 'ativar' };
  estado.produtosAtivos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id);
  estado.acao = 'ativar';
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoqueFallback(sock, jid, userJid);
}

async function desativarTodosAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { acao: 'desativar' };
  estado.produtosAtivos = [];
  estado.acao = 'desativar';
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoqueFallback(sock, jid, userJid);
}

async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  if (ativos.length === 0) {
    await sock.sendMessage(jid, {
      interactive: {
        body: SEGURANCA_CONFIG.MSG_AVISO_NENHUM,
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
          ],
        },
      },
    });
    return;
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao || 'ativar'),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '📦 Editar Avisos', id: 'menu_aviso_estoque' },
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });
}

/**
 * Processa resposta do WhatsApp Flow (Central de Avisos).
 */
async function processarRespostaFlowAviso(sock, jid, userJid, flowPayload) {
  try {
    let payload = flowPayload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (_) {}
    }

    // Pode vir dentro de response_json ou direto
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
      // Remove os produtos selecionados
      estado.produtosAtivos = estado.produtosAtivos.filter(id => !produtosSel.includes(id));
      estado.acao = 'desativar';
    } else {
      // Ativa/adição dos selecionados
      const set = new Set(estado.produtosAtivos);
      for (const id of produtosSel) set.add(id);
      estado.produtosAtivos = Array.from(set);
      estado.acao = 'ativar';
    }

    avisosEstoqueEstado.set(userJid, estado);

    const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

    await sock.sendMessage(jid, {
      interactive: {
        body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao),
        nativeFlow: {
          buttons: [
            { type: 'quick_reply', text: '📦 Editar Avisos', id: 'menu_aviso_estoque' },
            { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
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
    return enviarAvisoEstoqueFallback(sock, jid, userJid);
  }

  if (buttonId === 'aviso_acao_desativar') {
    const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
    estado.acao = 'desativar';
    avisosEstoqueEstado.set(userJid, estado);
    return enviarAvisoEstoqueFallback(sock, jid, userJid);
  }

  if (buttonId === 'aviso_continuar') return salvarAvisos(sock, jid, userJid);

  if (buttonId === 'menu_principal') {
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    return;
  }
}

module.exports = {
  processarFluxoSeguranca,
  processarRespostaFlowAviso,
  verificarRateLimit,
  enviarBloqueioTemporario,
  verificarParticipacaoContinua,
  revogarAcesso,
  enviarAvisoEstoque,
  enviarAvisoEstoqueFlow,
  enviarAvisoEstoqueFallback,
  salvarAvisos,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
};
