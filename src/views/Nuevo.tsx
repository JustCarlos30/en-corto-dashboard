// «Nuevo»: acciones de la operadora sin pasar por el chat. Cada formulario
// arma los pasos de POST /plans (que el servidor valida con el mismo
// `parseOperation` que el asistente) y lleva a Por aprobar. Aquí nunca
// se crea un cobro directo: el formulario propone, la operadora aprueba y el
// servidor verifica.

import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { errorMessage, unwrap } from "../api/client";
import type { Charge, Patient } from "../api/types";
import { useVocab } from "../app/business";
import { useApi } from "../app/context";
import { useResource } from "../app/useResource";
import { useMe } from "../auth/AuthProvider";
import { ChargePicker, PatientPicker } from "../components/pickers";
import { FormSkeleton, PicksSkeleton } from "../components/Skeleton";
import { ErrorState, PageHeader } from "../components/ui";
import { useEvents } from "../events/EventsProvider";
import { cap } from "../lib/business";
import { depositFor } from "../lib/deposit";
import {
  formatDateTime,
  formatMoney,
  parsePesos,
  pesosInput,
  shiftDay,
  todayMx,
} from "../lib/format";
import {
  AMOUNT_MAX_MINOR,
  ATTENDANCE_LABEL,
  type AttendanceValue,
  attendanceStep,
  CONCEPT_MAX,
  canMove,
  chargeStep,
  eventStep,
  hasSeparators,
  isFuture,
  MESSAGE_MAX,
  messageStep,
  moveStep,
  mxInstant,
  mxSlot,
  plusHour,
  remindStep,
  validDayTime,
} from "../lib/planSteps";

const KINDS = [
  { id: "cobrar", label: "Cobrar" },
  { id: "cita", label: "Nueva cita" },
  { id: "recordar", label: "Recordatorio" },
  { id: "asistencia", label: "Asistencia" },
  { id: "reagendar", label: "Reagendar" },
  { id: "mensaje", label: "Mensaje" },
] as const;

type Kind = (typeof KINDS)[number]["id"];

function parseKind(value: string | null): Kind {
  return KINDS.find((k) => k.id === value)?.id ?? "cobrar";
}

type Errors = Partial<Record<string, string>>;

/** Pone el foco en el primer campo con error (el orden lo da `order`). */
function focusFirst(base: string, errors: Errors, order: string[]) {
  const key = order.find((k) => errors[k]);
  if (key) document.getElementById(`${base}-${key}`)?.focus();
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  children: (props: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy,
      })}
      {hint && !error && (
        <small id={`${id}-hint`} className="hint tight">
          {hint}
        </small>
      )}
      {error && (
        <small id={`${id}-err`} className="error">
          {error}
        </small>
      )}
    </div>
  );
}

/** POST /plans y, si sale bien, a Por aprobar. */
function usePropose() {
  const api = useApi();
  const navigate = useNavigate();
  const { emit } = useEvents();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function propose(steps: string[]) {
    setBusy(true);
    setError(null);
    try {
      const plan = await unwrap(api.POST("/plans", { body: { steps } }));
      emit({ type: "local.plans" });
      navigate("/planes", { state: { nuevo: plan.id } });
    } catch (cause) {
      // El servidor escribe con *negritas* de chat; el motivo se muestra igual, sin los asteriscos.
      setError(errorMessage(cause).replace(/\*/g, ""));
      setBusy(false);
    }
  }
  return { propose, busy, error };
}

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}

/** El selector nativo sigue el idioma del navegador; aquí queda claro cuándo será. */
function WhenPreview({ day, time }: { day: string; time: string }) {
  if (!day || !time) return null;
  const text = formatDateTime(`${day}T${time}:00-06:00`);
  return (
    <p className="hint" aria-live="polite">
      Quedará para el {text} (hora de CDMX).
    </p>
  );
}

