/**
 * Returns `value` only if it is a path on this site, else `fallback`.
 *
 * "starts with / but not //" is not enough: browsers treat "/\evil.com" (and tabs/newlines
 * inside it) as "//evil.com", an address on another site. So the value is resolved against a
 * fixed origin and must stay on it.
 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value || typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) {
    return fallback;
  }
  try {
    const base = "https://ezkey.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
