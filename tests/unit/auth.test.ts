import { describe, expect, it } from "vitest";
import { createToken, verifyToken } from "@/lib/auth";

const DAY = 24 * 60 * 60 * 1000;

describe("student token", () => {
  it("accepts its own token", () => {
    expect(verifyToken(createToken("student-1"))).toBe("student-1");
  });

  it("rejects a token whose student ID or expiry was changed", () => {
    const [, expires, signature] = createToken("student-1").split(".");
    expect(verifyToken(`student-2.${expires}.${signature}`)).toBeNull();
    expect(verifyToken(`student-1.${Number(expires) + DAY}.${signature}`)).toBeNull();
  });

  it("rejects an expired token", () => {
    expect(verifyToken(createToken("student-1", Date.now() - 31 * DAY))).toBeNull();
  });

  it.each(["", "a", "a.b", "a.b.c", "a.b.c.d"])("rejects malformed token %j", (token) => {
    expect(verifyToken(token)).toBeNull();
  });
});
