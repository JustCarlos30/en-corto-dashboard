# En Corto · dashboard

Dashboard web (Vite + React 19 + TypeScript estricto) de En Corto: cobra tus consultas con CoDi y te avisa «¡Ya cayó!» cuando el banco confirma.

Parte del monorepo [en-corto](https://github.com/JustCarlos30/en-corto) (submodule `dashboard/`). La profesional trabaja desde la app y la web; WhatsApp es solo para el paciente. Es un cliente de la API v1 de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend). No contiene lógica de negocio: las reglas viven en el backend y aquí solo se respetan al mostrar.

```sh
pnpm install
pnpm setup:tools   # gitleaks en .tools/bin (lo usa el hook pre-commit)
pnpm dev           # http://localhost:5173/app/ con el simulador (sin backend)
pnpm check         # lint + typecheck + pruebas + build
```

## Contra el backend

```sh
cp .env.example .env   # VITE_API_URL=https://… (origen del api, sin /v1)
pnpm dev
```

| Variable | Qué hace |
| --- | --- |
| `VITE_API_URL` | Origen del backend. Vacío = mismo origen que el dashboard. |
| `VITE_API_MOCK` | `1` usa el simulador; `0` lo apaga. En `pnpm dev` sin `VITE_API_URL` el simulador es el modo por omisión; en `pnpm build` solo se enciende con `1`. |

El backend debe incluir el origen del dashboard en `API_CORS_ORIGINS`.

## Publicación

El dashboard se sirve en `https://<dominio-del-api>/app/`, el mismo origen que el api: así usa la cookie del panel (modo cookie) sin CORS ni tokens en JavaScript. Vite construye con `base: "/app/"` y el router cuelga de `/app`; CloudFront reescribe `/app/*` a `/app/index.html` para los enlaces profundos.

Sin variables, `pnpm build` produce la versión de producción: api en el mismo origen (`/v1`), `credentials: "include"` y sin simulador.

Cada push a `main` (salvo cambios solo en `.md`) o un `workflow_dispatch` corre `.github/workflows/release.yml`: `pnpm check` (incluye el build), credenciales temporales por OIDC y `scripts/aws/publish-app.sh`, que sube `dist/` a `s3://$APP_BUCKET/app/` (assets con hash un año e `immutable`; `index.html` y lo demás cinco minutos; primero lo nuevo, al final se borra lo viejo) e invalida `/app/*`.

Variables del environment `release-dashboard` en GitHub:

| Variable | Qué es |
| --- | --- |
| `AWS_ROLE_ARN` | Rol que asume el workflow por OIDC (solo puede escribir en `app/` del bucket e invalidar la distribución). |
| `AWS_REGION` | Región de AWS. |
| `APP_BUCKET` | Bucket donde vive el prefijo `app/`. |
| `APP_DISTRIBUTION_ID` | Distribución de CloudFront del dominio del api. |

Para publicar a mano: `bash scripts/aws/assert-temporary-credentials.sh` (rechaza llaves permanentes), `pnpm build` y `APP_BUCKET=… APP_DISTRIBUTION_ID=… bash scripts/aws/publish-app.sh`.

## Vistas

- **Hoy**: agenda del día con «Día anterior», «Siguiente», «Hoy» y selector de fecha; «Van X de Y · $ confirmado» del día elegido y plan pendiente. En vivo por `/v1/events`.
- **Nuevo**: formularios para Cobrar, Nueva cita, Recordatorio y Asistencia. Arman los pasos de `POST /plans` (mismo formato que propone el chat) y llevan a Por aprobar; nunca crean un cobro directo. Reagendar no lo expresa `POST /plans`: deja el mensaje escrito en el Chat. También se llega desde el detalle de una cita, de un paciente y desde Hoy.
- **Por aprobar** (ruta `/planes`): pasos del plan; aprobar todo, aprobar seleccionados o rechazar; vencimiento.
- **El alma de tu equipo** (`/alma`, desde Ajustes y Tu equipo): voz, trato, presentación y reglas de trabajo con ejemplo vivo. Cambia cómo redacta y propone el equipo; no cambia la aprobación, los mensajes fijos de WhatsApp ni la confirmación de pagos. `GET/PUT /v1/soul`; si el servidor responde 404 la pantalla dice que aún no está disponible.
- **Chat**: historial con En Corto y su equipo de agentes visible (quién propone cada paso) y envío; la respuesta llega por eventos.
- **Cobros**: filtros por fechas y estado, detalle y cancelación.
- **Pagos**: solo pagos verificados por el banco, con enlace al CEP de Banxico.
- **Pacientes**: búsqueda, «Cargar más», detalle con historial y acciones (Cobrar, Nueva cita), alta y lista pegada (200 por lote).
- **Avisos**: lo que hacen tus pacientes (`patient.alert`). Solo dura la sesión abierta: no hay historial en el servidor.
- **Equipo**: los seis roles de En Corto y qué propone cada uno.
- **Bienvenida** (`/bienvenida`): «Listo, {nombre}.» una sola vez por cuenta tras el alta (marca en `localStorage` por operadora): estado de la CLABE en una línea, «Cobra tu primera consulta» (agregar paciente y el chat con el cobro escrito), Google Calendar e «Ir al chat».
- **Ajustes**: perfil, cuenta bancaria y su estado, Google Calendar, avisos, sesiones, memoria y salir.

Reglas que la interfaz respeta:

- Nada que mueva dinero o le escriba a un paciente sale sin aprobar un plan. El dashboard solo propone (chat o formularios de «Nuevo») y aprueba lo que la operadora marca.
- «¡Ya cayó!» solo aparece si la API dice `verified` o llega `payment.verified`.
- Teléfonos de pacientes y CLABE se muestran como los entrega la API (`•••• 1234`).

## Sesión

Dos modos, que se eligen solos al arrancar:

1. **Cookie del panel**: si el dashboard se sirve en el mismo origen que el api y ya hay una cookie del panel, se usa (`credentials: "include"`). No hay tokens en JavaScript.
2. **Bearer**: la única forma de entrar es «Entrar con Google» (D19 del backend). El botón hace `POST /login/start` con `{ "return": "app" }` (mismo origen, fuera de `/v1`) y navega a Google; el api vuelve a `/app/#login=ok&code=<43 caracteres>` o a `/app/#login=<no-vinculada|sin-verificar|vencido|error|limite>`. Lo primero que hace la app es borrar el hash; luego canjea el código (una sola vez, sin `verifier`) en `POST /v1/auth/google/exchange` y guarda el par de tokens. `scope: "signup"` (cuenta de Google nueva) sigue al alta. `Me.phone` puede ser `null`. El access token vive solo en memoria; el refresh token en memoria y en `sessionStorage` para sobrevivir a una recarga de la pestaña. Se refresca antes de vencer y ante un 401 (una sola petición de refresh compartida); cada refresh rota el token. Si el refresh falla con 401 (vencido, revocado o reutilizado) se borra la sesión y se pide entrar de nuevo. En el simulador el botón entra directo a la cuenta de demo, y «Simulador: probar como cuenta nueva» recorre el alta.

**Compromiso XSS del modo bearer.** Un script inyectado en este origen podría leer el refresh token de `sessionStorage`. Lo acotan: sin scripts de terceros ni HTML sin escapar, rotación en cada uso (el reuso revoca toda la familia), vida de pestaña de `sessionStorage` y revocar sesiones desde Ajustes. Para producción se recomienda servir el dashboard en el origen del api (modo cookie) y una CSP estricta (`script-src 'self'`) en el servidor que lo entregue.

Una cuenta nueva abre una sesión `signup`: el alta, un paso por pantalla (nombre, consultorio, precio, CLABE con dígito verificador y titular), «Revisa y activa» y «Activar mi cuenta» (`PUT /signup/draft` → `POST /signup/confirm`). El avance se guarda en `localStorage` después de cada paso, sin la CLABE completa, y al volver retoma en el primer paso que falta. Después, una sola vez, la bienvenida (`/bienvenida`). La CLABE, el calendario y el anticipo viven también en Ajustes.

### Conectar Google Calendar con bearer (D8)

`POST /connections/google-calendar/connect` con `{ "return": "web" }` devuelve `url`, `binding` y `expiresAt`. El `binding` se guarda en `sessionStorage` (nunca en la URL), se abre `url` en una ventana emergente (o en la misma pestaña si el navegador la bloquea) y Google vuelve a `/app/#conexion=autorizado|cancelado|vencido&proveedor=…[&state=…&ticket=…]`. Con `autorizado` se llama a `POST /connections/google-calendar/complete` con `{ state, ticket, binding }` desde la misma sesión (5 minutos). La ventana emergente le pasa la vuelta a quien la abrió con `postMessage` (se valida origen y ventana) y se cierra; el hash se limpia al leerlo. Con la cookie del panel el flujo sigue como antes (sin cuerpo). Código: `src/lib/calendarConnect.ts` y `src/app/calendar.tsx`.

## Simulador

`src/api/mock/` implementa el contrato en el navegador, con los datos de la landing: 12 citas de $550, Ana paga, Luis manda captura y sigue pendiente. «Entrar con Google» entra a la cuenta de demo sin salir del navegador; el botón «cuenta nueva» abre el alta. Cada 12 s el «banco» confirma un pendiente (menos Luis) y llegan `charge.updated` y `payment.verified` por SSE. Aprobar, rechazar o vencer un plan publica `plan.updated`. Con `workerMs` (opción de `createMockBackend`) simula un worker lento: cancelar responde 202 y aprobar deja el plan `pending` hasta el evento. Los pacientes usan ids opacos de 24 hex, como el `publicId` del backend. Vive en memoria: recargar reinicia datos y sesión.

También simula lo nuevo del contrato: dos planes pendientes a la vez (el del asistente y un «Mover cita» pedido por un paciente), `Mover` y `Mensaje` con los mismos motivos 422 del servidor (Luis Peña y Fernanda Cruz escribieron hace poco; Ana López no, así que su mensaje se rechaza; Héctor Rangel pidió BAJA), `patient.alert` mientras la sesión está abierta, el registro de CLABE con `bank.updated` (una cuenta nueva sale rechazada la primera vez y se activa al reintentar) y el calendario con bearer de ida y vuelta. Para probar las otras vueltas de Google, abre `/app/?calendario=cancelado` o `?calendario=vencido` antes de entrar.

## Contrato

`openapi/openapi.yaml` es copia de `docs/api/openapi.yaml` del backend. Para actualizarlo:

```sh
gh api repos/JustCarlos30/en-corto-backend/contents/docs/api/openapi.yaml \
  -H 'Accept: application/vnd.github.raw' > openapi/openapi.yaml
pnpm api:types     # regenera src/api/schema.d.ts
pnpm typecheck     # marca lo que cambió
```
