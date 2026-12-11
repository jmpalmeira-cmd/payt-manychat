// ============================================
// ENDPOINT: /api/reembolso
// Evento PayT: Solicitação de Reembolso
//
// Fluxo:
//   1. Busca contato no ManyChat pelo campo "telefone busca"
//   2. Se não encontrar, cria o contato
//   3. Remove tag "[PUP] [COMPRADORES SMIA]"
//   4. Adiciona tag "[PUP] [REEMBOLSO SMIA]"
// ============================================

import {
  buscarOuCriarSubscriber,
  adicionarTag,
  removerTag,
  extrairDadosPayT,
  responderErro,
  validarRequest,
  validarTelefone,
} from "./_helpers.js";

export default async function handler(req, res) {
  if (!validarRequest(req, res, "REEMBOLSO")) return;

  try {
    const dados = req.body;
    const { nome, telefone, produto, status, test } = extrairDadosPayT(dados);

    if (test) {
      console.log("Modo teste - ignorando");
      return res.status(200).json({ result: "Teste ignorado" });
    }

    console.log("=== SOLICITAÇÃO DE REEMBOLSO ===");
    console.log("Cliente:", nome, "|", telefone, "|", produto);

    if (!validarTelefone(telefone, res)) return;

    const API_KEY = process.env.MANYCHAT_API_KEY;
    const produtoNormalizado = produto.toLowerCase();
    const ehCombo = produtoNormalizado.includes("combo social media");
    const ehAcelera = produtoNormalizado.includes("acelera");
    const ehPack = produtoNormalizado.includes("pack") && produtoNormalizado.includes("port");
    const TAG_REEMBOLSO = ehAcelera || ehPack ? null : process.env.TAG_REEMBOLSO_ID;
    const TAGS_COMPRADOR = ehCombo
      ? [process.env.TAG_COMPRADOR_ID, process.env.TAG_COMPROU_UPSELL_ID]
      : [ehAcelera
          ? process.env.TAG_COMPRADOR_ACELERA_ID
          : ehPack
            ? process.env.TAG_COMPROU_UPSELL_ID
            : process.env.TAG_COMPRADOR_ID];

    if (!API_KEY || TAGS_COMPRADOR.some((tag) => !tag)) {
      return responderErro(res, "Variáveis de ambiente incompletas (reembolso)");
    }

    // 1. Busca ou cria subscriber
    const { subscriber } = await buscarOuCriarSubscriber(telefone, nome, API_KEY);
    if (!subscriber) return responderErro(res, "Falha ao buscar/criar subscriber");

    const id = subscriber.id;

    // 2. Remove as tags de comprador dos produtos reembolsados
    const tagsAtuais = new Set((subscriber.tags || []).map((tag) => String(tag.id)));
    for (const tag of TAGS_COMPRADOR) {
      if (tag && tagsAtuais.has(String(tag))) {
        await removerTag(id, tag, API_KEY);
      }
    }

    // 3. Adiciona tag [PUP] [REEMBOLSO SMIA]
    if (TAG_REEMBOLSO) {
      await adicionarTag(id, TAG_REEMBOLSO, API_KEY);
    }

    console.log("SUCESSO: Reembolso solicitado →", nome);
    return res.status(200).json({ result: "OK", evento: "reembolso", subscriber: id });

  } catch (erro) {
    console.error("ERRO (reembolso):", erro.message);
    return responderErro(res, erro.message);
  }
}
