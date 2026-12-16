# AGENTS.md · en-corto-dashboard

Guía para agentes de código y para quien se suma al repo. El producto, los diagramas de arquitectura y el estado general están en el repo padre: [JustCarlos30/en-corto](https://github.com/JustCarlos30/en-corto) (`README`, `AGENTS.md`, `docs/`). Aquí solo está lo que pasa dentro de este repo.

## Qué es este repo

La web de la profesional (Vite + React 19 + TypeScript estricto), servida en `/app/` del mismo origen que el api. Es un cliente de la API v1 de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend): **no contiene lógica de negocio**, solo muestra lo que el backend decide. Trae un simulador del contrato (`src/api/mock/`) para trabajar sin backend.

**En Corto** es una nueva forma de cobrar con CoDi: le cobra a toda la agenda de una profesional independiente en México (terapeutas, dentistas, nutriólogas…), cita por cita, y el pago aparta la cita. Ella pide y aprueba desde la app o la web; un equipo de agentes arma cada cobro y nada que toque a un paciente o a un cobro se ejecuta sin su «sí». Sus pacientes no instalan nada: reciben su cita por WhatsApp y pagan con CoDi desde la app de su banco; el dinero va directo a la cuenta de ella. Solo cuando el banco confirma el pago, a ella le llega «¡Ya cayó!».

## Regla de oro

El modelo o un formulario **propone** → la profesional **aprueba** → el worker **ejecuta** → el servidor **verifica**. Un pago solo cuenta con el webhook firmado del proveedor (pey) **y** una consulta al proveedor que diga `PAID` con id, monto y tipo iguales. El api nunca escribe cobros. Esta web es la parte de «propone» y «aprueba»: nunca ejecuta ni verifica.

## Invariantes de este repo (y qué los hace cumplir)

| Invariante | Dónde vive y qué la comprueba |
| --- | --- |
| Los formularios de «Nuevo» solo proponen: arman pasos de `POST /plans`, llevan a «Por aprobar» y el cobro se crea recién al aprobar. Nunca crean un cobro directo. | `src/views/Nuevo.tsx`, `src/lib/planSteps.ts`; prueba «propone el cobro, lleva a Por aprobar y recién al aprobar se crea» en `src/views/Nuevo.test.tsx`. |
| «¡Ya cayó!» solo aparece con un pago que el banco confirmó (`verified` o el evento `payment.verified`), firmado por El Banco. | `src/events/YaCayo.tsx` (solo reacciona a `payment.verified` con `verifiedAt`); `src/events/YaCayo.test.tsx`. |
| Un paciente sin permiso de cobros no se puede elegir para cobrar; los motivos de rechazo del servidor se muestran tal cual. | `src/views/Nuevo.test.tsx`; el simulador copia los 422 del servidor en `src/api/mock/server.ts`. |
| Teléfonos de pacientes y CLABE se muestran como los entrega la API (`•••• 1234`); la CLABE nueva se valida con su dígito verificador. | `src/lib/clabe.ts` y `clabe.test.ts`. |
| Cada destino de la navegación existe como ruta; el equipo y sus nombres son los mismos que en la app móvil. | `src/lib/navigation.test.ts`, `src/lib/agents.test.ts`, `src/lib/team.test.ts`. |
| La sesión es por Google (o, solo si el servidor lo ofrece en `GET /auth/methods`, correo y contraseña de prueba): el access token vive en memoria y el refresh rota en cada uso. | `src/auth/Login.test.tsx`, `src/auth/LoginCorreo.test.tsx`, `src/auth/google.test.ts`, `src/api/authFetch.test.ts`. |
| Quien abre `/app/` en `api.en-corto.com` sin sesión, sin venir de la landing (`?entrar=1`, referrer de en-corto.com o la marca `ec.vio-landing` en localStorage) y sin estar a media entrada (`#login=…`, `#conexion=…`, `code`, `state`, `error`) va a https://en-corto.com/. Entrar o cerrar sesión guarda la marca; en local y en pruebas nunca rebota. | `src/auth/landingGate.ts` (lo llama `src/main.tsx` antes de pintar); `src/auth/landingGate.test.ts`, `src/auth/AuthProvider.test.tsx`. |
| «Cita sin confirmar» (D30): el aviso `appointment_unconfirmed` abre el cobro y sus atajos («Recuérdale», «Liberar el espacio», «Dejarla así») solo dejan en el chat el borrador `recuérdale` / `libera el espacio` / `déjala así` (frases que el servidor entiende tal cual; nunca se mandan solos); el ajuste `unconfirmedAlertHours` (0–3, ausente = 0) es optimista con vuelta atrás y muestra el 422 del servidor. | `src/lib/alerts.ts`, `src/lib/unconfirmed.ts`, `src/views/Ajustes.test.tsx`, `src/views/Avisos.test.tsx`. |
| El simulador respeta el contrato (aprobar, rechazar y cancelar publican los mismos eventos; cancelar con worker lento responde 202). | `src/api/mock/server.test.ts`. |

## Dónde mirar primero

