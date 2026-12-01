/*
╔══════════════════════════════════════════════════════════════╗
║                         APP.JS                              ║
║          ОСНОВНОЙ КЛИЕНТСКИЙ СКРИПТ САЙТА                  ║
╚══════════════════════════════════════════════════════════════╝
*/

"use strict";

/* ============================================================
   1. КОНФИГУРАЦИЯ ПРИЛОЖЕНИЯ
   ============================================================ */

const APP_CONFIG = {
  storageKey: "sushi_shop_cart_v1",
  menuApiUrl: "/api/menu",
  productApiUrl: "/api/products",
  promoApiUrl: "/api/promo/validate",
  checkoutApiUrl: "/api/checkout",
  yandexMaps: {
    enabled: true,
    apiKey: "3ac6cb66-4b7f-440d-b36e-8992f63f0831",
    latitude: 53.307724,
    longitude: 83.560264,
    zoom: 16,
    shopName: "Калифорния",
    shopAddress: "Барнаул, Мозаичная 44б"
  },
  currency: "RUB",
  locale: "ru-RU"
};

/* ============================================================
   2. ГЛОБАЛЬНОЕ СОСТОЯНИЕ ПРИЛОЖЕНИЯ
   ============================================================ */
const appState = {
  cart: [],
  promo: null,
  fulfillmentType: "delivery",
  mapLoaded: false,
  map: null,
  toastTimer: null
};

/*
 * Меню сайта.
 *
 * Раньше эти данные приходили из отдельного статического файла
 * menu-data.js, который нужно было подключать <script> ДО app.js
 * и вручную обновлять при каждом изменении ассортимента.
 *
 * Теперь меню приходит с сервера (GET /api/menu, PostgreSQL) —
 * см. loadMenuFromServer() в разделе 6. Если этот файл всё ещё
 * подключён в HTML — его нужно убрать, он больше не нужен
 * и его содержимое просто не будет использовано.
 *
 * До первой успешной загрузки — null, чтобы остальной код
 * (validateMenuData) видел явно "меню ещё не готово",
 * а не путал это с "меню пустое".
 */
let menuData = {
  categories: null,
  products: null
};

/* ============================================================
   3. DOM ELEMENTS
   ============================================================ */

const DOM = {};

function cacheDomElements() {
  DOM.categoryNav = document.getElementById("categoryNav");
  DOM.menuCategories = document.getElementById("menuCategories");
  DOM.openCartButton = document.getElementById("openCartButton");
  DOM.floatingCartButton = document.getElementById("floatingCartButton");
  DOM.closeCartButton = document.getElementById("closeCartButton");
  DOM.cartModal = document.getElementById("cartModal");
  DOM.checkoutModal = document.getElementById("checkoutModal");
  DOM.modalOverlay = document.getElementById("modalOverlay");
  DOM.cartItems = document.getElementById("cartItems");
  DOM.emptyCart = document.getElementById("emptyCart");
  DOM.cartSummary = document.getElementById("cartSummary");
  DOM.headerCartCount = document.getElementById("headerCartCount");
  DOM.floatingCartCount = document.getElementById("floatingCartCount");
  DOM.floatingCartTotal = document.getElementById("floatingCartTotal");
  DOM.cartSubtotal = document.getElementById("cartSubtotal");
  DOM.cartDelivery = document.getElementById("cartDelivery");
  DOM.cartTotal = document.getElementById("cartTotal");
  DOM.checkoutTotal = document.getElementById("checkoutTotal");
  DOM.checkoutButton = document.getElementById("checkoutButton");
  DOM.closeCheckoutButton = document.getElementById("closeCheckoutButton");
  DOM.checkoutForm = document.getElementById("checkoutForm");
  DOM.promoCode = document.getElementById("promoCode");
  DOM.applyPromoButton = document.getElementById("applyPromoButton");
  DOM.promoMessage = document.getElementById("promoMessage");
  DOM.toast = document.getElementById("toast");
  DOM.toastMessage = document.getElementById("toastMessage");
  DOM.deliveryMap = document.getElementById("deliveryMap");
}

/* ============================================================
   4. ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
   ============================================================ */

function formatPrice(price) {
  const numericPrice = Number(price) || 0;
  return new Intl.NumberFormat(APP_CONFIG.locale, {
    style: "currency",
    currency: APP_CONFIG.currency,
    maximumFractionDigits: 0
  }).format(numericPrice);
}

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizePhone(phone) {
  return String(phone || "").trim().replace(/[^\d+]/g, "");
}

