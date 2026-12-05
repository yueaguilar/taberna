const contenedor = document.getElementById("contenedorPedidos");

const contPendientes = document.getElementById("pendientes");
const contAceptados = document.getElementById("aceptados");
const contPreparando = document.getElementById("preparando");
const contEntregados = document.getElementById("entregados");
const loginSection = document.getElementById('admin-login');
const adminContent = document.getElementById('admin-content');
const loginForm = document.getElementById('admin-login-form');
const loginError = document.getElementById('admin-login-error');

function showLogin(message = '') {
    loginSection.hidden = false;
    adminContent.hidden = true;
    loginError.textContent = message;
}

function showAdmin(role = window.tabernaAdmin?.role || 'OPERADOR') {
    loginSection.hidden = true;
    adminContent.hidden = false;
    loginError.textContent = '';
    window.tabernaAdmin = { role };
    window.dispatchEvent(new CustomEvent('taberna-admin-ready', { detail: { role } }));
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

async function cargarPedidos() {

    try {

        const respuesta = await fetch("/pedidos");

        if (!respuesta.ok) {

            if (respuesta.status === 401) showLogin('La sesión venció. Inicia sesión otra vez.');

            throw new Error("No se pudieron obtener los pedidos.");

        }

        const pedidos = await respuesta.json();

        actualizarEstadisticas(pedidos);

        mostrarPedidos(pedidos);

    }

    catch (error) {

        console.error(error);

        contenedor.innerHTML = `
            <div class="pedido">
                <h3>Error</h3>
                <p>No fue posible cargar los pedidos.</p>
            </div>
        `;

    }

}

function actualizarEstadisticas(pedidos) {

    contPendientes.textContent =
        pedidos.filter(p => p.estado === "Pendiente").length;

    contAceptados.textContent =
        pedidos.filter(p => p.estado === "Aceptado").length;

    contPreparando.textContent =
        pedidos.filter(p => p.estado === "Preparando").length;

    contEntregados.textContent =
        pedidos.filter(p => p.estado === "Entregado").length;

}

function mostrarPedidos(pedidos) {

    contenedor.innerHTML = "";

    if (pedidos.length === 0) {

        contenedor.innerHTML = `
            <div class="pedido">
                <h3>No hay pedidos</h3>
            </div>
        `;

        return;

    }

    pedidos.forEach(pedido => {

        const productos = pedido.productos
            .map(producto => {

                if (typeof producto === "string") {

                    return `<li>${escapeHtml(producto)}</li>`;

                }

                return `
                    <li>
                        ${escapeHtml(producto.nombre)}
                        x${escapeHtml(producto.cantidad)}
                    </li>
                `;

            })
            .join("");

        const tarjeta = document.createElement("div");

        tarjeta.className = "pedido";

        const orderActions = ['SUPERADMIN','ADMIN'].includes(window.tabernaAdmin?.role) ? `
            <div class="botones">
                <button class="aceptar" onclick="cambiarEstado(${pedido.id},'Aceptado')">Aceptar</button>
                <button class="preparando" onclick="cambiarEstado(${pedido.id},'Preparando')">Preparando</button>
                <button class="entregado" onclick="cambiarEstado(${pedido.id},'Entregado')">Entregado</button>
                <button class="cancelar" onclick="cambiarEstado(${pedido.id},'Cancelado')">Cancelar</button>
            </div>` : '';

        tarjeta.innerHTML = `

            <h3>Pedido #${pedido.id}</h3>

            <p><strong>Cliente:</strong> ${escapeHtml(pedido.cliente)}</p>

            <p><strong>Dirección:</strong> ${escapeHtml(pedido.direccion)}</p>

            <p><strong>Estado:</strong> ${escapeHtml(pedido.estado)}</p>

            <p><strong>Pago:</strong> ${escapeHtml(pedido.payment_status || 'PENDING')}</p>

            <p><strong>Total:</strong> $${(Number(pedido.total_minor || 0) / 100).toFixed(2)} MXN</p>

            ${pedido.bank_transaction_id ? `<p><strong>Transacción:</strong> ${escapeHtml(pedido.bank_transaction_id)}</p>` : ''}

            <h4>Productos</h4>

            <ul>

                ${productos}

            </ul>

            ${
                pedido.foto
                ?
                `<img src="${escapeHtml(pedido.foto)}" alt="Foto de entrega">`
                :
                ""
            }

            ${orderActions}

        `;

        contenedor.appendChild(tarjeta);

    });

}

async function cambiarEstado(id, estado) {

    try {

        const respuesta = await fetch(`/pedido/${id}`, {

            method: "PATCH",

            headers: {

                "Content-Type": "application/json"

            },

            body: JSON.stringify({

                estado

            })

        });

        if (!respuesta.ok) {

            if (respuesta.status === 401) showLogin('La sesión venció. Inicia sesión otra vez.');

            throw new Error("No se pudo actualizar.");

        }

        cargarPedidos();

    }

    catch (error) {

        console.error(error);

        alert("No fue posible actualizar el pedido.");

    }

}

loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    const tokenInput = document.getElementById('admin-token');
    const token = tokenInput.value;
    tokenInput.value = '';
    loginError.textContent = '';
    try {
        const response = await fetch('/api/admin/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ token })
        });
        if (!response.ok) throw new Error(response.status === 429 ? 'Demasiados intentos. Espera antes de probar otra vez.' : 'No se pudo iniciar sesión.');
        const data = await response.json();
        showAdmin(data.role);
        await cargarPedidos();
    } catch (error) {
        showLogin(error.message);
    }
});

document.getElementById('admin-logout').addEventListener('click', async () => {
    await fetch('/api/admin/session', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
    showLogin('Sesión cerrada.');
});

(async () => {
    try {
        const response = await fetch('/api/admin/session', { credentials: 'same-origin' });
        if (!response.ok) return showLogin();
        const data = await response.json();
        showAdmin(data.role);
        await cargarPedidos();
        setInterval(cargarPedidos, 5000);
    } catch {
        showLogin('No se pudo comprobar la sesión administrativa.');
    }
})();