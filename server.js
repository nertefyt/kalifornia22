"use strict";


const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");
const fs = require("fs");
dotenv.config();


const db = require("./db");
const menuStore = require("./menuStore");
const promoStore = require("./promoStore");
const ordersStore = require("./ordersStore");
const emailNotifier = require("./emailNotifier");
const { priceCartItems } = require("./optionsStore");
const { CartLineError } = require("./pricing");


const PORT =
  Number(process.env.PORT) || 3000;


const TELEGRAM_BOT_TOKEN =
  String(
    process.env.TELEGRAM_BOT_TOKEN || ""
  ).trim();


const TELEGRAM_CHAT_ID =
  String(
    process.env.TELEGRAM_CHAT_ID || ""
  ).trim();

const ADMIN_CHAT_IDS = (process.env.ADMIN_CHAT_IDS || "")
  .split(",")
  .map(id => id.trim())
  .filter(Boolean);


const ROOT_DIR =
  __dirname;


const JSON_LIMIT =
  "100kb";


const app =
  express();


const SITE_URL =
  String(process.env.SITE_URL || "").trim().replace(/\/+$/, "");

function getBaseUrl(req) {
  return SITE_URL || `${req.protocol}://${req.get("host")}`;
}


app.set("trust proxy", 1);
app.disable("x-powered-by");


const CSP_REPORT_ONLY =
  String(process.env.CSP_REPORT_ONLY || "").toLowerCase() === "true";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://yandex.ru https://*.yandex.ru https://yastatic.net https://*.yandex.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.yandex.ru https://*.yandex.net https://yastatic.net",
  "connect-src 'self' https://yandex.ru https://*.yandex.ru https://*.yandex.net",
  "frame-src https://yandex.ru https://*.yandex.ru",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join("; ");


app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  res.setHeader(
    CSP_REPORT_ONLY ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy",
    CONTENT_SECURITY_POLICY + (req.secure ? "; upgrade-insecure-requests" : "")
  );
  next();
});


app.get("/.well-known/security.txt", (req, res) => {
  res.type("text/plain");
  res.send(
    `Contact: ${process.env.SECURITY_CONTACT || "https://t.me/california600698"}\n` +
    `Expires: 2027-12-01T00:00:00.000Z\n` +
    `Preferred-Languages: ru, en\n` +
    `Canonical: ${getBaseUrl(req)}/.well-known/security.txt\n`
  );
});


function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({
        success: false,
        message: "Слишком много запросов. Попробуйте чуть позже."
      });
    }
    return next();
  };
}

app.use("/api/checkout", createRateLimiter({ windowMs: 10 * 60 * 1000, max: 10 }));
app.use("/api/promo", createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30 }));
app.use("/api/validate-coupon", createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30 }));


const corsOptions = {


  origin: SITE_URL ? [SITE_URL, SITE_URL.replace("://", "://www.")] : true,

  methods: [
    "GET",
    "POST",
    "OPTIONS"
  ],

  allowedHeaders: [
    "Content-Type",
    "Accept"
  ]

};


app.use(
  cors(corsOptions)
);


app.use(
  express.json({
    limit: JSON_LIMIT
  })
);


app.use(
  express.urlencoded({
    extended: true,
    limit: JSON_LIMIT
  })
);


const BLOCKED_PUBLIC_PATHS =
  /^\/(?:(?:server|db|menuStore|promoStore|ordersStore|emailNotifier|promoBot|seed|seed_shawarma|pricing|optionsStore|optimize[-_]images|webpack[^/]*)\.js|package(?:-lock)?\.json|promocodes\.json|[^/]*\.(?:sql|md|log|env|iml|bak)|LICENSE\.txt|(?:node_modules|deploy|scripts)(?:\/.*)?|\..*)$/i;
app.use(
  (req, res, next) => {

    let requestPath = req.path;

    try {

      requestPath =
        decodeURIComponent(
          req.path
        );

    } catch (error) {

      return res.status(400).send("Bad request");

    }


    requestPath =
      path.posix.normalize(
        requestPath
      );


    if (
      BLOCKED_PUBLIC_PATHS.test(
        requestPath
      )
    ) {

      return res.status(404).send("Not found");

    }


    return next();

  }
);


try {

  app.use(
    require("compression")()
  );

} catch (error) {

  console.warn(
    "⚠️ Пакет compression не установлен — gzip отключён. " +
    "Включить: npm install compression"
  );

}


const IMAGES_DIR =
  path.join(
    ROOT_DIR,
    "img"
  );

const IMAGE_CACHE_SECONDS =
  60 * 60 * 24 * 30;

