// Datos de demo del simulador: los mismos de la landing (12 citas de $550,
// Ana paga, Luis manda captura y sigue pendiente).
import { formatDate, shiftDay, todayMx } from "../../lib/format";
import type {
  Charge,
  ChatMessage,
  Connection,
  Me,
  MemoryFact,
  NotificationPreferences,
  Patient,
  PaymentStatus,
  Plan,
} from "../types";

export const DEMO_PHONE = "5512345678";
export const DEMO_CODE = "123456";
export const PRICE = 55_000;

const at = (day: string, hhmm: string) => `${day}T${hhmm}:00-06:00`;

interface SeedPatient {
  alias: string;
  phone: string;
  time: string;
  status: PaymentStatus;
}

const TODAY: SeedPatient[] = [
  {
    alias: "Ana López",
    phone: "5598765432",
    time: "09:00",
    status: "verified",
  },
  {
    alias: "Marta Ruiz",
    phone: "5523456781",
    time: "09:40",
    status: "verified",
  },
  {
    alias: "Jorge Salinas",
    phone: "5534567812",
    time: "10:20",
    status: "verified",
  },
  {
    alias: "Sofía Herrera",
    phone: "5545678123",
    time: "11:00",
    status: "verified",
  },
  {
    alias: "Daniel Ortega",
    phone: "5556781234",
    time: "11:40",
    status: "verified",
  },
  {
    alias: "Paola Medina",
    phone: "5567812345",
    time: "12:20",
    status: "verified",
  },
  { alias: "Luis Peña", phone: "3481332885", time: "13:00", status: "pending" },
  {
    alias: "Carmen Vidal",
    phone: "5578123456",
    time: "13:40",
    status: "verified",
  },
  {
    alias: "Ricardo Ibarra",
    phone: "5581234567",
    time: "16:00",
    status: "pending",
  },
  {
    alias: "Fernanda Cruz",
    phone: "5512345670",
    time: "16:40",
    status: "pending",
  },
  {
    alias: "Héctor Rangel",
    phone: "5523456701",
    time: "17:20",
    status: "pending",
  },
  {
    alias: "Valeria Soto",
    phone: "5534567012",
    time: "18:00",
    status: "pending",
  },
];

/** La operadora de la demo siempre tiene perfil y cuenta (no es la fija de la plataforma). */
export type DemoMe = Me & {
  profile: NonNullable<Me["profile"]>;
  bank: NonNullable<Me["bank"]>;
};

export interface SeedState {
  me: DemoMe;
  patients: Patient[];
  charges: Charge[];
  plans: Plan[];
  chat: ChatMessage[];
  memory: MemoryFact[];
  connections: Connection[];
  prefs: Required<NotificationPreferences>;
}

/** Id opaco de paciente como el `publicId` del backend (24 hex, D9). */
export function patientId(n: number): string {
  return `665f1c2a9b3e4d0000${n.toString(16).padStart(6, "0")}`;
}

