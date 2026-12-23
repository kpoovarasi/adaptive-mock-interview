import { NextResponse } from "next/server";
import { readBody, route } from "@/lib/api/route";
import { currentStudentId, setStudentCookie } from "@/lib/auth";
import { clientAddress, enforceRateLimit } from "@/lib/rate-limit";
import { registerStudent } from "@/lib/services/students";
import { createStudentSchema } from "@/lib/validation/schemas";

export const POST = route(async (request) => {
  enforceRateLimit("signup", clientAddress(request));
  const input = await readBody(request, createStudentSchema);
  const { student, created } = await registerStudent(input, currentStudentId(request));

  const response = NextResponse.json(
    { studentId: student.id, name: student.name, email: student.email },
    { status: created ? 201 : 200 },
  );
  setStudentCookie(response, student.id);
  return response;
});
