import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/api/errors";

export const COOKIE_NAME = "student_session";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function sign(value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  }
  return createHmac("sha256", secret).update(value).digest("base64url");
}

/** Token format: studentId.expiryTime.signature */
export function createToken(studentId: string, now = Date.now()) {
  const value = `${studentId}.${now + MAX_AGE_SECONDS * 1000}`;
  return `${value}.${sign(value)}`;
}

/** Returns the student ID, or null if the token is altered or expired. */
export function verifyToken(token: string, now = Date.now()): string | null {
  const [studentId, expires, signature, ...extra] = token.split(".");
  if (!studentId || !expires || !signature || extra.length > 0) return null;

  const expected = Buffer.from(sign(`${studentId}.${expires}`));
  const actual = Buffer.from(signature);
  // timingSafeEqual avoids leaking how much of a guessed signature was right.
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  return Number(expires) > now ? studentId : null;
}

export function currentStudentId(request: NextRequest): string | null {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  return token ? verifyToken(token) : null;
}

export const unauthenticated = () =>
  new ApiError(401, "UNAUTHENTICATED", "Enter your student details first.");

/** The student ID always comes from the signed cookie, never from the body. */
export function requireStudentId(request: NextRequest): string {
  const studentId = currentStudentId(request);
  if (!studentId) throw unauthenticated();
  return studentId;
}

export function setStudentCookie(response: NextResponse, studentId: string) {
  response.cookies.set(COOKIE_NAME, createToken(studentId), {
    httpOnly: true, // page JavaScript cannot read it
    sameSite: "lax", // other websites cannot send it with their POST requests
    secure: process.env.NODE_ENV === "production", // HTTPS only when deployed
    maxAge: MAX_AGE_SECONDS,
    path: "/",
  });
}