function isValidPhone(phone) {
  const normalized = normalizePhone(phone);
  const digits = normalized.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function getProductById(productId) {
  if (typeof menuData === "undefined" || !Array.isArray(menuData.products)) return null;
  return menuData.products.find(product => product.id === productId) || null;
}

/* ============================================================
   5. TOAST
   ============================================================ */

function showToast(message) {
  if (!DOM.toast || !DOM.toastMessage) return;
  DOM.toastMessage.textContent = message;
  DOM.toast.classList.add("toast-visible");

  clearTimeout(appState.toastTimer);
  appState.toastTimer = setTimeout(() => {
    DOM.toast.classList.remove("toast-visible");
  }, 2800);
}

/* ============================================================
   6. ЗАГРУЗКА МЕНЮ С СЕРВЕРА
   ============================================================ */

/*
 * Тянет меню с GET /api/menu (PostgreSQL на бэкенде) и приводит
 * его к той же форме, в которой раньше жил статический menuData
 * из menu-data.js — чтобы весь остальной код файла (renderMenu,
 * getProductById, корзина и т.д.) остался БЕЗ ИЗМЕНЕНИЙ.
 *
 * Важный нюанс: id категорий и товаров в БД — числа (SERIAL),
 * а весь код ниже сравнивает id со строками из data-атрибутов
 * (button.dataset.productId и т.п., они всегда строки). Поэтому
 * здесь id сразу приводятся к строке — один раз, в одном месте,
 * а не в десятке сравнений по всему файлу.
 */
async function loadMenuFromServer() {
  try {
    const response = await fetch(APP_CONFIG.menuApiUrl, {
      headers: { "Accept": "application/json" }
    });

    let data = null;
    try { data = await response.json(); } catch { data = null; }

    if (!response.ok || !data || data.success !== true || !Array.isArray(data.categories)) {
      throw new Error(data?.message || "Сервер вернул некорректное меню.");
    }

    const categories = data.categories.map(category => ({
      id: String(category.id),
      name: category.name,
      slug: category.slug
      // description в текущей схеме БД нет — секция сама
      // корректно обходится без неё (см. renderCategorySection).
    }));

    const products = data.categories.flatMap(category =>
      (category.products || []).map(product => ({
        id: String(product.id),
        category: String(category.id),
        name: product.name,
        description: product.description,
        price: product.price,
        image: product.imageUrl,
        weight: product.weight,
        available: product.isActive !== false,
        // Размеры и группы добавок (у простых товаров — пустые массивы).
        variants: Array.isArray(product.variants) ? product.variants : [],
        modifierGroups: Array.isArray(product.modifierGroups) ? product.modifierGroups : []
        // badge в текущей схеме БД нет — карточка просто не покажет
        // этот необязательный элемент.
      }))
    );

    menuData = { categories, products };
  } catch (error) {
    console.error("Не удалось загрузить меню с сервера:", error);
    menuData = { categories: null, products: null };
  }
}

/* ============================================================
   7. РЕНДЕРИНГ МЕНЮ
   ============================================================ */

function renderMenu() {
  if (!DOM.categoryNav || !DOM.menuCategories) {
    console.error("Не найдены контейнеры меню.");
    return;
  }

  DOM.categoryNav.innerHTML = "";
  DOM.menuCategories.innerHTML = "";

  if (typeof menuData === "undefined" || !Array.isArray(menuData.categories)) {
    DOM.menuCategories.innerHTML = `<div class="no-products">Не удалось загрузить меню.</div>`;
    return;
  }

  menuData.categories.forEach((category, index) => {
    renderCategoryNavigationItem(category, index);
    renderCategorySection(category, index);
  });

  initCategoryObserver();
}

function renderCategoryNavigationItem(category, index) {
  const button = document.createElement("a");
  button.className = "category-button";
  button.href = `#category-${encodeURIComponent(category.id)}`;
  button.dataset.categoryId = category.id;
  button.textContent = category.name;

  if (index === 0) button.classList.add("active");
  DOM.categoryNav.appendChild(button);
}

function renderCategorySection(category, index) {
  const section = document.createElement("section");
  section.className = "category-section";
  section.id = `category-${category.id}`;
  section.dataset.categoryId = category.id;

  const header = document.createElement("div");
  header.className = "category-header";
  header.innerHTML = `
    <div>
      <h2>${escapeHtml(category.name)}</h2>
      ${category.description ? `<p>${escapeHtml(category.description)}</p>` : ""}
    </div>
  `;
  section.appendChild(header);

  const productsGrid = document.createElement("div");
  productsGrid.className = "products-grid";

  const products = menuData.products.filter(product => product.category === category.id);

  if (products.length === 0) {
    productsGrid.innerHTML = `<div class="no-products">В этой категории пока нет товаров.</div>`;
  } else {
    products.forEach(product => {
      productsGrid.appendChild(createProductCard(product));
    });
  }

  section.appendChild(productsGrid);
  DOM.menuCategories.appendChild(section);
}

/* ============================================================
   7А. РАЗМЕРЫ И ДОБАВКИ (варианты и модификаторы)
   ============================================================ */

/*
 * Товар может быть:
 *  - простым (суши): variants = [], modifierGroups = [];
 *  - с одним размером: размер выбирается сам, селектор не показывается;
 *  - с несколькими размерами и/или соусами: нужен выбор в окне товара.
 *
 * ВАЖНО: цены здесь — только для показа. Итог всегда пересчитывает
 * сервер по id размера и добавок (см. /api/checkout).
 */

const toCents = value => Math.round(Number(value) * 100);

function needsChoice(product) {
  return (product?.variants || []).length > 1 ||
    (product?.modifierGroups || []).length > 0;
}

/*
 * Уникальный ключ строки корзины: один и тот же товар с разным
 * размером или набором добавок — разные строки; порядок добавок
 * на ключ не влияет.
 */
function makeLineKey(productId, variantId, modifierIds = []) {
  const mods = [...modifierIds].map(Number).sort((a, b) => a - b).join(",");
  return `${productId}|${variantId || 0}|${mods}`;
}

/*
 * Находит размер и добавки товара по id и считает цену одной штуки.
 * null — если выбор некорректен (размер/добавка пропали из меню и т.п.).
 */
function resolveCartLine(product, line) {
  const variants = product.variants || [];
  let variant = null;

  if (variants.length > 0) {
    if (line.variantId === null || line.variantId === undefined || line.variantId === "") {
      if (variants.length !== 1) return null;
      variant = variants[0];
    } else {
      variant = variants.find(v => String(v.id) === String(line.variantId)) || null;
      if (!variant) return null;
    }
  } else if (line.variantId !== null && line.variantId !== undefined && line.variantId !== "") {
    return null;
  }

  const options = [];
  for (const rawId of Array.isArray(line.modifierIds) ? line.modifierIds : []) {
    const id = Number(rawId);
    let found = null;

    for (const group of product.modifierGroups || []) {
      const option = group.options.find(o => o.id === id);
      if (option) { found = { ...option, groupId: group.id, group: group.name }; break; }
    }

    if (!found) return null;
    options.push(found);
  }

  const cents = toCents(variant ? variant.price : product.price) +
    options.reduce((sum, option) => sum + toCents(option.price), 0);

  return { variant, options, unitPrice: cents / 100 };
}

function cardPriceHtml(product) {
  const prefix = (product.variants || []).length > 1 ? "от " : "";
  return `<strong class="product-price">${prefix}${formatPrice(product.price)}</strong>`;
}

function createProductCard(product) {
  const card = document.createElement("article");
  card.className = "product-card";
  card.dataset.productId = product.id;

  if (!product.available) card.classList.add("product-unavailable");

  const imageHtml = product.image
    ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">
       <div class="product-image-placeholder" style="display:none;" aria-hidden="true">🍣</div>`
    : `<div class="product-image-placeholder" aria-hidden="true">🍣</div>`;

  card.innerHTML = `
    <div class="product-image">
      ${imageHtml}
      ${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}
      ${!product.available ? `<span class="unavailable-label">Нет в наличии</span>` : ""}
    </div>
    <div class="product-content">
      <h3 class="product-title">${escapeHtml(product.name)}</h3>
      ${product.weight ? `<div class="product-weight">${escapeHtml(product.weight)}</div>` : ""}
      <div class="product-footer">
        ${cardPriceHtml(product)}
        <button type="button" class="add-to-cart-button" data-product-id="${escapeHtml(product.id)}" ${!product.available ? "disabled" : ""}>
          ${product.available ? (needsChoice(product) ? "Выбрать" : "В корзину") : "Недоступно"}
        </button>
      </div>
    </div>
  `;
  return card;
}

function handleMenuClick(event) {
  const addButton = event.target.closest(".add-to-cart-button");
  if (addButton) {
    const product = getProductById(addButton.dataset.productId);

    // Шаурма и другие товары с выбором — сначала окно товара.
    if (product && product.available && needsChoice(product)) {
      openProductDetail(product.id);
      return;
    }

    addToCart(addButton.dataset.productId);
    return;
  }

  /*
   * Клик по карточке где угодно, кроме кнопки "в корзину" —
   * открывает отдельную страницу товара (состав, описание).
   * Работает и для недоступных товаров (available: false) —
   * посмотреть состав можно, добавить в корзину нельзя
   * (кнопка внутри карточки товара тоже задизейблена).
   */
  const card = event.target.closest(".product-card");
  if (card) {
    openProductDetail(card.dataset.productId);
  }
}

/* ============================================================
   8А. СТРАНИЦА ТОВАРА (состав, описание, добавление в корзину)
   ============================================================ */

/*
 * Отдельная "страница" товара сделана как модалка поверх меню —
 * тем же способом, каким уже сделаны модалки корзины и чекаута
 * (переиспользует .modal-close-button, .modal-overlay и т.д. из
 * styles.css). Технически это не отдельный HTML-файл, а один
 * переиспользуемый блок: при открытии в него подставляются данные
 * конкретного товара, при закрытии — просто прячется.
 *
 * URL при открытии получает вид #product-123 — так на товар можно
 * дать прямую ссылку, и кнопка "назад" в браузере закрывает
 * карточку (см. hashchange ниже), а не уводит со всего сайта.
 */

let currentProductDetailId = null;

function ensureProductModal() {
  if (document.getElementById("productModal")) return;

  const modal = document.createElement("div");
  modal.className = "product-modal";
  modal.id = "productModal";
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = `
    <div class="cart-modal-header">
      <h2 id="productModalTitle">Товар</h2>
      <button type="button" class="modal-close-button" id="closeProductModalButton" aria-label="Закрыть">×</button>
    </div>
    <div class="product-modal-body">
      <div class="product-modal-image" id="productModalImage">
        <div class="product-image-placeholder" aria-hidden="true">🍣</div>
      </div>
      <div class="product-modal-content">
        <div class="product-modal-meta">
          <strong class="product-modal-price" id="productModalPrice"></strong>
          <span class="product-modal-weight" id="productModalWeight" hidden></span>
        </div>
        <div class="product-options" id="productModalOptions"></div>
        <p class="product-options-hint" id="productModalHint" hidden></p>
        <div class="product-modal-section">
          <h3>Описание</h3>
          <p id="productModalDescription">—</p>
        </div>
        <div class="product-modal-section" id="productModalCompositionSection">
          <h3>Состав</h3>
          <p id="productModalComposition">—</p>
        </div>
        <p class="product-modal-unavailable" id="productModalUnavailable" hidden>
          Сейчас этого товара нет в наличии.
        </p>
      </div>
    </div>
    <div class="product-modal-footer">
      <div class="cart-item-controls" id="productModalStepper">
        <button type="button" class="quantity-button" id="productModalDecrease" aria-label="Уменьшить количество">−</button>
        <span id="productModalQuantity">1</span>
        <button type="button" class="quantity-button" id="productModalIncrease" aria-label="Увеличить количество">+</button>
      </div>
      <button type="button" class="add-to-cart-button" id="productModalAddButton">В корзину</button>
    </div>
  `;

  document.body.appendChild(modal);

  document.getElementById("closeProductModalButton").addEventListener("click", closeProductDetail);
  document.getElementById("productModalIncrease").addEventListener("click", () => changeProductModalQuantity(1));
  document.getElementById("productModalDecrease").addEventListener("click", () => changeProductModalQuantity(-1));
  document.getElementById("productModalAddButton").addEventListener("click", handleProductModalAddToCart);
  document.getElementById("productModalOptions").addEventListener("change", handleProductOptionChange);
}

/* ---------- выбор размера и добавок в окне товара ---------- */

let currentModalProduct = null;
let modalSelection = { variantId: null, modifierIds: [] };

function resetModalSelection(product) {
  modalSelection = {
    variantId: product?.variants?.length ? product.variants[0].id : null,
    modifierIds: []
  };
}

function getGroupSelectedCount(group) {
  return group.options.filter(o => modalSelection.modifierIds.includes(o.id)).length;
}

function getSelectionProblem(product) {
  for (const group of product.modifierGroups || []) {
    const min = Math.min(group.minSelect, group.options.length);
    if (getGroupSelectedCount(group) < min) return `Выберите: ${group.name}`;
  }
  return null;
}

function optionPriceLabel(price) {
  return Number(price) > 0 ? `+${formatPrice(price)}` : "";
}

function groupHint(group) {
  const min = Math.min(group.minSelect, group.options.length);
  if (group.maxSelect === 1) return min > 0 ? "обязательно" : "по желанию";
  return `${min > 0 ? "обязательно, " : ""}до ${group.minSelect}`;
}

let renderedOptionsKey = null;

function renderProductOptions(product) {
  const container = document.getElementById("productModalOptions");
  if (!container) return;

  /*
   * Окно товара рисуется дважды (сразу из меню и после ответа сервера).
   * Если опции не изменились — DOM не пересоздаём: иначе клик, сделанный
   * в момент перерисовки, попал бы в уже удалённый элемент и потерялся.
   */
  const key = JSON.stringify([product.id, product.variants, product.modifierGroups]);
  if (key === renderedOptionsKey && container.children.length > 0) {
    syncOptionInputs();
    return;
  }
  renderedOptionsKey = key;

  let html = "";

  if ((product.variants || []).length > 1) {
    html += `<fieldset class="option-group"><legend>Размер</legend>` +
      product.variants.map(v => `
        <label class="option-row">
          <input type="radio" name="pm-variant" value="${v.id}">
          <span class="option-name">${escapeHtml(v.name)}${v.weight ? ` <small>${escapeHtml(v.weight)}</small>` : ""}</span>
          <span class="option-price">${formatPrice(v.price)}</span>
        </label>`).join("") + `</fieldset>`;
  }

  for (const group of product.modifierGroups || []) {
    const min = Math.min(group.minSelect, group.options.length);
    const useRadio = group.maxSelect === 1 && min >= 1;

    html += `<fieldset class="option-group"><legend>${escapeHtml(group.name)} <span class="option-hint">${groupHint(group)}</span></legend>` +
      group.options.map(o => `
        <label class="option-row">
          <input type="${useRadio ? "radio" : "checkbox"}" name="pm-group-${group.id}" data-group-id="${group.id}" value="${o.id}">
          <span class="option-name">${escapeHtml(o.name)}</span>
          <span class="option-price">${optionPriceLabel(o.price)}</span>
        </label>`).join("") + `</fieldset>`;
  }

  container.innerHTML = html;
  container.hidden = html === "";
  syncOptionInputs();
}

function syncOptionInputs() {
  const container = document.getElementById("productModalOptions");
  const product = currentModalProduct;
  if (!container || !product) return;

  container.querySelectorAll('input[name="pm-variant"]').forEach(input => {
    input.checked = Number(input.value) === modalSelection.variantId;
  });

  for (const group of product.modifierGroups || []) {
    const atMax = group.maxSelect > 1 && getGroupSelectedCount(group) >= group.maxSelect;

    container.querySelectorAll(`input[data-group-id="${group.id}"]`).forEach(input => {
      const checked = modalSelection.modifierIds.includes(Number(input.value));
      input.checked = checked;
      input.disabled = atMax && !checked;
    });
  }
}

function handleProductOptionChange(event) {
  const input = event.target;
  const product = currentModalProduct;
  if (!product || !(input instanceof HTMLInputElement)) return;

  if (input.name === "pm-variant") {
    modalSelection.variantId = Number(input.value);
  } else {
    const group = (product.modifierGroups || []).find(g => g.id === Number(input.dataset.groupId));
    if (!group) return;

    const optionId = Number(input.value);
    const groupIds = group.options.map(o => o.id);

    if (group.maxSelect === 1) {
      // «Один из»: выбор заменяет предыдущий в этой группе.
      modalSelection.modifierIds = modalSelection.modifierIds.filter(id => !groupIds.includes(id));
      if (input.checked) modalSelection.modifierIds.push(optionId);
    } else if (input.checked) {
      if (getGroupSelectedCount(group) >= group.maxSelect) {
        showToast(`«${group.name}»: можно выбрать не более ${group.maxSelect}`);
      } else {
        modalSelection.modifierIds.push(optionId);
      }
    } else {
      modalSelection.modifierIds = modalSelection.modifierIds.filter(id => id !== optionId);
    }
  }

  syncOptionInputs();
  updateProductModalPrice();
}

function updateProductModalPrice() {
  const product = currentModalProduct;
  if (!product) return;

  const quantity = Number(document.getElementById("productModalQuantity")?.textContent) || 1;
  const resolved = resolveCartLine(product, modalSelection);
  const unitPrice = resolved ? resolved.unitPrice : Number(product.price);

  document.getElementById("productModalPrice").textContent = formatPrice(unitPrice);

  const weightEl = document.getElementById("productModalWeight");
  const weight = resolved?.variant?.weight || product.weight;
  weightEl.textContent = weight || "";
  weightEl.hidden = !weight;

  const problem = needsChoice(product) ? getSelectionProblem(product) : null;
  const hint = document.getElementById("productModalHint");
  hint.textContent = problem || "";
  hint.hidden = !problem;

  const button = document.getElementById("productModalAddButton");
  if (product.available === false) return;

  button.disabled = Boolean(problem) || !resolved;
  button.textContent = needsChoice(product)
    ? `В корзину · ${formatPrice(unitPrice * quantity)}`
    : "В корзину";
}

function changeProductModalQuantity(delta) {
  const span = document.getElementById("productModalQuantity");
  if (!span) return;
  const next = Math.max(1, Math.min(99, Number(span.textContent) + delta));
  span.textContent = String(next);
  updateProductModalPrice();
}

function handleProductModalAddToCart() {
  if (!currentProductDetailId) return;
  const quantity = Number(document.getElementById("productModalQuantity")?.textContent) || 1;
  const product = currentModalProduct || getProductById(currentProductDetailId);

  if (product && needsChoice(product)) {
    const problem = getSelectionProblem(product);
    if (problem) { showToast(problem); return; }
  }

  const added = addToCart(currentProductDetailId, {
    variantId: modalSelection.variantId,
    modifierIds: modalSelection.modifierIds,
    quantity
  });

  if (!added) return;

  closeProductDetail();
  openCart();
}

/*
 * id товара может прийти и строкой (клик по карточке,
 * dataset всегда строка), и числом (из хэша при прямой ссылке) —
 * продукт в menuData всегда хранится с id-строкой (см.
 * loadMenuFromServer), поэтому здесь всегда приводим к строке.
 */
async function openProductDetail(productId) {
  ensureProductModal();
  const id = String(productId);
  currentProductDetailId = id;

  const modal = document.getElementById("productModal");
  if (!modal) return;

  if (window.location.hash !== `#product-${id}`) {
    window.location.hash = `product-${id}`;
  }

  modal.classList.add("modal-visible");
  modal.setAttribute("aria-hidden", "false");
  DOM.modalOverlay?.classList.add("overlay-visible");
  document.body.classList.add("modal-open");

  document.getElementById("productModalQuantity").textContent = "1";
  resetModalSelection(getProductById(id));

  /*
   * Сначала показываем то, что уже есть в memoData (мгновенно,
   * без сетевого запроса) — у неё уже есть name/price/description
   * из общего /api/menu. Состав (composition) в неё при желании
   * можно не грузить отдельно: сверху "дотягиваем" полную карточку
   * через /api/products/:id, которая его отдаёт гарантированно.
   */
  const cachedProduct = getProductById(id);
  if (cachedProduct) {
    renderProductModal(cachedProduct);
  }

  try {
    const response = await fetch(`${APP_CONFIG.productApiUrl}/${encodeURIComponent(id)}`);
    let data = null;
    try { data = await response.json(); } catch { data = null; }

    if (response.ok && data?.success && data.product) {
      renderProductModal({
        id: String(data.product.id),
        name: data.product.name,
        description: data.product.description,
        composition: data.product.composition,
        weight: data.product.weight,
        price: data.product.price,
        image: data.product.imageUrl,
        available: data.product.isActive !== false,
        // /api/products/:id не отдаёт размеры и добавки — берём их из меню.
        variants: cachedProduct?.variants || [],
        modifierGroups: cachedProduct?.modifierGroups || []
      });
    } else if (!cachedProduct) {
      showToast(data?.message || "Не удалось загрузить товар.");
      closeProductDetail();
    }
  } catch (error) {
    console.error("Не удалось загрузить карточку товара:", error);
    // cachedProduct уже показан — если его не было, просто молчим,
    // не дублируем toast поверх уже показанного выше.
  }
}