| Si la tarea es… | Empieza en |
| --- | --- |
| Una pantalla | `src/views/<Pantalla>.tsx` (y su `.test.tsx`); las rutas están en `src/App.tsx`. |
| Qué aparece en el riel y en «Más» | `src/lib/navigation.ts`. |
| Cómo se arma el Feed, Finanzas o «lo que ha hecho tu equipo» | `src/lib/feed.ts`, `finance.ts`, `team.ts` (lógica pura con pruebas). |
| Esperar al worker (cancelar responde 202, un plan aprobado sigue `pending`) | `src/lib/settle.ts`: espera el evento y sondea de respaldo. |
| Hablar con la API | `src/api/client.ts` (`unwrap()`), `authFetch.ts`, `sse.ts`; tipos en `src/api/types.ts`. |
| Entrar con Google, alta o refresh | `src/auth/`, `src/api/tokens.ts`. |
| Trabajar sin backend | `src/api/mock/` (`server.ts`, `seed.ts`). |
| Cambió el contrato del backend | `openapi/openapi.yaml` → `pnpm api:types`. |

## Comandos

```sh
pnpm install --frozen-lockfile        # dentro del checkout del repo padre: añade --ignore-workspace
pnpm setup:tools                      # gitleaks en .tools/bin; sin él el hook pre-commit falla
pnpm dev                              # http://localhost:5173/app/ (simulador si no hay VITE_API_URL)
VITE_API_MOCK=1 pnpm dev              # simulador aunque haya VITE_API_URL
VITE_API_MOCK_DELAY_MS=1500 pnpm dev  # simulador lento, para ver los esqueletos de carga
pnpm check                            # lint + typecheck + pruebas + build (lo que corren pr.yml y release.yml)
pnpm lint | pnpm typecheck | pnpm test | pnpm build
pnpm api:types                        # regenera src/api/schema.d.ts
```

## Cómo se trabaja

- Nunca se commitea a `main`. Todo entra por PR desde una rama `feature|fix|chore|docs|refactor|test|ci|perf|build|hotfix/…` (`promotion.yml` rechaza cualquier otro prefijo).
- Commits convencionales en español con el asunto en minúsculas. commitlint **rechaza** cualquier trailer `Co-Authored-By` (hook local y CI); no lo agregues.
- Repo público: sin secretos, teléfonos, correos ni datos reales, tampoco en el simulador, las pruebas o los ejemplos (los del simulador son inventados). Gitleaks corre en el hook y en el CI.
- Las dependencias se fijan exactas (`save-exact` en `.npmrc`); `engine-strict` exige Node 22.

## Vocabulario

Dilo como lo ve la profesional: «Por aprobar» (no «Planes»; la ruta sigue siendo `/planes` por el contrato), «equipo» (no «asistente»), «¡Ya cayó!», «Van X de N», «Sin cobros todavía». El equipo: En Corto (la nube), La Agenda, El Recordatorio, Memoria, Quién es quién y El Banco (no es IA: solo cuenta lo que el banco confirma). Superficies: Chat, Feed, Finanzas, Conectores, Apariencia y «Creación de contenido (próximamente)».

Las palabras siguen al giro del negocio, igual que en la app (`src/lib/business.ts`, copia del de la app): consultorio → «paciente», «consulta», «tu consultorio»; clases → «alumno», «clase»; a domicilio → «servicio»; sin giro conocido, las neutras («cliente», «cita», «tu negocio»). El giro se pregunta en el alta, viaja en `specialty` del perfil (la API no tiene otro campo) y se guarda en el navegador (`en-corto.giro`). En pantallas usa `useVocab()` (`src/app/business.ts`); no escribas «paciente» ni «consultorio» a mano. Lo que no tiene giro a la mano (entrar, errores del sistema) va en neutro.

## Lo retirado: no se reintroduce

- El código por WhatsApp y la entrada por teléfono: solo se entra con Google.
- El flujo de la profesional por WhatsApp (WhatsApp es solo para el paciente) y el panel viejo.
- Las sesiones por cookie. Queda un resto en `src/api/cookieSession.ts` y en `AuthProvider.tsx` (modo `cookie`); el backend las retira en su PR #30. No lo extiendas; bórralo cuando #30 esté en `main`.

## Trampas conocidas

- **Release al mergear.** Un merge a `main` que toque algo más que `.md` publica la web en producción (`release.yml`). Un cambio de docs no dispara nada.
- **`openapi/openapi.yaml` es una copia** del contrato del backend (`docs/api/openapi.yaml`). No la edites a mano: cópiala (comando en el README) y corre `pnpm api:types`. `src/api/schema.d.ts` es generado: no se edita.
- **`base: "/app/"`.** Vite construye con base `/app/` y el router cuelga de `/app`; una ruta o un asset con ruta absoluta se rompe en producción aunque funcione en local.
- **Las pruebas no dependen del reloj.** La lógica pura recibe `today` (`src/lib/format.ts`, `todayMx`) en lugar de leer la hora; sigue ese patrón. El simulador usa temporizadores reales (cada 12 s confirma un pago): en pruebas usa la opción `workerMs` y espera eventos, no tiempo.
- **Instalación.** `engine-strict` falla con otra versión de Node; en un submódulo del padre, `--ignore-workspace`.
- **El copy es producto.** Cambiar un texto («Por aprobar», «¡Ya cayó!») sin cambiar el de la app móvil y la landing rompe la coherencia; ver el vocabulario.
