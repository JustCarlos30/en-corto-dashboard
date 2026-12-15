// Alias legibles de los esquemas del contrato (generados en schema.d.ts).
import type { components, paths } from "./schema";

type S = components["schemas"];

export type ApiPaths = paths;
export type ErrorCode = S["Error"]["error"]["code"];
export type Soul = S["Soul"];
export type SoulInput = S["SoulInput"];
export type Voice = SoulInput["voice"];
export type Treatment = SoulInput["treatment"];
export type TokenPair = S["TokenPair"];
export type Scope = TokenPair["scope"];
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
export type ChatMessage = S["ChatMessage"];
export type Patient = S["Patient"];
export type MemoryFact = S["MemoryFact"];
export type Connection = S["Connection"];
export type NotificationPreferences = S["NotificationPreferences"];
export type AppEvent = S["AppEvent"];
export type AppEventType = AppEvent["type"];
export type MeUpdate = NonNullable<
  paths["/me"]["patch"]["requestBody"]
>["content"]["application/json"];