function renderProductModal(product) {
  if (!product || String(product.id) !== currentProductDetailId) return;

  currentModalProduct = product;
  document.getElementById("productModalTitle").textContent = product.name || "Товар";
  document.getElementById("productModalPrice").textContent = formatPrice(product.price);
  renderProductOptions(product);

  const weightEl = document.getElementById("productModalWeight");
  if (product.weight) {
    weightEl.textContent = product.weight;
    weightEl.hidden = false;
  } else {
    weightEl.hidden = true;
  }
  document.getElementById("productModalDescription").textContent = product.description || "Без описания.";

  const compositionSection = document.getElementById("productModalCompositionSection");
  if (product.composition) {
    compositionSection.hidden = false;
    document.getElementById("productModalComposition").textContent = product.composition;
  } else {
    compositionSection.hidden = true;
  }

  const imageContainer = document.getElementById("productModalImage");
  imageContainer.innerHTML = product.image
    ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" decoding="async">
       <div class="product-image-placeholder" style="display:none;" aria-hidden="true">🍣</div>`
    : `<div class="product-image-placeholder" aria-hidden="true">🍣</div>`;

  const isAvailable = product.available !== false;
  document.getElementById("productModalUnavailable").hidden = isAvailable;
  document.getElementById("productModalStepper").style.display = isAvailable ? "" : "none";

  const addButton = document.getElementById("productModalAddButton");
  addButton.disabled = !isAvailable;
  addButton.textContent = isAvailable ? "В корзину" : "Недоступно";

  updateProductModalPrice();
}

function closeProductDetail() {
  const modal = document.getElementById("productModal");
  if (!modal) return;

  modal.classList.remove("modal-visible");
  modal.setAttribute("aria-hidden", "true");
  currentProductDetailId = null;
  closeOverlayIfNecessary();

  if (window.location.hash.startsWith("#product-")) {
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }
}

function restoreProductFromHash() {
  const hash = window.location.hash;
  if (!hash.startsWith("#product-")) return;
  const productId = decodeURIComponent(hash.replace("#product-", ""));
  openProductDetail(productId);
}

/* ============================================================
   9. НАВИГАЦИЯ ПО КАТЕГОРИЯМ
   ============================================================ */

function handleCategoryNavigation(event) {
  const button = event.target.closest(".category-button");
  if (!button) return;
  event.preventDefault();
  scrollToCategory(button.dataset.categoryId);
}

function scrollToCategory(categoryId) {
  const section = document.querySelector(`.category-section[data-category-id="${CSS.escape(categoryId)}"]`);
  if (!section) return;

  section.scrollIntoView({ behavior: "smooth", block: "start" });
  setActiveCategory(categoryId);

  if (history.replaceState) {
    history.replaceState(null, "", `#category-${encodeURIComponent(categoryId)}`);
  }
}

