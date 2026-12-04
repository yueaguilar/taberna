# Checkout Banco KIKE en Sandbox

La implementación mantiene los tres proyectos independientes. La Taberna solo llama a su backend; este usa una API key privada de aplicación con APIBANCO. APIBANCO llama a las rutas de servicio de Banco KIKE con un secreto distinto. El cliente autoriza dentro del sitio de Banco KIKE y su contraseña/SMS no se envía a La Taberna.

## Flujo implementado

1. `GET /menu` entrega el catálogo desde el backend de La Taberna.
2. `POST /pedidos` acepta IDs y cantidades, valida el catálogo, recalcula el total y guarda `payment_status=PENDING`; ignora cualquier precio enviado por el navegador.
3. `POST /api/pagos/:id` requiere `X-Order-Access-Token`, conserva una clave idempotente por pedido y solicita una sesión APIBANCO.
4. APIBANCO valida la API key y `payments:create`, comercio/aplicación, dominio de retorno e idempotencia; crea la autorización pendiente en Banco KIKE.
5. El cliente inicia sesión con cuenta y SMS en Banco KIKE y ve comercio, pedido e importe. Al autorizar, Banco KIKE emite un código de un solo uso, ligado a la sesión.
6. APIBANCO procesa la autorización en Banco KIKE. El débito, crédito y dos movimientos se guardan en una transacción PostgreSQL con bloqueo de ambas cuentas. Repetir la misma sesión devuelve la transacción ya guardada.
7. `GET /api/pagos/:id` consulta APIBANCO y actualiza el pago local solo si recibe `paid` con identificador bancario. El regreso del navegador nunca confirma el pago.

Los estados del pedido siguen separados de `payment_status` (`PENDING`, `PROCESSING`, `PAID`, `REJECTED`, `FAILED`). Ante resultado de red desconocido se consulta primero la sesión/operación por el mismo ID idempotente.

## Contratos agregados a APIBANCO

- `POST /v1/admin/merchants` — `platform_admin`; body `{ organizationId, bankMerchantId }`. Verifica el comercio consultando Banco KIKE.
- `POST /v1/admin/merchants/{id}/applications` — `platform_admin`; body `{ applicationId }`. La aplicación debe ser Sandbox, activa y de la organización del comercio; asigna `payments:create`.
- `POST /v1/checkout/sessions` — API key en `Authorization: Bearer …` y UUID en `Idempotency-Key`; body `{ orderReference, amountMinor, currency: "MXN", returnUrl }`; respuesta `{ id, status, authorizationUrl, amountMinor, currency }`.
- `GET /v1/checkout/sessions/{id}` — API key de la aplicación creadora; responde `{ id, status, transactionId, amountMinor, currency }`.
- `GET /v1/checkout/bank-callback` — callback de autorización con estado opaco y código temporal; confirma mediante API autenticada a Banco KIKE y redirige al `returnUrl` registrado.

La API key identifica a la aplicación, nunca al cliente. Ninguna ruta permite pagos solo con API key; hace falta además una autorización vigente del cliente en Banco KIKE.

## Configuración

La API key compartida en la conversación debe revocarse. Crear otra clave SANDBOX, asignarla a la aplicación/comercio autorizado y guardarla solo como variable del backend del restaurante.

En La Taberna, completar `.env.example` como `.env` fuera del repositorio:

```env
DATABASE_URL=
APIBANCO_BASE_URL=https://apibanco-4ytc.onrender.com
APIBANCO_API_KEY=
PUBLIC_BASE_URL=https://<dominio-verificado-del-restaurante>
```

En APIBANCO configurar `BANK_API_URL`, `BANK_AUTHORIZATION_ORIGIN`, `BANK_INTEGRATION_TOKEN` y `API_ORIGIN`. En Banco KIKE configurar el mismo secreto como `APIBANCO_SERVICE_TOKEN`, `APIBANCO_CALLBACK_URL` igual a `${API_ORIGIN}/v1/checkout/bank-callback` y `BANK_FRONTEND_URL`. Generar el secreto compartido con al menos 32 bytes aleatorios; nunca reutilizar la API key del comercio. Las direcciones desplegadas deben ser HTTPS y el host de `returnUrl` debe estar verificado en `authorized_domains`.

## Preparación necesaria para probar una compra

1. Desplegar Banco KIKE y APIBANCO con estos cambios y aplicar `api/migrations/004_commercial_checkout.sql`.
2. Ejecutar `backend/schema.sql` en Banco KIKE (en despliegue normal `ensureTables()` también crea las tablas).
3. En Banco KIKE, una persona administradora crea el comercio por `POST /api/admin/integration-merchants` usando su sesión y una cuenta ficticia de sandbox.
4. Una persona `platform_admin` de APIBANCO registra el `bankMerchantId` y asocia la aplicación Sandbox con el comercio.
5. Configurar la nueva API key en el servidor de La Taberna, con permiso `payments:create`, y registrar/verificar el dominio del restaurante.
6. Probar pago, rechazo/saldo insuficiente, clave idempotente repetida, pérdida de respuesta y consulta del estado. Comparar un movimiento de débito y uno de crédito contra la misma transacción.

No se deben crear saldos ni resultados exitosos simulados. Este checkout no habilita dinero real.

## Límites de verificación en este entorno

La auditoría comprobó que los repositorios originales no tenían un contrato de pagos en APIBANCO ni una ruta comercial en Banco KIKE. Los cambios de los tres repositorios están en copias locales separadas: `/home/yue/taberna`, `/tmp/taberna-payment-banco` y `/tmp/taberna-payment-apibanco`; no se han publicado ni desplegado. La Taberna pasa dos pruebas unitarias de estado de pago; APIBANCO compila con `npm run api:build`. Se corrigió la correlación del callback mediante ID de sesión más verificación en tiempo constante del hash `state` de Banco KIKE. El OpenAPI desplegado respondió `503` durante esta revisión, por lo que no se pudo confirmar su contrato actual ni completar una compra extremo a extremo. La integración requiere desplegar los cambios, aplicar migraciones, configurar el comercio y rotar la clave compartida previamente.
