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
- `DELETE /v1/checkout/sessions/{id}` — API key de la aplicación creadora; solo cancela antes de que el cliente autorice; registra auditoría.
- `GET /v1/checkout/bank-callback` — callback de autorización con estado opaco y código temporal; confirma mediante API autenticada a Banco KIKE y redirige al `returnUrl` registrado.

La API key identifica a la aplicación, nunca al cliente. Ninguna ruta permite pagos solo con API key; hace falta además una autorización vigente del cliente en Banco KIKE.

## Configuración

La API key compartida en la conversación debe revocarse. Crear otra clave SANDBOX, asignarla a la aplicación/comercio autorizado y guardarla solo como variable del backend del restaurante.

En La Taberna, completar `.env.example` como `.env` fuera del repositorio:

```env
DATABASE_URL=
APIBANCO_BASE_URL=https://apibanco-4ytc.onrender.com
APIBANCO_API_KEY=
BANK_AUTHORIZATION_ORIGIN=https://bancokike-45795.web.app
PUBLIC_BASE_URL=https://<dominio-verificado-del-restaurante>
ADMIN_ACCESS_TOKEN=<secreto-aleatorio-de-al-menos-32-bytes>
ADMIN_SESSION_SECRET=<secreto-aleatorio-distinto-de-al-menos-32-bytes>
```

En APIBANCO configurar `BANK_API_URL`, `BANK_AUTHORIZATION_ORIGIN`, `BANK_INTEGRATION_TOKEN` y `API_ORIGIN`. En Banco KIKE configurar el mismo secreto como `APIBANCO_SERVICE_TOKEN`, `APIBANCO_CALLBACK_URL` igual a `${API_ORIGIN}/v1/checkout/bank-callback` (sin query string) y `BANK_FRONTEND_URL`. Generar el secreto compartido con al menos 32 bytes aleatorios; nunca reutilizar la API key del comercio. Configurar el `DATABASE_URL` correcto e independiente en cada servicio. Las direcciones desplegadas deben ser HTTPS y el host de `returnUrl` debe estar verificado en `authorized_domains`.

## Preparación necesaria para probar una compra

1. Preparar una base de datos Sandbox independiente para cada proyecto. Aplicar `backend/schema.sql` en Banco KIKE, las migraciones APIBANCO `001_initial.sql` hasta `005_checkout_cancellation.sql` en orden, y `db/migrations/001_payment_checkout.sql` en La Taberna. APIBANCO no aplica DDL de checkout automáticamente; verifica `/health/ready` antes de continuar.
2. Desplegar Banco KIKE y después APIBANCO con los secretos de servicio coincidentes. Revisar `/health` del banco y `/health/ready` de APIBANCO. La API key de la aplicación y el token servidor-servidor son secretos diferentes.
3. En Banco KIKE, una persona administradora crea el comercio mediante `POST /api/admin/integration-merchants` usando su sesión bancaria y una cuenta ficticia con fondos Sandbox.
4. Una persona `platform_admin` de APIBANCO registra el `bankMerchantId` y asocia la aplicación Sandbox con el comercio mediante las rutas administrativas documentadas en `/docs`.
5. Crear una API key SANDBOX nueva con el permiso `payments:create`, registrar/verificar en APIBANCO el dominio HTTPS de La Taberna y configurar `.env` del servidor del restaurante. Nunca poner la API key en el frontend.
6. Configurar `ADMIN_ACCESS_TOKEN` y `ADMIN_SESSION_SECRET` aleatorios y distintos en el backend de La Taberna. El panel entrega una cookie `HttpOnly`; no guarda la credencial en Web Storage. Desplegar La Taberna y probar autorización SMS, captura, rechazo, saldo insuficiente, cancelación pendiente, idempotencia, reconciliación tras pérdida de respuesta y asociación de la transacción al pedido. Comprobar el débito y el crédito bajo el mismo identificador bancario.

