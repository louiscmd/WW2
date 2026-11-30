// "Last updated" stamp for the main menu: build time injected by Vite, shown in the player's local time.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number): string => String(n).padStart(2, '0');

/** "30 Nov 2026, 18:05" in local time; '' for an invalid date. */
export function formatBuildTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Full stamp text, e.g. "Last updated: 30 Nov 2026, 18:05 · build daed3b0". */
export function buildStamp(iso: string = __BUILD_TIME__, hash: string = __BUILD_HASH__): string {
  const t = formatBuildTime(iso);
  if (!t) return hash ? `Build ${hash}` : '';
  return `Last updated: ${t}${hash ? ` · build ${hash}` : ''}`;
}