app.use(
  "/img",
  (req, res, next) => {

    if (
      req.method !== "GET" &&
      req.method !== "HEAD"
    ) {

      return next();

    }


    res.setHeader(
      "Vary",
      "Accept"
    );


    const match =
      /^(.*)\.(jpe?g|png)$/i.exec(
        req.path
      );


    const acceptsWebp =
      /image\/webp/.test(
        req.headers.accept || ""
      );


    if (
      match &&
      acceptsWebp
    ) {

      try {

        const webpPath =
          path.join(
            IMAGES_DIR,
            decodeURIComponent(
              match[1]
            ) + ".webp"
          );


        if (
          webpPath.startsWith(
            IMAGES_DIR + path.sep
          ) &&
          fs.existsSync(
            webpPath
          )
        ) {

          res.setHeader(
            "Cache-Control",
            `public, max-age=${IMAGE_CACHE_SECONDS}`
          );

          return res
            .type("image/webp")
            .sendFile(
              webpPath
            );

        }

      } catch (error) {


      }

    }


    return next();

  }
);

app.use(
  "/img",
  express.static(
    IMAGES_DIR,
    {
      maxAge:
        IMAGE_CACHE_SECONDS * 1000
    }
  )
);


function addCanonicalAndAbsoluteUrls(html, baseUrl, pagePath) {
  let result = html.replace(
    /(<meta\s+property="og:image"\s+content=")(\/[^"]*)"/gi,
    (m, start, rel) => `${start}${baseUrl}${rel}"`
  );
  result = result.replace(/"image":\s*"(\/[^"]*)"/g, (m, rel) => `"image": "${baseUrl}${rel}"`);
  if (!/rel=["']canonical["']/i.test(result)) {
    result = result.replace(
      /<\/title>/i,
      `</title>\n  <link rel="canonical" href="${baseUrl}${pagePath}">` +
        (/property="og:url"/i.test(result) ? "" : `\n  <meta property="og:url" content="${baseUrl}${pagePath}">`)
    );
  }
  return result;
}

app.get(["/", "/index.html"], (req, res, next) => {
  try {
    const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
    res.type("html");
    return res.send(addCanonicalAndAbsoluteUrls(html, getBaseUrl(req), "/"));
  } catch (error) {
    return next();
  }
});


app.use(
  express.static(
    ROOT_DIR,
    {
      extensions: [
        "html"
      ]
    }
  )
);


function formatItemName(i) {
  const size = i.variantName ? ` (${i.variantName})` : "";
  const opts = (i.options || []).length ? "\n   + " + i.options.map(o => o.price > 0 ? `${o.name} +${o.price}₽` : o.name).join(", ") : "";
  return `${i.productName}${size}${opts}`;
}


function formatMoney(
  value
) {

  const amount =
    Number(value) || 0;


  return new Intl.NumberFormat(
    "ru-RU",
    {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: 0
    }
  ).format(amount);

}


function toNumber(
  value,
  fallback = 0
) {

  const number =
    Number(value);


  if (
    !Number.isFinite(number)
  ) {

    return fallback;

  }


  return number;

}


function escapeTelegramHtml(
  value
) {

  return String(
    value ?? ""
  )
    .replace(
      /&/g,
      "&amp;"
    )
    .replace(
      /</g,
      "&lt;"
    )
    .replace(
      />/g,
      "&gt;"
    )
    .replace(
      /"/g,
      "&quot;"
    );

}


const normalizePromoCode = promoStore.normalizePromoCode;


function normalizePhone(
  phone
) {

  return String(
    phone || ""
  )
    .trim()
    .replace(
      /[^\d+]/g,
      ""
    );

}


function isValidPhone(
  phone
) {

  const digits =
    normalizePhone(
      phone
    ).replace(
      /\D/g,
      ""
    );


  return (
    digits.length >= 10 &&
    digits.length <= 15
  );

}


function getFormattedDate() {

  return new Intl.DateTimeFormat(
    "ru-RU",
    {
      dateStyle: "short",
      timeStyle: "short"
    }
  ).format(
    new Date()
  );

}


async function calculateSubtotalFromItems(items) {

  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Корзина пуста." };
  }

  const productsById =
    await menuStore.findProductsByIds(
      items.map(item => item.id)
    );

  let subtotal = 0;

  for (const item of items) {

    const product =
      productsById.get(Number(item.id));

    const quantity =
      Number(item.quantity);

    if (
      !product ||
      !product.isActive
    ) {
      return { error: `Товар с id ${item.id} недоступен.` };
    }

    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 100
    ) {
      return { error: `Некорректное количество товара ${item.id}.` };
    }

    subtotal += product.price * quantity;

  }

  return { subtotal };

}


