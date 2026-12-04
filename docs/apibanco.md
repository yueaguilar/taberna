# Integración APIBANCO

## Arquitectura

El navegador llama únicamente a rutas locales `/api/apibanco/*`. El backend Express usa `services/apibanco.js` como cliente HTTPS central y `routes/apibanco.js` como BFF. La API key no se entrega al navegador; solo se adjunta como Bearer a `POST /v1/integrations/ping`, que es la única ruta del contrato OpenAPI que la admite.

Las sesiones se inician con `POST /v1/auth/login`. La cookie `bk_session` de APIBANCO se mantiene en memoria del servidor y el navegador recibe solo un identificador aleatorio mediante cookie `HttpOnly`, `SameSite=Strict` y `Secure` en producción. Al reiniciar Express, las sesiones locales expiran. APIBANCO aplica los permisos de la sesión a cada ruta, incluyendo `platform_admin` para administración global.

## Configuración

Copiar `.env.example` a `.env` en el entorno del servidor. Establecer una API key SANDBOX nueva y rotada en `APIBANCO_API_KEY`. La clave compartida anteriormente debe revocarse. El archivo `.env` no debe versionarse. La URL base se limita a HTTPS.

## Operaciones contrastadas con OpenAPI 3.0.3

- Salud: `GET /health/live`.
- Registro de organización: `POST /v1/organizations` (`organizationName`, `fullName?`, `email`, `password`).
- Login: `POST /v1/auth/login`; sesión: `GET /v1/me` (`bk_session`).
- Aplicaciones de organización: `GET/POST /v1/applications`; creación solo en entorno `sandbox`.
- Claves: `GET/POST /v1/applications/{id}/keys`, `DELETE /v1/applications/{applicationId}/keys/{keyId}`.
- Ping de API key: `POST /v1/integrations/ping` con Bearer.
- Resumen de consumo: `GET /v1/usage/summary`.
- Rutas administrativas (`/v1/admin/*`): organizaciones, usuarios, roles, auditoría, uso global, accesos, decisiones y revocación de claves. El servicio decide autorización; la interfaz no puede conceder roles.

No se encontraron rutas públicas de CRUD de usuarios o edición de organizaciones en el contrato publicado. El alta de usuario es parte del registro de organización. No se inventaron esos endpoints.

## Errores y datos sensibles

El proxy conserva el status HTTP y la latencia. Traduce los mensajes comunes y elimina campos cuyos nombres sugieren contraseñas, secretos, tokens, API keys, cookies o autorización. No registra cuerpos ni encabezados de autenticación. La lista del historial vive solo en memoria del navegador y se borra al recargar.

## Prueba manual

1. Ejecutar `npm start` con `.env` configurado.
2. En **Integración APIBANCO**, comprobar conexión (`GET /health/live`).
3. Iniciar sesión con una cuenta SANDBOX existente para probar perfil, aplicaciones y permisos.
4. Enviar una organización de prueba solo si se desea crear un registro real en SANDBOX.
5. Ejecutar operaciones administrativas solo con una cuenta autorizada. APIBANCO debe responder `403` a roles insuficientes.

La prueba de salud remota realizada durante la implementación respondió HTTP 200 con `{"status":"ok"}`. No se enviaron credenciales y no se hicieron escrituras remotas.
