"use server";
import { requireMaster } from "@/lib/session";
import { act, opt, str } from "@/lib/action";
import { saveAcademy, saveFeeDefaults } from "@/lib/services/settings";
import { AppError } from "@/lib/errors";
import { toPaise } from "@/lib/format";
import { saveFeeCategory } from "@/lib/services/fees";
import { saveUpload } from "@/lib/storage";

export async function saveAcademyAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const logo = await saveUpload("logo", fd.get("logo") as File | null, ["image/png", "image/jpeg", "image/webp"], 1024 * 1024);
    await saveAcademy(me.id, { display_name: str(fd, "display_name"), address: opt(fd, "address"), contact: opt(fd, "contact"), logo_path: logo });
    return { message: "Settings saved" };
  });
}

export async function addCategoryAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await saveFeeCategory(me.id, str(fd, "name"), str(fd, "type"));
    return { message: "Fee category added" };
  });
}

export async function saveFeeDefaultsAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const feeRaw = str(fd, "default_fee");
    const fee = feeRaw ? toPaise(feeRaw) : null;
    if (feeRaw && fee === null) throw new AppError("FEE", "Enter the default fee in rupees, e.g. 1000.", "default_fee");
    await saveFeeDefaults(me.id, {
      default_fee: fee,
      default_due_day: Number(str(fd, "default_due_day") || "1"),
      payment_methods: str(fd, "payment_methods").split(/\r?\n|,/),
    });
    return { message: "Fee settings saved" };
  });
}