app.post(
  "/api/validate-coupon",
  async (req, res) => {

    try {

      const {
        code,
        items
      } = req.body || {};


      const subtotalResult =
        await calculateSubtotalFromItems(items);


      if (subtotalResult.error) {

        return res.status(400).json({

          success: false,

          valid: false,

          message:
          subtotalResult.error

        });

      }


      const result =
        await promoStore.previewPromo(
          code,
          subtotalResult.subtotal
        );


      if (!result.valid) {

        return res.status(400).json({

          success: false,

          valid: false,

          message:
          result.reason

        });

      }


      return res.json({

        success: true,

        valid: true,

        message:
          "Промокод применён.",

        promo: {

          code:
          result.code,

          type:
          result.type,

          value:
          result.value,

          discount:
          result.discount,

          subtotal:
          result.subtotal,

          total:
          result.total

        }

      });

    } catch (error) {

      console.error(
        "Ошибка /api/validate-coupon:",
        error
      );


      return res.status(500).json({

        success: false,

        valid: false,

        message:
          "Ошибка проверки промокода."

      });

    }

  }
);


app.post(
  "/api/promo/validate",
  async (req, res) => {

    try {

      const {
        code,
        items
      } = req.body || {};


      const subtotalResult =
        await calculateSubtotalFromItems(items);


      if (subtotalResult.error) {

        return res.status(400).json({

          success: false,

          message:
          subtotalResult.error

        });

      }


      const result =
        await promoStore.previewPromo(
          code,
          subtotalResult.subtotal
        );


      if (!result.valid) {

        return res.status(400).json({

          success: false,

          message:
          result.reason

        });

      }


      return res.json({

        success: true,

        message:
          "Промокод применён.",

        promo: {

          code:
          result.code,

          type:
          result.type,

          value:
          result.value,

          discount:
          result.discount

        }

      });

    } catch (error) {

      console.error(
        "Ошибка /api/promo/validate:",
        error
      );


      return res.status(500).json({

        success: false,

        message:
          "Ошибка проверки промокода."

      });

    }

  }
);


function validateOrderItemsShape(
  items
) {

  if (
    !Array.isArray(items)
  ) {

    return {

      valid: false,

      reason:
        "Корзина имеет некорректный формат."

    };

  }


  if (
    items.length === 0
  ) {

    return {

      valid: false,

      reason:
        "Корзина пуста."

    };

  }


  if (
    items.length > 100
  ) {

    return {

      valid: false,

      reason:
        "Слишком много различных товаров."

    };

  }


  for (
    const item of items
    ) {

    const id =
      Number(item?.id);


    if (
      !Number.isInteger(id) ||
      id <= 0
    ) {

      return {

        valid: false,

        reason:
          "У товара некорректный ID."

      };

    }


    const quantity =
      Number(
        item.quantity
      );


    if (
      !Number.isInteger(
        quantity
      ) ||
      quantity < 1 ||
      quantity > 100
    ) {

      return {

        valid: false,

        reason:
          `Некорректное количество товара ${id}.`

      };

    }

  }


  return {

    valid: true

  };

}


function validateCustomer(
  customer
) {

  if (
    !customer ||
    typeof customer !==
    "object"
  ) {

    return {

      valid: false,

      reason:
        "Данные клиента отсутствуют."

    };

  }


  const name =
    String(
      customer.name || ""
    ).trim();


  const phone =
    normalizePhone(
      customer.phone
    );


  if (
    name.length < 2
  ) {

    return {

      valid: false,

      reason:
        "Укажите имя клиента."

    };

  }


  if (
    name.length > 100
  ) {

    return {

      valid: false,

      reason:
        "Имя клиента слишком длинное."

    };

  }


  if (
    !isValidPhone(
      phone
    )
  ) {

    return {

      valid: false,

      reason:
        "Укажите корректный номер телефона."

    };

  }


  return {

    valid: true,

    name,

    phone

  };

}


