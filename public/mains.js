/**
 * LA TABERNA — app.js
 * Navegación SPA, formulario de pedidos, validaciones,
 * caché en sessionStorage, async/await.
 */

'use strict';

/* ═══════════════════════════════════════════════════
   DATOS DEL MENÚ
   ═══════════════════════════════════════════════════ */
const MENU_DATA = [
  // Alimentos
  { id: 'al-1',  name: 'Quesadillas',          cat: '🍔 Alimentos',          price: 45 },
  { id: 'al-2',  name: 'Sandwich',              cat: '🍔 Alimentos',          price: 50 },
  { id: 'al-3',  name: 'Mini Pizza',            cat: '🍔 Alimentos',          price: 55 },
  { id: 'al-4',  name: 'Nuggets de Pollo',      cat: '🍔 Alimentos',          price: 60 },
  { id: 'al-5',  name: 'Flautas 4 pz',          cat: '🍔 Alimentos',          price: 50 },
  { id: 'al-6',  name: 'Chilaquiles',           cat: '🍔 Alimentos',          price: 65 },
  // Botanas
  { id: 'bo-1',  name: 'Papas a la francesa',   cat: '🥣 Botanas',            price: 40 },
  { id: 'bo-2',  name: 'Nachos',                cat: '🥣 Botanas',            price: 45 },
  { id: 'bo-3',  name: 'Churritos',             cat: '🥣 Botanas',            price: 25 },
  { id: 'bo-4',  name: 'Palomitas',             cat: '🥣 Botanas',            price: 25 },
  { id: 'bo-5',  name: 'Cacahuates preparados', cat: '🥣 Botanas',            price: 30 },
  { id: 'bo-6',  name: 'Cueritos',              cat: '🥣 Botanas',            price: 30 },
  { id: 'bo-7',  name: 'Banderillas',           cat: '🥣 Botanas',            price: 35 },
  { id: 'bo-8',  name: 'Dedos de queso',        cat: '🥣 Botanas',            price: 40 },
  { id: 'bo-9',  name: 'Salchipapas',           cat: '🥣 Botanas',            price: 50 },
  { id: 'bo-10', name: 'Maruchan',              cat: '🥣 Botanas',            price: 20 },
  // Postres
  { id: 'po-1',  name: 'Carlota',               cat: '🍰 Postres',            price: 45 },
  { id: 'po-2',  name: 'Brownie con helado',    cat: '🍰 Postres',            price: 60 },
  { id: 'po-3',  name: 'Pastel',                cat: '🍰 Postres',            price: 50 },
  { id: 'po-4',  name: 'Galletas',              cat: '🍰 Postres',            price: 30 },
  { id: 'po-5',  name: 'Pay de Queso',          cat: '🍰 Postres',            price: 55 },
  { id: 'po-6',  name: 'Tarta de Manzana',      cat: '🍰 Postres',            price: 55 },
  { id: 'po-7',  name: 'Nieve',                 cat: '🍰 Postres',            price: 30 },
  // Bebidas calientes
  { id: 'bc-1',  name: 'Café Americano',        cat: '☕ Bebidas Calientes',  price: 30 },
  { id: 'bc-2',  name: 'Capuchino',             cat: '☕ Bebidas Calientes',  price: 40 },
  { id: 'bc-3',  name: 'Café con leche',        cat: '☕ Bebidas Calientes',  price: 35 },
  { id: 'bc-4',  name: 'Chocolate Caliente',    cat: '☕ Bebidas Calientes',  price: 35 },
  // Té
  { id: 'te-1',  name: 'Té de Chai',            cat: '🫖 Té',                 price: 30 },
  { id: 'te-2',  name: 'Té de Manzanilla',      cat: '🫖 Té',                 price: 25 },
  { id: 'te-3',  name: 'Té de Frutos Rojos',    cat: '🫖 Té',                 price: 30 },
  { id: 'te-4',  name: 'Té de Hierbabuena',     cat: '🫖 Té',                 price: 25 },
  { id: 'te-5',  name: 'Té de Cúrcuma',         cat: '🫖 Té',                 price: 30 },
  { id: 'te-6',  name: 'Té de Limón',           cat: '🫖 Té',                 price: 25 },
  // Frappés y Malteadas
  { id: 'fr-1',  name: 'Frappé / Malteada Chocolate', cat: '🥤 Frappés y Malteadas', price: 65 },
  { id: 'fr-2',  name: 'Frappé / Malteada Fresa',     cat: '🥤 Frappés y Malteadas', price: 65 },
  { id: 'fr-3',  name: 'Frappé / Malteada Vainilla',  cat: '🥤 Frappés y Malteadas', price: 65 },
  { id: 'fr-4',  name: 'Frappé / Malteada Oreo',      cat: '🥤 Frappés y Malteadas', price: 70 },
  { id: 'fr-5',  name: 'Frappé / Malteada Matcha',    cat: '🥤 Frappés y Malteadas', price: 70 },
  { id: 'fr-6',  name: 'Frappé / Malteada Capuchino', cat: '🥤 Frappés y Malteadas', price: 70 },
  { id: 'fr-7',  name: 'Frappé / Malteada Mokachino', cat: '🥤 Frappés y Malteadas', price: 70 },
  // Chocomilk
  { id: 'ch-1',  name: 'Chocomilk Chocolate',  cat: '🥛 Chocomilk',         price: 35 },
  { id: 'ch-2',  name: 'Chocomilk Fresa',       cat: '🥛 Chocomilk',         price: 35 },
  { id: 'ch-3',  name: 'Chocomilk Vainilla',    cat: '🥛 Chocomilk',         price: 35 },
  { id: 'ch-4',  name: 'Chocomilk Capuchino',   cat: '🥛 Chocomilk',         price: 38 },
  { id: 'ch-5',  name: 'Chocomilk Nescafé',     cat: '🥛 Chocomilk',         price: 38 },
  { id: 'ch-6',  name: 'Chocomilk Coco',        cat: '🥛 Chocomilk',         price: 38 },
  // Refrescantes
  { id: 're-1',  name: 'Sodas Italianas',        cat: '💧 Refrescantes',      price: 45 },
  { id: 're-2',  name: 'Limonadas',              cat: '💧 Refrescantes',      price: 35 },
  { id: 're-3',  name: 'Agua fresca',            cat: '💧 Refrescantes',      price: 25 },
  { id: 're-4',  name: 'Jarra Agua / Limonada',  cat: '💧 Refrescantes',      price: 60 },
  { id: 're-5',  name: 'Refresco',               cat: '💧 Refrescantes',      price: 30 },
];