function setActiveCategory(categoryId) {
  document.querySelectorAll(".category-button").forEach(button => {
    button.classList.toggle("active", button.dataset.categoryId === categoryId);
  });
}

function initCategoryObserver() {
  const sections = document.querySelectorAll(".category-section");
  if (!sections.length) return;

  const observer = new IntersectionObserver(
    entries => {
      const visibleSections = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (visibleSections.length) {
        setActiveCategory(visibleSections[0].target.dataset.categoryId);
      }
    },
    { root: null, rootMargin: "-140px 0px -55% 0px", threshold: [0.1, 0.25, 0.5] }
  );

  sections.forEach(section => observer.observe(section));
}

/* ============================================================
   10. LOCAL STORAGE
   ============================================================ */

function saveCartToStorage() {
  try {
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(appState.cart));
  } catch (error) {
    console.error("Не удалось сохранить корзину:", error);
  }
}

function loadCartFromStorage() {
  try {
    const storedCart = localStorage.getItem(APP_CONFIG.storageKey);
    if (!storedCart) { appState.cart = []; return; }
    const parsed = JSON.parse(storedCart);
    if (!Array.isArray(parsed)) { appState.cart = []; return; }

    /*
     * Старый формат корзины — { id, quantity } — читается как есть
     * (variantId = null, добавок нет). Строки с размером/добавками,
     * которых больше нет в меню, отбрасываются.
     */
    const lines = new Map();

    for (const item of parsed) {
      if (!item || typeof item.id !== "string" || !Number.isFinite(Number(item.quantity))) continue;

      const product = getProductById(item.id);
      if (!product) continue;

      const modifierIds = (Array.isArray(item.modifierIds) ? item.modifierIds : [])
        .map(Number)
        .sort((a, b) => a - b);

      const resolved = resolveCartLine(product, {
        variantId: item.variantId ?? null,
        modifierIds
      });
      if (!resolved) continue;

      const variantId = resolved.variant ? resolved.variant.id : null;
      const key = makeLineKey(product.id, variantId, modifierIds);
      const quantity = Math.max(1, Math.floor(Number(item.quantity)));

      const existing = lines.get(key);
      if (existing) existing.quantity += quantity;
      else lines.set(key, { key, id: product.id, variantId, modifierIds, quantity });
    }

    appState.cart = [...lines.values()];
    saveCartToStorage();
  } catch (error) {
    console.error("Не удалось загрузить корзину:", error);
    appState.cart = [];
  }
}

/* ============================================================
   11. КОРЗИНА
   ============================================================ */

/*
 * Добавляет строку в корзину. Возвращает true, если добавлено.
 * options: { variantId?, modifierIds?, quantity? }.
 * Один и тот же товар с разным размером/добавками — разные строки
 * (ключ строки: productId|variantId|modifierIds).
 */
function addToCart(productId, options = {}) {
  const product = getProductById(productId);
  if (!product) { showToast("Товар не найден."); return false; }
  if (!product.available) { showToast("Этот товар сейчас недоступен."); return false; }

  const quantity = Math.max(1, Math.min(99, Math.floor(Number(options.quantity)) || 1));
  const modifierIds = [...new Set((options.modifierIds || []).map(Number))].sort((a, b) => a - b);

  const resolved = resolveCartLine(product, {
    variantId: options.variantId ?? null,
    modifierIds
  });

  if (!resolved || (needsChoice(product) && getSelectionProblemFor(product, modifierIds))) {
    showToast("Выберите размер и добавки.");
    openProductDetail(product.id);
    return false;
  }

  const variantId = resolved.variant ? resolved.variant.id : null;
  const key = makeLineKey(product.id, variantId, modifierIds);

  const existingLine = appState.cart.find(line => line.key === key);
  if (existingLine) existingLine.quantity += quantity;
  else appState.cart.push({ key, id: product.id, variantId, modifierIds, quantity });

  saveCartToStorage();
  updateCartUI();
  showToast(`${product.name} добавлен в корзину`);
  return true;
}

