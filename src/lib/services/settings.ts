// Academy settings (R22, O29). INR and Asia/Kolkata are fixed and are not settings (C9).
import { getDb } from "../db";
import { audit } from "../audit";
import { AppError } from "../errors";

export type AcademySettings = {
  academy_id: string;
  display_name: string;
  address: string | null;
  contact: string | null;
  logo_path: string | null;
  lead_days: number;
  reminder_schedule: number[];
  reminder_schedule_confirmed: boolean;
  sender_name: string | null;
  upi_id: string | null;
  email_fallback_on: boolean;
  invoicing_on: boolean;
  reminders_on: boolean;
  default_fee: number | null;
  default_due_day: number;
  payment_methods: string[];
};

/** Cash and UPI ("Direct UPI" in the database) are always available; the academy can add more. */
export const BUILT_IN_METHODS = [
  { value: "Cash", label: "Cash" },
  { value: "Direct UPI", label: "UPI" },
];

export async function getSettings(): Promise<AcademySettings> {
  const db = await getDb();
  const r = (await db.query<AcademySettings>(
    `select a.id academy_id, a.display_name, a.address, a.contact, a.logo_path, s.lead_days, s.reminder_schedule, s.reminder_schedule_confirmed,
            s.sender_name, s.upi_id, s.email_fallback_on, s.invoicing_on, s.reminders_on, s.default_fee, s.default_due_day, s.payment_methods
     from academies a join academy_settings s on s.academy_id = a.id`,
  )).rows[0];
  if (!r) throw new AppError("NOT_SET_UP", "The academy is not set up yet. Run npm run setup.");
  return r;
}

export async function saveAcademy(actor: string, i: { display_name: string; address: string | null; contact: string | null; logo_path?: string | null }) {
  if (!i.display_name.trim()) throw new AppError("REQUIRED", "Academy name is required.", "display_name");
  const db = await getDb();
  return db.tx(async (q) => {
    const b = (await q.query("select display_name, address, contact, logo_path from academies")).rows[0];
    await q.query("update academies set display_name=$1, address=$2, contact=$3, logo_path=coalesce($4, logo_path)", [i.display_name.trim(), i.address, i.contact, i.logo_path ?? null]);
    await audit(q, actor, "settings.academy", "academies", null, b, i);
  });
}

export async function saveFeeDefaults(actor: string, i: { default_fee: number | null; default_due_day: number; payment_methods: string[] }) {
  if (i.default_fee !== null && (!Number.isInteger(i.default_fee) || i.default_fee < 0)) throw new AppError("FEE", "Enter the default fee in rupees, e.g. 1000.", "default_fee");
  if (!Number.isInteger(i.default_due_day) || i.default_due_day < 1 || i.default_due_day > 31) throw new AppError("DUE_DAY", "Due day must be from 1 to 31.", "default_due_day");
  const methods = [...new Set(i.payment_methods.map((m) => m.trim()).filter(Boolean))];
  const reserved = ["cash", "upi", "direct upi"];
  if (methods.some((m) => reserved.includes(m.toLowerCase()))) throw new AppError("METHOD", "Cash and UPI are always available; list only other methods.", "payment_methods");
  if (methods.some((m) => m.length > 40) || methods.length > 10) throw new AppError("METHOD", "Up to 10 methods, each up to 40 characters.", "payment_methods");
  const db = await getDb();
  return db.tx(async (q) => {
    const b = (await q.query("select default_fee, default_due_day, payment_methods from academy_settings")).rows[0];
    await q.query("update academy_settings set default_fee=$1, default_due_day=$2, payment_methods=$3", [i.default_fee, i.default_due_day, methods]);
    await audit(q, actor, "settings.fees", "academy_settings", null, b, { ...i, payment_methods: methods });
  });
}
