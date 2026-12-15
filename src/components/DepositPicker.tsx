// El anticipo en tres opciones: «No, que paguen todo», «Un porcentaje» (20,
// 30, 50 % u otro de 1 a 90) y «Una cantidad fija» (menor que el precio).
// Abajo, lo que verá su paciente en WhatsApp con el precio que ya escribió.
// Lo usan el alta (grande, un paso) y el perfil en Ajustes (compacto). La
// lógica vive en lib/deposit.ts (la misma de la app móvil).
import { useId, useState } from "react";
import {
  DEPOSIT_COPY,
  type DepositChoice,
  type DepositMode,
  depositExample,
  depositFor,
  depositValues,
  PERCENT_CHIPS,
  pickMode,
} from "../lib/deposit";
import { formatMoney } from "../lib/format";

const MODES: readonly DepositMode[] = ["none", "percent", "fixed"];

const isChip = (percent: string) =>
  PERCENT_CHIPS.some((c) => String(c) === percent);

export function DepositPicker({
  value,
  onChange,
  priceMinor,
  client = "paciente",
  visit = "consulta",
  error,
  big = false,
  legend,
}: {
  value: DepositChoice;
  onChange: (next: DepositChoice) => void;
  /** El precio ya válido, para el ejemplo y el tope del fijo. */
  priceMinor: number | null;
  client?: string;
  visit?: string;
  error?: string | null;
  /** Tamaño del alta (un paso por pantalla). */
  big?: boolean;
  /** Nombre del grupo para lectores de pantalla (el alta usa su título). */
  legend?: string;
}) {
  const id = useId();
  const [otherOpen, setOtherOpen] = useState(false);
  // «Otro» abierto, o un porcentaje guardado que no es atajo.
  const custom =
    otherOpen ||
    (value.mode === "percent" &&
      value.percent !== "" &&
      !isChip(value.percent));
  const detail: Record<DepositMode, string> = {
    none: `Se cobra el total de cada ${visit}.`,
    percent: `Una parte de cada ${visit}.`,
    fixed: `La misma cantidad en cada ${visit}.`,
  };
  const errorId = `${id}-error`;

  function pick(mode: DepositMode) {
    if (mode !== "percent") setOtherOpen(false);
    onChange(pickMode(value, mode));
  }

  const errorLine = error ? (
    <p id={errorId} className="error" role="alert">
      {error}
    </p>
  ) : null;

  return (
    <fieldset className={`deposit${big ? " big" : ""}`}>
      <legend className="sr-only">{legend ?? "Anticipo"}</legend>
      {MODES.map((mode) => {
        const on = value.mode === mode;
        return (
          <div key={mode} className={`deposit-option${on ? " on" : ""}`}>
            <label className="deposit-head">
              <input
                className="deposit-radio"
                type="radio"
                name={`${id}-mode`}
                checked={on}
                onChange={() => pick(mode)}
                aria-describedby={`${id}-${mode}`}
              />
              <span className="deposit-text">
                <span className="deposit-label">{DEPOSIT_COPY[mode]}</span>
                <span id={`${id}-${mode}`} className="deposit-detail">
                  {detail[mode]}
                </span>
              </span>
            </label>

            {on && mode === "percent" && (
              <div className="deposit-more">
                <div
                  className="deposit-chips"
                  role="radiogroup"
                  aria-label="Porcentaje del anticipo"
                >
                  {PERCENT_CHIPS.map((c) => {
                    const sel = !custom && value.percent === String(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={sel}
                        className="chip"
                        onClick={() => {
                          setOtherOpen(false);
                          onChange({ ...value, percent: String(c) });
                        }}
                      >
                        {c} %
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={custom}
                    className="chip"
                    onClick={() => {
                      setOtherOpen(true);
                      onChange({
                        ...value,
                        percent: isChip(value.percent) ? "" : value.percent,
                      });
                    }}
                  >
                    {DEPOSIT_COPY.other}
                  </button>
                </div>
                {custom && (
                  <label className="deposit-box">
                    <span className="sr-only">Porcentaje del anticipo</span>
                    <input
                      className="deposit-input"
                      value={value.percent}
                      inputMode="numeric"
                      placeholder="De 1 a 90"
                      maxLength={2}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? errorId : undefined}
                      onChange={(e) =>
                        onChange({
                          ...value,
                          percent: e.target.value
                            .replace(/\D/g, "")
                            .slice(0, 2),
                        })
                      }
                    />
                    <span aria-hidden="true">%</span>
                  </label>
                )}
                {errorLine}
              </div>
            )}

            {on && mode === "fixed" && (
              <div className="deposit-more">
                <label className="deposit-box">
                  <span aria-hidden="true">$</span>
                  <span className="sr-only">Anticipo en pesos</span>
                  <input
                    className="deposit-input"
                    value={value.fixed}
                    inputMode="decimal"
                    placeholder={
                      priceMinor !== null
                        ? `Menos de ${formatMoney(priceMinor)}`
                        : "Pesos"
                    }
                    maxLength={9}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        fixed: e.target.value.replace(/[^\d.,]/g, ""),
                      })
                    }
                  />
                  <span aria-hidden="true">MXN</span>
                </label>
                {errorLine}
              </div>
            )}
          </div>
        );
      })}

      {value.mode !== "percent" && value.mode !== "fixed" && errorLine}

      <Preview value={value} priceMinor={priceMinor} client={client} />
    </fieldset>
  );
}

/** Lo que verá su paciente: los botones de pago del mensaje de WhatsApp. */
function Preview({
  value,
  priceMinor,
  client,
}: {
  value: DepositChoice;
  priceMinor: number | null;
  client: string;
}) {
  const text = depositExample(value, priceMinor, client);
  if (!text || priceMinor === null) return null;
  const d = depositFor(priceMinor, depositValues(value));
  return (
    <div className="deposit-preview" aria-live="polite">
      <p className="sr-only">{text}</p>
      <p className="deposit-preview-label" aria-hidden="true">
        {d > 0 ? `Tu ${client} verá:` : `Tu ${client} verá solo el total:`}
      </p>
      <div className="deposit-pills" aria-hidden="true">
        {d > 0 && (
          <span className="deposit-pill is-main">
            Anticipo {formatMoney(d)}
          </span>
        )}
        <span className={`deposit-pill${d > 0 ? "" : " is-main"}`}>
          Total {formatMoney(priceMinor)}
        </span>
      </div>
    </div>
  );
}