function validateFulfillment(
  fulfillment
) {

  if (
    !fulfillment ||
    typeof fulfillment !==
    "object"
  ) {

    return {

      valid: false,

      reason:
        "Не указан способ получения заказа."

    };

  }


  const type =
    String(
      fulfillment.type || ""
    ).toLowerCase();


  if (
    type !== "delivery" &&
    type !== "pickup"
  ) {

    return {

      valid: false,

      reason:
        "Неизвестный способ получения заказа."

    };

  }


  const address =
    String(
      fulfillment.address || ""
    ).trim();


  if (
    type === "delivery" &&
    address.length < 5
  ) {

    return {

      valid: false,

      reason:
        "Для доставки необходимо указать адрес."

    };

  }


  if (
    address.length > 500
  ) {

    return {

      valid: false,

      reason:
        "Адрес слишком длинный."

    };

  }


  const apartment =
    String(
      fulfillment.apartment || ""
    ).trim();


  const entrance =
    String(
      fulfillment.entrance || ""
    ).trim();


  const comment =
    String(
      fulfillment.comment || ""
    ).trim();


  if (
    comment.length > 1000
  ) {

    return {

      valid: false,

      reason:
        "Комментарий слишком длинный."

    };

  }


  return {

    valid: true,

    type,

    address,

    apartment,

    entrance,

    comment

  };

}


function isTelegramConfigured() {

  return (
    TELEGRAM_BOT_TOKEN.length > 0 &&
    TELEGRAM_CHAT_ID.length > 0
  );

}


function getTelegramApiUrl(
  method
) {

  const apiRoot =
    String(process.env.TELEGRAM_API_ROOT || "https://api.telegram.org")
      .trim()
      .replace(/\/+$/, "");

  return (
    `${apiRoot}/bot` +
    `${TELEGRAM_BOT_TOKEN}/` +
    method
  );

}


async function sendTelegramMessage(
  text
) {

  if (
    !isTelegramConfigured()
  ) {

    throw new Error(
      "Telegram Bot API не настроен. " +
      "Проверьте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID."
    );

  }


  const response =
    await fetch(
      getTelegramApiUrl(
        "sendMessage"
      ),
      {

        method: "POST",

        signal: AbortSignal.timeout(10000),

        headers: {

          "Content-Type":
            "application/json",

          "Accept":
            "application/json"

        },

        body:

          JSON.stringify({

            chat_id:
            TELEGRAM_CHAT_ID,

            text,

            parse_mode:
              "HTML",

            disable_web_page_preview:
              true

          })

      }
    );


  let data = null;


  try {

    data =
      await response.json();

  } catch {

    data = null;

  }


  if (
    !response.ok ||
    !data ||
    data.ok !== true
  ) {

    const telegramDescription =
      data?.description ||
      "Неизвестная ошибка Telegram API.";


    throw new Error(
      `Telegram API: ${telegramDescription}`
    );

  }


  return data;

}


function getFulfillmentIcon(
  type
) {

  return type ===
  "pickup"
    ? "🏪"
    : "🚗";

}


function getFulfillmentName(
  type
) {

  return type ===
  "pickup"
    ? "Самовывоз"
    : "Доставка";

}