/* ═══════════════════════════════════════════════════
   CACHÉ — sessionStorage
   ═══════════════════════════════════════════════════ */
const Cache = {
  KEY: 'taberna_menu_v1',

  /** Guarda los datos del menú en caché */
  set(data) {
    try {
      sessionStorage.setItem(this.KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch (_) { /* quota o modo privado */ }
  },

  /**
   * Recupera los datos si tienen menos de 10 min.
   * @returns {Array|null}
   */
  get() {
    try {
      const raw = sessionStorage.getItem(this.KEY);
      if (!raw) return null;
      const { ts, data } = JSON.parse(raw);
      const TTL = 10 * 60 * 1000; // 10 minutos
      return (Date.now() - ts < TTL) ? data : null;
    } catch (_) { return null; }
  },
};

/* ═══════════════════════════════════════════════════
   ASYNC — carga de productos (simula fetch)
   ═══════════════════════════════════════════════════ */

/**
 * "Descarga" los productos: primero revisa caché,
 * luego simula un fetch asíncrono.
 * @returns {Promise<Array>}
 */
async function loadProducts() {
  const cached = Cache.get();
  if (cached) return cached;
  const response = await fetch('/menu', { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('No fue posible cargar el menú actual.');
  const menu = await response.json();
  const products = menu.map(item => ({ id:item.id, name:item.nombre, cat:item.categoria, price:Number(item.precio) }));
  Cache.set(products);
  return products;
}

/* ═══════════════════════════════════════════════════
   ESTADO DEL PEDIDO
   ═══════════════════════════════════════════════════ */
/** @type {Map<string, {name:string, price:number, cat:string, qty:number}>} */
const orderMap = new Map();

/* ═══════════════════════════════════════════════════
   DOM REFS
   ═══════════════════════════════════════════════════ */
const productsGrid  = document.getElementById('products-grid');
const summaryList   = document.getElementById('summary-list');
const totalPrice    = document.getElementById('total-price');
const orderForm     = document.getElementById('order-form');
const confirmModal  = document.getElementById('confirm-modal');
const modalBody     = document.getElementById('modal-body');
const modalClose    = document.getElementById('modal-close');
const fileInput     = document.getElementById('client-photo');
const photoPreview  = document.getElementById('photo-preview');
const fileZone      = document.getElementById('file-upload-zone');

/* ═══════════════════════════════════════════════════
   RENDERIZADO DE PRODUCTOS
   ═══════════════════════════════════════════════════ */

/**
 * Construye el HTML de un producto y lo inserta en el grid.
 * @param {Object} product
 */
function renderProductItem(product) {
  const item = document.createElement('div');
  item.className  = 'product-item';
  item.dataset.id = product.id;

  item.innerHTML = `
    <div class="product-item__top">
      <input
        class="product-item__checkbox"
        type="checkbox"
        id="chk-${product.id}"
        aria-label="Seleccionar ${product.name}"
      />
      <div class="product-item__info">
        <label class="product-item__name" for="chk-${product.id}">${product.name}</label>
        <div class="product-item__cat">${product.cat} · $${product.price}</div>
      </div>
    </div>
    <div class="product-item__controls" aria-label="Cantidad de ${product.name}">
      <button class="qty-btn qty-btn--minus" aria-label="Reducir cantidad" data-id="${product.id}">−</button>
      <span class="qty-display" aria-live="polite" id="qty-${product.id}">1</span>
      <button class="qty-btn qty-btn--plus" aria-label="Aumentar cantidad" data-id="${product.id}">+</button>
    </div>
  `;

  // Checkbox toggle
  const checkbox = item.querySelector('.product-item__checkbox');
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      orderMap.set(product.id, { ...product, qty: 1 });
      item.classList.add('selected');
    } else {
      orderMap.delete(product.id);
      item.classList.remove('selected');
      document.getElementById(`qty-${product.id}`).textContent = '1';
    }
    refreshSummary();
    clearError('products-error');
  });

  // Botones cantidad
  item.querySelector('.qty-btn--minus').addEventListener('click', () => changeQty(product.id, -1));
  item.querySelector('.qty-btn--plus').addEventListener('click', () => changeQty(product.id, +1));

  productsGrid.appendChild(item);
}

/** Cambia la cantidad de un producto seleccionado */
function changeQty(id, delta) {
  if (!orderMap.has(id)) return;
  const entry = orderMap.get(id);
  entry.qty = Math.max(1, entry.qty + delta);
  orderMap.set(id, entry);
  document.getElementById(`qty-${id}`).textContent = entry.qty;
  refreshSummary();
}

/** Actualiza el resumen de pedido y el total */
function refreshSummary() {
  summaryList.innerHTML = '';

  if (orderMap.size === 0) {
    summaryList.innerHTML = '<li class="order-summary__empty">Ningún producto seleccionado aún</li>';
    totalPrice.textContent = '$0.00';
    return;
  }

  let total = 0;
  for (const [, entry] of orderMap) {
    const subtotal = entry.price * entry.qty;
    total += subtotal;

    const li = document.createElement('li');
    li.className = 'order-summary__item';
    li.innerHTML = `
      <span class="order-summary__item-name">${entry.name}</span>
      <span class="order-summary__item-qty">x${entry.qty}</span>
      <span>$${subtotal}</span>
    `;
    summaryList.appendChild(li);
  }

  totalPrice.textContent = `$${total.toFixed(2)}`;
}

/* ═══════════════════════════════════════════════════
   FOTO — preview asíncrono
   ═══════════════════════════════════════════════════ */
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;

  // Validación de tipo y tamaño
  if (!file.type.startsWith('image/')) {
    showError('client-photo-error', 'Solo se aceptan imágenes (JPG, PNG, WEBP).');
    fileInput.value = '';
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showError('client-photo-error', 'La imagen no debe superar los 10 MB.');
    fileInput.value = '';
    return;
  }

  clearError('client-photo-error');
  fileZone.classList.add('has-file');

  // Leer como Data URL de forma asíncrona
  const dataUrl = await readFileAsync(file);
  photoPreview.innerHTML = `<img src="${dataUrl}" alt="Vista previa del lugar de entrega" />`;
});

