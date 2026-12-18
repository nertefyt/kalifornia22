"use strict";

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const db = require("../db");
const menuStore = require("../menuStore");

const SET = {
  name: "Новогодний",
  description: "Праздничный сет из 7 роллов: классика, запечённые и роллы на чёрном рисе",
  composition: [
    "Филадельфия с мандарином — сыр сливочный, лосось, сладкий мандарин (270 г)",
    "Калифорния с креветкой (240 г)",
    "Ёлочка — сливочный сыр, лосось, зелёная тобика (210 г)",
    "Алая креветка — сливочный сыр, хрустящий огурчик, тигровая креветка, красная тобика (270 г)",
    "Запечённый с лососем (240 г)",
    "Бонито Black — чёрный рис, сливочный сыр, хрустящий огурчик, стружка тунца, жареный лосось (220 г)",
    "Чёрный Си — чёрный рис, хрустящий огурчик, жареный лосось, запечённая шапочка Яки (240 г)"
  ].join("\n"),
  weight: "1690 г",
  imageUrl: "/img/new-year-set.png"
};

async function main() {
  const priceArg = process.argv[2];
  const price = priceArg === undefined ? undefined : Number(String(priceArg).replace(",", "."));

  if (priceArg !== undefined && (!Number.isFinite(price) || price <= 0)) {
    throw new Error(`Некорректная цена: "${priceArg}". Пример: node scripts/add_new_year_set.js 2990`);
  }

  const category = await menuStore.findCategoryBySlug("sets");
  if (!category) {
    throw new Error("Категория «Сеты» (slug: sets) не найдена в базе.");
  }

  const products = await menuStore.listProducts();
  const existing = products.find(p => p.name === SET.name && p.categoryId === category.id);

  if (existing) {
    const patch = { ...SET };
    if (price !== undefined) patch.price = price;
    const result = await menuStore.updateProduct(existing.id, patch);
    if (!result.success) throw new Error(result.reason);
    console.log(`Сет «${SET.name}» обновлён (id ${existing.id}), цена ${result.product.price} ₽.`);
    return;
  }

  if (price === undefined) {
    throw new Error("Укажите цену сета: node scripts/add_new_year_set.js 2990");
  }

  const result = await menuStore.addProduct({ ...SET, categoryId: category.id, price, isActive: true });
  if (!result.success) throw new Error(result.reason);
  console.log(`Сет «${SET.name}» добавлен (id ${result.product.id}), цена ${price} ₽.`);
}

main()
  .catch(error => {
    console.error("Ошибка:", error.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool?.end?.());
