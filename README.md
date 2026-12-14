# En Corto · dashboard

Dashboard web (Vite + React 19 + TypeScript estricto) de En Corto: cobra tus consultas por WhatsApp con CoDi y te avisa «¡Ya cayó!» cuando el banco confirma.

Parte del monorepo [en-corto](https://github.com/JustCarlos30/en-corto) (submodule `dashboard/`). Es un canal completo para la operadora, igual que WhatsApp, y un cliente de la API v1 de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend). No contiene lógica de negocio: las reglas viven en el backend y aquí solo se respetan al mostrar.

```sh
pnpm install
pnpm setup:tools   # gitleaks en .tools/bin (lo usa el hook pre-commit)
pnpm dev           # http://localhost:5173 con el simulador (sin backend)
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
| `VITE_API_MOCK` | `1` usa el simulador; `0` lo apaga. Sin `VITE_API_URL`, el simulador es el modo por omisión. |

El backend debe incluir el origen del dashboard en `API_CORS_ORIGINS`.

## Vistas

- **Hoy**: agenda del día, «Van X de Y · $ confirmado» y plan pendiente. En vivo por `/v1/events`.
- **Planes**: pasos del plan; aprobar todo, aprobar seleccionados o rechazar; vencimiento.
- **Chat**: historial con el asistente (WhatsApp y dashboard) y envío; la respuesta llega por eventos.
- **Cobros**: filtros por fechas y estado, detalle y cancelación.
- **Pagos**: solo pagos verificados por el banco, con enlace al CEP de Banxico.
- **Pacientes**: búsqueda, detalle con historial, alta y lista pegada (mismas reglas que el panel: 200 por lote).
- **Ajustes**: perfil, cuenta bancaria y su estado, Google Calendar, avisos, sesiones, memoria y salir.

Reglas que la interfaz respeta:

- Nada que mueva dinero o le escriba a un paciente sale sin aprobar un plan. El dashboard solo propone (chat) y aprueba lo que la operadora marca.
- «¡Ya cayó!» solo aparece si la API dice `verified` o llega `payment.verified`.
- Teléfonos de pacientes y CLABE se muestran como los entrega la API (`•••• 1234`).

## Sesión

Dos modos, que se eligen solos al arrancar:

1. **Cookie del panel**: si el dashboard se sirve en el mismo origen que el api, se usa la cookie HttpOnly del panel (`credentials: "include"`). No hay tokens en JavaScript.
2. **Bearer**: teléfono → código por WhatsApp → par de tokens. El access token vive solo en memoria; el refresh token en memoria y en `sessionStorage` para sobrevivir a una recarga de la pestaña. Se refresca antes de vencer y ante un 401 (una sola petición de refresh compartida); cada refresh rota el token. Si el refresh falla con 401 (vencido, revocado o reutilizado) se borra la sesión y se pide entrar de nuevo.

**Compromiso XSS del modo bearer.** Un script inyectado en este origen podría leer el refresh token de `sessionStorage`. Lo acotan: sin scripts de terceros ni HTML sin escapar, rotación en cada uso (el reuso revoca toda la familia), vida de pestaña de `sessionStorage` y revocar sesiones desde Ajustes. Para producción se recomienda servir el dashboard en el origen del api (modo cookie) y una CSP estricta (`script-src 'self'`) en el servidor que lo entregue.

Un teléfono sin cuenta abre una sesión `signup`: formulario de alta (CLABE con dígito verificador), resumen y «Sí, activar mi cuenta».

## Simulador

`src/api/mock/` implementa el contrato en el navegador, con los datos de la landing: 12 citas de $550, Ana paga, Luis manda captura y sigue pendiente. Entra con `55 1234 5678` y el código `123456` (lo devuelve `testCode`, como el modo de prueba del backend); otro número abre el alta. Cada 12 s el «banco» confirma un pendiente (menos Luis) y llegan `charge.updated` y `payment.verified` por SSE. Vive en memoria: recargar reinicia datos y sesión.

## Contrato

`openapi/openapi.yaml` es copia de `docs/api/openapi.yaml` del backend. Para actualizarlo:

```sh
gh api repos/JustCarlos30/en-corto-backend/contents/docs/api/openapi.yaml \
  -H 'Accept: application/vnd.github.raw' > openapi/openapi.yaml
pnpm api:types     # regenera src/api/schema.d.ts
pnpm typecheck     # marca lo que cambió
```
