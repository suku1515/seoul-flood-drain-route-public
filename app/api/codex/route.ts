import { NextRequest, NextResponse } from "next/server";
import { CODEX_SESSION_COOKIE, codexBriefing } from "@/lib/codex";
import { clientRateLimitKey, rateLimit, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 20_000) {
    return NextResponse.json({ error: "payload_too_large", message: "요청 데이터가 너무 큽니다." }, { status: 413 });
  }

  const limit = rateLimit(clientRateLimitKey(request, "codex-briefing"), 8, 60_000);
  if (!limit.ok) return rateLimitResponse(limit.resetAt);

  const body = await request.json().catch(() => ({}));
  const sessionId = request.cookies.get(CODEX_SESSION_COOKIE)?.value;
  const result = await codexBriefing(body, { sessionId });
  return NextResponse.json(result);
}
