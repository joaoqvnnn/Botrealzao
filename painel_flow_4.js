// painel_flow_4.js
// ============================================================================
// PAINEL 4 — MENSAGENS, BOTÕES, LINKS E CANAIS EDITÁVEIS
// ============================================================================

const { Markup } = require('telegraf');
const adminStore = require('./admin_store');

// Fluxos (para sincronizar mensagens/botões em memória)
let flow1 = null, flow2 = null, flow3 = null, flow4 = null, flow5 = null, flow6 = null;
try { flow1 = require('./membro_flow_1'); } catch (_) {}
try { flow2 = require('./membro_flow_2'); } catch (_) {}
try { flow3 = require('./membro_flow_3'); } catch (_) {}
try { flow4 = require('./membro_flow_4'); } catch (_) {}
try { flow5 = require('./membro_flow_5'); } catch (_) {}
try { flow6 = require('./membro_flow_6'); } catch (_) {}

// Estados de digitação do admin no painel 4
const estadosAdminP4 = new Map();

let H = null;

// ============================================================================
// DEFAULTS DE MENSAGENS (placeholders entre {})
// ============================================================================

const DEFAULTS_MSG = {
  // -------- Fluxo 1 --------
  f1_acesso_restrito:
    `🔒 *ACESSO RESTRITO*\n\n` +
    `Para utilizar nosso serviço é obrigatório se inscrever no nosso *Canal* e no nosso *Grupo*.\n\n` +
    `1️⃣ Entre no Canal\n` +
    `2️⃣ Entre no Grupo\n\n` +
    `⚡ A liberação é automática assim que você entrar nos dois!`,

  f1_nao_inscrito:
    `⚠️ *Verificação pendente*\n\n` +
    `{faltando}` +
    `\nEntre nos locais indicados acima e toque em *Verificar Participação* novamente.`,

  f1_bem_vindo:
    `🎉 *BEM-VINDO(A) À {loja}!*\n` +
    `🙆. {nome}\n` +
    `👤 *NÚMERO:* {numero}\n` +
    `💰 *SALDO:* R$ {saldo}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `🚀 *STREAMINGS COM PREÇO DE REVENDA!*\n\n` +
    `Tenha acesso a contas de diversos serviços com preços especiais para uso próprio ou revenda. 💰\n\n` +
    `⚠️ Reembolso somente em saldo no bot.`,

  f1_bloqueio_temp:
    `🚫 *ACESSO TEMPORARIAMENTE BLOQUEADO*\n\n` +
    `Identificamos um excesso de solicitações na sua conta.\n` +
    `Por segurança, seu acesso foi temporariamente limitado.\n\n` +
    `⏳ Tente novamente em: *{tempo}*\n\n` +
    `O acesso será liberado automaticamente.`,

  f1_bloqueio_saida:
    `🚫 *ACESSO REVOGADO*\n\n` +
    `Detectamos que você saiu do nosso *Canal* ou *Grupo*.\n\n` +
    `Para continuar usando nossos serviços, é obrigatório permanecer inscrito em ambos.\n\n` +
    `Entre novamente no Canal e no Grupo e clique em *Verificar Participação*.`,

  f1_erro_generico:
    `⚠️ Ocorreu um erro ao processar sua solicitação. Tente novamente.`,

  f1_links_nao_configurados:
    `⚠️ O administrador ainda não configurou o Canal e o Grupo. Tente novamente mais tarde.`,

  // -------- Fluxo 2 — PIX --------
  f2_menu_pix:
    `💸 *MENU DE OPÇÕES DE PIX* 💸\n\n` +
    `Escolha um dos valores disponíveis para recarregar sua conta ou selecione "Digite outro valor" para inserir um valor personalizado.`,

  f2_gerando:
    `⏳ *Gerando pagamento...*\n\nAguarde um momento enquanto criamos seu PIX.`,

  f2_gerado:
    `✅ *Pagamento gerado com sucesso!*`,

  f2_pendente:
    `⚠️ *PAGAMENTO PENDENTE!*\n\n` +
    `Desculpe, você já possui um pagamento em aberto.\n` +
    `Pague a cobrança anterior ou aguarde o vencimento para gerar um novo pagamento.\n\n` +
    `🆔 *ID:* {id}\n` +
    `💰 *Valor:* R$ {valor}`,

  f2_pix_info:
    `💰 *ADICIONAR SALDO COM PIX AUTOMÁTICO* 💠\n\n` +
    `⚠️ Você está prestes a adicionar saldo ao bot!\n\n` +
    `Escaneie o QR Code acima ou utilize o código PIX enviado abaixo.\n\n` +
    `O PIX expira em {expiracao} minutos.\n\n` +
    `O saldo será creditado automaticamente após a confirmação do pagamento.\n\n` +
    `⚠️ *ADICIONE APENAS O QUE FOR USAR!*\n` +
    `Não realizamos reembolsos.\n\n` +
    `━━━━━━━━❪❃❫━━━━━━━━\n` +
    `🆔 *ID da Compra:* {id}\n` +
    `💰 *Valor:* R$ {valor}\n` +
    `📅 *Vencimento:* {vencimento}\n` +
    `━━━━━━━━❪❃❫━━━━━━━━\n\n` +
    `🔑 *O código PIX foi enviado abaixo para facilitar o pagamento!*`,

  f2_codigo_pronto:
    `📋 *Seu código de pagamento está pronto.*\n\nClique abaixo para copiar.`,

  f2_digitar_valor:
    `💰 *ADICIONAR SALDO*\n\n` +
    `Qual valor deseja recarregar?\n\n` +
    `Informe um valor entre R$ {min} e R$ {max}.\n\n` +
    `Digite o valor desejado abaixo.\n\n⏳ Aguardando sua resposta...`,

  f2_valor_invalido:
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ {min} e R$ {max}.`,

  f2_cancelado:
    `❌ *Operação cancelada com sucesso.*\n\nNada foi descontado do seu saldo.`,

  // -------- Fluxo 3 — Premium --------
  f3_lista_title: `📁 Ver Serviços`,
  f3_lista_body:
    `👇 *Clique em Ver Serviços e confira nossas assinaturas premium!* 📺 🎧\n\n` +
    `💎 Qualidade, variedade e preços especiais em um só lugar!`,
  f3_lista_footer: `DOGUINHA STORE`,
  f3_lista_botao: `📁 Ver Serviços`,

  f3_detalhe:
    `🛍️ *SERVIÇO:* {nome} 🛍️\n\n` +
    `├💸┤ *VALOR:* R$ {preco}\n` +
    `├💰┤ *SEU SALDO:* R$ {saldo}\n` +
    `└📦┘ *ESTOQUE:* {estoque}`,

  f3_confirmacao:
    `🛍️ *CONFIRMAÇÃO DO PEDIDO*\n\n` +
    `📦 Produto: {nome}\n` +
    `💰 Valor: R$ {preco}\n` +
    `👛 Seu saldo: R$ {saldo}\n\n` +
    `━━━━━━━━━━━━━━━━━━\nDeseja confirmar a compra?\n\n` +
    `Ao confirmar, o valor será descontado automaticamente da sua carteira.`,

  f3_compra_sucesso:
    `🎉 *COMPRA REALIZADA COM SUCESSO!*\n\n` +
    `📦 Produto: {nome}\n` +
    `💰 Valor pago: R$ {preco}\n` +
    `👛 Saldo restante: R$ {saldoRestante}\n\n` +
    `━━━━━━━━━━━━━━━━━━\n✅ Seu produto está sendo processado para entrega.\n\n` +
    `Obrigado por comprar na {loja}! 🐶`,

  f3_compra_cancelada: `❌ *Compra cancelada com sucesso.*\n\nSeu saldo não foi descontado.`,
  f3_saldo_insuficiente: `⚠️ *Saldo insuficiente!*\n\nVocê não tem saldo suficiente para realizar esta compra. Adicione saldo e tente novamente.`,
  f3_estoque_esgotado: `⚠️ *Estoque esgotado!*\n\nEste produto não está mais disponível.`,

  f3_pedir_codigo:
    `📧 *Digite o código que enviei por e-mail para receber seu produto.*\n\nToque no botão abaixo para validar o código.`,

  f3_codigo_incorreto:
    `❌ *Código incorreto.*\n\nVocê ainda tem {tentativas} tentativa(s).\nToque abaixo e digite o novo código.`,

  f3_codigo_expirado: `⏰ *Código expirado.*\n\nVamos recomeçar quando quiser.`,

  f3_email_confirmado:
    `✅ *E-mail confirmado!*\n\nSua identidade foi validada com sucesso.\nSuas credenciais foram enviadas para seu e-mail cadastrado.\nE-mail: {email}`,

  // -------- Fluxo 4 — Conta & Bônus --------
  f4_minha_conta:
    `📋 *SUA CONTA*\n━━━━━━━━━━━━━━\n` +
    `👤 Nome: {nome}\n` +
    `🆔 Telegram ID: {telegramId}\n` +
    `📱 Número: {numero}\n\n` +
    `📢 Indicador: {indicador}\n` +
    `🏷 Cargo: {cargo}\n` +
    `💰 Saldo: R$ {saldo}\n` +
    `💎 Bônus: R$ {bonus}`,

  f4_historico_caption:
    `🛍️ *Histórico de Compras*\n\nSegue em anexo o PDF com todas as suas compras e credenciais.`,

  f4_historico_vazio:
    `🛍️ *Histórico de Compras*\n\nVocê ainda não realizou nenhuma compra.`,

  f4_bonus_sem_saldo: `⚠️ *SALDO INSUFICIENTE!*\n💎 Seu bônus atual: R$ 0,00`,

  f4_bonus_pergunta:
    `💎 *RESGATAR BÔNUS*\n\n` +
    `⏳ Você possui R$ {bonus} em bônus.\n\n` +
    `Informe a quantidade que deseja converter em saldo.\n\n` +
    `Você tem {segundos} segundos para responder.`,

  f4_bonus_cancelado: `❌ *Operação cancelada com sucesso.*\n\nNada foi creditado ao seu saldo.`,
  f4_bonus_expirado: `⏰ *Bônus expirado.*\n\nTente gerar novamente.`,
  f4_bonus_invalido: `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ 0,01 e R$ {bonus}.`,

  f4_bonus_convertido:
    `🎉 *BÔNUS CONVERTIDO COM SUCESSO!*\n\n` +
    `💰 Valor convertido: R$ {convertido}\n` +
    `👛 Saldo anterior: R$ {saldoAnterior}\n` +
    `💳 Saldo atual: R$ {saldoAtual}\n\n` +
    `✅ O valor já está disponível para utilização!`,

  // -------- Fluxo 5 — Associados & Suporte --------
  f5_area_associados:
    `🤝 *ÁREA DE ASSOCIADOS*\n\n` +
    `🔗 *Seu link exclusivo está pronto!*\n` +
    `Toque no botão *📋 Copiar Link de Indicação* abaixo para copiar.\n\n` +
    `💰 *Comissões disponíveis:* R$ {comissoes}\n\n` +
    `Compartilhe seu link e acumule comissões através das compras realizadas pelos seus indicados!`,

  f5_sem_comissao: `💵 *Você não possui comissões disponíveis para conversão.*`,

  f5_comissao_insuficiente:
    `⚠️ *Comissão insuficiente.*\n\nVocê precisa de pelo menos R$ {min} em comissões para converter.`,

  f5_converter_pergunta:
    `💵 *CONVERTER COMISSÃO*\n\n` +
    `💰 Comissões disponíveis: R$ {comissao}\n\n` +
    `Digite o valor que deseja converter em saldo (mínimo R$ 1,00) ou toque em *Converter Tudo*:`,

  f5_valor_invalido_comissao:
    `⚠️ *Valor inválido.*\n\nDigite um valor entre R$ 1,00 e R$ {comissao}.`,

  f5_conversao_sucesso:
    `🎉 *COMISSÃO CONVERTIDA COM SUCESSO!*\n\n` +
    `💰 Valor convertido: R$ {convertido}\n` +
    `👛 Saldo anterior: R$ {saldoAnterior}\n` +
    `💳 Saldo atual: R$ {saldoAtual}\n\n` +
    `✅ O valor já está disponível para utilização!`,

  f5_conversao_cancelada: `❌ *Operação cancelada com sucesso.*\n\nNenhuma comissão foi convertida.`,

  f5_suporte:
    `🆘 *CENTRAL DE ATENDIMENTO*\n\n` +
    `Precisa de ajuda? Nossa equipe está disponível para atender você.\n\n` +
    `Clique no botão abaixo para falar diretamente com o suporte.`,

  f5_suporte_botao: `💬 Falar com Suporte ({tipo})`,

  // -------- Fluxo 6 — Avisos & Segurança --------
  f6_aviso_salvo:
    `✅ *Preferências salvas!*\n\n` +
    `Ação: *{acao}*\n\n` +
    `{produtos}`,

  f6_aviso_nenhum: `⚠️ Você não selecionou nenhum produto. Suas preferências foram limpas.`,

  // -------- Canal / Fake / Abastecimento --------
  canal_abastecimento_template:
    `🛍 LOGIN COMPRADO\n\n` +
    `👤 Usuário: {usuario}\n` +
    `📺 Serviço: {produto}\n` +
    `💰 Valor: {valor}\n` +
    `📅 {data} {hora}`,

  fake_venda_template:
    `🛒 *NOVA VENDA!*\n\n📦 {produto}\n💰 R$ {valor}\n✅ Entrega automática!`,

  fake_pix_template:
    `💸 *PIX RECEBIDO!*\n\n💰 R$ {valor}\n⚡ Saldo creditado automaticamente!`,
};

