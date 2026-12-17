"use strict";


const { Bot, InlineKeyboardBuilder } = require("node-telegram-bot-api");

const {
  normalizePromoCode,
  listPromoCodes,
  findPromoCode,
  addPromoCode,
  deletePromoCode,
  setPromoActive
} = require("./promoStore");

const {
  listCategories,
  addCategory,
  deleteCategory,
  listProducts,
  findProductById,
  addProduct,
  updateProduct,
  setProductActive,
  deleteProduct
} = require("./menuStore");


const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();

const TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || "").trim();


const ADMIN_CHAT_IDS = String(process.env.ADMIN_CHAT_IDS || TELEGRAM_CHAT_ID || "")
  .split(",")
  .map(id => id.trim())
  .filter(Boolean);

function isAdmin(chatId) {
  return ADMIN_CHAT_IDS.includes(String(chatId));
}


function getChatId(ctx) {
  return (
    ctx.chat?.id ??
    ctx.message?.chat?.id ??
    ctx.callbackQuery?.message?.chat?.id ??
    null
  );
}


async function denyIfNotAdmin(ctx) {
  const chatId = getChatId(ctx);

  if (isAdmin(chatId)) {
    return false;
  }

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({ text: "Доступ запрещён." });
  } else {
    await ctx.reply("⛔ Доступ запрещён.");
  }

  return true;
}


function formatMoney(value) {
  const amount = Number(value) || 0;

  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0
  }).format(amount);
}


const TRANSLIT_MAP = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c",
  ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya"
};

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .split("")
    .map(char => (char in TRANSLIT_MAP ? TRANSLIT_MAP[char] : char))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100) || "category";
}


function formatDiscount(promo) {
  return promo.type === "percent" ? `${promo.value}%` : formatMoney(promo.value);
}

function formatPromoLine(promo) {
  const uses =
    promo.maxUses === null || promo.maxUses === undefined
      ? `${promo.usedCount || 0}`
      : `${promo.usedCount || 0}/${promo.maxUses}`;

  const emoji = promo.active === false ? "❌" : "✅";
  const status = promo.active === false ? "выключен" : "активен";

  return (
    `${emoji} <b>${promo.code}</b> — ` +
    `${formatDiscount(promo)} (${status}, использован ${uses})`
  );
}

function formatPromoDetails(promo) {
  const emoji = promo.active === false ? "❌" : "✅";
  const status = promo.active === false ? "выключен" : "активен";

  return [
    `${emoji} <b>${promo.code}</b>`,
    "",
    `Тип: ${promo.type === "percent" ? "процент" : "фикс. сумма"}`,
    `Скидка: ${formatDiscount(promo)}`,
    `Статус: ${status}`,
    `Мин. сумма заказа: ${formatMoney(promo.minOrderAmount || 0)}`,
    `Лимит использований: ${
      promo.maxUses === null || promo.maxUses === undefined ? "без лимита" : promo.maxUses
    }`,
    `Уже использован: ${promo.usedCount || 0} раз`
  ].join("\n");
}


function formatCategoryLine(category) {
  return `#${category.id} <b>${category.name}</b> (slug: ${category.slug}, порядок: ${category.sortOrder})`;
}

function formatProductLine(product) {
  const emoji = product.isActive === false ? "❌" : "✅";
  return `${emoji} #${product.id} <b>${product.name}</b> — ${formatMoney(product.price)}`;
}

function formatProductDetails(product, category) {
  const emoji = product.isActive === false ? "❌" : "✅";

  const lines = [
    `${emoji} #${product.id} <b>${product.name}</b>`,
    "",
    `Категория: ${category ? category.name : "—"}`,
    `Цена: ${formatMoney(product.price)}`,
    `Статус: ${product.isActive === false ? "выключен" : "активен"}`
  ];

  if (product.description) lines.push(`Описание: ${product.description}`);
  if (product.composition) lines.push(`Состав: ${product.composition}`);
  if (product.weight) lines.push(`Граммовка: ${product.weight}`);
  if (product.imageUrl) lines.push(`Картинка: ${product.imageUrl}`);

  return lines.join("\n");
}


