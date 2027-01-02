'use strict';
// Tab 4. Running, with the strength and climbing week it sits beside. Pure maths first (also usable from node).
const RunMath = (() => {
  const add = (s, k) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10); };
  const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const monday = s => add(s, -((new Date(s + 'T00:00Z').getUTCDay() + 6) % 7));
  const list = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const sum = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const START = '2026-12-28', GOAL = '2027-12-31', TARGET = 180, COUNTS = 10; // minutes; a session counts from 10 minutes
  const GROUP = { Climbing: 'climb', Strength: 'strength', Walk: 'walk', Run: 'run' };
  const group = w => GROUP[w.kind] || 'other';
  // Hard = at least 40% of the time in Apple's heart-rate zones 4 and 5. Easy and hard are never averaged together.
  const hard = w => { const z = list(w.zones), all = sum(z, x => x); return all > 0 && ((z[3] || 0) + (z[4] || 0)) / all >= .4; };
  const dateOf = w => w.start.slice(0, 10);

  function week(workouts, mon, to) {
    const all = workouts.filter(w => dateOf(w) >= mon && dateOf(w) < add(mon, 7)), by = {};
    for (const w of all) by[group(w)] = (by[group(w)] || 0) + w.min;
    return { mon, all, by, min: sum(all, w => w.min), sessions: all.filter(w => w.min >= COUNTS).length, km: sum(all.filter(w => group(w) === 'run'), w => w.km), full: add(mon, 6) <= to };
  }
  // Weeks oldest first. Growth is only judged between two full weeks, and only from a base of 60+ minutes.
  function weeks(workouts, from, to, today) {
    const out = []; for (let m = monday(from); m <= monday(today); m = add(m, 7)) out.push(week(workouts, m, to));
    out.forEach((w, i) => { const p = out[i - 1]; w.jump = p && w.full && p.min >= 60 && w.min / p.min > 1.1 ? Math.round((w.min / p.min - 1) * 100) : 0; });
    return out;
  }
  // Minutes so far, plus the average of the last four full weeks carried to the goal date.
  function projection(wks, to) {
    const recent = wks.filter(w => w.full).slice(-4); if (recent.length < 4) return null;
    const rate = sum(recent, w => w.min) / 4, done = sum(wks.filter(w => w.mon >= START), w => w.min), from = to < START ? add(START, -1) : to;
    const left = Math.max(0, gap(from, GOAL)) / 7, goal = TARGET * (gap(START, GOAL) + 1) / 7, total = done + rate * left;
    return { rate, total, goal, need: left ? Math.max(0, (goal - done) / left) : 0 };
  }
  function streak(wks, marked) {
    let n = 0; const ok = w => w.sessions + marked(w.mon) >= 3;
    for (let i = wks.length - 1; i >= 0; i--) { if (ok(wks[i])) n++; else if (i === wks.length - 1 || !wks[i].full) continue; else break; }
    return n;
  }
  const pace = a => { const km = sum(a, w => w.km); return km ? { n: a.length, sec: sum(a, w => w.min) * 60 / km, bpm: sum(a, w => w.bpm * w.min) / sum(a, w => w.min) } : null; };
  // Metres moved per heartbeat. Only steady walks of 10+ minutes; runs are kept apart.
  const walks = workouts => workouts.filter(w => group(w) === 'walk' && w.indoor && w.km && w.bpm && w.min >= COUNTS).map(w => ({ date: dateOf(w), v: w.km * 1000 / (w.min * w.bpm), w }));
  return { add, gap, monday, list, sum, group, hard, dateOf, weeks, projection, streak, pace, walks, START, GOAL, TARGET, COUNTS };
})();
if (typeof module !== 'undefined') module.exports = RunMath;

