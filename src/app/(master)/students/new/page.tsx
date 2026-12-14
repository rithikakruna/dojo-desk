import { requireMaster } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { createStudentAction } from "@/app/actions/students";
import { StudentForm } from "../student-form";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Add student" };

export default async function NewStudent() {
  await requireMaster();
  return (
    <>
      <PageHeader title="Add student" description="Only name and belt are required." back={{ href: "/students", label: "Students" }} />
      <StudentForm action={createStudentAction} />
    </>
  );
}