export function Nuevo() {
  const v = useVocab();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const kind = parseKind(params.get("tipo"));
  const pending = useResource(
    (signal) =>
      unwrap(
        api.GET("/plans", {
          params: { query: { status: "pending", limit: 20 } },
          signal,
        }),
      ),
    [api],
  );
  // Un plan nuevo solo reemplaza al último de la operadora, no a los pedidos
  // de pacientes (cada uno vive en su propio carril).
  const hasPending =
    pending.data?.items.some((p) => p.source !== "patient") ?? false;

  function pick(next: Kind) {
    const keep = new URLSearchParams();
    keep.set("tipo", next);
    setParams(keep, { replace: true });
  }

  return (
    <section aria-labelledby="t-nuevo">
      <PageHeader title="Nuevo" />
      <h2 id="t-nuevo" className="sr-only">
        Preparar una acción
      </h2>
      <p className="muted lead">
        Llena el formulario y te dejo un plan en Por aprobar. No sale nada hasta
        que lo apruebes.
      </p>
      <div className="tabs wrap" role="group" aria-label="Qué quieres hacer">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => pick(k.id)}
          >
            {k.label}
          </button>
        ))}
      </div>
      {hasPending && (
        <p className="notice" role="status">
          Ya tienes un plan tuyo por aprobar. Si preparas otro, reemplaza al
          anterior. Los pedidos de tus {v.clients} no se tocan.
        </p>
      )}
      {kind === "cobrar" || kind === "cita" ? (
        <ChargeForm key={kind} mode={kind} params={params} />
      ) : kind === "recordar" ? (
        <RemindForm params={params} />
      ) : kind === "asistencia" ? (
        <AttendanceForm params={params} />
      ) : kind === "reagendar" ? (
        <RescheduleForm params={params} />
      ) : (
        <MessageForm params={params} />
      )}
    </section>
  );
}

/** Paciente que llega en `?paciente=` (desde su ficha). */
function usePrefilledPatient(id: string | null) {
  const api = useApi();
  const [override, setOverride] = useState<Patient | null | undefined>(
    undefined,
  );
  const loaded = useResource<Patient | null>(
    (signal) =>
      id
        ? unwrap(
            api.GET("/patients/{id}", { params: { path: { id } }, signal }),
          )
        : Promise.resolve(null),
    [api, id],
  );
  const patient = override !== undefined ? override : (loaded.data ?? null);
  return {
    patient,
    setPatient: setOverride,
    loading: id !== null && loaded.loading,
  };
}

