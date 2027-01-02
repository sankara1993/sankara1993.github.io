'use strict';
// Body tab. Pure maths first (also usable from node), then the page. Apple Watch has no readiness, sleep
// score, recovery time, body battery or stress score: those are estimates computed from real readings.
const BodyMath = (() => {
  const H = typeof Health !== 'undefined' ? Health : new Function(require('fs').readFileSync(__dirname + '/health.js', 'utf8') + ';return Health')();
  const SPAN = 14, MAX_HR = 192; // age-based estimate for the demo athlete
  const fin = Number.isFinite, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mean = a => { const v = a.filter(fin); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const day24 = s => { let v; try { v = JSON.parse(s); } catch { v = null; } return Array.from({ length: 24 }, (_, i) => (Array.isArray(v) && fin(v[i]) ? v[i] : null)); };
  const stamp = s => { const [y, m, d, h, i] = s.split(/[- T:]/).map(Number); return new Date(y, m - 1, d, h || 0, i || 0).getTime(); };
  // The person's own normal: the last 14 days that have this reading, at least 7.
  const normAt = (days, date, get) => H.norm(days.filter(d => d.date <= date && fin(get(d))).slice(-SPAN).map(get));

  // Watch readings (plus check-ins where the watch has none), sleep stages, and the hourly values.
  function build(health, body, checkins) {
    const { days, workouts } = H.merge(health, checkins), hours = {}, by = Object.fromEntries(days.map(d => [d.date, d]));
    for (const b of body?.days || []) {
      hours[b.date] = { hr: day24(b.hr), hrv: day24(b.hrv), steps: day24(b.steps), asleep: day24(b.asleep), moving: day24(b.moving) };
      const d = by[b.date]; if (d) for (const k of ['core', 'deep', 'rem', 'awake']) if (fin(b[k])) d[k] = b[k];
      if (d && typeof b.wake === 'string') d.wake = b.wake;
    }
    return { days, workouts, hours, watchTo: /^\d{4}-\d\d-\d\d/.exec(health?.exported)?.[0] || null };
  }

  const share = d => (d && d.sleep > 0 && fin(d.deep) && fin(d.rem) ? (d.deep + d.rem) / d.sleep : null);
  // 70 is a normal night, +15 per standard deviation: duration 50%, deep+REM share 30%, time awake (inverse) 20%.
  function sleepScore(days, date) {
    const day = days.find(d => d.date === date); if (!day || !fin(day.sleep)) return null;
    let sum = 0, weight = 0;
    for (const [get, w, sign] of [[d => d.sleep, .5, 1], [share, .3, 1], [d => d.awake, .2, -1]]) {
      const n = normAt(days, date, get), v = get(day); if (!n || !fin(v)) { if (w === .5) return null; continue; }
      sum += w * sign * clamp((v - n.avg) / (n.sd || 1), -2, 2); weight += w;
    }
    return Math.round(clamp(70 + 15 * sum / weight, 0, 100));
  }

  // Load: minutes x share of heart-rate reserve used. Null without a heart rate or a resting normal.
  function loads(days, workouts) {
    return workouts.map(w => {
      const n = normAt(days, w.start.slice(0, 10), d => d.rhr);
      return { ...w, load: n && fin(w.bpm) && fin(w.min) ? w.min * Math.max(.1, (w.bpm - n.avg) / (MAX_HR - n.avg)) : null };
    });
  }
  const last28 = (list, end) => list.filter(w => fin(w.load) && w.start.slice(0, 10) > H.add(end, -28) && w.start.slice(0, 10) <= end);
  function loadRatio(list, end) {
    const month = last28(list, end); if (month.length < 4) return null;
    const total = a => a.reduce((s, w) => s + w.load, 0);
    return total(month.filter(w => w.start.slice(0, 10) > H.add(end, -7))) / (total(month) / 4);
  }
  const band = r => (!fin(r) ? null : r < .8 ? 'light' : r <= 1.3 ? 'steady' : r <= 1.5 ? 'rising' : 'spike');
  // Hours a workout asks for: 24 h x its load against the usual, 6-48 h, a quarter longer when readiness is low.
  function need(list, w, low) {
    const usual = mean(last28(list, w.start.slice(0, 10)).map(x => x.load));
    return usual && fin(w.load) ? clamp(24 * w.load / usual, 6, 48) * (low ? 1.25 : 1) : null;
  }
  function recovery(list, low, now) {
    let best = null;
    for (const w of list) {
      const n = need(list, w, low); if (n === null) continue;
      const left = Math.max(0, (stamp(w.start) + w.min * 6e4 + n * 36e5 - now) / 36e5);
      if (!best || left >= best.left) best = { left, need: n, workout: w };
    }
    return best;
  }

  // One hour: share asleep, and what the awake share drains (quiet hours near resting charge a little).
  function hourUse(h, i, rhr) {
    const hr = h.hr[i], slept = (h.asleep[i] || 0) / 60; if (hr === null && !slept) return null;
    const over = hr === null ? null : hr - rhr, rate = over === null ? 2 : over < 5 && !h.moving[i] ? -.5 : 2 + .15 * over;
    return { slept, drain: (1 - slept) * rate };
  }
  function dayUse(days, hours, date) {
    const n = normAt(days, date, d => d.rhr); if (!n) return null;
    const use = Array.from({ length: 24 }, (_, i) => hourUse(hours[date], i, n.avg));
    const sum = k => use.reduce((s, u) => s + (u ? u[k] : 0), 0);
    if (!use.slice(0, 12).some(u => u?.slept)) return null; // watch not worn overnight: drain without charge would mislead
    return { date, use, slept: sum('slept'), drain: sum('drain') };
  }
  // Sleep charges at a rate that makes charge equal drain over the preceding 14 nights.
  function chargeRate(all, date) {
    const full = all.filter(d => d.slept > 0 && d.use.some((u, i) => i > 11 && u));
    let win = full.filter(d => d.date < date).slice(-SPAN); if (win.length < 7) win = full.slice(0, SPAN);
    const slept = win.reduce((s, d) => s + d.slept, 0);
    return win.length >= 7 && slept ? Math.max(0, win.reduce((s, d) => s + d.drain, 0)) / slept : null;
  }
  // Level 0-100 from 50 on the first day. Changes are differences of rounded levels, so they always add up.
  function battery(days, hours) {
    const all = Object.keys(hours).sort().map(d => dayUse(days, hours, d)).filter(Boolean), out = {};
    let level = 50;
    for (const d of all) {
      const k = chargeRate(all, d.date); if (k === null) continue;
      const start = Math.round(level), change = d.use.map(u => {
        if (!u) return null;
        const before = Math.round(level); level = clamp(level + k * u.slept - u.drain, 0, 100); return Math.round(level) - before;
      });
      const last = change.reduce((a, c, i) => (c === null ? a : i), -1); if (last < 0) continue;
      const charged = change.reduce((s, c) => s + (c > 0 ? c : 0), 0), drained = change.reduce((s, c) => s + (c < 0 ? -c : 0), 0);
      out[d.date] = { change, start, end: Math.round(level), charged, drained, net: charged - drained, last };
    }
    return out;
  }

  const quiet = (h, i) => h.hr[i] !== null && !h.asleep[i] && !h.moving[i] && h.steps[i] !== null && h.steps[i] < 500;
  function quietNorm(hours, date) {
    const win = Object.keys(hours).filter(d => d <= date).sort().map(d => hours[d].hr.filter((v, i) => quiet(hours[d], i))).filter(v => v.length).slice(-SPAN);
    return win.length < 7 ? null : H.norm(win.flat());
  }
  // 30 is this person's typical quiet waking hour, +15 per standard deviation of heart rate.
  function stress(hours, date) {
    const h = hours[date]; if (!h) return null;
    const n = quietNorm(hours, date), list = h.hr.map((hr, i) => {
      if (h.asleep[i]) return { score: null, why: 'asleep' };
      if (hr === null) return { score: null, why: 'no reading' };
      if (!quiet(h, i)) return { score: null, why: 'moving' };
      return n ? { score: Math.round(clamp(30 + 15 * (hr - n.avg) / (n.sd || 1), 0, 100)), hr } : { score: null, why: 'normal still building' };
    });
    return { hours: list, avg: mean(list.map(x => x.score)) };
  }
  const stressName = v => (v < 40 ? 'Low' : v <= 60 ? 'Medium' : 'High');

  return { H, mean, normAt, build, share, sleepScore, loads, loadRatio, band, need, recovery, battery, stress, stressName };
})();
if (typeof module !== 'undefined') module.exports = BodyMath;

if (typeof window !== 'undefined') window.Body = (() => {
  const M = BodyMath, H = M.H, fin = Number.isFinite;
  const B = { health: null, body: null, checkins: {}, extra: {}, ready: false, failed: false, range: 'day', bat: 'day' }, html = {};
  const F = () => window.Fuel, el = id => document.getElementById(id);
  const hm = v => { const m = Math.round(Math.abs(v) * 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${F().two(m % 60)}m`; };
  const date = (d, o = { month: 'short', day: 'numeric' }) => F().parse(d).toLocaleDateString('en-US', o);
  const short = d => date(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const hourName = i => `${i % 12 || 12} ${i < 12 ? 'AM' : 'PM'}`;
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v * 10) / 10);
  const NAMES = { clear: 'All clear ✓', 'left-calf': 'Left calf', 'right-knee': 'Right knee', hamstrings: 'Hamstrings', achilles: 'Achilles', hip: 'Hip' };
  const RANGES = { day: [1, 'Day'], week: [7, 'Week'], month: [30, 'Month'] };
  const waiting = () => (B.failed || F().S.db === null ? 'Not available in this view' : 'Loading…');
  const pills = () => { const p = B.extra[F().today()]?.physio; return Array.isArray(p) ? p.filter(k => Object.hasOwn(NAMES, k)) : []; };
  const list = a => a.map(k => NAMES[k].toLowerCase()).join(' and ');

  /* ---------- numbers ---------- */
  function model() {
    const t = F().today(), x = M.build(B.health, B.body, B.checkins);
    const have = x.days.filter(d => d.date <= t && (['sleep', 'hrv', 'rhr'].some(k => fin(d[k])) || x.hours[d.date]?.hr.some(fin))).map(d => d.date);
    const end = have[have.length - 1] || null, bat = M.battery(x.days, x.hours), load = M.loads(x.days, x.workouts), cache = {};
    const stressOn = d => (d in cache ? cache[d] : (cache[d] = M.stress(x.hours, d)));
    const scored = x.days.filter(d => d.date <= t && H.readiness(x.days, d.date) !== null), rday = scored[scored.length - 1]?.date || null;
    const base = rday ? H.baseline(x.days, x.workouts, rday, x.watchTo || undefined) : null, r = rday ? H.readiness(x.days, rday) : null;
    const age = rday ? Math.round((F().parse(t) - F().parse(rday)) / 864e5) : null, n = base?.ready;
    const state = !rday ? 'none' : age > 1 ? 'stale' : !n ? 'building' : r >= Math.round(n.hi) ? 'primed' : r <= Math.round(n.lo) ? 'low' : 'ready';
    return { ...x, t, end, bat, load, stressOn, rday, base, r, age, state, by: Object.fromEntries(x.days.map(d => [d.date, d])) };
  }
  const span = (X, range) => Array.from({ length: RANGES[range][0] }, (_, i) => H.add(X.end, i + 1 - RANGES[range][0]));
  // Day: the latest day that has this value. Week and month: the average of the days that have it.
  function pick(X, get, range = B.range) {
    if (!X.end) return null;
    if (range === 'day') { for (let i = 0, d = X.end; i < 60; i++, d = H.add(d, -1)) { const v = get(d); if (fin(v)) return { v, date: d, n: 1 }; } return null; }
    const v = span(X, range).map(get).filter(fin); return v.length ? { v: M.mean(v), date: X.end, n: v.length } : null;
  }
  const tagFor = (p, range = B.range) => (!p ? 'no reading' : range === 'day' ? short(p.date) : `${RANGES[range][0]}-day average`);
  const col = k => X => d => X.by[d]?.[k];
  const gets = X => ({ ready: d => H.readiness(X.days, d) ?? NaN, score: d => M.sleepScore(X.days, d) ?? NaN, sleep: col('sleep')(X), hrv: col('hrv')(X), rhr: col('rhr')(X), share: d => M.share(X.by[d]) ?? NaN, ratio: d => (X.watchTo ? M.loadRatio(X.load, d < X.watchTo ? d : X.watchTo) : null) ?? NaN, stress: d => X.stressOn(d)?.avg ?? NaN });

  /* ---------- drawing helpers ---------- */
  function set(id, out) {
    if (html[id] === out) return;
    const box = el(id), a = document.activeElement, key = a && box.contains(a) ? a.dataset.body : null;
    box.innerHTML = html[id] = out;
    if (key) box.querySelector(`[data-body="${key}"]`)?.focus({ preventScroll: true });
  }
  const seg = (name, on, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(RANGES).map(([k, [, t]]) => `<button data-body="${name}:${k}" aria-pressed="${k === on}">${t}</button>`).join('')}</div>`;
  const q = (k, name) => `<button class="bd-q" data-body="why:${k}" aria-label="What ${name} means">?</button>`;
  // + and − on the same 6x9 dot grid as Fuel.led, which has no sign glyphs.
  const SIGN = { '+': [0, 0, 12, 12, 63, 12, 12, 0, 0], '−': [0, 0, 0, 0, 63, 0, 0, 0, 0] };
  function sign(ch, color, size) {
    const dots = SIGN[ch].flatMap((row, r) => Array.from({ length: 6 }, (_, c) => `<circle cx="${(c + .5) * size}" cy="${(r + .5) * size}" r="${size * .4}" fill="${row >> (5 - c) & 1 ? color : 'color-mix(in srgb,var(--ink) 9%,transparent)'}"/>`));
    return `<svg width="${6 * size}" height="${9 * size}" viewBox="0 0 ${6 * size} ${9 * size}" aria-hidden="true">${dots.join('')}</svg>`;
  }

  /* ---------- header and readiness ---------- */
  function header(X) {
    const old = X.watchTo ? Math.round((F().parse(X.t) - F().parse(X.watchTo)) / 864e5) : null;
    const dot = old === null ? 'none' : old > 1 ? 'old' : 'ok';
    const eye = !B.ready ? waiting() : X.watchTo ? `Apple Watch · data to ${short(X.watchTo)}` : 'Apple Watch · no export yet';
    const hrv = hrvState(X, pick(X, gets(X).hrv)?.v), flag = pills().filter(k => k !== 'clear');
    const lead = { primed: 'Primed to push', ready: 'Ready to train', building: 'Your normal is still building', low: 'Take it easier today', stale: `Last full reading ${X.age} days old`, none: 'Waiting for your first readings' }[X.state];
    const tail = flag.length ? `${list(flag)} flagged` : hrv && X.state !== 'stale' ? { Balanced: 'HRV in your normal range', Low: 'HRV under your normal', High: 'HRV above your normal' }[hrv] : '';
    set('bd-top', `<div><p class="bd-eye"><i class="${dot}"></i>${eye}</p><div class="ttl"><h1>Body</h1><p class="bd-ital">${!B.ready ? waiting() : F().h(lead + (tail ? ` · ${tail}` : ''))}</p></div></div><div class="tools">${seg('range', B.range, 'Range')}<button class="pill dark" data-body="decode">Decode metrics</button></div>`);
  }
  const hrvState = (X, v) => { const n = X.base?.hrv || (X.end && M.normAt(X.days, X.end, d => d.hrv)); return !n || !fin(v) ? null : v < n.lo ? 'Low' : v > n.hi ? 'High' : 'Balanced'; };
  function synthesis(X) {
    if (!X.rday) return 'No readiness yet: it needs two of sleep, HRV and resting HR against 7 or more days. A 10-second check-in helps.';
    const d = X.by[X.rday], flag = pills().filter(k => k !== 'clear'), when = X.age === 0 ? 'Today' : X.age === 1 ? 'Yesterday' : date(X.rday, { weekday: 'long' });
    const said = [fin(d.hrv) && `HRV ${Math.round(d.hrv)} ms`, fin(d.rhr) && `resting HR ${d.rhr}`, fin(d.sleep) && `sleep ${hm(d.sleep)}`].filter(Boolean).join(', ');
    const advice = flag.length ? `You flagged your ${list(flag)}: skip running and jumping, and ease off or stop if it hurts.` : { primed: 'Good day to add a little, on a climb or a lift.', ready: 'Train as planned.', building: 'Too few days to compare yet, so go by feel and keep it easy if you feel off.', low: 'Keep it light today.', stale: 'Too old to steer today; add a check-in.' }[X.state];
    return `${when} (${date(X.rday)}${d.manual ? ', partly typed in' : ''}): ${said}. ${advice}`;
  }
  function readiness(X) {
    const p = pick(X, gets(X).ready), n = X.base?.ready;
    const [tone, word] = { primed: ['lime', 'Primed to push'], ready: ['lime', 'Ready to train'], building: ['grey', 'Normal still building'], low: ['amber', 'Take it easier'], stale: ['grey', 'Out of date'], none: ['grey', 'No reading'] }[X.state];
    const avg = B.range !== 'day' && p && n && X.state !== 'stale' ? (p.v >= Math.round(n.hi) ? ['lime', 'Above normal'] : p.v <= Math.round(n.lo) ? ['amber', 'Below normal'] : ['lime', 'In normal range']) : null;
    const [c, w] = avg || [tone, word];
    set('bd-ready', `<div class="bd-line"><span class="bd-cap">Training readiness</span><span class="bd-state ${c}">● ${w}</span></div>
      <div class="bd-score"><b class="num">${p ? Math.round(p.v) : '–'}</b><span>/ 100</span>${q('ready', 'readiness')}<small>estimate · ${tagFor(p)}${n ? ` · normal ${Math.round(n.lo)}–${Math.round(n.hi)}` : ''}</small></div>
      <p class="bd-say">${!B.ready ? waiting() : F().h(synthesis(X))}</p>`);
  }

  /* ---------- four cards and physio ---------- */
  const card = (name, value, unit, sub, est) => `<div class="bd-card"><p><span>${name}</span>${est ? '<em>estimate</em>' : ''}</p><b class="num">${value}${unit ? `<small>${unit}</small>` : ''}</b><span class="bd-sub">${sub}</span></div>`;
  function recoveryCard(X) {
    if (B.range !== 'day') {
      const v = X.end ? span(X, B.range) : [], needs = X.load.filter(w => v.includes(w.start.slice(0, 10))).map(w => M.need(X.load, w, false)).filter(fin);
      return card('Recovery time', needs.length ? Math.round(M.mean(needs)) : '–', needs.length ? ' h' : '', needs.length ? `average per workout, ${needs.length} in ${RANGES[B.range][0]} days` : 'no reading', true);
    }
    const r = M.recovery(X.load, X.state === 'low', Date.now());
    if (!r) return card('Recovery time', '–', '', 'no reading', true);
    const w = r.workout, of = `${F().h(w.kind)}, ${date(w.start.slice(0, 10), { weekday: 'short' })}`;
    return card('Recovery time', r.left > 0 ? Math.ceil(r.left) : 'Clear', r.left > 0 ? ' h left' : '', `${r.left > 0 ? 'after' : 'last:'} ${of}${X.watchTo < X.t ? `, data to ${date(X.watchTo)}` : ''}`, true);
  }
  function cards(X) {
    const g = gets(X), s = pick(X, g.score), sl = pick(X, g.sleep), ratio = pick(X, g.ratio), n = X.base?.hrv;
    const week = X.end ? span(X, 'week').map(g.hrv).filter(fin) : [], seven = week.length >= 4 ? M.mean(week) : null, status = hrvState(X, seven);
    set('bd-cards', card('Sleep score', s ? Math.round(s.v) : '–', s ? ' /100' : '', s ? `${sl ? hm(sl.v) + ' · ' : ''}${tagFor(s)}` : 'no reading', true) + recoveryCard(X) +
      card('HRV status, 7-day', status || '–', '', seven && n ? `7-day avg ${Math.round(seven)} ms · normal ${Math.round(n.lo)}–${Math.round(n.hi)}` : 'no reading (needs 4 of 7 nights)') +
      card('Acute load ratio', ratio ? ratio.v.toFixed(2) : '–', '', ratio ? `${M.band(ratio.v)} · ${B.range === 'day' ? `7 vs 28 days to ${date(X.watchTo < ratio.date ? X.watchTo : ratio.date)}` : tagFor(ratio)}` : 'no reading (needs 4 workouts)', true));
  }
  function note(X) {
    const p = pills(), flag = p.filter(k => k !== 'clear');
    if (!p.length) return 'How does your body feel today?';
    if (!flag.length) return { low: 'All clear noted. Readiness is low, so keep it light.', ready: 'All clear today. Train as planned.', primed: 'All clear today. Train as planned.' }[X.state] || 'All clear noted. There is not enough recent data to judge today, so go by feel.';
    const advice = flag.includes('right-knee') ? ' Leave running for another day.' : ' Choose work that does not load it.';
    return `${F().cap(list(flag))} flagged.${advice} Ease or stop if it hurts; get it looked at if it persists.`;
  }
  function physio(X) {
    const on = pills();
    set('bd-physio', `<div class="bd-line"><h2>Physio check-in</h2><span class="bd-badge">Feeds Physio AI</span></div>
      <div class="bd-pills" role="group" aria-label="Where does it feel sore today">${Object.entries(NAMES).map(([k, t]) => `<button class="${k}" data-body="pill:${k}" aria-pressed="${on.includes(k)}">${t}</button>`).join('')}</div>
      <p class="bd-note" role="status">${F().h(note(X))}</p>
      <div class="bd-line"><button class="bd-quiet" data-body="drawer">10-second check-in</button><button class="bd-quiet bd-go" data-body="physio">Ask Physio →</button></div>`);
  }

  /* ---------- body battery ---------- */
  function batteryData(X) {
    const p = pick(X, d => X.bat[d]?.end ?? NaN, B.bat); if (!p) return null;
    if (B.bat === 'day') return { ...X.bat[p.date], date: p.date, p };
    const days = span(X, B.bat).map(d => X.bat[d]).filter(Boolean), avg = k => Math.round(M.mean(days.map(d => d[k])));
    const change = Array.from({ length: 24 }, (_, i) => M.mean(days.map(d => d.change[i])));
    return { change, charged: avg('charged'), drained: avg('drained'), net: avg('charged') - avg('drained'), end: avg('end'), p, last: 23 };
  }
  function chart(d) {
    const max = Math.max(4, ...d.change.map(v => Math.abs(v || 0)));
    return `<div class="bd-chart" role="group" aria-label="Battery change by hour, midnight to 11 PM">${d.change.map((v, i) => {
      const say = `${hourName(i)}: ${v === null ? 'no reading' : signed(v) + '%'}`, h = v ? Math.max(6, Math.abs(v) / max * 100) : 0;
      return `<button data-body="bar:${i}" data-say="${say}" aria-label="${say}" title="${say}" class="${v === null ? 'bd-gap' : ''}"><span class="bd-u">${v > 0 ? `<i style="height:${h.toFixed(0)}%"></i>` : ''}</span><span class="bd-d">${v < 0 ? `<i style="height:${h.toFixed(0)}%"></i>` : ''}</span></button>`;
    }).join('')}</div><div class="bd-axis" aria-hidden="true"><span>12A</span><span>6A</span><span>12P</span><span>6P</span><span>11P</span></div>`;
  }
  function highlight(d) {
    const best = f => d.change.reduce((a, v, i) => (v !== null && f(v) > 0 && (a === null || f(v) > f(d.change[a])) ? i : a), null);
    const down = best(v => -v), up = best(v => v);
    return `${down === null ? 'No drain recorded' : `Biggest drain ${hourName(down)} ${signed(d.change[down])}`} · ${up === null ? 'no charge recorded' : `Biggest charge ${hourName(up)} ${signed(d.change[up])}`}`;
  }
  function batteryFoot(X, d) {
    const mine = B.checkins[X.t]?.battery, said = fin(mine) ? Math.round(mine) : null, today = d && B.bat === 'day' && d.date === X.t;
    const est = !d ? 'No watch estimate' : B.bat !== 'day' ? `Ends a day at ${d.end}% on average` : d.last < 23 ? `${d.end}% at ${hourName(d.last)}, last reading` : `Ends the day at ${d.end}%`;
    const alone = said !== null && !X.bat[X.t], level = alone ? said : d?.end;
    const text = alone ? `You said ${said}% today${d ? ` · estimate ${date(d.p.date)}: ${d.end}%` : ''}` : est + (said !== null ? ` · You said ${said}%${today ? '' : ' today'}` : '');
    const icon = `<svg width="30" height="15" viewBox="0 0 30 15" aria-hidden="true"><rect x="1" y="1" width="25" height="13" rx="4" fill="none" stroke="var(--ink)" stroke-opacity=".7" stroke-width="1.5"/><rect x="27.5" y="4.5" width="2.5" height="6" rx="1" fill="var(--ink)" opacity=".7"/>${fin(level) ? `<rect x="3.5" y="3.5" width="${Math.max(1, level / 5).toFixed(1)}" height="8" rx="2" fill="var(--acc)"/>` : ''}</svg>`;
    return `<div class="bd-foot">${icon}<span>${text}</span>${d ? `<b>Net ${signed(d.net)}</b>` : ''}</div>`;
  }
  function battery(X) {
    const d = X.end ? batteryData(X) : null, avg = B.bat !== 'day';
    const side = (title, ch, v, color, cap) => `<div><p class="bd-cap">${title}</p>${d ? `<div class="bd-led" role="img" aria-label="${title} ${ch}${v}">${sign(ch, color, 4.4)}${F().led(v, color, 4.4)}</div>` : '<p class="bd-none">no reading</p>'}<p class="bd-mini">${cap}</p></div>`;
    set('bd-bat', `<div class="bd-line bd-bh"><h2>Body Battery</h2>${q('battery', 'Body Battery')}<span class="bd-tag">Estimate</span>${seg('bat', B.bat, 'Battery range')}</div>
      <p class="bd-mini">${!B.ready ? waiting() : d ? (avg ? `${tagFor(d.p, B.bat)} · ${d.p.n} days with data` : short(d.date)) : 'No hourly watch data yet'}</p>
      <div class="bd-split">${side('Charged', '+', d?.charged, 'var(--ink)', avg ? '% a day, mostly asleep' : '% gained, mostly asleep')}${side('Drained', '−', d?.drained, 'var(--acc)', avg ? '% a day, awake and active' : '% used, awake and active')}</div>
      ${d ? chart(d) : '<div class="bd-chart bd-empty">The hourly chart appears once watch data is here.</div>'}
      <p class="bd-read" data-rest="${d ? highlight(d) : ''}">${d ? highlight(d) : ''}</p>${batteryFoot(X, d)}`);
  }

  /* ---------- bottom cards ---------- */
  function sleepCard(X) {
    const g = gets(X), dur = pick(X, g.sleep), was = pick(X, g.share), sh = was && dur && was.date !== dur.date ? null : was, C = 2 * Math.PI * 52, pct = sh ? Math.round(sh.v * 100) : null;
    const stage = k => pick(X, d => X.by[d]?.[k]);
    const ring = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" fill="none" stroke="color-mix(in srgb,var(--ink) 15%,transparent)" stroke-width="5"/>${pct === null ? '' : `<circle class="bd-gl" cx="60" cy="60" r="52" fill="none" stroke="var(--acc)" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(C * sh.v).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/>`}</svg>`;
    const split = [['deep', 'Deep'], ['rem', 'REM'], ['core', 'Core'], ['awake', 'Awake']].map(([k, t]) => { const v = stage(k); return `<span><em>${t}</em>${v && sh ? hm(v.v) : '–'}</span>`; }).join('');
    set('bd-sleep', `<div class="bd-line"><h2>Sleep</h2><span class="bd-frost">${sh ? 'Restorative' : 'No stages'}</span></div>
      <div class="bd-sl"><div class="bd-ring" role="img" aria-label="${pct === null ? 'No sleep stage reading' : `${pct} percent of sleep was deep or REM`}">${ring}<div>${pct === null ? '<small>no reading</small>' : F().led(pct + '%', 'var(--ink)', 2.6)}</div></div>
      <div><p class="bd-big num">${dur ? hm(dur.v) : '–'}</p><p class="bd-mini">asleep · ${tagFor(dur)}</p><div class="bd-stages">${split}</div></div></div>
      <p class="bd-mini">${was && !sh ? 'Typed sleep has no stages; those need the watch' : 'Ring: measured deep + REM share'}</p>`);
  }
  // A smooth line through the points; control points are clamped so it never overshoots.
  function smooth(p) {
    return p.reduce((out, [x, y], i) => {
      if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const b = p[i - 1], a = p[i - 2] || b, e = p[i + 1] || p[i], lo = Math.min(b[1], y), hi = Math.max(b[1], y), clip = v => Math.max(lo, Math.min(hi, v)).toFixed(1);
      return `${out}C${(b[0] + (x - a[0]) / 6).toFixed(1)} ${clip(b[1] + (y - a[1]) / 6)} ${(x - (e[0] - b[0]) / 6).toFixed(1)} ${clip(y - (e[1] - b[1]) / 6)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }, '');
  }
  function trend(X, n) {
    const days = span(X, B.range === 'month' ? 'month' : 'week'), v = days.map(gets(X).hrv), seen = v.filter(fin);
    if (!seen.length) return '<p class="bd-none">no reading</p>';
    const lo = Math.min(...seen, n ? n.lo : Infinity) - 4, hi = Math.max(...seen, n ? n.hi : -Infinity) + 4, W = 200, T = 80;
    const y = a => T - (a - lo) / (hi - lo) * T, runs = [[]];
    v.forEach((a, i) => (fin(a) ? runs[runs.length - 1].push([i / (days.length - 1) * W, y(a)]) : runs.push([])));
    const paths = runs.filter(r => r.length).map(r => (r.length < 2 ? `<path d="M${r[0][0]} ${r[0][1]}h.1" class="ln" stroke-width="5"/>` : `<path d="${smooth(r)}L${r[r.length - 1][0]} ${T}L${r[0][0]} ${T}Z" fill="url(#bd-area)"/><path d="${smooth(r)}" class="ln"/>`)).join('');
    return `<svg viewBox="0 0 ${W} ${T}" preserveAspectRatio="none" role="img" aria-label="HRV over ${days.length} days: ${days.map((d, i) => `${date(d)} ${fin(v[i]) ? Math.round(v[i]) : 'no reading'}`).join(', ')}"><defs><linearGradient id="bd-area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--acc)" stop-opacity=".55"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>${n ? `<rect x="0" y="${y(n.hi).toFixed(1)}" width="${W}" height="${(y(n.lo) - y(n.hi)).toFixed(1)}" fill="var(--ink)" opacity=".14"/>` : ''}${paths}</svg>`;
  }
  function hrvCard(X) {
    const g = gets(X), v = pick(X, g.hrv), r = pick(X, g.rhr), n = X.base?.hrv || (X.end && M.normAt(X.days, X.end, d => d.hrv)), status = v ? hrvState(X, v.v) : null;
    set('bd-hrv', `<div class="bd-line"><h2>HRV &amp; pulse</h2><span class="bd-frost">${status || 'No reading'}</span></div>
      <p class="bd-mini">${v ? Math.round(v.v) + ' ms' : 'no'} HRV · ${r ? Math.round(r.v) + ' bpm' : 'no'} RHR${r && v && r.date !== v.date ? ` (${date(r.date)})` : ''} · ${tagFor(v)}</p>
      <div class="bd-hr"><div>${v ? F().led(Math.round(v.v), 'var(--acc)', 5) : '<p class="bd-none">no reading</p>'}<p class="bd-mini">ms</p></div><div class="bd-trend">${X.end ? trend(X, n) : ''}</div></div>
      <p class="bd-mini">Last ${B.range === 'month' ? 30 : 7} days${n ? ` · band: normal ${Math.round(n.lo)}–${Math.round(n.hi)}` : ''}</p>`);
  }
  const tint = v => (v < 25 ? 'var(--s1)' : v < 40 ? 'var(--s2)' : v <= 60 ? 'var(--s3)' : 'var(--s4)');
  function orb(v, at, say, key) {
    if (!fin(v)) return `<button class="bd-faint" data-body="orb:${key}" data-say="${say}" aria-label="${say}" title="${say}" style="left:${at}%"></button>`;
    const size = Math.round(12 + v * .22), top = Math.round(78 - v * .62);
    return `<button class="bd-orb" data-body="orb:${key}" data-say="${say}" aria-label="${say}" title="${say}" style="left:${at}%;top:${top}%;width:${size}px;height:${size}px;--c:${tint(v)}"></button>`;
  }
  function orbs(X) {
    if (B.range === 'day') {
      const d = pick(X, gets(X).stress); if (!d) return null;
      return { p: d, axis: ['12A', '12P', '11P'], html: X.stressOn(d.date).hours.map((h, i) => orb(h.score ?? NaN, (i + .5) / .24, h.score === null ? `${hourName(i)}: not scored, ${h.why}` : `${hourName(i)}: ${h.score}, ${M.stressName(h.score).toLowerCase()} stress, ${Math.round(h.hr)} bpm`, i)).join('') };
    }
    const days = span(X, B.range), p = pick(X, gets(X).stress); if (!p) return null;
    return { p, axis: [date(days[0]), '', date(days[days.length - 1])], html: days.map((d, i) => { const v = X.stressOn(d)?.avg; return orb(v ?? NaN, (i + .5) / days.length * 100, `${short(d)}: ${fin(v) ? `${Math.round(v)} average` : 'no scored hours'}`, i); }).join('') };
  }
  function stressCard(X) {
    const o = X.end ? orbs(X) : null, mine = B.extra[X.t]?.stress, said = fin(mine) ? `You said ${Math.round(mine)}/5` : '';
    const pill = o ? `${Math.round(o.p.v)} avg · ${M.stressName(Math.round(o.p.v))} stress` : said ? `${said} today` : 'No reading';
    const rest = B.range === 'day' ? 'Hover or tap an orb for that hour' : 'Hover or tap an orb for that day';
    set('bd-stress', `<div class="bd-line"><h2>Daily stress</h2><span class="bd-frost">${pill}</span></div>
      <p class="bd-mini">estimate from quiet heart rate · ${o ? tagFor(o.p) : 'no reading'}${o && said ? ` · ${said} today` : ''}</p>
      ${o ? `<div class="bd-orbs">${o.html}</div><div class="bd-axis" aria-hidden="true">${o.axis.map(a => `<span>${a}</span>`).join('')}</div>` : '<div class="bd-orbs bd-empty">Needs 7 days of quiet waking heart rate.</div>'}
      <p class="bd-read" data-rest="${o ? rest : ''}">${o ? rest : ''}</p>`);
  }

  /* ---------- popover, dialogs, Physio ---------- */
  const range = (n, unit = '', f = Math.round) => (n ? `${f(n.lo)} to ${f(n.hi)}${unit}` : 'not enough days yet');
  function meanings(X) {
    const n = k => X.end && M.normAt(X.days, X.end, k), b = X.base;
    const of = get => X.end && H.norm(Array.from({ length: 40 }, (_, i) => get(H.add(X.end, -i))).filter(fin).slice(0, 14));
    return {
      ready: ['Training readiness (estimate)', 'Apple Watch has no readiness score. 70 is your normal day; HRV counts 40%, resting heart rate 30%, sleep 30%, each against your own 14 days.', range(b?.ready)],
      score: ['Sleep score (estimate)', '70 is your normal night. Duration 50%, deep + REM share 30%, time awake 20% (less is better).', range(of(gets(X).score))],
      sleep: ['Sleep and stages', 'Time asleep as the watch recorded it. Restorative share is deep plus REM.', range(b?.sleep, '', hm)],
      hrv: ['HRV', 'Variation between heartbeats overnight (SDNN). Status compares a 7-day average with your normal.', range(b?.hrv || n(d => d.hrv), ' ms')],
      rhr: ['Resting heart rate', 'Reported by the watch. Lower than or level with your normal is usual when recovered.', range(b?.rhr || n(d => d.rhr), ' bpm')],
      recovery: ['Recovery time (estimate)', '24 hours times a workout’s load against your usual workout, between 6 and 48 hours, a quarter longer when readiness is low.', 'compared with your last 28 days of workouts'],
      load: ['Acute load ratio (estimate)', 'Load is minutes times the share of heart-rate reserve used. Last 7 days against the 28-day weekly average: under 0.8 light, 0.8–1.3 steady, 1.3–1.5 rising, over 1.5 spike.', `${range(of(gets(X).ratio), '', v => v.toFixed(2))}`],
      battery: ['Body Battery (estimate)', 'Sleep charges; being awake drains, faster as heart rate rises. A normal night refills a normal day. It is not an Apple or Garmin score.', `end of day ${range(of(d => X.bat[d]?.end), '%')}`],
      stress: ['Stress (estimate)', 'Only quiet waking hours. 30 is your typical quiet hour; higher heart rate scores higher. Under 40 low, 40–60 medium, over 60 high. It cannot tell mental stress from caffeine, heat or illness.', `daily average ${range(of(gets(X).stress))}`]
    };
  }
  const readingRow = ([name, what, norm]) => `<li><b>${name}</b><br>${what}<br><span class="mute">Your normal: ${norm}</span></li>`;
  function why(k, btn) {
    const p = el('bd-pop'); if (p.dataset.k === k && !p.hidden) { p.hidden = true; return; }
    const [name, what, norm] = meanings(model())[k];
    p.innerHTML = `<b>${name}</b><p>${what}</p><small>Your normal: ${norm}</small>`; p.dataset.k = k; p.hidden = false;
    const r = btn.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
    p.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.right - w / 2)) + 'px';
    p.style.top = Math.max(10, r.bottom + h + 8 > innerHeight ? r.top - h - 8 : r.bottom + 8) + 'px';
  }
  function decode() {
    F().open('Decode metrics', `<p class="mute">Estimates are worked out on this page from sample watch data. Normals are your own last 14 days with readings. Educational coaching only, not medical advice.</p><ul class="bd-dl">${Object.values(meanings(model())).map(readingRow).join('')}</ul>`);
  }
  async function askPhysio() {
    const f = F(), run = f.sample(); if (!run) return f.toast('Claude is not available in this view');
    const X = model(), d = X.rday && X.by[X.rday], flag = pills();
    f.open('Physio', `<p class="mute">${f.h(note(model()))}</p><div id="answer" role="status">Thinking…</div>`);
    const out = el('answer'), data = { date: X.t, goal: 'Get stronger', todays_check_in: flag.length ? flag.map(k => NAMES[k].replace(' ✓', '')) : 'not filled in', readiness_estimate: X.r, reading_date: X.rday, latest_reading: d ? { sleep_hours: d.sleep, hrv_ms: d.hrv, resting_hr: d.rhr } : 'none', load_ratio_estimate: pick(X, gets(X).ratio, 'day')?.v ?? null, recent_workouts: X.workouts.slice(-6).map(({ start, kind, min, bpm }) => ({ start, kind, min, bpm })) };
    try {
      const r = await run(`You are the Physio on this person's coaching team. Plain English, under 110 words, no markdown, no hype. Say what to do today given the check-in. Stay conservative: ease or stop if it hurts, get it looked at if it persists. No diagnosis. Never invent a reading; say when one is missing or old.\nData: ${JSON.stringify(data)}`, { modelTier: 'default', cache: false, onText: ({ text }) => { out.textContent = text; } });
      out.textContent = r.text;
    } catch (e) { console.error(e); out.textContent = e?.code === 'rate_limited' ? 'Claude is busy right now. Try again in a minute.' : 'No answer came back. Try again.'; }
  }

  /* ---------- check-in drawer and saving ---------- */
  const radios = (name, values, on, unit) => `<div class="bt">${values.map(v => `<label><input type="radio" name="${name}" value="${v}" ${on === v ? 'checked' : ''}><span>${v}${unit}</span></label>`).join('')}</div>`;
  const field = (id, label, lo, hi, v) => `<label for="${id}">${label}<input id="${id}" type="number" inputmode="numeric" min="${lo}" max="${hi}" value="${fin(v) ? v : ''}"></label>`;
  function drawer() {
    const f = F(), t = f.today(); if (f.db() && !B.ready) return f.toast('Still loading, try again in a moment');
    const c = B.checkins[t] || {}, mins = fin(c.sleep) ? Math.round(c.sleep * 60) : null;
    f.open('10-second check-in', `<p class="mute">Copy last night from the Health app. Leave blank what you don’t have. Watch readings always win over typed ones.</p><form id="bd-form"><div class="ci">
      ${field('bd-h', 'Sleep, hours', 0, 16, mins === null ? null : Math.floor(mins / 60))}${field('bd-m', 'Sleep, minutes', 0, 59, mins === null ? null : mins % 60)}${field('bd-v', 'Overnight HRV, ms', 5, 250, c.hrv)}${field('bd-r', 'Resting HR, bpm', 30, 120, c.rhr)}</div>
      <fieldset><legend>Battery: how charged do you feel?</legend>${radios('bd-bat', [20, 40, 60, 80, 100], c.battery, '%')}</fieldset>
      <fieldset><legend>Stress, 1 calm to 5 very stressed</legend>${radios('bd-st', [1, 2, 3, 4, 5], B.extra[t]?.stress, '')}</fieldset>
      <div class="acts"><button type="button" class="pill" data-close>Cancel</button><button class="pill dark">Save check-in</button></div></form>`).classList.add('drawer');
    el('bd-form').onsubmit = ev => { ev.preventDefault(); submit(t); };
  }
  function typed() {
    const g = id => (el(id).value === '' ? null : Number(el(id).value)), out = {}, h = g('bd-h'), m = g('bd-m');
    if ((h || 0) + (m || 0) > 0) out.sleep = Math.round(((h || 0) + (m || 0) / 60) * 100) / 100;
    for (const [k, id] of [['hrv', 'bd-v'], ['rhr', 'bd-r']]) if (g(id) !== null) out[k] = g(id);
    const bat = document.querySelector('[name=bd-bat]:checked'); if (bat) out.battery = Number(bat.value);
    return out;
  }
  async function submit(t) {
    const f = F(), watch = typed(), st = document.querySelector('[name=bd-st]:checked');
    if (!Object.keys(watch).length && !st) return f.toast('Add at least one number first');
    const ok = await f.save(async () => {
      if (Object.keys(watch).length) await f.db().doc('checkins/' + t).set({ ...(B.checkins[t] || {}), ...watch, date: t, updated: Date.now() });
      if (st) await f.db().doc('body_checkins/' + t).set({ ...(B.extra[t] || {}), stress: Number(st.value), date: t, updated: Date.now() });
    });
    if (ok) { el('dlg').close(); f.toast('Check-in saved'); }
  }
  // Shows the tap at once, then saves; a failed save puts the old choice back.
  async function tap(k) {
    const f = F(), t = f.today(); if (f.db() && !B.ready) return f.toast('Still loading, try again in a moment');
    const before = B.extra[t], on = pills(), has = on.includes(k);
    const physio = has ? on.filter(x => x !== k) : k === 'clear' ? ['clear'] : [...on.filter(x => x !== 'clear'), k];
    const doc = { ...(before || {}), physio, date: t, updated: Date.now() };
    B.extra = { ...B.extra, [t]: doc }; render();
    if (!(await f.save(() => f.db().doc('body_checkins/' + t).set(doc))) && f.db()) { B.extra = { ...B.extra, [t]: before }; render(); }
  }

  /* ---------- page ---------- */
  function shell() {
    el('body').innerHTML = `<header id="bd-top" class="bd-head"></header><div class="bd-grid">
      <section class="bd-left" aria-label="Readiness"><div id="bd-ready"></div><div id="bd-cards"></div><article class="glass" id="bd-physio" aria-label="Physio check-in"></article></section>
      <article class="plum" id="bd-bat" aria-label="Body Battery"></article><article class="teal" id="bd-sleep" aria-label="Sleep"></article><article class="bd-moss" id="bd-hrv" aria-label="HRV and pulse"></article><article class="plum" id="bd-stress" aria-label="Daily stress"></article></div>
      <p class="bd-legal">Educational coaching only, not medical advice.</p><div id="bd-pop" role="dialog" aria-label="What this means" hidden></div>`;
  }
  function render() {
    if (!el('bd-top')) shell();
    const X = B.ready ? model() : { ...M.build(null, null, {}), t: F().today(), end: null, bat: {}, load: [], stressOn: () => null, rday: null, base: null, state: 'none', by: {} };
    for (const draw of [header, readiness, cards, physio, battery, sleepCard, hrvCard, stressCard]) try { draw(X); } catch (e) { console.error(draw.name, e); }
  }
  const redraw = () => { window.Mobile?.refresh(); if (F().S.nav === 'Body') render(); };
  function act(cmd, btn) {
    const [k, v] = cmd.split(':');
    if (k !== 'why') el('bd-pop').hidden = true;
    if (k === 'range') { B.range = B.bat = v; render(); }
    else if (k === 'bat') { B.bat = v; render(); }
    else if (k === 'why') why(v, btn);
    else if (k === 'pill') tap(v);
    else if (k === 'decode') decode();
    else if (k === 'drawer') drawer();
    else if (k === 'physio') askPhysio();
    else read(btn);
  }
  // Bars and orbs put their reading in the line under the chart.
  function read(btn) { const line = btn.closest('article')?.querySelector('.bd-read'); if (line) line.textContent = btn.dataset.say || line.dataset.rest; }
  document.addEventListener('click', ev => { const b = ev.target.closest('[data-body]'); if (b && !b.disabled) act(b.dataset.body, b); else if (el('bd-pop') && !ev.target.closest('#bd-pop')) el('bd-pop').hidden = true; });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && el('bd-pop')) el('bd-pop').hidden = true; });
  for (const type of ['mouseover', 'focusin']) document.addEventListener(type, ev => { const b = ev.target.closest?.('#body [data-say]'); if (b) read(b); });
  for (const type of ['mouseout', 'focusout']) document.addEventListener(type, ev => { const b = ev.target.closest?.('#body [data-say]'); if (b && b !== document.activeElement) { const line = b.closest('article').querySelector('.bd-read'); line.textContent = line.dataset.rest; } });

  // Its own loading and failed state, so a problem here never marks Fueling or Overview as offline.
  function connect(db) {
    const got = new Set(), from = H.add(F().today(), -60), map = s => Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
    const seen = (k, s) => { if (!s.metadata.fromCache) got.add(k); B.ready = got.size === 4; redraw(); };
    const lost = e => { console.error(e); if (!B.failed) { B.failed = true; redraw(); if (F().S.nav === 'Body') F().toast('Body data could not load. Reload to try again.'); } };
    db.doc('overview/health').onSnapshot(s => { B.health = s.exists ? s.data() : null; seen('health', s); }, lost);
    db.doc('body/health').onSnapshot(s => { B.body = s.exists ? s.data() : null; seen('body', s); }, lost);
    db.collection('checkins').where('date', '>=', from).onSnapshot(s => { B.checkins = map(s); seen('checkins', s); }, lost);
    db.collection('body_checkins').where('date', '>=', from).onSnapshot(s => { B.extra = map(s); seen('extra', s); }, lost);
  }
  return { connect, render, read: () => (B.ready ? model() : null), failed: () => B.failed, checkin: drawer };
})();