// Проверка min/max групп добавок для набора id (без окна товара).
function getSelectionProblemFor(product, modifierIds) {
  for (const group of product.modifierGroups || []) {
    const count = group.options.filter(o => modifierIds.includes(o.id)).length;
    if (count < Math.min(group.minSelect, group.options.length)) return `Выберите: ${group.name}`;
    if (count > group.maxSelect) return `«${group.name}»: слишком много`;
  }
  return null;
}

function removeFromCart(lineKey) {
  const line = appState.cart.find(item => item.key === lineKey);
  const product = line ? getProductById(line.id) : null;
  appState.cart = appState.cart.filter(item => item.key !== lineKey);
  saveCartToStorage();
  updateCartUI();
  if (product) showToast(`${product.name} удалён из корзины`);
}

function changeCartQuantity(lineKey, delta) {
  const item = appState.cart.find(cartItem => cartItem.key === lineKey);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) { removeFromCart(lineKey); return; }
  saveCartToStorage();
  updateCartUI();
}

function clearCart() {
  appState.cart = [];
  appState.promo = null;
  if (DOM.promoCode) DOM.promoCode.value = "";
  if (DOM.promoMessage) { DOM.promoMessage.textContent = ""; DOM.promoMessage.className = "promo-message"; }
  saveCartToStorage();
  updateCartUI();
}

/*
 * Строки корзины в виде «товар + выбранные размер и добавки».
 * price здесь — цена ОДНОЙ штуки с учётом размера и платных добавок
 * (поэтому getCartSubtotal и остальные расчёты работают без изменений);
 * id — по-прежнему id товара, а key — уникальный ключ строки.
 */
function getCartProducts() {
  return appState.cart.map(cartItem => {
    const product = getProductById(cartItem.id);
    if (!product) return null;

    const resolved = resolveCartLine(product, cartItem);
    if (!resolved) return null;

    return {
      ...product,
      key: cartItem.key,
      variantId: resolved.variant ? resolved.variant.id : null,
      variantName: resolved.variant ? resolved.variant.name : "",
      options: resolved.options,
      modifierIds: cartItem.modifierIds || [],
      price: resolved.unitPrice,
      quantity: cartItem.quantity
    };
  }).filter(Boolean);
}

function getCartQuantity() {
  return getCartProducts().reduce((total, p) => total + p.quantity, 0);
}

function getCartSubtotal() {
  return getCartProducts().reduce((total, p) => total + (Number(p.price) * p.quantity), 0);
}

function getPromoDiscount() {
  if (!appState.promo) return 0;
  const discount = Number(appState.promo.discount);
  if (!Number.isFinite(discount) || discount < 0) return 0;
  return Math.min(discount, getCartSubtotal());
}

function getCartTotal() {
  return Math.max(0, getCartSubtotal() - getPromoDiscount());
}

/* ============================================================
   12. ОТРИСОВКА КОРЗИНЫ
   ============================================================ */

function updateCartUI() {
  renderCartItems();
  updateCartCounters();
  updateCartSummary();
}

function updateCartCounters() {
  const quantity = getCartQuantity();
  if (DOM.headerCartCount) DOM.headerCartCount.textContent = quantity;
  if (DOM.floatingCartCount) DOM.floatingCartCount.textContent = quantity;
  if (DOM.floatingCartTotal) DOM.floatingCartTotal.textContent = formatPrice(getCartTotal());
}

function renderCartItems() {
  if (!DOM.cartItems) return;
  const products = getCartProducts();
  DOM.cartItems.innerHTML = "";
  products.forEach(product => DOM.cartItems.appendChild(createCartItem(product)));

  if (DOM.emptyCart) DOM.emptyCart.hidden = products.length > 0;
  if (DOM.cartSummary) DOM.cartSummary.hidden = products.length === 0;
}

function cartItemOptionsHtml(product) {
  if (!product.options || product.options.length === 0) return "";

  const text = product.options
    .map(option => Number(option.price) > 0
      ? `${option.name} +${formatPrice(option.price)}`
      : option.name)
    .join(", ");

  return `<div class="cart-item-options">${escapeHtml(text)}</div>`;
}

function createCartItem(product) {
  const item = document.createElement("div");
  item.className = "cart-item";
  const imageHtml = product.image
    ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">`
    : `<div class="cart-item-placeholder" aria-hidden="true">🍣</div>`;

  item.innerHTML = `
    <div class="cart-item-image">${imageHtml}</div>
    <div class="cart-item-main">
      <h3>${escapeHtml(product.name)}${product.variantName && (product.variants || []).length > 1 ? ` <span class="cart-item-variant">${escapeHtml(product.variantName)}</span>` : ""}</h3>
      ${cartItemOptionsHtml(product)}
      <strong>${formatPrice(product.price)}</strong>
      <div class="cart-item-controls">
        <button type="button" class="quantity-button" data-cart-action="decrease" data-line-key="${escapeHtml(product.key)}" aria-label="Уменьшить quantity">−</button>
        <span>${product.quantity}</span>
        <button type="button" class="quantity-button" data-cart-action="increase" data-line-key="${escapeHtml(product.key)}" aria-label="Увеличить quantity">+</button>
      </div>
    </div>
    <button type="button" class="remove-cart-item" data-cart-action="remove" data-line-key="${escapeHtml(product.key)}" aria-label="Удалить ${escapeHtml(product.name)}">×</button>
  `;
  return item;
}

function handleCartClick(event) {
  const button = event.target.closest("[data-cart-action]");
  if (!button) return;
  const action = button.dataset.cartAction;
  const lineKey = button.dataset.lineKey;

  if (action === "increase") changeCartQuantity(lineKey, 1);
  if (action === "decrease") changeCartQuantity(lineKey, -1);
  if (action === "remove") removeFromCart(lineKey);
}

function updateCartSummary() {
  const subtotal = getCartSubtotal();
  const discount = getPromoDiscount();
  const total = getCartTotal();

  if (DOM.cartSubtotal) DOM.cartSubtotal.textContent = formatPrice(subtotal);
  if (DOM.cartDelivery) {
    DOM.cartDelivery.textContent = appState.fulfillmentType === "pickup" ? "Самовывоз" : "Рассчитаем после оформления";
  }
  if (DOM.cartTotal) DOM.cartTotal.textContent = formatPrice(total);
  if (DOM.checkoutTotal) DOM.checkoutTotal.textContent = formatPrice(total);

  renderDiscountRow(discount);
}

function renderDiscountRow(discount) {
  if (!DOM.cartSummary) return;
  let discountRow = DOM.cartSummary.querySelector(".promo-discount-row");

  if (discount <= 0) {
    if (discountRow) discountRow.remove();
    return;
  }

  if (!discountRow) {
    discountRow = document.createElement("div");
    discountRow.className = "summary-row promo-discount-row";
    const totalRow = DOM.cartSummary.querySelector(".summary-total");
    if (totalRow) DOM.cartSummary.insertBefore(discountRow, totalRow);
    else DOM.cartSummary.appendChild(discountRow);
  }

  discountRow.innerHTML = `
    <span>Скидка ${appState.promo?.code ? `(${escapeHtml(appState.promo.code)})` : ""}</span>
    <strong>−${formatPrice(discount)}</strong>
  `;
}

/* ============================================================
   13. МОДАЛЬНЫЕ ОКНА
   ============================================================ */

function openCart() {
  if (!DOM.cartModal) return;
  DOM.cartModal.classList.add("modal-visible");
  if (DOM.modalOverlay) DOM.modalOverlay.classList.add("overlay-visible");
  DOM.cartModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  updateCartUI();
}