if (typeof window !== 'undefined') window.Running = (() => {
  const M = RunMath, R = { data: null, state: {}, events: {}, got: new Set(), failed: false, view: 'week', review: 'climb', open: true, chart: 'volume' }, html = {};
  const F = () => window.Fuel, el = id => document.getElementById(id), h = v => F().h(v);
  const day = (d, o = { month: 'short', day: 'numeric' }) => F().parse(d).toLocaleDateString('en-US', o);
  const wd = d => day(d, { weekday: 'short' }), clock = s => `${Math.floor(Math.round(s) / 60)}:${F().two(Math.round(s) % 60)}`, hours = m => `${Math.floor(Math.round(m) / 60)}:${F().two(Math.round(m) % 60)}`;
  const NAME = { climb: 'Climbing', strength: 'Kettlebell', walk: 'Walk', run: 'Run', other: 'Class' }, HUE = { climb: 'var(--acc)', strength: 'var(--ink)', walk: 'var(--teal)', run: 'var(--blue)', other: 'var(--edge)' };
  // Session lengths follow a typical week. Steps and effort are coaching suggestions, not readings.
  const PLAN = {
    kettlebell: { name: 'Kettlebell', title: 'Kettlebell strength', span: '20–30 min', mins: 25, steps: [['Warm-up', '4 min', 'hips and shoulders', '2–3'], ['Main set', '17 min', 'squat, swing, press, row', '7'], ['Cool-down', '4 min', 'easy stretching', '2']],
      cues: ['Rest until you can keep good form on the next set.', 'When every set feels like 7/10 or easier, add a rep. When you reach the top of your rep range, go up a bell.', 'Write down bell weight and reps. The watch does not record them, and they are the real sign of getting stronger.'] },
    climbing: { name: 'Climbing', title: 'Steady climbing', span: '30–45 min', mins: 38, steps: [['Warm-up', '8 min', 'very easy routes', '2–3'], ['Main set', '24 min', 'routes you can finish', '6'], ['Cool-down', '6 min', 'forearms and shoulders', '2']],
      cues: ['Fingers and elbows adapt more slowly than muscle, so stop before your grip fails.', 'Rest about as long as you climb.', 'Climb down or step off where you can, to keep landings soft.'] },
    cardio: { name: 'Easy cardio', title: 'Easy cardio', span: '20–30 min', mins: 25, steps: [['Warm-up', '5 min', 'slow walk', '2'], ['Main set', '15 min', 'brisk walk', '4'], ['Cool-down', '5 min', 'slow walk', '2']],
      cues: ['You should be able to talk in full sentences.', 'Build running up slowly. Stop if anything hurts.'] }
  };
  const EASY = { kettlebell: 'Light bell, 15–20 min', climbing: 'Easy routes only, 30 min', cardio: 'Walk, 20 min' };
  const REST = { name: 'Rest', cues: ['Muscle is built on rest days. Eat your protein and sleep well.', 'An easy walk is fine if you feel like moving.'] };
  // One date's session. The Murph plan replaces the usual one on its days; see session() in training.js.
  function planOn(date) {
    let x = null; try { x = window.Training?.session?.(date) || null; } catch (e) { console.error(e); }
    const type = x?.type || F().typeOf(F().dow(date)), plan = x ? (x.steps ? x : REST) : PLAN[type] || REST;
    return { date, type, plan, rest: plan === REST, logged: !!x?.done };
  }
  const easyOf = d => d.plan.easy || EASY[d.type];
  // What was recorded, when it was something other than the planned session: a run on a kettlebell day shows as a run.
  const WANT = { kettlebell: ['strength'], climbing: ['climb'], cardio: ['run', 'walk'] };
  function insteadOf(d) {
    const did = [...new Set(d.done.filter(w => w.min >= M.COUNTS).map(w => M.group(w)))];
    return did.length && (d.rest || !did.some(g => (WANT[d.type] || []).includes(g))) ? did.map((g, i) => (i ? NAME[g].toLowerCase() : NAME[g])).join(' and ') : '';
  }
  const ready = () => R.got.size === 3, waiting = () => (R.failed || F().S.db === null ? 'Not available in this view' : 'Loading your sessions…');

  function model() {
    const f = F(), t = f.today(), workouts = (R.data?.workouts || []).filter(w => typeof w.start === 'string' && w.min > 0), to = R.data?.exported?.slice(0, 10) || '';
    const wks = R.data ? M.weeks(workouts, R.data.from || M.dateOf(workouts[0]), to, t) : [], mon = f.monday(t);
    const on = d => workouts.filter(w => M.dateOf(w) === d), marked = d => (!!R.state[d]?.trained || planOn(d).logged) && !on(d).some(w => w.min >= M.COUNTS);
    const markedIn = m => Array.from({ length: 7 }, (_, i) => M.add(m, i)).filter(marked).length;
    const days = Array.from({ length: 7 }, (_, i) => { const date = f.shift(mon, i), done = on(date); const p = planOn(date); return { ...p, done, instead: insteadOf({ ...p, done }), min: M.sum(done, w => w.min), ok: done.some(w => w.min >= M.COUNTS) || marked(date), marked: marked(date), today: date === t, past: date < t, easy: !!R.state[date]?.easy }; });
    const keyDay = [...days].reverse().find(d => d.type === 'kettlebell')?.date, now = wks[wks.length - 1];
    return { t, to, mon, workouts, wks, days, keyDay, on, target: days.filter(d => !d.rest).length, min: now?.min || 0, sessions: (now?.sessions || 0) + markedIn(mon), proj: R.data ? M.projection(wks, to) : null, streak: M.streak(wks, markedIn), week: Math.max(1, Math.floor(M.gap(M.START, t) / 7) + 1), of: Math.ceil((M.gap(M.START, M.GOAL) + 1) / 7) };
  }
  // Redraws a block only when it changed, and keeps keyboard focus.
  function put(id, s) {
    if (html[id] === s) return; html[id] = s;
    const key = document.activeElement?.dataset?.run, inside = key && el(id).contains(document.activeElement);
    el(id).innerHTML = s; if (inside) el(id).querySelector(`[data-run="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- cards ---------- */
  function hero(X) {
    const p = X.proj, left = Math.max(0, Math.floor(M.gap(X.t, M.GOAL) / 7)), slow = p && Math.ceil(p.need - p.rate);
    put('rn-hero', `<div class="rn-strip"><p class="rn-eye">Active plan · Week ${Math.min(X.week, X.of)} of ${X.of}</p><button class="rn-dec" data-run="decode"><i>?</i> Decode metrics</button></div>
      <div class="rn-proj"><div><p class="rn-lab">Projected training by end of 2027 <button class="rn-q" data-run="decode" aria-label="How this is worked out">?</button></p>
      ${p ? `<p class="rn-big"><b>${hours(p.total)}</b><span>/ ${hours(p.goal)} h<small>stronger and fitter</small></span></p><div class="rn-pills"><span class="rn-pill dark">${slow > 0 ? `+${slow} min a week to close` : 'On pace for the goal'} · ${Math.round(p.rate)} min now</span><span class="rn-pill">${left} weeks left</span></div>` : `<p class="rn-none">${ready() ? 'Needs four full weeks of watch data.' : waiting()}</p>`}</div>
      <article class="rn-ev" aria-label="Upcoming events">${events(X)}</article></div>`);
  }
  // Murph day sits with the events until it has passed, unless you added your own entry for it.
  const murphDay = () => { const g = window.Training?.goal?.(); return g && !Object.values(R.events).some(e => /murph/i.test(e.name)) ? [{ id: '', name: 'The Murph', date: g.date, kind: 'Murph' }] : []; };
  const upcoming = t => Object.entries(R.events).map(([id, e]) => ({ id, name: String(e.name || 'Event'), date: String(e.date || ''), kind: String(e.kind || 'Event') })).concat(murphDay()).filter(e => /^\d{4}-\d\d-\d\d$/.test(e.date) && e.date >= t).sort((a, b) => (a.date < b.date ? -1 : 1));
  function events(X) {
    const next = upcoming(X.t), e = next[0], badge = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4M6 5h11l-2.500 3.500L17 12H6"/></svg>';
    const row = e ? `<button class="rn-race" data-run="${e.id ? `event:${h(e.id)}` : 'training'}"><span class="rn-badge">${badge}</span><span><b>${h(e.name)}</b><small>${day(e.date)} · ${M.gap(X.t, e.date)} days</small></span></button>` : `<div class="rn-race"><span class="rn-badge">${badge}</span><span><b>Goal date</b><small>Dec 31, 2027 · ${Math.max(0, M.gap(X.t, M.GOAL))} days</small></span></div>`;
    return `<p class="rn-eye">Upcoming events</p>${row}<div class="rn-evf"><small>${next.length > 1 ? `+${next.length - 1} more` : e ? '' : 'None yet'}</small><button class="rn-add" data-run="event">+ Add event</button></div>`;
  }

  function weekly(X) {
    const pct = Math.round(X.min / M.TARGET * 100), from = M.add(X.to || X.t, -27), kb = X.workouts.filter(w => M.group(w) === 'strength' && M.dateOf(w) >= from).length;
    const node = d => {
      const cls = d.ok ? 'done' : d.today ? 'now' : d.rest ? 'rest' : '', lab = d.min ? `${Math.round(d.min)} min` : d.marked ? 'Done' : d.rest ? 'Rest' : d.past ? 'No record' : ({ rounds: 'Rounds', murph: 'Murph', test: 'Tests', run: 'Run', legs: 'Run, legs' })[d.plan.role] || (d.type === 'climbing' ? 'Climb' : d.type === 'kettlebell' ? 'Bells' : 'Cardio');
      return `<div class="${cls}${d.today ? ' today' : ''}"><span>${wd(d.date)}</span><i>${d.ok ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.500l4 4 8-9"/></svg>' : ''}</i><small>${lab}</small></div>`;
    };
    put('rn-week', `<div class="rn-wh"><span class="rn-streak">${X.streak}-week streak</span><p><b>${X.sessions} of ${X.target}</b> sessions done</p><p class="r"><b>${Math.round(X.min)} of ${M.TARGET}</b> min</p></div>
      <div class="rn-nodes">${X.days.map(node).join('')}</div>
      <div class="rn-bar"><div class="rn-ticks" role="img" aria-label="${pct}% of this week’s minutes"><i style="width:${Math.min(100, pct)}%"></i></div><b>${pct}%</b></div>
      <p class="rn-note">${!R.data ? (ready() ? 'No watch data here yet.' : waiting()) : `Watch data to ${day(X.to)}. It has ${kb === 0 ? 'no kettlebell sessions' : kb === 1 ? 'only 1 kettlebell session' : `${kb} kettlebell sessions`} in the last 4 weeks; your plan is 3 a week.`}</p>`);
  }

  // Staggered dots that shrink and fade away from the glow.
  const DOTS = (() => { let s = ''; for (let r = 0; r < 11; r++) for (let c = 0; c < 38; c++) { const x = c * 18 + (r % 2 ? 9 : 0), y = r * 15.5 + 4, k = 1 - Math.hypot((x - 440) / 400, (y - 20) / 165); if (k > .04) s += `<circle cx="${x}" cy="${y}" r="${(1.6 + 2.4 * Math.min(1, k * 1.25)).toFixed(1)}" opacity="${Math.min(.8, k * .85).toFixed(2)}"/>`; } return `<svg class="rn-dots" viewBox="0 0 640 170" preserveAspectRatio="xMaxYMin slice" fill="#fff" aria-hidden="true">${s}</svg>`; })();
  const steps = (p, easy) => p.steps.map(([n, len, what, eff], i) => `<li class="${i === 1 ? 'main' : ''}"><i>${i + 1}</i><b>${n}</b><span>${easy && i === 1 ? 'shorter, lighter' : `${len} · ${what}`}</span><strong>@ ${easy && i === 1 ? '4' : eff}/10 effort</strong></li>`).join('');
  function today(X) {
    const now = X.days.find(d => d.today); let d = now, next = false;
    if (now.rest && !now.ok) { next = true; for (let i = 1; i < 8; i++) { const x = planOn(F().shift(X.t, i)); if (!x.rest) { d = { ...x, easy: false }; break; } } }
    if (now.instead) {
      put('rn-today', `${DOTS}<div class="rn-top"><span>TODAY · ${wd(X.t).toUpperCase()}</span><span><i></i>${now.instead} · ${Math.round(now.min)} min</span></div>
      <div class="rn-sheet"><h2>${now.instead} done</h2>${now.done.map(sessionRow).join('')}<p class="rn-none">${now.rest ? REST.cues[0] : `You did this in place of the planned session: ${now.plan.title}.`}</p><div class="rn-sf"><button class="rn-done on" disabled><i>✓</i>Session complete</button><small>Recorded by Apple Watch</small></div></div>`); return;
    }
    if (d.plan === REST || !d.plan.steps) { put('rn-today', `${DOTS}<div class="rn-top"><span>TODAY · ${wd(X.t).toUpperCase()}</span></div><div class="rn-sheet"><h2>${now.ok ? 'Session done' : 'Rest day'}</h2><p class="rn-none">${REST.cues[0]}</p></div>`); return; }
    const p = d.plan;
    put('rn-today', `${DOTS}<div class="rn-top"><span>${next ? 'NEXT SESSION' : 'TODAY’S SESSION'} · ${wd(d.date).toUpperCase()}</span><span><i></i>${p.name} · ${d.easy ? easyOf(d).split(', ')[p.role ? 0 : 1] || easyOf(d) : p.span}</span></div>
      <div class="rn-sheet"><div class="rn-sh"><svg viewBox="0 0 24 24" fill="var(--acc)" aria-hidden="true"><path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z"/></svg><h2>${d.easy ? 'Easy ' + p.name.toLowerCase() : p.title}</h2><button class="rn-link" data-run="ask:${d.date}">Ask Coach →</button></div>
      <ol class="rn-steps">${steps(p, d.easy)}</ol>
      <div class="rn-sf">${next ? `<span class="rn-rest">Today is a rest day</span>` : p.feel && !now.ok ? '<button class="rn-done" data-run="training"><i></i>Log this run</button>' : `<button class="rn-done${now.ok ? ' on' : ''}" data-run="done" aria-pressed="${now.ok}"${now.ok && (!now.marked || now.logged) ? ' disabled' : ''}><i>${now.ok ? '✓' : ''}</i>${now.ok ? 'Session complete' : 'Mark session complete'}</button>`}<small>${now.ok && !now.marked ? 'Recorded by Apple Watch' : now.logged ? 'Logged in the Training tab' : p.feel && !next ? 'Opens Training, to note how the run felt' : X.to ? `Watch data to ${day(X.to)}` : 'No watch data yet'}</small></div></div>`);
  }

  function plan(X) {
    const seg = `<div class="seg" role="group" aria-label="Weeks shown"><button data-run="view:week" aria-pressed="${R.view === 'week'}">This Week</button><button data-run="view:all" aria-pressed="${R.view === 'all'}">All Weeks</button></div>`;
    const card = d => {
      const key = d.date === X.keyDay && !d.today, bpm = d.done.length === 1 && d.done[0].bpm;
      const foot = d.ok ? `<em class="ok">✓ Done${d.done.length > 1 ? ` · ${d.done.length} sessions` : bpm ? ` · ${bpm} bpm` : ''}</em>` : d.rest ? '<em>Recover</em>' : d.past ? '<em>Not recorded</em>' : `<em>@ ${d.easy ? 4 : d.plan.steps[1][3]}/10 effort</em>`;
      return `<button class="rn-day${d.today ? ' today' : key ? ' key' : d.rest ? ' rest' : ''}" data-run="day:${d.date}"><span class="rn-dt"><b>${wd(d.date)}</b>${d.today ? '<i>TODAY</i>' : ''}<small>${key && !d.instead ? '<u>KEY SESSION</u>' : ''}${d.instead || d.plan.name}</small></span><span class="rn-db"><b>${d.min ? `${Math.round(d.min)}<small> min</small>` : d.rest ? 'Rest' : d.plan.big ? `${d.plan.big[0]}<small> ${d.plan.big[1]}</small>` : `${d.plan.mins}<small> min</small>`}</b>${foot}</span></button>`;
    };
    const wk = w => `<button class="rn-wk${w.mon === X.mon ? ' today' : ''}" data-run="wk:${w.mon}"><span><b>${day(w.mon)}</b><small>${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}</small></span><span class="rn-mix">${['strength', 'climb', 'run', 'walk', 'other'].filter(k => w.by[k]).map(k => `<i style="flex:${w.by[k]};background:${HUE[k]}"></i>`).join('')}</span><span><b>${Math.round(w.min)}<small> min</small></b><small>${w.km ? w.km.toFixed(0) + ' km run' : ''}</small></span></button>`;
    put('rn-plan', `<div class="rn-ph"><div><h2>${window.Training?.goal?.().active ? 'Strength, climbing and Murph plan' : 'Strength and climbing plan'}</h2><p>${R.view === 'week' ? 'Click any session to view warm-up, effort &amp; coach cues' : `Your last 16 weeks, newest first. ${window.Training?.goal?.().left > 0 ? 'The coming Murph weeks are in the Training tab' : 'Coming weeks repeat this week until you change it'}`}</p></div>${seg}</div>
      ${R.view === 'week' ? `<div class="rn-days">${X.days.map(card).join('')}</div>` : X.wks.length ? `<div class="rn-wks">${[...X.wks].reverse().map(wk).join('')}</div>` : `<p class="rn-none">${ready() ? 'No watch data yet.' : waiting()}</p>`}`);
  }

  function takeaway(w, sp) {
    const beats = sp.filter(s => s[2]), z = M.list(w.zones), up = (z[2] || 0) + (z[3] || 0) + (z[4] || 0);
    if (w.km) {
      const full = sp.filter(s => s[0] === 1); if (full.length < 2) return 'Too short for a pacing pattern.';
      const d = Math.round(full[full.length - 1][1] - full[0][1]), hr = beats.length > 1 ? beats[beats.length - 1][2] - beats[0][2] : 0;
      return `${Math.abs(d) <= 5 ? 'Even pacing: first and last full km within 5 seconds' : `Last full km was ${Math.abs(d)} s ${d < 0 ? 'faster' : 'slower'} than the first`}${hr > 5 ? `, with heart rate up ${hr} bpm.` : '.'}`;
    }
    if (beats.length < 2) return `Heart rate averaged ${w.bpm} bpm and peaked at ${w.max}.`;
    const top = beats.reduce((a, b) => (b[2] > a[2] ? b : a)), first = beats[0][2], last = beats[beats.length - 1][2];
    return `${last < first - 5 ? 'You eased off towards the end' : last > first + 5 ? 'Effort built towards the end' : 'Steady effort start to finish'}: ${first} to ${last} bpm. ${up < 1 ? 'Almost all of it was low heart rate' : `${Math.round(up)} min in zone 3 or above`}${top !== beats[0] && top[2] > first + 8 ? `, hardest in block ${sp.indexOf(top) + 1}` : ''}.`;
  }
  function detail(w) {
    // Heart-rate bars start at 50 bpm, about resting; pace bars start at zero.
    const sp = M.list(w.splits), base = w.km ? 0 : 50, most = Math.max(...sp.map(s => (w.km ? s[1] / s[0] : s[2] || 0))); let at = 0;
    return `<div class="rn-sp" tabindex="0" role="group" aria-label="Splits">${sp.map((s, i) => { const v = w.km ? s[1] / s[0] : s[2], a = at; at += s[0]; return `<p><span>${w.km ? (s[0] === 1 ? `km ${i + 1}` : `+${s[0]} km`) : `${Math.round(a)}–${Math.round(at)} min`}</span><i><u style="width:${v ? Math.max(6, (v - base) / (most - base || 1) * 100).toFixed(0) : 0}%"></u></i><b>${w.km ? clock(v) + ' /km' : ''}${s[2] ? `<small>${s[2]} bpm</small>` : '<small>no HR</small>'}</b></p>`; }).join('')}</div>`;
  }
  function review(X) {
    const pick = [['climb', 'Climb'], ['strength', 'Kettlebell'], ['run', 'Run']], w = X.workouts.filter(x => M.group(x) === R.review).pop();
    const head = `<div class="rn-ch"><h2>Recent session review</h2>${w ? '<span class="rn-ok">✓ Completed</span>' : ''}<div class="seg" role="group" aria-label="Session type">${pick.map(([k, n]) => `<button data-run="review:${k}" aria-pressed="${R.review === k}">${n}</button>`).join('')}</div></div>`;
    if (!w) { put('rn-review', head + `<p class="rn-none">${ready() ? 'None recorded in the last 16 weeks.' : waiting()}</p>`); return; }
    const facts = [w.km && [w.km.toFixed(1), 'km'], [Math.round(w.min), 'min'], w.km && [clock(w.min * 60 / w.km), '/km'], w.bpm && [w.bpm, 'avg bpm'], w.max && !w.km && [w.max, 'max bpm'], w.elev && [w.elev, 'm climb'], !w.km && w.kcal && [w.kcal, 'kcal']].filter(Boolean).slice(0, 5);
    put('rn-review', `${head}<p class="rn-sub">${day(M.dateOf(w), { weekday: 'long', month: 'short', day: 'numeric' })} · ${F().nice(w.start.slice(11, 16))}${w.km ? ` · ${M.hard(w) ? 'Hard' : 'Easy'} run` : ''}</p>
      <div class="rn-facts">${facts.map(([v, u]) => `<p><b>${v}</b>${u}</p>`).join('')}</div>
      <p class="rn-take">${takeaway(w, M.list(w.splits))}</p>
      <button class="rn-exp" data-run="splits" aria-expanded="${R.open}">${R.open ? 'Hide' : 'Show'} ${w.km ? 'splits per km' : 'heart rate by 10-minute block'}<span>${R.open ? '−' : '+'}</span></button>${R.open ? detail(w) : ''}`);
  }

  function chart(X) {
    const vol = R.chart === 'volume', head = `<div class="rn-ch"><h2>8-week volume &amp; aerobic efficiency</h2><div class="seg" role="group" aria-label="Chart"><button data-run="chart:volume" aria-pressed="${vol}">Volume</button><button data-run="chart:eff" aria-pressed="${!vol}">Efficiency</button></div></div>`;
    if (!X.wks.length) { put('rn-chart', head + `<p class="rn-none">${ready() ? 'No watch data yet.' : waiting()}</p>`); return; }
    const W = Math.max(260, el('rn-chart').clientWidth - 44), H = 172, L = 30, B = 22, T = 22, wks = X.wks.slice(-8), step = (W - L) / wks.length; let svg = '', foot = '';
    const runs = X.workouts.filter(w => M.group(w) === 'run'), easy = M.pace(runs.filter(w => !M.hard(w))), tough = M.pace(runs.filter(M.hard));
    const line = (y, t) => `<path d="M${L} ${y.toFixed(1)}H${W}" stroke="var(--line)"/><text x="${L - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end">${t}</text>`;
    if (vol) {
      const top = Math.max(210, ...wks.map(w => w.min)) * 1.02, y = v => H - B - (H - B - T) * v / top;
      svg = [0, 90, 180].map(v => line(y(v), v)).join('') + `<path d="M${L} ${y(180)}H${W}" stroke="var(--ink)" stroke-dasharray="3 4"/>` + wks.map((w, i) => {
        const x = L + step * i + step * .24, bw = step * .52; let base = 0;
        const parts = ['strength', 'climb', 'run', 'walk', 'other'].filter(k => w.by[k]).map(k => { const a = y(base + w.by[k]), b = y(base); base += w.by[k]; return `<rect x="${x.toFixed(1)}" y="${a.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, b - a - 1.5).toFixed(1)}" rx="3" fill="${HUE[k]}"${w.full ? '' : ' opacity=".5"'}/>`; }).join('');
        return `<g><title>Week of ${day(w.mon)}: ${Math.round(w.min)} min${w.full ? '' : ' so far'}${w.jump ? `, up ${w.jump}% on the week before` : ''}</title><rect x="${L + step * i}" y="0" width="${step}" height="${H}" fill="transparent"/>${parts}${w.jump ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y(w.min) - 7).toFixed(1)}" text-anchor="middle" class="up">↑${w.jump}%</text>` : ''}<text x="${(x + bw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${w.full ? day(w.mon) : 'Now'}</text></g>`;
      }).join('');
      const jumps = wks.filter(w => w.jump), kinds = ['strength', 'climb', 'run', 'walk', 'other'].filter(k => wks.some(w => w.by[k]));
      foot = `<div class="rn-key">${kinds.map(k => `<span><i style="background:${HUE[k]}"></i>${NAME[k]}</span>`).join('')}<span><i class="dash"></i>180 min target</span></div><p class="rn-take">${jumps.length ? `The week of ${day(jumps[jumps.length - 1].mon)} jumped ${jumps[jumps.length - 1].jump}%. Aim for about 10% a week.` : 'No weekly jump above 10%.'}</p>`;
    } else {
      const pts = M.walks(X.workouts).filter(p => p.date >= wks[0].mon);
      if (pts.length < 2) svg = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Needs two steady walks with a distance</text>`;
      else {
        const lo = Math.min(...pts.map(p => p.v)) - .06, hi = Math.max(...pts.map(p => p.v)) + .06, y = v => H - B - (H - B - T) * (v - lo) / (hi - lo), x = d => L + (W - L) * (M.gap(wks[0].mon, d) + .5) / (wks.length * 7), P = pts.map(p => [x(p.date), y(p.v), p]);
        svg = [lo + .02, (lo + hi) / 2, hi - .02].map(v => line(y(v), v.toFixed(2))).join('') + `<path d="M${P.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')}" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round"/>` + P.map(([a, b, p]) => `<g><title>${day(p.date)}: ${p.v.toFixed(2)} m per beat, ${clock(p.w.min * 60 / p.w.km)} /km at ${p.w.bpm} bpm</title><circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="12" fill="transparent"/><circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="4.5" fill="var(--acc)" stroke="var(--glass)" stroke-width="2"/></g>`).join('') + wks.map((w, i) => `<text x="${(L + step * (i + .5)).toFixed(1)}" y="${H - 5}" text-anchor="middle">${day(w.mon)}</text>`).join('');
        const c = Math.round((pts[pts.length - 1].v / pts[0].v - 1) * 100);
        foot = `<p class="rn-take">Indoor walks: metres per heartbeat, higher is better. ${Math.abs(c) < 5 ? 'Holding steady' : c > 0 ? `Up ${c}%` : `Down ${-c}%`} across ${pts.length} walks. Rough guide only: incline is not recorded.</p>`;
      }
      foot = (foot || '') + `<div class="rn-two">${[['Easy runs', easy], ['Hard runs', tough]].map(([n, p]) => `<p><span>${n}</span>${p ? `<b>${clock(p.sec)} /km</b><small>${Math.round(p.bpm)} bpm · ${p.n} runs since ${day(X.wks[0].mon)}</small>` : '<small>None in 16 weeks</small>'}</p>`).join('')}</div>`;
    }
    put('rn-chart', `${head}<svg class="rn-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${vol ? 'Minutes per week by session type' : 'Metres per heartbeat on indoor walks'}">${svg}</svg>${foot}`);
  }

  /* ---------- dialogs and saving ---------- */
  function decode() {
    const p = model().proj, li = (a, b) => `<li><b>${a}.</b> ${b}</li>`;
    F().open('What these numbers mean', `<ul class="rn-dl">${li('Projected training', `Your last four full weeks averaged ${p ? Math.round(p.rate) : '–'} min. Carried on to December 31, 2027 and added to what you have done since December 28, that gives the big number, in hours and minutes. The goal is 180 min a week, the middle of your typical week`)}${li('What it cannot tell you', 'It does not predict strength or muscle. The watch records no weights, reps or body fat')}${li('Week 1', 'Counted from Monday, December 28, 2026')}${li('Sessions and streak', 'Any workout of 10 minutes or more counts, walks included. A streak week has at least three. The week in progress joins once it gets there')}${li('Effort', 'How hard it feels out of 10. 2 is very easy; at 7 you could do about three more reps')}${li('Easy and hard runs', 'Hard means at least 40% of the run was in Apple heart-rate zones 4 and 5. The two are never averaged together')}${li('Weekly jumps', 'Flagged above 10%, between two full weeks, when the first had at least 60 min')}</ul><p class="hint">Session steps are suggestions. Educational coaching only, not medical advice.</p>`);
  }
  const sessionRow = w => `<div class="rn-row"><i style="background:${HUE[M.group(w)]}"></i><b>${w.kind === 'HighIntensityIntervalTraining' ? 'Interval class' : NAME[M.group(w)] === 'Class' ? h(w.kind) : NAME[M.group(w)]}${M.group(w) === 'run' ? (M.hard(w) ? ' · hard' : ' · easy') : ''}</b><span>${wd(M.dateOf(w))} · ${Math.round(w.min)} min${w.km ? ` · ${w.km.toFixed(1)} km` : ''}${M.group(w) === 'run' ? ` · ${clock(w.min * 60 / w.km)} /km` : ''}${w.bpm ? ` · ${w.bpm} bpm` : ''}</span></div>`;
  function dayDialog(date) {
    const X = model(), d = X.days.find(x => x.date === date); if (!d) return;
    F().open(`${day(date, { weekday: 'long' })}: ${d.instead || d.plan.title || 'Rest day'}`, `<div class="rn-dlg">${d.done.length ? `<h3>Recorded</h3>${d.done.map(sessionRow).join('')}` : ''}${d.rest ? '' : `<h3>${d.instead ? 'Original plan' : 'Plan'} · ${d.easy ? easyOf(d) : d.plan.span}</h3><ol class="rn-steps">${steps(d.plan, d.easy)}</ol>`}<h3>Coach cues</h3><ul>${d.plan.cues.map(c => `<li>${c}</li>`).join('')}</ul><p class="hint">Change a day’s type in Fueling, under 7-Day Plan.</p></div>`);
  }
  function weekDialog(mon) { const w = model().wks.find(x => x.mon === mon); if (w) F().open(`Week of ${day(mon)}`, w.all.length ? w.all.map(sessionRow).join('') : '<p class="mute">Nothing recorded this week.</p>'); }
  function eventDialog(id) {
    const f = F(), e = R.events[id], kinds = ['Climbing', 'Race', 'Cycling', 'Swimming', 'Other'];
    if (f.db() && !ready()) return f.toast('Still loading, try again in a moment');
    f.open(e ? 'Edit event' : 'Add event', `<form id="rn-form" class="fields rn-form"><label class="w" for="rn-n">Name<input id="rn-n" required maxlength="60" value="${h(e?.name || '')}"></label><label class="w" for="rn-d">Date<input id="rn-d" type="date" required min="${f.today()}" value="${h(e?.date || '')}"></label><label class="w" for="rn-k">Type<select id="rn-k">${kinds.map(k => `<option${e?.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label><div class="acts w">${e ? '<button type="button" class="pill del" id="rn-del">Delete</button>' : ''}<button type="button" class="pill" data-close>Cancel</button><button class="pill dark">Save event</button></div></form>`);
    el('rn-form').onsubmit = async ev => {
      ev.preventDefault(); const v = { name: el('rn-n').value.trim(), date: el('rn-d').value, kind: el('rn-k').value, updated: Date.now() }; if (!v.name) return f.toast('Give the event a name');
      if (await f.save(() => (e ? f.db().doc('events/' + id) : f.db().collection('events').doc()).set(v))) { el('dlg').close(); f.toast('Event saved'); }
    };
    if (e) el('rn-del').onclick = async () => { const copy = { ...e }; if (await f.save(() => f.db().doc('events/' + id).delete())) { el('dlg').close(); f.toast('Event deleted', () => f.save(() => f.db().doc('events/' + id).set(copy))); } };
  }
  function ask(date) {
    const f = F(), p = planOn(date).plan;
    f.open('Ask Coach', `<form id="rn-ask" class="rn-form"><label for="rn-qn" class="mute">About ${p.title.toLowerCase()}</label><input id="rn-qn" maxlength="400" required value="How should I do this session?"><div class="acts"><button class="pill dark">Ask</button></div></form><div id="answer" role="status"></div>`);
    el('rn-ask').onsubmit = async ev => {
      ev.preventDefault(); const run = f.sample(), out = el('answer'), btn = ev.target.querySelector('.dark'), X = model(); if (!run) return f.toast('Claude is not available in this view');
      const data = { goal: 'Get stronger. Finish the Murph in under 60 minutes, no vest, on May 31, 2027', today: X.t, watch_data_to: X.to, session: { name: p.title, length: p.span, steps: p.steps }, eased_today: !!R.state[X.t]?.easy, recent: X.workouts.slice(-10).map(({ start, kind, min, bpm, max }) => ({ start, kind, min, bpm, max })), weekly_minutes: X.wks.slice(-8).map(w => ({ week_of: w.mon, minutes: Math.round(w.min), complete: w.full })), weekly_target: M.TARGET };
      btn.disabled = true; out.textContent = 'Thinking…';
      try { const r = await run(`You are a strength and climbing coach. Plain, direct English, under 110 words, no markdown, no hype. Use only the data given; weights, reps and climbing grades are not recorded, so ask rather than guess. No diagnosis: for pain suggest a qualified professional.\nData: ${JSON.stringify(data)}\nQuestion: ${el('rn-qn').value.trim()}`, { modelTier: 'default', cache: false, onText: ({ text }) => { out.textContent = text; } }); out.textContent = r.text; }
      catch (e) { console.error(e); out.textContent = e?.code === 'rate_limited' ? 'Claude is busy right now. Try again in a minute.' : 'No answer came back. Try again.'; }
      btn.disabled = false;
    };
  }
  // The same daily note Overview uses, so a session ticked here is ticked there too.
  async function done() {
    const f = F(), t = f.today(); if (f.db() && !ready()) return f.toast('Still loading, try again in a moment');
    const on = !R.state[t]?.trained; if (await f.save(() => f.db().doc('day_state/' + t).set({ ...(R.state[t] || {}), trained: on, date: t }))) f.toast(on ? 'Session complete' : 'Marked as not done');
  }

  function shell() {
    el('running').innerHTML = `<h1 class="rn-sr">Strength and climbing</h1><div class="rn-r1"><div class="rn-left"><section id="rn-hero" aria-label="Projection"></section><article class="glass" id="rn-week" aria-label="Weekly consistency"></article></div><article id="rn-today" aria-label="Today’s session"></article></div>
      <article class="glass" id="rn-plan" aria-label="Training plan"></article><div class="rn-r3"><article class="glass" id="rn-review" aria-label="Recent session review"></article><article class="glass" id="rn-chart" aria-label="Volume and efficiency"></article></div><p class="rn-legal">Educational coaching only, not medical advice.</p>`;
  }
  function render() {
    if (!el('rn-hero')) shell();
    const X = model(); for (const draw of [hero, weekly, today, plan, review, chart]) try { draw(X); } catch (e) { console.error(draw.name, e); }
  }
  const redraw = () => { if (F().S.nav === 'Running') render(); };
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-run]'); if (!b || b.disabled) return;
    const i = b.dataset.run.indexOf(':'), k = i < 0 ? b.dataset.run : b.dataset.run.slice(0, i), v = i < 0 ? '' : b.dataset.run.slice(i + 1);
    if (k === 'view' || k === 'review' || k === 'chart') { R[k] = v; render(); }
    else if (k === 'splits') { R.open = !R.open; render(); }
    else ({ decode, done, ask, training: () => F().go('Training'), event: eventDialog, day: dayDialog, wk: weekDialog })[k]?.(v);
  });
  let timer; addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(redraw, 120); });

  // Its own loading and failed state, so a problem here never marks the other tabs as offline.
  function connect(db) {
    const map = s => Object.fromEntries(s.docs.map(d => [d.id, d.data()])), seen = (k, s) => { if (!s.metadata.fromCache) R.got.add(k); redraw(); };
    const lost = e => { console.error(e); if (!R.failed) { R.failed = true; redraw(); if (F().S.nav === 'Running') F().toast('Training data could not load. Reload to try again.'); } };
    db.doc('training/health').onSnapshot(s => { R.data = s.exists ? s.data() : null; seen('data', s); }, lost);
    db.collection('day_state').where('date', '>=', M.add(F().today(), -112)).onSnapshot(s => { R.state = map(s); seen('state', s); }, lost);
    db.collection('events').onSnapshot(s => { R.events = map(s); seen('events', s); }, lost);
  }
  return { connect, render };
})();
