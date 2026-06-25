import { spawn, type ChildProcess } from "node:child_process";
import { NextRequest, NextResponse } from "next/server";
import {
  CODEX_SESSION_COOKIE,
  codexSessionEnvironment,
  codexUserSessionStatus,
  createCodexSessionId,
  normalizeCodexSessionId,
  removeCodexUserSession,
  resolveCodexBin,
} from "@/lib/codex";
import { clientRateLimitKey, rateLimit, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type LoginState = {
  child: ChildProcess;
  code?: string;
  authUrl?: string;
  logs: string;
  expiresAt: number;
  exited?: { code: number | null; signal: NodeJS.Signals | null };
};

declare global {
  // eslint-disable-next-line no-var
  var __floodDrainCodexLogins: Map<string, LoginState> | undefined;
}

const loginProcesses = globalThis.__floodDrainCodexLogins ??= new Map<string, LoginState>();

function stripAnsi(text: string) {
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

function parseLoginOutput(state: LoginState) {
  const clean = stripAnsi(state.logs);
  state.authUrl = clean.match(/https:\/\/auth\.openai\.com\/codex\/device/)?.[0] ?? state.authUrl;
  state.code = clean.match(/\b[A-Z0-9]{4}-[A-Z0-9]{5}\b/)?.[0] ?? state.code;
}

function getSessionId(request: NextRequest) {
  return normalizeCodexSessionId(request.cookies.get(CODEX_SESSION_COOKIE)?.value) ?? createCodexSessionId();
}

function jsonWithSession(request: NextRequest, sessionId: string, data: Record<string, unknown>) {
  const response = NextResponse.json({ sessionId, ...data });
  response.cookies.set(CODEX_SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return response;
}

async function startLogin(sessionId: string) {
  const existing = loginProcesses.get(sessionId);
  if (existing && existing.expiresAt > Date.now() && !existing.exited) {
    parseLoginOutput(existing);
    return existing;
  }

  const bin = await resolveCodexBin();
  if (!bin) {
    throw new Error("서버에서 Codex CLI 실행 파일을 찾지 못했습니다.");
  }

  const env = await codexSessionEnvironment(sessionId);
  const child = spawn(bin, ["login", "--device-auth"], {
    env,
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const state: LoginState = {
    child,
    logs: "",
    expiresAt: Date.now() + 15 * 60 * 1000,
  };
  loginProcesses.set(sessionId, state);

  const onData = (chunk: Buffer) => {
    state.logs += chunk.toString("utf8");
    state.logs = state.logs.slice(-6000);
    parseLoginOutput(state);
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("exit", (code, signal) => {
    state.exited = { code, signal };
  });

  await new Promise<void>((resolve) => {
    const startedAt = Date.now();
    const interval = setInterval(() => {
      parseLoginOutput(state);
      if (state.code || state.exited || Date.now() - startedAt > 8500) {
        clearInterval(interval);
        resolve();
      }
    }, 180);
  });

  return state;
}

function pendingPayload(state?: LoginState) {
  if (!state) return null;
  parseLoginOutput(state);
  return {
    status: "pending",
    authUrl: state.authUrl ?? "https://auth.openai.com/codex/device",
    userCode: state.code,
    expiresAt: new Date(state.expiresAt).toISOString(),
    message: state.code
      ? "OpenAI 페이지에서 이 코드를 입력하면 이 브라우저 세션의 GPT/Codex 예측이 활성화됩니다."
      : stripAnsi(state.logs).split("\n").filter(Boolean).slice(-3).join(" / ") || "Codex 기기 인증 코드를 준비하는 중입니다.",
  };
}

export async function GET(request: NextRequest) {
  const limit = rateLimit(clientRateLimitKey(request, "codex-session-status"), 60, 60_000);
  if (!limit.ok) return rateLimitResponse(limit.resetAt);

  const sessionId = getSessionId(request);
  const status = await codexUserSessionStatus(sessionId);
  if (status.status === "connected") {
    const state = loginProcesses.get(sessionId);
    state?.child.kill("SIGTERM");
    loginProcesses.delete(sessionId);
    return jsonWithSession(request, sessionId, { status: "connected", message: "방문자 GPT/Codex 계정 연결됨" });
  }

  const pending = pendingPayload(loginProcesses.get(sessionId));
  if (pending) return jsonWithSession(request, sessionId, pending);
  return jsonWithSession(request, sessionId, { status: "disconnected", message: status.message ?? "GPT/Codex 계정 연결 전" });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const action = typeof body.action === "string" ? body.action : "start";
  const rateScope = action === "start" ? "codex-session-start" : "codex-session-post";
  const requestLimit = rateLimit(clientRateLimitKey(request, rateScope), action === "start" ? 5 : 20, 15 * 60_000);
  if (!requestLimit.ok) return rateLimitResponse(requestLimit.resetAt);

  const sessionId = getSessionId(request);

  if (action === "disconnect") {
    const state = loginProcesses.get(sessionId);
    state?.child.kill("SIGTERM");
    loginProcesses.delete(sessionId);
    await removeCodexUserSession(sessionId);
    const response = NextResponse.json({ status: "disconnected", message: "GPT/Codex 연결을 해제했습니다." });
    response.cookies.delete(CODEX_SESSION_COOKIE);
    return response;
  }

  const status = await codexUserSessionStatus(sessionId);
  if (status.status === "connected") {
    return jsonWithSession(request, sessionId, { status: "connected", message: "방문자 GPT/Codex 계정 연결됨" });
  }

  if (action === "status") {
    const pending = pendingPayload(loginProcesses.get(sessionId));
    return jsonWithSession(request, sessionId, pending ?? { status: "disconnected", message: status.message ?? "GPT/Codex 계정 연결 전" });
  }

  try {
    const state = await startLogin(sessionId);
    return jsonWithSession(request, sessionId, pendingPayload(state) ?? { status: "pending", message: "Codex 기기 인증을 시작했습니다." });
  } catch (error) {
    return jsonWithSession(request, sessionId, { status: "unavailable", message: (error as Error).message });
  }
}
