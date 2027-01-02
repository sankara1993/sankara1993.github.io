// Pure health maths: 14-day normals, readiness, weekly minutes.
const Health = (() => {
  const SPAN = 14, MIN = 7;
  const add = (s, k) => { const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + k)); return t.toISOString().slice(0, 10); };
  // Average and normal range (one standard deviation each side). Needs at least 7 readings.
  function norm(values) {
    const v = values.filter(Number.isFinite); if (v.length < MIN) return null;
    const avg = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / (v.length - 1));
    return { avg, sd, lo: avg - sd, hi: avg + sd, n: v.length };
  }
  // The last 14 days that have a reading, so a gap in the data never wipes out the normal.
  const within = (days, end) => days.filter(d => d.date <= end && ['sleep', 'hrv', 'rhr'].some(k => Number.isFinite(d[k]))).slice(-SPAN);

  // Watches give no readiness score, so this is an estimate: 70 is a normal day for this person, and each
  // standard deviation from the 14-day average moves it, HRV 40%, resting heart rate 30%, sleep 30%.
  const PARTS = [['hrv', .4, 1], ['rhr', .3, -1], ['sleep', .3, 1]];
  function readiness(days, date) {
    const day = days.find(d => d.date === date); if (!day) return null;
    const win = within(days, date); let sum = 0, weight = 0, used = 0;
    for (const [k, w, sign] of PARTS) {
      const n = norm(win.map(d => d[k])); if (!Number.isFinite(day[k]) || !n) continue;
      sum += w * sign * Math.max(-2, Math.min(2, (day[k] - n.avg) / (n.sd || 1))); weight += w; used++;
    }
    return used < 2 ? null : Math.round(Math.max(0, Math.min(100, 70 + 15 * sum / weight)));
  }
  const minutesOn = (workouts, date) => workouts.filter(w => w.start.startsWith(date)).reduce((s, w) => s + w.min, 0);
  const minutesIn = (workouts, from, to) => workouts.filter(w => w.start.slice(0, 10) >= from && w.start.slice(0, 10) <= to).reduce((s, w) => s + w.min, 0);

  // watchTo: last day the watch data covers. Volume stops there, so unrecorded days never count as zero.
  function baseline(days, workouts, end, watchTo = end) {
    const win = within(days, end), last = watchTo < end ? watchTo : end, dates = Array.from({ length: SPAN }, (_, i) => add(last, i + 1 - SPAN));
    return {
      from: win[0]?.date, to: end,
      sleep: norm(win.map(d => d.sleep)), hrv: norm(win.map(d => d.hrv)), rhr: norm(win.map(d => d.rhr)),
      ready: norm(win.map(d => readiness(days, d.date) ?? NaN)), volume: norm(dates.map(d => minutesIn(workouts, add(d, -6), d)))
    };
  }
  // Manual check-ins fill only what the watch has not recorded.
  function merge(health, checkins) {
    const by = Object.fromEntries((health?.days || []).map(d => [d.date, { ...d }])), workouts = [...(health?.workouts || [])];
    for (const [date, c] of Object.entries(checkins || {})) {
      const d = by[date] || (by[date] = { date });
      for (const k of ['sleep', 'hrv', 'rhr']) if (!Number.isFinite(d[k]) && Number.isFinite(c[k])) { d[k] = c[k]; d.manual = true; }
      if (Number.isFinite(c.battery)) d.battery = c.battery;
      if (c.mins > 0 && !workouts.some(w => w.start.startsWith(date))) workouts.push({ start: date + ' 12:00', kind: 'Training', min: c.mins, manual: true });
    }
    return { days: Object.values(by).sort((a, b) => (a.date < b.date ? -1 : 1)), workouts: workouts.sort((a, b) => (a.start < b.start ? -1 : 1)) };
  }
  return { add, norm, readiness, minutesOn, minutesIn, baseline, merge };
})();
