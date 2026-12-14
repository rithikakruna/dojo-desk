"use server";
import { requireMaster } from "@/lib/session";
import { act, dateField, opt, req, str } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { cancelClass, deleteEvent, saveAttendance, saveBelt, saveEvent, saveGrading } from "@/lib/services/classes";
import { saveUpload } from "@/lib/storage";

export async function saveAttendanceAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const marks: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("m_")) marks[k.slice(2)] = String(v);
    await saveAttendance(me.id, dateField(fd, "date", "Date")!, req(fd, "start", "Session"), marks);
    return { message: `Saved by ${me.name} at ${new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` };
  });
}

export async function cancelClassAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await cancelClass(me.id, dateField(fd, "date", "Date")!, req(fd, "start", "Session"));
    return { message: "Class marked cancelled" };
  });
}

export async function saveBeltAction(id: string | null, fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await saveBelt(me.id, id, str(fd, "name"), Number(str(fd, "sort_order")));
    return { message: "Belt saved" };
  });
}

export async function addStandardBeltsAction() {
  const me = await requireMaster();
  return act(async () => {
    const names = ["White", "Yellow", "Orange", "Green", "Blue", "Purple", "Brown", "Black"];
    for (let i = 0; i < names.length; i++) await saveBelt(me.id, null, names[i], (i + 1) * 10);
    return { message: "Belts added. Rename or reorder them to match your academy." };
  });
}

export async function saveGradingAction(id: string | null, fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const cert = await saveUpload("certificates", fd.get("certificate") as File | null, ["application/pdf", "image/jpeg", "image/png"], 5 * 1024 * 1024);
    await saveGrading(me.id, id, {
      student_id: req(fd, "student_id", "Student"),
      to_belt_id: opt(fd, "to_belt_id"),
      exam_date: dateField(fd, "exam_date", "Exam date")!,
      result: opt(fd, "result"),
      certificate_ref: opt(fd, "certificate_ref"),
      certificate_path: cert,
      eligibility_notes: opt(fd, "eligibility_notes"),
    });
    return { message: "Record saved" };
  });
}

export async function saveEventAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const date = dateField(fd, "date", "Date")!;
    const start = str(fd, "start_time") || "00:00";
    const end = str(fd, "end_time");
    if (!/^\d{2}:\d{2}$/.test(start) || (end && !/^\d{2}:\d{2}$/.test(end))) throw new AppError("TIME", "Enter valid times.");
    await saveEvent(me.id, { title: str(fd, "title"), type: str(fd, "type"), starts_at: `${date}T${start}:00+05:30`, ends_at: end ? `${date}T${end}:00+05:30` : null });
    return { message: "Event saved" };
  });
}

export async function deleteEventAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await deleteEvent(me.id, req(fd, "id", "Event"));
    return { message: "Event removed" };
  });
}