// ============================================================================
// DEFAULTS DE BOTÕES (label + url opcional)
// ============================================================================

const DEFAULTS_BTN = {
  // Menu principal
  menu_adicionar_saldo: { text: '💸 Adicionar Saldo', url: '' },
  menu_assinaturas: { text: '📁 Assinaturas Premium', url: '' },
  menu_minha_conta: { text: '📋 Minha Conta', url: '' },
  menu_associados: { text: '🤝 Área de Associados', url: '' },
  menu_suporte: { text: '🆘 Contato de Suporte', url: '' },
  menu_aviso_estoque: { text: '📦 Aviso de Estoque', url: '' },
  menu_principal: { text: '🏠 Menu Principal', url: '' },

  // Acesso restrito
  btn_entrar_canal: { text: '📢 Entrar no Canal', url: '' },
  btn_entrar_grupo: { text: '👥 Entrar no Grupo', url: '' },
  btn_verificar_participacao: { text: '✅ Verificar Participação', url: '' },

  // PIX
  pix_digitar_valor: { text: '✏️ Digitar outro valor', url: '' },
  pix_cancelar: { text: '❌ Cancelar', url: '' },
  menu_pix: { text: '💸 Menu PIX', url: '' },
  btn_copiar_pix: { text: '📋 Copiar código', url: '' },

  // Premium
  'prefix:premium_comprar_': { text: '🛒 Comprar', url: '' },
  'prefix:premium_confirmar_': { text: '✅ Confirmar Compra', url: '' },
  premium_cancelar: { text: '❌ Cancelar', url: '' },
  'prefix:premium_ativar_': { text: '🔗 Ativar Produto', url: '' },
  'prefix:premium_credenciais_': { text: '🔑 Ver Credenciais', url: '' },
  premium_validar_codigo: { text: '🔢 Validar Código', url: '' },
  premium_tentar_novamente: { text: '🔄 Tentar Novamente', url: '' },
  premium_confirmar_cadastro: { text: '✅ Ativar Credenciais', url: '' },
  premium_toggle_senha: { text: '👁️ Mostrar/Ocultar Senha', url: '' },
  premium_cancelar_credenciais: { text: '❌ Cancelar', url: '' },

  // Conta
  conta_minhas_compras: { text: '🛍️ Minhas Compras', url: '' },
  conta_resgatar_bonus: { text: '💎 Resgatar Bônus', url: '' },
  conta_cancelar_bonus: { text: '❌ Cancelar', url: '' },

  // Associados
  associados_converter_comissao: { text: '💵 Converter Comissão', url: '' },
  associados_converter_tudo: { text: '✅ Converter Tudo', url: '' },
  associados_cancelar_comissao: { text: '❌ Cancelar', url: '' },
  btn_copiar_link_indicacao: { text: '📋 Copiar Link de Indicação', url: '' },
  btn_suporte_falar: { text: '💬 Falar com Suporte', url: '' },

  // Avisos
  aviso_ativar: { text: '🔔 Ativar avisos', url: '' },
  aviso_desativar: { text: '🔕 Desativar avisos', url: '' },
};

