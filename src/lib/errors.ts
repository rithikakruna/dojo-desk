// Stable error codes with plain messages (7.2). Database functions raise the code as the message.
export class AppError extends Error {
  constructor(public code: string, message: string, public field?: string) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  AMOUNT_NOT_POSITIVE: "Enter an amount above zero.",
  AMOUNT_ABOVE_BALANCE: "This amount is more than the balance due, so nothing was saved.",
  NOTHING_DUE: "Nothing is due on this invoice.",
  SIBLING_PART_PAYMENT:
    "A part payment that covers more than one child cannot be recorded yet: the rule for splitting it is still waiting for the owner's decision (F2). Record the full balance, or wait for the decision.",
  INVOICE_CANCELLED: "This invoice is cancelled. Nothing is owed on it.",
  INVOICE_NOT_FOUND: "Invoice not found.",
  PAYMENT_NOT_FOUND: "Payment not found.",
  METHOD_INVALID: "Choose a payment method from the list.",
  UPI_REFERENCE_REQUIRED: "A UPI payment needs its UPI transaction ID (it stops the same payment being recorded twice).",
  REFERENCE_IN_USE: "This UPI transaction ID is already recorded on another payment, so this would be a duplicate. Nothing was saved.",
  PAYMENT_DATE_INVALID: "The payment date cannot be in the future.",
  ALREADY_REVERSED: "This payment has already been reversed.",
  REASON_REQUIRED: "Please enter a reason.",
  HAS_PAYMENT_HISTORY: "This invoice has payment history, so it cannot be cancelled.",
  ALREADY_CANCELLED: "This invoice is already cancelled.",
  IMMUTABLE_RECORD: "Financial and audit records cannot be changed or deleted.",
  STUDENT_NOT_IN_FAMILY: "A billed child must belong to the invoice's family.",
  REQUEST_KEY_REQUIRED: "The request could not be identified. Reload the page and try again.",
};

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const err = e as { message?: string; detail?: string; code?: string; constraint?: string };
  const msg = err?.message ?? "";
  if (MESSAGES[msg]) {
    const m = msg === "AMOUNT_ABOVE_BALANCE" && err.detail ? `${MESSAGES[msg]} Current balance: ₹${(Number(err.detail) / 100).toLocaleString("en-IN")}.` : MESSAGES[msg];
    return new AppError(msg, m);
  }
  if (err?.code === "23505") return new AppError("DUPLICATE", duplicateMessage(err.constraint));
  if (err?.code === "23514") return new AppError("INVALID", "Some values are not valid. Please check the form.");
  console.error("Unexpected error:", err?.code ?? "", err?.constraint ?? "", msg.slice(0, 200));
  return new AppError("UNEXPECTED", "Something went wrong. Your entries are kept — please try again.");
}

function duplicateMessage(c?: string) {
  if (!c) return "This record already exists.";
  if (c.includes("admission_no")) return "This admission number is already used.";
  if (c.includes("mobile")) return "This mobile number already belongs to another guardian.";
  if (c.includes("attendance_records")) return "This student already has a record for this session.";
  if (c.includes("attendance_sessions")) return "A session for this date and time already exists.";
  if (c.includes("one_tuition")) return "This child or family is already billed for that month.";
  if (c.includes("belt_levels")) return "That belt name or order is already used.";
  if (c.includes("family_code")) return "This family code is already used.";
  if (c.includes("confirm_once")) return "This file has already been confirmed.";
  return "This record already exists.";
}