function buildTelegramOrderMessage(
  order
) {

  const {

    orderNumber,

    customer,

    fulfillment,

    items,

    pricing,

    promo,

    payment

  } = order;


  const lines = [];


  lines.push(
    "🍣 <b>НОВЫЙ ЗАКАЗ</b>"
  );


  lines.push(
    `🧾 <b>Заказ:</b> <code>${escapeTelegramHtml(orderNumber)}</code>`
  );


  lines.push(
    `🕐 <b>Время:</b> ${escapeTelegramHtml(getFormattedDate())}`
  );


  lines.push(
    ""
  );


  lines.push(
    "👤 <b>КЛИЕНТ</b>"
  );


  lines.push(
    `Имя: <b>${escapeTelegramHtml(customer.name)}</b>`
  );


  lines.push(
    `📞 Телефон: <b>${escapeTelegramHtml(customer.phone)}</b>`
  );


  lines.push(
    ""
  );


  lines.push(
    `${getFulfillmentIcon(fulfillment.type)} <b>ПОЛУЧЕНИЕ</b>`
  );


  lines.push(
    `<b>${getFulfillmentName(fulfillment.type)}</b>`
  );


  if (
    fulfillment.type ===
    "delivery"
  ) {

    lines.push(
      `📍 Адрес: <b>${escapeTelegramHtml(fulfillment.address)}</b>`
    );


    if (
      fulfillment.apartment
    ) {

      lines.push(
        `🏠 Квартира: ${escapeTelegramHtml(fulfillment.apartment)}`
      );

    }


    if (
      fulfillment.entrance
    ) {

      lines.push(
        `🚪 Подъезд: ${escapeTelegramHtml(fulfillment.entrance)}`
      );

    }

  }


  lines.push(
    ""
  );


  lines.push(
    "🍱 <b>СОСТАВ ЗАКАЗА</b>"
  );


  items.forEach(
    (
      item,
      index
    ) => {

      const itemName =
        escapeTelegramHtml(
          item.name
        );


      const quantity =
        Number(
          item.quantity
        );


      const price =
        toNumber(
          item.price
        );


      const itemTotal =
        price *
        quantity;


      const variantLabel =
        item.variantName
          ? ` — <b>${escapeTelegramHtml(item.variantName)}</b>`
          : "";

      lines.push(`${index + 1}. ${itemName}${variantLabel}`);

      if (Array.isArray(item.options) && item.options.length > 0) {
        const optionsText = item.options
          .map(option => {
            const optionPrice = toNumber(option.price);

            return escapeTelegramHtml(option.name) +
              (optionPrice > 0 ? ` (+${formatMoney(optionPrice)})` : "");
          })
          .join(", ");

        lines.push(`   ➕ ${optionsText}`);
      }


      lines.push(
        `   └ ${quantity} × ${formatMoney(price)} = <b>${formatMoney(itemTotal)}</b>`
      );

    }
  );


  lines.push(
    ""
  );


  if (
    payment?.method
  ) {

    const paymentName =
      getPaymentName(
        payment.method
      );


    lines.push(
      `💳 <b>Оплата:</b> ${escapeTelegramHtml(paymentName)}`
    );


    if (
      payment.changeFrom
    ) {

      lines.push(
        `💵 <b>Нужна сдача с:</b> ${formatMoney(payment.changeFrom)}`
      );

    }

  }


  if (
    promo?.code
  ) {

    lines.push(
      `🎟 <b>Промокод:</b> <code>${escapeTelegramHtml(promo.code)}</code>`
    );


    lines.push(
      `💸 <b>Скидка:</b> −${formatMoney(pricing.discount)}`
    );

  }


  lines.push(
    ""
  );


  lines.push(
    `🧮 Сумма товаров: ${formatMoney(pricing.subtotal)}`
  );


  if (
    pricing.discount > 0
  ) {

    lines.push(
      `🔻 Скидка: −${formatMoney(pricing.discount)}`
    );

  }


  lines.push(
    `💰 <b>ИТОГО: ${formatMoney(pricing.total)}</b>`
  );


  if (
    fulfillment.comment
  ) {

    lines.push(
      ""
    );


    lines.push(
      "💬 <b>КОММЕНТАРИЙ</b>"
    );


    lines.push(
      escapeTelegramHtml(
        fulfillment.comment
      )
    );

  }


  lines.push(
    ""
  );


  lines.push(
    "━━━━━━━━━━━━━━━━━━"
  );


  lines.push(
    "🛵 Проверьте заказ и свяжитесь с клиентом."
  );


  return lines.join(
    "\n"
  );

}


function buildOrderEmailHtml(
  order
) {

  const telegramText =
    buildTelegramOrderMessage(
      order
    );


  const htmlLines =
    telegramText
      .split("\n")
      .map(line => line || "&nbsp;")
      .join("<br>");


  return (
    `<div style="font-family: Arial, Helvetica, sans-serif; ` +
    `font-size: 15px; line-height: 1.6; color: #241512;">` +
    `${htmlLines}</div>`
  );

}


function buildOrderEmailSubject(
  order
) {

  return (
    `Новый заказ ${order.orderNumber} — ` +
    formatMoney(order.pricing.total)
  );

}


function getPaymentName(
  method
) {

  const methods = {

    cash:
      "Наличными",

    card:
      "Картой",

    online:
      "Онлайн"

  };


  return methods[
      method
      ] ||
    method;

}


