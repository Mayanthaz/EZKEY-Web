import { createClient } from "@/lib/supabase/server";
import { NextResponse, type NextRequest } from "next/server";
import { safeRedirectPath } from "@/lib/safe-redirect";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = safeRedirectPath(requestUrl.searchParams.get("next"));
  const error = requestUrl.searchParams.get("error");
  const errorDescription = requestUrl.searchParams.get("error_description");

  // Redirect only to our own site: the configured site URL, never a client-supplied
  // X-Forwarded-Host (which a request can set to any domain).
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  const origin = configured && /^https?:\/\//.test(configured) ? configured : requestUrl.origin;

  if (error || errorDescription) {
    return NextResponse.redirect(
      new URL(
        `/auth/error?error=${encodeURIComponent(errorDescription || error || "OAuth authentication failed")}`,
        origin,
      ),
    );
  }

  if (code) {
    const supabase = await createClient();
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

    if (!exchangeError) {
      return NextResponse.redirect(new URL(next, origin));
    }

    const errorUrl = new URL("/auth/error", origin);
    errorUrl.searchParams.set("error", exchangeError.message);
    if (exchangeError.code) {
      errorUrl.searchParams.set("code", exchangeError.code);
    }
    return NextResponse.redirect(errorUrl);
  }

  return NextResponse.redirect(
    new URL("/auth/error?error=Missing auth callback code", origin),
  );
}