/**
 * Envuelve FileReader en una Promise.
 * @param {File} file
 * @returns {Promise<string>}
 */
function readFileAsync(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

/* ═══════════════════════════════════════════════════
   VALIDACIÓN
   ═══════════════════════════════════════════════════ */
function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg;
}

function clearError(id) {
  const el = document.getElementById(id);
  if (el) el.textContent = '';
}

/**
 * Valida todo el formulario.
 * @returns {boolean}
 */
function validateForm() {
  let valid = true;

  const name     = document.getElementById('client-name');
  const location = document.getElementById('client-location');

  // Nombre
  if (!name.value.trim()) {
    showError('client-name-error', 'Tu nombre es obligatorio.');
    name.classList.add('invalid');
    valid = false;
  } else {
    clearError('client-name-error');
    name.classList.remove('invalid');
  }

  // Ubicación
  if (!location.value.trim()) {
    showError('client-location-error', 'La dirección de entrega es obligatoria.');
    location.classList.add('invalid');
    valid = false;
  } else {
    clearError('client-location-error');
    location.classList.remove('invalid');
  }

  // Foto
  if (!fileInput.files || fileInput.files.length === 0) {
    showError('client-photo-error', 'La foto del lugar es obligatoria.');
    valid = false;
  } else {
    clearError('client-photo-error');
  }

  // Productos
  if (orderMap.size === 0) {
    showError('products-error', 'Debes seleccionar al menos un producto.');
    valid = false;
  } else {
    clearError('products-error');
  }

  return valid;
}

