require("dotenv").config();
const express = require("express");
const path = require("path");
const cors = require("cors");
const crypto = require("node:crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const db = require("./database");

// =======================================
// MIDDLEWARE
// =======================================

app.use(cors());

app.use(express.json({
    limit: "20mb"
}));

app.use(express.urlencoded({
    extended: true
}));

app.use(express.static(path.join(__dirname, "public")));

app.use("/api/pagos", require("./routes/payments"));

const MENU = [
  ['al-1','Quesadillas',45,'🍔 Alimentos'],['al-2','Sandwich',50,'🍔 Alimentos'],['al-3','Mini Pizza',55,'🍔 Alimentos'],['al-4','Nuggets de Pollo',60,'🍔 Alimentos'],['al-5','Flautas 4 pz',50,'🍔 Alimentos'],['al-6','Chilaquiles',65,'🍔 Alimentos'],
  ['bo-1','Papas a la francesa',40,'🥣 Botanas'],['bo-2','Nachos',45,'🥣 Botanas'],['bo-3','Churritos',25,'🥣 Botanas'],['bo-4','Palomitas',25,'🥣 Botanas'],['bo-5','Cacahuates preparados',30,'🥣 Botanas'],['bo-6','Cueritos',30,'🥣 Botanas'],['bo-7','Banderillas',35,'🥣 Botanas'],['bo-8','Dedos de queso',40,'🥣 Botanas'],['bo-9','Salchipapas',50,'🥣 Botanas'],['bo-10','Maruchan',20,'🥣 Botanas'],
  ['po-1','Carlota',45,'🍰 Postres'],['po-2','Brownie con helado',60,'🍰 Postres'],['po-3','Pastel',50,'🍰 Postres'],['po-4','Galletas',30,'🍰 Postres'],['po-5','Pay de Queso',55,'🍰 Postres'],['po-6','Tarta de Manzana',55,'🍰 Postres'],['po-7','Nieve',30,'🍰 Postres'],
  ['bc-1','Café Americano',30,'☕ Bebidas Calientes'],['bc-2','Capuchino',40,'☕ Bebidas Calientes'],['bc-3','Café con leche',35,'☕ Bebidas Calientes'],['bc-4','Chocolate Caliente',35,'☕ Bebidas Calientes'],
  ['te-1','Té de Chai',30,'🫖 Té'],['te-2','Té de Manzanilla',25,'🫖 Té'],['te-3','Té de Frutos Rojos',30,'🫖 Té'],['te-4','Té de Hierbabuena',25,'🫖 Té'],['te-5','Té de Cúrcuma',30,'🫖 Té'],['te-6','Té de Limón',25,'🫖 Té'],
  ['fr-1','Frappé / Malteada Chocolate',65,'🥤 Frappés y Malteadas'],['fr-2','Frappé / Malteada Fresa',65,'🥤 Frappés y Malteadas'],['fr-3','Frappé / Malteada Vainilla',65,'🥤 Frappés y Malteadas'],['fr-4','Frappé / Malteada Oreo',70,'🥤 Frappés y Malteadas'],['fr-5','Frappé / Malteada Matcha',70,'🥤 Frappés y Malteadas'],['fr-6','Frappé / Malteada Capuchino',70,'🥤 Frappés y Malteadas'],['fr-7','Frappé / Malteada Mokachino',70,'🥤 Frappés y Malteadas'],
  ['ch-1','Chocomilk Chocolate',35,'🥛 Chocomilk'],['ch-2','Chocomilk Fresa',35,'🥛 Chocomilk'],['ch-3','Chocomilk Vainilla',35,'🥛 Chocomilk'],['ch-4','Chocomilk Capuchino',38,'🥛 Chocomilk'],['ch-5','Chocomilk Nescafé',38,'🥛 Chocomilk'],['ch-6','Chocomilk Coco',38,'🥛 Chocomilk'],
  ['re-1','Sodas Italianas',45,'💧 Refrescantes'],['re-2','Limonadas',35,'💧 Refrescantes'],['re-3','Agua fresca',25,'💧 Refrescantes'],['re-4','Jarra Agua / Limonada',60,'💧 Refrescantes'],['re-5','Refresco',30,'💧 Refrescantes']
].map(([id,nombre,precio,categoria])=>({id,nombre,precio,categoria}));
app.get("/menu", (_req,res)=>res.json(MENU));
app.get("/pago/retorno", (_req,res)=>res.sendFile(path.join(__dirname,"public","pago-retorno.html")));

let paymentSchemaPromise;
async function ensurePaymentSchema() {
    if (!paymentSchemaPromise) paymentSchemaPromise = db.query(`
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS total_minor BIGINT;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'PENDING';
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_method TEXT;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS bank_session_id UUID;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS bank_transaction_id UUID;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_confirmed_at TIMESTAMPTZ;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS checkout_token_hash BYTEA;
      ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS payment_idempotency_key UUID;
      CREATE UNIQUE INDEX IF NOT EXISTS pedidos_bank_session_id_unique ON pedidos(bank_session_id) WHERE bank_session_id IS NOT NULL;
    `).catch((error) => { paymentSchemaPromise = null; throw error; });
    return paymentSchemaPromise;
}
app.use(async (_req, _res, next) => { try { await ensurePaymentSchema(); next(); } catch (error) { console.error('Order payment schema unavailable:', error?.code || 'database_error'); next(error); } });

// =======================================
// BASE DE DATOS TEMPORAL
// (Después la cambiaremos por MySQL o PostgreSQL)
// =======================================

// =======================================
// PÁGINA PRINCIPAL
// =======================================

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// =======================================
// OBTENER TODOS LOS PEDIDOS
// =======================================

app.get("/pedidos", async (req, res) => {

    try {

        const resultado = await db.query(

            `

            SELECT *

            FROM pedidos

            ORDER BY fecha DESC

            `

        );

        res.json(resultado.rows);

    }

    catch (error) {

        console.error(error);

        res.status(500).json({

            error: "No fue posible obtener los pedidos."

        });

    }

});

// =======================================
// OBTENER UN PEDIDO
// =======================================

app.get("/pedido/:id", async (req, res) => {

    try {

        const resultado = await db.query(

            `
            SELECT *
            FROM pedidos
            WHERE id = $1
            `,

            [req.params.id]

        );

        if (resultado.rows.length === 0) {

            return res.status(404).json({

                error: "Pedido no encontrado."

            });

        }

        res.json(resultado.rows[0]);

    }

    catch (error) {

        console.error(error);

        res.status(500).json({

            error: "Error al consultar el pedido."

        });

    }

});
// =======================================
// CREAR PEDIDO
// =======================================

app.post("/pedidos", async (req, res) => {

    try {

        const { cliente, direccion, productos, foto } = req.body;
        if (typeof cliente !== 'string' || cliente.trim().length < 2 || cliente.length > 160 || typeof direccion !== 'string' || direccion.trim().length < 4 || direccion.length > 500 || !Array.isArray(productos) || productos.length === 0 || productos.length > 40) {

            return res.status(400).json({
                error: "Faltan datos del pedido."
            });

        }
        const byId = new Map(MENU.map(item => [item.id, item]));
        const quantities = new Map();
        for (const item of productos) {
            if (!item || typeof item.id !== 'string' || !Number.isInteger(item.cantidad) || item.cantidad < 1 || item.cantidad > 50 || !byId.has(item.id)) return res.status(400).json({ error: 'Producto o cantidad no válidos.' });
            quantities.set(item.id, (quantities.get(item.id) || 0) + item.cantidad);
        }
        const pricedProducts = [...quantities].map(([id, cantidad]) => { const item = byId.get(id); return { id, nombre: item.nombre, cantidad, precio: item.precio, categoria: item.categoria }; });
        const totalMinor = pricedProducts.reduce((sum, item) => sum + item.precio * item.cantidad * 100, 0);
        const orderAccessToken = crypto.randomBytes(32).toString('base64url');
        const result = await db.query(
            `
            INSERT INTO pedidos
            (cliente,direccion,productos,foto,total_minor,payment_status,payment_method,checkout_token_hash)

            VALUES($1,$2,$3,$4,$5,'PENDING','Banco KIKE',$6)

            RETURNING *
            `,
            [
                cliente,
                direccion,
                JSON.stringify(pricedProducts),
                typeof foto === 'string' ? foto.slice(0, 14_000_000) : '',
                totalMinor,
                crypto.createHash('sha256').update(orderAccessToken).digest()
            ]
        );
        res.status(201).json({ ...result.rows[0], orderAccessToken, total_minor: totalMinor });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            error: "No fue posible guardar el pedido."
        });

    }

});
// =======================================
// ACTUALIZAR ESTADO
// =======================================