// ============================================================================
// HELPERS DE CONFIG
// ============================================================================

function getMsg(key) {
  const cfg = adminStore.getConfig();
  const custom = cfg?.mensagens?.[key];
  if (typeof custom === 'string' && custom.trim() !== '') return custom;
  return DEFAULTS_MSG[key] || '';
}

function setMsg(key, val) {
  const cfg = adminStore.getConfig();
  if (!cfg.mensagens) cfg.mensagens = {};
  cfg.mensagens[key] = val;
  adminStore.setConfigPath('mensagens', cfg.mensagens);
}

function resetMsg(key) {
  const cfg = adminStore.getConfig();
  if (cfg.mensagens && cfg.mensagens[key] !== undefined) {
    delete cfg.mensagens[key];
    adminStore.setConfigPath('mensagens', cfg.mensagens);
  }
}

function getBtnCfg(id) {
  const cfg = adminStore.getConfig();
  const b = cfg?.botoes?.map?.[id] || cfg?.botoes?.[id];
  if (b && typeof b === 'object') return b;
  if (DEFAULTS_BTN[id]) return DEFAULTS_BTN[id];
  // procura prefixo
  for (const k of Object.keys(DEFAULTS_BTN)) {
    if (k.startsWith('prefix:') && id.startsWith(k.slice(7))) {
      return DEFAULTS_BTN[k];
    }
  }
  return { text: '', url: '' };
}

function setBtnCfg(id, patch) {
  const cfg = adminStore.getConfig();
  if (!cfg.botoes || typeof cfg.botoes !== 'object') cfg.botoes = {};
  if (!cfg.botoes.map) cfg.botoes.map = {};
  const atual = cfg.botoes.map[id] || getBtnCfg(id);
  cfg.botoes.map[id] = { ...atual, ...patch };
  adminStore.setConfigPath('botoes', cfg.botoes);
}

function resetBtnCfg(id) {
  const cfg = adminStore.getConfig();
  if (cfg.botoes?.map && cfg.botoes.map[id]) {
    delete cfg.botoes.map[id];
    adminStore.setConfigPath('botoes', cfg.botoes);
  }
}

// Resolve label para os fluxos (exato -> prefixo -> fallback)
function obterLabelBotao(id, fallback = '') {
  try {
    const cfg = adminStore.getConfig();
    const map = cfg?.botoes?.map || {};
    if (map[id]?.text) return map[id].text;
    for (const k of Object.keys(map)) {
      if (id && id.startsWith(k) && map[k]?.text) return map[k].text;
    }
    for (const k of Object.keys(DEFAULTS_BTN)) {
      if (k.startsWith('prefix:') && id && id.startsWith(k.slice(7))) {
        return map[k]?.text || DEFAULTS_BTN[k].text || fallback;
      }
    }
    if (DEFAULTS_BTN[id]?.text) return map[id]?.text || DEFAULTS_BTN[id].text;
  } catch (_) {}
  return fallback;
}

function obterUrlBotao(id, fallback = '') {
  try {
    const cfg = adminStore.getConfig();
    const map = cfg?.botoes?.map || {};
    if (map[id]?.url) return map[id].url;
    for (const k of Object.keys(map)) {
      if (id && id.startsWith(k) && map[k]?.url) return map[k].url;
    }
    if (DEFAULTS_BTN[id]?.url) return DEFAULTS_BTN[id].url;
  } catch (_) {}
  return fallback;
}

// ============================================================================
// RENDER DE TEMPLATES
// ============================================================================

function render(tpl, vars = {}) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => {
    return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m;
  });
}

function money(c) {
  return ((Number(c) || 0) / 100).toFixed(2).replace('.', ',');
}

// ============================================================================
// SINCRONIZAÇÃO COM OS FLUXOS EM MEMÓRIA
// ============================================================================

