# En Corto · dashboard

La web de la profesional: donde chatea con su equipo, aprueba lo que propone y ve sus cobros. Es uno de los cinco repos de En Corto (Vite + React 19 + TypeScript estricto); el producto completo, los diagramas de arquitectura y el estado del proyecto están en el repo padre: [JustCarlos30/en-corto](https://github.com/JustCarlos30/en-corto) (`README`, `AGENTS.md` y `docs/`).

## Qué es En Corto

Una nueva forma de cobrar con CoDi: En Corto le cobra a toda la agenda de una profesional independiente (terapeutas, dentistas, nutriólogas…), cita por cita, y el pago aparta la cita. Ella pide y aprueba desde la app o la web; un equipo de agentes arma cada cobro y nada que toque a un paciente o a un cobro se ejecuta sin su «sí». Sus pacientes no instalan nada: reciben su cita por WhatsApp y pagan con CoDi desde la app de su banco; el dinero va directo a la cuenta de ella. Solo cuando el banco confirma el pago, a ella le llega «¡Ya cayó!».

## Qué hace este repo

Es la cara web de la profesional (la app móvil es la otra, en [en-corto-mobile](https://github.com/JustCarlos30/en-corto-mobile)). Entra con su cuenta de Google y encuentra:

- **Chat**: la casa. Escribe a su equipo y ve quién propone cada paso; las respuestas llegan en vivo.
- **Feed**: lo que cae: pagos («¡Ya cayó!»), cobros, recordatorios y avisos de sus pacientes.
- **Finanzas**: lo confirmado hoy, en la semana y en el mes, pagados contra por caer.
- **Conectores**: banco (CoDi), Google Calendar y WhatsApp, con su estado real.
- **Apariencia**: tema oscuro, claro o el del sistema.
- **Creación de contenido (próximamente)**: todavía no hace nada.
- En «Más»: **Por aprobar** (lo que su equipo propone y espera su sí), agenda, formularios de «Nuevo», pacientes, cobros, pagos, avisos, lo que ha hecho su equipo, «Quién es quién», el alma del equipo y ajustes.

Aquí no hay lógica de negocio: las reglas viven en el [backend](https://github.com/JustCarlos30/en-corto-backend) y esta web solo las respeta al mostrar. Nada que mueva dinero o le escriba a un paciente sale sin aprobar un plan en «Por aprobar»; «¡Ya cayó!» solo aparece si la API dice `verified` o llega `payment.verified`.

```mermaid
flowchart LR
  pro(["La profesional"]) --> web
  subgraph este["este repo"]
    web["en-corto-dashboard<br/>web en /app/"]
  end
  web -->|"API v1 + eventos en vivo"| backend["en-corto-backend<br/>api y worker"]
  backend --> pey["pey<br/>cobros CoDi"]
  backend --> kapso["Kapso<br/>WhatsApp del paciente"]
  web -->|"entrar con Google"| google["Google"]
  mobile["en-corto-mobile<br/>app"] -->|"misma API v1"| backend
  infra["en-corto-infra<br/>bucket y CloudFront"] -.->|"sirve /app/"| web
```

## Para correrlo

Requiere Node 22 y pnpm 9.

```sh
pnpm install --frozen-lockfile
pnpm setup:tools   # gitleaks en .tools/bin (lo usa el hook pre-commit)
pnpm dev           # http://localhost:5173/app/ con el simulador, sin backend
pnpm check         # lint + typecheck + pruebas + build
```

Dentro de un checkout del repo padre (donde este repo es un submódulo) usa `pnpm install --ignore-workspace --frozen-lockfile`, para que pnpm no tome el workspace del padre.

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo. Sin `VITE_API_URL` usa el simulador. |
| `VITE_API_MOCK=1 pnpm dev` | Fuerza el simulador aunque haya `VITE_API_URL`. |
| `pnpm build` · `pnpm preview` | Build de producción (`tsc --noEmit && vite build`) y vista previa. |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Biome, TypeScript y Vitest por separado. |
| `pnpm api:types` | Regenera `src/api/schema.d.ts` desde `openapi/openapi.yaml`. |

**Contra un backend.** `cp .env.example .env` (trae `VITE_API_URL` apuntando a un backend local) y `pnpm dev`. El backend debe incluir el origen del dashboard en `API_CORS_ORIGINS`.

**Simulador** (`src/api/mock/`). Implementa el contrato en el navegador con datos de demo (12 citas de $550, el banco confirma las pendientes salvo la de Luis, cada 12 s llegan `charge.updated` y `payment.verified` por SSE). «Entrar con Google» entra a la cuenta de demo; «Simulador: probar como cuenta nueva» recorre el alta. Vive en memoria: recargar reinicia datos y sesión.

## Mapa de carpetas

| Ruta | Qué hay |
| --- | --- |
| `src/views/` | Una vista por pantalla (Chat, Feed, Finanzas, Conectores, Planes = «Por aprobar», Cobros, Pagos, Pacientes, Alma, Ajustes…), con sus pruebas. |
| `src/lib/` | Lógica de presentación pura y probada: navegación (`navigation.ts`), el equipo de agentes (`agents.ts`, `team.ts`), feed, finanzas, pasos de plan, CLABE. |
| `src/api/` | Cliente de la API v1 ([`README`](src/api/README.md)): `client.ts`, sesión (`authFetch.ts`, `tokens.ts`), eventos en vivo (`sse.ts`), tipos generados (`schema.d.ts`) y el simulador (`mock/`). |
| `src/auth/` | Entrar con Google, alta de cuenta nueva. |
| `src/app/` · `src/components/` · `src/events/` · `src/onboarding/` | Estructura de la app, componentes de interfaz, proveedores de eventos y avisos («¡Ya cayó!») y el alta en pasos. |
| `openapi/openapi.yaml` | Copia del contrato del backend. |
| `scripts/aws/` | Publicación del build al bucket. |

## Configuración

Solo lo que empieza con `VITE_` llega al navegador; nada de esto es secreto.

| Variable | Qué hace |
| --- | --- |
| `VITE_API_URL` | Origen del backend, sin `/v1`. Vacío = mismo origen que el dashboard. |
| `VITE_API_MOCK` | `1` usa el simulador; `0` lo apaga. En `pnpm dev` sin `VITE_API_URL` el simulador es el modo por omisión; en `pnpm build` solo se enciende con `1`. |

Sin variables, `pnpm build` produce la versión de producción: api en el mismo origen (`/v1`) y sin simulador.

### Sesión

La única forma de entrar es «Entrar con Google». El botón hace `POST /login/start` (mismo origen, fuera de `/v1`) y navega a Google; el api vuelve a `/app/#login=ok&code=…` (o a `#login=<motivo>` si algo falló), la app borra el hash, canjea el código una sola vez en `POST /v1/auth/google/exchange` y guarda el par de tokens. El access token vive solo en memoria; el refresh token, en memoria y en `sessionStorage` para sobrevivir a una recarga, y rota en cada uso. Una cuenta de Google nueva abre el alta, un paso por pantalla (nombre, consultorio, precio, CLABE con dígito verificador y titular), «Revisa y activa» y «Activar mi cuenta»; luego, una sola vez, «Conecta tus herramientas» (opcional: Google Calendar) y «Listo» (estado de la CLABE y cobrar la primera consulta). Detalle del acceso: D19 en `docs/api/DECISIONS.md` del [backend](https://github.com/JustCarlos30/en-corto-backend).

Compromiso conocido del modo bearer: un script inyectado en este origen podría leer el refresh token de `sessionStorage`. Lo acotan: sin scripts de terceros ni HTML sin escapar, rotación (el reuso revoca la familia), vida de pestaña y revocar sesiones desde Ajustes. Se recomienda servirlo en el origen del api con una CSP estricta (`script-src 'self'`), que es como se publica.

El código todavía contiene un modo de cookie de panel (`src/api/cookieSession.ts`, `AuthProvider.tsx`): es un resto de las sesiones por cookie que el backend retira en #30; no es una forma de entrar y no debe extenderse.

Google Calendar con bearer (D8): `POST /connections/google-calendar/connect` devuelve `url`, `binding` y `expiresAt`; el `binding` se guarda en `sessionStorage`, Google vuelve a `/app/#conexion=…` y se completa con `POST /connections/google-calendar/complete` (5 minutos). Código: `src/lib/calendarConnect.ts` y `src/app/calendar.tsx`.

## Qué pasa al mergear a `main`

`release.yml` (ignora cambios que solo tocan `.md`, o se lanza a mano):

1. Corre `pnpm check` (lint, typecheck, pruebas y build) sin `VITE_API_URL` ni `VITE_API_MOCK`: el build usa el mismo origen.
2. Asume un rol de AWS por OIDC (environment `release-dashboard`; el script `assert-temporary-credentials.sh` rechaza llaves permanentes).
3. `scripts/aws/publish-app.sh` sube `dist/` al prefijo `app/` del bucket (assets con hash un año e `immutable`; `index.html` y lo demás cinco minutos; primero lo nuevo, al final se borra lo viejo) e invalida `/app/*` en CloudFront.

Eso **publica a producción**. El bucket y la distribución los crea [en-corto-infra](https://github.com/JustCarlos30/en-corto-infra) (stack `foundation`); la web se sirve en `/app/` del mismo origen que el api, y CloudFront reescribe `/app/*` a `/app/index.html` para los enlaces profundos. Variables del environment `release-dashboard`: `AWS_ROLE_ARN`, `AWS_REGION`, `APP_BUCKET`, `APP_DISTRIBUTION_ID`. Para publicar a mano: `bash scripts/aws/assert-temporary-credentials.sh`, `pnpm build` y `APP_BUCKET=… APP_DISTRIBUTION_ID=… bash scripts/aws/publish-app.sh`.

## Contrato con el backend

`openapi/openapi.yaml` es copia de `docs/api/openapi.yaml` del backend. Para actualizarla:

```sh
gh api repos/JustCarlos30/en-corto-backend/contents/docs/api/openapi.yaml \
  -H 'Accept: application/vnd.github.raw' > openapi/openapi.yaml
pnpm api:types     # regenera src/api/schema.d.ts
pnpm typecheck     # marca lo que cambió
```

## Estado y documentación

- Para agentes de código y quien se suma al repo: [`AGENTS.md`](AGENTS.md).
- No hay `docs/` propio: las decisiones de la API están en `docs/api/DECISIONS.md` del backend y la visión general en el repo padre.
- Todavía no se ha verificado un pago real con pey de punta a punta; esta web se ha probado con el simulador y con el backend en pruebas.