function closeCart() {
  if (!DOM.cartModal) return;
  DOM.cartModal.classList.remove("modal-visible");
  DOM.cartModal.setAttribute("aria-hidden", "true");
  closeOverlayIfNecessary();
}

function openCheckout() {
  if (getCartProducts().length === 0) {
    showToast("Сначала добавьте товары в корзину.");
    return;
  }
  closeCart();
  if (!DOM.checkoutModal) return;

  DOM.checkoutModal.classList.add("modal-visible");
  if (DOM.modalOverlay) DOM.modalOverlay.classList.add("overlay-visible");
  DOM.checkoutModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");

  updateCheckoutFormState();
  updateCartSummary();
}

function closeCheckout() {
  if (!DOM.checkoutModal) return;
  DOM.checkoutModal.classList.remove("modal-visible");
  DOM.checkoutModal.setAttribute("aria-hidden", "true");
  closeOverlayIfNecessary();
}

function closeOverlayIfNecessary() {
  const cartVisible = DOM.cartModal?.classList.contains("modal-visible");
  const checkoutVisible = DOM.checkoutModal?.classList.contains("modal-visible");
  const productVisible = document.getElementById("productModal")?.classList.contains("modal-visible");

  if (!cartVisible && !checkoutVisible && !productVisible) {
    DOM.modalOverlay?.classList.remove("overlay-visible");
    document.body.classList.remove("modal-open");
  }
}

function closeAllModals() {
  DOM.cartModal?.classList.remove("modal-visible");
  DOM.checkoutModal?.classList.remove("modal-visible");
  DOM.modalOverlay?.classList.remove("overlay-visible");
  DOM.cartModal?.setAttribute("aria-hidden", "true");
  DOM.checkoutModal?.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");

  if (document.getElementById("productModal")) {
    closeProductDetail();
  }
}

/* ============================================================
   14. СПОСОБ ПОЛУЧЕНИЯ
   ============================================================ */

function ensureFulfillmentControls() {
  if (!DOM.checkoutForm || DOM.checkoutForm.querySelector(".fulfillment-type-group")) return;
  const addressGroup = document.getElementById("customerAddress")?.closest(".form-group");
  if (!addressGroup) return;

  const wrapper = document.createElement("fieldset");
  wrapper.className = "payment-fieldset fulfillment-type-group";
  wrapper.innerHTML = `
    <legend>Способ получения</legend>
    <label class="radio-card">
      <input type="radio" name="fulfillmentType" value="delivery" checked>
      <span class="radio-card-content">
        <strong>🚗 Доставка</strong>
        <small>Курьер привезёт заказ</small>
      </span>
    </label>
    <label class="radio-card">
      <input type="radio" name="fulfillmentType" value="pickup">
      <span class="radio-card-content">
        <strong>🏪 Самовывоз</strong>
        <small>По адресу: ул. Мозаичная, д. 44б</small>
      </span>
    </label>
  `;

  addressGroup.parentNode.insertBefore(wrapper, addressGroup);
  wrapper.querySelectorAll('input[name="fulfillmentType"]').forEach(radio => {
    radio.addEventListener("change", handleFulfillmentChange);
  });
}

function handleFulfillmentChange(event) {
  appState.fulfillmentType = event.target.value;
  updateCheckoutFormState();
  updateCartSummary();
}

function getFulfillmentType() {
  const selected = DOM.checkoutForm?.querySelector('input[name="fulfillmentType"]:checked');
  return selected?.value || appState.fulfillmentType || "delivery";
}

function updateCheckoutFormState() {
  if (!DOM.checkoutForm) return;

  const addressInput = document.getElementById("customerAddress");
  const apartmentInput = document.getElementById("customerApartment");
  const entranceInput = document.getElementById("customerEntrance");
  const addressGroup = addressInput?.closest(".form-group");
  const apartmentGroup = apartmentInput?.closest(".form-group");
  const entranceGroup = entranceInput?.closest(".form-group");

  const isDelivery = getFulfillmentType() === "delivery";
  const paymentInput = DOM.checkoutForm.querySelector('input[name="payment"]:checked');
  const isCash = paymentInput?.value === "cash";

  const changeFromGroup = document.getElementById("changeFromGroup");
  const changeFromInput = document.getElementById("changeFrom");

  const needChangeFrom = isDelivery && isCash;

  if (changeFromGroup) {
    changeFromGroup.style.display = needChangeFrom ? "" : "none";
  }

  if (changeFromInput) {
    changeFromInput.disabled = !needChangeFrom;
    changeFromInput.required = false;

    if (!needChangeFrom) {
      changeFromInput.value = "";
    }
  }
  if (addressInput) { addressInput.disabled = !isDelivery; addressInput.required = isDelivery; }
  if (apartmentInput) apartmentInput.disabled = !isDelivery;
  if (entranceInput) entranceInput.disabled = !isDelivery;

  if (addressGroup) addressGroup.style.display = isDelivery ? "" : "none";
  if (apartmentGroup && entranceGroup) {
    const row = apartmentGroup.closest(".form-row");
    if (row) row.style.display = isDelivery ? "" : "none";
  }

  appState.fulfillmentType = getFulfillmentType();
}

/* ============================================================
   15. ПРОМОКОДЫ
   ============================================================ */

function clearPromo() {
  appState.promo = null;
  if (DOM.promoMessage) { DOM.promoMessage.textContent = ""; DOM.promoMessage.className = "promo-message"; }
  updateCartSummary();
}

async function validatePromoCode() {
  if (!DOM.promoCode) return;
  const code = DOM.promoCode.value.trim().toUpperCase();

  if (!code) { clearPromo(); showPromoMessage("Введите промокод.", "error"); return; }
  const cartProducts = getCartProducts();
  if (cartProducts.length === 0) { showPromoMessage("Корзина пуста.", "error"); return; }

  setPromoButtonLoading(true);

  try {
    /*
     * Раньше сюда отправлялся готовый subtotal числом — тот же
     * риск подмены суммы, что и в checkout, только в миниатюре.
     * Теперь отправляем id+quantity, а сумму для проверки скидки
     * сервер сам считает по честным ценам из БД (см. server.js).
     */
    const response = await fetch(APP_CONFIG.promoApiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        code,
        items: cartProducts.map(product => ({
          id: product.id,
          quantity: product.quantity,
          variantId: product.variantId,
          modifierIds: product.modifierIds
        }))
      })
    });

    let data = null;
    try { data = await response.json(); } catch { data = null; }

    if (!response.ok || !data || data.success !== true) {
      clearPromo();
      showPromoMessage(data?.message || "Промокод недействителен.", "error");
      return;
    }

    const serverPromo = data.promo || {};
    const discount = Number(serverPromo.discount);
    const subtotal = getCartSubtotal();

    if (!Number.isFinite(discount) || discount < 0) {
      clearPromo();
      showPromoMessage("Сервер вернул некорректную скидку.", "error");
      return;
    }

    appState.promo = {
      code: serverPromo.code || code,
      type: serverPromo.type || "percent",
      value: Number(serverPromo.value) || 0,
      discount: Math.min(discount, subtotal)
    };

    showPromoMessage(data.message || `Промокод ${code} применён.`, "success");
    updateCartUI();

  } catch (error) {
    console.error("Ошибка проверки промокода:", error);
    clearPromo();
    showPromoMessage("Не удалось проверить промокод. Попробуйте позже.", "error");
  } finally {
    setPromoButtonLoading(false);
  }
}

function showPromoMessage(message, type) {
  if (!DOM.promoMessage) return;
  DOM.promoMessage.textContent = message;
  DOM.promoMessage.className = `promo-message ${type}`;
}

function setPromoButtonLoading(loading) {
  if (!DOM.applyPromoButton) return;
  DOM.applyPromoButton.disabled = loading;
  DOM.applyPromoButton.textContent = loading ? "Проверка..." : "Применить";
}

/* ============================================================
   16. ВАЛИДАЦИЯ ФОРМЫ
   ============================================================ */

function clearFormErrors() {
  DOM.checkoutForm?.querySelectorAll(".field-error").forEach(el => el.remove());
  DOM.checkoutForm?.querySelectorAll(".input-error").forEach(el => el.classList.remove("input-error"));
}