function ChargeForm({
  mode,
  params,
}: {
  mode: "cobrar" | "cita";
  params: URLSearchParams;
}) {
  const v = useVocab();
  const api = useApi();
  const me = useMe();
  const base = useId();
  const { propose, busy, error } = usePropose();
  const { patient, setPatient, loading } = usePrefilledPatient(
    params.get("paciente"),
  );
  const initial = (() => {
    const now = new Date();
    return mode === "cita"
      ? { day: shiftDay(todayMx(now), 1), time: "10:00" }
      : mxSlot(now);
  })();
  const price = me.profile?.priceMinor;
  const [amount, setAmount] = useState(price ? String(price / 100) : "");
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [concept, setConcept] = useState(() => cap(v.visit));
  // El anticipo de la cuenta (fijo, o su % de la consulta, al peso: D27).
  const [deposit, setDeposit] = useState(() => {
    const d = me.profile && price ? depositFor(price, me.profile) : 0;
    return d > 0 ? pesosInput(d) : "";
  });
  const [calendar, setCalendar] = useState(true);
  const [errors, setErrors] = useState<Errors>({});

  const connections = useResource(
    (signal) =>
      mode === "cita"
        ? unwrap(api.GET("/connections", { signal }))
        : Promise.resolve(null),
    [api, mode],
  );
  const hasCalendar =
    connections.data?.available === true &&
    connections.data.items.some((c) => c.state === "active");

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    const amountMinor = parsePesos(amount);
    const depositMinor = deposit.trim() ? parsePesos(deposit) : 0;
    if (!patient) next.patient = "Elige a quién se le cobra.";
    else if (!patient.consent)
      next.patient = `Ese ${v.client} no ha dado permiso de cobros.`;
    if (amountMinor === null || amountMinor <= 0)
      next.amount = "Escribe un importe, por ejemplo 550 o 550.50.";
    else if (amountMinor > AMOUNT_MAX_MINOR)
      next.amount = "El importe va hasta $100,000.";
    if (!validDayTime(day, time)) next.day = "Revisa el día y la hora.";
    else if (mode === "cita" && !isFuture(mxInstant(day, time)))
      next.day = "La cita tiene que ser en el futuro.";
    const text = concept.trim();
    if (!text) next.concept = "Escribe el concepto.";
    else if (text.length > CONCEPT_MAX)
      next.concept = `Máximo ${CONCEPT_MAX} letras.`;
    else if (hasSeparators(text))
      next.concept = "No uses «|» ni «;» en el concepto.";
    if (depositMinor === null) next.deposit = "Escribe un anticipo válido.";
    else if (
      amountMinor !== null &&
      depositMinor > 0 &&
      depositMinor >= amountMinor
    )
      next.deposit = "El anticipo debe ser menor que el importe.";
    setErrors(next);
    if (Object.keys(next).length > 0 || !patient || !amountMinor) {
      focusFirst(base, next, [
        "patient",
        "amount",
        "day",
        "concept",
        "deposit",
      ]);
      return;
    }
    const appointmentAt = mxInstant(day, time);
    const steps = [
      chargeStep({
        command: mode === "cita" ? "Cita" : "Cobrar",
        phone: patient.phone,
        amountMinor,
        appointmentAt,
        concept: text,
        ...(depositMinor ? { depositMinor } : {}),
      }),
    ];
    if (mode === "cita" && hasCalendar && calendar)
      steps.push(
        eventStep(
          `${text} · ${patient.alias}`,
          appointmentAt,
          plusHour(day, time),
        ),
      );
    void propose(steps);
  }

  if (loading) return <FormSkeleton label={`Cargando ${v.client}`} />;

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label={mode === "cita" ? "Nueva cita" : "Cobrar"}
    >
      <p className="muted small">
        {mode === "cita"
          ? `En En Corto cada cita lleva su cobro: al aprobar el plan, tu ${v.client} recibe el cobro de esta cita.`
          : `Al aprobar el plan, tu ${v.client} recibe el cobro por CoDi. Solo cuenta como pagado cuando el banco lo confirma.`}
      </p>
      <PatientPicker
        value={patient}
        onChange={setPatient}
        error={errors.patient}
        inputId={`${base}-patient`}
      />
      <div className="grid-2">
        <Field
          id={`${base}-amount`}
          label="Importe ($)"
          error={errors.amount}
          hint={
            price ? `Tu ${v.visit}: ${formatMoney(price)}` : "Pesos, sin signo"
          }
        >
          {(a11y) => (
            <input
              {...a11y}
              value={amount}
              inputMode="decimal"
              autoComplete="off"
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field id={`${base}-concept`} label="Concepto" error={errors.concept}>
          {(a11y) => (
            <input
              {...a11y}
              value={concept}
              maxLength={CONCEPT_MAX + 10}
              onChange={(e) => setConcept(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="grid-2">
        <Field id={`${base}-day`} label="Día de la cita" error={errors.day}>
          {(a11y) => (
            <input
              {...a11y}
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          )}
        </Field>
        <Field id={`${base}-time`} label="Hora (CDMX)">
          {(a11y) => (
            <input
              {...a11y}
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          )}
        </Field>
      </div>
      <WhenPreview day={day} time={time} />
      <Field
        id={`${base}-deposit`}
        label="Anticipo ($, opcional)"
        error={errors.deposit}
        hint="Si lo pones, se cobra primero ese anticipo."
      >
        {(a11y) => (
          <input
            {...a11y}
            value={deposit}
            inputMode="decimal"
            autoComplete="off"
            onChange={(e) => setDeposit(e.target.value)}
          />
        )}
      </Field>
      {mode === "cita" && hasCalendar && (
        <label className="check">
          <input
            type="checkbox"
            checked={calendar}
            onChange={(e) => setCalendar(e.target.checked)}
          />
          Agregarla a mi Google Calendar (1 hora)
        </label>
      )}
      <FormError message={error} />
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "Preparando…" : "Preparar plan"}
        </button>
      </div>
    </form>
  );
}

/** Citas de las últimas dos semanas y el próximo mes, para elegir una. */
function useRecentCharges(preselected: string | null) {
  const api = useApi();
  const list = useResource(
    async (signal) => {
      const today = todayMx();
      const page = await unwrap(
        api.GET("/charges", {
          params: {
            query: {
              from: shiftDay(today, -14),
              to: shiftDay(today, 30),
              limit: 100,
            },
          },
          signal,
        }),
      );
      const extra =
        preselected && !page.items.some((c) => c.id === preselected)
          ? await unwrap(
              api.GET("/charges/{id}", {
                params: { path: { id: preselected } },
                signal,
              }),
            ).catch(() => null)
          : null;
      return extra ? [extra, ...page.items] : page.items;
    },
    [api, preselected],
  );
  return list;
}

const UNPAID: Charge["status"][] = ["offered", "pending", "unknown"];

function RemindForm({ params }: { params: URLSearchParams }) {
  const v = useVocab();
  const base = useId();
  const { propose, busy, error } = usePropose();
  const preselected = params.get("cobro");
  const charges = useRecentCharges(preselected);
  const [chargeId, setChargeId] = useState(preselected ?? "");
  const initial = mxSlot(new Date(), 10);
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [errors, setErrors] = useState<Errors>({});
  const options = (charges.data ?? []).filter((c) => UNPAID.includes(c.status));

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!chargeId) next.item = "Elige la cita que quieres recordar.";
    if (!validDayTime(day, time)) next.day = "Revisa el día y la hora.";
    else if (!isFuture(mxInstant(day, time)))
      next.day = "La hora tiene que ser en el futuro.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirst(base, next, ["item", "day"]);
      return;
    }
    void propose([remindStep(chargeId, mxInstant(day, time))]);
  }

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label="Mandar recordatorio"
    >
      <p className="muted small">
        Le recuerda a tu {v.client} que falta su pago, a la hora que elijas.
        Solo sirve para citas que todavía no se pagan.
      </p>
      {charges.loading ? (
        <PicksSkeleton label="Cargando citas" />
      ) : charges.error && !charges.data ? (
        <ErrorState error={charges.error} onRetry={charges.reload} />
      ) : (
        <ChargePicker
          charges={options}
          value={chargeId}
          onChange={setChargeId}
          error={errors.item}
          selectId={`${base}-item`}
          empty="No hay citas sin pagar para recordar."
        />
      )}
      <div className="grid-2">
        <Field id={`${base}-day`} label="Día" error={errors.day}>
          {(a11y) => (
            <input
              {...a11y}
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          )}
        </Field>
        <Field id={`${base}-time`} label="Hora (CDMX)">
          {(a11y) => (
            <input
              {...a11y}
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          )}
        </Field>
      </div>
      <WhenPreview day={day} time={time} />
      <FormError message={error} />
      <div className="row">
        <button
          className="btn primary"
          type="submit"
          disabled={busy || options.length === 0}
        >
          {busy ? "Preparando…" : "Preparar plan"}
        </button>
      </div>
    </form>
  );
}