/* ═══════════════════════════════════════════════════
   ENVÍO DEL FORMULARIO (async)
   ═══════════════════════════════════════════════════ */
orderForm.addEventListener('submit', async (e) => {

    e.preventDefault();

    if (!validateForm()) return;

    const submitBtn = document.getElementById("submit-btn");

    submitBtn.disabled = true;

    submitBtn.querySelector("span").textContent = "Enviando...";

try {

    const productos = [];

    for (const [, item] of orderMap) {

        productos.push({ id:item.id, cantidad:item.qty });

    }

    const paymentWindow = window.open('about:blank', '_blank');
    const imagen = photoPreview.querySelector("img");

    const pedido = {

        cliente: document.getElementById("client-name").value.trim(),

        direccion: document.getElementById("client-location").value.trim(),

        productos,

        foto: imagen ? imagen.src : ""

    };

    const respuesta = await fetch("/pedidos", {

        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify(pedido)

    });

    if (!respuesta.ok) {

        const error = await respuesta.json();

        throw new Error(error.error || "Error del servidor");

    }

    const datos = await respuesta.json();

    const paymentResponse = await fetch(`/api/pagos/${datos.id}`, { method:'POST', headers:{ 'Content-Type':'application/json', 'X-Order-Access-Token':datos.orderAccessToken } });
    if (!paymentResponse.ok) throw new Error((await paymentResponse.json()).error || 'No fue posible iniciar el pago.');
    const payment = await paymentResponse.json();
    modalBody.textContent = payment.paymentStatus==='PAID'
      ? `Pago confirmado por Banco KIKE. Pedido #${datos.id} · transacción ${payment.transactionId}.`
      : ['REJECTED','FAILED','EXPIRED','CANCELLED'].includes(payment.paymentStatus)
        ? `El pago del pedido #${datos.id} terminó con estado ${payment.paymentStatus}. No se registró como pagado.`
        : `Pedido #${datos.id} · Total $${(payment.totalMinor/100).toFixed(2)} MXN. Autoriza el pago en Banco KIKE; el estado se confirmará con el banco.`;
    confirmModal.hidden = false;
    confirmModal.focus();
    if (paymentWindow && payment.authorizationUrl) paymentWindow.location.href = payment.authorizationUrl;
    else if(payment.authorizationUrl) { const link=document.createElement('a'); link.href=payment.authorizationUrl; link.target='_blank'; link.rel='noopener noreferrer'; link.textContent='Abrir autorización segura de Banco KIKE'; link.className='btn-primary'; modalBody.append(document.createElement('br'),link); }
    else if(paymentWindow) paymentWindow.close();
    if(!['PAID','REJECTED','FAILED','EXPIRED','CANCELLED'].includes(payment.paymentStatus)) monitorPayment(datos.id, datos.orderAccessToken, paymentWindow);

}
catch (error) {

    console.error(error);

    alert(error.message);

}
finally {

    submitBtn.disabled = false;

    submitBtn.querySelector("span").textContent = "Enviar pedido";

}

});

