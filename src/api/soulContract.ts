// Contrato de `/v1/soul` («el alma de tu equipo»), declarado a mano.
//
// TODO(api:types): el OpenAPI todavía no trae `/soul`, así que estos tipos no
// salen de `schema.d.ts`. Al regenerar (`pnpm api:types`) borra este archivo:
// en `types.ts` toma `Soul`/`SoulInput` de `components["schemas"]` y quita el
// `& SoulPaths` de `ApiPaths`.
import type { components } from "./schema";

export type Voice = "cercana" | "formal" | "directa";
export type Treatment = "tu" | "usted";

export interface SoulInput {
  /** Por omisión «cercana». */
  voice: Voice;
  /** Cómo le habla al paciente; por omisión «tu». */
  treatment: Treatment;
  /** Cómo se presenta el consultorio ante el paciente; máx. 160. */
  introduction: string;
  /** Reglas de trabajo, texto libre, una por línea; máx. 600. */
  rules: string;
}

/** `updatedAt: null` = nunca guardada (vienen los valores por omisión). */
export type Soul = SoulInput & { updatedAt: string | null };

type ErrorBody = components["schemas"]["Error"];
type Empty = {
  query?: never;
  header?: never;
  path?: never;
  cookie?: never;
};
type Json<T> = {
  headers: { [name: string]: unknown };
  content: { "application/json": T };
};

export interface SoulPaths {
  "/soul": {
    parameters: Empty;
    get: {
      parameters: Empty;
      requestBody?: never;
      responses: {
        200: Json<Soul>;
        401: Json<ErrorBody>;
        404: Json<ErrorBody>;
      };
    };
    put: {
      parameters: Empty;
      requestBody: { content: { "application/json": SoulInput } };
      responses: {
        200: Json<Soul>;
        400: Json<ErrorBody>;
        401: Json<ErrorBody>;
        404: Json<ErrorBody>;
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
