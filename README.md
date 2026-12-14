# En Corto · dashboard

Dashboard web (Vite + React + TypeScript) de En Corto: cobra tus consultas por WhatsApp con CoDi y te avisa «¡Ya cayó!» cuando el banco confirma.

Parte del monorepo [en-corto](https://github.com/JustCarlos30/en-corto) (submodule `dashboard/`). Es un cliente de la API HTTP de [en-corto-backend](https://github.com/JustCarlos30/en-corto-backend): no contiene lógica de negocio. Las reglas («solo el banco confirma un pago», «nada se envía sin el sí del operador») viven en el backend.

```sh
pnpm install
pnpm setup:tools   # gitleaks en .tools/bin (lo usa el hook pre-commit)
cp .env.example .env   # VITE_API_URL apunta al backend
pnpm dev           # http://localhost:5173
pnpm check         # lint + typecheck + build
```

El cliente de la API se generará desde el `openapi.json` del backend; ver [`src/api/README.md`](src/api/README.md).