async function monitorPayment(orderId, accessToken, paymentWindow) {
  for (let attempt=0; attempt<120; attempt++) {
    await new Promise(resolve=>setTimeout(resolve,3000));
    try {
      const response=await fetch(`/api/pagos/${orderId}`,{headers:{'X-Order-Access-Token':accessToken}});
      if (!response.ok) continue;
      const payment=await response.json();
      if(payment.paymentStatus==='PAID') { modalBody.textContent=`Pago confirmado por Banco KIKE. Pedido #${orderId} · transacción ${payment.transactionId}.`; if(paymentWindow&&!paymentWindow.closed)paymentWindow.close(); return; }
      if(['REJECTED','FAILED','EXPIRED','CANCELLED'].includes(payment.paymentStatus)) { modalBody.textContent=`El pago del pedido #${orderId} terminó con estado ${payment.paymentStatus}. No se registró como pagado.`; return; }
    } catch (_) { /* el siguiente sondeo vuelve a consultar el estado */ }
  }
  modalBody.textContent=`El pago del pedido #${orderId} sigue sin confirmación. No se marcará como pagado hasta verificarlo con el banco.`;
}

/* ═══════════════════════════════════════════════════
   MODAL — cierre
   ═══════════════════════════════════════════════════ */
function closeModal() {
  confirmModal.hidden = true;
  orderForm.reset();
  photoPreview.innerHTML = '';
  fileZone.classList.remove('has-file');
  orderMap.clear();
  refreshSummary();
  // Deschequear todos los checkboxes
  productsGrid.querySelectorAll('.product-item__checkbox').forEach(cb => {
    cb.checked = false;
  });
  productsGrid.querySelectorAll('.product-item').forEach(el => {
    el.classList.remove('selected');
  });
  productsGrid.querySelectorAll('.qty-display').forEach(el => {
    el.textContent = '1';
  });
}

modalClose.addEventListener('click', closeModal);

confirmModal.addEventListener('click', (e) => {
  if (e.target === confirmModal) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !confirmModal.hidden) closeModal();
});

/* ═══════════════════════════════════════════════════
   NAVEGACIÓN SPA
   ═══════════════════════════════════════════════════ */
function showSection(id) {
  document.querySelectorAll('.section').forEach(sec => {
    sec.classList.remove('section--active');
  });
  const target = document.getElementById(id);
  if (target) {
    target.classList.add('section--active');
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Actualizar botones activos
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.section === id);
    if (btn.dataset.section === id) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

// Delegación de eventos para los nav buttons
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn[data-section]');
  if (!btn) return;

  showSection(btn.dataset.section);

  // Cerrar menú móvil si aplica
  if (btn.dataset.mobile) closeMobileMenu();
});

/* ═══════════════════════════════════════════════════
   MENÚ MÓVIL
   ═══════════════════════════════════════════════════ */
const hamburger  = document.querySelector('.hamburger');
const mobileMenu = document.getElementById('mobile-menu');

function openMobileMenu() {
  mobileMenu.classList.add('open');
  hamburger.setAttribute('aria-expanded', 'true');
  mobileMenu.querySelector('.mobile-menu__close').focus();
}

function closeMobileMenu() {
  mobileMenu.classList.remove('open');
  hamburger.setAttribute('aria-expanded', 'false');
}

hamburger.addEventListener('click', openMobileMenu);
document.querySelector('.mobile-menu__close').addEventListener('click', closeMobileMenu);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mobileMenu.classList.contains('open')) closeMobileMenu();
});

