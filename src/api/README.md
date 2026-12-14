# src/api

Cliente de la API v1 de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend).

- `schema.d.ts`: tipos generados desde `openapi/openapi.yaml` (`pnpm api:types`). No se edita a mano.
- `types.ts`: alias legibles de los esquemas.
- `client.ts`: cliente tipado con `openapi-fetch` y `unwrap()`, que devuelve `data` o lanza `ApiError` con el `message` del backend.
- `authFetch.ts`: fetch con sesión (bearer con refresh y rotación, o cookie del panel).
- `tokens.ts`: dónde viven los tokens y por qué (compromiso XSS documentado).
- `sse.ts`: cliente SSE sobre `fetch` (bearer en cabecera, `Last-Event-ID`, reconexión con espera exponencial, `reset`).
- `mock/`: simulador del contrato para trabajar sin backend (`VITE_API_MOCK=1`).

Este cliente no contiene lógica de negocio: reglas como «solo el banco confirma un pago» o «nada se envía sin el sí del operador» viven en el backend.
