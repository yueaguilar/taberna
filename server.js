require("dotenv").config();
const express = require("express");
const path = require("path");
const cors = require("cors");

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

// Backend-for-frontend de APIBANCO. La API key nunca llega al navegador.
app.use("/api/apibanco", require("./routes/apibanco"));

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

        const {
            cliente,
            direccion,
            productos,
            foto
        } = req.body;

        if (!cliente || !direccion || !productos || productos.length === 0) {

            return res.status(400).json({
                error: "Faltan datos del pedido."
            });

        }
        const resultado = await db.query(
            `
            INSERT INTO pedidos
            (cliente,direccion,productos,foto)

            VALUES($1,$2,$3,$4)

            RETURNING *
            `,
            [
                cliente,
                direccion,
                JSON.stringify(productos),
                foto
            ]
        );

        res.status(201).json(resultado.rows[0]);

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
