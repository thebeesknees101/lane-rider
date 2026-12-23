// Works out the delay from a list of [seconds since GO, rpm]: how long until the reading has made most of the change.
export function measureDelay(base, log) {
  const end = log.filter(p => p[0] > 7).map(p => p[1]).sort((a, b) => a - b), top = end[end.length >> 1] ?? 0; if (top - base < 12) return null;
  const hit = log.find(p => p[1] >= base + (top - base) * .7); return hit ? Math.round(Math.max(1, Math.min(5, hit[0])) * 10) / 10 : null;
}