const sessions = new Map();

const PROMO_STEPS = {
  CODE: "code",
  TYPE: "type",
  VALUE: "value",
  MIN_ORDER: "minOrder",
  MAX_USES: "maxUses"
};

const PRODUCT_STEPS = {
  CATEGORY: "category",
  NAME: "name",
  DESCRIPTION: "description",
  COMPOSITION: "composition",
  WEIGHT: "weight",
  PRICE: "price",
  IMAGE: "image"
};


const PRODUCT_EDIT_STEPS = {
  DESCRIPTION: "edit_description",
  COMPOSITION: "edit_composition",
  WEIGHT: "edit_weight"
};


const TELEGRAM_MESSAGE_LIMIT = 4096;

async function replyChunked(ctx, text, options = {}) {
  if (text.length <= TELEGRAM_MESSAGE_LIMIT) {
    await ctx.reply(text, options);
    return;
  }

  const lines = text.split("\n");
  let chunk = "";

  for (const line of lines) {
    if ((chunk + line + "\n").length > TELEGRAM_MESSAGE_LIMIT) {
      await ctx.reply(chunk.trimEnd(), options);
      chunk = "";
    }

    chunk += line + "\n";
  }

  if (chunk.trim()) {
    await ctx.reply(chunk.trimEnd(), options);
  }
}