function sincronizarComFluxos() {
  const cfg = adminStore.getConfig();
  const loja = cfg?.loja?.nome || 'DOGUINHA STORE';

  // ---------------- FLOW 1 ----------------
  if (flow1?.CONFIG) {
    flow1.CONFIG.LOJA_NOME = loja;
    flow1.CONFIG.CANAL_LINK = cfg.CANAL_LINK || cfg.links?.canalLink || flow1.CONFIG.CANAL_LINK || '';
    flow1.CONFIG.GRUPO_LINK = cfg.GRUPO_LINK || cfg.links?.grupoLink || flow1.CONFIG.GRUPO_LINK || '';
    flow1.CONFIG.MSG_ACESSO_RESTRITO = getMsg('f1_acesso_restrito');
    flow1.CONFIG.MSG_LINKS_NAO_CONFIGURADOS = getMsg('f1_links_nao_configurados');
    flow1.CONFIG.MSG_ERRO_GENERICO = getMsg('f1_erro_generico');

    flow1.CONFIG.MSG_NAO_INSCRITO = (faltando = {}) => {
      const partes = [];
      if (faltando.canal) partes.push('❌ Você ainda não entrou no *Canal*.');
      if (faltando.grupo) partes.push('❌ Você ainda não entrou no *Grupo*.');
      return render(getMsg('f1_nao_inscrito'), {
        faltando: partes.join('\n') + (partes.length ? '\n' : ''),
      });
    };

    flow1.CONFIG.MSG_BEM_VINDO = (nome, numero, saldo) =>
      render(getMsg('f1_bem_vindo'), {
        nome: nome || 'Usuário',
        numero: numero || '-',
        saldo: money(saldo),
        loja,
      });

    // Botões do menu principal
    if (Array.isArray(flow1.CONFIG.BOTOES_MENU)) {
      flow1.CONFIG.BOTOES_MENU = flow1.CONFIG.BOTOES_MENU.map(b => ({
        ...b,
        text: obterLabelBotao(b.id, b.text),
      }));
    }
  }

  // ---------------- FLOW 2 (PIX) ----------------
  if (flow2?.PIX_CONFIG) {
    const P = flow2.PIX_CONFIG;
    P.PIX_NOME = cfg?.pix?.nome || P.PIX_NOME;
    P.PIX_KEY = cfg?.pix?.chave || P.PIX_KEY;
    P.PIX_CIDADE = cfg?.pix?.cidade || P.PIX_CIDADE;
    if (Array.isArray(cfg?.pix?.valoresMenu) && cfg.pix.valoresMenu.length) {
      P.VALORES_MENU = cfg.pix.valoresMenu;
    }
    if (typeof cfg?.pix?.valorMinimo === 'number') P.VALOR_MINIMO = cfg.pix.valorMinimo;
    if (typeof cfg?.pix?.valorMaximo === 'number') P.VALOR_MAXIMO = cfg.pix.valorMaximo;
    if (typeof cfg?.pix?.expiracaoMinutos === 'number') P.EXPIRACAO_MINUTOS = cfg.pix.expiracaoMinutos;

    P.MSG_MENU_PIX = getMsg('f2_menu_pix');
    P.MSG_GERANDO_PAGAMENTO = getMsg('f2_gerando');
    P.MSG_PAGAMENTO_GERADO = getMsg('f2_gerado');
    P.MSG_PAGAMENTO_PENDENTE = (id, valor) =>
      render(getMsg('f2_pendente'), { id, valor: money(valor) });
    P.MSG_PIX_INFO = (id, valor, vencimento, expiracaoMin) =>
      render(getMsg('f2_pix_info'), { id, valor: money(valor), vencimento, expiracao: expiracaoMin });
    P.MSG_CODIGO_PRONTO = getMsg('f2_codigo_pronto');
    P.MSG_DIGITAR_VALOR = (min, max) =>
      render(getMsg('f2_digitar_valor'), { min: money(min), max: money(max) });
    P.MSG_VALOR_INVALIDO = (min, max) =>
      render(getMsg('f2_valor_invalido'), { min: money(min), max: money(max) });
    P.MSG_CANCELADO = getMsg('f2_cancelado');

    P.BOTAO_DIGITAR_OUTRO = obterLabelBotao('pix_digitar_valor', P.BOTAO_DIGITAR_OUTRO);
    P.BOTAO_MENU_PRINCIPAL = obterLabelBotao('menu_principal', P.BOTAO_MENU_PRINCIPAL);
    P.BOTAO_MENU_PIX = obterLabelBotao('menu_pix', P.BOTAO_MENU_PIX);
    P.BOTAO_COPIAR_PIX = obterLabelBotao('btn_copiar_pix', P.BOTAO_COPIAR_PIX);
    P.BOTAO_CANCELAR = obterLabelBotao('pix_cancelar', P.BOTAO_CANCELAR);
  }

  // ---------------- FLOW 3 (PREMIUM) ----------------
  if (flow3?.PREMIUM_CONFIG) {
    const R = flow3.PREMIUM_CONFIG;
    R.MSG_LISTA_TITLE = getMsg('f3_lista_title');
    R.MSG_LISTA_BODY = getMsg('f3_lista_body');
    R.MSG_LISTA_FOOTER = getMsg('f3_lista_footer');
    R.MSG_LISTA_BOTAO = getMsg('f3_lista_botao');

    R.MSG_DETALHE = (nome, preco, saldo, estoque) =>
      render(getMsg('f3_detalhe'), { nome, preco: money(preco), saldo: money(saldo), estoque });
    R.MSG_CONFIRMACAO = (nome, preco, saldo) =>
      render(getMsg('f3_confirmacao'), { nome, preco: money(preco), saldo: money(saldo) });
    R.MSG_COMPRA_SUCESSO = (nome, preco, saldoRestante) =>
      render(getMsg('f3_compra_sucesso'), { nome, preco: money(preco), saldoRestante: money(saldoRestante), loja });
    R.MSG_COMPRA_CANCELADA = getMsg('f3_compra_cancelada');
    R.MSG_SALDO_INSUFICIENTE = getMsg('f3_saldo_insuficiente');
    R.MSG_ESTOQUE_ESGOTADO = getMsg('f3_estoque_esgotado');
    R.MSG_PEDIR_CODIGO = getMsg('f3_pedir_codigo');
    R.MSG_CODIGO_INCORRETO = (tentativas) => render(getMsg('f3_codigo_incorreto'), { tentativas });
    R.MSG_CODIGO_EXPIRADO = getMsg('f3_codigo_expirado');
    R.MSG_EMAIL_CONFIRMADO = (email) => render(getMsg('f3_email_confirmado'), { email });
  }

  // ---------------- FLOW 4 (CONTA) ----------------
  if (flow4?.CONTA_CONFIG) {
    const C = flow4.CONTA_CONFIG;
    C.LOJA_NOME = loja;
    C.MSG_MINHA_CONTA = (d) =>
      render(getMsg('f4_minha_conta'), {
        nome: d.nome || '-',
        telegramId: d.telegramId || '-',
        numero: d.numero || '-',
        indicador: d.indicador || '-',
        cargo: d.cargo || 'Cliente',
        saldo: money(d.saldo),
        bonus: money(d.bonus),
      });
    C.MSG_HISTORICO_CAPTION = getMsg('f4_historico_caption');
    C.MSG_HISTORICO_VAZIO_CAPTION = getMsg('f4_historico_vazio');
    C.MSG_RESGATAR_BONUS_SEM_SALDO = getMsg('f4_bonus_sem_saldo');
    C.MSG_RESGATAR_BONUS_PERGUNTA = (bonus) =>
      render(getMsg('f4_bonus_pergunta'), {
        bonus: money(bonus),
        segundos: C.TIMEOUT_BONUS_SEGUNDOS || 80,
      });
    C.MSG_BONUS_CANCELADO = getMsg('f4_bonus_cancelado');
    C.MSG_BONUS_EXPIRADO = getMsg('f4_bonus_expirado');
    C.MSG_BONUS_VALOR_INVALIDO = (bonus) =>
      render(getMsg('f4_bonus_invalido'), { bonus: money(bonus) });
    C.MSG_BONUS_CONVERTIDO = (convertido, saldoAnterior, saldoAtual) =>
      render(getMsg('f4_bonus_convertido'), {
        convertido: money(convertido),
        saldoAnterior: money(saldoAnterior),
        saldoAtual: money(saldoAtual),
      });
  }

  // ---------------- FLOW 5 (ASSOCIADOS) ----------------
  if (flow5?.ASSOCIADOS_CONFIG) {
    const A = flow5.ASSOCIADOS_CONFIG;
    A.LOJA_NOME = loja;
    A.SUPORTE_LINK = cfg?.loja?.suporteLink || A.SUPORTE_LINK;
    A.SUPORTE_TIPO = cfg?.loja?.suporteTipo || A.SUPORTE_TIPO;
    if (cfg?.afiliados?.minConversao) A.MIN_COMISSAO_CONVERSAO = cfg.afiliados.minConversao;

    A.MSG_AREA_ASSOCIADOS = (comissoes) =>
      render(getMsg('f5_area_associados'), { comissoes: money(comissoes) });
    A.MSG_SEM_COMISSAO = getMsg('f5_sem_comissao');
    A.MSG_COMISSAO_INSUFICIENTE = (min) =>
      render(getMsg('f5_comissao_insuficiente'), { min: money(min) });
    A.MSG_CONVERTER_PERGUNTA = (comissao) =>
      render(getMsg('f5_converter_pergunta'), { comissao: money(comissao) });
    A.MSG_VALOR_INVALIDO_COMISSAO = (comissao) =>
      render(getMsg('f5_valor_invalido_comissao'), { comissao: money(comissao) });
    A.MSG_CONVERSAO_SUCESSO = (convertido, saldoAnterior, saldoAtual) =>
      render(getMsg('f5_conversao_sucesso'), {
        convertido: money(convertido),
        saldoAnterior: money(saldoAnterior),
        saldoAtual: money(saldoAtual),
      });
    A.MSG_CONVERSAO_CANCELADA = getMsg('f5_conversao_cancelada');
    A.MSG_SUPORTE = getMsg('f5_suporte');
    A.MSG_SUPORTE_BOTAO = (tipo) => render(getMsg('f5_suporte_botao'), { tipo });
  }

  // ---------------- FLOW 6 (AVISOS/SEGURANÇA) ----------------
  if (flow6?.SEGURANCA_CONFIG) {
    const S = flow6.SEGURANCA_CONFIG;
    S.LOJA_NOME = loja;
    S.MSG_AVISO_SALVO = (ativos, acao) =>
      render(getMsg('f6_aviso_salvo'), {
        acao: acao === 'desativar' ? 'Desativar avisos' : 'Ativar avisos',
        produtos: ativos.length
          ? ativos.map(p => `📦 ${p.nome}`).join('\n')
          : getMsg('f6_aviso_nenhum'),
      });
    S.MSG_BLOQUEIO_TEMPORARIO = (tempo) =>
      render(getMsg('f1_bloqueio_temp'), { tempo });
    S.MSG_BLOQUEIO_SAIDA = getMsg('f1_bloqueio_saida');
  }

  console.log('[PAINEL4] Mensagens e botões sincronizados com os fluxos.');
}

