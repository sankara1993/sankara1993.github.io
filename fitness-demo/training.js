'use strict';
// Tab 5: this week's sessions, set-by-set lifting log and saved workout links. Pure maths first (also usable from node).
const LiftMath = (() => {
  const KG = 2.20462;
  // The same bell reads 35 lb or 16 kg, so weights within 2% count as equal.
  const same = (a, b) => Math.abs(a - b) <= .02 * Math.max(a, b);
  const lb = s => (s.unit === 'kg' ? s.weight * KG : s.weight);
  // Bodyweight moves have no load, so their volume is reps.
  const volume = s => (s.body ? 1 : lb(s)) * s.reps * (s.each_side ? 2 : 1);
  // Epley estimate. Not shown above 12 reps, where it stops being useful.
  const e1rm = s => (s.reps > 12 || !(s.weight > 0) ? null : s.reps === 1 ? lb(s) : lb(s) * (1 + s.reps / 30));
  const of = (sets, key) => sets.filter(s => s.key === key);
  const before = (sets, key, date) => of(sets, key).filter(s => s.date < date);
  function last(sets, key, date) {
    const p = before(sets, key, date), d = p.reduce((m, s) => (s.date > m ? s.date : m), '');
    return p.filter(s => s.date === d).sort((a, b) => a.set - b.set);
  }
  const best = (a, f) => a.reduce((m, s) => Math.max(m, f(s) ?? 0), 0);
  // A record beats every earlier day: a higher estimated 1RM, or more reps at the heaviest weight used so far.
  function record(s, prior) {
    if (!prior.length || !(s.weight > 0)) return false;
    const e = e1rm(s), old = best(prior, e1rm);
    return (e !== null && old > 0 && e > old && !same(e, old)) || (lb(s) >= best(prior, lb) * .98 && !prior.some(p => lb(p) >= lb(s) * .98 && p.reps >= s.reps));
  }
  // Only the day's best set can carry the PR badge.
  function badge(sets, s) {
    const prior = before(sets, s.key, s.date); if (!prior.length) return 'first';
    const rank = x => (e1rm(x) ?? 0) * 1e6 + lb(x) * 1e3 + x.reps - x.set / 100;
    const today = of(sets, s.key).filter(x => x.date === s.date && x.set !== s.set).concat(s), prs = today.filter(x => record(x, prior)).sort((a, b) => rank(b) - rank(a));
    if (prs[0] === s) return 'pr';
    const p = last(sets, s.key, s.date).find(x => x.set === s.set); if (!p) return 'extra';
    const dw = same(lb(s), lb(p)) ? 0 : lb(s) - lb(p), dr = s.reps - p.reps;
    return !dw && !dr ? 'matched' : dw >= 0 && dr >= 0 ? 'up' : dw <= 0 && dr <= 0 ? 'down' : 'mixed';
  }
  // Newest session last, one entry per day.
  function sessions(sets, key) {
    const by = {}; for (const s of of(sets, key)) (by[s.date] = by[s.date] || []).push(s);
    return Object.keys(by).sort().map(date => { const a = by[date], top = [...a].sort((x, y) => lb(y) - lb(x) || y.reps - x.reps)[0]; return { date, top, rm: best(a, e1rm) || null, vol: a.reduce((t, s) => t + volume(s), 0) }; });
  }
  // Days in a row on plan. A planned rest day never breaks the run and never adds to it; today only counts once done.
  function streak(today, add, trained, rest, max = 400) {
    let n = trained(today) ? 1 : 0;
    for (let i = 1; i < max; i++) { const d = add(today, -i); if (trained(d)) n++; else if (!rest(d)) break; }
    return n;
  }
  const parse = (w, r) => { const a = String(w ?? '').trim().replace(',', '.'), b = String(r ?? '').trim(); return { weight: /^\d+(\.\d+)?$/.test(a) && +a <= 1000 ? +a : null, reps: /^\d+$/.test(b) && +b >= 1 && +b <= 200 ? +b : null }; };
  return { KG, same, lb, volume, e1rm, last, record, badge, sessions, streak, parse };
})();
// Saved routines: reading stored docs, leg load and which weekday is safe. Pure, so node can check it too.
const RoutineMath = (() => {
  const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  const KINDS = ['Strength', 'Plyometrics', 'Mobility', 'Core/Isometrics', 'Cardio'], LEGS = ['heavy', 'light', 'none'];
  const kindOf = k => { const v = { Plyo: 'Plyometrics', Core: 'Core/Isometrics' }[k] || k; return KINDS.includes(v) ? v : ''; };
  const text = (v, max) => { const t = typeof v === 'string' || Number.isFinite(v) ? String(v).trim().slice(0, max) : ''; return /^(null|undefined|n\/a|not given)$/i.test(t) ? '' : t; };
  const whole = (v, max) => (v !== null && v !== '' && Number.isInteger(+v) && +v >= 1 && +v <= max ? +v : null);
  function moveOf(m) {
    const o = typeof m === 'string' ? { name: m } : m || {};
    return { name: text(o.name, 80), sets: whole(o.sets, 50), reps: text(o.reps, 30) || null, time: text(o.time, 30) || null, rest: text(o.rest, 30) || null, kind: kindOf(o.kind) };
  }
  // Reads old and new docs alike. Nothing here is written back.
  function normalise(doc) {
    const d = doc || {}, mins = whole(d.mins, 300);
    return { url: text(d.url, 500), platform: ['IG', 'PLAN'].includes(d.platform) ? d.platform : 'TT', creator: text(d.creator, 60), title: text(d.title, 80) || 'Saved workout', kind: kindOf(d.kind), day: WEEK.includes(d.day) ? d.day : '', added: Number(d.added) || 0,
      moves: (Array.isArray(d.moves) ? d.moves : []).slice(0, 15).map(moveOf).filter(m => m.name), format: text(d.format, 60), rest: text(d.rest, 60), mins, mins_from: mins && ['caption', 'estimate'].includes(d.mins_from) ? d.mins_from : '', legs: LEGS.includes(d.legs) ? d.legs : '', note: text(d.note, 240) };
  }
  const words = r => [r.title, ...r.moves.map(m => m.name)].join(' | ');
  const plyo = r => r.kind === 'Plyometrics' || r.moves.some(m => m.kind === 'Plyometrics');
  const HEAVY = /squat|thruster|lunge|dead[\s-]?lift|\brdl|swing|\bcleans?\b|snatch|step[\s-]?ups?|jump|plyo|\bbox|burpee|pistol|hip[\s-]?thrust|glute[\s-]?bridge|good[\s-]?morning|\bhops?\b|hopping|skater|\bbounds?\b|bounding|sprint|cossack|wall[\s-]?sit|\bcalf|\bleg[\s-]?(press|curl|extension)/i;
  const jumps = doc => { const r = normalise(doc); return plyo(r) || /jump|plyo|\bbox|burpee|\bhops?\b|hopping|skater|\bbounds?\b|bounding/i.test(words(r)); };
  // With no moves listed the load is unknown, so it counts as heavy.
  function legLoad(doc) {
    const r = normalise(doc);
    if (r.legs) return r.legs;
    if (!r.moves.length || plyo(r) || HEAVY.test(words(r))) return 'heavy';
    return /walk|carry|carries/i.test(words(r)) ? 'light' : 'none';
  }
  const others = (plan, r) => plan.routines.filter(x => x.id === undefined || x.id !== r.id);
  const heavyOn = (day, list) => list.some(x => x.day === day && legLoad(x) === 'heavy');
  // plan = { types: { mon: 'kettlebell', ... }, routines: [{ id, day, ...doc }] }. The week wraps Sunday to Monday.
  function daySafety(day, routine, plan) {
    const ok = { safe: true, reason: '' }, no = reason => ({ safe: false, reason });
    // Hard running stays off kettlebell days, so the legs are not loaded twice.
    if (normalise(routine).kind === 'Cardio') return plan.types[day] === 'kettlebell' || heavyOn(day, others(plan, routine)) ? no(`${NAMES[day]} already works your legs.`) : ok;
    if (legLoad(routine) !== 'heavy') return ok;
    const rest = others(plan, routine), i = WEEK.indexOf(day);
    if (plan.types[day] !== 'kettlebell') return no('Heavy leg work only goes on a kettlebell day.');
    if (heavyOn(day, rest)) return no(`${NAMES[day]} already has a heavy routine.`);
    const near = [WEEK[(i + 6) % 7], WEEK[(i + 1) % 7]].find(n => plan.types[n] === 'kettlebell' || heavyOn(n, rest));
    return near ? no(`${NAMES[near]}, next to it, is a heavy leg day.`) : ok;
  }
  // Lower is better.
  function rank(day, r, plan) {
    const type = plan.types[day], taken = others(plan, r).some(x => x.day === day);
    if (normalise(r).kind === 'Cardio') return { cardio: 0, rest: 1, climbing: 2 }[type] ?? 3;
    if (legLoad(r) === 'heavy') return 0;
    if (normalise(r).kind === 'Mobility') return { rest: 0, climbing: 1, kettlebell: 3 }[type] ?? 2;
    return type === 'kettlebell' ? (taken ? 4 : 0) : { climbing: 1, rest: 2 }[type] ?? 3;
  }
  // today is a weekday key; once its main session is done it counts as next week.
  function pickDay(routine, plan, { today = 'mon', done = false } = {}) {
    const soon = d => (WEEK.indexOf(d) - WEEK.indexOf(today) + 7) % 7 || (done ? 7 : 0);
    const open = WEEK.filter(d => daySafety(d, routine, plan).safe).sort((a, b) => rank(a, routine, plan) - rank(b, routine, plan) || soon(a) - soon(b));
    return open.length ? { day: open[0], reason: '' } : { day: null, reason: 'No safe day: every kettlebell day already has a heavy routine or sits next to another heavy leg day.' };
  }
  return { WEEK, NAMES, KINDS, normalise, legLoad, jumps, daySafety, pickDay };
})();
// The Murph plan: 21 weeks to Memorial Day 2027. Pure, so node can check it too.
const MurphMath = (() => {
  const START = '2027-01-04', DAY = '2027-05-31', WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const add = (s, k) => new Date(Date.parse(s) + k * 864e5).toISOString().slice(0, 10), gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  // Rounds of 5 pull-ups, 10 push-ups, 15 air squats, by week. Week 1 is tests only.
  const ROUNDS = [0, 4, 5, 4, 6, 7, 8, 6, 8, 9, 10, 8, 10, 11, 12, 9, 14, 15, 12, 8, 4], LIGHT = [4, 8, 12, 16];
  const PHASES = [{ name: 'Base', to: 4, pull: 10, push: 30 }, { name: 'Build', to: 9, pull: 15, push: 40 }, { name: 'Half Murph', to: 13, pull: 20, push: 50 }, { name: 'Volume', to: 17, pull: 20, push: 0 }, { name: 'Peak', to: 19, pull: 15, push: 40 }, { name: 'Taper', to: 21, pull: 0, push: 0 }];
  const SPECIAL = { 13: { name: 'Half Murph', run: 'Half-mile run before and after', limit: 1800 }, 18: { name: 'Three-quarter rehearsal', run: '1-mile run before and after', limit: 3000 }, 19: { name: 'Murph rounds', run: '1-mile run before' }, 21: { name: 'Last easy rounds', run: 'Easy 10-minute jog first' } };
  const PACE = 114; // seconds a round: 8:20 + 20 x 1:54 + 9:20 = 55:40
  const STAGES = [['30 min brisk walk', 'No running yet'], ['8 × (1 min jog, 2 min walk)', '24 min'], ['6 × (2 min jog, 2 min walk)', '24 min'], ['5 × (3 min jog, 1 min walk)', '20 min'], ['1 mile easy', 'No stops'], ['1.5 miles easy', 'No stops'], ['2 miles easy', 'No stops'], ['1 mile, 50–100 air squats, 1 mile', 'Practice running on tired legs']];
  const FIRST = 5; // starts at 1 mile easy
  const weekOf = date => (date < START || date >= DAY ? 0 : Math.floor(gap(START, date) / 7) + 1);
  const phase = week => PHASES.find(x => week <= x.to);
  // What one date holds. types = { mon: 'kettlebell', ... }: first kettlebell day is practice, the last is rounds, any between are legs and a run.
  function on(date, types) {
    if (date === DAY) return { role: 'murph', week: 22, rounds: 20, name: 'The Murph', run: '1-mile run before and after', limit: 3600 };
    const week = weekOf(date); if (!week) return null;
    const i = gap(START, date) % 7, type = types[WEEK[i]], bells = WEEK.map((d, k) => (types[d] === 'kettlebell' ? k : -1)).filter(k => k >= 0), n = bells.indexOf(i), last = bells.length - 1, x = phase(week);
    if (week === 21) {
      const end = bells[Math.min(1, last)] ?? 2; // the last easy rounds, then rest until Murph day
      if (i > end) return { role: 'rest', week };
      if (i === end) return { role: 'rounds', week, rounds: ROUNDS[20], ...SPECIAL[21] };
    }
    if (type === 'kettlebell') {
      if (n === last) return week === 1 ? { role: 'test', week, tests: ['squat'] } : { role: 'rounds', week, rounds: ROUNDS[week - 1], light: LIGHT.includes(week) || week === 20, name: 'Murph rounds', ...SPECIAL[week] };
      if (n === 0) return week === 1 || week === 8 ? { role: 'test', week, tests: ['pull', 'push'] } : { role: 'practice', week, pull: x.pull, push: x.push };
      return { role: 'legs', week };
    }
    if (type === 'climbing') return { role: last >= 0 && i > bells[last] ? 'easyclimb' : 'climb', week };
    return type === 'rest' && i === 6 ? { role: 'run', week } : { role: type === 'rest' ? 'rest' : 'other', week };
  }
  // Two pain-free runs in a row move up a stage; pain moves back one.
  function stage(days, before) {
    let s = FIRST, ok = 0;
    for (const d of Object.keys(days).sort()) { if (d < START || d >= before) continue; const v = days[d].run; if (v === 'pain') { s = Math.max(1, s - 1); ok = 0; } else if (v === 'ok' && ++ok === 2) { s = Math.min(STAGES.length, s + 1); ok = 0; } }
    return { n: s, ok };
  }
  function challenge(date) {
    const a = gap('2027-02-01', date), b = gap('2027-04-01', date);
    if (a >= 0 && a < 30) return { n: [20, 35, 50][Math.floor(a / 10)], day: a + 1, name: 'Q1 push-up challenge' };
    return b >= 0 && b < 30 ? { n: 100, day: b + 1, name: 'Q2 push-up challenge' } : null;
  }
  const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  // "42:30", "1:02:30" or plain minutes, in seconds.
  function secs(v) {
    const t = String(v ?? '').trim(); if (/^\d{1,3}$/.test(t)) return +t > 0 ? +t * 60 : null;
    const m = /^(?:(\d):)?(\d{1,3}):([0-5]\d)$/.exec(t), n = m && (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]; return n > 0 && !(m[1] && +m[2] > 59) ? n : null;
  }
  return { START, DAY, ROUNDS, LIGHT, SPECIAL, PACE, STAGES, add, gap, weekOf, phase, on, stage, challenge, clock, secs };
})();
if (typeof module !== 'undefined') module.exports = { ...LiftMath, ...RoutineMath, Murph: MurphMath };

