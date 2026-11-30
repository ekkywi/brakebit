type LogValue = string | number | boolean | null;

/**
 * One JSON line per event on stdout, so the Render log view can filter by field.
 * Pass only ids, codes, counts, and durations. Never pass provider URLs, API keys.
 * cookies, IP addresses, mint addresses, or raw error text.
 */
export function logEvent(event: string, fields: Record<string, LogValue>): void {
    process.stdout.write(
        `${JSON.stringify({ ts: new Date().toISOString(), event,  ...fields})}\n`,
    );
}