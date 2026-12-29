// membro_flow_6.js
// Fluxo 6: Aviso de Estoque + Bloqueios (Rate Limit e Saída de Grupo/Canal)
// Depende de: membro_flow_1 (verificação de acesso)

const { delay, jidNormalizedUser } = require('@whiskeysockets/baileys');

// ========== CONFIGURAÇÕES (virão do painel admin depois) ==========
const SEGURANCA_CONFIG = {
  LOJA_NOME: 'DOGUINHA STORE',

  // --- Rate Limit (anti-spam) ---
  // Máximo de mensagens permitidas dentro da janela de tempo
  RATE_LIMIT_MAX_MENSAGENS: 5,
  // Janela de tempo em segundos
  RATE_LIMIT_JANELA_SEGUNDOS: 10,
  // Tempo de bloqueio em segundos (ex: 8min 17s = 497s)
  RATE_LIMIT_BLOQUEIO_SEGUNDOS: 497,

  // --- Aviso de Estoque ---
  // Produtos disponíveis para aviso (virá do banco)
  PRODUTOS_AVISO: [
    { id: 'audible', nome: 'AUDIBLE [AUDIOLIVROS]', ativo: true },
    { id: 'netflix', nome: 'NETFLIX PREMIUM', ativo: true },
    { id: 'spotify', nome: 'SPOTIFY FAMÍLIA', ativo: true },
    { id: 'disney', nome: 'DISNEY+', ativo: true },
    { id: 'hbo', nome: 'HBO MAX', ativo: false },
    { id: 'prime', nome: 'PRIME VIDEO', ativo: true },
  ],

  // ========== MENSAGENS EDITÁVEIS ==========
  MSG_BLOQUEIO_TEMPORARIO: (tempoFormatado) =>
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\nIdentificamos um excesso de solicitações na sua conta.\nPor segurança, seu acesso foi temporariamente limitado.\n\n⏳ Tente novamente em: *${tempoFormatado}*\n\nO acesso será liberado automaticamente.`,

  MSG_BLOQUEIO_SAIDA: `🚫 *ACESSO REVOGADO*\n\nDetectamos que você saiu do nosso *Canal* ou *Grupo*.\n\nPara continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\nEntre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,

  MSG_AVISO_HEADER: `📦 *AVISO DE ESTOQUE*\n\nSelecione os produtos que deseja ser notificado quando voltarem ao estoque.`,
  MSG_AVISO_FOOTER: `Marque os produtos e clique em *Continuar* para salvar suas preferências.`,
  MSG_AVISO_BOTAO_CONTINUAR: `✅ Continuar`,
  MSG_AVISO_SALVO: (ativos) =>
    `✅ *Preferências salvas!*\n\nVocê será notificado quando os seguintes produtos voltarem ao estoque:\n\n${ativos.map(p => `📦 ${p.nome}`).join('\n')}`,
  MSG_AVISO_NENHUM: `⚠️ Você não selecionou nenhum produto. Suas preferências foram limpas.`,

  MSG_BOTAO_ATIVAR_TODOS: `✅ Ativar Todos`,
  MSG_BOTAO_DESATIVAR_TODOS: `❌ Desativar Todos`,
};

// ========== ESTADO EM MEMÓRIA (substituir por DB) ==========
// Mapeia userJid -> { mensagens: [timestamps], bloqueadoAte: number | null }
const rateLimitEstado = new Map();

// Mapeia userJid -> { produtosAtivos: [ids] }
const avisosEstoqueEstado = new Map();

// Mapeia userJid -> { verificado: boolean, ultimaVerificacao: number }
const participacaoEstado = new Map();

// ========== FUNÇÕES AUXILIARES ==========

/**
 * Formata segundos em "Xm Ys".
 */
function formatarTempo(segundos) {
  const min = Math.floor(segundos / 60);
  const seg = segundos % 60;
  return `${min}m ${seg.toString().padStart(2, '0')}s`;
}

// ========== 1. RATE LIMIT (ANTI-SPAM) ==========

/**
 * Verifica se o usuário está bloqueado por excesso de mensagens.
 * Se não estiver, atualiza o contador de mensagens na janela.
 * Retorna { bloqueado: bool, tempoRestante: number | null }.
 */