function start() {
  if (!TELEGRAM_BOT_TOKEN) {
    console.warn(
      "⚠️  promoBot: TELEGRAM_BOT_TOKEN не задан — бот управления не запущен."
    );
    return null;
  }

  if (ADMIN_CHAT_IDS.length === 0) {
    console.warn(
      "⚠️  promoBot: не задан ни ADMIN_CHAT_IDS, ни TELEGRAM_CHAT_ID — " +
      "команды управления не будут доступны никому."
    );
  }

  const bot = new Bot(TELEGRAM_BOT_TOKEN, {
    apiRoot: process.env.TELEGRAM_API_ROOT || undefined
  });


  bot.catch(error => {
    console.error("promoBot: необработанная ошибка обработчика:", error);
  });


  async function sendHelp(ctx) {
    if (await denyIfNotAdmin(ctx)) return;

    await ctx.reply(
      [
        "🤖 <b>Управление магазином</b>",
        "",
        "<b>Промокоды</b>",
        "/promo_list — список всех промокодов",
        "/promo_info CODE — подробности по промокоду",
        "/promo_add — добавить промокод (пошагово)",
        "/promo_del CODE — удалить промокод",
        "/promo_on CODE / /promo_off CODE — включить/выключить",
        "",
        "<b>Категории</b>",
        "/category_list — список категорий",
        "/category_add НАЗВАНИЕ — добавить категорию",
        "/category_del SLUG — удалить категорию",
        "",
        "<b>Товары</b>",
        "/product_list [slug категории] — список товаров",
        "/product_info ID — подробности о товаре",
        "/product_add — добавить товар (пошагово)",
        "/product_edit ID — изменить описание, состав или граммовку",
        "/product_del ID — удалить товар",
        "/product_on ID / /product_off ID — включить/выключить",
        "",
        "/cancel — прервать текущий диалог"
      ].join("\n"),
      { parse_mode: "HTML" }
    );
  }

  bot.command("start", sendHelp);
  bot.command("help", sendHelp);


  bot.command("cancel", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const chatId = getChatId(ctx);

    if (sessions.has(chatId)) {
      sessions.delete(chatId);
      await ctx.reply("Диалог прерван.");
    } else {
      await ctx.reply("Нечего отменять.");
    }
  });


  bot.command("promo_list", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const promoCodes = await listPromoCodes();

    if (promoCodes.length === 0) {
      await ctx.reply("Промокодов пока нет. Добавить: /promo_add");
      return;
    }

    await replyChunked(ctx, promoCodes.map(formatPromoLine).join("\n"), {
      parse_mode: "HTML"
    });
  });

  bot.command("promo_info", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const code = normalizePromoCode(ctx.match);

    if (!code) {
      await ctx.reply("Использование: /promo_info CODE");
      return;
    }

    const promo = await findPromoCode(code);

    if (!promo) {
      await ctx.reply(`Промокод ${code} не найден.`);
      return;
    }

    await ctx.reply(formatPromoDetails(promo), { parse_mode: "HTML" });
  });

  async function togglePromo(ctx, active) {
    if (await denyIfNotAdmin(ctx)) return;

    const code = normalizePromoCode(ctx.match);

    if (!code) {
      await ctx.reply(`Использование: /promo_${active ? "on" : "off"} CODE`);
      return;
    }

    const result = await setPromoActive(code, active);

    if (!result.success) {
      await ctx.reply(`❌ ${result.reason}`);
      return;
    }

    await ctx.reply(`${active ? "✅ Включён" : "❌ Выключен"}: <b>${code}</b>`, {
      parse_mode: "HTML"
    });
  }

  bot.command("promo_on", ctx => togglePromo(ctx, true));
  bot.command("promo_off", ctx => togglePromo(ctx, false));

  bot.command("promo_del", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const code = normalizePromoCode(ctx.match);

    if (!code) {
      await ctx.reply("Использование: /promo_del CODE");
      return;
    }

    const promo = await findPromoCode(code);

    if (!promo) {
      await ctx.reply(`Промокод ${code} не найден.`);
      return;
    }

    await ctx.reply(`Удалить промокод <b>${code}</b>?`, {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboardBuilder()
        .text("✅ Да, удалить", `promo_del_confirm:${code}`)
        .text("Отмена", "promo_del_cancel")
        .build()
    });
  });

  bot.command("promo_add", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const chatId = getChatId(ctx);
    sessions.set(chatId, { type: "promo_add", step: PROMO_STEPS.CODE, data: {} });

    await ctx.reply(
      "Добавляем новый промокод.\n\nВведите код (например, SUMMER2026):\n\n" +
      "В любой момент можно отправить /cancel."
    );
  });


  bot.command("category_list", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const categories = await listCategories();

    if (categories.length === 0) {
      await ctx.reply("Категорий пока нет. Добавить: /category_add НАЗВАНИЕ");
      return;
    }

    await replyChunked(ctx, categories.map(formatCategoryLine).join("\n"), {
      parse_mode: "HTML"
    });
  });

  bot.command("category_add", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const name = String(ctx.match || "").trim();

    if (!name) {
      await ctx.reply("Использование: /category_add НАЗВАНИЕ\nНапример: /category_add Роллы");
      return;
    }

    const categories = await listCategories();
    const nextSortOrder = categories.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;

    const result = await addCategory({
      name,
      slug: slugify(name),
      sortOrder: nextSortOrder
    });

    if (!result.success) {
      await ctx.reply(`❌ ${result.reason}`);
      return;
    }

    await ctx.reply(`✅ Категория создана:\n\n${formatCategoryLine(result.category)}`, {
      parse_mode: "HTML"
    });
  });

  bot.command("category_del", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const slug = String(ctx.match || "").trim().toLowerCase();

    if (!slug) {
      await ctx.reply("Использование: /category_del SLUG\n(slug смотри в /category_list)");
      return;
    }

    const categories = await listCategories();
    const category = categories.find(c => c.slug === slug);

    if (!category) {
      await ctx.reply(`Категория со slug "${slug}" не найдена.`);
      return;
    }

    await ctx.reply(
      `Удалить категорию <b>${category.name}</b>? Товары в ней останутся, ` +
      `но потеряют привязку к категории.`,
      {
        parse_mode: "HTML",
        reply_markup: new InlineKeyboardBuilder()
          .text("✅ Да, удалить", `category_del_confirm:${category.id}`)
          .text("Отмена", "category_del_cancel")
          .build()
      }
    );
  });


  bot.command("product_list", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const filterSlug = String(ctx.match || "").trim().toLowerCase();
    const products = await listProducts();

    let filtered = products;

    if (filterSlug) {
      const categories = await listCategories();
      const category = categories.find(c => c.slug === filterSlug);

      if (!category) {
        await ctx.reply(`Категория со slug "${filterSlug}" не найдена.`);
        return;
      }

      filtered = products.filter(p => p.categoryId === category.id);
    }

    if (filtered.length === 0) {
      await ctx.reply("Товаров пока нет. Добавить: /product_add");
      return;
    }

    await replyChunked(ctx, filtered.map(formatProductLine).join("\n"), {
      parse_mode: "HTML"
    });
  });

  bot.command("product_info", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const id = Number(ctx.match);

    if (!Number.isInteger(id)) {
      await ctx.reply("Использование: /product_info ID");
      return;
    }

    const product = await findProductById(id);

    if (!product) {
      await ctx.reply(`Товар #${id} не найден.`);
      return;
    }

    const categories = await listCategories();
    const category = categories.find(c => c.id === product.categoryId);

    await ctx.reply(formatProductDetails(product, category), { parse_mode: "HTML" });
  });

  async function toggleProduct(ctx, active) {
    if (await denyIfNotAdmin(ctx)) return;

    const id = Number(ctx.match);

    if (!Number.isInteger(id)) {
      await ctx.reply(`Использование: /product_${active ? "on" : "off"} ID`);
      return;
    }

    const result = await setProductActive(id, active);

    if (!result.success) {
      await ctx.reply(`❌ ${result.reason}`);
      return;
    }

    await ctx.reply(`${active ? "✅ Включён" : "❌ Выключен"}: #${id} <b>${result.product.name}</b>`, {
      parse_mode: "HTML"
    });
  }

  bot.command("product_on", ctx => toggleProduct(ctx, true));
  bot.command("product_off", ctx => toggleProduct(ctx, false));

  bot.command("product_del", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const id = Number(ctx.match);

    if (!Number.isInteger(id)) {
      await ctx.reply("Использование: /product_del ID");
      return;
    }

    const product = await findProductById(id);

    if (!product) {
      await ctx.reply(`Товар #${id} не найден.`);
      return;
    }

    await ctx.reply(`Удалить товар <b>${product.name}</b>?`, {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboardBuilder()
        .text("✅ Да, удалить", `product_del_confirm:${id}`)
        .text("Отмена", "product_del_cancel")
        .build()
    });
  });

  bot.command("product_edit", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const id = Number(ctx.match);

    if (!Number.isInteger(id)) {
      await ctx.reply("Использование: /product_edit ID");
      return;
    }

    const product = await findProductById(id);

    if (!product) {
      await ctx.reply(`Товар #${id} не найден.`);
      return;
    }

    await ctx.reply(
      `Что изменить у товара <b>${product.name}</b>?`,
      {
        parse_mode: "HTML",
        reply_markup: new InlineKeyboardBuilder()
          .text("📝 Описание", `product_edit_field:description:${id}`)
          .text("🧾 Состав", `product_edit_field:composition:${id}`)
          .row()
          .text("⚖️ Граммовка", `product_edit_field:weight:${id}`)
          .build()
      }
    );
  });

  bot.command("product_add", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const chatId = getChatId(ctx);
    const categories = await listCategories();

    if (categories.length === 0) {
      await ctx.reply(
        "Сначала добавь хотя бы одну категорию: /category_add НАЗВАНИЕ"
      );
      return;
    }

    sessions.set(chatId, { type: "product_add", step: PRODUCT_STEPS.CATEGORY, data: {} });

    const keyboard = new InlineKeyboardBuilder();
    categories.forEach((category, index) => {
      keyboard.text(category.name, `product_add_category:${category.id}`);
      if (index % 2 === 1) keyboard.row();
    });

    await ctx.reply("Добавляем новый товар.\n\nВыберите категорию:", {
      reply_markup: keyboard.build()
    });
  });


  bot.on("callback_query", async ctx => {
    if (await denyIfNotAdmin(ctx)) return;

    const data = ctx.callbackQuery.data || "";
    const chatId = getChatId(ctx);
    const messageId = ctx.callbackQuery.message?.message_id;


    if (data.startsWith("promo_del_confirm:")) {
      const code = data.split(":")[1];
      const result = await deletePromoCode(code);

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: result.success ? `🗑 Промокод <b>${code}</b> удалён.` : `❌ ${result.reason}`,
        parse_mode: "HTML"
      });
      return;
    }

    if (data === "promo_del_cancel") {
      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: "Удаление отменено."
      });
      return;
    }


    if (data.startsWith("category_del_confirm:")) {
      const id = Number(data.split(":")[1]);
      const result = await deleteCategory(id);

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: result.success ? "🗑 Категория удалена." : `❌ ${result.reason}`,
        parse_mode: "HTML"
      });
      return;
    }

    if (data === "category_del_cancel") {
      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: "Удаление отменено."
      });
      return;
    }


    if (data.startsWith("product_del_confirm:")) {
      const id = Number(data.split(":")[1]);
      const result = await deleteProduct(id);

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: result.success ? `🗑 Товар #${id} удалён.` : `❌ ${result.reason}`,
        parse_mode: "HTML"
      });
      return;
    }

    if (data === "product_del_cancel") {
      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: "Удаление отменено."
      });
      return;
    }


    if (data.startsWith("promo_add_type:")) {
      const session = sessions.get(chatId);

      if (!session || session.type !== "promo_add" || session.step !== PROMO_STEPS.TYPE) {
        await ctx.answerCallbackQuery({ text: "Диалог уже неактивен." });
        return;
      }

      const type = data.split(":")[1];
      session.data.type = type;
      session.step = PROMO_STEPS.VALUE;

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text:
          `Тип: ${type === "percent" ? "процент" : "фикс. сумма"}. ` +
          `Теперь введите размер скидки числом ` +
          `(${type === "percent" ? "например, 15" : "например, 300"}):`
      });
      return;
    }


    if (data.startsWith("product_add_category:")) {
      const session = sessions.get(chatId);

      if (!session || session.type !== "product_add" || session.step !== PRODUCT_STEPS.CATEGORY) {
        await ctx.answerCallbackQuery({ text: "Диалог уже неактивен." });
        return;
      }

      const categoryId = Number(data.split(":")[1]);
      session.data.categoryId = categoryId;
      session.step = PRODUCT_STEPS.NAME;

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: "Категория выбрана. Введите название товара:"
      });
      return;
    }


    if (data.startsWith("product_edit_field:")) {
      const [, field, idStr] = data.split(":");
      const id = Number(idStr);

      const product = await findProductById(id);

      if (!product) {
        await ctx.answerCallbackQuery({ text: "Товар уже не найден." });
        return;
      }

      const FIELD_META = {
        description: { step: PRODUCT_EDIT_STEPS.DESCRIPTION, label: "описание", current: product.description },
        composition: { step: PRODUCT_EDIT_STEPS.COMPOSITION, label: "состав", current: product.composition },
        weight: { step: PRODUCT_EDIT_STEPS.WEIGHT, label: "граммовка", current: product.weight }
      };

      const meta = FIELD_META[field];

      if (!meta) {
        await ctx.answerCallbackQuery({ text: "Неизвестное поле." });
        return;
      }

      sessions.set(chatId, {
        type: "product_edit",
        step: meta.step,
        data: { id }
      });

      const currentValue = meta.current;

      await ctx.answerCallbackQuery();
      await ctx.api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text:
          `Текущее значение (${meta.label}):\n` +
          `${currentValue || "— не заполнено —"}\n\n` +
          `Отправьте новый текст (или «-», чтобы очистить поле):`
      });
      return;
    }

    await ctx.answerCallbackQuery();
  });


  bot.on("message", async ctx => {
    const chatId = getChatId(ctx);

    if (!isAdmin(chatId)) return;

    const session = sessions.get(chatId);
    if (!session) return;

    const text = (ctx.message?.text || "").trim();
    if (!text) return;

    if (session.type === "promo_add") {
      await handlePromoAddStep(ctx, chatId, session, text);
      return;
    }

    if (session.type === "product_add") {
      await handleProductAddStep(ctx, chatId, session, text);
      return;
    }

    if (session.type === "product_edit") {
      await handleProductEditStep(ctx, chatId, session, text);
      return;
    }
  });


  async function handlePromoAddStep(ctx, chatId, session, text) {
    switch (session.step) {
      case PROMO_STEPS.CODE: {
        const code = normalizePromoCode(text);

        if (!code) {
          await ctx.reply("Код не может быть пустым. Введите код ещё раз:");
          return;
        }

        if (await findPromoCode(code)) {
          await ctx.reply(`Промокод ${code} уже существует. Введите другой код:`);
          return;
        }

        session.data.code = code;
        session.step = PROMO_STEPS.TYPE;

        await ctx.reply("Выберите тип скидки:", {
          reply_markup: new InlineKeyboardBuilder()
            .text("% Процент", "promo_add_type:percent")
            .text("₽ Фикс. сумма", "promo_add_type:fixed")
            .build()
        });
        return;
      }

      case PROMO_STEPS.VALUE: {
        const value = Number(text.replace(",", "."));

        if (!Number.isFinite(value) || value <= 0) {
          await ctx.reply("Нужно положительное число. Попробуйте ещё раз:");
          return;
        }

        if (session.data.type === "percent" && value > 100) {
          await ctx.reply("Процент не может быть больше 100. Введите ещё раз:");
          return;
        }

        session.data.value = value;
        session.step = PROMO_STEPS.MIN_ORDER;

        await ctx.reply(
          "Минимальная сумма заказа для применения промокода?\n" +
          "Введите число или «-», если без ограничения:"
        );
        return;
      }

      case PROMO_STEPS.MIN_ORDER: {
        if (text === "-") {
          session.data.minOrderAmount = 0;
        } else {
          const minOrder = Number(text.replace(",", "."));

          if (!Number.isFinite(minOrder) || minOrder < 0) {
            await ctx.reply("Нужно неотрицательное число или «-». Ещё раз:");
            return;
          }

          session.data.minOrderAmount = minOrder;
        }

        session.step = PROMO_STEPS.MAX_USES;

        await ctx.reply(
          "Максимальное число использований промокода?\n" +
          "Введите целое число или «-», если без лимита:"
        );
        return;
      }

      case PROMO_STEPS.MAX_USES: {
        if (text === "-") {
          session.data.maxUses = null;
        } else {
          const maxUses = Number(text);

          if (!Number.isInteger(maxUses) || maxUses <= 0) {
            await ctx.reply("Нужно целое положительное число или «-». Ещё раз:");
            return;
          }

          session.data.maxUses = maxUses;
        }

        const result = await addPromoCode(session.data);
        sessions.delete(chatId);

        if (!result.success) {
          await ctx.reply(`❌ Не удалось создать промокод: ${result.reason}`);
          return;
        }

        await ctx.reply(`✅ Промокод создан:\n\n${formatPromoDetails(result.promo)}`, {
          parse_mode: "HTML"
        });
        return;
      }

      default:
        return;
    }
  }


  async function handleProductAddStep(ctx, chatId, session, text) {
    switch (session.step) {
      case PRODUCT_STEPS.NAME: {
        if (!text) {
          await ctx.reply("Название не может быть пустым. Введите ещё раз:");
          return;
        }

        session.data.name = text;
        session.step = PRODUCT_STEPS.DESCRIPTION;

        await ctx.reply("Описание товара? Введите текст или «-», чтобы пропустить:");
        return;
      }

      case PRODUCT_STEPS.DESCRIPTION: {
        session.data.description = text === "-" ? null : text;
        session.step = PRODUCT_STEPS.COMPOSITION;

        await ctx.reply(
          "Состав товара? Например: «Рис, нори, лосось, сливочный сыр, огурец».\n" +
          "Введите текст или «-», чтобы пропустить:"
        );
        return;
      }

      case PRODUCT_STEPS.COMPOSITION: {
        session.data.composition = text === "-" ? null : text;
        session.step = PRODUCT_STEPS.WEIGHT;

        await ctx.reply(
          "Граммовка/объём? Например: «250 г», «8 шт / 220 г», «0.5 л».\n" +
          "Введите текст или «-», чтобы пропустить:"
        );
        return;
      }

      case PRODUCT_STEPS.WEIGHT: {
        session.data.weight = text === "-" ? null : text;
        session.step = PRODUCT_STEPS.PRICE;

        await ctx.reply("Цена товара (число, например 590):");
        return;
      }

      case PRODUCT_STEPS.PRICE: {
        const price = Number(text.replace(",", "."));

        if (!Number.isFinite(price) || price < 0) {
          await ctx.reply("Нужно неотрицательное число. Попробуйте ещё раз:");
          return;
        }

        session.data.price = price;
        session.step = PRODUCT_STEPS.IMAGE;

        await ctx.reply("Ссылка на картинку товара? Введите URL или «-», чтобы пропустить:");
        return;
      }

      case PRODUCT_STEPS.IMAGE: {
        session.data.imageUrl = text === "-" ? null : text;

        const result = await addProduct(session.data);
        sessions.delete(chatId);

        if (!result.success) {
          await ctx.reply(`❌ Не удалось создать товар: ${result.reason}`);
          return;
        }

        await ctx.reply(`✅ Товар создан:\n\n${formatProductDetails(result.product)}`, {
          parse_mode: "HTML"
        });
        return;
      }

      default:
        return;
    }
  }


  async function handleProductEditStep(ctx, chatId, session, text) {
    const newValue = text === "-" ? null : text;
    const EDIT_TARGETS = {
      [PRODUCT_EDIT_STEPS.DESCRIPTION]: { key: "description", label: "Описание" },
      [PRODUCT_EDIT_STEPS.COMPOSITION]: { key: "composition", label: "Состав" },
      [PRODUCT_EDIT_STEPS.WEIGHT]: { key: "weight", label: "Граммовка" }
    };

    const target = EDIT_TARGETS[session.step];

    if (!target) {
      sessions.delete(chatId);
      return;
    }

    const patch = { [target.key]: newValue };

    const result = await updateProduct(session.data.id, patch);
    sessions.delete(chatId);

    if (!result.success) {
      await ctx.reply(`❌ Не удалось сохранить: ${result.reason}`);
      return;
    }

    await ctx.reply(
      `✅ ${target.label} обновлено:\n\n${formatProductDetails(result.product)}`,
      { parse_mode: "HTML" }
    );
  }


  bot.startPolling().catch(error => {
    console.error("promoBot: ошибка long polling:", error.message || error);
  });

  console.log(
    `🤖 promoBot запущен. Админы (chat_id): ${ADMIN_CHAT_IDS.join(", ") || "не заданы"}`
  );

  return bot;
}

module.exports = { start };
