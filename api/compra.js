// ============================================
// ENDPOINT: /api/compra
// Evento PayT: status = "paid"
// (Finalizada/Aprovada)
//
// Fluxo:
//   1. Verifica se status e "paid"
//   2. Busca ou cria contato no ManyChat
//   3. Remove tag "[PUP] [ABANDONOU CARRINHO]"
//   4. Remove tag "[PUP] [REEMBOLSO SMIA]"
//   5. Salva email no campo customizado (field_id: 14453438)
//   6. Adiciona tag "[PUP] [COMPRADORES SMIA]"
// ============================================

import {
  buscarOuCriarSubscriber,
  adicionarTag,
  removerTag,
  definirCampoPorId,
  extrairDadosPayT,
  responderErro,
  validarRequest,
  validarTelefone,
} from "./_helpers.js";

export default async function handler(req, res) {
  if (!validarRequest(req, res, "COMPRA APROVADA")) return;

  try {
    const dados = req.body;
    const { nome, telefone, email, produto, status, test } = extrairDadosPayT(dados);

    if (test) {
      console.log("Modo teste - ignorando");
      return res.status(200).json({ result: "Teste ignorado" });
    }

    if (status !== "paid") {
      console.log("Evento ignorado (compra):", status);
      return res.status(200).json({ result: "Evento ignorado: " + status });
    }

    console.log("=== COMPRA APROVADA ===");
    console.log("Cliente:", nome, "|", telefone, "|", email, "|", produto);

    if (!validarTelefone(telefone, res)) return;

    const API_KEY = process.env.MANYCHAT_API_KEY;
    const produtoNormalizado = produto.toLowerCase();
    const ehCombo = produtoNormalizado.includes("combo social media");
    const ehAcelera = produtoNormalizado.includes("acelera");
    const ehPack = produtoNormalizado.includes("pack") && produtoNormalizado.includes("port");
    const TAGS_COMPRADOR = ehCombo
      ? [process.env.TAG_COMPRADOR_ID, process.env.TAG_COMPROU_UPSELL_ID]
      : [ehAcelera
          ? process.env.TAG_COMPRADOR_ACELERA_ID
          : ehPack
            ? process.env.TAG_COMPROU_UPSELL_ID
            : process.env.TAG_COMPRADOR_ID];
    const TAG_CARRINHO = ehCombo || ehAcelera || ehPack
      ? null
      : process.env.TAG_CARRINHO_ABANDONADO_ID;
    const TAG_REEMBOLSO = ehCombo || ehAcelera || ehPack
      ? null
      : process.env.TAG_REEMBOLSO_ID;

    if (!API_KEY || TAGS_COMPRADOR.some((tag) => !tag)) {
      return responderErro(res, "Variaveis de ambiente incompletas (compra)");
    }

    const { subscriber, jaExistia } = await buscarOuCriarSubscriber(telefone, nome, API_KEY);
    if (!subscriber) return responderErro(res, "Falha ao buscar/criar subscriber");

    const id = subscriber.id;

    if (jaExistia) {
      console.log("Limpando tags anteriores...");
      const tagsAtuais = new Set((subscriber.tags || []).map((tag) => String(tag.id)));
      if (TAG_CARRINHO && tagsAtuais.has(String(TAG_CARRINHO))) {
        await removerTag(id, TAG_CARRINHO, API_KEY);
      }
      if (TAG_REEMBOLSO && tagsAtuais.has(String(TAG_REEMBOLSO))) {
        await removerTag(id, TAG_REEMBOLSO, API_KEY);
      }
    }

    // Salva email no campo customizado (field_id: 14453438)
    if (email) {
      await definirCampoPorId(id, 14453438, email, API_KEY);
    }

    for (const tag of TAGS_COMPRADOR) {
      await adicionarTag(id, tag, API_KEY);
    }

    console.log("SUCESSO: Compra aprovada ->", nome, "| Tags limpas:", jaExistia);
    return res.status(200).json({
      result: "OK",
      evento: "compra_aprovada",
      subscriber: id,
      tags_limpas: jaExistia,
    });

  } catch (erro) {
    console.error("ERRO (compra):", erro.message);
    return responderErro(res, erro.message);
  }
}