function verificarRateLimit(userJid) {
  const agora = Date.now();
  const estado = rateLimitEstado.get(userJid) || { mensagens: [], bloqueadoAte: null };

  // 1. Verificar se está bloqueado
  if (estado.bloqueadoAte && agora < estado.bloqueadoAte) {
    const tempoRestante = Math.ceil((estado.bloqueadoAte - agora) / 1000);
    return { bloqueado: true, tempoRestante };
  }

  // Se o bloqueio expirou, limpa
  if (estado.bloqueadoAte && agora >= estado.bloqueadoAte) {
    estado.bloqueadoAte = null;
    estado.mensagens = [];
  }

  // 2. Adicionar mensagem atual ao histórico
  estado.mensagens.push(agora);

  // 3. Filtrar apenas mensagens dentro da janela
  const janelaMs = SEGURANCA_CONFIG.RATE_LIMIT_JANELA_SEGUNDOS * 1000;
  estado.mensagens = estado.mensagens.filter(t => agora - t < janelaMs);

  // 4. Verificar se excedeu o limite
  if (estado.mensagens.length > SEGURANCA_CONFIG.RATE_LIMIT_MAX_MENSAGENS) {
    estado.bloqueadoAte = agora + SEGURANCA_CONFIG.RATE_LIMIT_BLOQUEIO_SEGUNDOS * 1000;
    estado.mensagens = [];
    rateLimitEstado.set(userJid, estado);
    return { bloqueado: true, tempoRestante: SEGURANCA_CONFIG.RATE_LIMIT_BLOQUEIO_SEGUNDOS };
  }

  rateLimitEstado.set(userJid, estado);
  return { bloqueado: false, tempoRestante: null };
}

/**
 * Envia a mensagem de bloqueio temporário com o timer.
 * Agenda atualizações automáticas da mensagem para "Xm Ys".
 */
async function enviarBloqueioTemporario(sock, jid, tempoRestante) {
  const msg = await sock.sendMessage(jid, {
    text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(tempoRestante)),
  });

  // Atualiza a mensagem a cada 30 segundos (opcional, para efeito "ao vivo")
  const intervalo = setInterval(async () => {
    const agora = Date.now();
    const estado = rateLimitEstado.get(jid);
    if (!estado || !estado.bloqueadoAte || agora >= estado.bloqueadoAte) {
      clearInterval(intervalo);
      // Opcional: editar mensagem final indicando liberação
      try {
        await sock.sendMessage(jid, {
          text: `✅ *Acesso liberado!* Você já pode continuar usando o bot.`,
          edit: msg.key,
        });
      } catch (e) { /* ignore */ }
      return;
    }
    const restante = Math.ceil((estado.bloqueadoAte - agora) / 1000);
    try {
      await sock.sendMessage(jid, {
        text: SEGURANCA_CONFIG.MSG_BLOQUEIO_TEMPORARIO(formatarTempo(restante)),
        edit: msg.key,
      });
    } catch (e) { /* ignore */ }
  }, 30000);
}

// ========== 2. VERIFICAÇÃO DE SAÍDA DO GRUPO/CANAL ==========

/**
 * Verifica se o usuário ainda está no Grupo e no Canal.
 * Se saiu de algum, revoga o acesso e envia mensagem.
 */
async function verificarParticipacaoContinua(sock, userJid, grupoJid, canalJid) {
  try {
    // Verificar grupo
    const grupos = await sock.groupFetchAllParticipating();
    let noGrupo = false;
    for (const [gJid, metadata] of Object.entries(grupos)) {
      if (gJid === grupoJid) {
        const membros = metadata.participants.map(p => jidNormalizedUser(p.id));
        noGrupo = membros.includes(jidNormalizedUser(userJid));
        break;
      }
    }

    // Verificar canal
    let noCanal = false;
    try {
      const canais = await sock.newsletterSubscribed();
      noCanal = canais.some(c => c.id === canalJid);
    } catch (e) {
      noCanal = false;
    }

    return { noGrupo, noCanal, ok: noGrupo && noCanal };
  } catch (error) {
    console.error('Erro ao verificar participação contínua:', error);
    return { noGrupo: false, noCanal: false, ok: false };
  }
}

/**
 * Marca o usuário como não verificado e envia mensagem de acesso revogado.
 */
async function revogarAcesso(sock, jid, userJid) {
  participacaoEstado.set(userJid, { verificado: false, ultimaVerificacao: Date.now() });
  await sock.sendMessage(jid, { text: SEGURANCA_CONFIG.MSG_BLOQUEIO_SAIDA });
}

// ========== 3. AVISO DE ESTOQUE (CHECKBOX GROUP) ==========

/**
 * Envia o formulário de Aviso de Estoque com checkbox group.
 * O Baileys 7.3.0 suporta nativeFlow com checkbox group via interactive.
 */
