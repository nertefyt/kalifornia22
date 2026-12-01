"use strict";


function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}


async function insertOrder(client, {
  customerName,
  customerPhone,
  deliveryType,
  address,
  totalAmount,
  discountAmount,
  promocodeUsed
}) {
  const result = await client.query(
    `INSERT INTO orders
     (customer_name, customer_phone, delivery_type, address,
      total_amount, discount_amount, promocode_used)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, created_at`,
    [
      customerName,
      customerPhone,
      deliveryType,
      address || null,
      toNumber(totalAmount),
      toNumber(discountAmount, 0),
      promocodeUsed || null
    ]
  );

  return result.rows[0];
}


async function insertOrderItems(client, orderId, items) {
  if (!items.length) {
    return;
  }

  const values = [];
  const placeholders = items.map((item, index) => {
    const base = index * 8;

    values.push(
      orderId,
      item.productId ?? null,
      item.productName,
      toNumber(item.unitPrice),
      Number(item.quantity),
      item.variantId ?? null,
      item.variantName ?? null,
      JSON.stringify(item.options || [])
    );

    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::jsonb)`;
  });

  await client.query(
    `INSERT INTO order_items
     (order_id, product_id, product_name, unit_price, quantity, variant_id, variant_name, options)
     VALUES ${placeholders.join(", ")}`,
    values
  );
}


async function findOrderById(db, id) {
  const orderResult = await db.query("SELECT * FROM orders WHERE id = $1", [id]);

  if (!orderResult.rows[0]) {
    return null;
  }

  const itemsResult = await db.query(
    "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
    [id]
  );

  return {
    ...orderResult.rows[0],
    items: itemsResult.rows
  };
}

module.exports = {
  insertOrder,
  insertOrderItems,
  findOrderById
};
