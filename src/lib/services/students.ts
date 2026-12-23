import "server-only";
import { ApiError, prismaCode } from "@/lib/api/errors";
import { db } from "@/lib/db";

/**
 * Creates a student. If the email is taken, the existing profile is returned
 * only to the browser that already owns it. Otherwise anyone could open another
 * student's interviews just by typing their email.
 */
export async function registerStudent(
  input: { name: string; email: string },
  currentStudentId: string | null,
) {
  try {
    return { student: await db.student.create({ data: input }), created: true };
  } catch (error) {
    if (prismaCode(error) !== "P2002") throw error;
    const student = await db.student.findUnique({ where: { email: input.email } });
    if (student && student.id === currentStudentId) return { student, created: false };
    throw new ApiError(409, "EMAIL_IN_USE", "This email is already registered.");
  }
}