async function enviarAvisoEstoque(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };

  // Monta as opções com checkboxes baseadas no estado atual
  const opcoes = SEGURANCA_CONFIG.PRODUTOS_AVISO.map(produto => ({
    id: produto.id,
    title: produto.nome,
    selected: estado.produtosAtivos.includes(produto.id),
  }));

  // nativeFlow com checkbox group (Baileys 7.3.0)
  const botoes = [
    {
      type: 'quick_reply',
      text: SEGURANCA_CONFIG.MSG_BOTAO_ATIVAR_TODOS,
      id: 'aviso_ativar_todos',
    },
    {
      type: 'quick_reply',
      text: SEGURANCA_CONFIG.MSG_BOTAO_DESATIVAR_TODOS,
      id: 'aviso_desativar_todos',
    },
  ];

  // Envia primeiro como mensagem interativa (opções de seleção)
  await sock.sendMessage(jid, {
    interactive: {
      header: { text: '📦 Aviso de Estoque' },
      body: { text: SEGURANCA_CONFIG.MSG_AVISO_HEADER },
      footer: { text: SEGURANCA_CONFIG.MSG_AVISO_FOOTER },
      nativeFlow: {
        buttons: [
          ...opcoes.map(op => ({
            type: 'quick_reply',
            text: `${op.selected ? '✅' : '⬜'} ${op.title}`,
            id: `aviso_toggle_${op.id}`,
          })),
          ...botoes,
        ],
      },
    },
  });
}

/**
 * Alterna o estado de um produto no aviso de estoque.
 */
async function toggleAvisoProduto(sock, jid, userJid, produtoId) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };
  const index = estado.produtosAtivos.indexOf(produtoId);
  if (index >= 0) {
    estado.produtosAtivos.splice(index, 1);
  } else {
    estado.produtosAtivos.push(produtoId);
  }
  avisosEstoqueEstado.set(userJid, estado);
  await enviarAvisoEstoque(sock, jid, userJid);
}

/**
 * Ativa todos os avisos.
 */
async function ativarTodosAvisos(sock, jid, userJid) {
  avisosEstoqueEstado.set(userJid, {
    produtosAtivos: SEGURANCA_CONFIG.PRODUTOS_AVISO.map(p => p.id),
  });
  await enviarAvisoEstoque(sock, jid, userJid);
}

/**
 * Desativa todos os avisos.
 */
async function desativarTodosAvisos(sock, jid, userJid) {
  avisosEstoqueEstado.set(userJid, { produtosAtivos: [] });
  await enviarAvisoEstoque(sock, jid, userJid);
}

/**
 * Salva as preferências e envia confirmação.
 */
async function salvarAvisos(sock, jid, userJid) {
  const estado = avisosEstoqueEstado.get(userJid) || { produtosAtivos: [] };

  if (estado.produtosAtivos.length === 0) {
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

  const ativos = SEGURANCA_CONFIG.PRODUTOS_AVISO.filter(p => estado.produtosAtivos.includes(p.id));
  await sock.sendMessage(jid, {
    interactive: {
      body: SEGURANCA_CONFIG.MSG_AVISO_SALVO(ativos),
      nativeFlow: {
        buttons: [
          { type: 'quick_reply', text: '📦 Editar Avisos', id: 'menu_aviso_estoque' },
          { type: 'quick_reply', text: '🏠 Menu Principal', id: 'menu_principal' },
        ],
      },
    },
  });

  // Em produção: salvar no banco de dados
  console.log(`[AVISO ESTOQUE] Usuário ${userJid} salvou preferências:`, estado.produtosAtivos);
}

// ========== HANDLER PRINCIPAL DO FLUXO 6 ==========

/**
 * Processa todas as interações do fluxo de Aviso de Estoque e Segurança.
 */
async function processarFluxoSeguranca(sock, jid, userJid, buttonId, textoRecebido, usuario) {
  // --- 1. Clique em "Aviso de Estoque" no menu principal ---
  if (buttonId === 'menu_aviso_estoque') {
    await enviarAvisoEstoque(sock, jid, userJid);
    return;
  }

  // --- 2. Toggle de um produto ---
  if (buttonId && buttonId.startsWith('aviso_toggle_')) {
    const produtoId = buttonId.replace('aviso_toggle_', '');
    await toggleAvisoProduto(sock, jid, userJid, produtoId);
    return;
  }

  // --- 3. Ativar todos ---
  if (buttonId === 'aviso_ativar_todos') {
    await ativarTodosAvisos(sock, jid, userJid);
    return;
  }

  // --- 4. Desativar todos ---
  if (buttonId === 'aviso_desativar_todos') {
    await desativarTodosAvisos(sock, jid, userJid);
    return;
  }

  // --- 5. Salvar preferências (botão "Continuar") ---
  if (buttonId === 'aviso_continuar') {
    await salvarAvisos(sock, jid, userJid);
    return;
  }

  // --- 6. Menu Principal ---
  if (buttonId === 'menu_principal') {
    await sock.sendMessage(jid, { text: '🏠 Voltando ao menu principal...' });
    return;
  }
}

// ========== EXPORT ==========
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
