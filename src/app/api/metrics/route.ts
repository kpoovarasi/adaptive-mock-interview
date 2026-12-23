import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { poolStats } from "@/lib/db";
import { getGemini } from "@/lib/gemini";
import { metrics } from "@/lib/metrics";

const hash = (value: string) => createHash("sha256").update(value).digest();

// For whoever runs the app, not for students. It does not use the shared route
// wrapper, so reading the metrics does not change them.
export async function GET(request: NextRequest) {
  const given = request.headers.get("authorization") ?? "";
  const token = process.env.METRICS_TOKEN;
  if (!token) return new NextResponse(null, { status: 404 }); // switched off

  // Hashing first gives both values the same length, which timingSafeEqual needs.
  if (!timingSafeEqual(hash(given), hash(`Bearer ${token}`))) {
    return new NextResponse(null, { status: 401 });
  }

  const { ai, database, ...rest } = metrics.summary();
  return NextResponse.json(
    {
      ...rest,
      ai: { ...ai, ...getGemini().stats() },
      database: { ...database, pool: poolStats() },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