export function seed(now: Date = new Date()): SeedState {
  const today = todayMx(now);
  const patients: Patient[] = TODAY.map((p, i) => ({
    id: patientId(i + 1),
    alias: p.alias,
    phone: p.phone,
    consent: true,
    reminders: true,
  }));
  patients.push({
    id: patientId(13),
    alias: "Luis Ramírez",
    phone: "5590817263",
    consent: true,
    reminders: false,
  });
  patients.push({
    id: patientId(14),
    alias: "Toño Garza",
    phone: "5501928374",
    consent: false,
    reminders: false,
  });

  const charges: Charge[] = [];
  let seq = 1;
  const push = (
    patient: Patient,
    day: string,
    time: string,
    status: PaymentStatus,
    attendance: Charge["attendance"],
  ) => {
    const appointmentAt = at(day, time);
    const created = at(day, "08:30");
    charges.push({
      id: `cob_${seq++}`,
      patient: {
        id: patient.id,
        alias: patient.alias,
        phoneLast4: patient.phone.slice(-4),
      },
      amountMinor: PRICE,
      totalMinor: PRICE,
      concept: "Consulta",
      appointmentAt,
      status,
      attendance,
      payMethod: "push",
      createdAt: created,
      approvedAt: at(day, "09:00"),
      expiresAt: at(shiftDay(day, 1), "09:00"),
      ...(status === "verified"
        ? { verifiedAt: at(day, addMinutes(time, -25)) }
        : {}),
    });
  };

  // Historial de la semana pasada para Cobros, Pagos y el detalle de paciente.
  const pattern: Array<[number, string, PaymentStatus, Charge["attendance"]]> =
    [
      [0, "10:00", "verified", "attended"],
      [6, "12:00", "expired", "missed"],
      [2, "16:00", "verified", "attended"],
      [12, "17:00", "cancelled", "cancelled"],
      [3, "11:00", "verified", "attended"],
    ];
  for (let d = 7; d >= 1; d--) {
    const day = shiftDay(today, -d);
    for (const [index, time, status, attendance] of pattern.slice(
      0,
      3 + (d % 3),
    )) {
      const patient = patients[(index + d) % patients.length];
      if (patient) push(patient, day, time, status, attendance);
    }
  }
  TODAY.forEach((p, i) => {
    const patient = patients[i];
    if (patient) push(patient, today, p.time, p.status, "scheduled");
  });

  const plans: Plan[] = [
    {
      id: "plan_1",
      status: "pending",
      source: "assistant",
      createdAt: new Date(now.getTime() - 4 * 60_000).toISOString(),
      expiresAt: new Date(now.getTime() + 2 * 60 * 60_000).toISOString(),
      steps: [
        {
          n: 1,
          kind: "remind",
          summary:
            "Recordarle a Luis Peña (•••• 2885) su pago de $550 de hoy 13:00.",
          state: "pending",
        },
        {
          n: 2,
          kind: "charge",
          summary: `Cobrar a Ana López $550 por la cita del ${formatDate(shiftDay(today, 3))} a las 17:00 (anticipo $200).`,
          state: "pending",
        },
      ],
      missing: [
        {
          query: "Toño",
          reason: "Toño Garza no ha dado permiso para cobros y recordatorios.",
        },
      ],
    },
  ];

  const chat: ChatMessage[] = [
    {
      id: "msg_1",
      role: "operadora",
      channel: "whatsapp",
      text: "Cobra a mis pacientes de hoy",
      at: at(today, "09:00"),
    },
    {
      id: "msg_2",
      role: "asistente",
      channel: "whatsapp",
      text: "Hoy tienes 12 citas: 12 cobros CoDi de $550. ¿Los mando?",
      at: at(today, "09:00"),
    },
    {
      id: "msg_3",
      role: "operadora",
      channel: "whatsapp",
      text: "Sí",
      at: at(today, "09:01"),
    },
    {
      id: "msg_4",
      role: "asistente",
      channel: "whatsapp",
      text: "¡Ya cayó! Ana López pagó $550 y su cita quedó apartada.",
      at: at(today, "09:20"),
    },
    {
      id: "msg_5",
      role: "operadora",
      channel: "whatsapp",
      text: "Luis dice que ya pagó",
      at: at(today, "13:40"),
    },
    {
      id: "msg_6",
      role: "asistente",
      channel: "whatsapp",
      text: "Lo revisé con el banco: el pago de Luis todavía no llega. Sigue pendiente. Una captura no cuenta.",
      at: at(today, "13:40"),
    },
    {
      id: "msg_7",
      role: "asistente",
      channel: "whatsapp",
      text: "Falta Luis. ¿Le recuerdo? Te dejé el plan para aprobar.",
      planId: "plan_1",
      at: new Date(now.getTime() - 4 * 60_000).toISOString(),
    },
  ];

  const me: DemoMe = {
    operatorId: "op_demo",
    businessId: "biz_demo",
    phone: DEMO_PHONE,
    profile: {
      name: "Laura Méndez",
      clinic: "Consultorio Méndez",
      specialty: "Nutrición",
      priceMinor: PRICE,
      depositMinor: 20_000,
      clabeMasked: "•••• 4019",
      holder: "Laura Méndez Ruiz",
    },
    bank: { status: "activa" },
    channel: "en-corto",
  };

  return {
    me,
    patients,
    charges,
    plans,
    // El contrato entrega el historial del más reciente al más viejo.
    chat: chat.reverse(),
    memory: [
      {
        id: "mem_1",
        subject: "Luis Peña",
        fact: "Prefiere que le escriban después de las 12.",
        approvedAt: at(shiftDay(today, -3), "12:10"),
      },
      {
        id: "mem_2",
        subject: "Consultorio",
        fact: "Los sábados solo hay citas de 9 a 13.",
        approvedAt: at(shiftDay(today, -6), "18:02"),
      },
      {
        id: "mem_3",
        subject: "Ana López",
        fact: "Paga el anticipo de $200 y el resto al llegar.",
        approvedAt: at(shiftDay(today, -1), "09:30"),
      },
    ],
    connections: [
      {
        provider: "google-calendar",
        name: "Google Calendar",
        state: "disconnected",
      },
    ],
    prefs: {
      paymentVerified: true,
      planCreated: true,
      chatMessage: true,
      chargeUpdated: false,
    },
  };
}

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
