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

En APIBANCO configurar `BANK_API_URL`, `BANK_AUTHORIZATION_ORIGIN`, `BANK_INTEGRATION_TOKEN` y `API_ORIGIN`. En Banco KIKE configurar el mismo secreto como `APIBANCO_SERVICE_TOKEN`, `APIBANCO_CALLBACK_URL` igual a `${API_ORIGIN}/v1/checkout/bank-callback` (sin query string) y `BANK_FRONTEND_URL`. Generar el secreto compartido con al menos 32 bytes aleatorios; nunca reutilizar la API key del comercio. Configurar el `DATABASE_URL` correcto e independiente en cada servicio. Las direcciones desplegadas deben ser HTTPS y el host de `returnUrl` debe estar verificado en `authorized_domains`.

## Preparación necesaria para probar una compra

1. Preparar una base de datos Sandbox independiente para cada proyecto. Aplicar `backend/schema.sql` en Banco KIKE y las migraciones APIBANCO `001_initial.sql` hasta `004_commercial_checkout.sql`, en orden, con un usuario de migración autorizado. APIBANCO no aplica DDL de checkout automáticamente; verifica `/health/ready` antes de continuar.
2. Desplegar Banco KIKE y después APIBANCO con los secretos de servicio coincidentes. Revisar `/health` del banco y `/health/ready` de APIBANCO. La API key de la aplicación y el token servidor-servidor son secretos diferentes.
3. En Banco KIKE, una persona administradora crea el comercio mediante `POST /api/admin/integration-merchants` usando su sesión bancaria y una cuenta ficticia con fondos Sandbox.
4. Una persona `platform_admin` de APIBANCO registra el `bankMerchantId` y asocia la aplicación Sandbox con el comercio mediante las rutas administrativas documentadas en `/docs`.
5. Crear una API key SANDBOX nueva con el permiso `payments:create`, registrar/verificar en APIBANCO el dominio HTTPS de La Taberna y configurar `.env` del servidor del restaurante. Nunca poner la API key en el frontend.
6. Desplegar La Taberna y probar desde un cliente bancario de Sandbox: autorización SMS, captura, rechazo, cuenta sin fondos, misma clave de idempotencia, consulta después de perder la respuesta y pedido asociado a la transacción. Comprobar un movimiento de débito y otro de crédito para el mismo identificador bancario.

La referencia de pedido es única en el contrato Sandbox: una sesión terminal rechazada o expirada no se vuelve a cobrar con otra clave sobre esa misma referencia. Para probar otro intento crea una nueva orden de prueba; no borres estados ni movimientos para forzar un reintento.

### Migraciones Y Readiness

Ejecuta cada bloque contra la base de datos Sandbox correspondiente, antes de desplegar la versión que lo requiere:

```sh
# Banco KIKE, desde el repositorio BANCO
cd backend
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql

# APIBANCO, desde la raíz de su repositorio
for migration in 001_initial.sql 002_admin_api_access.sql 003_admin_user_management.sql 004_commercial_checkout.sql; do
	psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "api/migrations/$migration"
done
```

Configura un mismo secreto generado con `openssl rand -base64 48` como `BANK_INTEGRATION_TOKEN` de APIBANCO y `APIBANCO_SERVICE_TOKEN` de Banco KIKE. Conserva el valor en el gestor de secretos del despliegue, no en Git ni en el navegador. Luego verifica `GET /health` en Banco KIKE y `GET /health/ready` en APIBANCO; despliega el portal de Banco KIKE, el servicio API de APIBANCO y el servidor de La Taberna de forma independiente.

No se deben crear saldos ni resultados exitosos simulados. Este checkout no habilita dinero real.

## Límites de verificación en este entorno

La auditoría comprobó que los repositorios originales no tenían un contrato de pagos en APIBANCO ni una ruta comercial en Banco KIKE. Los cambios están en copias locales separadas: `/home/yue/taberna`, `/tmp/taberna-payment-banco` y `/tmp/taberna-payment-apibanco`; no se han publicado ni desplegado. Validación local: La Taberna pasa 2 pruebas; Banco KIKE pasa 71 pruebas y compila Angular; APIBANCO compila con `npm run api:build`. Las auditorías de dependencias de producción de APIBANCO y del frontend bancario reportan 0 vulnerabilidades tras actualizar Angular a 22.3.x. Se corrigió la correlación del callback con ID de sesión y verificación en tiempo constante del hash `state`. El OpenAPI desplegado respondió `503` durante esta revisión, por lo que no se pudo confirmar el servicio actual ni completar una compra extremo a extremo. La integración aún requiere desplegar las tres copias, aplicar migraciones, configurar el comercio y los secretos de Sandbox.
