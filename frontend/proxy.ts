import { NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "./security.cjs";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/tools/(hypothesis-maker|hypotheses)", "/en/tools/(hypothesis-maker|hypotheses)"],
};
