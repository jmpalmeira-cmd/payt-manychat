import { timingSafeEqual } from "node:crypto";

import compra from "./compra.js";
import reembolso from "./reembolso.js";

function objeto(valor) {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
}

function texto(valor) {
  return typeof valor === "string" && valor.trim() ? valor.trim() : "";
}

function tokenValido(recebido, esperado) {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

function produtosPermitidos() {
  return new Set(
    String(process.env.HUBLA_PRODUCT_IDS || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

function produtoDoEvento(evento) {
  const permitidos = produtosPermitidos();
  const produtos = Array.isArray(evento.products) ? evento.products.map(objeto) : [];
  return produtos.find((produto) => permitidos.has(texto(produto.id))) || null;
}

function paraPayloadPayt(evento, produto, status) {
  const fatura = objeto(evento.invoice);
  const pagador = objeto(fatura.payer);
  const usuario = objeto(evento.user);
  const cliente = Object.keys(pagador).length ? pagador : usuario;
  const primeiroNome = texto(cliente.firstName);
  const ultimoNome = texto(cliente.lastName);
  const nome = texto(cliente.name) || [primeiroNome, ultimoNome].filter(Boolean).join(" ");
  const sessao = objeto(fatura.paymentSession);

  return {
    status,
    type: "order",
    test: false,
    customer: {
      name: nome,
      email: texto(cliente.email),
      phone: texto(cliente.phone),
    },
    product: {
      name: texto(produto.name) || "Produto",
    },
    link: {
      url: texto(sessao.url),
    },
    transaction: {
      payment_method: texto(fatura.paymentMethod),
      payment_status: status,
    },
    transaction_id: texto(fatura.id),
  };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({ status: "Webhook HUBLA → MANYCHAT ativo!" });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Metodo nao permitido" });
  }

  if (!process.env.HUBLA_WEBHOOK_TOKEN || produtosPermitidos().size === 0) {
    return res.status(503).json({ error: "Hubla nao configurada" });
  }
  if (!tokenValido(req.headers?.["x-hubla-token"], process.env.HUBLA_WEBHOOK_TOKEN)) {
    return res.status(401).json({ error: "Token invalido" });
  }
  if (req.headers?.["x-hubla-sandbox"] === "true") {
    return res.status(200).json({ result: "Teste ignorado" });
  }

  const corpo = objeto(req.body);
  const evento = objeto(corpo.event);
  const fatura = objeto(evento.invoice);
  const produto = produtoDoEvento(evento);
  if (!produto) return res.status(200).json({ result: "Produto ignorado" });

  const tipo = texto(corpo.type).toLowerCase();
  const status = texto(fatura.status).toLowerCase();
  if (tipo === "invoice.payment_succeeded" && status === "paid") {
    return compra({ method: "POST", body: paraPayloadPayt(evento, produto, "paid") }, res);
  }

  const revertido =
    (tipo === "invoice.refunded" && status === "refunded") ||
    (tipo === "invoice.status_updated" &&
      ["refunded", "disputed", "chargeback", "canceled"].includes(status));
  if (revertido) {
    return reembolso(
      { method: "POST", body: paraPayloadPayt(evento, produto, "refunded") },
      res,
    );
  }

  return res.status(200).json({ result: `Evento ignorado: ${tipo || status || "desconhecido"}` });
}