function showFieldError(input, message) {
  if (!input) return;
  input.classList.add("input-error");
  const error = document.createElement("small");
  error.className = "field-error";
  error.textContent = message;
  input.insertAdjacentElement("afterend", error);
}

function ensureValidationStyles() {
  if (document.getElementById("app-validation-styles")) return;
  const style = document.createElement("style");
  style.id = "app-validation-styles";
  style.textContent = `
    .input-error { border-color: #D93025 !important; box-shadow: 0 0 0 3px rgba(217, 48, 37, 0.08) !important; }
    .field-error { display: block; margin-top: 5px; color: #D93025; font-size: 11px; line-height: 1.3; }
  `;
  document.head.appendChild(style);
}

function validateCheckoutForm() {
  clearFormErrors();
  if (!DOM.checkoutForm) return { valid: false, errors: ["Форма оформления не найдена."] };

  const errors = [];
  const nameInput = document.getElementById("customerName");
  const phoneInput = document.getElementById("customerPhone");
  const addressInput = document.getElementById("customerAddress");
  const fulfillmentType = getFulfillmentType();

  if ((nameInput?.value.trim() || "").length < 2) {
    errors.push("Укажите ваше имя.");
    showFieldError(nameInput, "Введите имя.");
  }

  if (!isValidPhone(phoneInput?.value.trim() || "")) {
    errors.push("Укажите корректный номер телефона.");
    showFieldError(phoneInput, "Введите корректный номер телефона.");
  }

  const consentInput = document.getElementById("personalDataConsent");
  if (consentInput && !consentInput.checked) {
    errors.push("Нужно согласие на обработку персональных данных.");
    showFieldError(consentInput, "Отметьте согласие, чтобы отправить заказ.");
  }

  if (fulfillmentType === "delivery" && (addressInput?.value.trim() || "").length < 5) {
    errors.push("Укажите адрес доставки.");
    showFieldError(addressInput, "Укажите улицу, дом и необходимые данные.");
  }
  const paymentInput = DOM.checkoutForm?.querySelector('input[name="payment"]:checked');
  const changeFromInput = document.getElementById("changeFrom");

  const isCashDelivery =
    fulfillmentType === "delivery" &&
    paymentInput?.value === "cash";

  if (isCashDelivery && changeFromInput?.value) {
    const changeFrom = Number(changeFromInput.value);
    const orderTotal = getCartTotal();

    if (!Number.isFinite(changeFrom) || changeFrom <= 0) {
      errors.push("Укажите корректную сумму для сдачи.");
      showFieldError(changeFromInput, "Введите сумму больше нуля.");
    } else if (changeFrom < orderTotal) {
      errors.push("Сумма для сдачи не может быть меньше суммы заказа.");
      showFieldError(
        changeFromInput,
        `Укажите сумму не меньше ${formatPrice(orderTotal)}.`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/* ============================================================
   17. ФОРМИРОВАНИЕ ЗАКАЗА
   ============================================================ */

function buildCheckoutPayload() {
  const nameInput = document.getElementById("customerName");
  const phoneInput = document.getElementById("customerPhone");
  const addressInput = document.getElementById("customerAddress");
  const apartmentInput = document.getElementById("customerApartment");
  const entranceInput = document.getElementById("customerEntrance");
  const commentInput = document.getElementById("customerComment");
  const paymentInput = DOM.checkoutForm?.querySelector('input[name="payment"]:checked');
  const fulfillmentType = getFulfillmentType();

  /*
   * ВАЖНО: раньше сюда клали name/price/total по каждому товару
   * и отдельный объект pricing с итоговой суммой. Сервер теперь
   * их даже не читает — цену и состав заказа он полностью
   * пересчитывает сам по id из PostgreSQL (см. /api/checkout
   * в server.js), поэтому здесь достаточно id и количества.
   * Отправлять цену с браузера больше нет смысла: даже если
   * её подделать, на итоговую сумму заказа это не повлияет.
   */
  return {
    personalDataConsent: Boolean(document.getElementById("personalDataConsent")?.checked),
    customer: {
      name: nameInput?.value.trim() || "",
      phone: normalizePhone(phoneInput?.value)
    },
    fulfillment: {
      type: fulfillmentType,
      address: fulfillmentType === "delivery" ? addressInput?.value.trim() || "" : "",
      apartment: fulfillmentType === "delivery" ? apartmentInput?.value.trim() || "" : "",
      entrance: fulfillmentType === "delivery" ? entranceInput?.value.trim() || "" : "",
      comment: commentInput?.value.trim() || ""
    },
    payment: {
      method: paymentInput?.value || "cash",
      changeFrom: (
        fulfillmentType === "delivery" &&
        paymentInput?.value === "cash"
      )
        ? Number(document.getElementById("changeFrom")?.value || 0)
        : null
    },
    items: getCartProducts().map(product => ({
      id: product.id,
      quantity: product.quantity,
      variantId: product.variantId,
      modifierIds: product.modifierIds
    })),
    promo: appState.promo ? { code: appState.promo.code } : null
  };
}

/* ============================================================
   18. ОТПРАВКА ЗАКАЗА
   ============================================================ */

function setCheckoutButtonLoading(loading) {
  const button = DOM.checkoutForm?.querySelector(".submit-order-button");
  if (!button) return;
  button.disabled = loading;
  button.textContent = loading ? "Отправляем заказ..." : "Отправить заказ";
}

async function submitCheckout(event) {
  event.preventDefault();
  const validation = validateCheckoutForm();

  if (!validation.valid) {
    showToast(validation.errors[0] || "Проверьте заполнение формы.");
    DOM.checkoutForm?.querySelector(".input-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  if (!getCartProducts().length) {
    showToast("Корзина пуста.");
    closeCheckout();
    return;
  }

  setCheckoutButtonLoading(true);

  try {
    const response = await fetch(APP_CONFIG.checkoutApiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(buildCheckoutPayload())
    });

    let data = null;
    try { data = await response.json(); } catch { data = null; }

    if (!response.ok || !data || data.success !== true) {
      throw new Error(data?.message || "Не удалось оформить заказ.");
    }

    showToast(data.message || "Заказ успешно оформлен!");
    clearCart();
    DOM.checkoutForm.reset();

    const deliveryRadio = DOM.checkoutForm.querySelector('input[name="fulfillmentType"][value="delivery"]');
    if (deliveryRadio) deliveryRadio.checked = true;
    appState.fulfillmentType = "delivery";
    updateCheckoutFormState();
    closeCheckout();

  } catch (error) {
    console.error("Ошибка отправки заказа:", error);
    showToast(error.message || "Не удалось отправить заказ. Попробуйте ещё раз.");
  } finally {
    setCheckoutButtonLoading(false);
  }
}

/* ============================================================
   19. ЯНДЕКС.КАРТЫ
   ============================================================ */

function renderMapPlaceholder(message) {
  if (!DOM.deliveryMap) return;
  const existingPlaceholder = DOM.deliveryMap.querySelector(".map-placeholder");

  if (existingPlaceholder) {
    let messageElement = existingPlaceholder.querySelector(".map-api-message");
    if (!messageElement) {
      messageElement = document.createElement("div");
      messageElement.className = "map-api-message";
      messageElement.style.cssText = `
        position: absolute; left: 50%; top: 20px; z-index: 10;
        transform: translateX(-50%); padding: 8px 12px; border-radius: 999px;
        background: rgba(255,255,255,.94); color: #555; font-size: 11px;
        font-weight: 700; white-space: nowrap; box-shadow: 0 4px 20px rgba(0,0,0,.08);
      `;
      existingPlaceholder.appendChild(messageElement);
    }
    messageElement.textContent = message;
    return;
  }

  DOM.deliveryMap.innerHTML = `
    <div class="map-placeholder" style="min-height:300px; display:flex; align-items:center; justify-content:center; padding:30px; text-align:center; background:#f3eee8; color:#555;">
      ${escapeHtml(message)}
    </div>
  `;
}

function loadYandexMapsScript() {
  return new Promise((resolve, reject) => {
    if (window.ymaps) { resolve(window.ymaps); return; }
    if (!APP_CONFIG.yandexMaps.apiKey) { reject(new Error("API key Яндекс.Карт не указан.")); return; }

    const existingScript = document.querySelector('script[data-yandex-maps="true"]');
    if (existingScript) {
      existingScript.addEventListener("load", () => window.ymaps ? resolve(window.ymaps) : reject(new Error("Ошибка загрузки.")));
      existingScript.addEventListener("error", () => reject(new Error("Ошибка сетевого запроса.")));
      return;
    }

    const script = document.createElement("script");
    script.dataset.yandexMaps = "true";
    script.src = `https://api-maps.yandex.ru/2.1/?apikey=${encodeURIComponent(APP_CONFIG.yandexMaps.apiKey)}&lang=ru_RU`;
    script.async = true;
    script.onload = () => window.ymaps ? resolve(window.ymaps) : reject(new Error("y-maps отсутствует."));
    script.onerror = () => reject(new Error("Ошибка сети."));
    document.head.appendChild(script);
  });
}

/* ============================================================
   COOKIE-БАННЕР (152-ФЗ)
   Сам сайт cookie не ставит (корзина хранится в localStorage),
   но Яндекс.Карты ставят свои cookie — поэтому карту загружаем
   только после «Принять». При «Отклонить» показываем адрес текстом.
   ============================================================ */
const COOKIE_CONSENT_KEY = "k22_cookie_consent";

function getCookieConsent() {
  try { return localStorage.getItem(COOKIE_CONSENT_KEY); } catch (e) { return null; }
}

function setCookieConsent(value) {
  try { localStorage.setItem(COOKIE_CONSENT_KEY, value); } catch (e) { /* приватный режим */ }
}

function initCookieBanner() {
  const banner = document.getElementById("cookieBanner");
  if (!banner) return;
  if (getCookieConsent()) return;

  banner.hidden = false;
  banner.addEventListener("click", event => {
    const button = event.target.closest("[data-cookie-choice]");
    if (!button) return;
    const choice = button.dataset.cookieChoice;
    setCookieConsent(choice);
    banner.hidden = true;
    if (choice === "accepted") initYandexMap();
  });
}

async function initYandexMap() {
  if (!APP_CONFIG.yandexMaps.enabled || !DOM.deliveryMap) return;
  if (getCookieConsent() !== "accepted") {
    renderMapPlaceholder("Карта Яндекса появится после согласия на cookie. Адрес: г. Барнаул, ул. Мозаичная, 44б");
    return;
  }
  if (!APP_CONFIG.yandexMaps.apiKey) {
    renderMapPlaceholder("Укажите API key Яндекс.Карт в app.js");
    return;
  }

  try {
    const ymaps = await loadYandexMapsScript();
    await new Promise(resolve => ymaps.ready(resolve));

    const latitude = Number(APP_CONFIG.yandexMaps.latitude);
    const longitude = Number(APP_CONFIG.yandexMaps.longitude);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error("Некорректные координаты.");
    }

    DOM.deliveryMap.innerHTML = "";
    appState.map = new ymaps.Map(DOM.deliveryMap, {
      center: [latitude, longitude],
      zoom: APP_CONFIG.yandexMaps.zoom,
      controls: ["zoomControl", "fullscreenControl"]
    });

    const placemark = new ymaps.Placemark(
      [latitude, longitude],
      {
        balloonContentHeader: escapeHtml(APP_CONFIG.yandexMaps.shopName),
        balloonContentBody: escapeHtml(APP_CONFIG.yandexMaps.shopAddress),
        hintContent: escapeHtml(APP_CONFIG.yandexMaps.shopName)
      },
      { preset: "islands#orangeFoodIcon" }
    );

    appState.map.geoObjects.add(placemark);
    window.addEventListener("resize", () => appState.map?.container.fitToViewport());
    appState.mapLoaded = true;

  } catch (error) {
    console.error("Ошибка Яндекс.Карт:", error);
    renderMapPlaceholder("Карта временно недоступна");
  }
}

/* ============================================================
   20. ОБРАБОТЧИКИ СОБЫТИЙ И ИНИЦИАЛИЗАЦИЯ
   ============================================================ */

function handleEmptyCartMenuButton() {
  document.getElementById("emptyCartMenuButton")?.addEventListener("click", () => {
    closeCart();
    document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" });
  });
}

function initMenuEvents() {
  DOM.menuCategories?.addEventListener("click", handleMenuClick);
  DOM.categoryNav?.addEventListener("click", handleCategoryNavigation);
}

function initCartEvents() {
  DOM.openCartButton?.addEventListener("click", openCart);
  DOM.floatingCartButton?.addEventListener("click", openCart);
  DOM.closeCartButton?.addEventListener("click", closeCart);
  DOM.cartItems?.addEventListener("click", handleCartClick);
  DOM.checkoutButton?.addEventListener("click", openCheckout);
  DOM.closeCheckoutButton?.addEventListener("click", closeCheckout);
  DOM.modalOverlay?.addEventListener("click", closeAllModals);
  handleEmptyCartMenuButton();
}

function initKeyboardEvents() {
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeAllModals();
  });
}

function initCheckoutEvents() {
  DOM.checkoutForm?.addEventListener("submit", submitCheckout);
  DOM.applyPromoButton?.addEventListener("click", validatePromoCode);
  DOM.checkoutForm?.querySelectorAll('input[name="payment"]').forEach(radio => {
    radio.addEventListener("change", updateCheckoutFormState);
  });
  DOM.promoCode?.addEventListener("input", () => { if (appState.promo) clearPromo(); });
  DOM.promoCode?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      validatePromoCode();
    }
  });
}