La referencia de pedido es única en el contrato Sandbox: una sesión terminal rechazada o expirada no se vuelve a cobrar con otra clave sobre esa misma referencia. Para probar otro intento crea una nueva orden de prueba; no borres estados ni movimientos para forzar un reintento.

### Migraciones Y Readiness

Ejecuta cada bloque contra la base de datos Sandbox correspondiente, antes de desplegar la versión que lo requiere:

```sh
# Banco KIKE, desde el repositorio BANCO
cd backend
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_commercial_checkout_cancellation.sql

# APIBANCO, desde la raíz de su repositorio
for migration in 001_initial.sql 002_admin_api_access.sql 003_admin_user_management.sql 004_commercial_checkout.sql 005_checkout_cancellation.sql; do
	psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "api/migrations/$migration"
done

# La Taberna, desde la raíz de su repositorio
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_payment_checkout.sql
```

Configura un mismo secreto generado con `openssl rand -base64 48` como `BANK_INTEGRATION_TOKEN` de APIBANCO y `APIBANCO_SERVICE_TOKEN` de Banco KIKE. Conserva el valor en el gestor de secretos del despliegue, no en Git ni en el navegador. Luego verifica `GET /health` en Banco KIKE y `GET /health/ready` en APIBANCO; despliega el portal de Banco KIKE, el servicio API de APIBANCO y el servidor de La Taberna de forma independiente.

No se deben crear saldos ni resultados exitosos simulados. Este checkout no habilita dinero real.

## Límites de verificación en este entorno

La auditoría comprobó que los repositorios originales no tenían un contrato de pagos en APIBANCO ni una ruta comercial en Banco KIKE. Los cambios están en copias locales separadas: `/home/yue/taberna`, `/tmp/taberna-payment-banco` y `/tmp/taberna-payment-apibanco`; no se han publicado ni desplegados. La Taberna utiliza servicio API centralizado con timeout/reintento idempotente, panel con sesión `HttpOnly` y migración versionada. Banco KIKE pasa su suite y compila Angular; APIBANCO compila. Durante la verificación final, `/health/ready` y `/openapi.json` de APIBANCO, así como `/health` de Banco KIKE, respondieron `503`; no se pudo ejecutar una compra extremo a extremo ni verificar operaciones contra los servicios remotos. Se requiere desplegar las tres copias, aplicar migraciones y configurar comercios/secretos Sandbox antes de probar pagos reales de Sandbox.

## Gestión financiera administrativa

La sección **Gestión Bancaria** usa exclusivamente pagos persistidos en PostgreSQL y consultas autenticadas a APIBANCO. Incluye resumen por fecha, tabla paginada, detalle/historial, reconciliación con motivo obligatorio y CSV/PDF.

### Variables administrativas

```env
ADMIN_ACCESS_TOKEN=<secreto-superadmin-minimo-32-caracteres>
ADMIN_SUPERADMIN_ID=<identificador-de-auditoria>
ADMIN_ADMIN_TOKEN=<secreto-admin-minimo-32-caracteres>
ADMIN_ADMIN_ID=<identificador-de-auditoria>
ADMIN_FINANCE_TOKEN=<secreto-finanzas-minimo-32-caracteres>
ADMIN_FINANCE_ID=<identificador-de-auditoria>
ADMIN_OPERATOR_TOKEN=<secreto-operador-minimo-32-caracteres>
ADMIN_OPERATOR_ID=<identificador-de-auditoria>
ADMIN_SESSION_SECRET=<secreto-firmado-distinto-minimo-32-caracteres>
```

Permisos:
- `SUPERADMIN`: administración completa y reconciliación.
- `ADMIN`: consulta, reportes y reconciliación.
- `FINANZAS`: consulta, reportes y reconciliación.
- `OPERADOR`: consulta de pagos y pedidos; no puede reconciliar ni cambiar estado financiero.

### Endpoints administrativos locales

