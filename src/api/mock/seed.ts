// Datos de demo del simulador: los mismos de la landing (Mariana, nutrióloga;
// 12 citas de $550, 11 pagadas y falta Luis Peña; hay otro Luis, Ramírez).

import { googleCodeFor, MOCK_GOOGLE_OPERATOR } from "../../auth/mockGoogle";
import { formatDate, shiftDay, todayMx } from "../../lib/format";
import { DEFAULT_SOUL } from "../../lib/soul";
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
  Soul,
} from "../types";

export const DEMO_PHONE = "5512345678";

/** Credencial inventada de «Entrar con correo» en el simulador. */
export const MOCK_PASSWORD_EMAIL = "demo@example.com";
export const MOCK_PASSWORD = "demo-demo";

/** Código de Google del simulador para la cuenta de ese teléfono (pruebas). */
export function googleCodeForPhone(phone: string): string {
  return phone === DEMO_PHONE ? MOCK_GOOGLE_OPERATOR : googleCodeFor(phone);
}
const PRICE = 55_000;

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
    phone: "5555010001",
    time: "09:00",
    status: "verified",
  },
  {
    alias: "Marta Ruiz",
    phone: "5555010002",
    time: "09:40",
    status: "verified",
  },
  {
    alias: "Jorge Salinas",
    phone: "5555010003",
    time: "10:20",
    status: "verified",
  },
  {
    alias: "Sofía Herrera",
    phone: "5555010004",
    time: "11:00",
    status: "verified",
  },
  {
    alias: "Daniel Ortega",
    phone: "5555010005",
    time: "11:40",
    status: "verified",
  },
  {
    alias: "Paola Medina",
    phone: "5555010006",
    time: "12:20",
    status: "verified",
  },
  { alias: "Luis Peña", phone: "5555010007", time: "13:00", status: "pending" },
  {
    alias: "Carmen Vidal",
    phone: "5555010008",
    time: "13:40",
    status: "verified",
  },
  {
    alias: "Ricardo Ibarra",
    phone: "5555010009",
    time: "16:00",
    status: "verified",
  },
  {
    alias: "Fernanda Cruz",
    phone: "5555010010",
    time: "16:40",
    status: "verified",
  },
  {
    alias: "Héctor Rangel",
    phone: "5555010011",
    time: "17:20",
    status: "verified",
  },
  {
    alias: "Valeria Soto",
    phone: "5555010012",
    time: "18:00",
    status: "verified",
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
  /** El alma del equipo (`GET/PUT /soul`). */
  soul: Soul;
  prefs: Required<NotificationPreferences>;
  /** teléfono → cuándo escribió por última vez (ventana de 24 h). */
  inbox: Record<string, string>;
  optedOut: string[];
  /** Planes «Mover cita» pedidos por pacientes (para registrar su paso). */
  patientMoves: Array<{ planId: string; chargeId: string; at: string }>;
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
    phone: "5555010013",
    consent: true,
    reminders: false,
  });
  patients.push({
    id: patientId(14),
    alias: "Toño Garza",
    phone: "5555010014",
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

  // Un paciente pidió cambiar su cita: plan propio, aparte del de la operadora.
  const ricardo = charges.find(
    (c) => c.patient.alias === "Ricardo Ibarra" && c.attendance === "scheduled",
  );
  const patientMoves: SeedState["patientMoves"] = [];
  if (ricardo) {
    const moveTo = at(shiftDay(today, 1), "16:00");
    plans.push({
      id: "plan_2",
      status: "pending",
      source: "patient",
      createdAt: new Date(now.getTime() - 9 * 60_000).toISOString(),
      expiresAt: new Date(now.getTime() + 90 * 60_000).toISOString(),
      steps: [
        {
          n: 1,
          kind: "move",
          summary: `Ricardo Ibarra pide mover su cita de hoy 16:00 al ${formatDate(shiftDay(today, 1))} a las 16:00.`,
          state: "pending",
        },
      ],
    });
    patientMoves.push({ planId: "plan_2", chargeId: ricardo.id, at: moveTo });
  }

  const chat: ChatMessage[] = [
    {
      id: "msg_1",
      role: "operadora",
      channel: "app",
      text: "Cobra a mis pacientes de hoy",
      at: at(today, "09:00"),
    },
    {
      id: "msg_2",
      role: "asistente",
      channel: "app",
      text: "Hoy tienes 12 citas: 12 cobros CoDi de $550. ¿Los mando?",
      at: at(today, "09:00"),
    },
    {
      id: "msg_3",
      role: "operadora",
      channel: "app",
      text: "Sí",
      at: at(today, "09:01"),
    },
    {
      id: "msg_4",
      role: "asistente",
      channel: "app",
      text: "¡Ya cayó! Ana López pagó $550 y su cita quedó apartada.",
      at: at(today, "09:20"),
    },
    {
      id: "msg_4b",
      role: "asistente",
      channel: "app",
      // D38: el aviso de la cita agendada lo firma La Agenda.
      agent: "agenda",
      text: "📅 La Agenda: el pago de Ana López confirmó su cita de hoy. Ya está en tu calendario.",
      at: at(today, "09:21"),
    },
    {
      id: "msg_5",
      role: "operadora",
      channel: "app",
      text: "Luis dice que ya pagó",
      at: at(today, "13:40"),
    },
    {
      id: "msg_6",
      role: "asistente",
      channel: "app",
      text: "Lo revisé con el banco: el pago de Luis todavía no llega. Sigue pendiente. Una captura no cuenta.",
      at: at(today, "13:40"),
    },
    {
      id: "msg_7",
      role: "asistente",
      channel: "app",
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
      name: "Mariana Lozano",
      clinic: "Nutrición Lozano",
      specialty: "Nutrición",
      priceMinor: PRICE,
      depositMinor: 20_000,
      depositPercent: 0,
      clabeMasked: "•••• 4019",
      holder: "Mariana Lozano Pérez",
    },
    bank: {
      status: "activa",
      message: "Tu cuenta está activa. Tus cobros CoDi llegan a ella.",
      canRetry: false,
    },
    channel: "en-corto",
    // Sin plantilla de invitación todavía: el cliente escribe primero (D26).
    clientChannel: "window",
    // D30: la demo ya dijo que sí al aviso de citas sin confirmar (2 h antes).
    unconfirmedAlertHours: 2,
    canCharge: true,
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
        fact: "Prefiere citas por la mañana.",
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
    soul: {
      voice: "cercana",
      treatment: "tu",
      introduction:
        "Somos Nutrición Lozano: la consulta de Mariana, con atención cercana y sin prisas.",
      rules: "No agendo domingos\nPido anticipo de $200",
      updatedAt: at(shiftDay(today, -4), "17:45"),
    },
    prefs: {
      paymentVerified: true,
      planCreated: true,
      chatMessage: true,
      chargeUpdated: false,
      patientAlert: true,
    },
    // Último mensaje que cada paciente le escribió al consultorio (ventana de
    // 24 h de WhatsApp): solo Luis Peña y Fernanda Cruz escribieron hace poco.
    inbox: {
      [patients[6]?.phone ?? ""]: new Date(
        now.getTime() - 2 * 3_600_000,
      ).toISOString(),
      [patients[9]?.phone ?? ""]: new Date(
        now.getTime() - 50 * 60_000,
      ).toISOString(),
    },
    // Pacientes que pidieron BAJA (no se les escribe).
    optedOut: [patients[10]?.phone ?? ""],
    patientMoves,
  };
}

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Cuenta nueva: sin pacientes, cobros, planes ni memoria. */
export function emptySeed(me: DemoMe): SeedState {
  return {
    me,
    patients: [],
    charges: [],
    plans: [],
    chat: [],
    memory: [],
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
      patientAlert: true,
    },
    soul: { ...DEFAULT_SOUL, updatedAt: null },
    inbox: {},
    optedOut: [],
    patientMoves: [],
  };
}
