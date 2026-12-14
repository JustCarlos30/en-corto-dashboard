# src/api

Cliente de la API HTTP (JSON) de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend).

**Pendiente:** el contrato OpenAPI (`openapi.json`) todavía no existe en el backend. Cuando exista, el cliente y los tipos se generarán desde ahí (por ejemplo con [openapi-typescript](https://openapi-ts.dev/)) en lugar de escribirse a mano:

```sh
pnpm dlx openapi-typescript "$VITE_API_URL/openapi.json" -o src/api/schema.d.ts
```

- La URL base sale de `VITE_API_URL` (ver `.env.example` y `config.ts`).
- Este cliente no contiene lógica de negocio: reglas como «solo el banco confirma un pago» o «nada se envía sin el sí del operador» viven en el backend. Aquí solo se piden datos y se muestran.
