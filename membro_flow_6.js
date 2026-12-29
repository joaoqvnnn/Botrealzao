// membro_flow_6.js
const { jidNormalizedUser } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const AUTH_FOLDER = process.env.AUTH_FOLDER || './auth_info_baileys';
const AVISOS_FILE = path.join(AUTH_FOLDER, 'avisos_estoque.json');

const SEGURANCA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',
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
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\nIdentificamos um excesso de solicitações na sua conta.\nPor segurança, seu acesso foi temporariamente limitado.\n\n⏳ Tente novamente em: *${tempoFormatado}*\n\nO acesso será liberado automaticamente.`,
  MSG_BLOQUEIO_SAIDA:
    `🚫 *ACESSO REVOGADO*\n\nDetectamos que você saiu do nosso *Canal* ou *Grupo*.\n\nPara continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\nEntre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,
  MSG_AVISO_SALVO: (ativos, acao) =>
    `✅ *Preferências salvas!*\n\nAção: *${acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*\n\n` +
    (ativos.length > 0 ? `Produtos monitorados:\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}` : `Nenhum produto selecionado para aviso.`),
};

const rateLimitEstado = new Map();
const avisosEstoqueEstado = new Map();
const participacaoEstado = new Map();
const enquetesEstoque = new Map();

function formatarLabelProduto(p) {
  return `${p.nome} • Est: ${p.estoque}`;
}

function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

function btnReply(text, id) {
  return { buttonId: id, buttonText: { displayText: text }, type: 1 };
}

function carregarAvisosEstoque() {
  try {
    if (fs.existsSync(AVISOS_FILE)) {
      const data = JSON.parse(fs.readFileSync(AVISOS_FILE, 'utf8'));
      for (const [k, v] of Object.entries(data || {})) {
        avisosEstoqueEstado.set(k, v);
      }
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
  } catch (e) {
    return { noGrupo: false, noCanal: false, ok: false };
  }
}

async function revogarAcesso(sock, jid, userJid) {
  participacaoEstado.set(userJid, { verificado: false, ultimaVerificacao: Date.now() });
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_SAIDA });
}

// ============================================================================
// CENTRAL DE AVISOS (Enquete multi-seleção + persistência real)
// ============================================================================

async function enviarAvisoEstoque(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  const values = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(formatarLabelProduto);

  const pollMsg = await sock.sendMessage(jid, {
    poll: {
      name: `📦 Central de Avisos — Marque os produtos (pode marcar vários)`,
      values,
      selectableCount: values.length,
    },
  });

  if (pollMsg?.key?.id) {
    enquetesEstoque.set(pollMsg.key.id, { userJid, criadoEm: Date.now() });
  }

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));

  await sock.sendMessage(jid, {
    text:
      `📦 *CENTRAL DE AVISOS*\n\n` +
      `Marque *um ou mais produtos* na enquete acima e toque em *Votar/Enviar*.\n\n` +
      `Ativos atualmente (${ativos.length}):\n` +
      (ativos.length > 0 ? ativos.map(p => `✅ ${p.nome}`).join('\n') : '_Nenhum_') +
      `\n\nAção atual: *${estado.acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos'}*`,
    footer: SEGURANCA_CONFIG.LOJA_NOME,
    buttons: [
      btnReply('🔔 Ativar avisos', 'aviso_acao_ativar'),
      btnReply('🔕 Desativar avisos', 'aviso_acao_desativar'),
      btnReply('🏠 Menu Principal', 'menu_principal'),
    ],
  });
}