/* ═══════════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════════ */
async function init() {
  // Año en footer
  const yearEl = document.getElementById('current-year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // Cargar productos (con caché + async)
  try {
    const products = await loadProducts();
    for (const product of products) {
      renderProductItem(product);
    }
  } catch (err) {
    console.error('Error cargando productos:', err);
    productsGrid.innerHTML = '<p style="color:var(--c-error)">No se pudo cargar el catálogo. Recarga la página.</p>';
  }
} 

/* ═══════════════════════════════════════════════════
   WHATSAPP — enlace directo al hacer click en el número
   ═══════════════════════════════════════════════════ */
const WHATSAPP_NUMBER = '524181234567'; // Código de país + número, sin signos ni espacios
const WHATSAPP_MESSAGE = 'Hola, me gustaría hacer un pedido en La Taberna 😊';

function initWhatsAppLink() {
  const phoneLink = document.querySelector('.contact-card__link[href^="tel:"]');
  if (!phoneLink) return;

  const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`;
  phoneLink.setAttribute('href', url);
  phoneLink.setAttribute('target', '_blank');
  phoneLink.setAttribute('rel', 'noopener noreferrer');
  phoneLink.setAttribute('aria-label', 'Escribir a La Taberna por WhatsApp');
}

// Ejecutar al cargar el DOM (el script tiene defer)
init();
initWhatsAppLink();

/* ═══════════════════════════════════════════════════
   BANCO KIKE — inicio de sesión mediante API
   ═══════════════════════════════════════════════════ */
const bankLoginForm = document.getElementById('bank-login-form');
const bankVerificationForm = document.getElementById('bank-verification-form');
const bankVerificationDialog = document.getElementById('bank-verification-dialog');
const bankLoginCard = document.getElementById('bank-login-card');
const bankAccountCard = document.getElementById('bank-account-card');
const bankLoginResult = document.getElementById('bank-login-result');
const bankVerificationResult = document.getElementById('bank-verification-result');
let bankLoginCredentials = null;

function escapeBank(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[character]);
}

async function bankApi(path, options = {}) {
  const { body, headers: extraHeaders = {}, ...requestOptions } = options;
  const hasBody = body !== undefined && body !== null;
  const response = await fetch(`/api/bank${path}`, {
    ...requestOptions,
    credentials: 'same-origin',
    headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
    ...(hasBody ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({ success: false, message: 'Respuesta bancaria no válida.' }));
  if (!response.ok) throw new Error(data.message || 'No fue posible conectar con Banco KIKE.');
  return data;
}

function showBankAccount(session) {
  const user = session.user || {};
  const bankData = session.bankData || null;
  const accountNumber = String(bankData?.numeroCuenta || '').replace(/\s/g, '');
  const maskedAccount = /^\d+$/.test(accountNumber)
    ? `${'•'.repeat(Math.max(0, accountNumber.length - 4))}${accountNumber.slice(-4)}`
    : '';
  const balance = Number(bankData?.saldo);
  const hasBalance = bankData?.saldo !== null && bankData?.saldo !== undefined
    && bankData.saldo !== '' && Number.isFinite(balance);
  bankLoginCard.hidden = true;
  bankAccountCard.hidden = false;
  document.getElementById('bank-account-details').innerHTML = `
    <p><strong>${escapeBank(user.fullname || 'Cliente Banco KIKE')}</strong></p>
    ${bankData ? `${maskedAccount ? `<p class="bank-muted">Cuenta: ${escapeBank(maskedAccount)}</p>` : ''}${hasBalance ? `<p class="bank-muted">Saldo disponible: $${balance.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN</p>` : ''}` : '<p class="bank-muted">Sesión bancaria activa.</p>'}`;
}

async function loadBankSession() {
  try {
    const session = await bankApi('/auth/me');
    if (session.success) showBankAccount(session);
    else {
      bankLoginCard.hidden = false;
      bankAccountCard.hidden = true;
    }
  } catch (_) {
    bankLoginCard.hidden = false;
    bankAccountCard.hidden = true;
  }
}

bankLoginForm?.addEventListener('submit', async event => {
  event.preventDefault();
  const accountNumber = document.getElementById('bank-account').value.trim();
  const password = document.getElementById('bank-password').value;
  if (!/^\d{10}$/.test(accountNumber) || !password) {
    bankLoginResult.textContent = 'Ingresa los 10 dígitos de cuenta y tu contraseña.';
    return;
  }
  const submit = document.getElementById('bank-login-submit');
  submit.disabled = true;
  bankLoginResult.textContent = 'Conectando con Banco KIKE…';
  try {
    const result = await bankApi('/auth/login', { method: 'POST', body: { accountNumber, password } });
    document.getElementById('bank-password').value = '';
    if (result.requiresVerification === true) {
      bankLoginCredentials = { accountNumber, password };
      document.getElementById('bank-phone-hint').textContent = `Código SMS enviado a ${result.phoneHint || 'tu teléfono registrado'}.`;
      bankLoginForm.hidden = true;
      bankVerificationResult.textContent = '';
      bankVerificationDialog.showModal();
      document.getElementById('bank-code').focus();
      bankLoginResult.textContent = '';
    } else if (result.success === true) {
      const session = await bankApi('/auth/me');
      if (!session.success) throw new Error(session.message || 'No fue posible confirmar la sesión bancaria.');
      bankLoginForm.reset();
      showBankAccount(session);
      bankLoginResult.textContent = '';
    } else {
      throw new Error(result.message || 'Banco KIKE no pudo completar el inicio de sesión.');
    }
  } catch (error) {
    bankLoginResult.textContent = error.message;
  } finally { submit.disabled = false; }
});

bankVerificationForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!bankLoginCredentials) return;
  const code = document.getElementById('bank-code').value.trim();
  if (!/^\d{6}$/.test(code)) { bankVerificationResult.textContent = 'Ingresa el código SMS de 6 dígitos.'; return; }
  const submit = bankVerificationForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  bankVerificationResult.textContent = 'Verificando código…';
  try {
    const session = await bankApi('/auth/login/verify', { method: 'POST', body: { ...bankLoginCredentials, code } });
    document.getElementById('bank-code').value = '';
    if (!session.success) throw new Error(session.message || 'Banco KIKE no pudo confirmar la sesión.');
    bankVerificationDialog.close();
    showBankAccount(session);
  } catch (error) {
    document.getElementById('bank-code').value = '';
    bankVerificationResult.textContent = error.message;
  } finally { submit.disabled = false; }
});

document.getElementById('bank-login-back')?.addEventListener('click', () => {
  bankVerificationDialog.close();
});

bankVerificationDialog?.addEventListener('close', () => {
  bankLoginCredentials = null;
  bankVerificationForm.reset();
  bankVerificationResult.textContent = '';
  bankLoginForm.hidden = false;
  bankLoginResult.textContent = '';
});

document.getElementById('bank-refresh')?.addEventListener('click', loadBankSession);
document.getElementById('bank-movements')?.addEventListener('click', async () => {
  const list = document.getElementById('bank-movements-list');
  list.innerHTML = '<p class="bank-muted">Consultando movimientos…</p>';
  try {
    const result = await bankApi('/movements');
    const rows = Array.isArray(result.data) ? result.data : [];
    list.innerHTML = rows.length ? `<ul>${rows.map(row => `<li><strong>${escapeBank(row.tipo || 'Movimiento')}</strong><span>${escapeBank(row.descripcion || '')} · $${Number(row.monto).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span></li>`).join('')}</ul>` : '<p class="bank-muted">No hay movimientos disponibles.</p>';
  } catch (error) { list.innerHTML = `<p class="bank-muted">${escapeBank(error.message)}</p>`; }
});

document.getElementById('bank-logout')?.addEventListener('click', async () => {
  try { await bankApi('/auth/logout', { method: 'POST', body: {} }); } catch (_) {}
  bankLoginCard.hidden = false;
  bankAccountCard.hidden = true;
  bankLoginForm.hidden = false;
  if (bankVerificationDialog.open) bankVerificationDialog.close();
  document.getElementById('bank-account').value = '';
  bankLoginResult.textContent = 'Sesión bancaria cerrada.';
});

loadBankSession();
