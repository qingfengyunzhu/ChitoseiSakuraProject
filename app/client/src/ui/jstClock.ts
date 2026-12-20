/**
 * Formats real-world UTC+9 (JST / 东九区) time cleanly for HUD & Smartphone OS.
 */
export interface JstTimeParts {
  hudText: string; // e.g. "26/12/20 12:00"
  hhmm: string; // e.g. "12:00"
  dateLabel: string; // e.g. "12月20日 周日"
}

const WEEKDAYS_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function getJstTimeParts(now: Date = new Date()): JstTimeParts {
  // Shift epoch by +9 hours and read UTC fields so timezone is guaranteed UTC+9 everywhere
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const yy = String(jst.getUTCFullYear()).slice(-2);
  const mo = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mi = String(jst.getUTCMinutes()).padStart(2, "0");
  const wd = WEEKDAYS_CN[jst.getUTCDay()];

  return {
    hudText: `${yy}/${mo}/${dd} ${hh}:${mi}`,
    hhmm: `${hh}:${mi}`,
    dateLabel: `${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日 ${wd}`,
  };
}