function AttendanceForm({ params }: { params: URLSearchParams }) {
  const v = useVocab();
  const base = useId();
  const { propose, busy, error } = usePropose();
  const preselected = params.get("cobro");
  const charges = useRecentCharges(preselected);
  const [chargeId, setChargeId] = useState(preselected ?? "");
  const [value, setValue] = useState<AttendanceValue | "">("");
  const [errors, setErrors] = useState<Errors>({});
  const options = (charges.data ?? []).filter(
    (c) => c.attendance === "scheduled" || c.id === preselected,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!chargeId) next.item = "Elige la cita.";
    if (!value) next.value = "Elige qué pasó.";
    setErrors(next);
    if (Object.keys(next).length > 0 || !value) {
      focusFirst(base, next, ["item", "value"]);
      return;
    }
    void propose([attendanceStep(chargeId, value)]);
  }

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label="Marcar asistencia"
    >
      <p className="muted small">
        Anota si tu {v.client} llegó. Esto no cobra ni le escribe.
      </p>
      {charges.loading ? (
        <PicksSkeleton label="Cargando citas" />
      ) : charges.error && !charges.data ? (
        <ErrorState error={charges.error} onRetry={charges.reload} />
      ) : (
        <ChargePicker
          charges={options}
          value={chargeId}
          onChange={setChargeId}
          error={errors.item}
          selectId={`${base}-item`}
          empty="No hay citas pendientes de marcar."
        />
      )}
      <fieldset className="field">
        <legend>¿Qué pasó?</legend>
        <div className="choices">
          {(Object.keys(ATTENDANCE_LABEL) as AttendanceValue[]).map((v) => (
            <label key={v} className="check">
              <input
                id={v === "asistio" ? `${base}-value` : undefined}
                type="radio"
                name={`${base}-attendance`}
                checked={value === v}
                onChange={() => setValue(v)}
              />
              {ATTENDANCE_LABEL[v]}
            </label>
          ))}
        </div>
        {errors.value && <small className="error">{errors.value}</small>}
      </fieldset>
      <FormError message={error} />
      <div className="row">
        <button
          className="btn primary"
          type="submit"
          disabled={busy || options.length === 0}
        >
          {busy ? "Preparando…" : "Preparar plan"}
        </button>
      </div>
    </form>
  );
}