- `GET /api/admin/finance/overview` — dashboard de ventas pagadas y pendientes persistidas.
- `GET /api/admin/finance/payments` — listado paginado/filtros/ordenamiento.
- `GET /api/admin/finance/payments/:id` — detalle, eventos y reconciliaciones.
- `POST /api/admin/finance/reconcile` — reconciliación manual con motivo; requiere `SUPERADMIN`, `ADMIN` o `FINANZAS`.
- `GET /api/admin/finance/report.csv` — exportación CSV.
- `GET /api/admin/finance/report.pdf` — exportación PDF.

No se exponen saldo comercial ni refunds: APIBANCO/Banco KIKE no tienen endpoints reales de saldo comercial ni devolución implementados y desplegados. El panel marca estos datos como no disponibles, sin calcularlos desde ventas.

### Migraciones

Ejecutar en orden desde una cuenta de migración y antes del despliegue:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_payment_checkout.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002_finance_ledger.sql
```

Ambas migraciones son aditivas y no borran pedidos existentes. `002` crea el ledger, eventos, reconciliación, devoluciones preparadas sin operaciones de refund y auditoría administrativa.

## Matriz de compatibilidad APIBANCO

La auditoría se realizó contra la rama `wall-e` local de APIBANCO y la copia con implementación del checkout. Las rutas siguientes están verificadas en fuente; no se considera implementado cualquier contrato que solo aparezca en documentación anterior.

| Funcionalidad | Endpoint real | Método | Parámetros / respuesta | Permisos | Estado | Trabajo pendiente |
|---|---|---|---|---|---|---|
| Crear checkout | `/v1/checkout/sessions` | POST | API key, `Idempotency-Key`, `{orderReference, amountMinor, currency, returnUrl}` → `{id,status,authorizationUrl,amountMinor,currency}` | API key con `payments:create` y comercio activo | Implementado | Ninguno para checkout |
| Consultar checkout | `/v1/checkout/sessions/{id}` | GET | UUID de sesión → estado, importe, moneda y transacción si está pagada | API key propietaria | Implementado | Ninguno |
| Cancelar checkout | `/v1/checkout/sessions/{id}` | DELETE | UUID de sesión; solo antes de autorización | API key propietaria | Implementado | Ninguno |
| Callback bancario | `/v1/checkout/bank-callback` | GET | `sessionId,state_hash,code`; callback interno | Estado firmado del servicio | Implementado | No consumir desde frontend |
| Dashboard local | `/api/admin/banking/dashboard` | GET | Filtros de periodo; datos persistidos y verificados | Roles locales de lectura | Implementado | Ninguno |
| Transacciones locales | `/api/admin/banking/transactions` | GET | Filtros, paginación y detalle; tabla local sincronizada | Roles locales de lectura | Implementado como alias de pagos | Ninguno |
| Reconciliación | `/api/admin/banking/reconciliation` | POST/GET | Consulta real por sesión de checkout; motivo obligatorio | FINANZAS/ADMIN/SUPERADMIN | Implementado | Ninguno |
| Movimientos | No existe endpoint APIBANCO compatible | — | — | — | Pendiente | Desarrollar formalmente en APIBANCO y Banco KIKE antes de exponer el módulo |
| Saldos comerciales | No existe endpoint comercial | — | — | — | Pendiente | Desarrollar y probar antes de mostrar saldos |
| Estadísticas globales bancarias | No existe en el contrato comercial | — | — | — | Pendiente | Consumir APIBANCO solo si se publica un endpoint autenticado real |
| Devoluciones | No existe endpoint ni contrato implementado | — | — | — | Pendiente | Diseñar APIBANCO/Banco KIKE, permisos e idempotencia |
| Cuentas autorizadas | No existe endpoint comercial para La Taberna | — | — | — | Pendiente | Agregar por APIBANCO sin exponer datos sensibles |

Los módulos locales de movimientos y devoluciones responden `501`/no disponible y no generan datos simulados. Banco KIKE tiene movimientos internos y consulta `/api/movimientos`, pero no existe una operación APIBANCO segura y contractual para que La Taberna los consulte.
