# Auditoría y plan de checkout Banco KIKE

## Repositorios revisados

- Restaurante: checkout local `/home/yue/taberna`.
- Banco: `yueaguilar/BANCO`, rama `main`.
- API de integraciones: `yueaguilar/APIBANCO`, rama `wall-e`; contrato desplegado `https://apibanco-4ytc.onrender.com/openapi.json`.

## Hallazgos

### La Taberna

- Express 5 y JavaScript sin framework; PostgreSQL por `pg`; frontend SPA HTML/CSS/JS.
- `POST /pedidos` persiste cliente, dirección, JSON de productos y foto; no hay migración ni definición de `pedidos` en el repositorio.
- El navegador envía nombre, categoría, cantidad y precio. El servidor no mantiene catálogo ni calcula el importe.
- No hay autenticación de clientes. El modal confirma solo que se guardó el pedido; no existe estado de pago.
- El panel puede cambiar el estado del pedido, pero no existe una operación para declarar pagos.

### Banco KIKE

- Angular/Firebase Hosting; API Node/Express en `backend/src/app.js`; PostgreSQL/Neon en `backend/schema.sql` y `ensureTables()`.
- La cuenta tiene saldo `NUMERIC(12,2)` y movimientos con `referencia_id` único. Las sesiones web usan cookies `HttpOnly` y autenticación de cuenta/contraseña más SMS; el middleware también acepta Bearer de sesión.
- `/api/balance/:numeroCuenta` limita la consulta a una cuenta del usuario autenticado. `/api/movimientos` filtra por el usuario.
- El servidor no implementa `/api/transfers`: esa ruta aparece en documentación antigua, pero no está en `app.js`. Las pantallas actuales de transferencia/pago son demos de frontend.
- Los depósitos del contador sí usan transacción PostgreSQL, `FOR UPDATE`, idempotencia y movimiento contable, pero únicamente acreditan efectivo a una cuenta. No sirven como pago comercial.
- No hay autorización OAuth de aplicaciones ni un modelo de comercio/consentimiento bancario.

### APIBANCO

- API Express 5 TypeScript, PostgreSQL/Neon con RLS; portal Angular separado.
- La API key se compara por hash y el endpoint `POST /v1/integrations/ping` solo valida la aplicación. Las tablas incluyen permisos de aplicación, dominios y auditoría.
- Login de organización crea cookie `bk_session`; roles de organización y `platform_admin` se verifican en el servidor.
- El OpenAPI desplegado no contiene operaciones financieras, OAuth de clientes bancarios, pagos, reembolsos ni confirmación bancaria. El README confirma que el ping es la única función de integración vigente y que no hay flujo de identidad bancaria ni webhook.

## Contratos nuevos previstos

Los cambios siguientes son contratos nuevos, no rutas existentes. La clave de API identifica a la aplicación; la autorización bancaria del cliente es una concesión separada, puntual y ligada al importe y pedido.

### Banco KIKE

- `POST /api/integrations/merchants`: alta administrativa de comercio vinculado a una cuenta Banco KIKE.
- `POST /api/integrations/payment-authorizations`: servicio APIBANCO crea una autorización pendiente con comercio, importe en centavos MXN, referencia del pedido, `state` y URL de retorno fija de APIBANCO.
- `GET /api/integrations/payment-authorizations/:id`: el navegador en el origen del Banco obtiene el resumen de la autorización.
- `POST /api/integrations/payment-authorizations/:id/approve`: usuario bancario autenticado autoriza ese importe; emite un código de un solo uso.
- `POST /api/integrations/payments`: APIBANCO canjea el código y procesa la transacción idempotente; débito, crédito, pago y movimientos se confirman en una transacción PostgreSQL.
- `GET /api/integrations/payments/by-session/:sessionId`: consulta de estado para resolver resultados de red desconocidos sin volver a cobrar.
- Las rutas de servicio requieren un secreto servidor-a-servidor distinto de la API key de comercio. La autorización de usuario requiere sesión Banco KIKE.

### APIBANCO

- `POST /v1/checkout/sessions`: API key + `Idempotency-Key`; crea sesión de pago para la aplicación/comercio asociado. Entrada: `orderReference`, `amountMinor`, `currency: "MXN"`, `returnUrl`. Salida: `sessionId`, `status`, `authorizationUrl`, `expiresAt`.
- `GET /v1/checkout/sessions/:id`: API key de la misma aplicación; consulta estado, importe, pedido y `bankTransactionId` si Banco confirma.
- `GET /v1/checkout/bank-callback`: callback de servidor validado por `state`; canjea el código bancario una vez y solicita el pago a Banco KIKE. Ante timeout consulta por `sessionId` antes de reintentar.
- `POST /v1/admin/merchants` y `POST /v1/admin/merchants/:id/applications`: alta/vinculación administrativa de comercios y aplicaciones; requieren `platform_admin`, verificación del comercio en Banco KIKE y auditoría.
- La sesión/API key debe tener permiso específico `payments:create`; aplicación y comercio deben estar activos y vinculados.

### Restaurante

- `GET /menu`: catálogo servido por el backend.
- `POST /pedidos`: recibe datos de entrega e IDs/cantidades; calcula precios e importe en servidor, crea pedido con pago `PENDING` y devuelve un token de acceso aleatorio de alcance único pedido.
- `POST /pedido/:id/pago`: verifica el token de propiedad, crea o recupera la misma sesión APIBANCO con una clave de idempotencia persistida y devuelve la URL de autorización.
- `GET /pedido/:id/pago`: vuelve a consultar el estado a APIBANCO y actualiza localmente el pago. Solo una respuesta bancaria verificable permite marcar `PAID`.
- `GET /pago/retorno`: página mínima que notifica a la ventana original; el mensaje del navegador nunca confirma un pago.
- Estados de pedido y de pago permanecen separados. Los secretos de aplicación y servicio solo existen en el backend.

## Orden de implementación

1. Banco KIKE: migración de comercios, autorizaciones y transacciones; autorización bancaria; débito/crédito atómico e idempotente; consulta de estado; auditoría y pruebas de concurrencia.
2. APIBANCO: migración de comercios/sesiones/pagos, autenticación de API key con scopes y límites, llamadas privadas a Banco KIKE, callback y recuperación idempotente; actualizar OpenAPI y pruebas.
3. Restaurante: migración compatible con pedidos existentes, catálogo autoritativo, checkout, sesión de propiedad de pedido, reconciliación de estado e interfaz responsive.
4. Verificar errores, saldo insuficiente, idempotencia paralela, timeout y reconciliación. Nunca usar mocks como resultado de pago en la aplicación.

## Límites del entorno

Las copias de Banco y APIBANCO para cambios locales se mantienen separadas en `/tmp/taberna-payment-banco` y `/tmp/taberna-payment-apibanco`; no se han publicado cambios en GitHub. La cuenta de comercio de pruebas y las credenciales/URLs de servicio se configuran solo como variables de entorno. El despliegue y la confirmación de un pago real de Sandbox requieren aplicar migraciones y desplegar los tres servicios.
