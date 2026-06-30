const contenedor = document.getElementById("contenedorPedidos");

const contPendientes = document.getElementById("pendientes");
const contAceptados = document.getElementById("aceptados");
const contPreparando = document.getElementById("preparando");
const contEntregados = document.getElementById("entregados");

async function cargarPedidos() {

    try {

        const respuesta = await fetch("/pedidos");

        if (!respuesta.ok) {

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

                    return `<li>${producto}</li>`;

                }

                return `
                    <li>
                        ${producto.nombre}
                        x${producto.cantidad}
                    </li>
                `;

            })
            .join("");

        const tarjeta = document.createElement("div");

        tarjeta.className = "pedido";

        tarjeta.innerHTML = `

            <h3>Pedido #${pedido.id}</h3>

            <p><strong>Cliente:</strong> ${pedido.cliente}</p>

            <p><strong>Dirección:</strong> ${pedido.direccion}</p>

            <p><strong>Estado:</strong> ${pedido.estado}</p>

            <h4>Productos</h4>

            <ul>

                ${productos}

            </ul>

            ${
                pedido.foto
                ?
                `<img src="${pedido.foto}" alt="Comprobante">`
                :
                ""
            }

            <div class="botones">

                <button class="aceptar"
                    onclick="cambiarEstado(${pedido.id},'Aceptado')">

                    Aceptar

                </button>

                <button class="preparando"
                    onclick="cambiarEstado(${pedido.id},'Preparando')">

                    Preparando

                </button>

                <button class="entregado"
                    onclick="cambiarEstado(${pedido.id},'Entregado')">

                    Entregado

                </button>

                <button class="cancelar"
                    onclick="cambiarEstado(${pedido.id},'Cancelado')">

                    Cancelar

                </button>

            </div>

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

            throw new Error("No se pudo actualizar.");

        }

        cargarPedidos();

    }

    catch (error) {

        console.error(error);

        alert("No fue posible actualizar el pedido.");

    }

}

cargarPedidos();

setInterval(cargarPedidos, 5000);