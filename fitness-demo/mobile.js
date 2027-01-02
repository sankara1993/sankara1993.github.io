'use strict';
// Phone app mode. Reads the same data as the desktop tabs and writes through their own helpers.
// Own storage: extra_sessions/{auto} = { date, kind, mins, effort, note, ts, plan, feel?, was }. No other document shape changes.
window.Mobile = (() => {
  const phone = matchMedia('(max-width:760px), (max-height:500px) and (pointer:coarse)');
  const M = { tab: 'today', full: false, sheet: null, extra: {}, extraState: 'loading', images: undefined, back: null, busy: false, ruler: null };
  const F = () => window.Fuel, T = () => window.Training, el = id => document.getElementById(id);
  const h = v => F().h(v), n0 = v => F().n0(v), fin = Number.isFinite;
  const day = (d, o = { weekday: 'short', month: 'short', day: 'numeric' }) => F().parse(d).toLocaleDateString('en-US', o);
  const hours = v => { const m = Math.round(Math.abs(v) * 60); return `${Math.floor(m / 60)}h ${F().two(m % 60)}m`; };
  const active = () => phone.matches && !M.full;
  const safe = (read, fallback = null) => { try { return read(); } catch (e) { console.error(e); return fallback; } };
  const btn = (cmd, text, cls = '', attrs = '') => `<button type="button" class="${cls}" data-mb-do="${cmd}" ${attrs}>${text}</button>`;
  const row = (cmd, label, main, note = '') => btn(cmd, `<span class="mb-label">${label}</span><span class="mb-main-text">${main}</span>${note ? `<span class="mb-note">${note}</span>` : ''}<span class="mb-go" aria-hidden="true">›</span>`, 'mb-row');
  const line = t => `<p class="mb-empty">${t}</p>`;
  const setCount = n => `${n} ${n === 1 ? 'set' : 'sets'}`;
  const NO_STORE = 'Storage is not available here, so nothing can be shown or saved.';

  /* ---------- data ---------- */
  function food() {
    const f = F(), S = f.S, t = f.today();
    const state = S.db === null ? 'off' : S.ready.logs && S.ready.settings && S.ready.plan ? 'ok' : 'loading';
    const target = f.targetFor(f.typeOf(f.dow(t))), logs = f.logsOn(t), sum = k => total(logs, k);
    return { state, t, target, logs, meals: logs.filter(f.isFood), eaten: { kcal: sum('kcal'), p: sum('p'), c: sum('c'), f: sum('f'), water: sum('water_ml') } };
  }
  function sleep() {
    const B = window.Body, X = safe(() => B.read()), t = F().today();
    if (F().S.db === null || B.failed()) return { state: 'off' };
    if (!X) return { state: 'loading' };
    const last = X.days.filter(d => d.date <= t && fin(d.sleep)).pop();
    if (!last) return { state: 'none', X };
    return { state: 'ok', X, last, t, base: Health.baseline(X.days, X.workouts, last.date, X.watchTo || undefined), score: BodyMath.sleepScore(X.days, last.date) };
  }
  const NAMES = { climb: 'Climbing', walk: 'Walk', run: 'Run', cycle: 'Cycling', swim: 'Swim', other: 'Other', strength: 'Strength' };
  const kindOf = watch => Object.keys(NAMES).find(k => k !== 'other' && NAMES[k] === watch) || 'other';
  const extras = () => Object.entries(M.extra).map(([id, x]) => ({ ...x, id })).filter(x => typeof x.date === 'string' && x.mins > 0 && NAMES[x.kind]).sort((a, b) => (a.ts || 0) - (b.ts || 0));

  // The same session seen by the watch. "Other" has no kind to compare, so its length decides.
  const sameAs = (x, kind, min) => kind === x.kind && (x.kind !== 'other' || Math.abs(min - x.mins) <= Math.max(5, x.mins * .25));
  // One row for a session the watch and the app both have.
  function recent(V) {
    const rows = (V?.workouts || []).filter(w => !w.manual).map(w => ({ date: w.start.slice(0, 10), at: w.start.slice(11), kind: kindOf(w.kind), name: w.kind, min: w.min, watch: true }));
    for (const x of extras()) {
      const seen = rows.find(r => r.watch && r.date === x.date && sameAs(x, r.kind, r.min));
      if (seen) Object.assign(seen, { logged: true, id: seen.id || x.id }); else rows.push({ id: x.id, date: x.date, at: '', kind: x.kind, name: NAMES[x.kind], min: x.mins });
    }
    const sets = {}; for (const s of T().sets()) sets[s.date] = (sets[s.date] || 0) + 1;
    for (const [date, n] of Object.entries(sets)) {
      const seen = rows.find(r => r.date === date && r.kind === 'strength');
      if (seen) seen.sets = n; else rows.push({ date, at: '', kind: 'strength', name: 'Strength', sets: n });
    }
    for (const w of (V?.workouts || []).filter(w => w.manual)) if (!rows.some(r => r.date === w.start.slice(0, 10))) rows.push({ date: w.start.slice(0, 10), at: '', kind: 'other', name: 'Training', min: w.min });
    return rows.sort((a, b) => (b.date + b.at > a.date + a.at ? 1 : -1));
  }
  // Watch minutes, plus logged sessions of a kind the watch did not record. A typed check-in total is not added twice.
  function minutesOn(V, date) {
    const here = (V?.workouts || []).filter(w => w.start.startsWith(date)), watch = here.filter(w => !w.manual);
    const own = extras().filter(x => x.date === date && !watch.some(w => sameAs(x, kindOf(w.kind), w.min))).reduce((s, x) => s + x.mins, 0);
    return watch.reduce((s, w) => s + w.min, 0) + Math.max(own, here.filter(w => w.manual).reduce((s, w) => s + w.min, 0));
  }

  /* ---------- Today ---------- */
  function ready(V) {
    const known = V?.ready && fin(V.r), off = F().S.db === null;
    const when = !known ? (off ? 'Not available' : V?.ready ? 'No readings yet' : 'Loading…') : V.date === F().today() ? 'today' : `from ${day(V.date)}`;
    return `<p class="mb-hero">${known ? `${V.r}<small>%</small>` : '–'}</p><p class="mb-label">Readiness, estimate · ${when}</p>`;
  }
  function sessionRow() {
    const state = T().status();
    if (state !== 'ok') return row('tab:train', 'Today’s session', state === 'off' ? 'Not available' : 'Loading…');
    const b = T().brief(T().on(F().today()).d);
    return row('tab:train', 'Today’s session', h(b.title), b.done ? 'Done' : h(b.span));
  }
  function foodRow() {
    const D = food();
    if (D.state !== 'ok') return row('tab:food', 'Food', D.state === 'off' ? 'Not available' : 'Loading…');
    const p = Math.max(0, Math.round(D.target.p - D.eaten.p)), k = Math.max(0, Math.round(D.target.kcal - D.eaten.kcal));
    return row('tab:food', 'Left today', `${n0(p)} g protein`, `${n0(k)} kcal`);
  }
  function sleepRow() {
    const s = sleep();
    if (s.state !== 'ok') return row('tab:sleep', 'Sleep', { off: 'Not available', loading: 'Loading…', none: 'No sleep recorded' }[s.state]);
    return row('tab:sleep', s.last.date === s.t ? 'Last night' : `Night ending ${day(s.last.date)}`, hours(s.last.sleep));
  }
  function week(V) {
    const f = F(), t = f.today(), mon = f.monday(t), dates = Array.from({ length: 7 }, (_, i) => f.shift(mon, i));
    const mins = dates.map(d => minutesOn(V, d)), sum = Math.round(mins.reduce((a, b) => a + b, 0)), max = Math.max(45, ...mins);
    const known = V?.ready && ((V.workouts || []).length > 0 || extras().length > 0), to = safe(() => window.Body.read())?.watchTo;
    const bars = dates.map((d, i) => `<span class="${d === t ? 'now' : ''}"><b>${mins[i] ? `<i style="height:${Math.max(6, mins[i] / max * 100).toFixed(0)}%"></i>` : d === t ? '<u></u>' : ''}</b><em>${day(d, { weekday: 'narrow' })}</em></span>`).join('');
    return `<section class="mb-block"><p class="mb-label">This week</p><p class="mb-figure">${known ? `<span class="mb-led">${f.led(sum, 'var(--ink)', 3)}</span>` : '–'} <small>of 180 min, logged sessions included</small></p>
      <div class="mb-bars" role="img" aria-label="${known ? dates.map((d, i) => `${day(d, { weekday: 'long' })} ${Math.round(mins[i])} minutes`).join(', ') : 'No minutes to show yet'}">${bars}</div>
      ${to && to < t ? `<p class="mb-note">Watch data to ${day(to)}</p>` : ''}</section>`;
  }
  function recentBlock(V) {
    const rows = recent(V).slice(0, 5);
    const text = r => `<span>${h(r.name)}<small>${day(r.date)}${r.watch ? (r.logged || r.sets ? ' · watch and logged' : ' · watch') : ' · logged'}</small></span><span class="mb-num">${[r.min && `${Math.round(r.min)} min`, r.sets && setCount(r.sets)].filter(Boolean).join(' · ')}</span>`;
    const item = r => `<li>${r.id ? btn('session:' + h(r.id), text(r), 'mb-lift') : text(r)}</li>`;
    const none = F().S.db === null ? 'Not available' : V?.ready && M.extraState !== 'loading' ? 'No sessions recorded yet' : 'Loading…';
    return `<section class="mb-block"><p class="mb-label">Recent sessions</p>${rows.length ? `<ul class="mb-list">${rows.map(item).join('')}</ul>` : line(none)}</section>`;
  }
  function today() {
    const V = safe(() => window.Overview.today()), left = safe(() => T().goal().left);
    return `<p class="mb-date">${day(F().today(), { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1 class="mb-head">${V ? V.head : 'Good morning.'}</h1>
      ${ready(V)}<div class="mb-rows">${sessionRow()}${foodRow()}${sleepRow()}</div>${week(V)}${recentBlock(V)}
      ${left >= 0 ? `<section class="mb-block"><p class="mb-label">Days to the Murph</p><p class="mb-figure">${left}</p></section>` : ''}
      <div class="mb-rows">${row('full', 'Meal plan, recipes, groceries, Murph plan, saved workouts', 'Full dashboard')}</div>`;
  }

  /* ---------- Train ---------- */
  const lifting = d => (d.type === 'kettlebell' && !d.own && (!d.rounds || d.session[1].length > 0 || d.logged > 0)) || d.extra;
  function trainHero(d, lifts) {
    const hero = (n, unit) => `<p class="mb-hero">${n}<small>${unit}</small></p>`;
    if (d.rounds) return hero(d.easy ? Math.ceil(d.mu.rounds / 2) : d.mu.rounds, 'rounds');
    if (d.type === 'kettlebell' && lifting(d) && lifts.some(l => !l.replaced)) {
      const live = lifts.filter(l => !l.replaced), want = live.reduce((s, l) => s + l.target, 0), done = live.reduce((s, l) => s + Math.min(l.done.length, l.target), 0);
      return hero(done, `of ${want} sets`);
    }
    const m = /^([\d–]+) min$/.exec(T().brief(d).span);
    return m ? hero(m[1], 'min') : '';
  }
  const muInput = (d, k, label, value, ph) => `<label class="mb-field">${label}<input id="mb-mu-${k}" data-mb-mu="${k}" data-mb-date="${d.date}" type="text" inputmode="${k === 'secs' ? 'text' : 'numeric'}" maxlength="7" autocomplete="off" value="${h(value ?? '')}" placeholder="${ph}"></label>`;
  const toggle = (cmd, on, text) => btn(cmd, `<i aria-hidden="true">${on ? '✓' : ''}</i>${text}`, 'mb-check', `aria-pressed="${on}"`);
  function murphInputs(d) {
    const log = d.log;
    if (d.rounds) return `<div class="mb-fields">${muInput(d, 'rounds', 'Rounds done', log.rounds, d.mu.rounds)}${muInput(d, 'secs', d.mu.run ? 'Total time' : 'Time', log.secs ? T().clock(log.secs) : '', 'mm:ss')}</div><p class="mb-note">Each round: 5 pull-ups, 10 push-ups, 15 air squats.${d.mu.run ? ` ${h(d.mu.run)}.` : ''}</p>`;
    if (d.test) return `<div class="mb-fields">${d.mu.tests.map(k => muInput(d, 'test_' + k, `${T().murphTests[k][0]} <small>${T().murphTests[k][1]}</small>`, log['test_' + k], 'reps')).join('')}</div><p class="mb-note">Stop when your form slips${d.mu.tests.includes('squat') ? ', or if anything hurts' : ''}.</p>`;
    if (d.practice) return `<p class="mb-note">After your lifts: ${[d.mu.pull && `${d.mu.pull} pull-ups`, d.mu.push && `${d.mu.push} push-ups`].filter(Boolean).join(', ')}, in small clean sets.</p>${toggle('practice', !!log.murph, 'Practice done')}`;
    return '';
  }
  function extrasFor(d) {
    const feel = d.run && !d.cardio ? `<p class="mb-label">How did the run feel?</p><div class="mb-two">${btn('feel:ok', 'Felt fine', 'mb-chip', `aria-pressed="${d.log.run === 'ok'}"`)}${btn('feel:pain', 'Something hurt', 'mb-chip', `aria-pressed="${d.log.run === 'pain'}"`)}</div>${d.log.run === 'pain' ? '<p class="mb-note">Stop if anything hurts.</p>' : ''}` : '';
    return (d.daily ? `<p class="mb-note">${h(d.daily.name)}: day ${d.daily.day} of 30</p>${toggle('daily', !!d.log.pushups, `${d.daily.n} push-ups done`)}` : '') + feel;
  }
  function didList(x) {
    const moves = x.moves.map(m => `<li><span>${h(m.name)}</span><span class="mb-num">${h([m.sets && `${m.sets} sets`, m.reps, m.time].filter(Boolean).join(' · '))}</span></li>`).join('');
    return `<section class="mb-block"><p class="mb-label">What you did</p><ul class="mb-list">${moves}</ul>${x.result ? `<p class="mb-note">${h(x.result)}</p>` : ''}</section>`;
  }
  function liftList(d, lifts) {
    const item = l => {
      const name = h(T().LIFT[l.key].name);
      if (l.replaced) return `<li><span>${name}<small>Replaced by ${h(l.replaced.title)}</small></span>${btn('anyway:' + l.key, 'Log anyway', 'mb-link', `aria-label="Log ${name} anyway"`)}</li>`;
      return `<li>${btn('lift:' + l.key, `<span>${name}</span><span class="mb-num">${l.done.length} / ${l.target}</span>`, 'mb-lift', `aria-label="${name}, ${l.done.length} of ${l.target} sets done"`)}</li>`;
    };
    return lifts.length ? `<ul class="mb-list">${lifts.map(item).join('')}</ul>` : '';
  }
  // The one primary action, then the quieter ones. Strength leads only on a kettlebell day with lifts to do.
  function trainActions(d, lifts) {
    const bells = d.type === 'kettlebell', done = d.rest ? d.walk : d.main, started = lifts.some(l => l.done.length), lead = bells && lifting(d) && lifts.some(l => !l.replaced);
    const mark = cls => (d.log.rounds > 0 && !d.rest ? '<p class="mb-note">Counted as done from your rounds</p>' : d.watch && !d.rest ? '<p class="mb-note">Recorded by Apple Watch</p>' : btn('done', done ? 'Done ✓ Undo' : d.rest ? 'Mark walk done' : 'Mark done', cls, `aria-pressed="${done}"`));
    if (lead) return btn('log', started ? 'Continue' : 'Start', 'mb-primary') + mark('mb-secondary');
    const log = btn('log', started ? 'Continue strength sets' : bells ? 'Log sets' : 'Log strength anyway', 'mb-secondary');
    const strength = !bells && (started || d.strength) ? btn('strength', d.strength ? 'Strength done ✓ Undo' : 'Mark strength done', 'mb-link', `aria-pressed="${d.strength}"`) : '';
    return mark('mb-primary') + log + strength;
  }
  function train() {
    const state = T().status();
    if (state !== 'ok') return `<p class="mb-date">Today’s plan</p><h1 class="mb-head">Train</h1>${line(state === 'off' ? NO_STORE : 'Loading your plan…')}`;
    const { X, d } = T().on(F().today()), b = T().brief(d), lifts = T().lifts(X, d), list = lifting(d);
    const easy = d.rest ? '' : btn('easy', '<span>Swap to easier</span><i aria-hidden="true"></i>', 'mb-switch', `role="switch" aria-checked="${d.easy}"`);
    const hero = trainHero(d, lifts);
    return `<p class="mb-date">Today’s plan${b.done ? ' · done' : ''}</p><h1 class="mb-head">${h(b.title)}</h1>${hero}
      <p class="mb-sub">${[hero.includes('<small>min</small>') ? '' : b.span, b.cue].filter(Boolean).map(h).join(' · ')}</p>${easy}${murphInputs(d)}${extrasFor(d)}
      ${d.did || d.cardio ? didList(d.did || d.cardio) : ''}${list ? liftList(d, lifts) : ''}<div class="mb-actions">${trainActions(d, lifts)}</div>`;
  }

  /* ---------- Food ---------- */
  // USUALS and QUICKIES, then meals logged on two or more days in the last four weeks.
  function repeats() {
    const f = F(), from = f.shift(f.today(), -27), seen = {};
    for (const l of f.S.logs.filter(l => l.date >= from && l.date <= f.today() && f.isFood(l) && l.description && !l.electrolytes)) {
      const k = l.description.trim().toLowerCase(), x = seen[k] || (seen[k] = { days: new Set(), last: l });
      x.days.add(l.date); if (l.ts > x.last.ts) x.last = l;
    }
    const often = Object.values(seen).filter(x => x.days.size >= 2).sort((a, b) => b.days.size - a.days.size || b.last.ts - a.last.ts).map(({ last: l }) => ({ title: l.description, kcal: l.kcal, p: l.p, c: l.c, f: l.f, water_ml: l.water_ml, art: l.art }));
    const names = new Set();
    return f.USUALS.concat(f.QUICKIES, often).filter(m => { const k = m.title.trim().toLowerCase(); return names.has(k) ? false : names.add(k); }).slice(0, 8);
  }
  function proteinBars(D) {
    const f = F(), dates = Array.from({ length: 7 }, (_, i) => f.shift(D.t, i - 6));
    const got = dates.map(d => { const a = f.logsOn(d).filter(f.isFood); return a.length ? total(a, 'p') : null; }), max = Math.max(D.target.p, ...got.map(v => v || 0)) * 1.08;
    const bars = dates.map((d, i) => `<span class="${d === D.t ? 'now' : ''}"><b>${got[i] === null ? '<u></u>' : `<i style="height:${Math.max(3, got[i] / max * 100).toFixed(0)}%"></i>`}</b><em>${day(d, { weekday: 'narrow' })}</em></span>`).join('');
    return `<section class="mb-block"><p class="mb-label">Protein, last 7 days · line marks ${n0(D.target.p)} g</p><div class="mb-bars" role="img" aria-label="${dates.map((d, i) => `${day(d, { weekday: 'long' })} ${got[i] === null ? 'nothing logged' : `${Math.round(got[i])} grams`}`).join(', ')}"><s style="bottom:calc(22px + ${(D.target.p / max).toFixed(3)} * (100% - 22px))"></s>${bars}</div></section>`;
  }
  function meals(D) {
    const item = l => `<li>${btn('edit:' + h(l.id), `<span>${h(l.description)}<small>${h(F().nice(l.time))} · ${h(l.method)}</small></span><span class="mb-num">${n0(l.kcal)} kcal<small>${n0(l.p)} g protein</small></span>`, 'mb-lift', `aria-label="Edit ${h(l.description)}"`)}</li>`;
    return `<section class="mb-block"><p class="mb-label">Today’s meals</p>${D.meals.length ? `<ul class="mb-list">${D.meals.map(item).join('')}</ul>` : line('Nothing logged yet today.')}</section>`;
  }
  function waterBlock(D) {
    const L = v => (v / 1000).toFixed(v % 100 ? 2 : 1), pure = D.logs.some(l => l.water_ml && !F().isFood(l));
    return `<section class="mb-water"><p><span class="mb-label">Water</span><span class="mb-num">${L(D.eaten.water)} of ${L(D.target.water)} L</span></p><div>${pure ? btn('undo-water', 'Undo', 'mb-link', 'aria-label="Undo last water"') : ''}${btn('water', '+250 ml', 'mb-chip', 'aria-label="Add 250 millilitres of water"')}</div></section>`;
  }
  function foodScreen() {
    const D = food();
    if (D.state !== 'ok') return `<p class="mb-date">Food</p><h1 class="mb-head">${D.state === 'off' ? 'No food log here.' : 'Loading your food log…'}</h1>${D.state === 'off' ? line(NO_STORE) : ''}`;
    const left = Math.round(D.target.p - D.eaten.p);
    const macro = (k, name, unit) => `<li><span>${name}</span><span class="mb-num">${n0(D.eaten[k])} <small>of ${n0(D.target[k])}${unit}</small></span></li>`;
    return `<p class="mb-date">Food · today</p><h1 class="mb-head">${left > 0 ? `${n0(left)} grams of protein to go.` : 'Protein target met.'}</h1>
      <p class="mb-hero">${n0(D.eaten.p)}<small>of ${n0(D.target.p)} g protein</small></p>
      <div class="mb-two">${M.images ? btn('photo', 'Photo', 'mb-secondary') : ''}${btn('meal', 'Add', 'mb-primary')}</div>
      <section class="mb-block"><p class="mb-label">Repeats</p><div class="mb-repeats">${repeats().map((m, i) => btn('repeat:' + i, `${h(m.title)}<small>${n0(m.kcal)} kcal · ${n0(m.p)} g</small>`, 'mb-chip', `aria-label="Log ${h(m.title)}"`)).join('')}</div></section>
      <ul class="mb-list">${macro('kcal', 'Calories', '')}${macro('c', 'Carbs', ' g')}${macro('f', 'Fat', ' g')}</ul>${waterBlock(D)}${proteinBars(D)}${meals(D)}`;
  }

  /* ---------- Sleep ---------- */
  function sleepHead(s) {
    const n = s.base.sleep, when = s.last.date === s.t ? 'You slept' : 'That night you slept';
    if (!n) return 'Still learning your normal night.';
    const diff = Math.round((s.last.sleep - n.avg) * 60), m = Math.abs(diff);
    return m < 15 ? `${when} about your normal.` : `${when} ${m < 60 ? `${m} minutes` : hours(m / 60)} ${diff < 0 ? 'less' : 'more'} than your normal.`;
  }
  function stages(d) {
    const parts = [['deep', 'Deep'], ['rem', 'REM'], ['core', 'Core'], ['awake', 'Awake']].filter(([k]) => fin(d[k]));
    if (!parts.length) return line('No sleep stages for this night.');
    return `<div class="mb-split" aria-hidden="true">${parts.map(([k]) => `<i class="${k}" style="flex:${d[k]}"></i>`).join('')}</div><ul class="mb-list">${parts.map(([k, name]) => `<li><span><i class="mb-key ${k}"></i>${name}</span><span class="mb-num">${hours(d[k])}</span></li>`).join('')}</ul>`;
  }
  function vitals(s) {
    const item = (k, name, unit) => { const v = s.last[k], n = s.base[k]; return `<li><span>${name}</span><span class="mb-num">${fin(v) ? `${Math.round(v)} ${unit}` : 'no reading'}<small>${n ? `normal ${Math.round(n.avg)}` : 'normal still building'}</small></span></li>`; };
    return `<ul class="mb-list">${item('hrv', 'Heart rate variability', 'ms')}${item('rhr', 'Resting heart rate', 'bpm')}</ul>`;
  }
  function nightBars(s) {
    const by = Object.fromEntries(s.X.days.map(d => [d.date, d])), dates = Array.from({ length: 14 }, (_, i) => F().shift(s.last.date, i - 13));
    const got = dates.map(d => by[d]?.sleep), max = Math.max(9, ...got.filter(fin)), n = s.base.sleep;
    const bars = dates.map((d, i) => `<span class="${d === s.last.date ? 'now' : ''}"><b>${fin(got[i]) ? `<i style="height:${(got[i] / max * 100).toFixed(0)}%"></i>` : '<u></u>'}</b><em>${i % 2 ? day(d, { day: 'numeric' }) : ''}</em></span>`).join('');
    return `<section class="mb-block"><p class="mb-label">14 nights${n ? ` · line marks your normal, ${hours(n.avg)}` : ''}</p><div class="mb-bars tight" role="img" aria-label="${dates.map((d, i) => `${day(d)} ${fin(got[i]) ? hours(got[i]) : 'not recorded'}`).join(', ')}">${n ? `<s style="bottom:calc(22px + ${(n.avg / max).toFixed(3)} * (100% - 22px))"></s>` : ''}${bars}</div></section>`;
  }
  const addNight = () => btn('checkin', 'Add last night’s numbers', 'mb-primary');
  function sleepScreen() {
    const s = sleep();
    if (s.state === 'off' || s.state === 'loading') return `<p class="mb-date">Sleep</p><h1 class="mb-head">${s.state === 'off' ? 'No sleep data here.' : 'Loading your nights…'}</h1>${s.state === 'off' ? line(NO_STORE) : ''}`;
    if (s.state === 'none') return `<p class="mb-date">Sleep</p><h1 class="mb-head">No sleep recorded yet.</h1><p class="mb-hero">–</p><div class="mb-actions">${addNight()}</div>`;
    const d = s.last, nice = t => (/^\d\d:\d\d$/.test(t || '') ? F().nice(t) : 'not recorded');
    return `<p class="mb-date">Sleep · ${d.date === s.t ? 'last night' : `night ending ${day(d.date)}`}</p><h1 class="mb-head">${sleepHead(s)}</h1>
      <p class="mb-hero long">${hours(d.sleep)}</p><p class="mb-label">${fin(s.score) ? `Sleep score ${s.score}, estimate` : 'No sleep score yet'}</p>
      <ul class="mb-list"><li><span>To bed</span><span class="mb-num">${nice(d.bed)}</span></li><li><span>Woke</span><span class="mb-num">${nice(d.wake)}</span></li></ul>
      <section class="mb-block">${stages(d)}</section>${vitals(s)}${nightBars(s)}<div class="mb-actions">${addNight()}</div>`;
  }

  /* ---------- shell ---------- */
  const ICON = { today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>', train: '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>', food: '<path d="M7 3v7a2.5 2.5 0 0 0 5 0V3M9.500 3v18M17 21v-7c-2 0-3-1.500-3-5s1.500-6 3-6z"/>', sleep: '<path d="M20 14A8.500 8.500 0 1 1 10 4a7 7 0 0 0 10 10z"/>' };
  const SCREENS = { today, train, food: foodScreen, sleep: sleepScreen };
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  // State and clicks belong to theme.js; this only draws the switch.
  function modeSwitch() {
    const dark = document.documentElement.dataset.mode === 'dark';
    const sun = '<svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/></svg>';
    const moon = '<svg class="moon" viewBox="0 0 24 24"><path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z"/></svg>';
    return `<button id="mb-mode" class="mode-sw" type="button" role="switch" aria-checked="${dark}" aria-label="Dark mode" data-mode-switch><i aria-hidden="true">${sun}${moon}</i></button>`;
  }
  function shell() {
    const tab = (k, name) => btn('tab:' + k, `${svg(ICON[k])}<span>${name}</span>`, 'mb-tab', `data-mb-tab="${k}"`);
    el('mobile').innerHTML = `<div id="mb-page">${modeSwitch()}<div id="mb-banner" role="status" hidden></div><div id="mb-screen"></div></div>
      <nav id="mb-tabs" aria-label="App sections">${tab('today', 'Today')}${tab('train', 'Train')}${btn('plus', '<i aria-hidden="true">+</i>', 'mb-plus', 'aria-label="Log something"')}${tab('food', 'Food')}${tab('sleep', 'Sleep')}</nav>
      <div id="mb-scrim" data-mb-do="close" hidden></div>
      <section id="mb-sheet" role="dialog" aria-modal="true" aria-labelledby="mb-title" tabindex="-1" hidden><header><h2 id="mb-title"></h2>${btn('close', '×', 'mb-close', 'aria-label="Close"')}</header><div id="mb-sheet-body"></div></section>`;
    document.querySelector('main').insertAdjacentHTML('beforebegin', `<div id="mb-backbar">${btn('app', '‹ Back to app', 'mb-back')}</div>`);
  }
  function paintBanner() {
    const src = el('banner'), box = el('mb-banner'), text = src.hidden ? '' : src.textContent;
    box.hidden = !text; if (box.textContent !== text) box.textContent = text;
  }
  function paintScreen() {
    paintBanner();
    document.querySelectorAll('[data-mb-tab]').forEach(b => (b.dataset.mbTab === M.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    T().paint('mb-screen', SCREENS[M.tab]());
  }
  function checkImages() {
    const run = F().sample(); if (F().S.sampleKnown && !run) M.images = false;
    if (M.images !== undefined || !run) return;
    M.images = null;
    Promise.resolve(run.limits?.()).then(l => { M.images = !!l?.images; refresh(); }, e => { console.error(e); M.images = false; refresh(); });
  }
  let queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false; if (!active() || !window.Fuel) return;
      checkImages();
      safe(paintScreen);
      // Form sheets are left alone: repainting would replace a field being typed in.
      if (M.sheet?.type === 'logger' && !M.ruler) safe(paintLogger);
    }, 0);
  }
  function mode() {
    document.body.classList.toggle('mb-on', active());
    document.body.classList.toggle('mb-full', phone.matches && M.full);
    document.body.classList.toggle('mb-lock', active() && !!M.sheet);
    refresh();
  }

  /* ---------- sheets ---------- */
  const TITLES = { plus: 'Log', meal: 'Add a meal', other: 'Other session', logger: 'Strength', session: 'Logged session' };
  function lock(on) {
    for (const id of ['mb-page', 'mb-tabs']) el(id).inert = on;
    el('mb-sheet').hidden = el('mb-scrim').hidden = !on;
    document.body.classList.toggle('mb-lock', on && active());
  }
  function openSheet(sheet) {
    if (!M.sheet) M.back = document.activeElement?.dataset?.mbDo || null;
    M.sheet = sheet; lock(true);
    el('mb-sheet').className = 'mb-is-' + sheet.type; el('mb-title').textContent = TITLES[sheet.type];
    el('mb-sheet-body').innerHTML = '';
    drawSheet();
    el('mb-sheet').focus({ preventScroll: true });
  }
  function closeSheet() {
    if (!M.sheet) return;
    if (M.sheet.url) URL.revokeObjectURL(M.sheet.url);
    M.sheet = null; M.ruler = null; lock(false); F().stopDictation();
    const back = M.back && document.querySelector(`#mobile [data-mb-do="${CSS.escape(M.back)}"]`);
    (back || document.querySelector(`[data-mb-tab="${M.tab}"]`))?.focus({ preventScroll: true });
  }
  function drawSheet() {
    const s = M.sheet; if (!s) return;
    if (s.type === 'logger') return paintLogger();
    const held = el('mb-sheet').contains(document.activeElement);
    el('mb-sheet-body').innerHTML = { plus: plusSheet, meal: mealSheet, other: otherSheet, session: sessionSheet }[s.type](s);
    if (held && !el('mb-sheet').contains(document.activeElement)) el('mb-sheet').focus({ preventScroll: true });
  }
  const plusSheet = () => `<div class="mb-rows">${row('meal', 'Type or dictate it', 'Meal')}${M.images ? row('photo', 'Claude estimates it', 'Photo of a meal') : ''}${row('water', '250 ml', 'Water')}${row('log', 'Set by set', 'Strength sets')}${row('other', 'Climb, walk, run and more', 'Other session')}</div>`;

  /* ---------- meal ---------- */
  const newMeal = () => ({ type: 'meal', step: 'write', text: '', photo: null, url: '', voice: false, busy: false, error: '', meal: null, assumed: '', date: F().today() });
  function writeStep(s) {
    const mic = F().dictation() ? btn('mic', 'Dictate', 'mb-chip', 'id="mb-mic" aria-pressed="false"') : '';
    const pick = !M.images ? '' : `<label class="mb-chip mb-file">${s.photo ? 'Change photo' : 'Photo'}<input type="file" accept="image/*" data-mb-field="photo"></label>`;
    return `<label class="mb-field">${s.photo || s.url ? 'Note about the photo (optional)' : 'What did you eat?'}<textarea data-mb-field="text" rows="3" maxlength="600" placeholder="2 rotis, dal and a cup of yogurt">${h(s.text)}</textarea></label>
      ${s.url ? `<div class="mb-preview"><img src="${s.url}" alt="Your meal photo">${btn('drop-photo', 'Remove', 'mb-link')}</div>` : ''}<div class="mb-two">${mic}${pick}</div>
      <p class="mb-note">Estimates in this demo are canned.</p>${s.error ? `<p class="mb-error" role="alert">${h(s.error)}</p>` : ''}
      <div class="mb-actions">${btn('estimate', s.busy ? 'Working out the macros…' : s.error ? 'Try again' : 'Estimate', 'mb-primary', s.busy ? 'disabled' : '')}</div>`;
  }
  function confirmStep(s) {
    const m = s.meal, num = (k, label) => `<label class="mb-field">${label}<input type="number" inputmode="numeric" min="0" max="9000" data-mb-field="${k}" value="${h(Math.round(m[k]))}"></label>`;
    return `<label class="mb-field">Meal<input data-mb-field="description" maxlength="200" value="${h(m.description)}"></label>
      <div class="mb-fields">${num('kcal', 'Calories')}${num('p', 'Protein, g')}${num('c', 'Carbs, g')}${num('f', 'Fat, g')}
      <label class="mb-field">Counts as<select data-mb-field="slot">${SLOTS.map(x => `<option value="${x}" ${x === m.slot ? 'selected' : ''}>${F().cap(x)}</option>`).join('')}</select></label>
      <label class="mb-field">Time<input type="time" data-mb-field="time" value="${h(s.time)}"></label></div>
      <p class="mb-note">${s.assumed ? `Assumed: ${h(s.assumed)}. ` : ''}These are estimates, so fix anything that looks off.</p>${s.error ? `<p class="mb-error" role="alert">${h(s.error)}</p>` : ''}
      <div class="mb-actions">${btn('save-meal', s.busy ? 'Saving…' : s.error ? 'Try again' : 'Save meal', 'mb-primary', s.busy ? 'disabled' : '')}${btn('back-meal', 'Back', 'mb-secondary')}</div>`;
  }
  const mealSheet = s => (s.step === 'confirm' ? confirmStep(s) : writeStep(s));
  const redrawIf = s => { if (M.sheet === s) drawSheet(); };
  async function estimate(s) {
    const f = F(), text = s.text.trim(); if (s.busy) return;
    const stop = !text && !s.photo ? 'Type what you ate, or add a photo.' : !f.sample() ? 'Meal estimates are off in this demo.' : !f.db() ? 'Storage is not connected, so this would not be saved.' : '';
    if (stop) { s.error = stop; return drawSheet(); }
    s.busy = true; s.error = ''; drawSheet();
    try {
      const r = await f.estimateMeal({ text, image: s.photo });
      if (r.error) s.error = r.error; else Object.assign(s, { step: 'confirm', meal: r.meal, assumed: r.assumed, date: f.today(), time: f.clock() });
    } catch (e) { console.error(e); s.error = f.aiError(e); }
    s.busy = false; redrawIf(s);
  }
  async function saveMeal(s) {
    if (s.busy) return;
    s.busy = true; s.error = ''; drawSheet();
    const m = s.meal, clean = Object.fromEntries(['kcal', 'p', 'c', 'f'].map(k => [k, F().num(m[k], 9000)]));
    const method = s.hadPhoto ? 'Photo' : s.voice ? 'Voice' : 'Typed';
    s.logId = s.logId || F().db()?.collection('food_logs').doc().id; // one id, so saving again never makes a second meal
    const ok = await F().addLog({ ...m, ...clean, description: String(m.description).trim() || 'Meal', method }, { date: s.date, time: s.time || F().clock(), id: s.logId });
    s.busy = false;
    if (ok) { if (M.sheet === s) closeSheet(); } else { s.error = 'That did not save. Your meal is still here.'; redrawIf(s); }
  }
  // Large camera photos are shrunk before they go to Claude. The original is used if that fails.
  async function shrink(file) {
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return (await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85))) || file;
    } catch (e) { console.error(e); return file; }
  }
  async function addPhoto(s, file) {
    if (!file) return;
    if (s.url) URL.revokeObjectURL(s.url);
    Object.assign(s, { url: URL.createObjectURL(file), photo: file, hadPhoto: true, error: '' }); drawSheet();
    const small = await shrink(file); if (s.photo === file) s.photo = small;
  }
  function dropPhoto(s) { URL.revokeObjectURL(s.url); Object.assign(s, { url: '', photo: null, hadPhoto: false }); drawSheet(); }
  function dictate(s) {
    const toggleVoice = F().dictation(), box = () => (M.sheet === s ? document.querySelector('[data-mb-field="text"]') : null);
    toggleVoice?.({
      read: () => s.text, write: t => { s.text = t; if (box()) box().value = t; }, heard: () => { s.voice = true; },
      state: on => { const b = el('mb-mic'); if (b) { b.setAttribute('aria-pressed', on); b.textContent = on ? 'Listening… tap to stop' : 'Dictate'; } },
      fail: e => { s.error = e?.code === 'not_granted' ? 'Voice is off for this page. Typing still works.' : 'Voice did not start. Type instead.'; redrawIf(s); }
    });
  }

  /* ---------- other session ---------- */
  const EFFORT = ['easy', 'medium', 'hard'];
  const newOther = () => ({ type: 'other', step: 'form', kind: '', mins: '', effort: '', note: '', feel: '', id: F().db() ? F().db().collection('extra_sessions').doc().id : '', date: F().today(), ts: Date.now(), error: '', busy: false });
  const chips = (cmd, list, on, name) => `<div class="mb-chips" role="group" aria-label="${name}">${list.map(([k, t]) => btn(`${cmd}:${k}`, t, 'mb-chip', `aria-pressed="${k === on}"`)).join('')}</div>`;
  function otherForm(s) {
    const kinds = ['climb', 'walk', 'run', 'cycle', 'swim', 'other'].map(k => [k, k === 'climb' ? 'Climb' : NAMES[k]]);
    const feel = s.kind === 'run' ? `<p class="mb-label">How did the run feel?</p>${chips('o-feel', [['ok', 'Fine'], ['pain', 'Hurt']], s.feel, 'How did the run feel?')}${s.feel === 'pain' ? '<p class="mb-note">Stop if anything hurts.</p>' : ''}` : '';
    return `${chips('o-kind', kinds, s.kind, 'Kind of session')}<label class="mb-field">Minutes<input data-mb-field="mins" type="number" inputmode="numeric" min="1" max="300" value="${h(s.mins)}"></label>
      <p class="mb-label">Effort (optional)</p>${chips('o-effort', EFFORT.map(k => [k, F().cap(k)]), s.effort, 'Effort')}<label class="mb-field">Note (optional)<input data-mb-field="note" maxlength="100" value="${h(s.note)}"></label>${feel}
      ${s.error ? `<p class="mb-error" role="alert">${h(s.error)}</p>` : ''}<div class="mb-actions">${btn('o-save', s.busy ? 'Saving…' : s.error ? 'Try again' : 'Save session', 'mb-primary', s.busy ? 'disabled' : '')}</div>`;
  }
  function otherSheet(s) {
    const err = s.error ? `<p class="mb-error" role="alert">${h(s.error)}</p>` : '', off = s.busy ? 'disabled' : '';
    if (s.step === 'ask') return `<p class="mb-sub">Instead of today’s plan, or as well?</p>${err}<div class="mb-actions">${btn('o-mode:well', 'As well', 'mb-primary', off)}${btn('o-mode:instead', 'Instead', 'mb-secondary', off)}</div>`;
    if (s.step === 'replace') return `<p class="mb-sub">You already logged “${h(s.old)}” in place of today’s plan. Replace it?</p>${err}<div class="mb-actions">${btn('o-mode:replace', 'Replace it', 'mb-primary', off)}${btn('o-mode:well', 'Keep it, add this as well', 'mb-secondary', off)}</div>`;
    return otherForm(s);
  }
  const didFrom = s => ({ title: NAMES[s.kind], kind: s.kind === 'other' ? '' : 'Cardio', mins: +s.mins, moves: [{ name: NAMES[s.kind], time: `${+s.mins} min` }], result: [s.effort && F().cap(s.effort), s.note.trim()].filter(Boolean).join(' · ').slice(0, 120) });
  function submitOther(s) {
    const mins = +s.mins;
    s.error = !s.kind ? 'Pick a kind of session.' : !(Number.isInteger(mins) && mins >= 1 && mins <= 300) ? 'Enter minutes, from 1 to 300.' : s.kind === 'run' && !s.feel ? 'Say how the run felt.' : !F().db() || !s.id && !(s.id = F().db().collection('extra_sessions').doc().id) ? 'Storage is not connected, so this would not be saved.' : T().status() !== 'ok' ? 'Still loading your plan. Try again in a moment.' : '';
    if (s.error) return drawSheet();
    const { d } = T().on(s.date);
    if (s.kind === 'climb' && d.type === 'climbing') return saveOther(s, 'climb');
    if (s.kind === 'walk' && d.rest) return saveOther(s, 'walk');
    s.step = 'ask'; drawSheet();
  }
  function chooseOther(s, how) {
    const old = T().did(T().log(s.date).did), same = old && old.title === NAMES[s.kind] && old.mins === +s.mins;
    if (how === 'instead' && old && !same) { s.step = 'replace'; s.old = old.title; return drawSheet(); }
    saveOther(s, how === 'replace' ? 'instead' : how);
  }
  // Every write here can be repeated safely, and the session itself is written first so it is never lost.
  async function writeOther(s, how) {
    // What the plan said before any session logged here that day, so deleting one can put it back.
    const first = extras().filter(x => x.date === s.date && x.id !== s.id && x.was)[0], log = T().log(s.date);
    s.was = s.was || first?.was || { run: log.run ?? null, walk: !!log.walk, trained: !!T().state(s.date).trained, did: log.did ?? null };
    const doc = { date: s.date, kind: s.kind, mins: +s.mins, effort: s.effort || null, note: s.note.trim().slice(0, 100), ts: s.ts, plan: how, ...(s.kind === 'run' ? { feel: s.feel } : {}), was: s.was };
    if (!await F().save(() => F().db().doc('extra_sessions/' + s.id).set(doc))) return 'none';
    M.extra[s.id] = doc;
    const training = T(), writes = [];
    if (s.kind === 'run') writes.push(() => training.setDay(s.date, { run: training.log(s.date).run === 'pain' ? 'pain' : s.feel }));
    if (how === 'climb') writes.push(() => training.mark(s.date, { trained: true }));
    if (how === 'walk') writes.push(() => training.setDay(s.date, { walk: true }));
    if (how === 'instead') writes.push(() => training.setDay(s.date, { did: didFrom(s) }));
    for (const write of writes) if (!await write()) return 'part';
    return 'all';
  }
  async function saveOther(s, how) {
    if (s.busy) return;
    s.busy = true; s.error = ''; drawSheet();
    const got = await writeOther(s, how);
    s.busy = false;
    if (got === 'all') { F().toast(s.feel === 'pain' ? 'Saved. Stop if anything hurts.' : 'Session saved'); if (M.sheet === s) closeSheet(); }
    else { s.error = got === 'part' ? 'The session is saved, but the plan did not update. Try again.' : 'That did not save. Try again.'; redrawIf(s); }
    refresh();
  }

  // A logged session can be taken back, along with what it changed in that day's plan.
  function sessionSheet(s) {
    const x = s.doc, rest = [x.effort && F().cap(String(x.effort)), x.note].filter(Boolean).join(' · ');
    return `<h3 class="mb-head">${NAMES[x.kind]}, ${Math.round(x.mins)} min</h3><p class="mb-label">${day(x.date, { weekday: 'long', month: 'long', day: 'numeric' })}${rest ? ` · ${h(rest)}` : ''}</p>
      <p class="mb-note">To correct it, delete it and log it again.${x.plan && x.plan !== 'well' || x.kind === 'run' ? ' Deleting also undoes what it changed in that day’s plan.' : ''}</p>${s.error ? `<p class="mb-error" role="alert">${h(s.error)}</p>` : ''}
      <div class="mb-actions">${btn('s-delete', s.busy ? 'Deleting…' : 'Delete session', 'mb-secondary danger', s.busy ? 'disabled' : '')}</div>`;
  }
  function openSession(id) { if (M.extra[id]) openSheet({ type: 'session', id, doc: { ...M.extra[id] }, busy: false, error: '' }); }
  async function deleteSession(s) {
    if (s.busy) return;
    if (T().status() !== 'ok') { s.error = 'Still loading your plan. Try again in a moment.'; return drawSheet(); }
    s.busy = true; s.error = ''; drawSheet();
    const training = T(), x = s.doc, path = 'extra_sessions/' + s.id, log = { ...training.log(x.date) };
    const others = extras().filter(o => o.id !== s.id && o.date === x.date), did = training.did(log.did), undo = [], patch = {}, before = {};
    const change = (k, v) => { patch[k] = v; before[k] = log[k] ?? null; };
    // Pain stays unless this session is the only thing that reported it.
    const was = x.was || {}, runs = others.filter(o => o.kind === 'run');
    if (x.kind === 'run') {
      const pain = was.run === 'pain' || runs.some(o => o.feel === 'pain') || (log.run === 'pain' && x.feel !== 'pain');
      change('run', pain ? 'pain' : runs.length ? 'ok' : was.run ?? null);
    }
    if (x.plan === 'walk' && !others.some(o => o.plan === 'walk')) change('walk', !!was.walk);
    if (x.plan === 'instead' && did?.title === NAMES[x.kind] && did.mins === x.mins) change('did', was.did ?? null);
    let ok = !Object.keys(patch).length || await training.setDay(x.date, patch);
    if (ok && Object.keys(patch).length) undo.push(() => training.setDay(x.date, before));
    if (ok && x.plan === 'climb' && !was.trained && !others.some(o => o.plan === 'climb')) { ok = await training.mark(x.date, { trained: false }); if (ok) undo.push(() => training.mark(x.date, { trained: true })); }
    if (ok) ok = await F().save(() => F().db().doc(path).delete());
    s.busy = false;
    if (!ok) { for (const back of undo) await back(); s.error = 'That did not delete. Try again.'; return redrawIf(s); }
    delete M.extra[s.id]; if (M.sheet === s) closeSheet(); refresh();
    F().toast('Session deleted', async () => { if (await F().save(() => F().db().doc(path).set(x))) { M.extra[s.id] = x; for (const back of undo) await back(); refresh(); } });
  }

  /* ---------- set logger ---------- */
  const stepOf = () => (T().unit() === 'kg' ? .5 : 1);
  const convert = (v, from, to) => (from === to ? v : to === 'kg' ? Math.round(v / LiftMath.KG * 2) / 2 : Math.round(v * LiftMath.KG));
  function openLogger(key = '') {
    if (T().status() !== 'ok') return F().toast(F().S.db === null ? 'Storage is not available here, so sets cannot be saved' : 'Still loading, try again in a moment');
    const date = F().today(), { X, d } = T().on(date), order = T().lifts(X, d).filter(l => !l.replaced).map(l => l.key);
    if (key && !order.includes(key)) order.push(key);
    const L = { type: 'logger', date, order, key: '', n: null, draft: null, view: 'set', since: 0, typing: false, busy: false };
    L.key = key || order.find(k => !complete(L, k)) || order[0] || '';
    L.view = !L.key ? 'list' : !key && order.every(k => complete(L, k)) ? 'end' : 'set';
    openSheet(L);
  }
  const doneSets = (L, key) => T().sets().filter(s => s.date === L.date && s.key === key).sort((a, b) => a.set - b.set);
  function targetOf(L, key) {
    const { X, d } = T().on(L.date), hit = T().lifts(X, d).find(l => l.key === key);
    return hit ? hit.target : d.did ? 1 : d.easy ? 2 : 3;
  }
  const complete = (L, key) => doneSets(L, key).length >= targetOf(L, key);
  const nextNumber = (L, key) => { const used = new Set(doneSets(L, key).map(s => s.set)); let n = 1; while (used.has(n) && n < 8) n++; return n; };
  // Today's set before this one, else the same set last time, else no weight at all.
  function draftFor(L, n) {
    const done = doneSets(L, L.key), saved = done.find(s => s.set === n);
    const from = saved || done.filter(s => s.set < n).pop() || done[done.length - 1] || T().last(L.key, L.date).find(s => s.set === n);
    const base = from ? { w: from.weight, unit: from.unit, r: from.reps } : { w: null, unit: T().unit(), r: T().LIFT[L.key].reps };
    return { ...base, id: `${L.key}:${n}`, kept: !!saved, touched: false };
  }
  function current(L) {
    const n = L.n || nextNumber(L, L.key);
    if (!L.draft || L.draft.id !== `${L.key}:${n}` || (!L.draft.touched && !L.draft.kept)) L.draft = draftFor(L, n);
    return { n, draft: L.draft, body: !!T().LIFT[L.key].body };
  }
  const shown = draft => (draft.w === null ? null : convert(draft.w, draft.unit, T().unit()));
  function setWeight(L, value) {
    Object.assign(L.draft, { w: value === null ? null : Math.round(Math.min(1000, Math.max(0, value)) * 100) / 100, unit: T().unit(), touched: true, weighed: true });
    paintLogger();
  }
  function rulerTicks(v, step) {
    const at = Math.round((v ?? 0) / step), out = [];
    for (let i = at - 20; i <= at + 20; i++) {
      if (i < 0) continue;
      const major = i % 5 === 0;
      out.push(`<span class="${major ? 'major' : ''}" style="left:calc(50% + ${((i - (v ?? 0) / step) * 10).toFixed(1)}px)">${major ? `<em>${+(i * step).toFixed(1)}</em>` : ''}</span>`);
    }
    return out.join('');
  }
  function weightControls(L, draft) {
    const v = shown(draft), unit = T().unit(), step = stepOf();
    const big = L.typing ? `<input class="mb-weight" data-mb-field="weight" type="text" inputmode="decimal" maxlength="6" value="${v ?? ''}" aria-label="Weight in ${unit}">` : btn('type', v === null ? '<span class="mb-pick">Pick your bell</span>' : `${v}<small>${unit}</small>`, 'mb-weight', `aria-label="${v === null ? 'Pick your bell. Type a weight' : `${v} ${unit}. Type a weight`}"`);
    return `${big}<div class="mb-units" role="group" aria-label="Weight unit">${['lb', 'kg'].map(u => btn('unit:' + u, u, 'mb-chip', `aria-pressed="${u === unit}"`)).join('')}</div>
      <div id="mb-ruler" data-mb-ruler role="slider" tabindex="0" aria-label="Weight" aria-valuemin="0" aria-valuemax="1000" aria-valuenow="${v ?? 0}" aria-valuetext="${v === null ? 'not chosen' : `${v} ${unit}`}">${rulerTicks(v, step)}<i></i></div>
      <div class="mb-reps mb-nudge">${btn('w:-1', '−', 'mb-step', `aria-label="${step} ${unit} lighter"`)}<p><span>weight, ${step} ${unit} at a time</span></p>${btn('w:1', '+', 'mb-step', `aria-label="${step} ${unit} heavier"`)}</div>`;
  }
  function lastLine(L) {
    const was = T().last(L.key, L.date); if (!was.length) return 'No earlier sets';
    const body = T().LIFT[L.key].body, unit = T().unit(), w = s => convert(s.weight, s.unit, unit);
    const same = !body && was.every(s => w(s) === w(was[0]));
    return `Last time, ${day(was[0].date)}: ${body ? was.map(s => s.reps).join(', ') + ' reps' : same ? `${w(was[0])} ${unit} × ${was.map(s => s.reps).join(', ')}` : was.map(s => `${w(s)} × ${s.reps}`).join(', ') + ` ${unit}`}`;
  }
  const restText = L => { const s = Math.max(0, Math.round((Date.now() - L.since) / 1000)); return `Rest ${Math.floor(s / 60)}:${F().two(s % 60)}`; };
  function setView(L) {
    const lift = T().LIFT[L.key], { n, draft, body } = current(L), done = doneSets(L, L.key), editing = !!L.n && done.some(s => s.set === n);
    const label = s => (s.body ? `${s.reps} reps` : `${convert(s.weight, s.unit, T().unit())} × ${s.reps}`);
    const chipsDone = done.map(s => btn('edit-set:' + s.set, `${s.set}: ${label(s)}`, 'mb-chip', `aria-pressed="${s.set === n}" aria-label="Edit set ${s.set}, ${label(s)}"`)).join('');
    return `<p class="mb-label">Set ${n} of ${Math.max(targetOf(L, L.key), n, done.length)}${L.date !== F().today() ? ` · logging ${day(L.date)}` : ''}</p><h3 class="mb-head">${lift.name}</h3><p class="mb-note">${h(lastLine(L))}</p>
      ${body ? '<p class="mb-body">Bodyweight</p>' : weightControls(L, draft)}
      <div class="mb-reps">${btn('r:-1', '−', 'mb-step', 'aria-label="One rep fewer"')}<p><b>${draft.r}</b><span>${lift.side ? 'reps each side' : 'reps'}</span></p>${btn('r:1', '+', 'mb-step', 'aria-label="One rep more"')}</div>
      <div class="mb-actions">${btn('log-set', editing ? `Save set ${n}` : `Log set ${n}`, 'mb-primary', (!body && !(shown(draft) > 0)) || L.busy ? 'disabled' : '')}${editing ? `${btn('delete-set', `Delete set ${n}`, 'mb-link danger')}${btn('cancel-edit', 'Cancel', 'mb-link')}` : ''}</div>
      <p id="mb-rest" role="timer">${L.since ? restText(L) : ''}</p><div class="mb-chips">${chipsDone}</div>
      <div class="mb-three">${btn('later', 'Do later', 'mb-link')}${btn('view:swap', 'Swap', 'mb-link')}${btn('view:list', 'All lifts', 'mb-link')}</div>`;
  }
  function listView(L) {
    const swap = L.view === 'swap', keys = [...L.order, ...Object.keys(T().LIFT).filter(k => !L.order.includes(k))];
    const item = k => `<li>${btn((swap ? 'swap:' : 'go:') + k, `<span>${T().LIFT[k].name}${L.order.includes(k) ? '' : '<small>Not on today’s list</small>'}</span><span class="mb-num">${doneSets(L, k).length}${L.order.includes(k) ? ` / ${targetOf(L, k)}` : ''}</span>`, 'mb-lift')}</li>`;
    return `<h3 class="mb-head">${swap ? 'Swap for which lift?' : 'All lifts'}</h3><ul class="mb-list">${keys.filter(k => !swap || k !== L.key).map(item).join('')}</ul>
      <div class="mb-actions">${swap ? btn('view:set', 'Keep this lift', 'mb-secondary') : btn('view:end', 'Finish', 'mb-secondary')}</div>`;
  }
  function endView(L) {
    const sets = T().sets().filter(s => s.date === L.date), unit = T().unit();
    const pounds = sets.filter(s => !s.body).reduce((a, s) => a + LiftMath.volume(s), 0), vol = unit === 'kg' ? pounds / LiftMath.KG : pounds;
    const items = [...new Set(sets.map(s => s.key))].map(k => `<li><span>${T().LIFT[k].name}</span><span class="mb-num">${setCount(sets.filter(s => s.key === k).length)}</span></li>`).join('');
    return `<h3 class="mb-head">${sets.length ? `${setCount(sets.length)} logged.` : 'No sets logged yet.'}</h3><p class="mb-label">${day(L.date)}${vol ? ` · ${n0(vol)} ${unit} moved` : ''}</p><ul class="mb-list">${items}</ul>
      <div class="mb-actions">${btn('finish', 'Mark session done', 'mb-primary', sets.length ? '' : 'disabled')}${btn('view:list', 'All lifts', 'mb-secondary')}</div>`;
  }
  function paintLogger() {
    const L = M.sheet; if (L?.type !== 'logger') return;
    const state = T().status();
    if (state !== 'ok') return T().paint('mb-sheet-body', line(state === 'off' ? NO_STORE : 'Loading your sets…'));
    if (!T().LIFT[L.key] && (L.view === 'set' || L.view === 'swap')) L.view = 'list';
    const held = document.activeElement, cmd = held?.dataset?.mbDo, inside = el('mb-sheet').contains(held);
    T().paint('mb-sheet-body', L.view === 'set' ? setView(L) : L.view === 'end' ? endView(L) : listView(L));
    if (inside && (!el('mb-sheet').contains(document.activeElement) || (cmd && document.activeElement.dataset.mbDo !== cmd))) (cmd && el('mb-sheet').querySelector(`[data-mb-do="${CSS.escape(cmd)}"]:not([disabled])`) || el('mb-sheet')).focus({ preventScroll: true });
  }
  function moveOn(L) {
    Object.assign(L, { n: null, draft: null, typing: false });
    if (!complete(L, L.key)) return;
    const at = L.order.indexOf(L.key), next = [...L.order.slice(at + 1), ...L.order.slice(0, at)].find(k => !complete(L, k));
    if (next) L.key = next; else L.view = 'end';
  }
  async function logSet(L) {
    if (L.busy || M.saving || Date.now() - (L.savedAt || 0) < 500) return; // a double tap must not log the next set
    const { n, draft, body } = current(L);
    const editing = doneSets(L, L.key).some(s => s.set === n), keep = editing && !draft.weighed;
    const set = { weight: body ? 0 : keep ? draft.w : shown(draft), unit: keep ? draft.unit : T().unit(), reps: draft.r };
    L.busy = M.saving = true; paintLogger();
    const ok = await T().saveSet(L.date, L.key, n, set);
    L.busy = M.saving = false;
    if (ok) { L.savedAt = Date.now(); if (!editing) L.since = Date.now(); moveOn(L); }
    if (M.sheet === L) paintLogger();
  }
  async function deleteSet(L) {
    if (L.busy || !L.n) return;
    L.busy = true;
    if (await T().saveSet(L.date, L.key, L.n, null)) Object.assign(L, { n: null, draft: null });
    L.busy = false; paintLogger();
  }
  function swapLift(L, key) {
    const order = L.order.filter(k => k !== key), at = order.indexOf(L.key);
    if (at < 0) order.push(key); else order[at] = key;
    Object.assign(L, { order, key, n: null, draft: null, view: 'set' });
    T().open(L.date, key);
  }
  function later(L) {
    const at = L.order.indexOf(L.key), rest = L.order.filter(k => k !== L.key);
    L.order = [...rest, L.key];
    const next = [...rest.slice(at), ...rest.slice(0, at)].find(k => !complete(L, k));
    if (next) Object.assign(L, { key: next, n: null, draft: null, typing: false }); else F().toast('This is the only lift left');
  }
  async function finish(L) {
    const { d } = T().on(L.date), main = d.type === 'kettlebell' && !d.own;
    let ok = main ? await T().mark(L.date, { trained: true }) : await T().setDay(L.date, { strength: true });
    if (ok && d.rest) ok = await T().mark(L.date, { trained: true });
    if (ok) { F().toast('Session marked done'); if (M.sheet === L) closeSheet(); }
  }
  const LOGGER = {
    type: L => { L.typing = true; paintLogger(); el('mb-sheet').querySelector('[data-mb-field="weight"]')?.select(); },
    w: (L, v) => { const now = shown(L.draft); setWeight(L, (now ?? 0) + stepOf() * +v); },
    r: (L, v) => { L.draft.r = Math.min(200, Math.max(1, L.draft.r + +v)); L.draft.touched = true; paintLogger(); },
    unit: async (L, v) => { const done = T().setUnit(v); paintLogger(); await done; paintLogger(); },
    'log-set': L => logSet(L), 'delete-set': L => deleteSet(L), finish: L => finish(L),
    'edit-set': (L, v) => { Object.assign(L, { n: +v, draft: null }); paintLogger(); },
    'cancel-edit': L => { Object.assign(L, { n: null, draft: null }); paintLogger(); },
    later: L => { later(L); paintLogger(); },
    view: (L, v) => { L.view = v; paintLogger(); el('mb-sheet').focus({ preventScroll: true }); },
    go: (L, v) => { if (!L.order.includes(v)) { L.order.push(v); T().open(L.date, v); } Object.assign(L, { key: v, n: null, draft: null, view: 'set' }); paintLogger(); },
    swap: (L, v) => { swapLift(L, v); paintLogger(); }
  };

  /* ---------- actions ---------- */
  const todayPlan = () => T().on(F().today()).d;
  const water = () => F().addLog({ title: 'Water', water_ml: 250 }, { date: F().today() });
  function undoWater() {
    const f = F(), w = f.logsOn(f.today()).filter(l => l.water_ml && !f.isFood(l)).pop();
    if (w) f.save(() => f.db().doc('food_logs/' + w.id).delete());
  }
  function photo() {
    openSheet(newMeal());
    el('mb-sheet-body').querySelector('input[type=file]')?.click();
  }
  function go(tab) {
    if (!SCREENS[tab]) return;
    M.tab = tab; closeSheet(); el('mb-screen').innerHTML = ''; paintScreen(); scrollTo(0, 0);
  }
  function fullView(on) {
    M.full = on; mode(); F().refresh(); scrollTo(0, 0);
    document.querySelector(on ? '[data-mb-do="app"]' : '[data-mb-do="full"]')?.focus({ preventScroll: true });
  }
  const doneMark = () => { const d = todayPlan(); return d.rest ? T().setDay(d.date, { walk: !d.walk }) : T().mark(d.date, { trained: !T().on(d.date).d.main }); };
  const ACTIONS = {
    tab: go, close: closeSheet, full: () => fullView(true), app: () => fullView(false),
    plus: () => openSheet({ type: 'plus' }), meal: () => openSheet(newMeal()), photo, other: () => openSheet(newOther()),
    water: () => { if (M.sheet) closeSheet(); water(); }, 'undo-water': undoWater,
    repeat: i => { const m = repeats()[i]; if (m) F().addLog({ ...m, method: 'Quick' }, { date: F().today() }); },
    edit: id => F().editDialog(id), session: openSession, checkin: () => window.Body.checkin(),
    log: () => openLogger(), lift: key => openLogger(key), anyway: key => { T().open(F().today(), key); refresh(); },
    easy: () => T().mark(F().today(), { easy: !todayPlan().easy }), done: doneMark,
    strength: () => { const d = todayPlan(), on = !d.strength; T().setDay(d.date, { strength: on }).then(ok => { if (ok && d.rest) T().mark(d.date, { trained: on }); }); },
    practice: () => T().setDay(F().today(), { murph: !todayPlan().log.murph }), daily: () => T().setDay(F().today(), { pushups: !todayPlan().log.pushups }),
    feel: v => T().setDay(F().today(), { run: todayPlan().log.run === v ? null : v })
  };
  const SHEET = {
    meal: { mic: dictate, estimate, 'save-meal': saveMeal, 'drop-photo': dropPhoto, 'back-meal': s => { s.step = 'write'; s.error = ''; drawSheet(); } },
    other: {
      'o-kind': (s, v) => { s.kind = v; s.error = ''; drawSheet(); }, 'o-effort': (s, v) => { s.effort = s.effort === v ? '' : v; drawSheet(); },
      'o-feel': (s, v) => { s.feel = v; s.error = ''; drawSheet(); }, 'o-save': submitOther, 'o-mode': chooseOther
    }, session: { 's-delete': deleteSession }, logger: LOGGER
  };
  function click(ev) {
    const b = ev.target.closest('[data-mb-do]'); if (!b || b.disabled) return;
    const c = b.dataset.mbDo, i = c.indexOf(':'), cmd = i < 0 ? c : c.slice(0, i), arg = i < 0 ? '' : c.slice(i + 1);
    const own = M.sheet && b.closest('#mb-sheet') && SHEET[M.sheet.type]?.[cmd];
    if (own) own(M.sheet, arg); else ACTIONS[cmd]?.(arg);
    // Keeps focus on a chip whose sheet was just redrawn.
    if (own && M.sheet && M.sheet.type !== 'logger' && !document.contains(b)) el('mb-sheet').querySelector(`[data-mb-do="${CSS.escape(c)}"]`)?.focus({ preventScroll: true });
  }
  function input(ev) {
    const k = ev.target.dataset?.mbField, s = M.sheet; if (!k || !s || k === 'photo' || k === 'weight') return;
    if (s.step === 'confirm' && k !== 'time') s.meal[k] = ev.target.value; else s[k] = ev.target.value;
    if (k === 'text' && ev.isTrusted) s.voice = false;
  }
  function typedWeight(box) {
    const L = M.sheet; if (L?.type !== 'logger' || !L.typing) return;
    L.typing = false;
    const p = LiftMath.parse(box.value, 1).weight;
    if (p !== null) setWeight(L, p); else { if (box.value.trim()) F().toast('Enter a weight such as 35'); paintLogger(); }
  }
  async function change(ev) {
    const x = ev.target.dataset || {};
    if (x.mbField === 'photo' && M.sheet?.type === 'meal') return addPhoto(M.sheet, ev.target.files[0]);
    if (x.mbField === 'weight') return typedWeight(ev.target);
    // The saved value is repainted; a rejected one goes back to what it was.
    if (x.mbMu && !await T().saveMurph(x.mbDate, x.mbMu, ev.target.value)) { ev.target.value = ev.target.getAttribute('value') || ''; }
  }
  function trap(ev) {
    const all = [...el('mb-sheet').querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent);
    const first = all[0], last = all[all.length - 1], at = document.activeElement;
    if (ev.shiftKey && (at === first || at === el('mb-sheet'))) { ev.preventDefault(); last?.focus(); }
    else if (!ev.shiftKey && at === last) { ev.preventDefault(); first?.focus(); }
  }
  function rulerKey(ev) {
    const L = M.sheet, steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[ev.key];
    if (ev.key === 'Home') { ev.preventDefault(); return setWeight(L, 0); }
    if (steps) { ev.preventDefault(); setWeight(L, (shown(L.draft) ?? 0) + steps * stepOf()); }
  }
  function key(ev) {
    if (!active() || !M.sheet || el('dlg').open) return;
    if (ev.key === 'Escape') { ev.preventDefault(); return closeSheet(); }
    if (ev.key === 'Tab') return trap(ev);
    if (ev.target.id === 'mb-ruler') return rulerKey(ev);
    if (ev.key === 'Enter' && ev.target.dataset?.mbField === 'weight') { ev.preventDefault(); typedWeight(ev.target); }
  }
  // Ruler: drag to slide the scale under the needle, or tap a mark to jump to it.
  function grab(ev) {
    const r = ev.target.closest?.('[data-mb-ruler]'); if (!r || M.sheet?.type !== 'logger') return;
    r.setPointerCapture?.(ev.pointerId);
    M.ruler = { x: ev.clientX, from: shown(M.sheet.draft) ?? 0, moved: false, box: r.getBoundingClientRect() };
  }
  function drag(ev) {
    const g = M.ruler; if (!g) return;
    const dx = ev.clientX - g.x; if (!g.moved && Math.abs(dx) < 5) return;
    g.moved = true; setWeight(M.sheet, g.from - Math.round(dx / 10) * stepOf());
  }
  function drop(ev) {
    const g = M.ruler; if (!g) return;
    M.ruler = null;
    if (!g.moved && ev.type === 'pointerup') setWeight(M.sheet, g.from + Math.round((g.x - g.box.left - g.box.width / 2) / 10) * stepOf());
  }
  // A modal dialog sits above everything, so the toast joins it in the top layer to stay readable.
  function liftToast() {
    const t = el('toast'), up = active() && el('dlg').open && t.classList.contains('on') && !!t.showPopover;
    if (up) { t.popover = 'manual'; if (!t.matches(':popover-open')) t.showPopover(); }
    else if (t.hasAttribute('popover')) t.removeAttribute('popover');
  }

  function connect(db) {
    const from = F().shift(F().today(), -27);
    db.collection('extra_sessions').where('date', '>=', from).onSnapshot(s => {
      M.extra = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (!s.metadata.fromCache) M.extraState = 'ok'; refresh();
    }, e => { console.error(e); M.extraState = 'off'; refresh(); });
  }
  // What survives a republish. A photo cannot be carried over, only the words around it.
  function keep() {
    const s = M.sheet;
    return { tab: M.tab, sheet: s && { ...s, busy: false, photo: null, url: '', error: s.photo && s.step === 'write' ? 'The page updated, so add the photo again.' : '' } };
  }
  function restore(d) {
    if (!d) return;
    if (SCREENS[d.tab]) M.tab = d.tab;
    // Opened once app.js has built window.Fuel.
    if (d.sheet && TITLES[d.sheet.type]) setTimeout(() => safe(() => openSheet(d.sheet)), 0);
  }

  function start() {
    shell();
    document.addEventListener('click', click);
    document.addEventListener('input', input);
    document.addEventListener('change', change);
    document.addEventListener('keydown', key);
    document.addEventListener('focusout', ev => { if (ev.target.dataset?.mbField === 'weight') typedWeight(ev.target); });
    for (const [type, fn] of [['pointerdown', grab], ['pointermove', drag], ['pointerup', drop], ['pointercancel', drop]]) document.addEventListener(type, fn);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    new MutationObserver(() => { if (active()) paintBanner(); }).observe(el('banner'), { attributes: true, childList: true });
    new MutationObserver(liftToast).observe(el('toast'), { attributes: true, attributeFilter: ['class'] });
    setInterval(() => { const L = M.sheet, box = el('mb-rest'); if (L?.type === 'logger' && L.since && box) box.textContent = restText(L); }, 1000);
    phone.addEventListener('change', mode);
    mode();
  }
  start();
  return { refresh, connect, keep, restore };
})();
