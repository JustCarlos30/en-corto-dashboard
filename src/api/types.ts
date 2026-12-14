// Alias legibles de los esquemas del contrato (generados en schema.d.ts).
import type { components, paths } from "./schema";

type S = components["schemas"];

export type ApiPaths = paths;
export type ApiErrorBody = S["Error"];
export type ErrorCode = S["Error"]["error"]["code"];
export type TokenPair = S["TokenPair"];
export type Scope = TokenPair["scope"];
export type Session = S["Session"];
export type SignupInput = S["SignupInput"];
export type SignupDraft = S["SignupDraft"];
export type Me = S["Me"];
export type BankStatus = NonNullable<Me["bank"]>["status"];
export type PushData = S["PushData"];
export type PaymentStatus = S["PaymentStatus"];
export type Charge = S["Charge"];
export type Payment = S["Payment"];
export type PlanStep = S["PlanStep"];
export type Plan = S["Plan"];
export type PlanResult = S["PlanResult"];
export type ChatMessage = S["ChatMessage"];
export type Patient = S["Patient"];
export type PatientInput = S["PatientInput"];
export type PatientDetail =
  paths["/patients/{id}"]["get"]["responses"]["200"]["content"]["application/json"];
export type MemoryFact = S["MemoryFact"];
export type Connection = S["Connection"];
export type NotificationPreferences = S["NotificationPreferences"];
export type AppEvent = S["AppEvent"];
export type AppEventType = AppEvent["type"];
export type MeUpdate = NonNullable<
  paths["/me"]["patch"]["requestBody"]
>["content"]["application/json"];

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
