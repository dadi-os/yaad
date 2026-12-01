/**
 * The address a plan's call is joined at, as stored in `plan_detail.join_url`: an https link with no credentials.
 * A call link often arrives wrapped (a Teams routing endpoint that carries the meeting in `JoinWebUrl`, or an
 * Outlook Safe Links redirect that carries it in `url`), so the wrapped address is unwrapped to the link itself.
 */

const MAX_LENGTH = 2048;
const MAX_UNWRAPS = 3;

/** The https call link in `raw`, unwrapped from a Teams routing endpoint or a Safe Links redirect; null when it is not one. */
export function normalizeJoinUrl(raw: string, depth = 0): string | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_LENGTH || depth > MAX_UNWRAPS) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  const host = url.hostname.toLowerCase();
  const wrapped =
    url.searchParams.get("JoinWebUrl") ??
    (host === "safelinks.protection.outlook.com" || host.endsWith(".safelinks.protection.outlook.com") ? url.searchParams.get("url") : null);
  if (wrapped !== null) return normalizeJoinUrl(wrapped, depth + 1);
  return url.href;
}