// ============================================================================
// CATEGORIAS E ITENS DO PAINEL
// ============================================================================

const CATEGORIAS = [
  {
    id: 'f1',
    label: '🔒 Fluxo 1 — Acesso & Menu',
    itens: [
      { key: 'f1_acesso_restrito', label: '🔒 Acesso Restrito', vars: 'Nenhuma' },
      { key: 'f1_nao_inscrito', label: '⚠️ Não Inscrito', vars: '{faltando}' },
      { key: 'f1_bem_vindo', label: '🎉 Bem-vindo / Menu Principal', vars: '{loja} {nome} {numero} {saldo}' },
      { key: 'f1_bloqueio_temp', label: '🚫 Bloqueio Temporário', vars: '{tempo}' },
      { key: 'f1_bloqueio_saida', label: '🚪 Bloqueio por Saída', vars: 'Nenhuma' },
      { key: 'f1_erro_generico', label: '⚠️ Erro Genérico', vars: 'Nenhuma' },
      { key: 'f1_links_nao_configurados', label: '🔗 Links não configurados', vars: 'Nenhuma' },
    ],
    botoes: ['menu_adicionar_saldo','menu_assinaturas','menu_minha_conta','menu_associados','menu_suporte','menu_aviso_estoque','menu_principal','btn_entrar_canal','btn_entrar_grupo','btn_verificar_participacao'],
    links: ['canalLink', 'grupoLink'],
  },
  {
    id: 'f2',
    label: '💸 Fluxo 2 — PIX',
    itens: [
      { key: 'f2_menu_pix', label: '💸 Menu PIX', vars: 'Nenhuma' },
      { key: 'f2_gerando', label: '⏳ Gerando pagamento', vars: 'Nenhuma' },
      { key: 'f2_gerado', label: '✅ Pagamento gerado', vars: 'Nenhuma' },
      { key: 'f2_pendente', label: '⚠️ Pagamento Pendente', vars: '{id} {valor}' },
      { key: 'f2_pix_info', label: '💰 Info PIX (QR)', vars: '{id} {valor} {vencimento} {expiracao}' },
      { key: 'f2_codigo_pronto', label: '📋 Código pronto', vars: 'Nenhuma' },
      { key: 'f2_digitar_valor', label: '💰 Digitar valor', vars: '{min} {max}' },
      { key: 'f2_valor_invalido', label: '⚠️ Valor inválido', vars: '{min} {max}' },
      { key: 'f2_cancelado', label: '❌ Cancelado', vars: 'Nenhuma' },
    ],
    botoes: ['pix_digitar_valor','pix_cancelar','menu_pix','btn_copiar_pix','menu_principal'],
  },
  {
    id: 'f3',
    label: '📁 Fluxo 3 — Assinaturas Premium',
    itens: [
      { key: 'f3_lista_title', label: '📁 Título da Lista', vars: 'Nenhuma' },
      { key: 'f3_lista_body', label: '📁 Corpo da Lista', vars: 'Nenhuma' },
      { key: 'f3_lista_footer', label: '📁 Rodapé da Lista', vars: 'Nenhuma' },
      { key: 'f3_lista_botao', label: '📁 Texto do Botão Lista', vars: 'Nenhuma' },
      { key: 'f3_detalhe', label: '🛍️ Detalhe do Produto', vars: '{nome} {preco} {saldo} {estoque}' },
      { key: 'f3_confirmacao', label: '🛍️ Confirmação do Pedido', vars: '{nome} {preco} {saldo}' },
      { key: 'f3_compra_sucesso', label: '🎉 Compra Sucesso', vars: '{nome} {preco} {saldoRestante} {loja}' },
      { key: 'f3_compra_cancelada', label: '❌ Compra Cancelada', vars: 'Nenhuma' },
      { key: 'f3_saldo_insuficiente', label: '⚠️ Saldo Insuficiente', vars: 'Nenhuma' },
      { key: 'f3_estoque_esgotado', label: '📦 Estoque Esgotado', vars: 'Nenhuma' },
      { key: 'f3_pedir_codigo', label: '📧 Pedir Código', vars: 'Nenhuma' },
      { key: 'f3_codigo_incorreto', label: '❌ Código Incorreto', vars: '{tentativas}' },
      { key: 'f3_codigo_expirado', label: '⏰ Código Expirado', vars: 'Nenhuma' },
      { key: 'f3_email_confirmado', label: '✅ E-mail Confirmado', vars: '{email}' },
    ],
    botoes: ['prefix:premium_comprar_','prefix:premium_confirmar_','premium_cancelar','prefix:premium_ativar_','prefix:premium_credenciais_','premium_validar_codigo','premium_confirmar_cadastro','premium_toggle_senha','premium_cancelar_credenciais','menu_principal','menu_adicionar_saldo'],
  },
  {
    id: 'f4',
    label: '📋 Fluxo 4 — Minha Conta & Bônus',
    itens: [
      { key: 'f4_minha_conta', label: '📋 Minha Conta', vars: '{nome} {telegramId} {numero} {indicador} {cargo} {saldo} {bonus}' },
      { key: 'f4_historico_caption', label: '🛍️ Legenda PDF Histórico', vars: 'Nenhuma' },
      { key: 'f4_historico_vazio', label: '🛍️ Histórico Vazio', vars: 'Nenhuma' },
      { key: 'f4_bonus_sem_saldo', label: '⚠️ Bônus Insuficiente', vars: 'Nenhuma' },
      { key: 'f4_bonus_pergunta', label: '💎 Perguntar Bônus', vars: '{bonus} {segundos}' },
      { key: 'f4_bonus_cancelado', label: '❌ Bônus Cancelado', vars: 'Nenhuma' },
      { key: 'f4_bonus_expirado', label: '⏰ Bônus Expirado', vars: 'Nenhuma' },
      { key: 'f4_bonus_invalido', label: '⚠️ Bônus Inválido', vars: '{bonus}' },
      { key: 'f4_bonus_convertido', label: '🎉 Bônus Convertido', vars: '{convertido} {saldoAnterior} {saldoAtual}' },
    ],
    botoes: ['conta_minhas_compras','conta_resgatar_bonus','conta_cancelar_bonus','menu_minha_conta','menu_principal'],
  },
  {
    id: 'f5',
    label: '🤝 Fluxo 5 — Associados & Suporte',
    itens: [
      { key: 'f5_area_associados', label: '🤝 Área de Associados', vars: '{comissoes}' },
      { key: 'f5_sem_comissao', label: '💵 Sem Comissão', vars: 'Nenhuma' },
      { key: 'f5_comissao_insuficiente', label: '⚠️ Comissão Insuficiente', vars: '{min}' },
      { key: 'f5_converter_pergunta', label: '💵 Perguntar Conversão', vars: '{comissao}' },
      { key: 'f5_valor_invalido_comissao', label: '⚠️ Valor Inválido', vars: '{comissao}' },
      { key: 'f5_conversao_sucesso', label: '🎉 Conversão Sucesso', vars: '{convertido} {saldoAnterior} {saldoAtual}' },
      { key: 'f5_conversao_cancelada', label: '❌ Conversão Cancelada', vars: 'Nenhuma' },
      { key: 'f5_suporte', label: '🆘 Suporte', vars: 'Nenhuma' },
      { key: 'f5_suporte_botao', label: '💬 Texto Botão Suporte', vars: '{tipo}' },
    ],
    botoes: ['btn_copiar_link_indicacao','associados_converter_comissao','associados_converter_tudo','associados_cancelar_comissao','btn_suporte_falar','menu_associados','menu_suporte','menu_principal'],
    links: ['suporteLink'],
  },
  {
    id: 'f6',
    label: '📦 Fluxo 6 — Avisos & Segurança',
    itens: [
      { key: 'f6_aviso_salvo', label: '✅ Aviso Salvo', vars: '{acao} {produtos}' },
      { key: 'f6_aviso_nenhum', label: '⚠️ Nenhum Aviso', vars: 'Nenhuma' },
    ],
    botoes: ['aviso_ativar','aviso_desativar','menu_aviso_estoque','menu_principal'],
  },
  {
    id: 'canal',
    label: '📢 Canal / Fake / Abastecimento',
    itens: [
      { key: 'canal_abastecimento_template', label: '🛍️ Template Abastecimento', vars: '{usuario} {produto} {valor} {data} {hora}' },
      { key: 'fake_venda_template', label: '🛒 Fake Venda', vars: '{produto} {valor}' },
      { key: 'fake_pix_template', label: '💸 Fake PIX', vars: '{valor}' },
    ],
    links: ['canalJid', 'grupoJid'],
  },
];