app.post(
  "/api/checkout",
  async (req, res) => {

    const body =
      req.body || {};


    if (body.personalDataConsent !== true) {

      return res.status(400).json({
        success: false,
        message: "Нужно согласие на обработку персональных данных."
      });

    }


    const customerResult =
      validateCustomer(
        body.customer
      );


    if (
      !customerResult.valid
    ) {

      return res.status(400).json({

        success: false,

        message:
        customerResult.reason

      });

    }


    const fulfillmentResult =
      validateFulfillment(
        body.fulfillment
      );


    if (
      !fulfillmentResult.valid
    ) {

      return res.status(400).json({

        success: false,

        message:
        fulfillmentResult.reason

      });

    }


    const itemsShapeResult =
      validateOrderItemsShape(
        body.items
      );


    if (
      !itemsShapeResult.valid
    ) {

      return res.status(400).json({

        success: false,

        message:
        itemsShapeResult.reason

      });

    }


    const promoCode =
      normalizePromoCode(
        body.promo?.code
      );


    const client =
      await db.getClient();

    let insertedOrder = null;
    let orderItemsForMessage = [];
    let subtotal = 0;
    let discount = 0;
    let total = 0;
    let promoResult = null;
    let changeFrom = null;

    const paymentMethod =
      String(
        body.payment?.method || "cash"
      );

    try {

      await client.query(
        "BEGIN"
      );


      let priced;

      try {
        priced = await priceCartItems(body.items, client);
      } catch (error) {
        if (error instanceof CartLineError) {
          await client.query("ROLLBACK");

          return res.status(400).json({
            success: false,
            message: error.message
          });
        }

        throw error;
      }

      subtotal = priced.subtotal;
      orderItemsForMessage.push(...priced.lines);


      total = subtotal;

      if (promoCode) {

        promoResult =
          await promoStore.consumePromoInTransaction(
            client,
            promoCode,
            subtotal
          );


        if (
          !promoResult.valid
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({

            success: false,

            message:
            promoResult.reason

          });

        }


        discount =
          promoResult.discount;

        total =
          promoResult.total;

      }


      if (
        fulfillmentResult.type === "delivery" &&
        paymentMethod === "cash"
      ) {

        const rawChangeFrom =
          body.payment?.changeFrom;


        if (
          rawChangeFrom !== null &&
          rawChangeFrom !== undefined &&
          Number(rawChangeFrom) !== 0
        ) {

          changeFrom =
            Number(rawChangeFrom);


          if (
            !Number.isFinite(changeFrom) ||
            changeFrom <= 0
          ) {

            await client.query(
              "ROLLBACK"
            );

            return res.status(400).json({

              success: false,

              message:
                "Некорректная сумма для сдачи."

            });

          }


          if (
            changeFrom < total
          ) {

            await client.query(
              "ROLLBACK"
            );

            return res.status(400).json({

              success: false,

              message:
                `Сумма для сдачи не может быть меньше суммы заказа ` +
                `(${formatMoney(total)}).`

            });

          }

        }

      }


      insertedOrder =
        await ordersStore.insertOrder(
          client,
          {

            customerName:
            customerResult.name,

            customerPhone:
            customerResult.phone,

            deliveryType:
            fulfillmentResult.type,

            address:
              fulfillmentResult.type === "delivery"
                ? fulfillmentResult.address
                : null,

            totalAmount: total,

            discountAmount: discount,

            promocodeUsed:
              promoResult?.code || null

          }
        );


      await ordersStore.insertOrderItems(
        client,
        insertedOrder.id,
        orderItemsForMessage
      );


      await client.query(
        "COMMIT"
      );

    } catch (error) {

      try {

        await client.query(
          "ROLLBACK"
        );

      } catch (rollbackError) {

        console.error(
          "Ошибка при откате транзакции checkout:",
          rollbackError
        );

      }


      console.error(
        "Ошибка оформления заказа (транзакция откачена):",
        error
      );


      return res.status(500).json({

        success: false,

        message:
          "Не удалось оформить заказ. " +
          "Попробуйте ещё раз или свяжитесь с магазином."

      });

    } finally {

      client.release();

    }


    const orderNumber =
      `SUSHI-${insertedOrder.id}`;

    const orderForMessage = {

      orderNumber,

      customer: {

        name: customerResult.name,

        phone: customerResult.phone

      },

      fulfillment: {

        type: fulfillmentResult.type,

        address: fulfillmentResult.address,

        apartment: fulfillmentResult.apartment,

        entrance: fulfillmentResult.entrance,

        comment: fulfillmentResult.comment

      },

      items:
        orderItemsForMessage.map(item => ({
          name: item.productName,
          variantName: item.variantName || null,
          options: item.options || [],
          price: item.unitPrice,
          quantity: item.quantity
        })),

      promo:
        promoResult
          ? { code: promoResult.code }
          : null,

      pricing: {

        subtotal,

        discount,

        total

      },

      payment: {

        method: paymentMethod,

        changeFrom

      }

    };


    void (async () => {

      try {

        await sendTelegramMessage(
          buildTelegramOrderMessage(
            orderForMessage
          )
        );

      } catch (telegramError) {


        console.error(
          `Заказ ${orderNumber} сохранён в БД, ` +
          "но не удалось отправить уведомление в Telegram:",
          telegramError
        );

      }


      try {

        await emailNotifier.sendOrderEmail({

          subject:
            buildOrderEmailSubject(
              orderForMessage
            ),

          html:
            buildOrderEmailHtml(
              orderForMessage
            )

        });

      } catch (emailError) {

        console.error(
          `Заказ ${orderNumber} сохранён в БД, ` +
          "но не удалось отправить дубликат на почту:",
          emailError
        );

      }

    })();


    return res.status(200).json({

      success: true,

      message:
        "Заказ успешно оформлен! Мы свяжемся с вами в ближайшее время и уточним цену доставки",

      order: {

        number: orderNumber,

        total

      }

    });

  }
);


