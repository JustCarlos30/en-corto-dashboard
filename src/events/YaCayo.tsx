// «¡Ya cayó!» mientras el dashboard está abierto: un aviso claro y cerrable con
// el paciente, el importe y cómo va el día. Lo firma El Banco porque solo sale
// cuando el banco confirma (payment.verified).
import { useEffect, useRef, useState } from "react";
import { unwrap } from "../api/client";
import { useApi } from "../app/context";
import { AgentAvatar, AgentTag } from "../components/AgentAvatar";
import { AGENT_FOR_PAYMENT } from "../lib/agents";
import { daySummary } from "../lib/day";
import { formatMoney, todayMx } from "../lib/format";
import { useEvents } from "./EventsProvider";

interface Notice {
  key: string;
  alias: string;
  amountMinor: number;
  /** «Van X de Y» del día de la cita; null si no se pudo leer. */
  tally: { paid: number; total: number; confirmedMinor: number } | null;
}

const KEPT = 3;
const VISIBLE_MS = 15_000;

export function YaCayo() {
  const api = useApi();
  const { subscribe } = useEvents();
  const [notices, setNotices] = useState<Notice[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const live = timers.current;
    const unsubscribe = subscribe((signal) => {
      if (signal.type !== "payment.verified" || !("verifiedAt" in signal.data))
        return;
      const { chargeId, alias, amountMinor } = signal.data;
      const key = signal.id;
      const show = (tally: Notice["tally"]) => {
        setNotices((list) =>
          list.some((n) => n.key === key)
            ? list
            : [{ key, alias, amountMinor, tally }, ...list].slice(0, KEPT),
        );
        const timer = setTimeout(() => {
          live.delete(timer);
          setNotices((list) => list.filter((n) => n.key !== key));
        }, VISIBLE_MS);
        live.add(timer);
      };
      // El día de la cita decide el «Van X de Y»; si falla, el aviso sale igual.
      void (async () => {
        try {
          const charge = await unwrap(
            api.GET("/charges/{id}", { params: { path: { id: chargeId } } }),
          );
          const day = todayMx(new Date(charge.appointmentAt));
          const agenda = await unwrap(
            api.GET("/agenda", { params: { query: { day } } }),
          );
          const { paid, total, confirmedMinor } = daySummary(agenda.items);
          show({ paid, total, confirmedMinor });
        } catch {
          show(null);
        }
      })();
    });
    return () => {
      unsubscribe();
      for (const timer of live) clearTimeout(timer);
      live.clear();
    };
  }, [api, subscribe]);

  if (notices.length === 0) return null;
  return (
    <div className="ya-cayo-stack" role="status" aria-live="polite">
      {notices.map((n) => (
        <section key={n.key} className="ya-cayo" aria-label="¡Ya cayó!">
          <AgentAvatar
            agent={AGENT_FOR_PAYMENT}
            size={44}
            face="yacayo"
            palette="sol"
          />
          <div className="ya-cayo-body">
            <p className="ya-cayo-title">
              ¡Ya cayó!{" "}
              <span className="ya-cayo-by">
                <span className="sr-only">Lo confirmó </span>
                <AgentTag agent={AGENT_FOR_PAYMENT} />
              </span>
            </p>
            <p>
              {n.alias} pagó {formatMoney(n.amountMinor)} y su cita quedó
              apartada.
            </p>
            {n.tally && (
              <p className="ya-cayo-tally">
                Van {n.tally.paid} de {n.tally.total}:{" "}
                {formatMoney(n.tally.confirmedMinor)} confirmados.
              </p>
            )}
          </div>
          <button
            className="btn ghost small"
            type="button"
            aria-label={`Cerrar aviso de ${n.alias}`}
            onClick={() =>
              setNotices((list) => list.filter((x) => x.key !== n.key))
            }
          >
            Cerrar
          </button>
        </section>
      ))}
    </div>
  );
}