/** Reagendar: `Mover <cita> | <fecha nueva>`; la operadora aprueba en Por aprobar. */
function RescheduleForm({ params }: { params: URLSearchParams }) {
  const v = useVocab();
  const base = useId();
  const { propose, busy, error } = usePropose();
  const preselected = params.get("cobro");
  const charges = useRecentCharges(preselected);
  const [chargeId, setChargeId] = useState(preselected ?? "");
  const initial = mxSlot(new Date(), 24 * 60);
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [errors, setErrors] = useState<Errors>({});
  const options = (charges.data ?? []).filter(canMove);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    const charge = options.find((c) => c.id === chargeId);
    if (!charge) next.item = "Elige la cita que quieres mover.";
    if (!validDayTime(day, time)) next.day = "Revisa el día y la hora.";
    else if (!isFuture(mxInstant(day, time)))
      next.day = "La fecha nueva tiene que ser en el futuro.";
    else if (
      charge &&
      Date.parse(mxInstant(day, time)) === Date.parse(charge.appointmentAt)
    )
      next.day = "Esa cita ya está en esa fecha y hora.";
    setErrors(next);
    if (Object.keys(next).length > 0 || !charge) {
      focusFirst(base, next, ["item", "day"]);
      return;
    }
    void propose([moveStep(charge.id, mxInstant(day, time))]);
  }

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label="Reagendar"
    >
      <p className="muted small">
        Cambia solo la fecha y la hora de la cita. El cobro no se toca: si ya
        pagó, sigue pagado. Si tu {v.client} te escribió en las últimas 24
        horas, se le avisa por WhatsApp; si no, tendrás que avisarle tú.
      </p>
      {charges.loading ? (
        <PicksSkeleton label="Cargando citas" />
      ) : charges.error && !charges.data ? (
        <ErrorState error={charges.error} onRetry={charges.reload} />
      ) : (
        <ChargePicker
          charges={options}
          value={chargeId}
          onChange={setChargeId}
          error={errors.item}
          selectId={`${base}-item`}
          empty="No hay citas que se puedan mover."
        />
      )}
      <div className="grid-2">
        <Field id={`${base}-day`} label="Nuevo día" error={errors.day}>
          {(a11y) => (
            <input
              {...a11y}
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          )}
        </Field>
        <Field id={`${base}-time`} label="Nueva hora (CDMX)">
          {(a11y) => (
            <input
              {...a11y}
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          )}
        </Field>
      </div>
      <WhenPreview day={day} time={time} />
      <FormError message={error} />
      <div className="row">
        <button
          className="btn primary"
          type="submit"
          disabled={busy || options.length === 0}
        >
          {busy ? "Preparando…" : "Preparar plan"}
        </button>
      </div>
    </form>
  );
}

/** Mensaje a un paciente: `Mensaje <teléfono> | <texto>`. */
function MessageForm({ params }: { params: URLSearchParams }) {
  const v = useVocab();
  const base = useId();
  const { propose, busy, error } = usePropose();
  const { patient, setPatient, loading } = usePrefilledPatient(
    params.get("paciente"),
  );
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    const clean = text.replace(/\s+/g, " ").trim();
    if (!patient) next.patient = "Elige a quién se lo mandas.";
    else if (!patient.consent)
      next.patient = `Ese ${v.client} no ha dado permiso para escribirle.`;
    if (!clean) next.text = "Escribe el mensaje.";
    else if (clean.length > MESSAGE_MAX)
      next.text = `Máximo ${MESSAGE_MAX} letras.`;
    else if (hasSeparators(clean))
      next.text = "No uses «|» ni «;» en el mensaje.";
    setErrors(next);
    if (Object.keys(next).length > 0 || !patient) {
      focusFirst(base, next, ["patient", "text"]);
      return;
    }
    void propose([messageStep(patient.phone, clean)]);
  }

  if (loading) return <FormSkeleton label={`Cargando ${v.client}`} />;

  return (
    <form
      className="card form"
      onSubmit={submit}
      noValidate
      aria-label={`Mensaje a un ${v.client}`}
    >
      <p className="notice">
        Solo se le puede escribir si tu {v.client} te escribió en las últimas 24
        horas. Si no, el plan no se prepara y te digo por qué.
      </p>
      <PatientPicker
        value={patient}
        onChange={setPatient}
        error={errors.patient}
        inputId={`${base}-patient`}
      />
      <Field
        id={`${base}-text`}
        label="Mensaje"
        error={errors.text}
        hint={`${text.replace(/\s+/g, " ").trim().length} de ${MESSAGE_MAX}. Sale tal cual, sin plantilla.`}
      >
        {(a11y) => (
          <textarea
            {...a11y}
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
      <FormError message={error} />
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "Preparando…" : "Preparar plan"}
        </button>
      </div>
    </form>
  );
}
