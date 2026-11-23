import test from "node:test";
import assert from "node:assert/strict";

function resposta() {
  return {
    statusCode: 200,
    body: undefined,
    status(codigo) {
      this.statusCode = codigo;
      return this;
    },
    json(corpo) {
      this.body = corpo;
      return corpo;
    },
  };
}

function payloadHubla({
  productId = "hubla-smia",
  productName = "Social Media IA",
  type = "invoice.payment_succeeded",
  status = "paid",
} = {}) {
  return {
    type,
    event: {
      products: [{ id: productId, name: productName }],
      invoice: {
        id: "invoice-hubla-1",
        status,
        paymentMethod: "credit_card",
        payer: {
          firstName: "Cliente",
          lastName: "Hubla",
          email: "cliente@example.com",
          phone: "+5511999999999",
        },
        paymentSession: { url: "https://pay.hub.la/oferta" },
      },
    },
  };
}

function ambiente() {
  Object.assign(process.env, {
    HUBLA_WEBHOOK_TOKEN: "token-hubla-de-teste",
    HUBLA_PRODUCT_IDS: "hubla-smia,hubla-pack",
    MANYCHAT_API_KEY: "chave-de-teste",
    TAG_COMPRADOR_ID: "73956085",
    TAG_COMPRADOR_ACELERA_ID: "89971500",
    TAG_COMPROU_UPSELL_ID: "84641981",
    TAG_CARRINHO_ABANDONADO_ID: "80318141",
    TAG_REEMBOLSO_ID: "84570378",
  });
}

function simularManyChat(t, tagsAtuais) {
  const chamadas = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    chamadas.push({ url: String(url), body: options.body });
    let data = {};
    let status = "success";
    let ok = true;
    if (String(url).includes("createSubscriber")) {
      if (tagsAtuais) {
        status = "error";
        ok = false;
      } else {
        data = { id: 456 };
      }
    } else if (String(url).includes("findByCustomField")) {
      data = [{ id: 456, tags: tagsAtuais || [] }];
    }
    return { ok, status: ok ? 200 : 400, json: async () => ({ status, data }) };
  };
  t.after(() => {
    globalThis.fetch = fetchOriginal;
  });
  return chamadas;
}

async function executar(body, { token = process.env.HUBLA_WEBHOOK_TOKEN, sandbox = false } = {}) {
  const { default: handler } = await import("../api/hubla.js");
  const res = resposta();
  await handler(
    {
      method: "POST",
      body,
      headers: {
        "x-hubla-token": token,
        "x-hubla-sandbox": sandbox ? "true" : "false",
      },
    },
    res,
  );
  return res;
}

test("compra do SMIA pela Hubla aplica a tag atual de comprador", async (t) => {
  ambiente();
  const chamadas = simularManyChat(t);
  const res = await executar(payloadHubla());

  assert.equal(res.statusCode, 200);
  const addTag = chamadas.find((chamada) => chamada.url.includes("/subscriber/addTag"));
  assert.equal(JSON.parse(addTag.body).tag_id, 73956085);
});

test("compra do Pack pela Hubla aplica a tag atual do Pack", async (t) => {
  ambiente();
  const chamadas = simularManyChat(t);
  const res = await executar(
    payloadHubla({ productId: "hubla-pack", productName: "Pack Portfólio Profissional" }),
  );

  assert.equal(res.statusCode, 200);
  const addTag = chamadas.find((chamada) => chamada.url.includes("/subscriber/addTag"));
  assert.equal(JSON.parse(addTag.body).tag_id, 84641981);
});

test("reembolso do SMIA pela Hubla reaproveita as tags atuais", async (t) => {
  ambiente();
  const chamadas = simularManyChat(t, [{ id: 73956085 }]);
  const res = await executar(
    payloadHubla({ type: "invoice.refunded", status: "refunded" }),
  );

  assert.equal(res.statusCode, 200);
  const removeTag = chamadas.find((chamada) => chamada.url.includes("/subscriber/removeTag"));
  const addTag = chamadas.find((chamada) => chamada.url.includes("/subscriber/addTag"));
  assert.equal(JSON.parse(removeTag.body).tag_id, 73956085);
  assert.equal(JSON.parse(addTag.body).tag_id, 84570378);
});

test("token inválido, sandbox e produto não mapeado não alteram o ManyChat", async (t) => {
  ambiente();
  const chamadas = simularManyChat(t);

  assert.equal((await executar(payloadHubla(), { token: "token-errado" })).statusCode, 401);
  assert.equal((await executar(payloadHubla(), { sandbox: true })).statusCode, 200);
  assert.equal(
    (await executar(payloadHubla({ productId: "outro-produto" }))).statusCode,
    200,
  );
  assert.equal(chamadas.length, 0);
});

