# En Corto · dashboard

Dashboard web (Vite + React 19 + TypeScript estricto) de En Corto: cobra tus consultas por WhatsApp con CoDi y te avisa «¡Ya cayó!» cuando el banco confirma.

Parte del monorepo [en-corto](https://github.com/JustCarlos30/en-corto) (submodule `dashboard/`). Es un canal completo para la operadora, igual que WhatsApp, y un cliente de la API v1 de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend). No contiene lógica de negocio: las reglas viven en el backend y aquí solo se respetan al mostrar.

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
- **Nuevo**: formularios para Cobrar, Nueva cita, Recordatorio y Asistencia. Arman los pasos de `POST /plans` (mismo formato que el asistente) y llevan a Planes a aprobar; nunca crean un cobro directo. Reagendar no lo expresa `POST /plans`: deja el mensaje escrito en el Chat. También se llega desde el detalle de una cita, de un paciente y desde Hoy.
- **Planes**: pasos del plan; aprobar todo, aprobar seleccionados o rechazar; vencimiento.
- **Chat**: historial con el asistente (WhatsApp y dashboard) y envío; la respuesta llega por eventos.
- **Cobros**: filtros por fechas y estado, detalle y cancelación.
- **Pagos**: solo pagos verificados por el banco, con enlace al CEP de Banxico.
- **Pacientes**: búsqueda, «Cargar más», detalle con historial y acciones (Cobrar, Nueva cita), alta y lista pegada (mismas reglas que el panel: 200 por lote).
- **Ajustes**: perfil, cuenta bancaria y su estado, Google Calendar, avisos, sesiones, memoria y salir.

Reglas que la interfaz respeta:

- Nada que mueva dinero o le escriba a un paciente sale sin aprobar un plan. El dashboard solo propone (chat o formularios de «Nuevo») y aprueba lo que la operadora marca.
- «¡Ya cayó!» solo aparece si la API dice `verified` o llega `payment.verified`.
- Teléfonos de pacientes y CLABE se muestran como los entrega la API (`•••• 1234`).

## Sesión

Dos modos, que se eligen solos al arrancar:

1. **Cookie del panel**: si el dashboard se sirve en el mismo origen que el api, se usa la cookie HttpOnly del panel (`credentials: "include"`). No hay tokens en JavaScript. La primera vez la cuenta de Google se vincula con «Vincular Google» en WhatsApp (enlace a `/vincular`). Después, «Entrar con Google» hace `POST /login/start` con `{ "return": "app" }` y navega a Google; el api vuelve a `/app/` o a `/app/#login=<resultado>[&codigo=NNNN]`, que la pantalla de entrada muestra y limpia del hash. Sin cookie, la pantalla de entrada ofrece también el código por WhatsApp (modo bearer). En el simulador el botón no usa la red.
2. **Bearer**: teléfono → código por WhatsApp → par de tokens. El access token vive solo en memoria; el refresh token en memoria y en `sessionStorage` para sobrevivir a una recarga de la pestaña. Se refresca antes de vencer y ante un 401 (una sola petición de refresh compartida); cada refresh rota el token. Si el refresh falla con 401 (vencido, revocado o reutilizado) se borra la sesión y se pide entrar de nuevo.

**Compromiso XSS del modo bearer.** Un script inyectado en este origen podría leer el refresh token de `sessionStorage`. Lo acotan: sin scripts de terceros ni HTML sin escapar, rotación en cada uso (el reuso revoca toda la familia), vida de pestaña de `sessionStorage` y revocar sesiones desde Ajustes. Para producción se recomienda servir el dashboard en el origen del api (modo cookie) y una CSP estricta (`script-src 'self'`) en el servidor que lo entregue.

Un teléfono sin cuenta abre una sesión `signup`: formulario de alta (CLABE con dígito verificador), resumen y «Sí, activar mi cuenta».

## Simulador

`src/api/mock/` implementa el contrato en el navegador, con los datos de la landing: 12 citas de $550, Ana paga, Luis manda captura y sigue pendiente. Entra con `55 1234 5678` y el código `123456` (lo devuelve `testCode`, como el modo de prueba del backend); otro número abre el alta. Cada 12 s el «banco» confirma un pendiente (menos Luis) y llegan `charge.updated` y `payment.verified` por SSE. Aprobar, rechazar o vencer un plan publica `plan.updated`. Con `workerMs` (opción de `createMockBackend`) simula un worker lento: cancelar responde 202 y aprobar deja el plan `pending` hasta el evento. Los pacientes usan ids opacos de 24 hex, como el `publicId` del backend. Vive en memoria: recargar reinicia datos y sesión.

## Contrato

`openapi/openapi.yaml` es copia de `docs/api/openapi.yaml` del backend. Para actualizarlo:

```sh
gh api repos/JustCarlos30/en-corto-backend/contents/docs/api/openapi.yaml \
  -H 'Accept: application/vnd.github.raw' > openapi/openapi.yaml
pnpm api:types     # regenera src/api/schema.d.ts
pnpm typecheck     # marca lo que cambió
```
