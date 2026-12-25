/**
 * JWT signing/verification with `jose` (HS256). Edge/Node compatible, so the
 * same code is used by the request proxy and by server code.
 */
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "shiftsync_session";

export interface SessionPayload {
  sub: string; // user id
  role: "USER" | "ADMIN";
  name: string;
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(s);
}

export const sessionHours = () => Number(process.env.SESSION_HOURS ?? 12);

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ role: payload.role, name: payload.name })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${sessionHours()}h`)
    .sign(secret());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (!payload.sub || (payload.role !== "USER" && payload.role !== "ADMIN")) return null;
    return { sub: payload.sub, role: payload.role, name: String(payload.name ?? "") };
  } catch {
    return null;
  }
}