app.get(
  "/api/menu",
  async (req, res) => {

    try {

      const categories =
        await menuStore.getMenu();


      return res.json({

        success: true,

        categories

      });

    } catch (error) {

      console.error(
        "Ошибка /api/menu:",
        error
      );


      return res.status(500).json({

        success: false,

        message:
          "Не удалось загрузить меню."

      });

    }

  }
);


app.get(
  "/api/products/:id",
  async (req, res) => {

    try {

      const id =
        Number(req.params.id);


      if (
        !Number.isInteger(id) ||
        id <= 0
      ) {

        return res.status(400).json({

          success: false,

          message:
            "Некорректный id товара."

        });

      }


      const product =
        await menuStore.findProductById(
          id
        );


      if (!product) {

        return res.status(404).json({

          success: false,

          message:
            "Товар не найден."

        });

      }


      const categories =
        await menuStore.listCategories();

      const category =
        categories.find(
          c => c.id === product.categoryId
        ) || null;


      return res.json({

        success: true,

        product: {

          ...product,

          categoryName:
            category?.name || null,

          categorySlug:
            category?.slug || null

        }

      });

    } catch (error) {

      console.error(
        "Ошибка /api/products/:id:",
        error
      );


      return res.status(500).json({

        success: false,

        message:
          "Не удалось загрузить товар."

      });

    }

  }
);


app.get(
  "/api/health",
  async (req, res) => {

    let databaseConnected =
      false;


    try {

      await db.checkConnection();

      databaseConnected = true;

    } catch (error) {

      console.error(
        "Health check: не удалось подключиться к БД:",
        error
      );

    }


    return res.json({

      success: true,

      status:
        databaseConnected
          ? "ok"
          : "degraded",

      service:
        "sushi-shop",

      time:
        new Date().toISOString(),

      databaseConnected,

      telegramConfigured:
        isTelegramConfigured()

    });

  }
);