if (typeof window !== 'undefined') window.Training = (() => {
  const L = LiftMath, M = RunMath, W = RoutineMath, U = MurphMath;
  const R = { sets: {}, days: {}, state: {}, saved: {}, health: null, unit: 'lb', got: new Set(), failed: false, date: null, lift: 'goblet', kind: 'All', extra: {}, open: {}, shown: {}, draft: {} };
  const F = () => window.Fuel, el = id => document.getElementById(id), h = v => F().h(v);
  const day = (d, o = { month: 'short', day: 'numeric' }) => F().parse(d).toLocaleDateString('en-US', o), wd = d => day(d, { weekday: 'short' });
  const LOADS = 6, ready = () => R.got.size === LOADS, off = () => R.failed || F().S.db === null;

  /* ---------- the plan: a coaching suggestion built from a typical week ---------- */
  const LIFT = {
    goblet: { name: 'Goblet Squat', reps: 8, tip: 'Elbows inside knees, chest tall' }, rdl: { name: 'RDL', reps: 10, tip: 'Hips back, bell close to your legs' },
    split: { name: 'Split Squat', reps: 8, side: true, tip: 'Slow down, drive through the front heel' }, calf: { name: 'Calf Raise', reps: 12, tip: 'Pause at the top, lower for 3 seconds' },
    press: { name: 'Press', reps: 6, side: true, tip: 'Ribs down, squeeze your glutes' }, row: { name: 'Row', reps: 8, side: true, tip: 'Pull to the hip, no twisting' },
    curlpress: { name: 'Curl + Press', reps: 8, tip: 'Elbows tight, brace before you press' }, clean: { name: 'Clean', reps: 8, tip: 'Drive with the hips, keep the bell close' },
    lunge: { name: 'Reverse Lunge', reps: 4, side: true, tip: 'Lower slowly, drive through the front foot' }, legraise: { name: 'Lateral Leg Raise', reps: 16, body: true, tip: 'Legs together, no swinging' }, pushup: { name: 'Push-up on Bell', reps: 10, body: true, tip: 'Stable bell, squeeze your glutes' }
  };
  const LEGS = ['goblet', 'rdl', 'split', 'calf'];
  const SESSIONS = [['Squat, press and row', ['goblet', 'press', 'row']], ['Hinge and single leg', ['rdl', 'split', 'calf']], ['Full-body strength', ['goblet', 'rdl', 'press']]];
  const PRIMER = [['Two-hand swing', '2 × 10', 'light bell, snap the hips'], ['Dead bug', '2 × 8 each side', 'low back stays down']];
  const DRILLS = { climbing: ['Forearm Stretch', 'Shoulder Openers', '90/90 Hip Switches', 'Thoracic Openers'], other: ['90/90 Hip Switches', 'Calf Wall Stretch', 'Thoracic Openers', 'Couch Stretch'] };
  const CUE = {
    kettlebell: ['Add a rep before you add weight.', 'Leave about three good reps in the tank on every set.'], climbing: ['Climb smooth, rest as long as you climb.', 'Fingers adapt slower than muscle, so stop before your grip fails.'],
    cardio: ['Walk at a pace where you can chat.', 'Stop if anything hurts. Build running up slowly.'], rest: ['Let the work sink in today.', 'Muscle is built on rest days. Eat your protein and sleep well.']
  };
  const KIND = { climbing: 'climb', kettlebell: 'strength' }, EASY = { kettlebell: 'Light bell, 15–20 min', climbing: 'Easy routes only, 30 min', cardio: 'Walk, 20 min' };
  // Easy walking grows by 5 minutes every two weeks, from 15 to 30.
  const walkMin = date => Math.min(30, 15 + 5 * Math.floor(Math.max(0, M.gap(M.START, date)) / 14));

  const muOn = date => U.on(date, Object.fromEntries(W.WEEK.map(d => [d, F().typeOf(d)])));
  // Murph day is always a training day, and the days before it are rest.
  const typeOn = date => { const x = muOn(date); return x?.role === 'murph' ? 'kettlebell' : x?.role === 'rest' ? 'rest' : x?.role === 'rounds' ? 'kettlebell' : F().typeOf(F().dow(date)); };
  const MU = { practice: ['Strength and pull-up practice', ['press', 'row', 'rdl'], '30'], legs: ['Run, then legs', ['goblet', 'split'], '35–45'], test: ['Test day', ['press', 'row'], '20–30'] };
  const TESTS = { pull: ['Max strict pull-ups', 'one set'], push: ['Max push-ups', 'one set'], squat: ['Air squats', 'in 2 minutes'] };
  const muMins = x => (x.role === 'murph' ? 'Under 60' : x.week >= 10 && x.week <= 19 ? '45–60' : '20–30');
  const easyText = d => (d.rounds ? `${d.mu.rounds > 1 ? Math.ceil(d.mu.rounds / 2) : 1} rounds, no clock` : EASY[d.type]);
  const setsOn = date => Object.values(R.sets).filter(s => s.date === date);
  // A different workout done on this one day: training_days/{date}.did. It takes the place of the planned lifts on that date only.
  function didOf(x) {
    if (!x || typeof x !== 'object') return null;
    const w = W.normalise(x), t = (v, max) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim().slice(0, max) : '');
    const raw = (Array.isArray(x.moves) ? x.moves : []).slice(0, 15).filter(m => W.normalise({ moves: [m] }).moves.length);
    w.moves.forEach((m, i) => { const k = raw[i]?.key; m.key = typeof k === 'string' && Object.hasOwn(LIFT, k) ? k : ''; });
    return w.moves.length ? { ...w, rounds: t(x.rounds, 12), weight: t(x.weight, 24), result: t(x.result, 120) } : null;
  }
  function dayInfo(date, workouts) {
    const type = typeOn(date), mon = F().monday(date), week = Array.from({ length: 7 }, (_, i) => M.add(mon, i)), log = R.days[date] || {}, st = R.state[date] || {};
    const n = week.filter(d => typeOn(d) === 'kettlebell').indexOf(date), rec = workouts.filter(w => M.dateOf(w) === date && w.min >= M.COUNTS);
    const watch = type === 'cardio' ? rec.some(w => ['walk', 'run'].includes(M.group(w))) : rec.some(w => M.group(w) === KIND[type]);
    const rest = !['kettlebell', 'climbing', 'cardio'].includes(type), main = !rest && (!!st.trained || watch || log.rounds > 0), logged = setsOn(date).length;
    const extra = type !== 'kettlebell' && (logged > 0 || !!log.strength || !!R.open[date]), strength = type === 'kettlebell' ? main : !!log.strength, mu = muOn(date), rounds = !!mu?.rounds, planned = rounds ? [mu.name, R.open[date] ? SESSIONS[2][1] : []] : mu && type === 'kettlebell' && MU[mu.role] ? MU[mu.role] : SESSIONS[Math.max(0, n) % 3];
    const optional = rest && F().dow(date) === 'sun', done = didOf(log.did), cardio = done?.kind === 'Cardio' ? done : null, did = cardio ? null : done;
    // Cardio done in place of the plan. Once the planned session is done or opened, both are shown.
    const own = !!cardio && !main && !logged && !R.open[date];
    return { log, mu, rounds: rounds && !did && !own, test: mu?.role === 'test' && !did && !own, practice: mu?.role === 'practice' && (mu.pull || mu.push) && !did && !own, run: ['legs', 'run'].includes(mu?.role) && !cardio, gentle: mu?.role === 'easyclimb', daily: U.challenge(date), date, type, rest, own, easy: !!st.easy && !rest, n: n + 1, watch, main, extra: extra || (!!did && type !== 'kettlebell'), strength, did, cardio, session: did ? [h(did.title), did.moves.map(m => m.key).filter(Boolean)] : planned, logged, optional, mobility: !!log.mobility, walk: !!log.walk, drills: log.drills || {}, trained: main || !!cardio || rec.length > 0 || !!st.trained || logged > 0 || !!log.strength || !!log.walk || !!log.run, rec, today: date === F().today(), past: date < F().today() };
  }
  function model() {
    const t = F().today(), mon = F().monday(t); if (!R.date || F().monday(R.date) !== mon) R.date = null;
    let V = null; try { V = window.Overview.today(); } catch (e) { console.error(e); }
    const workouts = (R.health?.workouts || []).filter(w => typeof w.start === 'string' && w.min > 0).concat((V?.workouts || []).filter(w => w.manual));
    const days = Array.from({ length: 7 }, (_, i) => dayInfo(M.add(mon, i), workouts)), d = days.find(x => x.date === (R.date || t));
    const streak = L.streak(t, M.add, x => dayInfo(x, workouts).trained, x => dayInfo(x, workouts).rest);
    return { t, mon, days, d, now: days.find(x => x.today), V, streak, sets: Object.values(R.sets), week: Math.max(1, Math.floor(M.gap(M.START, t) / 7) + 1), of: Math.ceil((M.gap(M.START, M.GOAL) + 1) / 7) };
  }

  /* ---------- the same plan, for the Overview and Running tabs ---------- */
  // null means the day is not changed by the Murph plan. type can differ from Fueling's day type: a Sunday run, or rest in Murph week.
  function session(date) {
    const x = muOn(date); if (!x || ['climb', 'other'].includes(x.role)) return null;
    const log = R.days[date] || {}, did = didOf(log.did), type = typeOn(date), last = x.week === 21;
    if (x.role === 'rest') return last ? { role: 'rest', type: 'rest', done: !!did } : null;
    const s = U.stage(R.days, date), [what] = U.STAGES[s.n - 1], n = x.rounds, warm = ['Warm-up', '5 min', 'hips and shoulders', '2–3'], cool = ['Cool-down', '5 min', 'walk and stretch', '2'], make = o => ({ role: x.role, type, calm: x.light || last || ['run', 'easyclimb'].includes(x.role), done: !!did || (!!n && log.rounds > 0) || (x.role === 'run' && !!log.run), ...o });
    if (n) return make({ name: x.name, title: `${x.name}: ${n} rounds`, big: [n, 'rounds'], span: x.role === 'murph' ? 'Under 60 min' : `${muMins(x)} min`, mins: x.role === 'murph' ? 60 : x.week >= 10 && x.week <= 19 ? 52 : 25, easy: `${Math.ceil(n / 2)} rounds, no clock`, kinds: ['Strength'],
      steps: [x.run ? ['Run and warm-up', x.run.toLowerCase(), 'easy pace', '4'] : warm, [`${n} rounds`, '5 pull-ups, 10 push-ups', '15 air squats', x.role === 'murph' ? '9' : x.limit ? '8' : x.light || last ? '5' : '7'], cool],
      cues: ['Start slower than you want to. Even rounds beat fast ones.', 'Use a band or a bench before your form slips.', x.limit ? `Aim for under ${x.limit / 60} minutes, runs included.` : x.light || last ? 'Easy week, so no clock.' : x.week >= 10 ? `Work towards ${U.clock(U.PACE)} a round.` : 'No clock yet. Clean reps first.'],
      say: `do ${n} Murph rounds${x.limit ? `, aiming for under ${x.limit / 60} min` : ', steady and even'}`, sayEasy: `do ${Math.ceil(n / 2)} rounds with no clock` });
    if (x.role === 'test') { const tests = nextText(x); return make({ name: 'Test day', title: tests, span: '20–30 min', mins: 25, easy: 'Tests only, skip the lifts', kinds: ['Strength'], steps: [['Warm-up', '5 min', 'easy practice reps', '2–3'], ['Tests', x.tests.length > 1 ? 'one set of each' : '2 minutes', tests.toLowerCase(), '9'], ['Light strength', '12 min', 'press and row', '6']],
      cues: ['Test first while you are fresh.', 'Stop when your form slips. Zero pull-ups is a fine starting point.', 'Type your numbers into the Training tab.'], say: `test your ${tests.toLowerCase()}, then lift`, sayEasy: 'do the tests only, or leave them for a better day' }); }
    if (x.role === 'practice') { const reps = [x.pull && `${x.pull} pull-ups`, x.push && `${x.push} push-ups`].filter(Boolean).join(', '); return make({ name: reps ? 'Strength and pull-ups' : 'Kettlebells', title: reps ? MU.practice[0] : 'Light strength', span: '30 min', mins: 30, easy: EASY.kettlebell, kinds: ['Strength'], steps: [warm, ['Lifts', '18 min', 'press, row and RDL', reps ? '7' : '5'], reps ? ['Murph practice', '7 min', reps, '6'] : cool],
      cues: reps ? ['Lift first, then do your pull-ups in small, clean sets.', 'Stop each set before you have to fight for a rep.'] : ['Keep it light this week. You are resting up for the Murph.'], say: reps ? `lift, then practise ${reps.replace(', ', ' and ')}` : 'keep the lifts light', sayEasy: 'use a lighter bell for 15–20 min' }); }
    const care = ['Keep it easy enough to talk.', 'Stop if anything hurts. Two good runs in a row move you up a stage.'], run = s.n === 1 ? 'walk' : 'run';
    if (x.role === 'legs') return make({ name: 'Run and legs', title: `${what}, then legs`, span: '35–45 min', mins: 40, easy: EASY.kettlebell, kinds: ['Strength', 'Run'], steps: [[s.n === 1 ? 'Walk' : 'Run', '15–25 min', what, '4'], ['Lifts', '15 min', 'goblet and split squats', '7'], cool], cues: [...care, 'Log how the run felt in the Training tab.'], say: `${run} first (${what.toLowerCase()}), then train legs`, sayEasy: 'skip the run and use a light bell for 15–20 min' });
    if (x.role === 'run') return make({ name: s.n === 1 ? 'Brisk walk' : 'Easy run', title: what, span: '20–30 min', mins: 25, easy: EASY.cardio, kinds: ['Run', 'Walk'], feel: true, type: 'cardio', steps: [['Warm-up', '5 min', 'brisk walk', '2'], [s.n === 1 ? 'Walk' : 'Run', '10–20 min', what, '4'], ['Cool-down', '5 min', 'slow walk', '2']], cues: [...care, 'If your legs are tired, walk instead.'], say: `take your easy ${run}: ${what.toLowerCase()}`, sayEasy: 'walk instead, 20 min' });
    return make({ name: 'Climbing', title: 'Easy climbing', span: '30 min', mins: 30, easy: EASY.climbing, kinds: ['Climbing'], steps: [['Warm-up', '6 min', 'very easy routes', '2'], ['Main set', '19 min', 'easy routes only', '4'], ['Cool-down', '5 min', 'forearms and shoulders', '2']], cues: ['The Murph rounds already worked your pulling muscles, so keep this light.', 'Climb down or step off where you can, to keep landings soft.'], say: 'climb easy routes for 30 min', sayEasy: 'stick to easy routes for 30 min' });
  }
  const goal = () => ({ date: U.DAY, left: U.gap(F().today(), U.DAY), active: F().today() >= U.START && F().today() <= U.DAY });

  /* ---------- drawing: updates the page in place, so a field being typed in is never replaced ---------- */
  function morph(a, b) {
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    if (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') { const v = a.tagName === 'INPUT' ? b.getAttribute('value') || '' : b.textContent; if (a !== document.activeElement && a.value !== v) a.value = v; return; }
    const from = [...a.childNodes], to = [...b.childNodes];
    to.forEach((n, i) => { const o = from[i]; if (!o) a.append(n); else if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || (o.id || '') !== (n.id || '')) o.replaceWith(n); else if (n.nodeType === 1) morph(o, n); else if (o.data !== n.data) o.data = n.data; });
    from.slice(to.length).forEach(n => n.remove());
  }
  function put(id, s) { const box = el(id), next = box.cloneNode(false); next.innerHTML = s; morph(box, next); }

  const num = v => F().n0(v), show = v => String(Math.round(v * 2) / 2), inUnit = v => (R.unit === 'kg' ? v / L.KG : v);
  const weightIn = s => (s.unit === R.unit ? String(s.weight) : show(inUnit(L.lb(s))));
  const FLAME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500c.6 3.800 5.800 5.800 5.800 11.200A5.800 5.800 0 0 1 12 21.500a5.800 5.800 0 0 1-5.800-5.800c0-2.600 1.500-4 2.400-5.700.9.900 1.400 1.700 1.500 2.800 1.800-2.600 2.400-6 1.900-10.300z" fill="var(--acc)"/><path d="M12.200 12.500c.3 1.700 2.300 2.500 2.300 4.900a2.500 2.500 0 0 1-5 0c0-1.900 2-2.700 2.700-4.900z" fill="var(--soft)"/></svg>';
  const mark = (cmd, on, text, dis, note) => `<button class="tr-mark${on ? ' on' : ''}" data-tr="${cmd}" aria-pressed="${on}"${dis ? ' disabled' : ''}><i>${on ? '✓' : ''}</i>${note || (on ? 'Completed' : text)}</button>`;

  function top(X) {
    const n = X.now, what = n.own ? h(n.cardio.title) : n.mu?.role === 'murph' ? 'Murph day' : n.rounds ? 'Murph rounds today' : n.rest && n.run ? 'Easy run today' : { kettlebell: 'Kettlebells today', climbing: 'Climbing today', cardio: 'Easy walk today', rest: 'Rest day' }[n.type] || 'Rest day';
    const how = n.main || n.own ? 'done, now recover' : n.rest ? 'let the work sink in' : n.easy ? 'keep it easy' : X.V?.low ? 'take it easier' : n.rounds ? 'steady, even rounds' : n.test ? 'find your starting point' : X.V?.high ? 'good day to push' : { kettlebell: 'add a rep where you can', climbing: 'smooth and steady', cardio: 'keep it conversational' }[n.type];
    put('tr-top', `<div class="ttl"><h1>Training</h1><p class="tr-ital">${what} · ${how}</p></div><div class="tr-stars"><span><i></i>Get stronger</span><span>Train consistently</span>${X.t <= U.DAY ? '<span>Murph under 60 min, May 31</span>' : ''}<span>Week ${Math.min(X.week, X.of)} of ${X.of}</span></div>`);
  }

  const ring = (n, of) => { const C = 2 * Math.PI * 17; return `<svg class="tr-ring" viewBox="0 0 44 44" role="img" aria-label="${n} of ${of} blocks done"><g fill="none" stroke-width="3.500"><circle cx="22" cy="22" r="17" stroke="var(--line)"/><circle cx="22" cy="22" r="17" stroke="var(--acc)" stroke-linecap="round" stroke-dasharray="${(C * (of ? n / of : 0)).toFixed(1)} 200" transform="rotate(-90 22 22)" opacity="${n ? 1 : 0}"/></g><text x="22" y="26.500" text-anchor="middle">${n}/${of}</text></svg>`; };
  const segs = a => `<div class="tr-seg">${a.map(([n, m, s], i) => `<p class="${i === 1 ? 'main' : ''}"><i></i><b>${n}</b><span>${m} min</span><small>${s}</small></p>`).join('')}</div>`;

  function moveBlock(X, d) {
    const calm = d.easy || d.gentle;
    const walk = d.type !== 'climbing', m = walk ? (d.easy ? Math.min(20, walkMin(d.date)) : walkMin(d.date)) : 0, future = d.date > X.t;
    const parts = walk ? [['Warm-up', 3, 'slow'], ['Main set', m - 6, '@ 4/10 effort'], ['Cool-down', 3, 'slow']] : calm ? [['Warm-up', 6, 'very easy'], ['Main set', 19, '@ 4/10 effort'], ['Cool-down', 5, 'stretch']] : [['Warm-up', 8, 'very easy'], ['Main set', 24, '@ 6/10 effort'], ['Cool-down', 6, 'stretch']];
    const on = d.rest ? d.walk : d.main, cmd = d.rest ? 'walk' : 'main';
    return `<section class="tr-b teal2"><div class="tr-bh"><h3>${walk ? (d.rest ? 'Optional easy walk' : 'Easy walk') : calm ? 'Easy climbing' : 'Steady climbing'}</h3><span>${walk ? 'Cardio ramp' : 'Climb'}</span></div>
      <p class="tr-big">${walk ? m : calm ? '30' : '30–45'}<small>min</small></p>${segs(parts)}
      <p class="tr-tip">${walk ? 'Grows 5 min every two weeks, up to 30. Stop if anything hurts.' : d.gentle ? 'Easy routes only. The Murph rounds already worked your pulling muscles.' : d.easy ? 'Easy routes only. Climb down where you can.' : 'Routes you can finish. Climb down to keep landings soft.'}</p>
      ${mark(cmd, on, walk ? 'Mark walk complete' : 'Mark climb complete', future || (!d.rest && d.watch), !d.rest && d.watch ? 'Recorded by Apple Watch' : '')}</section>`;
  }

  const BADGE = { first: ['First log', 'lav'], pr: ['PR ▲', 'lime'], matched: ['Matched', 'lime soft'], up: ['Up ▲', 'lime soft'], down: ['Lighter', ''], mixed: ['Logged', ''], extra: ['Extra set', ''] };
  const rowId = (date, key, n) => `${date}_${key}_${n}`;
  // What the row shows now: typed values first, then the saved set.
  function rowOf(date, key, n) {
    const id = rowId(date, key, n), saved = R.sets[id], dr = R.draft[id] || {}, body = !!LIFT[key].body, typed = dr.w === undefined ? null : L.parse(dr.w, 1).weight, w = body ? ((dr.r ?? (saved ? String(saved.reps) : '')) ? '0' : '') : dr.w === undefined ? (saved ? weightIn(saved) : '') : dr.u === R.unit || typed === null ? dr.w : show(inUnit(L.lb({ weight: typed, unit: dr.u }))), r = dr.r ?? (saved ? String(saved.reps) : ''), p = L.parse(w, r);
    const same = saved && dr.w === undefined, set = p.weight === null || p.reps === null ? null : { date, key, set: n, weight: body ? 0 : same ? saved.weight : typed, unit: body ? 'lb' : same ? saved.unit : dr.u, reps: p.reps, each_side: !!LIFT[key].side, ...(body ? { body: true } : {}) };
    return { id, saved, w, r, p, set };
  }
  function didBlock(x) {
    const stats = [x.mins && `${x.mins} min`, x.rounds && `${x.rounds} rounds`, x.weight].filter(Boolean).join(' · ');
    return `<div class="tr-did"><div class="tr-lh"><h4>What you did</h4>${demo(x)}</div>${stats ? `<p class="tr-got">${h(stats)}</p>` : ''}${x.result ? `<p class="tr-fine">${h(x.result)}</p>` : ''}${x.moves.every(m => m.key) ? '<p class="tr-shared">Each set below is one round.</p></div>' : `<p class="tr-shared">${x.kind === 'Cardio' ? 'How it went' : 'One round'}</p><ol class="tr-moves">${x.moves.map(m => `<li><b>${h(m.name)}</b><span>${h([m.reps && (/^\d+$/.test(m.reps) ? `${m.reps} reps` : m.reps), m.time].filter(Boolean).join(' · '))}</span></li>`).join('')}</ol></div>`}`;
  }
  // The day's lifts. replaced = the saved heavy routine that takes a leg lift's place, unless sets are already logged or asked for.
  function liftsFor(X, d) {
    const keys = [...new Set([...d.session[1], ...setsOn(d.date).map(s => s.key).filter(k => LIFT[k])])];
    const swap = d.type === 'kettlebell' && !d.did && !d.easy && planNow().routines.find(r => r.day === F().dow(d.date) && W.legLoad(r) === 'heavy');
    const swapped = key => swap && LEGS.includes(key) && !R.open[d.date + key] && !R.extra[d.date + key] && ![...Object.keys(R.sets), ...Object.keys(R.draft)].some(id => id.startsWith(rowId(d.date, key, '')));
    return keys.map(key => ({ key, replaced: swapped(key) ? swap : null, target: (d.did ? 1 : d.easy ? 2 : 3) + (R.extra[d.date + key] || 0), done: setsOn(d.date).filter(s => s.key === key).sort((a, b) => a.set - b.set) }));
  }
  function strengthBlock(X, d) {
    const lock = d.date > X.t || !ready(), others = X.sets.filter(s => s.date !== d.date), lifts = liftsFor(X, d), keys = lifts.map(l => l.key);
    const cards = lifts.map(({ key, replaced: swap, target }) => {
      if (swap) return `<div class="tr-lift off"><div class="tr-lh"><h4>${LIFT[key].name}</h4><em>Skip it: replaced by ${h(swap.title)}</em><button data-tr="anyway:${key}" aria-label="Log ${LIFT[key].name} anyway">Log anyway</button></div></div>`;
      const e = LIFT[key], mv = d.did?.moves.find(m => m.key === key), was = L.last(X.sets, key, d.date), used = Array.from({ length: 8 }, (_, i) => i + 1).filter(n => R.sets[rowId(d.date, key, n)] || R.draft[rowId(d.date, key, n)]), count = Math.min(8, Math.max(target, ...used));
      const rows = Array.from({ length: count }, (_, i) => rowOf(d.date, key, i + 1)), live = others.concat(d.date ? rows.filter(r => r.set).map(r => r.set) : []);
      return `<div class="tr-lift"><div class="tr-lh"><h4>${mv ? h(mv.name) : e.name}</h4><span>${d.did ? (mv?.reps ? h(/^\d+$/.test(mv.reps) ? `${mv.reps} reps` : mv.reps) : e.side ? 'Reps are each side' : '') : `${d.easy ? 2 : 3} × ${e.reps}${e.side ? ' each side' : ''}`}</span><em>${d.did ? (e.side ? 'Reps below are one side' : '') : e.tip}</em>${lock || count >= 8 ? '' : `<button data-tr="more:${key}" aria-label="Add a set of ${e.name}">+ Set</button>`}</div>
        <table><thead><tr><th>Set</th><th>Last time</th><th>Weight</th><th>Reps</th><th>Set volume</th><th>Est. 1RM</th><th><span class="tr-sr">Result</span></th></tr></thead><tbody>${rows.map((r, i) => {
          const p = was.find(s => s.set === i + 1), rm = r.set && L.e1rm(r.set), b = r.set ? BADGE[L.badge(live, r.set)] : (r.w || r.r) ? [!r.w ? 'Add weight' : !r.r ? 'Add reps' : 'Check numbers', 'warn'] : null, f = (k, name, val, ph) => `<input id="tr-${k}-${r.id}" data-set="${r.id}" data-k="${k}" type="text" inputmode="${k === 'w' ? 'decimal' : 'numeric'}" maxlength="6" autocomplete="off" value="${h(val)}" placeholder="${ph}" aria-label="${e.name} set ${i + 1} ${name}"${lock ? ' disabled' : ''}>`;
          return `<tr><td class="s">${i + 1}</td><td class="l" data-l="Last">${p ? (e.body ? `${p.reps} reps` : `${weightIn(p)} ${R.unit} × ${p.reps}`) : '–'}</td><td class="w">${e.body ? '<small class="tr-bw">Bodyweight</small>' : f('w', `weight in ${R.unit}`, r.w, p ? weightIn(p) : R.unit)}</td><td class="r">${f('r', 'reps', r.r, p ? p.reps : e.reps)}</td><td class="v" data-l="Volume">${r.set ? (e.body ? `${L.volume(r.set)} reps` : `${num(inUnit(L.volume(r.set)))} ${R.unit}`) : '–'}</td><td class="m" data-l="1RM">${rm ? `${num(inUnit(rm))} ${R.unit}` : '–'}</td><td class="b">${b ? `<span class="tr-bd ${b[1]}">${b[0]}</span>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>`;
    }).join('');
    const watch = d.type === 'kettlebell' && d.watch;
    return `<section class="tr-b lav2 wide"><div class="tr-bh"><h3>Kettlebell strength</h3><span>${d.did ? '' : d.easy ? EASY.kettlebell : '20–30 min · @ 7/10 effort'}</span><div class="tr-unit" role="group" aria-label="Weight unit">${['lb', 'kg'].map(u => `<button data-tr="unit:${u}" aria-pressed="${R.unit === u}">${u}</button>`).join('')}</div></div>
      ${d.did ? didBlock(d.did) : `<div class="tr-prim"><p class="tr-k">Primer<small>easy first</small></p>${PRIMER.map(([n, s, c]) => `<p><b>${n}</b><span>${s}</span><small>${c}</small></p>`).join('')}</div>`}${cards}
      <div class="tr-bf">${mark(d.type === 'kettlebell' ? 'main' : 'strength', d.strength, 'Mark strength complete', lock || watch, watch ? 'Recorded by Apple Watch' : '')}<small>${!ready() ? (off() ? 'Logging is not available in this view.' : 'Loading your sets…') : lock ? `Opens on ${day(d.date, { weekday: 'long' })}` : `Sets save as you type. Weight is one bell${keys.some(k => LIFT[k].side) ? '; volume counts both sides where reps are each side' : ''}.`}</small></div></section>`;
  }

  function mobilityBlock(X, d, wide) {
    const list = DRILLS[d.type === 'climbing' ? 'climbing' : 'other'], lock = d.date > X.t;
    return `<section class="tr-b sage${wide ? ' wide' : ''}"><div class="tr-bh"><h3>Mobility finisher</h3><span>${list.length * 2} min</span></div><div class="tr-drills">${list.map((n, i) => { const on = d.mobility || !!d.drills[i]; return `<button data-tr="drill:${i}" aria-pressed="${on}" class="${on ? 'on' : ''}"${lock ? ' disabled' : ''}><i>${on ? '✓' : ''}</i><span>${n}</span><small>2 min</small></button>`; }).join('')}</div>${mark('mobility', d.mobility, 'Mark mobility complete', lock)}</section>`;
  }

  /* ---------- the Murph plan ---------- */
  const field = (d, k, label, val, ph, lock) => `<label>${label}<input id="tr-mu-${k}-${d.date}" data-mu="${k}" data-date="${d.date}" type="text" inputmode="${k === 'secs' ? 'text' : 'numeric'}" maxlength="7" autocomplete="off" value="${h(val ?? '')}" placeholder="${ph}"${lock ? ' disabled' : ''}></label>`;
  const shut = (X, d) => d.date > X.t || !ready();
  const bellMins = d => d.did?.mins || (d.easy ? '15–20' : d.rounds ? muMins(d.mu) : d.mu && MU[d.mu.role]?.[2]) || '20–30';
  function roundsBlock(X, d) {
    const x = d.mu, lock = shut(X, d), n = d.easy ? Math.ceil(x.rounds / 2) : x.rounds, { rounds: got, secs } = d.log, per = got && secs && !x.run ? secs / got : 0, full = got >= x.rounds;
    const goal = d.easy ? 'No clock today' : x.limit ? `Aim for under ${x.limit / 60} min` : x.light || x.week === 21 ? 'Easy week, no clock' : x.week >= 10 ? `Work towards ${U.clock(U.PACE)} a round` : 'No clock yet, clean reps first';
    const said = per ? `${U.clock(per)} a round` : secs && x.limit && full ? (secs < x.limit ? `${U.clock(secs)}, under ${x.limit / 60} min` : `${U.clock(secs)}, ${U.clock(secs - x.limit)} over the target`) : '';
    return `<section class="tr-b mur"><div class="tr-bh"><h3>${x.name}</h3><span>${goal}</span></div><p class="tr-big">${n}<small>rounds</small></p>
      <div class="tr-trio"><p><b>5</b>pull-ups</p><p><b>10</b>push-ups</p><p><b>15</b>air squats</p></div>
      <p class="tr-tip">${x.run && !d.easy ? `${x.run}. ` : ''}${n * 5} pull-ups, ${n * 10} push-ups, ${n * 15} squats in all. Rest when you need to, and use a band or a bench before your form slips.</p>
      <div class="tr-mf">${field(d, 'rounds', 'Rounds done', got, n, lock)}${field(d, 'secs', x.run ? 'Total time' : 'Time', secs ? U.clock(secs) : '', 'mm:ss', lock)}${said ? `<span class="tr-bd lime">${said}</span>` : ''}</div>
      ${mark('main', d.main, x.role === 'murph' ? 'Mark the Murph complete' : 'Mark rounds complete', lock || d.watch || got > 0, d.watch ? 'Recorded by Apple Watch' : '')}</section>`;
  }
  function testBlock(X, d) {
    const lock = shut(X, d);
    return `<section class="tr-b mur"><div class="tr-bh"><h3>${d.mu.week === 1 ? 'Find your starting point' : 'Test again'}</h3><span>Do this first</span></div><div class="tr-mf col">${d.mu.tests.map(k => field(d, 'test_' + k, `${TESTS[k][0]}<small>${TESTS[k][1]}</small>`, d.log['test_' + k], 'reps', lock)).join('')}</div>
      <p class="tr-tip">Stop when your form slips.${d.mu.tests.includes('squat') ? ' Stop if anything hurts.' : ' Rest a few minutes between tests. Zero pull-ups is a fine starting point.'}</p></section>`;
  }
  function practiceBlock(X, d) {
    const { pull, push } = d.mu;
    return `<section class="tr-b mur"><div class="tr-bh"><h3>Murph practice</h3><span>After your lifts</span></div><div class="tr-trio"><p><b>${pull}</b>pull-ups</p>${push ? `<p><b>${push}</b>push-ups</p>` : ''}</div>
      <p class="tr-tip">Split into small, clean sets and never go to failure.${push ? '' : ' Push-ups come from the daily challenge this month.'}</p>${mark('mu', !!d.log.murph, 'Mark practice complete', shut(X, d))}</section>`;
  }
  function runBlock(X, d) {
    const s = U.stage(R.days, d.date), [what, sub] = U.STAGES[s.n - 1], lock = shut(X, d), v = d.log.run;
    const hurt = Object.keys(R.days).filter(k => k < d.date && R.days[k].run).sort().slice(-2), again = hurt.length === 2 && hurt.every(k => R.days[k].run === 'pain');
    const b = (k, t) => `<button class="tr-mark${v === k ? ' on' : ''}" data-tr="run:${k}" aria-pressed="${v === k}"${lock ? ' disabled' : ''}><i>${v === k ? '✓' : ''}</i>${t}</button>`;
    return `<section class="tr-b teal2"><div class="tr-bh"><h3>${s.n === 1 ? 'Walk' : 'Run'}</h3><span>Stage ${s.n} of ${U.STAGES.length}</span></div><p class="tr-what">${what}<small>${sub}</small></p>
      <p class="tr-tip">${again ? 'Something hurt on the last two runs. Take a break and walk instead.' : `${s.ok ? 'One more good run moves you up a stage.' : 'Two good runs in a row move you up a stage.'} Stop if anything hurts. If you ache the next morning, come back to this day and tap “Something hurt”.`}${d.rest ? ' Legs tired? Walk instead.' : ''}</p><div class="tr-two">${b('ok', 'Felt fine')}${b('pain', 'Something hurt')}</div></section>`;
  }
  function dailyBlock(X, d) {
    const c = d.daily;
    return `<section class="tr-b mur wide tr-daily"><div><h3>${c.name}<small>Day ${c.day} of 30</small></h3><p class="tr-tip">${c.n} push-ups today, in small sets. ${c.n === 100 ? 'Do 50 if your elbows, shoulders or wrists ache. ' : ''}Any push-ups in today’s training count.</p></div>${mark('daily', !!d.log.pushups, `Mark ${c.n} done`, shut(X, d))}</section>`;
  }
  const muDone = d => (d.rounds ? d.main : d.test ? d.mu.tests.every(k => Number.isInteger(d.log['test_' + k])) : d.practice ? !!d.log.murph : d.run ? !!d.log.run : true);
  const nextText = x => (x.rounds ? `${x.name}: ${x.rounds} rounds` : x.role === 'test' ? x.tests.map((k, i) => (i ? TESTS[k][0].toLowerCase() : TESTS[k][0])).join(' and ') : x.role === 'practice' ? 'Strength and pull-up practice' : x.role === 'legs' ? 'Run, then legs' : 'Easy run');
  function murph(X) {
    const left = U.gap(X.t, U.DAY), week = X.t < U.START ? 0 : X.t >= U.DAY ? 22 : U.weekOf(X.t), dates = Array.from({ length: 147 }, (_, i) => U.add(U.START, i)).concat(U.DAY), all = dates.map(date => ({ date, x: muOn(date) })), bars = all.filter(a => a.x.rounds);
    const done = a => R.days[a.date]?.rounds || (R.state[a.date]?.trained && !R.days[a.date]?.did ? a.x.rounds : 0), todo = a => !['rest', 'climb', 'easyclimb', 'other'].includes(a.x.role) && (a.x.role !== 'practice' || a.x.pull) && (a.date > X.t || !muDone(X.now));
    const next = all.find(a => a.date >= X.t && todo(a)), s = U.stage(R.days, U.add(X.t, 1)), best = k => Object.keys(R.days).sort().map(d => R.days[d]['test_' + k]).filter(Number.isInteger).pop();
    const key = bars.filter(a => a.x.limit && a.date >= X.t), when = date => day(date, { weekday: 'short', month: 'short', day: 'numeric' }), res = R.days[U.DAY] || {};
    put('tr-murph', `<div class="tr-wh"><div><h2>Road to the Murph</h2><p>Under 60 minutes, no vest, on Memorial Day, May 31</p></div><p class="tr-count">${left > 0 ? `<b>${left}</b> ${left === 1 ? 'day' : 'days'} to go` : left === 0 ? '<b>Today</b>' : res.secs ? `<b>${U.clock(res.secs)}</b>` : 'Plan finished'}</p></div>
      <p class="tr-next">${next ? `<b>Next: ${next.date === X.t ? 'today' : when(next.date)}</b> ${nextText(next.x)}` : 'You have reached the end of the plan.'}<span>${week === 0 ? `Starts ${when(U.START)}` : week <= 21 ? `Week ${week} of 21 · ${U.phase(week).name}` : ''}</span></p>
      <div class="tr-road" role="img" aria-label="Rounds planned: ${bars.map(a => `${day(a.date)} ${a.x.rounds}`).join(', ')}">${bars.map(a => `<div class="${done(a) ? 'done' : ''}${a.x.limit ? ' key' : ''}${a.x.week === week ? ' now' : ''}" title="${when(a.date)}: ${a.x.name}, ${done(a) ? `${done(a)} of ${a.x.rounds} rounds done` : `${a.x.rounds} rounds`}"><b>${a.x.rounds}</b><i style="height:${a.x.rounds * 5}%"></i></div>`).join('')}</div>
      <div class="tr-axis"><span>${day(bars[0].date)}</span><span>Rounds in each week’s main session. Orange bars are timed</span><span>${day(U.DAY)}</span></div>
      <div class="tr-mg"><div><h3>55:40 pace</h3><p><span>First mile</span><b>8:20</b></p><p><span>20 rounds, ${U.clock(U.PACE)} each</span><b>38:00</b></p><p><span>Second mile</span><b>9:20</b></p></div>
      <div><h3>Timed sessions</h3>${key.map(a => `<p><span>${day(a.date)}, ${a.x.name.replace('The ', '')}</span><b>under ${a.x.limit / 60} min</b></p>`).join('') || '<p><span>All done</span></p>'}</div>
      <div><h3>Where you are</h3>${Object.keys(TESTS).map(k => `<p><span>${TESTS[k][0]}</span><b>${best(k) ?? 'Not tested'}</b></p>`).join('')}<p><span>Running, stage ${s.n} of ${U.STAGES.length}</span><b>${U.STAGES[s.n - 1][0].split(',')[0]}</b></p></div></div>`);
  }
  // Checks a typed rounds, time or max-reps value and saves it. An empty string clears the number.
  async function saveMurph(date, k, text) {
    const t = text.trim(), max = { rounds: 40, test_pull: 100, test_push: 300, test_squat: 300 }[k], v = t === '' ? null : k === 'secs' ? U.secs(t) : /^\d+$/.test(t) && +t <= max ? +t : undefined;
    if (v === undefined || (v === null && t !== '')) { F().toast(k === 'secs' ? 'Enter a time like 42:30' : `Enter a whole number up to ${max}`); return false; }
    const ok = await note('training_days', R.days, date, { [k]: v });
    if (ok && k === 'rounds' && v > 0) F().toast('Rounds saved');
    return ok;
  }
  // Saves on leaving the field; a value that is not saved goes back to what it was.
  async function logMurph(x) {
    const { mu: k, date } = x.dataset, old = R.days[date]?.[k];
    if (!await saveMurph(date, k, x.value)) x.value = old == null ? '' : k === 'secs' ? U.clock(old) : old;
  }

  function blueprint(X) {
    const d = X.d, hard = d.type === 'kettlebell' && !d.own, lift = (hard && (!d.rounds || d.session[1].length > 0 || d.logged > 0)) || d.extra, blocks = [];
    if (d.rounds) blocks.push(roundsBlock(X, d)); else if (d.test) blocks.push(testBlock(X, d)); else if (d.practice) blocks.push(practiceBlock(X, d)); else if (d.run && !d.own) blocks.push(runBlock(X, d));
    if (d.cardio) blocks.push(`<section class="tr-b teal2"><div class="tr-bh"><h3>${h(d.cardio.title)}</h3><span>Cardio</span></div>${didBlock(d.cardio)}</section>`);
    if (!d.own && (d.type === 'climbing' || (d.type === 'cardio' && !d.cardio) || (d.optional && !d.cardio && !d.run))) blocks.push(moveBlock(X, d));
    // Mobility sits beside the climb or walk; next to the taller lifting table it takes the full width.
    if (blocks.length) blocks.push(mobilityBlock(X, d, false)); else if (!lift) blocks.push(mobilityBlock(X, d, true));
    if (lift) blocks.push(strengthBlock(X, d));
    if (lift && blocks.length === 1) blocks.push(mobilityBlock(X, d, true));
    if (d.daily) blocks.push(dailyBlock(X, d));
    const swapped = d.own, parts = [...(d.test || d.practice || (d.run && !d.own) ? [muDone(d)] : []), ...(d.daily ? [!!d.log.pushups] : []), ...(d.cardio ? [true] : []), ...(d.rest || swapped ? [] : [d.main]), ...(d.extra ? [d.strength] : []), d.mobility], tag = swapped ? 'CARDIO' : d.rest ? (d.run ? 'RUN' : 'REST') : d.easy ? 'EASY' : hard ? `HARD #${d.n}` : d.type === 'climbing' ? 'STEADY' : 'EASY';
    const title = swapped ? h(d.cardio.title) : hard ? d.session[0] : d.type === 'climbing' ? 'Climbing and mobility' : d.type === 'cardio' ? 'Easy walk and mobility' : d.run ? 'Easy run and mobility' : 'Rest and mobility', mins = swapped ? d.cardio.mins : hard ? bellMins(d) : d.type === 'climbing' ? (d.easy || d.gentle ? '30' : '30–45') : d.type === 'cardio' ? walkMin(d.date) : d.run ? '20–30' : 0;
    const V = X.V, short = V && !V.stale && V.sleepShort, warn = d.today && !d.rest && !d.main && !d.own && !d.easy && V && (V.low || short);
    put('tr-plan', `<div class="tr-head"><div><p class="tr-row"><span class="tr-pill">${wd(d.date).toUpperCase()} · ${tag}</span>${d.today ? '' : '<button class="tr-back" data-tr="day:">Back to today</button>'}</p><h2>${title}</h2><p class="mute">${mins ? `${mins} min + ` : ''}8 min mobility${d.today ? '' : ` · ${day(d.date)}`}</p></div>${ring(parts.filter(Boolean).length, parts.length)}</div>
      <div>${warn ? `<div class="tr-warn"><p><b>${V.low ? `Readiness is ${V.r}%, below your normal range${V.fresh ? '' : ' (yesterday’s reading)'}.` : `Sleep was ${V.sleep}, shorter than your normal range${V.fresh ? '' : ' (yesterday’s reading)'}.`}</b> ${easyText(d)} is enough today.</p><button data-tr="easy">Swap to easier session</button></div>` : d.easy && !d.main ? `<div class="tr-warn ok"><p><b>Eased.</b> ${easyText(d)}.</p>${d.today ? '<button data-tr="easy">Undo</button>' : ''}</div>` : ''}</div>
      ${assigned(d)}<div class="tr-blocks">${blocks.join('')}</div>
      ${!lift && d.date <= X.t ? '<button class="tr-add" data-tr="extra">+ Log kettlebell sets on this day</button>' : ''}`);
  }

  function streakCard(X) {
    const c = [['climbs', X.days.filter(d => d.type === 'climbing' ? d.main : d.rec.some(w => M.group(w) === 'climb')).length], ['strength', X.days.filter(d => d.strength || (d.type !== 'kettlebell' && d.rec.some(w => M.group(w) === 'strength'))).length], ['mobility', X.days.filter(d => d.mobility).length]];
    put('tr-streak', `<div class="tr-fl"><span class="tr-flame">${FLAME}</span><p><b>${ready() ? X.streak : '–'}</b><span>day streak</span></p></div>
      <div class="tr-dots">${X.days.map(d => `<div class="${d.trained ? 'done' : d.rest ? 'rest' : ''}${d.today ? ' now' : ''}" title="${wd(d.date)}: ${d.trained ? 'done' : d.rest ? 'rest day' : d.past ? 'not recorded' : 'planned'}"><i>${d.trained ? '✓' : ''}</i><span>${wd(d.date)}</span></div>`).join('')}</div>
      <p class="tr-sum">${c.map(([n, v]) => `<span><b>${v}</b> ${v === 1 && n === 'climbs' ? 'climb' : n}</span>`).join('')}</p><p class="tr-fine">${off() ? 'Not available in this view' : !ready() ? 'Loading your sessions…' : 'Planned rest days keep the streak going.'}</p>`);
  }

  function coach(X) {
    const n = X.now, V = X.V, known = V?.ready && !V.stale, [cue, note] = CUE[n.own ? 'cardio' : n.type] || CUE.rest, mcue = n.rounds ? 'Start slower than you want to. Even rounds beat fast ones.' : n.test ? 'Test first while you are fresh, then lift.' : n.run && !n.own ? 'Run first, easy enough to talk. Stop if anything hurts.' : n.practice ? 'Stop each pull-up set before you have to fight for a rep.' : '';
    const pill = !known ? 'No reading' : V.low || V.sleepShort ? 'Go easy' : V.high ? 'Primed' : 'Steady';
    const line = n.main || n.own ? 'Session done. Protein next, then an early night.' : n.easy ? `${easyText(n)}. That is the whole job today.` : known && V.low && !n.rest ? 'Recovery is low. Take the easier session.' : known && V.high && n.type === 'kettlebell' && !n.rounds && !n.test ? 'You are recovered. Go up a bell on one lift.' : known && V.high && n.type === 'climbing' && !n.gentle ? 'You are recovered. Try a couple of harder routes.' : mcue || cue;
    put('tr-coach', `<div class="tr-ch"><h2>AI Coach</h2><span class="${known ? '' : 'off'}">${pill}</span></div><p class="tr-cue">${line}</p><p class="tr-note">${note}</p><p class="tr-from">${!V?.ready ? 'Waiting for Overview' : V.stale ? '<button data-tr="overview">Check in on Overview</button> for today’s call' : `Overview: ${h(V.head)} Readiness ${V.r}%`}</p><button class="tr-clip" data-tr="clip">Grade a form clip →</button>`);
  }

  function week(X) {
    const list = routines();
    const tag = date => { const a = list.filter(r => r.day === F().dow(date)); return a.length ? `<u title="${h(a.map(r => r.title).join(', '))}">${a.length === 1 && a[0].title.length <= 18 ? h(a[0].title) : `${a.length} saved`}</u>` : ''; };
    put('tr-week', `<div class="tr-wh"><div><h2>Weekly plan</h2><p>3 kettlebell sessions, 2 climbs. Pick a day to see it above</p></div><p class="tr-leg"><span class="c">Climb and Cardio</span><span class="s">Strength</span><span class="m">Mobility and Rest</span></p></div>
      <div class="tr-days">${X.days.map(d => {
        const own = d.own, k = own ? 'c' : d.rest ? 'm' : d.type === 'kettlebell' ? 's' : 'c', name = own ? h(d.cardio.title) : d.rounds ? d.mu.name : d.rest && d.run ? 'Easy run' : { kettlebell: 'Kettlebells', climbing: 'Climbing', cardio: 'Easy Walk' }[d.type] || 'Rest', big = own ? d.cardio.mins || h(d.cardio.weight) || '✓' : d.rest ? (d.run ? '20–30' : 'Rest') : d.type === 'kettlebell' ? bellMins(d) : d.type === 'climbing' ? (d.easy || d.gentle ? '30' : '30–45') : walkMin(d.date);
        const foot = d.type === 'kettlebell' && !d.own && !d.main && !d.logged && d.log.run ? '<em class="ok">✓ Run done, lifts to go</em>' : d.trained ? '<em class="ok">✓ Done</em>' : d.rest ? `<em>${d.run ? 'Or an easy walk' : d.optional ? `Optional ${walkMin(d.date)} min walk` : '8 min mobility'}</em>` : d.past ? '<em>Not recorded</em>' : `<em>${d.rounds ? d.mu.run || `About ${muMins(d.mu)} min` : d.type === 'kettlebell' ? d.session[0] : d.type === 'climbing' ? (d.gentle ? 'Easy routes' : 'Steady routes') : 'Conversational'}</em>`;
        return `<button class="tr-day ${k}${d.today ? ' today' : ''}" data-tr="day:${d.date}" aria-pressed="${d.date === X.d.date}"><span class="t"><b>${wd(d.date)}</b>${d.today ? '<i>TODAY</i>' : ''}</span><span class="n">${d.easy ? 'Easy ' + name : name}</span>${tag(d.date)}<span class="v">${d.rounds && !d.easy ? d.mu.rounds : big}${d.rounds && !d.easy ? '<small>rounds</small>' : own ? (d.cardio.mins ? '<small>min</small>' : '') : d.rest && !d.run ? '' : '<small>min</small>'}</span>${foot}</button>`;
      }).join('')}</div>`);
  }

  function trends(X) {
    const k = R.lift, S = L.sessions(X.sets, k), a = S[S.length - 1], b = S[S.length - 2], body = !!LIFT[k].body, u = body ? 'reps' : R.unit, inUnit = v => (!body && R.unit === 'kg' ? v / L.KG : v);
    const pill = (v, w) => { if (!w || v === null) return `<em>${a ? 'First session' : 'No sets yet'}</em>`; const d = inUnit(v - w); return L.same(v, w) ? '<em class="lime">Matched</em>' : `<em class="${d > 0 ? 'lime' : ''}">${d > 0 ? '▲ +' : '▼ −'}${Math.abs(d) < 10 ? show(Math.abs(d)) : num(Math.abs(d))} ${u}</em>`; };
    const read = (n, v, unit, p) => `<div><span>${n}</span><p><b>${v}</b>${unit ? `<small>${unit}</small>` : ''}</p>${p}</div>`;
    const weeks = Array.from({ length: 4 }, (_, i) => { const m = M.add(X.mon, (i - 3) * 7); return { m, v: S.filter(s => s.date >= m && s.date < M.add(m, 7)).reduce((t, s) => t + s.vol, 0) }; }), max = Math.max(1, ...weeks.map(w => w.v));
    const next = X.days.find(d => d.date >= X.t && d.type === 'kettlebell' && !d.own && d.session[1].includes(k));
    put('tr-trend', `<div class="tr-ch2"><h2>Progressive Overload Trends</h2></div><div class="tr-pills" role="group" aria-label="Exercise">${Object.entries(LIFT).map(([id, e]) => `<button data-tr="lift:${id}" aria-pressed="${id === k}">${e.name}</button>`).join('')}</div>
      <div class="tr-reads">${body ? read('Best set', a ? a.top.reps : '–', a ? u : '', pill(a ? a.top.reps : null, b?.top.reps)) : read('Top set', a ? weightIn(a.top) : '–', a ? `${u} × ${a.top.reps}` : '', pill(a ? L.lb(a.top) : null, b && L.lb(b.top)))}${body ? '' : read('Est. 1RM', a?.rm ? num(inUnit(a.rm)) : '–', a?.rm ? u : '', a && !a.rm ? '<em>Needs 12 reps or fewer</em>' : pill(a?.rm ?? null, b?.rm))}${read('Session volume', a ? num(inUnit(a.vol)) : '–', a ? u : '', pill(a ? a.vol : null, b?.vol))}</div>
      <div class="tr-bars${a ? '' : ' ghost'}" role="img" aria-label="${a ? weeks.map(w => `Week of ${day(w.m)}: ${num(inUnit(w.v))} ${u}`).join(', ') : 'No sets logged yet'}">${weeks.map((w, i) => `<div><span>${a && w.v ? `<b>${num(inUnit(w.v))}</b>` : ''}<i class="${i === 3 ? 'now' : ''}" style="height:${a ? (w.v ? Math.max(4, w.v / max * 85).toFixed(0) : 0) : [34, 48, 62, 78][i]}%"></i></span><small>${i === 3 ? 'This week' : day(w.m)}</small></div>`).join('')}${a ? '' : `<p>${off() ? 'Lifting history is not available in this view.' : !ready() ? 'Loading your sets…' : `<b>Log your first ${LIFT[k].name.toLowerCase().replace('rdl', 'RDL')} set</b>${next ? `It is on ${next.date === X.t ? 'today' : day(next.date, { weekday: 'long' })}’s plan. Weekly volume builds here.` : 'Weekly volume builds here.'}`}</p>`}</div>
      <p class="tr-fine">${a ? `Last session ${day(a.date)}, compared with the one before.${body ? '' : ' Est. 1RM is a rough guide.'}` : 'Bars above are placeholders, not your numbers.'}</p>`);
  }

  const routines = () => Object.entries(R.saved).map(([id, doc]) => ({ ...W.normalise(doc), id })).sort((a, b) => b.added - a.added);
  const planNow = () => ({ types: Object.fromEntries(W.WEEK.map(d => [d, F().typeOf(d)])), routines: routines() });
  const demo = () => '';
  const caution = r => (r.kind === 'Cardio' || W.jumps(r) ? '<p class="tr-flag">Warm up first and stop if anything hurts.</p>' : '');
  const unsafe = (r, plan) => { const c = r.day ? W.daySafety(r.day, r, plan) : null; return c && !c.safe ? `<p class="tr-flag bad" role="note">Check ${W.NAMES[r.day]}: ${c.reason} Move it or take it off.</p>` : ''; };
  // Sets, reps or time, and rest. A value shared by every move is shown once above the list.
  const FACTS = [['Sets', m => m.sets && `${m.sets} ${m.sets === 1 ? 'set' : 'sets'}`], ['Reps or time', m => [m.reps && (/^\d+(\s*[-–]\s*\d+)?$/.test(m.reps) ? `${m.reps} reps` : m.reps), m.time].filter(Boolean).join(', ')], ['Rest', m => m.rest && `rest ${m.rest.replace(/^rest\s+/i, '')}`]];
  function facts(r) {
    const top = [], each = [];
    for (const [name, read] of FACTS) {
      const all = r.moves.map(m => read(m) || ''), same = all.every(v => v === all[0]);
      if (name === 'Rest' && r.rest) top.push(`${all.some(Boolean) ? 'Routine rest' : 'Rest'}: ${r.rest}`);
      if (same && all[0]) top.push(all[0]);
      else if (same && !(name === 'Rest' && r.rest)) top.push(`${name} not given`);
      else if (!same) each.push(i => all[i] || `${name.toLowerCase()} not given`);
    }
    return { top, each };
  }
  function moveList(r, key, limit = 15) {
    if (!r.moves.length) return '<p class="tr-fine">Exercises not given.</p>';
    const { top, each } = facts(r), long = r.moves.length > limit + 1, open = !!R.shown[r.id];
    return `<p class="tr-shared">${h(top.join(' · '))}</p><ol class="tr-moves" id="${h(key)}">${r.moves.map((m, i) => `<li${long && !open && i >= limit ? ' hidden' : ''}><b>${h(m.name)}</b><span>${h([...each.map(f => f(i)), m.kind && m.kind !== r.kind ? m.kind : ''].filter(Boolean).join(' · '))}</span></li>`).join('')}</ol>${long ? `<button class="tr-more" data-tr="all:${h(r.id)}" aria-expanded="${open}" aria-controls="${h(key)}">${open ? 'Show fewer' : `Show all ${r.moves.length} exercises`}</button>` : ''}`;
  }
  // The day's routines inside the blueprint.
  function assigned(d) {
    const plan = planNow(), list = plan.routines.filter(r => r.day === F().dow(d.date)); if (!list.length) return '';
    return `<div class="tr-for"><h3>Saved for ${W.NAMES[F().dow(d.date)]}<small>repeats every week</small></h3>${list.map(r => `<section><div><h4>${h(r.title)}</h4>${demo(r)}</div>${d.mu?.week === 21 && d.rest ? '<p class="tr-flag swap">Skip this one: rest up for the Murph.</p>' : W.legLoad(r) === 'heavy' && d.type === 'kettlebell' ? `<p class="tr-flag swap">${d.easy ? 'Skip this one: you picked an easy session.' : d.rounds || d.mu?.role === 'test' ? 'Skip this one: the Murph work comes first and already loads your legs.' : `Replaces ${d.today ? 'today’s' : 'this day’s'} leg lifts.`}</p>` : ''}${unsafe(r, plan)}${caution(r)}${moveList(r, 'tr-d-' + r.id)}</section>`).join('')}</div>`;
  }
  const minsText = r => (!r.mins ? 'Time not given' : r.mins_from === 'estimate' ? `~${r.mins} min est.` : `${r.mins} min`);
  const legText = r => ({ heavy: !r.legs && !r.moves.length ? 'Legs unknown, treated as heavy' : 'Heavy legs', light: 'Light legs', none: 'No leg load' })[W.legLoad(r)];
  function card(r, plan) {
    const id = h(r.id), by = 'Sample workout';
    return `<article class="tr-card" id="tr-r-${id}" aria-label="${h(r.title)}"><div class="tr-ct"><span class="tr-src tt">Demo</span><div><h3>${h(r.title)}</h3><p>${by}</p></div></div>
      <p class="tr-chips"><span class="k">${r.kind || 'No category'}</span><span>${r.format ? h(r.format) : 'Format not given'}</span><span>${minsText(r)}</span><span class="${W.legLoad(r)}">${legText(r)}</span></p>
      ${unsafe(r, plan)}${caution(r)}${moveList(r, 'tr-m-' + r.id, 5)}${r.note ? `<p class="tr-fine">${h(r.note)}</p>` : ''}
      <div class="tr-acts">${demo(r)}<button class="tr-as${r.day ? ' on' : ''}" data-tr="assign:${id}"${r.day ? ` aria-label="${h(r.title)}: on ${W.NAMES[r.day]} every week. Change day"` : ''}>${r.day ? W.NAMES[r.day] : '+ Assign to Day'}</button><button data-tr="edit:${id}" aria-label="Edit ${h(r.title)}">Edit</button><button data-tr="del:${id}" aria-label="Delete ${h(r.title)}">Delete</button></div></article>`;
  }
  function saved() {
    const plan = planNow(), all = plan.routines, has = (r, k) => k === 'All' || r.kind === k || r.moves.some(m => m.kind === k), list = all.filter(r => has(r, R.kind));
    put('tr-saved', `<div class="tr-wh"><div><h2>Saved Workout Library</h2><p>An assigned routine repeats every week</p></div></div><div class="tr-pills" role="group" aria-label="Category">${['All', ...W.KINDS].map(k => `<button data-tr="kind:${k}" aria-pressed="${k === R.kind}">${k} <span>${all.filter(r => has(r, k)).length}</span></button>`).join('')}</div>
      <p class="tr-fine">Workout link import is off in this demo.</p>
      ${list.length ? `<div class="tr-lib">${list.map(r => card(r, plan)).join('')}</div>` : `<div class="tr-empty"><b>${off() ? 'Not available in this view' : !ready() ? 'Loading your workouts…' : all.length ? `No ${h(R.kind.toLowerCase())} workouts yet` : 'No saved workouts yet'}</b><p>${all.length ? 'Pick another category, or edit a workout to change its own.' : 'Reload the page to bring the sample workouts back.'}</p></div>`}`);
  }

  /* ---------- saving ---------- */
  const queue = {}, pending = {};
  function inOrder(path, fn) { pending[path] = (pending[path] || 0) + 1; const p = (queue[path] || Promise.resolve()).then(() => F().save(fn)).finally(() => { pending[path]--; }); queue[path] = p; return p; }
  const loading = () => { if (!F().db() || ready()) return false; F().toast(R.failed ? 'Training data did not load. Reload to try again.' : 'Still loading, try again in a moment'); return true; };
  // One note per day. Shown at once, put back if the save fails.
  async function note(coll, store, date, patch) {
    if (loading()) return false;
    const path = `${coll}/${date}`, old = store[date] || {}; store[date] = { ...old, ...patch, date }; render();
    const ok = await inOrder(path, () => F().db().doc(path).set(store[date]));
    if (!ok) { const back = { ...store[date] }; for (const k of Object.keys(patch)) if (k in old) back[k] = old[k]; else delete back[k]; store[date] = back; render(); }
    return ok;
  }
  // One document per set, so two devices never overwrite each other's sets. doc null removes it. True once saved.
  async function putSet(id, doc) {
    const path = 'lift_sets/' + id;
    if (!await inOrder(path, () => (doc ? F().db().doc(path).set(doc) : F().db().doc(path).delete()))) return false;
    if (doc) R.sets[id] = doc; else delete R.sets[id];
    return true;
  }
  function removed(id, old) {
    const path = 'lift_sets/' + id;
    F().toast('Set removed', async () => { if (R.sets[id]) return F().toast('That set was logged again, so the old one stays deleted'); R.sets[id] = old; render(); if (!await inOrder(path, () => F().db().doc(path).set(old))) { delete R.sets[id]; render(); } });
  }
  async function commit(id) {
    const dr = R.draft[id]; if (!dr || loading()) return false;
    const [date, key, n] = id.split('_'), row = rowOf(date, key, +n), empty = !row.w.trim() && !row.r.trim();
    if (!(row.set || (empty && row.saved))) { if (empty) delete R.draft[id]; render(); return false; }
    const { w, r } = dr, old = row.saved, doc = row.set && { ...row.set, exercise: LIFT[key].name, ts: Date.now() };
    if (!await putSet(id, doc)) return false;
    const now = R.draft[id]; if (now && now.w === w && now.r === r) delete R.draft[id];
    render(); if (!doc) removed(id, old);
    return true;
  }
  // A whole set from the phone app: { weight, unit, reps }, or null to remove it.
  async function saveSet(date, key, n, set) {
    if (!LIFT[key] || loading()) return false;
    const id = rowId(date, key, n), old = R.sets[id], body = !!LIFT[key].body;
    const p = set && L.parse(body ? '0' : set.weight, set.reps);
    if (set && (p.weight === null || p.reps === null)) { F().toast('Check the weight and reps'); return false; }
    const doc = set && { ...old, date, key, set: n, weight: p.weight, unit: body ? 'lb' : set.unit === 'kg' ? 'kg' : 'lb', reps: p.reps, each_side: !!LIFT[key].side, ...(body ? { body: true } : {}), exercise: LIFT[key].name, ts: Date.now() };
    if (!await putSet(id, doc)) return false;
    delete R.draft[id]; render(); if (!doc && old) removed(id, old);
    return true;
  }
  async function setUnit(v) {
    if (R.unit === v || loading()) return false;
    const old = R.unit; R.unit = v; render();
    const ok = await inOrder('settings/training', () => F().db().doc('settings/training').set({ unit: v }));
    if (!ok) { R.unit = old; render(); }
    return ok;
  }
  async function act(cmd, v) {
    const f = F(), X = model(), d = X.d;
    if (cmd === 'day') { R.date = v && v !== X.t ? v : null; render(); if (v) el('tr-plan').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
    else if (cmd === 'lift') { R.lift = v; render(); }
    else if (cmd === 'kind') { R.kind = v; render(); }
    else if (cmd === 'anyway') { R.open[d.date + v] = true; render(); }
    else if (cmd === 'more') { R.extra[d.date + v] = document.querySelectorAll(`#tr-plan [data-k="r"][data-set^="${rowId(d.date, v, '')}"]`).length + 1 - (d.did ? 1 : d.easy ? 2 : 3); render(); }
    else if (cmd === 'extra') { R.open[d.date] = true; render(); }
    else if (cmd === 'unit') await setUnit(v);
    else if (cmd === 'main') { if (await note('day_state', R.state, d.date, { trained: !R.state[d.date]?.trained })) f.toast(R.state[d.date].trained ? 'Session complete' : 'Marked as not done'); }
    else if (cmd === 'strength') { const on = !d.strength; if (await note('training_days', R.days, d.date, { strength: on })) { if (d.rest) await note('day_state', R.state, d.date, { trained: on }); f.toast(on ? 'Strength complete' : 'Marked as not done'); } }
    else if (cmd === 'mu') note('training_days', R.days, d.date, { murph: !d.log.murph });
    else if (cmd === 'daily') note('training_days', R.days, d.date, { pushups: !d.log.pushups });
    else if (cmd === 'run') note('training_days', R.days, d.date, { run: d.log.run === v ? null : v });
    else if (cmd === 'walk') note('training_days', R.days, d.date, { walk: !d.walk });
    else if (cmd === 'mobility') note('training_days', R.days, d.date, { mobility: !d.mobility, drills: d.mobility ? {} : { 0: true, 1: true, 2: true, 3: true } });
    else if (cmd === 'drill') { const drills = { ...d.drills, [v]: !(d.mobility || d.drills[v]) }; note('training_days', R.days, d.date, { drills, mobility: [0, 1, 2, 3].every(i => drills[i]) }); }
    else if (cmd === 'easy') { const on = !R.state[X.t]?.easy; if (await note('day_state', R.state, X.t, { easy: on })) f.toast(on ? 'Swapped to an easier session' : 'Back to the full session'); }
    else if (cmd === 'overview') f.go('Overview');
    else if (cmd === 'clip') clip();
    else if (cmd === 'assign') assign(v);
    else if (cmd === 'to') { const [id, to] = v.split('|'); move(id, to); }
    else if (cmd === 'all') { R.shown[v] = !R.shown[v]; render(); }
    else if (cmd === 'del') remove(v);
    else if (cmd === 'edit') edit(v);
  }
  // Applied on screen once saved, because snapshots are ignored while a write is on the way. Never recreates a deleted workout.
  async function patchSaved(id, patch, failed) {
    const path = 'saved_workouts/' + id, ok = await inOrder(path, () => (R.saved[id] ? F().db().doc(path).set({ ...R.saved[id], ...patch }) : Promise.reject({ code: 'gone' })).catch(e => { failed?.(); throw e; }));
    if (ok && R.saved[id]) { R.saved[id] = { ...R.saved[id], ...patch }; render(); }
    return ok;
  }

  /* ---------- saved workouts ---------- */
  const blocked = () => { if (loading()) return true; if (F().S.ready.plan) return false; F().toast('Still loading your plan, try again in a moment'); return true; };
  // Shown at once so the next pick sees it, put back if the save fails.
  async function place(id, to) {
    const path = 'saved_workouts/' + id, old = R.saved[id];
    if (!old || pending[path]) { if (old) F().toast('Still saving, try again in a moment'); return false; }
    R.saved[id] = { ...old, day: to }; render();
    // Put back before any queued write runs, so a failed day is never saved by a later edit.
    return patchSaved(id, { day: to }, () => { if (R.saved[id]) { R.saved[id] = { ...R.saved[id], day: old.day || '' }; render(); } });
  }
  const check = (id, to) => W.daySafety(to, { ...R.saved[id], id }, planNow());
  async function undo(id, to) {
    const c = to && R.saved[id] ? check(id, to) : null;
    if (c && !c.safe) return F().toast(`Not undone. ${c.reason}`);
    await place(id, to);
  }
  async function move(id, to) {
    if (!R.saved[id] || blocked()) return;
    const from = R.saved[id].day || '', c = to && to !== from ? check(id, to) : null;
    if (c && !c.safe) return picker(id, c.reason);
    el('dlg').close();
    if (to !== from && await place(id, to)) F().toast(to ? `Moved to ${W.NAMES[to]}, every week` : 'Taken off the plan', () => undo(id, from));
  }
  async function assign(id) {
    if (!R.saved[id] || blocked()) return;
    if (W.normalise(R.saved[id]).day) return picker(id);
    const X = model(), { day: to, reason } = W.pickDay({ ...R.saved[id], id }, planNow(), { today: F().dow(X.t), done: X.now.main });
    if (!to) return picker(id, reason);
    if (await place(id, to)) F().toast(`Added to ${W.NAMES[to]}, every week`, () => undo(id, ''));
  }
  function picker(id, message = '') {
    if (!R.saved[id]) return;
    const r = { ...W.normalise(R.saved[id]), id }, plan = planNow();
    const option = d => { const c = W.daySafety(d, r, plan), on = r.day === d; return `<button data-tr="to:${h(id)}|${d}" aria-pressed="${on}"${c.safe || on ? '' : ' disabled'}><b>${W.NAMES[d]}</b><small>${F().TYPES[F().typeOf(d)].name}</small>${c.safe ? '' : `<small class="why">${c.reason}</small>`}</button>`; };
    F().open('Assign to a day', `<p class="mute">${h(r.title)}. The day you pick repeats every week.</p>${message ? `<p class="tr-flag bad" role="alert">${h(message)}</p>` : ''}<div class="tr-pick">${W.WEEK.map(option).join('')}</div>${r.day ? `<div class="acts"><button class="pill" data-tr="to:${h(id)}|">Take off the plan</button></div>` : ''}`);
  }
  async function remove(id) {
    const f = F(), path = 'saved_workouts/' + id, copy = R.saved[id] && { ...R.saved[id] };
    if (!copy || pending[path]) return;
    if (!await inOrder(path, () => f.db().doc(path).delete())) return;
    delete R.saved[id]; el('dlg').close(); render();
    f.toast('Workout deleted', async () => { if (await inOrder(path, () => f.db().doc(path).set(copy))) { R.saved[id] = copy; render(); } });
  }
  function editForm(r) {
    const options = (list, now) => list.map(([v, t]) => `<option value="${v}"${now === v ? ' selected' : ''}>${t}</option>`).join('');
    return `<form id="tr-edit" class="fields"><label class="w" for="tr-et">Title<input id="tr-et" required maxlength="80" value="${h(r.title)}"></label><label class="w" for="tr-ek">Category<select id="tr-ek">${options([['', 'No category'], ...W.KINDS.map(k => [k, k])], r.kind)}</select></label><label for="tr-el">Leg load<select id="tr-el">${options([['', 'Work it out from the moves'], ['heavy', 'Heavy'], ['light', 'Light'], ['none', 'None']], r.legs)}</select></label><label for="tr-em">Minutes<input id="tr-em" type="number" inputmode="numeric" min="1" max="300" step="1" placeholder="not given" value="${r.mins ?? ''}"></label>${r.moves.length ? `<div class="w"><p class="hint">Moves in the caption</p><ol>${r.moves.map(m => `<li>${h(m.name)}</li>`).join('')}</ol></div>` : ''}<div class="acts w"><button type="button" class="pill del" data-tr="del:${h(r.id)}">Delete</button><button type="button" class="pill" data-close>Cancel</button><button class="pill dark">Save</button></div></form>`;
  }
  // Only the edited fields are written over the stored doc, so moves stay as they were.
  function edit(id) {
    const f = F(); if (!R.saved[id]) return;
    const r = { ...W.normalise(R.saved[id]), id }; f.open('Edit workout', editForm(r));
    el('tr-edit').onsubmit = async ev => {
      ev.preventDefault(); const title = el('tr-et').value.trim(); if (!title) return f.toast('Give it a title');
      const patch = { title, kind: el('tr-ek').value, legs: el('tr-el').value }, mins = el('tr-em').value === '' ? null : Number(el('tr-em').value);
      if (mins !== r.mins) Object.assign(patch, { mins, mins_from: '' });
      if (await patchSaved(id, patch)) { el('dlg').close(); f.toast('Workout saved'); }
    };
  }
  function clip() { F().open('Grade a form clip', '<p class="mute">Form grading is off in this demo.</p>'); }

  /* ---------- page ---------- */
  function shell() {
    el('training').innerHTML = `<div id="tr-top"></div><div class="tr-r1"><article class="glass" id="tr-plan" aria-label="Training blueprint"></article><div class="tr-side"><article class="glass" id="tr-streak" aria-label="Workout streak"></article><article id="tr-coach" aria-label="AI Coach"></article></div></div>
      <article class="glass" id="tr-week" aria-label="Weekly plan"></article><article class="glass" id="tr-murph" aria-label="Murph plan"></article><article class="glass" id="tr-trend" aria-label="Progressive overload trends"></article><article class="glass" id="tr-saved" aria-label="Saved workout library"></article><p class="tr-legal">Educational coaching only, not medical advice.</p>`;
  }
  function render() {
    window.Mobile?.refresh();
    if (F().S.nav !== 'Training') return;
    if (!el('tr-top')) shell();
    const X = model(); for (const draw of [top, blueprint, streakCard, coach, week, murph, trends, saved]) try { draw(X); } catch (e) { console.error(draw.name, e); }
  }
  document.addEventListener('click', ev => { const b = ev.target.closest('[data-tr]'); if (!b || b.disabled) return; const c = b.dataset.tr, i = c.indexOf(':'); act(i < 0 ? c : c.slice(0, i), i < 0 ? '' : c.slice(i + 1)); });
  document.addEventListener('input', ev => { const x = ev.target.dataset || {}; if (x.set) { R.draft[x.set] = { ...R.draft[x.set], ...(x.k === 'w' ? { u: R.unit } : {}), [x.k]: ev.target.value }; render(); } });
  document.addEventListener('change', ev => { const id = ev.target.dataset?.set; if (id) commit(id); else if (ev.target.dataset?.mu) logMurph(ev.target); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset?.set) { const all = [...document.querySelectorAll('#tr-plan [data-set]')], n = all[all.indexOf(ev.target) + 1]; if (n) n.focus(); else ev.target.blur(); } });

  /* ---------- the same plan and log, for the phone app (mobile.js) ---------- */
  // Any date, including one from an open logger after the week has turned.
  function on(date) {
    const X = model(), workouts = (R.health?.workouts || []).filter(w => typeof w.start === 'string' && w.min > 0).concat((X.V?.workouts || []).filter(w => w.manual));
    return { X, d: X.days.find(d => d.date === date) || dayInfo(date, workouts) };
  }
  // Name, length and one cue for a day.
  function brief(d) {
    const s = session(d.date), ses = s?.steps && !d.did && !d.own ? s : null;
    const title = d.own ? d.cardio.title : d.did ? d.did.title : ses ? ses.title : d.type === 'kettlebell' ? d.session[0] : d.type === 'climbing' ? 'Climbing' : d.type === 'cardio' ? 'Easy walk' : 'Rest day';
    const span = d.own || d.did ? ((d.cardio || d.did).mins ? `${(d.cardio || d.did).mins} min` : '') : d.easy ? easyText(d) : ses ? ses.span : d.type === 'kettlebell' ? `${bellMins(d)} min` : d.type === 'climbing' ? (d.gentle ? '30 min' : '30–45 min') : d.type === 'cardio' ? `${walkMin(d.date)} min` : '';
    const cue = d.easy ? `${easyText(d)}. That is the whole job today.` : ses ? ses.cues[0] : (CUE[d.own ? 'cardio' : d.type] || CUE.rest)[0];
    return { title, span, cue, done: d.main || d.own || (d.rest && (d.strength || d.walk)) };
  }
  const api = {
    on, brief, paint: put, lifts: liftsFor, LIFT, saveSet, setUnit, saveMurph,
    unit: () => R.unit, status: () => (off() ? 'off' : ready() && F().S.ready.plan ? 'ok' : 'loading'),
    sets: () => Object.values(R.sets), last: (key, date) => L.last(Object.values(R.sets), key, date),
    open: (date, key = '') => { R.open[date + key] = true; render(); },
    mark: (date, patch) => note('day_state', R.state, date, patch), setDay: (date, patch) => note('training_days', R.days, date, patch),
    did: didOf, log: date => R.days[date] || {}, state: date => R.state[date] || {}, murphTests: TESTS, clock: U.clock
  };

  // Its own loading and failed state, so a problem here never marks the other tabs as offline.
  function connect(db) {
    // A note with a save on the way keeps what is on screen until that save lands.
    const map = (s, coll, old) => { const m = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (old) for (const id of new Set([...Object.keys(m), ...Object.keys(old)])) if (pending[`${coll}/${id}`]) { if (old[id]) m[id] = old[id]; else delete m[id]; } return m; };
    const seen = (k, s) => { if (!s.metadata.fromCache) R.got.add(k); render(); if (k === 'days') ({ Overview: window.Overview, Running: window.Running })[F().S.nav]?.render(); };
    const lost = e => { console.error(e); if (!R.failed) { R.failed = true; render(); if (F().S.nav === 'Training') F().toast('Training data could not load. Reload to try again.'); } };
    const from = M.add(F().today(), -400);
    db.collection('lift_sets').onSnapshot(s => { R.sets = Object.fromEntries(Object.entries(map(s, 'lift_sets', R.sets)).filter(([, x]) => LIFT[x.key] && x.weight >= 0 && x.reps > 0)); seen('sets', s); }, lost);
    db.collection('training_days').where('date', '>=', from).onSnapshot(s => { R.days = map(s, 'training_days', R.days); seen('days', s); }, lost);
    db.collection('day_state').where('date', '>=', from).onSnapshot(s => { R.state = map(s, 'day_state', R.state); seen('state', s); }, lost);
    db.collection('saved_workouts').onSnapshot(s => { R.saved = map(s, 'saved_workouts', R.saved); seen('saved', s); }, lost);
    db.doc('training/health').onSnapshot(s => { R.health = s.exists ? s.data() : null; seen('health', s); }, lost);
    db.doc('settings/training').onSnapshot(s => { if (!pending['settings/training']) R.unit = s.exists && s.data().unit === 'kg' ? 'kg' : 'lb'; seen('unit', s); }, lost);
  }
  return { connect, render, session, goal, ...api, keep: () => ({ draft: R.draft, date: R.date }), restore: d => { if (d) { R.draft = d.draft || {}; R.date = d.date || null; for (const id of Object.keys(R.draft)) { const [date, key, n] = id.split('_'); R.open[date] = true; if (+n > 3) R.extra[date + key] = Math.max(R.extra[date + key] || 0, +n - 3); } } } };
})();
