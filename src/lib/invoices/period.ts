/** Invoice periods are a ROC year plus the even month that closes each two-month span, e.g. 11512. */
export function isPeriod(value: string) {
  return /^\d{3}(02|04|06|08|10|12)$/.test(value);
}

/** Today's date in Taiwan, whatever the server or device timezone is. */
export function taiwanToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function periodOf(date: string) {
  const [year, month] = date.split("-").map(Number);
  return `${year - 1911}${String(Math.ceil(month / 2) * 2).padStart(2, "0")}`;
}

/** The period containing `date`, followed by the ones before it. */
export function recentPeriods(date: string, count = 6) {
  const [year, month] = date.split("-").map(Number);
  const closing = year * 12 + Math.ceil(month / 2) * 2;
  return Array.from({ length: count }, (_, index) => {
    const months = closing - index * 2 - 1;
    return `${Math.floor(months / 12) - 1911}${String((months % 12) + 1).padStart(2, "0")}`;
  });
}

export function periodRange(period: string) {
  const year = Number(period.slice(0, 3)) + 1911;
  const month = Number(period.slice(3));
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    from: `${year}-${pad(month - 1)}-01`,
    to: `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`,
  };
}

/** Winning numbers are drawn on the 25th of the month after the period ends. */
export function isDrawn(period: string, today: string) {
  return today > shiftDate(periodRange(period).to, 25);
}

export function periodLabel(period: string) {
  const month = Number(period.slice(3));
  return `${Number(period.slice(0, 3)) + 1911} 年 ${month - 1}–${month} 月`;
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