function injectProductMetaTags(html, product, pageUrl) {
  const title = `${product.name} — ${formatMoney(product.price)} | Калифорния 22 — доставка роллов в Барнауле`;

  const description =
    (product.description || "Вкусные роллы и суши с доставкой.")
      .slice(0, 200);

  const escapedTitle = escapeTelegramHtml(title);
  const escapedDescription = escapeTelegramHtml(description);
  const escapedImage = product.imageUrl ? escapeTelegramHtml(product.imageUrl) : "";
  const escapedUrl = escapeTelegramHtml(pageUrl);

  let result = html;


  if (/<title>.*?<\/title>/is.test(result)) {
    result = result.replace(/<title>.*?<\/title>/is, `<title>${escapedTitle}</title>`);
  } else {
    result = result.replace(/<head>/i, `<head>\n<title>${escapedTitle}</title>`);
  }


  if (/<meta\s+name=["']description["'][^>]*>/i.test(result)) {
    result = result.replace(
      /<meta\s+name=["']description["'][^>]*>/i,
      `<meta name="description" content="${escapedDescription}">`
    );
  } else {
    result = result.replace(
      /<\/title>/i,
      `</title>\n<meta name="description" content="${escapedDescription}">`
    );
  }


  const ogTags = [
    `<meta property="og:title" content="${escapedTitle}">`,
    `<meta property="og:description" content="${escapedDescription}">`,
    `<meta property="og:type" content="product">`,
    `<meta property="og:url" content="${escapedUrl}">`,
    escapedImage ? `<meta property="og:image" content="${escapedImage}">` : ""
  ].filter(Boolean).join("\n");


  result = result.replace(/\s*<meta\s+property="og:(?:title|description|type|url|image)"[^>]*>/gi, "");
  result = result.replace(/<\/head>/i, `${ogTags}\n</head>`);

  return result;
}


app.get(
  "/product/:id",
  async (req, res, next) => {

    try {

      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return next();
      }

      const product = await menuStore.findProductById(id);

      if (!product) {
        return next();
      }

      const indexPath = path.join(ROOT_DIR, "index.html");

      if (!fs.existsSync(indexPath)) {
        return next();
      }

      const html = fs.readFileSync(indexPath, "utf8");
      const pageUrl = `${getBaseUrl(req)}${req.path}`;

      const baseUrl = getBaseUrl(req);
      const finalHtml = addCanonicalAndAbsoluteUrls(
        injectProductMetaTags(html, product, pageUrl),
        baseUrl,
        req.path
      );

      return res.send(finalHtml);

    } catch (error) {

      console.error("Ошибка /product/:id (SEO meta):", error);
      return next();

    }

  }
);


app.get(
  "/sitemap.xml",
  async (req, res) => {

    try {

      const baseUrl = getBaseUrl(req);
      const products = await menuStore.listProducts({ onlyActive: true });

      const urls = [
        `<url><loc>${baseUrl}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
        `<url><loc>${baseUrl}/privacy</loc><changefreq>yearly</changefreq><priority>0.2</priority></url>`,
        ...products.map(
          product =>
            `<url><loc>${baseUrl}/product/${product.id}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`
        )
      ].join("\n");

      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;

      res.header("Content-Type", "application/xml");
      return res.send(xml);

    } catch (error) {

      console.error("Ошибка /sitemap.xml:", error);
      return res.status(500).send("");

    }

  }
);


app.get(
  "/robots.txt",
  (req, res) => {

    const baseUrl = getBaseUrl(req);

    res.type("text/plain");
    return res.send(
      `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`
    );

  }
);


app.use(
  (req, res, next) => {

    if (
      req.method !== "GET"
    ) {

      return next();

    }


    if (
      req.path.startsWith(
        "/api/"
      )
    ) {

      return next();

    }


    return res.sendFile(
      path.join(
        ROOT_DIR,
        "index.html"
      )
    );

  }
);


app.use(
  "/api",
  (req, res) => {

    return res.status(404).json({

      success: false,

      message:
        "API endpoint не найден."

    });

  }
);


app.use(
  (
    error,
    req,
    res,
    next
  ) => {

    if (
      error instanceof
      SyntaxError &&
      error.status === 400 &&
      "body" in error
    ) {

      return res.status(400).json({

        success: false,

        message:
          "Некорректный JSON."

      });

    }


    return next(
      error
    );

  }
);


app.use(
  (
    error,
    req,
    res,
    next
  ) => {

    console.error(
      "Непредвиденная ошибка сервера:",
      error
    );


    if (
      res.headersSent
    ) {

      return next(
        error
      );

    }


    return res.status(500).json({

      success: false,

      message:
        "Внутренняя ошибка сервера."

    });

  }
);


async function startServer() {

  try {

    await db.checkConnection();

    console.log(
      "✅ Подключение к PostgreSQL успешно."
    );


    await db.initSchema();

    console.log(
      "✅ Схема БД проверена/создана (schema.sql)."
    );

  } catch (error) {

    console.error(
      "❌ Не удалось подключиться к PostgreSQL или создать схему:"
    );

    console.error(
      error
    );

    console.error(
      "Проверьте PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE " +
      "(или DATABASE_URL) в .env, а также что сам PostgreSQL запущен."
    );

    process.exit(1);

  }


  app.listen(
    PORT,
    () => {

      console.log(
        ""
      );


      console.log(
        "=========================================="
      );


      console.log(
        "🍣 Sushi Shop Server"
      );


      console.log(
        "=========================================="
      );


      console.log(
        `🌐 http://localhost:${PORT}`
      );


      console.log(
        `🗄️  База данных: ${
          process.env.DATABASE_URL
            ? "по DATABASE_URL"
            : `${process.env.PGDATABASE || "sushi_shop"}@${process.env.PGHOST || "127.0.0.1"}`
        }`
      );


      console.log(
        `🤖 Telegram: ${
          isTelegramConfigured()
            ? "configured"
            : "NOT CONFIGURED"
        }`
      );


      console.log(
        `✉️  Email-дубликат заказа: ${
          emailNotifier.isEmailConfigured()
            ? "configured"
            : "NOT CONFIGURED"
        }`
      );


      console.log(
        "=========================================="
      );


      if (
        !isTelegramConfigured()
      ) {

        console.warn(
          ""
        );


        console.warn(
          "⚠️ Telegram Bot API не настроен."
        );


        console.warn(
          "Добавьте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в .env."
        );


        console.warn(
          ""
        );

      }


      try {

        require("./promoBot").start();

      } catch (error) {

        console.error(
          "Не удалось запустить Telegram-бота управления:",
          error
        );

      }

    }
  );

}


process.on("unhandledRejection", error => {
  console.error("Необработанная ошибка (сервер продолжает работать):", error);
});


startServer();