function restoreCategoryFromHash() {
  const hash = window.location.hash;
  if (!hash.startsWith("#category-")) return;
  const categoryId = decodeURIComponent(hash.replace("#category-", ""));
  setTimeout(() => scrollToCategory(categoryId), 100);
}

function initImageErrorHandling() {
  document.addEventListener("error", event => {
    const image = event.target;
    if (image.tagName !== "IMG" || image.dataset.fallbackApplied === "true") return;
    image.dataset.fallbackApplied = "true";

    // заменяет inline onerror="..." (их запрещает Content-Security-Policy)
    const placeholder = image.nextElementSibling;
    if (placeholder && placeholder.classList.contains("product-image-placeholder")) {
      image.style.display = "none";
      placeholder.style.display = "flex";
    }

    const cartImage = image.closest(".cart-item-image");
    if (cartImage) image.style.display = "none";
  }, true);
}

function validateMenuData() {
  if (!menuData || !Array.isArray(menuData.categories) || !Array.isArray(menuData.products)) {
    console.error("Меню не загружено или повреждено (см. ошибку запроса GET /api/menu выше).");

    if (DOM.menuCategories) {
      DOM.menuCategories.innerHTML = `<div class="no-products">Не удалось загрузить меню. Обновите страницу.</div>`;
    }

    showToast("Не удалось загрузить меню. Проверьте соединение и обновите страницу.");
    return false;
  }
  return true;
}

async function initApp() {
  cacheDomElements();

  await loadMenuFromServer();
  if (!validateMenuData()) return;

  ensureValidationStyles();
  loadCartFromStorage();
  renderMenu();
  ensureFulfillmentControls();
  updateCheckoutFormState();
  updateCartUI();

  initMenuEvents();
  initCartEvents();
  initCheckoutEvents();
  initKeyboardEvents();
  initImageErrorHandling();

  restoreCategoryFromHash();
  restoreProductFromHash();
  initCookieBanner();
  initYandexMap();

  /*
   * Если карточка товара открыта и пользователь жмёт "назад"
   * в браузере — хэш меняется сам, но саму модалку это не
   * закрывает (это просто смена URL). Слушаем hashchange и
   * закрываем карточку, если хэш уже не #product-...
   */
  window.addEventListener("hashchange", () => {
    if (!window.location.hash.startsWith("#product-") && currentProductDetailId) {
      closeProductDetail();
    }
  });

  if (!window.location.hash) window.scrollTo(0, 0);
  console.info("Sushi Shop App успешно запущен.");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
