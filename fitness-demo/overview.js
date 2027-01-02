'use strict';
// Overview tab. Reads meals, targets and day types live from Fueling (window.Fuel) and never changes them,
// except when a planned meal is logged, which goes through Fueling's own save.
// Own storage: overview/health (watch summary), checkins/{date}, day_state/{date}.
window.Overview = (() => {
  const O = { health: null, checkins: {}, state: {}, ready: false, failed: false, range: 'week', who: null };
  const GOAL = '2027-12-31', WEEK_TARGET = 180; // minutes
  const SESSION = { kettlebell: { name: 'Kettlebells', mins: 25, span: '20–30 min', kinds: ['Strength'], easy: 'Light bell, 15–20 min' }, climbing: { name: 'Climbing', mins: 37.5, span: '30–45 min', kinds: ['Climbing'], easy: 'Easy routes only, 30 min' }, cardio: { name: 'Easy cardio', mins: 25, span: '20–30 min', kinds: ['Run', 'Walk'], easy: 'Walk, 20 min' } };
  const SLOT_MID = { breakfast: '09:00', lunch: '13:00', snack: '16:30', dinner: '19:30' };
  // The Murph plan decides the session on its days; Fueling's day type still sets the food.
  const murph = date => { try { return window.Training?.session?.(date) || null; } catch (e) { console.error(e); return null; } };
  const sessionOn = date => { const x = murph(date); return x ? (x.steps ? x : null) : SESSION[F().typeOf(F().dow(date))] || null; };
  const F = () => window.Fuel, el = id => document.getElementById(id);
  const hm = v => { const m = Math.round(Math.abs(v) * 60); return `${Math.floor(m / 60)}h ${F().two(m % 60)}m`; };
  const signed = (v, unit = '') => (Math.round(v) === 0 ? '±0' : (v > 0 ? '+' : '−') + Math.abs(Math.round(v))) + unit;
  const wday = (d, long) => F().parse(d).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short' });
  const median = a => { const v = [...a].sort(); return v[Math.floor(v.length / 2)]; };
  const minsOf = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };

  // What the watch recorded on a date, such as "Run" or "Climbing and walk". Empty until a session of 10+ minutes is in.
  const DID = { Strength: 'Kettlebell' };
  const kindsOn = (workouts, date) => [...new Set(workouts.filter(w => !w.manual && w.start.startsWith(date) && w.min >= 10).map(w => w.kind))];
  const didName = kinds => kinds.map(k => DID[k] || k).map((n, i) => (i ? n.toLowerCase() : n)).join(' and ');

  // The same, for the Fueling tab: null until something is recorded on that date.
  function did(date) { const { workouts } = Health.merge(O.health, O.checkins), kinds = kindsOn(workouts, date); return kinds.length ? { name: didName(kinds), kinds, min: Math.round(workouts.filter(w => !w.manual && w.min >= 10 && w.start.startsWith(date)).reduce((s, w) => s + w.min, 0)) } : null; }

  /* ---------- today's numbers ---------- */
  function model() {
    const f = F(), t = f.today(), { days, workouts } = Health.merge(O.health, O.checkins);
    const scored = days.filter(d => d.date <= t && Health.readiness(days, d.date) !== null), day = scored[scored.length - 1] || null;
    const watchTo = O.health?.exported?.slice(0, 10), base = day && Health.baseline(days, workouts, day.date, watchTo), r = day && Health.readiness(days, day.date);
    const age = day ? Math.round((f.parse(t) - f.parse(day.date)) / 864e5) : null, n = age !== null && age <= 1 ? base.ready : null, low = !!n && r <= Math.round(n.lo), high = !!n && r >= Math.round(n.hi);
    const known = date => date <= (watchTo || '') || workouts.some(w => w.start.startsWith(date)) || Number.isFinite(O.checkins[date]?.mins);
    const type = f.typeOf(f.dow(t)), st = O.state[t] || {}, ses = sessionOn(t), mur = murph(t);
    const kinds = kindsOn(workouts, t), did = didName(kinds), asPlanned = !!ses?.kinds && kinds.some(k => ses.kinds.includes(k));
    const mon = f.monday(t), week = Array.from({ length: 7 }, (_, i) => { const date = f.shift(mon, i); return { date, min: Health.minutesOn(workouts, date), known: known(date) }; });
    const logs = f.logsOn(t), food = logs.filter(f.isFood), sum = k => total(logs, k), target = f.targetFor(type);
    const eaten = { kcal: sum('kcal'), p: sum('p'), c: sum('c'), f: sum('f'), water: sum('water_ml') }, had = new Set(food.map(l => l.slot));
    return { t, days, workouts, day, base, r, low, high, age, fresh: age === 0, stale: age === null || age > 1, type, st, ses, mur, did, asPlanned, week, weekMin: week.reduce((s, d) => s + d.min, 0), food, eaten, target, had, trained: !!st.trained || !!mur?.done || workouts.some(w => w.start.startsWith(t)), mealsLeft: SLOTS.filter(s => !had.has(s)).length, watchTo, known, fed: f.S.ready.logs };
  }
  const waiting = () => (O.failed || F().S.db === null ? 'Not available in this view' : 'Loading…');
  const when = M => (M.fresh ? 'Today' : M.age === 1 ? 'Yesterday' : wday(M.day.date, true));

  function verdict(M) {
    if (!O.ready && (O.failed || F().S.db === null)) return { head: 'No numbers here.', sub: 'Saved data is not available.', text: '' };
    if (!O.ready) return { head: 'Good morning.', sub: 'Loading your numbers…', text: '' };
    if (!M.day) return { head: 'Start with a check-in.', sub: 'Readiness needs your numbers.', text: 'There is no watch data here yet. Your 14-day normal appears after 7 days of readings.' };
    const sub = `Readiness is ${M.r}%${M.fresh ? '.' : `, as of ${wday(M.day.date)}.`}`;
    if (M.stale) return { head: 'Check in first.', sub, text: `Your last full reading is from ${wday(M.day.date, true)}, too old to steer today. Add last night’s numbers for a fresh call.` };
    const b = M.base, d = M.day, z = (k, s) => (b[k] && Number.isFinite(d[k]) ? s * (d[k] - b[k].avg) / (b[k].sd || 1) : null);
    const say = { rhr: () => `resting HR was ${d.rhr} <span class="nw">(${signed(d.rhr - b.rhr.avg)} bpm)</span>`, hrv: () => `HRV was ${Math.round(d.hrv)} ms <span class="nw">(${signed((d.hrv / b.hrv.avg - 1) * 100, '%')})</span>`, sleep: () => `sleep was ${hm(d.sleep)} <span class="nw">(${signed((d.sleep - b.sleep.avg) * 60, ' min')})</span>` };
    const name = { rhr: 'resting HR', hrv: 'HRV', sleep: 'sleep' };
    const order = [['rhr', -1], ['hrv', 1], ['sleep', 1]].map(([k, s]) => [k, z(k, s)]).filter(x => x[1] !== null).sort((x, y) => (M.r > b.ready?.avg ? y[1] - x[1] : x[1] - y[1]));
    const rest = !M.ses, easy = M.low || M.st.easy, tweak = M.trained ? 'eat, drink and get to bed on time' : rest ? (M.low ? 'keep the rest day a real one' : 'rest as planned') : easy && M.ses.sayEasy ? M.ses.sayEasy : !easy && M.ses.say ? M.ses.say : easy ? { climbing: 'stick to easy routes for 30 min', kettlebell: 'use a lighter bell for 15–20 min', cardio: 'walk instead, 20 min' }[M.type] : M.high ? { climbing: 'try a couple of harder routes', kettlebell: 'go up a bell on one lift', cardio: 'keep it easy, stop if anything hurts' }[M.type] : { climbing: 'climb 30–45 min as planned', kettlebell: 'do your 20–30 min as planned', cardio: 'keep it easy, stop if anything hurts' }[M.type];
    const head = M.trained ? 'Training done, now recover.' : rest ? 'Rest day, keep it light.' : M.st.easy && !M.low ? 'Keep today easy.' : M.low ? 'Take today easier.' : M.high && !M.ses.calm ? 'Good day to push.' : 'Train as planned.';
    return { head, sub, text: `${when(M)}, ${order.slice(0, 2).map(([k]) => say[k]()).join(' and ')} vs your 14-day normal, so ${tweak}. Watch ${name[order[0][0]]} tomorrow.` };
  }

  /* ---------- cards ---------- */
  function top(M) {
    const f = F(), v = verdict(M), date = f.parse(M.t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const src = M.watchTo && M.watchTo < M.t ? ` · watch data to ${wday(M.watchTo)}, ${f.parse(M.watchTo).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
    const cta = !M.fresh ? ['checkin', 'Add today’s numbers'] : M.ses && M.low && !M.st.easy && !M.trained ? ['easy', 'Swap to easy'] : ['plan', 'See training plan'];
    el('ov-top').innerHTML = `<p class="eye">${date}${src}</p><h1>${v.head}</h1><p class="ital">${v.sub}</p>` + (M.st.dismissed || !O.ready ? '' : `<p class="call">${v.text}</p><div class="cta"><button class="pill dark" data-ov="${cta[0]}">${cta[1]}</button><button class="quiet" data-ov="dismiss">Dismiss</button></div>`);
  }

  function volume(M) {
    const f = F(), pct = Math.round(M.weekMin / WEEK_TARGET * 100), due = M.week.filter(d => d.date < M.t).reduce((s, d) => s + (sessionOn(d.date)?.mins || 0), 0);
    const late = M.week.some(d => d.date < M.t && !d.known), behind = Math.min(due, WEEK_TARGET), pill = !O.health ? 'No watch data' : late ? `Data to ${wday(M.watchTo)}` : M.weekMin >= WEEK_TARGET ? 'Target reached' : M.weekMin >= behind * .85 ? 'On track' : `${Math.round(behind - M.weekMin)} min behind`;
    const max = Math.max(45, ...M.week.map(d => d.min));
    el('ov-vol').innerHTML = `<div class="ch"><h2>Weekly volume</h2><span class="tp">${pill}</span></div>
      <div class="lednum">${f.led(Math.round(M.weekMin), 'var(--acc)', 4)}<span>min</span></div><p class="nw sm">of ${WEEK_TARGET} min · ${pct}%</p>
      <div class="vb">${M.week.map(d => `<span class="${d.date === M.t ? 'now' : ''}" title="${wday(d.date)}: ${d.known ? Math.round(d.min) + ' min' : 'no data'}"><i style="height:${Math.max(d.min ? 8 : 0, d.min / max * 100).toFixed(0)}%"></i><em>${wday(d.date)[0]}</em></span>`).join('')}</div>`;
  }

  // Fits a list of 0–1 points into a smooth path.
  function smooth(p) {
    return p.reduce((d, [x, y], i) => {
      if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const a = p[i - 2] || p[i - 1], b = p[i - 1], c = p[i], e = p[i + 1] || c, k = 1 / 6, lo = Math.min(b[1], c[1]), hi = Math.max(b[1], c[1]), clip = v => Math.max(lo, Math.min(hi, v));
      return `${d}C${(b[0] + (c[0] - a[0]) * k).toFixed(1)} ${clip(b[1] + (c[1] - a[1]) * k).toFixed(1)} ${(c[0] - (e[0] - b[0]) * k).toFixed(1)} ${clip(c[1] - (e[1] - b[1]) * k).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }, '');
  }
  const points = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v.filter(p => Array.isArray(p) && p.every(Number.isFinite)) : []; } catch { return []; } };

  function latest(M) {
    const f = F(), w = M.workouts.filter(x => !x.manual).pop(), left = Math.max(0, Math.round((f.parse(GOAL) - f.parse(M.t)) / 864e5));
    const chip = `<span class="chip lav" title="Goal date">${left} days to goal</span>`;
    if (!w) { el('ov-act').innerHTML = `<div class="ch"><h2>Latest</h2>${chip}</div><p class="mute none">${O.ready ? 'No workouts recorded yet' : waiting()}</p>`; return; }
    const route = points(w.route), trace = points(w.trace), W = 180, H = 84;
    let shape = '', label = '';
    if (route.length > 9) { const mx = Math.max(...route.map(p => p[0])), my = Math.max(...route.map(p => p[1])), k = Math.min(W / (mx || 1), H / (my || 1)) * .92; shape = route.map(([x, y]) => [(W - mx * k) / 2 + x * k, (H - my * k) / 2 + y * k]); label = 'GPS route'; }
    else if (trace.length > 4) { const ys = trace.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys); shape = trace.map(([x, y]) => [6 + x * (W - 12), H - 8 - (y - lo) / (hi - lo || 1) * (H - 16)]); label = 'Heart rate, start to finish'; }
    const pic = shape ? `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><defs><linearGradient id="ov-g"><stop stop-color="var(--ink)"/><stop offset="1" stop-color="var(--acc)"/></linearGradient></defs><path d="${route.length > 9 ? 'M' + shape.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') : smooth(shape)}" fill="none" stroke="url(#ov-g)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>${[[shape[0], 'var(--ink)'], [shape[shape.length - 1], 'var(--acc)']].map(([p, c]) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4.5" fill="var(--glass)" stroke="${c}" stroke-width="2.6"/>`).join('')}</svg><small class="mute">${label}</small>` : '';
    const pace = w.km && w.kind === 'Run' ? w.min / w.km : 0, s = Math.round(pace * 60);
    const one = pace ? `${w.km.toFixed(1)} km · ${Math.floor(s / 60)}:${f.two(s % 60)} /km` : `${Math.round(w.min)} min${w.kcal ? ` · ${f.n0(w.kcal)} kcal` : ''}`;
    const two = [w.bpm && `${f.n0(w.bpm)} avg bpm`, w.elev ? `${f.n0(w.elev)} m elev` : w.max && `${f.n0(w.max)} max`].filter(Boolean).join(' · ');
    el('ov-act').innerHTML = `<div class="ch"><h2>${f.h(w.kind)}</h2>${chip}</div><p class="sm mute nw">${f.shift(w.start.slice(0, 10), 6) >= M.t ? `${wday(w.start.slice(0, 10))} · ${f.nice(w.start.slice(11, 16))}` : f.parse(w.start.slice(0, 10)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</p><div class="shape">${pic}</div><p class="st nw"><b>${one}</b><br><span class="mute">${two}</span></p>`;
  }

  const TEAM = { coach: ['Coach', 'var(--card)', 'var(--acct)', '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>'], nutrition: ['Nutrition', 'var(--card)', 'var(--acct)', '<path d="M12 21c-5 0-7-4-7-8 0-3 2-5 4-5 1.500 0 2 .8 3 .8s1.500-.8 3-.8c2 0 4 2 4 5 0 4-2 8-7 8zM12 8c0-3 1-5 4-5"/>'], recovery: ['Recovery', 'var(--card)', 'var(--acct)', '<path d="M20 14A8.500 8.500 0 1 1 10 4a7 7 0 0 0 10 10z"/>'] };
  const stats = M => ({ coach: `${Math.round(M.weekMin)} of ${WEEK_TARGET} min`, nutrition: M.fed ? `${F().n0(Math.max(0, M.target.kcal - M.eaten.kcal))} kcal left` : 'Log not loaded', recovery: M.day && Number.isFinite(M.day.rhr) && M.base.rhr ? `RHR ${M.day.rhr}, ${signed(M.day.rhr - M.base.rhr.avg)}` : 'No reading yet' });
  function team(M) {
    const s = stats(M);
    el('ov-team').innerHTML = `<div class="ch"><h2>AI Team</h2><span class="tag2">${F().sample() ? '3 active' : 'Offline'}</span><button class="link" data-ov="hub">Open Hub ›</button></div>
      <div class="mates">${Object.entries(TEAM).map(([k, [name, bg, ink, path]]) => `<button data-ov="who:${k}" style="background:${bg}" aria-pressed="${O.who === k}"><span class="mi" style="color:${ink}">${F().icon(path)}</span><b>${name}</b><span class="nw sm">${s[k]}</span><span class="askl" style="color:${ink}">Ask →</span></button>`).join('')}</div>`;
    el('ov-q').placeholder = O.who ? `Ask ${TEAM[O.who][0]}…` : 'Ask Coach, Nutrition or Recovery...';
  }

  function hero(M) {
    const f = F(), n = M.base?.ready;
    if (!M.day) { el('ov-hero').innerHTML = `<div class="ch"><h2>Readiness</h2></div><p class="none">${O.ready ? 'No readings yet. A check-in takes 10 seconds.' : waiting()}</p><div><button class="pill" style="color:var(--ink)" data-ov="checkin">Check in</button></div>`; return; }
    const diff = n ? M.r - Math.round(n.avg) : 0, rel = n ? Math.round(diff / n.avg * 100) : 0, S0 = 225, SW = 270, at = v => S0 + SW * Math.min(100, Math.max(0, v)) / 100, d = M.day, b = M.base;
    const pill = (k, name, val, sub) => `<div class="hp"><button data-ov="${k === 'battery' ? 'checkin' : 'why:' + k}"><span>${name}</span><b class="nw">${val}</b><small class="nw">${sub}</small></button><button class="q" data-ov="why:${k}" aria-label="What ${name} means and how to improve it">?</button></div>`;
    const bat = M.days.find(x => x.date === M.t)?.battery;
    el('ov-hero').innerHTML = `<div class="ch"><h2>Readiness</h2><span class="tag">${M.fresh ? 'Today' : wday(d.date) + ' reading'}</span>${n ? `<span class="dl">${diff >= 0 ? '↗ +' : '↘ −'}${Math.abs(rel)}%</span>` : ''}</div>
      <div class="hm"><div>${f.led(M.r + '%', 'var(--ink)', 5.6)}<p class="of">OF 100</p><p>${n ? `${diff === 0 ? 'Level with' : `${Math.abs(diff)} points ${diff > 0 ? 'above' : 'below'}`} your ${b.from < f.shift(M.t, -20) ? 'last 14 recorded days' : '14-day normal'}` : 'Building your 14-day normal'}</p></div>
      <svg class="gauge" viewBox="0 0 160 160" role="img" aria-label="Readiness ${M.r} of 100${n ? `, your normal is ${Math.round(n.avg)}` : ''}"><defs><linearGradient id="ov-l" x1="0" y1="1" x2="1" y2="0"><stop stop-color="var(--acc)"/><stop offset="1" stop-color="var(--acc)"/></linearGradient></defs><g fill="none" stroke-linecap="round"><path d="${f.arc(80, 80, 66, S0, S0 + SW)}" stroke="color-mix(in srgb,var(--ink) 12%,transparent)" stroke-width="11"/>${n ? `<path d="${f.arc(80, 80, 66, at(n.lo), at(n.hi))}" stroke="color-mix(in srgb,var(--ink) 18%,transparent)" stroke-width="11"/>` : ''}<path d="${f.arc(80, 80, 66, S0, at(Math.max(1, M.r)))}" stroke="url(#ov-l)" stroke-width="11"/></g><text x="80" y="70" class="gl">NORMAL</text><text x="80" y="102" class="gn">${n ? Math.round(n.avg) : '–'}</text>${n ? `<text x="80" y="122" class="gr">${Math.round(n.lo)}–${Math.round(n.hi)}</text>` : ''}</svg></div>
      <div class="hps">${pill('hrv', 'HRV', Number.isFinite(d.hrv) ? Math.round(d.hrv) + ' ms' : '–', Number.isFinite(d.hrv) && b.hrv ? signed((d.hrv / b.hrv.avg - 1) * 100, '%') : 'No reading')}${pill('sleep', 'Sleep', Number.isFinite(d.sleep) ? hm(d.sleep) : '–', Number.isFinite(d.sleep) && b.sleep ? signed((d.sleep - b.sleep.avg) * 60, ' min') : 'No reading')}${pill('battery', 'Battery', Number.isFinite(bat) ? bat + '%' : 'Check in', Number.isFinite(bat) ? 'Your rating' : 'Not on watch')}</div>`;
  }

  function fuel(M) {
    const f = F(), e = M.eaten, t = M.target, frac = k => Math.min(1, e[k] / Math.max(1, t[k])), MAC = [['c', 'Carbs', 'var(--mc)', 'var(--line)'], ['p', 'Protein', 'var(--mp)', 'var(--line)'], ['f', 'Fats', 'var(--mf)', 'var(--line)']];
    const ring = MAC.map(([k, , on, off], i) => { const a = i * 120 + 8, v = frac(k); return `<path d="${f.arc(80, 80, 66, a, a + 104)}" stroke="${off}"/>${v > .01 ? `<path d="${f.arc(80, 80, 66, a, a + 104 * v)}" stroke="${on}"/>` : ''}`; }).join('');
    const wet = Math.min(1, e.water / Math.max(1, t.water)), y = 136 - 104 * wet, L = v => (v / 1000).toFixed(v % 100 ? 2 : 1);
    el('ov-fuel').innerHTML = `<div class="ch"><h2>Daily fueling</h2><span class="chip lime" title="Food targets follow your ${f.TYPES[M.type].name.toLowerCase()} day plan in Fueling">${f.h(M.did || f.TYPES[M.type].name)} day</span></div>
      <div class="fm"><svg class="ring" viewBox="0 0 160 160" role="img" aria-label="${M.fed ? `${f.n0(e.kcal)} of ${f.n0(t.kcal)} kcal, ${M.mealsLeft} meals left` : 'Food log not loaded'}"><g fill="none" stroke-width="15" stroke-linecap="round">${ring}</g><text x="80" y="80" class="rk">${M.fed ? f.n0(e.kcal) : '–'}</text><text x="80" y="98" class="rs">of ${f.n0(t.kcal)} kcal</text><text x="80" y="114" class="rs">${!M.fed ? 'Log not loaded' : M.mealsLeft ? `${M.mealsLeft} ${M.mealsLeft === 1 ? 'meal' : 'meals'} left` : 'All meals in'}</text></svg>
      <div class="bot"><svg viewBox="0 0 76 146" role="img" aria-label="Water ${L(e.water)} of ${L(t.water)} litres"><defs><linearGradient id="ov-w" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a9defa"/><stop offset="1" stop-color="#4a9fd8"/></linearGradient><clipPath id="ov-c"><rect x="8" y="26" width="60" height="114" rx="20"/></clipPath></defs><rect x="24" y="4" width="28" height="13" rx="5" fill="#cfe3f0"/><rect x="28" y="16" width="20" height="12" fill="#e6f1f8"/><rect x="8" y="26" width="60" height="114" rx="20" fill="#eef6fb"/>${wet > 0 ? `<g clip-path="url(#ov-c)"><path d="M0 ${y.toFixed(1)}q19-7 38 0t38 0V146H0Z" fill="url(#ov-w)"/></g>` : ''}<rect x="8" y="26" width="60" height="114" rx="20" fill="none" stroke="#fff" stroke-width="3"/><rect x="8" y="26" width="60" height="114" rx="20" fill="none" stroke="#b9d6e8" stroke-width="1.2"/><path d="M18 46v52" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/></svg><p><b class="nw">${M.fed ? L(e.water) + 'L' : '–'}</b><span class="nw mute">of ${L(t.water)}L</span></p></div></div>
      <div class="mb">${MAC.map(([k, name, on, off]) => `<div><p><span>${name}</span><span class="nw mute">${M.fed ? f.n0(e[k]) : '–'}/${f.n0(t[k])} g</span></p><div class="bar" style="background:${off}"><i style="width:${(frac(k) * 100).toFixed(1)}%;background:${on}"></i></div></div>`).join('')}</div>
      <button class="ft" data-ov="log"><span>Log meal or snack</span><span>›</span></button>`;
  }

  function load(M) {
    const f = F(), n = O.range === 'week' ? 7 : 28, list = Array.from({ length: n }, (_, i) => { const date = f.shift(M.t, i + 1 - n); return { date, min: Health.minutesOn(M.workouts, date), known: M.known(date), r: Health.readiness(M.days, date) }; });
    const box = el('ov-load'); if (!box.querySelector('.plot')) box.innerHTML = '<div class="ch"><h2>Load vs. recovery</h2><div class="seg mini"><button data-ov="range:week">Week</button><button data-ov="range:month">Month</button></div></div><div class="plot"></div><p class="sum"></p>';
    box.querySelectorAll('.mini button').forEach(b => b.setAttribute('aria-pressed', b.dataset.ov === 'range:' + O.range));
    const plot = box.querySelector('.plot'), W = Math.max(200, plot.clientWidth), H = Math.max(120, plot.clientHeight), max = Math.max(60, ...list.map(d => d.min)), step = W / n, bw = step * (n > 7 ? .62 : .58), foot = 20, head = 44, y = v => head + (H - foot - head) * (1 - (v - 30) / 70);
    const pts = list.map((d, i) => [step * (i + .5), d.r === null ? null : y(Math.max(30, d.r)), d]).filter(p => p[1] !== null), last = pts[pts.length - 1];
    // A day without a reading breaks the line instead of being drawn through.
    const runs = []; list.forEach((d, i) => { const p = pts.find(q => q[2] === d); if (p) (i && list[i - 1].r !== null ? runs[runs.length - 1] : (runs.push([]), runs[runs.length - 1])).push(p); });
    const gaps = list.some(d => d.date < M.t && !d.known);
    let call = '';
    if (last) { const txt = `Readiness ${last[2].date === M.t ? 'today' : wday(last[2].date)} ${last[2].r}%`, w = txt.length * 6.7 + 22, x = Math.max(0, Math.min(W - w, last[0] - w / 2)), top = 4; call = `<path d="M${last[0]} ${top + 26}V${last[1]}" stroke="var(--ink)" stroke-width="1.4" stroke-dasharray="3 3" opacity=".8"/><path d="M${last[0] - 5} ${top + 25}h10l-5 7z" fill="var(--ink)"/><rect x="${x}" y="${top}" width="${w}" height="26" rx="13" fill="var(--ink)"/><text x="${x + w / 2}" y="${top + 17.5}" class="ct">${txt}</text><circle cx="${last[0]}" cy="${last[1]}" r="9" fill="var(--ink)" opacity=".3"/><circle cx="${last[0]}" cy="${last[1]}" r="5" fill="var(--ink)"/>`; }
    plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes trained and readiness over the last ${n} days">${list.map((d, i) => { const bh = d.min ? Math.max(5, d.min / max * (H - foot - head) * .8) : d.known ? 3 : 0; return `<g><title>${wday(d.date)} ${f.parse(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: ${d.known ? Math.round(d.min) + ' min' : 'no training data'}${d.r === null ? '' : `, readiness ${d.r}%`}</title><rect x="${step * i}" y="0" width="${step}" height="${H}" fill="transparent"/><rect x="${(step * (i + .5) - bw / 2).toFixed(1)}" y="${(H - foot - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(7, bw / 2, bh / 2)}" fill="var(--ink)" opacity="${d.date === M.t ? .4 : .24}"/>${n === 7 || i % 7 === 6 ? `<text x="${step * (i + .5)}" y="${H - 4}" class="ax">${n === 7 ? wday(d.date) : f.parse(d.date).getDate()}</text>` : ''}</g>`; }).join('')}<g pointer-events="none">${runs.map(p => (p.length > 1 ? `<path d="${smooth(p)}" fill="none" stroke="var(--ink)" stroke-width="2.6" stroke-linecap="round"/>` : `<circle cx="${p[0][0]}" cy="${p[0][1]}" r="2.5" fill="var(--ink)"/>`)).join('')}${call}</g></svg>`;
    const mins = Math.round(list.reduce((s, d) => s + d.min, 0) / (n / 7)), v = M.base?.volume;
    box.querySelector('.sum').textContent = !last ? 'Bars: minutes trained. Line: readiness.' : gaps ? `Some days not recorded${M.watchTo ? `, watch data ends ${f.parse(M.watchTo).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}` : `${mins} min ${n > 7 ? 'a week' : 'in 7 days'}${v ? ` (normal ${Math.round(v.avg)})`: ''}, readiness ${M.stale ? 'out of date' : M.low ? 'low' : M.high ? 'high' : 'in range'}`;
  }

  function rhythm(M) {
    const f = F(), now = f.clock(), wx = M.workouts.filter(w => w.start.startsWith(M.t)), rows = [], plan = f.S.plan[f.dow(M.t)]?.meals || [];
    M.food.slice(-1).forEach(l => rows.push({ at: l.time, time: f.nice(l.time), text: f.h(l.description), done: true }));
    wx.forEach(w => rows.push({ at: w.manual ? '00:00' : w.start.slice(11), time: w.manual ? 'Today' : f.nice(w.start.slice(11, 16)), text: `${f.h(w.kind)}, ${Math.round(w.min)} min`, done: true }));
    if (M.ses && (M.st.trained || M.mur?.done) && !wx.length) rows.push({ at: '00:01', time: 'Done', text: M.ses.name, done: true, act: M.mur?.done ? '' : 'trained' });
    let up = null;
    if (M.ses && !M.trained) {
      const past = M.workouts.filter(w => !w.manual && M.ses.kinds.includes(w.kind)).slice(-7).map(w => w.start.slice(11, 16)), usual = past.length > 2 ? median(past) : null, at = M.st.time || usual;
      up = { at: at && at > now ? at : now, time: at ? (M.st.time ? '' : '~') + f.nice(at) : 'Set time', text: M.st.easy ? `Easy ${M.ses.name.toLowerCase()}` : M.ses.name, sub: M.st.easy ? M.ses.easy : M.ses.title ? `${M.ses.title} · ${M.ses.span}` : M.ses.span, tip: at && !M.st.time ? 'Your typical start. Tap to change.' : 'Tap to change the time' };
    }
    const from = SLOTS.indexOf(f.slotAt(now));
    plan.forEach((m, i) => { if (SLOTS.indexOf(m.slot) >= from && !M.had.has(m.slot)) rows.push({ at: SLOT_MID[m.slot] > now ? SLOT_MID[m.slot] : now, time: f.cap(m.slot), text: f.h(m.title), sub: `${f.n0(m.kcal)} kcal`, act: 'meal:' + i }); });
    const beds = M.days.slice(-14).filter(d => d.bed).map(d => { const v = minsOf(d.bed); return v < 720 ? v + 1440 : v; });
    if (beds.length > 6) { const b = Math.round(beds.reduce((a, c) => a + c, 0) / beds.length / 5) * 5; rows.push({ at: b >= 1440 ? '23:59' : `${f.two(Math.floor(b / 60))}:${f.two(b % 60)}`, time: '~' + f.nice(`${f.two(Math.floor(b / 60) % 24)}:${f.two(b % 60)}`), text: 'Lights out', sub: 'your 14-day average', done: !!M.st.bed, act: 'bed' }); }
    const by = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0), check = r => `<button class="ck${r.done ? ' on' : ''}" ${r.act ? `data-ov="${r.act}"` : 'disabled'} aria-pressed="${!!r.done}" aria-label="${r.act?.startsWith('meal') ? `Log ${r.text}` : `Mark ${r.text} done`}">${r.done ? '✓' : ''}</button>`;
    const line = r => `<div class="tl${r.done ? ' dn' : ''}"><span class="tm nw">${r.time}</span><span class="tx"><b>${r.text}</b>${r.sub ? `<small>${r.sub}</small>` : ''}</span>${check(r)}</div>`;
    const upHTML = () => `<div class="up"><button class="tb nw" data-ov="time" title="${up.tip}">${up.time}</button><span class="tx"><small class="un">UP NEXT</small><b>${up.text}</b><small>${up.sub}</small></span>${M.ses.feel ? '<button class="sw nw" data-ov="training">Log run</button>' : check({ act: 'trained', text: up.text })}${M.low && !M.st.easy ? '<button class="sw nw" data-ov="easy">Swap to easy</button>' : M.st.easy ? '<button class="sw nw" data-ov="easy">Undo easy</button>' : ''}</div>`;
    const done = rows.filter(r => r.done && r.act !== 'bed').sort(by), next = rows.filter(r => !r.done || r.act === 'bed').sort(by), soon = up ? next.filter(r => r.at < up.at) : [];
    const box = el('ov-day'), old = box.querySelector('.tls')?.scrollTop || 0;
    box.innerHTML = `<div class="ch"><div><h2>Today’s rhythm</h2><p class="sm mute">${M.did && !(M.mur && M.asPlanned) ? `${f.h(M.did)} day` : M.mur ? M.ses?.name || 'Rest before the Murph' : `${f.TYPES[M.type].name} day`}${M.st.easy && (!M.did || M.asPlanned) ? ', eased' : ''}</p></div></div><div class="tls">${done.map(line).join('')}<div class="now"><span class="nw">Now · ${now}</span></div>${soon.map(line).join('')}${up ? upHTML() : ''}${next.filter(r => !soon.includes(r)).map(line).join('')}</div><button class="ft" data-ov="plan"><span>View full training plan</span><span>›</span></button>`;
    box.querySelector('.tls').scrollTop = old;
  }

  /* ---------- drawer, popover, questions ---------- */
  function checkin() {
    const f = F(), t = f.today(), c = O.checkins[t] || {}, whole = Number.isFinite(c.sleep) ? Math.round(c.sleep * 60) : null, val = v => (Number.isFinite(v) ? v : ''), watch = (O.health?.days || []).find(d => d.date === t) || {};
    const has = ['sleep', 'hrv', 'rhr'].filter(k => Number.isFinite(watch[k]));
    f.open('10-second check-in', `<p class="mute">Copy last night from the Health app. Leave anything blank if you don’t have it.${has.length ? ' Watch readings already here are kept.' : ''}</p><form id="ov-form"><div class="ci">
      <label for="ci-h">Sleep, hours<input id="ci-h" type="number" inputmode="numeric" min="0" max="16" value="${whole === null ? '' : Math.floor(whole / 60)}"></label><label for="ci-m">Sleep, minutes<input id="ci-m" type="number" inputmode="numeric" min="0" max="59" value="${whole === null ? '' : whole % 60}"></label>
      <label for="ci-v">Overnight HRV, ms<input id="ci-v" type="number" inputmode="numeric" min="5" max="250" value="${val(c.hrv)}"></label><label for="ci-r">Resting HR, bpm<input id="ci-r" type="number" inputmode="numeric" min="30" max="120" value="${val(c.rhr)}"></label>
      <label for="ci-t" class="w">Trained today, minutes<input id="ci-t" type="number" inputmode="numeric" min="0" max="400" value="${val(c.mins)}"></label></div>
      <fieldset><legend>Battery: how charged do you feel?</legend><div class="bt">${[20, 40, 60, 80, 100].map(v => `<label><input type="radio" name="bat" value="${v}" ${c.battery === v ? 'checked' : ''}><span>${v}%</span></label>`).join('')}</div></fieldset>
      <p class="hint">Readiness needs at least two of sleep, HRV and resting HR.</p><div class="acts"><button type="button" class="pill" data-close>Cancel</button><button class="pill dark">Save check-in</button></div></form>`).classList.add('drawer');
    el('ov-form').onsubmit = async ev => {
      ev.preventDefault(); const g = id => (el(id).value === '' ? null : Number(el(id).value)), out = { date: t, updated: Date.now() }, hh = g('ci-h'), mm = g('ci-m');
      if (hh !== null || mm !== null) out.sleep = Math.round(((hh || 0) + (mm || 0) / 60) * 100) / 100;
      if (out.sleep === 0) delete out.sleep;
      for (const [k, id] of [['hrv', 'ci-v'], ['rhr', 'ci-r'], ['mins', 'ci-t']]) if (g(id) !== null) out[k] = g(id);
      const b = document.querySelector('[name=bat]:checked'); if (b) out.battery = Number(b.value);
      if (Object.keys(out).length < 3) return f.toast('Add at least one number first');
      if (await f.save(() => f.db().doc('checkins/' + t).set(out))) { el('dlg').close(); f.toast('Check-in saved'); }
    };
  }
  const WHY = {
    hrv: ['HRV', 'The tiny variation between heartbeats while you sleep. Higher than your own normal usually means you have recovered well.', 'Regular bedtime, less alcohol, and an easy day after a hard one.', b => b?.hrv && `Your normal: ${Math.round(b.hrv.lo)}–${Math.round(b.hrv.hi)} ms`],
    sleep: ['Sleep', 'Time actually asleep, not time in bed. It is when muscle repair happens, so it matters for getting stronger.', 'Lights out 20 minutes earlier, and stop caffeine after lunch.', b => b?.sleep && `Your normal: ${hm(b.sleep.lo)} – ${hm(b.sleep.hi)}`],
    battery: ['Battery', 'How charged you feel, rated by you. Apple Watch has no battery score, so this is never filled in for you and does not change readiness.', 'Eat enough carbs before training, drink water early, and take a short walk outside.', () => 'Source: your check-in']
  };
  function why(k, btn) {
    const p = el('ov-pop'), [name, what, fix, norm] = WHY[k]; if (p.dataset.k === k && !p.hidden) { p.hidden = true; return; }
    p.innerHTML = `<b>${name}</b><p>${what}</p><p><strong>Improve:</strong> ${fix}</p><small>${norm(model().base) || ''}</small>`; p.dataset.k = k; p.hidden = false;
    const r = btn.getBoundingClientRect(), w = p.offsetWidth; p.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.right - w + 14)) + 'px'; p.style.top = Math.max(10, r.top - p.offsetHeight - 10) + 'px';
  }
  function plan() {
    const f = F(), t = f.today(), easy = O.state[t]?.easy;
    f.open('Your training week', `<div class="pl">${DAYS.map((d, i) => { const s = sessionOn(f.shift(f.monday(t), i)), now = d === f.dow(t); return `<div class="${now ? 'on' : ''}"><b>${f.cap(d)}</b><span>${s ? (now && easy ? `Easy ${s.name.toLowerCase()}` : s.big ? s.title : s.name) : 'Rest'}</span><span class="mute nw">${s ? (now && easy ? s.easy : s.span) : ''}</span></div>`; }).join('')}</div><p class="hint">Built from a typical week: 3 kettlebell sessions and 2 climbs, about ${WEEK_TARGET} minutes. ${window.Training?.goal?.().active ? 'The Murph plan is included, so some weeks run longer. Details and logging are in the Training tab. ' : ''}Change a day’s type in Fueling, under 7-Day Plan. Stop if anything hurts. Educational coaching only, not medical advice.</p>`);
  }
  function hub() {
    const s = stats(model());
    F().open('AI Team', `<div class="pl hub">${Object.entries(TEAM).map(([k, [name, bg]]) => `<div style="background:${bg}"><b>${name}</b><span>${s[k]}</span><button class="log" data-ov="who:${k}">Ask →</button></div>`).join('')}</div><p class="hint">In this demo the replies are canned. Educational coaching only, not medical advice.</p>`);
  }
  async function ask(q) {
    const f = F(), run = f.sample(); if (!run) return f.toast('Claude is not available in this view');
    const M = model(), who = O.who, b = M.base, rd = n => n && { average: Math.round(n.avg * 10) / 10, normal_range: [Math.round(n.lo * 10) / 10, Math.round(n.hi * 10) / 10] };
    f.open(who ? TEAM[who][0] : 'AI Team', `<p class="mute">${f.h(q)}</p><div id="answer" role="status">Thinking…</div>`);
    const out = el('answer'), data = { goal: 'Get stronger. Finish the Murph in under 60 minutes, no vest, on May 31, 2027', diet: f.DIET, date: M.t, day_type: f.TYPES[M.type].name, todays_session: M.ses ? { name: M.ses.title || M.ses.name, length: M.ses.span } : 'rest', eased_today: !!M.st.easy, latest_reading: M.day, readiness_estimate: M.r, normal_14_day: b && { sleep_hours: rd(b.sleep), hrv_ms: rd(b.hrv), resting_hr: rd(b.rhr), readiness: rd(b.ready), weekly_minutes: rd(b.volume) }, minutes_this_week: Math.round(M.weekMin), weekly_target_minutes: WEEK_TARGET, recent_workouts: M.workouts.slice(-6).map(({ start, kind, min, bpm }) => ({ start, kind, min, bpm })), eaten_today: M.fed ? M.eaten : 'food log not loaded', food_target: M.target };
    try {
      const r = await run(`You are ${who ? `the ${TEAM[who][0]} coach` : 'a team of three: Coach (training), Nutrition and Recovery. Answer as whichever fits, and name it first'}. Direct and concise plain English, under 110 words, no markdown, no hype. Compare with this person's own 14-day normal. Say so when a reading is missing or old; never invent one. No diagnosis: for pain or worrying symptoms suggest a qualified professional.\nData: ${JSON.stringify(data)}\nQuestion: ${q}`, { modelTier: 'default', cache: false, onText: ({ text }) => { out.textContent = text; } });
      out.textContent = r.text;
    } catch (e) { console.error(e); out.textContent = e?.code === 'rate_limited' ? 'Claude is busy right now. Try again in a minute.' : 'No answer came back. Try again.'; }
  }

  /* ---------- saving and events ---------- */
  function setState(patch) { const f = F(), t = f.today(); return f.save(() => f.db().doc('day_state/' + t).set({ ...(O.state[t] || {}), ...patch, date: t })); }
  async function act(cmd, btn) {
    const f = F(), t = f.today(), st = O.state[t] || {}, [k, v] = cmd.split(':');
    if (k !== 'why') el('ov-pop').hidden = true;
    if (['easy', 'dismiss', 'trained', 'bed', 'time', 'checkin'].includes(k) && f.db() && !O.ready) return f.toast('Still loading, try again in a moment');
    if (k === 'checkin') checkin();
    else if (k === 'why') why(v, btn);
    else if (k === 'plan') plan();
    else if (k === 'training') f.go('Training');
    else if (k === 'hub') hub();
    else if (k === 'range') { O.range = v; render(); }
    else if (k === 'who') { el('dlg').close(); O.who = O.who === v && !btn.closest('dialog') ? null : v; render(); if (O.who) el('ov-q').focus(); }
    else if (k === 'log') { f.showToday(); f.go('Fueling'); document.getElementById('meal').focus(); }
    else if (k === 'meal') { f.logPlanned(f.dow(t), +v, t); }
    else if (k === 'easy') { if (await setState({ easy: !st.easy })) f.toast(st.easy ? 'Back to the full session' : 'Swapped to an easy session'); }
    else if (k === 'dismiss') { if (await setState({ dismissed: true })) f.toast('Dismissed for today', () => setState({ dismissed: false })); }
    else if (k === 'trained' || k === 'bed') setState({ [k]: !st[k] });
    else if (k === 'time') {
      f.open('Session time today', `<form id="ov-time"><label for="ov-at" class="mute">Start time</label><input id="ov-at" type="time" required value="${f.h(st.time || '')}"><div class="acts"><button class="pill dark">Save time</button></div></form>`);
      el('ov-time').onsubmit = async ev => { ev.preventDefault(); if (await setState({ time: el('ov-at').value })) el('dlg').close(); };
    }
  }
  function shell() {
    el('overview').innerHTML = `<div class="col"><section id="ov-top" aria-label="Morning verdict"></section><div class="two"><article class="moss" id="ov-vol" aria-label="Weekly volume"></article><article class="glass" id="ov-act" aria-label="Latest activity"></article></div>
      <article class="glass" aria-label="AI Team"><div id="ov-team"></div><form id="ov-ask"><input id="ov-q" autocomplete="off" maxlength="600" aria-label="Ask your AI team"><button aria-label="Send question">${F().icon('<path d="M5 12h14M13 6l6 6-6 6"/>')}</button></form></article></div>
      <div class="col"><article class="plum" id="ov-hero" aria-label="Readiness"></article><article class="glass" id="ov-fuel" aria-label="Daily fueling"></article></div>
      <div class="col"><article class="teal" id="ov-load" aria-label="Load versus recovery"></article><article class="glass" id="ov-day" aria-label="Today’s rhythm"></article></div><p class="legal">Educational coaching only, not medical advice.</p><div id="ov-pop" role="dialog" aria-label="What this means" hidden></div>`;
    el('ov-ask').onsubmit = ev => { ev.preventDefault(); const q = el('ov-q').value.trim(); if (q) { ask(q); if (F().sample()) el('ov-q').value = ''; } };
  }
  function render() {
    if (!el('ov-top')) shell();
    const a = document.activeElement, key = a?.dataset?.ov, card = key && a.closest('article,section')?.id, M = model();
    for (const [name, draw] of Object.entries({ top, volume, latest, team, hero, fuel, load, rhythm })) try { draw(M); } catch (e) { console.error(name, e); }
    if (key && !document.contains(a)) document.querySelector(`${card ? '#' + card + ' ' : ''}[data-ov="${key}"]`)?.focus({ preventScroll: true });
  }
  const redraw = () => { window.Mobile?.refresh(); if (F().S.nav === 'Overview') render(); else window.Training?.render(); };
  // The morning call, for the Training tab.
  function today() { const M = model(), s = M.day?.sleep, n = M.base?.sleep; return { ready: O.ready, date: M.day?.date || null, stale: M.stale, fresh: M.fresh, low: M.low, high: M.high, r: M.r, head: verdict(M).head, sleep: Number.isFinite(s) ? hm(s) : '', sleepShort: Number.isFinite(s) && !!n && s < n.lo, workouts: M.workouts }; }
  document.addEventListener('click', ev => { const b = ev.target.closest('[data-ov]'); if (b && !b.disabled) act(b.dataset.ov, b); else if (!ev.target.closest('#ov-pop') && el('ov-pop')) el('ov-pop').hidden = true; });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && el('ov-pop')) el('ov-pop').hidden = true; });
  let timer; addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(redraw, 120); });

  // Separate from Fueling's own loading state, so a problem here never marks Fueling as offline.
  function connect(db) {
    const got = new Set(), from = Health.add(F().today(), -60);
    const seen = (k, s) => { if (!s.metadata.fromCache) got.add(k); O.ready = got.size === 3; redraw(); };
    const lost = e => { console.error(e); if (!O.failed) { O.failed = true; redraw(); F().toast('Overview data could not load. Reload to try again.'); } };
    const map = s => Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
    db.doc('overview/health').onSnapshot(s => { O.health = s.exists ? s.data() : null; seen('health', s); F().refresh(); }, lost);
    db.collection('checkins').where('date', '>=', from).onSnapshot(s => { O.checkins = map(s); seen('checkins', s); }, lost);
    db.collection('day_state').where('date', '>=', F().shift(F().today(), -1)).onSnapshot(s => { O.state = map(s); seen('state', s); }, lost);
  }
  return { connect, render, today, did, draft: q => { if (!el('ov-top')) shell(); el('ov-q').value = q; } };
})();