// ============================================================================
// NAVEGAÇÃO TELEGRAM
// ============================================================================

function isAdmin(ctx) {
  const id = String(ctx.from?.id || '');
  return adminStore.isAdminTelegram(id) || (H?.OWNER_TELEGRAM_ID && id === String(H.OWNER_TELEGRAM_ID));
}

function menuP4() {
  const texto =
    `✏️ *PAINEL 4 — MENSAGENS, BOTÕES & LINKS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Aqui você edita todas as mensagens, botões, URLs e templates do bot.\n\n` +
    `Escolha uma categoria:`;

  const linhas = CATEGORIAS.map(c => [
    Markup.button.callback(c.label, `p4:cat:${c.id}`),
  ]);
  linhas.push([Markup.button.callback('⬅️ Menu Admin', 'admin:home')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

function menuCategoria(catId) {
  const cat = CATEGORIAS.find(c => c.id === catId);
  if (!cat) return null;

  let texto = `✏️ *${cat.label}*\n━━━━━━━━━━━━━━━━━━━━\n\n`;
  const linhas = [];

  cat.itens.forEach(item => {
    const cur = getMsg(item.key);
    const preview = cur.replace(/\n/g, ' ').slice(0, 45) + (cur.length > 45 ? '…' : '');
    linhas.push([
      Markup.button.callback(`📝 ${item.label}: ${preview}`, `p4:item:${item.key}`),
    ]);
  });

  if (cat.botoes?.length) {
    linhas.push([Markup.button.callback('🔘 Editar Botões', `p4:btns:${cat.id}`)]);
  }

  if (cat.links?.length) {
    linhas.push([Markup.button.callback('🔗 Editar Links', `p4:links:${cat.id}`)]);
  }

  linhas.push([Markup.button.callback('⬅️ Voltar ao Painel 4', 'p4:home')]);

  return { texto, kb: Markup.inlineKeyboard(linhas) };
}

function menuItem(key) {
  let def = null, catId = null;
  for (const c of CATEGORIAS) {
    const f = c.itens.find(i => i.key === key);
    if (f) { def = f; catId = c.id; break; }
  }
  if (!def) return null;
  const atual = getMsg(key);

  const texto =
    `📝 *${def.label}*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔤 Placeholders: ${def.vars}\n\n` +
    `Texto atual:\n\`\`\`\n${atual}\n\`\`\``;

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('✏️ Editar texto', `p4:edit:${key}`)],
    [Markup.button.callback('🔄 Resetar padrão', `p4:reset:${key}`)],
    [Markup.button.callback('👁️ Testar no WhatsApp', `p4:test:${key}`)],
    [Markup.button.callback('⬅️ Voltar à categoria', `p4:cat:${catId}`)],
  ]);

  return { texto, kb };
}