async function processarVotoEnquete(sock, msg, userJid) {
  try {
    const pollMsg = msg.message?.pollUpdateMessage;
    if (!pollMsg) return false;
    const pollId = pollMsg.pollCreationMessageKey?.id;
    if (!pollId) return false;

    const registro = enquetesEstoque.get(pollId);
    if (!registro) return false;

    let nomesSelecionados = [];
    try {
      const decrypted = await sock.decryptPollVote(msg);
      const opts = decrypted?.selectedOptions || [];
      nomesSelecionados = opts.map(o => (typeof o === 'string' ? o : o?.name)).filter(Boolean);
    } catch (e) {
      console.warn('[FLOW6] decryptPollVote falhou:', e.message);
      return true;
    }

    const idsSelecionados = [];
    for (const p of SEGURANCA_CONFIG.PRODUTOS_AVISO) {
      const label = formatarLabelProduto(p);
      if (nomesSelecionados.some(n => n === label || n.includes(p.nome) || n.includes(p.id))) {
        idsSelecionados.push(p.id);
      }
    }

    const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
    estado.produtosAtivos = idsSelecionados;
    avisosEstoqueEstado.set(userJid, estado);
    salvarAvisosEstoque();

    const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));
    const jid = msg.key.remoteJid;

    await sock.sendMessage(jid, {
      text:
        `✅ *Produtos marcados (${ativos.length}):*\n\n` +
        (ativos.length > 0 ? ativos.map(p => `📦 ${p.nome}`).join('\n') : '_Nenhum produto marcado_') +
        `\n\nEscolha a ação para os produtos marcados:`,
      footer: SEGURANCA_CONFIG.LOJA_NOME,
      buttons: [
        btnReply('🔔 Ativar avisos', 'aviso_acao_ativar'),
        btnReply('🔕 Desativar avisos', 'aviso_acao_desativar'),
        btnReply('🏠 Menu Principal', 'menu_principal'),
      ],
    });

    return true;
  } catch (e) {
    console.error('[FLOW6] Erro voto enquete:', e);
    return false;
  }
}

async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [], acao: 'ativar' };
  salvarAvisosEstoque();
  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));
  await sock.sendMessage(jid, {
    text: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos, estado.acao || 'ativar'),
    footer: SEGURANCA_CONFIG.LOJA_NOME,
    buttons: [
      btnReply('📦 Editar Avisos', 'menu_aviso_estoque'),
      btnReply('🏠 Menu Principal', 'menu_principal'),
    ],
  });
}

async function processarFluxoSeguranca(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  try {
    if (buttonId === 'menu_aviso_estoque') return enviarAvisoEstoque(sock, jid, userJid);

    if (buttonId === 'aviso_acao_ativar' || buttonId === 'aviso_ativar_todos') {
      const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
      if (buttonId === 'aviso_ativar_todos') {
        estado.produtosAtivos = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id);
      }
      estado.acao = 'ativar';
      avisosEstoqueEstado.set(userJid, estado);
      return salvarAvisos(sock, jid, userJid);
    }

    if (buttonId === 'aviso_acao_desativar' || buttonId === 'aviso_desativar_todos') {
      const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
      if (buttonId === 'aviso_desativar_todos') estado.produtosAtivos = [];
      estado.acao = 'desativar';
      avisosEstoqueEstado.set(userJid, estado);
      return salvarAvisos(sock, jid, userJid);
    }

    if (buttonId === 'aviso_continuar') return salvarAvisos(sock, jid, userJid);
    if (buttonId === 'menu_principal') return sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
  } catch (error) {
    console.error('[FLOW6] Erro:', error);
    try { await sock.sendMessage(jid, { text: '⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.' }); } catch (_) {}
  }
}

carregarAvisosEstoque();

module.exports = {
  processarFluxoSeguranca,
  processarVotoEnquete,
  verificarRateLimit,
  enviarBloqueioTemporario,
  verificarParticipacaoContinua,
  revogarAcesso,
  enviarAvisoEstoque,
  salvarAvisos,
  carregarAvisosEstoque,
  salvarAvisosEstoque,
  SEGURANCA_CONFIG,
  rateLimitEstado,
  avisosEstoqueEstado,
  participacaoEstado,
  enquetesEstoque,
};