app.patch("/pedido/:id", async (req, res) => {

    try {

        const resultado = await db.query(

            `

            UPDATE pedidos

            SET estado=$1

            WHERE id=$2

            RETURNING *

            `,

            [

                req.body.estado,

                req.params.id

            ]

        );

        if (resultado.rows.length === 0) {

            return res.status(404).json({

                error: "Pedido no encontrado."

            });

        }

        res.json(resultado.rows[0]);

    }

    catch (error) {

        console.error(error);

        res.status(500).json({

            error: "No fue posible actualizar."

        });

    }

});

// =======================================
// ELIMINAR PEDIDO
// =======================================

app.delete("/pedido/:id", async (req, res) => {

    try {

        const resultado = await db.query(

            `
            DELETE FROM pedidos
            WHERE id = $1
            RETURNING *
            `,

            [req.params.id]

        );

        if (resultado.rows.length === 0) {

            return res.status(404).json({

                error: "Pedido no encontrado."

            });

        }

        res.json({

            success: true,

            mensaje: "Pedido eliminado."

        });

    }

    catch (error) {

        console.error(error);

        res.status(500).json({

            error: "No fue posible eliminar."

        });

    }

});

// =======================================
// ELIMINAR TODOS LOS PEDIDOS
// =======================================

app.delete("/pedidos", async (req, res) => {

    try {

        await db.query(

            `
            DELETE FROM pedidos
            `

        );

        res.json({

            success: true,

            mensaje: "Todos los pedidos fueron eliminados."

        });

    }

    catch (error) {

        console.error(error);

        res.status(500).json({

            error: "No fue posible eliminar."

        });

    }

});

// =======================================
// 404
// =======================================

app.use((req, res) => {

    res.status(404).json({

        success: false,

        mensaje: "Ruta no encontrada."

    });

});

// =======================================
// INICIAR SERVIDOR
// =======================================

app.listen(PORT, () => {

    console.log(`
=========================================
        LA TABERNA
=========================================

Servidor iniciado correctamente

Puerto: ${PORT}

http://localhost:${PORT}

API disponibles

GET      /pedidos
POST     /pedidos
GET      /pedido/:id
PATCH    /pedido/:id
DELETE   /pedido/:id
DELETE   /pedidos

=========================================
`);

});