function menuBotoesCat(catId) {
  const cat = CATEGORIAS.find(c => c.id === catId);
  if (!cat) return null;

  const linhas = [];
  for (const bid of cat.botoes || []) {
    const cfg = getBtnCfg(bid);
    const label = String(cfg.text || bid).slice(0, 28);
    linhas.push([Markup.button.callback(`🔘 ${bid} → "${label}"`, `p4:btn:${bid}`)]);
  }
  linhas.push([Markup.button.callback('⬅️ Voltar à categoria', `p4:cat:${catId}`)]);

  return {
    texto: `🔘 *BOTÕES — ${cat.label}*\n\nToque em um botão para editar texto e/ou URL:`,
    kb: Markup.inlineKeyboard(linhas),
  };
}

function menuBotao(bid) {
  const cfg = getBtnCfg(bid);
  const isUrl = /entrar_canal|entrar_grupo|suporte_falar/.test(bid);

  const texto =
    `🔘 *BOTÃO:* \`${bid}\`\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📝 Texto atual: *${cfg.text || '(vazio)'}*\n` +
    `🔗 URL atual: \`${cfg.url || '(nenhuma)'}\`\n\n` +
    (isUrl ? `Este botão é do tipo URL — você pode editar o texto e a URL.\n` : `Este botão é de ação interna — edite apenas o texto exibido.\n`);

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('✏️ Editar texto', `p4:btn_edit_text:${bid}`)],
    [Markup.button.callback('🔗 Editar URL', `p4:btn_edit_url:${bid}`)],
    [Markup.button.callback('🔄 Resetar padrão', `p4:btn_reset:${bid}`)],
    [Markup.button.callback('⬅️ Voltar aos botões', `p4:btns:${buscarCatDoBotao(bid)}`)],
  ]);

  return { texto, kb };
}

function buscarCatDoBotao(bid) {
  for (const c of CATEGORIAS) {
    if ((c.botoes || []).some(b => b === bid || (b.startsWith('prefix:') && bid.startsWith(b.slice(7))))) return c.id;
  }
  return 'f1';
}

function menuLinksCat(catId) {
  const cat = CATEGORIAS.find(c => c.id === catId);
  if (!cat) return null;
  const cfg = adminStore.getConfig();

  const linhas = [];
  const textoBase = [];

  for (const lid of cat.links || []) {
    let val = '';
    if (lid === 'canalLink') val = cfg.CANAL_LINK || cfg.links?.canalLink || H?.flow1?.CONFIG?.CANAL_LINK || '';
    else if (lid === 'grupoLink') val = cfg.GRUPO_LINK || cfg.links?.grupoLink || H?.flow1?.CONFIG?.GRUPO_LINK || '';
    else if (lid === 'suporteLink') val = cfg.loja?.suporteLink || '';
    else if (lid === 'canalJid') val = cfg.notificacoes?.canalNotificacoes || '';
    else if (lid === 'grupoJid') val = cfg.GRUPO_JID || '';

    textoBase.push(`• *${lid}*: \`${val || '(vazio)'}\``);
    linhas.push([Markup.button.callback(`✏️ ${lid}`, `p4:link_edit:${lid}`)]);
  }
  linhas.push([Markup.button.callback('⬅️ Voltar à categoria', `p4:cat:${catId}`)]);

  return {
    texto: `🔗 *LINKS — ${cat.label}*\n━━━━━━━━━━━━━━━━━━━━\n\n${textoBase.join('\n')}`,
    kb: Markup.inlineKeyboard(linhas),
  };
}

// ============================================================================
// MOSTRAR / EDITAR SEGURO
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
// TESTE DE MENSAGEM NO WHATSAPP
// ============================================================================

function varsExemplo(key) {
  const agora = new Date();
  return {
    loja: adminStore.getConfig()?.loja?.nome || 'DOGUINHA STORE',
    nome: 'João Exemplo',
    numero: '554499564227',
    saldo: '25,00',
    tempo: '8m 17s',
    faltando: '❌ Você ainda não entrou no *Canal*.\n❌ Você ainda não entrou no *Grupo*.\n',
    id: '196812540293',
    valor: '10,00',
    vencimento: `${agora.toLocaleDateString('pt-BR')}, às ${agora.toLocaleTimeString('pt-BR', { hour12: false })}`,
    expiracao: '2',
    min: '5,00',
    max: '500,00',
    produto: 'NETFLIX PREMIUM',
    preco: '15,00',
    saldoRestante: '10,00',
    saldoAnterior: '0,00',
    saldoAtual: '21,00',
    convertido: '21,00',
    bonus: '0,00',
    segundos: '80',
    tentativas: '2',
    email: 'jo***@gmail.com',
    comissoes: '0,00',
    comissao: '10,00',
    indicador: '-',
    cargo: 'Cliente',
    telegramId: '-',
    estoque: '10',
    acao: 'Ativar avisos',
    produtos: '📦 Netflix Premium',
    usuario: '554499564227',
    data: agora.toLocaleDateString('pt-BR'),
    hora: agora.toLocaleTimeString('pt-BR', { hour12: false }),
    tipo: 'WhatsApp',
  };
}

async function testarMensagemWhats(ctx, key) {
  const s = H?.getSock?.();
  if (!s?.user) return ctx.reply('❌ WhatsApp não conectado.');
  if (!H?.OWNER_WHATSAPP_NUMBER) return ctx.reply('❌ OWNER_WHATSAPP_NUMBER não configurado.');
  const jid = `${String(H.OWNER_WHATSAPP_NUMBER).replace(/\D/g, '')}@s.whatsapp.net`;
  const texto = render(getMsg(key), varsExemplo(key));
  try {
    await s.sendMessage(jid, { text: texto });
    await ctx.reply('✅ Mensagem de teste enviada no seu WhatsApp!');
  } catch (e) {
    await ctx.reply(`❌ Erro ao testar: ${e.message}`);
  }
}

// ============================================================================
// REGISTRO DE HANDLERS
// ============================================================================

