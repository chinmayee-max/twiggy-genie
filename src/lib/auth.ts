import crypto from "node:crypto";
import { db } from "@/lib/db";

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateRawToken(): string {
  return `tg_${crypto.randomBytes(24).toString("hex")}`;
}

export async function getUserFromBearer(req: Request) {
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }

  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  return db.user.findUnique({
    where: { tokenHash },
  });
}