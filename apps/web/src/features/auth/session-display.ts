/** Short place line for a session row. Never invents a city. */
export function sessionLocationLabel(
  city: string | null,
  country: string | null,
): string {
  const c = city?.trim() || null;
  const co = country?.trim() || null;
  if (c && co) return `${c}, ${co}`;
  if (c) return c;
  if (co) return co;
  return "Location unknown";
}

/**
 * Compact device line from a real User-Agent. Falls back to a shortened
 * raw string when the family is unclear.
 */
export function sessionDeviceLabel(userAgent: string | null): string {
  if (!userAgent?.trim()) return "Unknown device";
  const ua = userAgent.trim();

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os = "device";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  if (browser === "Browser" && os === "device") {
    return ua.length > 72 ? `${ua.slice(0, 69)}…` : ua;
  }
  return `${browser} on ${os}`;
}

export function formatSessionWhen(iso: string): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return "Unknown time";
  return at.toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