function registrar(bot, helpers) {
  H = helpers || {};

  // ---------- HOME ----------
  bot.action('p4:home', async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    sincronizarComFluxos();
    const { texto, kb } = menuP4();
    await mostrar(ctx, texto, kb);
  });

  // ---------- CATEGORIA ----------
  bot.action(/^p4:cat:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const catId = ctx.match[1];
    const m = menuCategoria(catId);
    if (!m) return ctx.reply('Categoria não encontrada.');
    await mostrar(ctx, m.texto, m.kb);
  });

  // ---------- ITEM DE MENSAGEM ----------
  bot.action(/^p4:item:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const key = ctx.match[1];
    const m = menuItem(key);
    if (!m) return ctx.reply('Item não encontrado.');
    await mostrar(ctx, m.texto, m.kb);
  });

  // ---------- EDITAR MENSAGEM ----------
  bot.action(/^p4:edit:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const key = ctx.match[1];
    let def = null, catId = null;
    for (const c of CATEGORIAS) {
      const f = c.itens.find(i => i.key === key);
      if (f) { def = f; catId = c.id; break; }
    }
    if (!def) return ctx.reply('Item não encontrado.');

    estadosAdminP4.set(String(ctx.from.id), { acao: 'edit_msg', key, catId });
    await ctx.reply(
      `✏️ *Editando:* ${def.label}\n\n` +
      `Envie o novo texto da mensagem.\n` +
      `🔤 Placeholders disponíveis: ${def.vars}\n\n` +
      `Para cancelar, envie /cancelar`,
      { parse_mode: 'Markdown' }
    );
  });

  // ---------- RESETAR MENSAGEM ----------
  bot.action(/^p4:reset:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔄 Resetado');
    const key = ctx.match[1];
    resetMsg(key);
    sincronizarComFluxos();
    const m = menuItem(key);
    if (m) await mostrar(ctx, `🔄 Mensagem restaurada ao padrão!\n\n${m.texto}`, m.kb);
  });

  // ---------- TESTAR MENSAGEM ----------
  bot.action(/^p4:test:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('👁️ Testando...');
    const key = ctx.match[1];
    await testarMensagemWhats(ctx, key);
  });

  // ---------- BOTÕES DA CATEGORIA ----------
  bot.action(/^p4:btns:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const catId = ctx.match[1];
    const m = menuBotoesCat(catId);
    if (!m) return ctx.reply('Categoria não encontrada.');
    await mostrar(ctx, m.texto, m.kb);
  });

  // ---------- BOTÃO INDIVIDUAL ----------
  bot.action(/^p4:btn:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const bid = ctx.match[1];
    const m = menuBotao(bid);
    if (!m) return ctx.reply('Botão não encontrado.');
    await mostrar(ctx, m.texto, m.kb);
  });

  // ---------- EDITAR TEXTO DO BOTÃO ----------
  bot.action(/^p4:btn_edit_text:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const bid = ctx.match[1];
    estadosAdminP4.set(String(ctx.from.id), { acao: 'edit_btn_text', bid });
    await ctx.reply(`✏️ *Editar texto do botão* \`${bid}\`\n\nEnvie o novo texto que aparecerá no botão:`, { parse_mode: 'Markdown' });
  });

  // ---------- EDITAR URL DO BOTÃO ----------
  bot.action(/^p4:btn_edit_url:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const bid = ctx.match[1];
    estadosAdminP4.set(String(ctx.from.id), { acao: 'edit_btn_url', bid });
    await ctx.reply(`🔗 *Editar URL do botão* \`${bid}\`\n\nEnvie a nova URL (https://...) ou \`-\` para limpar:`, { parse_mode: 'Markdown' });
  });

  // ---------- RESETAR BOTÃO ----------
  bot.action(/^p4:btn_reset:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery('🔄 Resetado');
    const bid = ctx.match[1];
    resetBtnCfg(bid);
    sincronizarComFluxos();
    const m = menuBotao(bid);
    if (m) await mostrar(ctx, `🔄 Botão restaurado ao padrão!\n\n${m.texto}`, m.kb);
  });

  // ---------- LINKS DA CATEGORIA ----------
  bot.action(/^p4:links:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const catId = ctx.match[1];
    const m = menuLinksCat(catId);
    if (!m) return ctx.reply('Categoria não encontrada.');
    await mostrar(ctx, m.texto, m.kb);
  });

  // ---------- EDITAR LINK ----------
  bot.action(/^p4:link_edit:(.+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
    await ctx.answerCbQuery();
    const lid = ctx.match[1];
    estadosAdminP4.set(String(ctx.from.id), { acao: 'edit_link', lid });
    await ctx.reply(
      `🔗 *Editando link* \`${lid}\`\n\nEnvie o novo valor:`,
      { parse_mode: 'Markdown' }
    );
  });

  // ============================================================================
  // MIDDLEWARE DE TEXTO DO PAINEL 4
  // ============================================================================

  bot.on('text', async (ctx, next) => {
    const tgId = String(ctx.from?.id || '');
    const estado = estadosAdminP4.get(tgId);
    if (!estado) return next();

    const txt = (ctx.message.text || '').trim();
    if (txt === '/cancelar' || txt.startsWith('/')) {
      estadosAdminP4.delete(tgId);
      return ctx.reply('❌ Edição cancelada.');
    }

    try {
      // ---------- EDITAR MENSAGEM ----------
      if (estado.acao === 'edit_msg') {
        estadosAdminP4.delete(tgId);
        setMsg(estado.key, txt);
        sincronizarComFluxos();
        const m = menuItem(estado.key);
        if (m) return ctx.reply(`✅ Mensagem atualizada!\n\n${m.texto}`, { parse_mode: 'Markdown', ...m.kb });
        return ctx.reply('✅ Mensagem atualizada!');
      }

      // ---------- EDITAR TEXTO DE BOTÃO ----------
      if (estado.acao === 'edit_btn_text') {
        estadosAdminP4.delete(tgId);
        setBtnCfg(estado.bid, { text: txt });
        sincronizarComFluxos();
        const m = menuBotao(estado.bid);
        return ctx.reply(`✅ Texto do botão atualizado!\n\n${m.texto}`, { parse_mode: 'Markdown', ...m.kb });
      }

      // ---------- EDITAR URL DE BOTÃO ----------
      if (estado.acao === 'edit_btn_url') {
        estadosAdminP4.delete(tgId);
        const url = txt === '-' ? '' : txt;
        if (url && !/^https?:\/\//i.test(url)) return ctx.reply('❌ URL inválida. Use https://...');
        setBtnCfg(estado.bid, { url });
        sincronizarComFluxos();
        const m = menuBotao(estado.bid);
        return ctx.reply(`✅ URL do botão atualizada!\n\n${m.texto}`, { parse_mode: 'Markdown', ...m.kb });
      }

      // ---------- EDITAR LINK ----------
      if (estado.acao === 'edit_link') {
        estadosAdminP4.delete(tgId);
        const lid = estado.lid;
        const cfg = adminStore.getConfig();
        if (!cfg.links) cfg.links = {};

        if (lid === 'canalLink') {
          adminStore.setConfigPath('links.canalLink', txt);
          adminStore.setConfigPath('CANAL_LINK', txt);
          if (flow1?.CONFIG) flow1.CONFIG.CANAL_LINK = txt;
        } else if (lid === 'grupoLink') {
          adminStore.setConfigPath('links.grupoLink', txt);
          adminStore.setConfigPath('GRUPO_LINK', txt);
          if (flow1?.CONFIG) flow1.CONFIG.GRUPO_LINK = txt;
        } else if (lid === 'suporteLink') {
          adminStore.setConfigPath('loja.suporteLink', txt);
        } else if (lid === 'canalJid') {
          adminStore.setConfigPath('notificacoes.canalNotificacoes', txt);
        } else if (lid === 'grupoJid') {
          adminStore.setConfigPath('GRUPO_JID', txt);
        }

        sincronizarComFluxos();
        return ctx.reply(`✅ Link \`${lid}\` atualizado para:\n${txt}`, { parse_mode: 'Markdown' });
      }

      return next();
    } catch (e) {
      console.error('[PAINEL4] Erro texto:', e);
      estadosAdminP4.delete(tgId);
      return ctx.reply('⚠️ Erro ao processar.');
    }
  });

  console.log('[PAINEL4] Handlers registrados.');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  registrar,
  estadosAdminP4,
  sincronizarComFluxos,
  getMsg,
  setMsg,
  resetMsg,
  getBtnCfg,
  setBtnCfg,
  resetBtnCfg,
  obterLabelBotao,
  obterUrlBotao,
  render,
  DEFAULTS_MSG,
  DEFAULTS_BTN,
};
