"use client";
import { useState } from "react";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import { createInvoiceAction } from "@/app/actions/fees";

type Row = { student_id: string; name: string; amount: number | null; due_date: string; billed: boolean };

/** Student → month → amount → due date → generate. Choosing a student fills in their fee and due date; both can be changed. */
export function OneInvoiceForm({ month, rows, initial }: { month: string; rows: Row[]; initial: string }) {
  const pick = (id: string) => rows.find((r) => r.student_id === id);
  const first = pick(initial);
  const [amount, setAmount] = useState(first?.amount != null ? String(first.amount / 100) : "");
  const [due, setDue] = useState(first?.due_date ?? "");
  return (
    <ActionForm action={createInvoiceAction} className="grid gap-4 md:grid-cols-4">
      <input type="hidden" name="billing_month" value={month} />
      <Field label="Student" required className="md:col-span-2">
        <Select
          name="student_id"
          defaultValue={initial}
          required
          onChange={(e) => {
            const r = pick(e.target.value);
            setAmount(r?.amount != null ? String(r.amount / 100) : "");
            setDue(r?.due_date ?? "");
          }}
        >
          <option value="">Choose a student</option>
          {rows.map((r) => (
            <option key={r.student_id} value={r.student_id} disabled={r.billed}>
              {r.name}
              {r.billed ? " (already invoiced)" : ""}
            </option>
          ))}
        </Select>
        <FieldError name="student_id" />
        <FieldError name="billing_month" />
      </Field>
      <Field label="Fee amount (₹)" required>
        <Input name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <FieldError name="amount" />
      </Field>
      <Field label="Due date" required>
        <Input type="date" name="due_date" value={due} onChange={(e) => setDue(e.target.value)} required />
        <FieldError name="due_date" />
      </Field>
      <div className="md:col-span-4">
        <Submit>Generate invoice</Submit>
      </div>
    </ActionForm>
  );
}
