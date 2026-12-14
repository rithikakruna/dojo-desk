"use server";
import { requireMaster } from "@/lib/session";
import { act, opt, req, str } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { toPaise } from "@/lib/format";
import * as S from "@/lib/services/students";

/** The add and edit forms carry only name and belt. */
function input(fd: FormData): S.StudentInput {
  return {
    name: req(fd, "name", "Student name"),
    current_belt_id: req(fd, "current_belt_id", "Belt"),
  };
}

export async function createStudentAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const id = await S.createStudent(me.id, input(fd));
    return { message: "Student added", redirect: `/students/${id}` };
  });
}

export async function updateStudentAction(id: string, fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await S.updateStudent(me.id, id, input(fd));
    return { message: "Student saved", redirect: `/students/${id}` };
  });
}

export async function saveFeeContactAction(id: string, fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const feeRaw = str(fd, "monthly_fee");
    const fee = feeRaw ? toPaise(feeRaw) : null;
    if (feeRaw && fee === null) throw new AppError("FEE", "Enter the monthly fee in rupees, e.g. 1000.", "monthly_fee");
    await S.saveFeeContact(me.id, id, {
      monthly_fee: fee,
      due_day: Number(str(fd, "due_day") || "1"),
      contact_mobile: opt(fd, "contact_mobile"),
      parent_name: opt(fd, "parent_name"),
    });
    return { message: "Fee and reminder details saved" };
  });
}

export async function deleteStudentAction(id: string) {
  const me = await requireMaster();
  return act(async () => {
    const r = await S.deleteStudent(me.id, id);
    return {
      message: r === "deleted" ? "Student deleted" : "Student deleted from all lists. Their invoices and payments are kept in fee history.",
      redirect: "/students",
    };
  });
}

export async function addNoteAction(id: string, fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await S.addNote(me.id, id, str(fd, "type"), str(fd, "text"));
    return { message: "Saved" };
  });
}
