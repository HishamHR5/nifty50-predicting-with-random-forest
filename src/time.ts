export const DAY_SEC = 86_400;

/** IST is UTC+05:30 with no DST. */
const IST_OFFSET_SEC = 5.5 * 3600;

/** Calendar date (YYYY-MM-DD) of an epoch-seconds timestamp in IST. */
export function istDateKey(epochSec: number): string {
  return new Date((epochSec + IST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
}
