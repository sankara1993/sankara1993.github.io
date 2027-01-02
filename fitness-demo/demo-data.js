'use strict';
// Invented data for an invented athlete. Seeded, so every load looks the same.
// Uses planWeek, groceries and rng from planner.js, and DemoRecipes from demo-recipes.js.
window.DemoData = (() => {
  const TARGET = { kcal: 2600, p: 165, c: 310, f: 78, water: 3200 };
  const TYPES = { mon: 'kettlebell', tue: 'climbing', wed: 'kettlebell', thu: 'rest', fri: 'kettlebell', sat: 'climbing', sun: 'rest' };
  const MURPH_START = '2027-01-04', WEEKS = 16;
  let rand = rng(2027);
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const whole = (lo, hi) => Math.round(between(lo, hi));
  const chance = p => rand() < p;
  const round = (v, places = 1) => Number(v.toFixed(places));
  const two = v => String(v).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const add = (s, k) => { const d = parse(s); d.setDate(d.getDate() + k); return ymd(d); };
  const dow = s => DAYS[(parse(s).getDay() + 6) % 7];
  const clock = mins => `${two(Math.floor(mins / 60) % 24)}:${two(Math.round(mins) % 60)}`;
  const stamp = (date, time) => new Date(`${date}T${time}:00`).getTime();
  const range = (from, to) => { const out = []; for (let d = from; d < to; d = add(d, 1)) out.push(d); return out; };

  /* ---------- workouts ---------- */
  const SPEC = {
    Strength: { min: [24, 36], bpm: [122, 140], start: [1050, 1100], zones: [.15, .35, .3, .16, .04] },
    Climbing: { min: [36, 52], bpm: [112, 132], start: [1090, 1130], zones: [.3, .38, .22, .08, .02] },
    Run: { min: [18, 30], bpm: [148, 166], start: [430, 480], zones: [.05, .2, .45, .25, .05] },
    Walk: { min: [16, 32], bpm: [98, 116], start: [720, 780], zones: [.55, .35, .1, 0, 0] }
  };
  // Kettlebell days, climbing days, a Wednesday run before lifting and the odd walk. About one in ten is missed.
  function kindsFor(date, lastWeek) {
    const type = TYPES[dow(date)];
    if (chance(.08) && date < lastWeek) return [];
    if (type === 'kettlebell') return dow(date) === 'wed' && date >= MURPH_START ? ['Run', 'Strength'] : ['Strength'];
    if (type === 'climbing') return ['Climbing'];
    if (dow(date) === 'sun') return chance(.6) ? ['Run'] : [];
    return chance(.35) ? ['Walk'] : [];
  }
  function splitsFor(w) {
    const parts = [], each = w.km ? w.min * 60 / w.km : 600;
    let left = w.km || w.min;
    for (let i = 0; left > .09; i++) {
      const size = round(Math.min(w.km ? 1 : 10, left), 2);
      const secs = w.km ? size * (each + between(-9, 9) - i * 2) : size * 60;
      parts.push([size, Math.round(secs), Math.round(w.bpm + between(-7, 5) + i * 2)]);
      left -= size;
    }
    return JSON.stringify(parts);
  }
  function workout(date, kind) {
    const s = SPEC[kind], min = round(between(...s.min)), bpm = whole(...s.bpm);
    const w = { start: `${date} ${clock(whole(...s.start))}`, kind, min, bpm, max: bpm + whole(18, 30), kcal: Math.round(min * (bpm - 60) * .12) };
    if (kind === 'Run') Object.assign(w, { km: round(min / between(5.4, 6.2), 2), elev: whole(12, 60), indoor: false });
    if (kind === 'Walk') Object.assign(w, { km: round(min * between(.078, .095), 2), indoor: true });
    w.zones = JSON.stringify(s.zones.map(z => round(min * z)));
    w.splits = splitsFor(w);
    return w;
  }
  const trace = () => JSON.stringify(Array.from({ length: 48 }, (_, i) => [round((i + .5) / 48, 3), Math.round(112 + 28 * Math.sin(i / 5) + between(-6, 10) + i / 4)]));

  /* ---------- nights and hours ---------- */
  function night(date) {
    const sleep = round(between(6.4, 8.1) - (chance(.08) ? .9 : 0), 2), bed = 1365 + whole(-35, 55);
    return { date, sleep, bed: clock(bed), hrv: round(between(63, 81) + (sleep - 7.2) * 5), rhr: whole(58, 64) };
  }
  function stages(n) {
    const deep = round(n.sleep * between(.13, .2), 2), rem = round(n.sleep * between(.19, .26), 2);
    return { deep, rem, core: round(n.sleep - deep - rem, 2), awake: round(between(.1, .55), 2), wake: clock(1365 + n.sleep * 60 + 25) };
  }
  function hourly(n, sessions, upTo) {
    const out = { hr: [], hrv: [], steps: [], asleep: [], moving: [] }, wake = 1365 + n.sleep * 60 - 1440;
    for (let h = 0; h < 24; h++) {
      const slept = Math.max(0, Math.min(60, Math.round(wake - h * 60)));
      const work = sessions.find(w => Number(w.start.slice(11, 13)) === h);
      const moved = work ? Math.round(Math.min(55, work.min)) : 0, commute = !slept && (h === 8 || h === 12 || h === 17);
      const past = h <= upTo, hr = slept > 30 ? between(54, 62) : moved ? work.bpm : commute ? between(84, 98) : between(64, 82);
      out.hr.push(past ? round(hr) : null);
      out.hrv.push(past && slept > 30 ? round(n.hrv + between(-7, 7)) : null);
      out.steps.push(past ? (slept > 30 ? 0 : moved ? whole(900, 2600) : commute ? whole(900, 1600) : whole(40, 420)) : null);
      out.asleep.push(past ? slept : null);
      out.moving.push(past ? moved : null);
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, JSON.stringify(v)]));
  }

  function watch(docs, today, now) {
    const monday = add(today, -((parse(today).getDay() + 6) % 7)), from = add(monday, -7 * (WEEKS - 1));
    const workouts = range(from, today).flatMap(d => kindsFor(d, add(monday, -7)).map(k => workout(d, k)));
    const nights = range(add(today, -59), add(today, 1)).map(night), exported = `${today}T16:10`;
    // Last night is set to an ordinary, rested one, so the demo opens on a normal training day.
    Object.assign(nights[nights.length - 1], { sleep: 7.48, bed: '22:52', hrv: 74.6, rhr: 60 });
    const recent = workouts.filter(w => w.start >= nights[0].date).map(({ zones, splits, ...w }) => w);
    recent[recent.length - 1].trace = trace();
    docs['overview/health'] = { exported, days: nights, workouts: recent };
    docs['training/health'] = { exported, from, workouts };
    docs['body/health'] = { exported, days: nights.slice(-45).map(n => ({
      date: n.date, ...stages(n), ...hourly(n, workouts.filter(w => w.start.startsWith(n.date)), n.date === today ? now.getHours() : 23)
    })) };
    return workouts;
  }

  /* ---------- food ---------- */
  const MEALS = {
    breakfast: [['Oatmeal with whey and berries', 610, 45, 78, 13, 'oats'], ['Three-egg omelette and toast', 560, 34, 42, 28, 'eggs'], ['Greek yogurt, granola and banana', 540, 36, 74, 12, 'oats'], ['Peanut butter banana bagel', 590, 24, 82, 18, 'roti']],
    lunch: [['Chicken burrito bowl', 780, 52, 88, 22, 'bowl'], ['Turkey and cheese sandwich, apple', 690, 44, 76, 22, 'roti'], ['Tofu noodle stir-fry', 720, 36, 92, 22, 'stirfry'], ['Tuna pasta salad', 700, 46, 78, 20, 'salad']],
    snack: [['Protein shake and a banana', 290, 30, 36, 4, 'shake'], ['Apple with peanut butter', 300, 8, 34, 16, 'salad'], ['Cottage cheese and pineapple', 260, 28, 26, 4, 'oats'], ['Trail mix, small handful', 320, 10, 28, 20, 'bake']],
    dinner: [['Salmon, potatoes and broccoli', 820, 52, 72, 34, 'greens'], ['Beef and bean tacos', 860, 48, 82, 36, 'taco'], ['Chicken pesto pasta', 880, 56, 98, 28, 'curry'], ['Veggie chili with rice', 760, 34, 118, 16, 'curry']]
  };
  const TIMES = { breakfast: 480, lunch: 755, snack: 945, dinner: 1170 };
  function meal(docs, date, slot, time) {
    const list = MEALS[slot], [description, kcal, p, c, f, art] = list[whole(0, list.length - 1)];
    const method = chance(.6) ? 'Typed' : chance(.5) ? 'Voice' : 'Quick';
    docs[`food_logs/${date}-${slot}`] = { date, time, ts: stamp(date, time), description, method, kcal, p, c, f, water_ml: 0, slot, art };
  }
  function water(docs, date, times) {
    times.forEach((time, i) => {
      docs[`food_logs/${date}-water-${i}`] = { date, time, ts: stamp(date, time), description: 'Water', method: 'Quick', kcal: 0, p: 0, c: 0, f: 0, water_ml: 500, slot: 'snack', art: 'shake' };
    });
  }
  function food(docs, today) {
    for (const date of range(add(today, -34), today)) {
      if (chance(.07)) continue;
      for (const slot of SLOTS) if (slot !== 'snack' || chance(.75)) meal(docs, date, slot, clock(TIMES[slot] + whole(-25, 35)));
      water(docs, date, ['08:20', '10:45', '13:10', '15:30', '18:15', '20:40'].slice(0, whole(4, 6)));
    }
    meal(docs, today, 'breakfast', '07:55');
    meal(docs, today, 'lunch', '12:40');
    water(docs, today, ['08:05', '11:10', '14:35']);
  }

  /* ---------- training log ---------- */
  // key: [start lb, gain per block of three weeks, reps, each side]
  const LIFTS = { goblet: [44, 4.5, 8], rdl: [53, 4.5, 10], split: [26, 4.5, 8, true], calf: [35, 4.5, 12], press: [26, 2.5, 6, true], row: [35, 4.5, 8, true] };
  const NAMES = { goblet: 'Goblet Squat', rdl: 'RDL', split: 'Split Squat', calf: 'Calf Raise', press: 'Press', row: 'Row' };
  const PLAN = { mon: ['press', 'row', 'rdl'], wed: ['goblet', 'split', 'calf'], fri: ['goblet', 'rdl', 'press'] };
  function sets(docs, date, week) {
    for (const key of PLAN[dow(date)]) {
      const [base, gain, reps, side] = LIFTS[key], weight = base + gain * Math.floor(week / 3);
      for (let n = 1; n <= 3; n++) {
        const done = reps + (week % 3) - (n === 3 && chance(.4) ? 1 : 0);
        docs[`lift_sets/${date}_${key}_${n}`] = { date, key, set: n, weight, unit: 'lb', reps: done, each_side: !!side, exercise: NAMES[key], ts: stamp(date, '18:00') + n };
      }
    }
  }
  const ROUNDS = [0, 4, 5, 4, 6, 7, 8, 6, 8, 9];
  const TESTS = { '2027-01-04': { test_pull: 7, test_push: 24 }, '2027-01-08': { test_squat: 58 }, '2027-02-22': { test_pull: 12, test_push: 37 } };
  function dayNote(date, done) {
    const day = dow(date), murph = date >= MURPH_START, week = Math.floor((parse(date) - parse(MURPH_START)) / 6048e5);
    const note = { date, ...TESTS[date] };
    if (chance(.6)) Object.assign(note, { mobility: true, drills: { 0: true, 1: true, 2: true, 3: true } });
    if (murph && day === 'mon' && done.has('Strength') && !TESTS[date]) note.murph = true;
    if (murph && day === 'fri' && done.has('Strength') && ROUNDS[week]) Object.assign(note, { rounds: ROUNDS[week], secs: ROUNDS[week] * (142 - week * 2) + whole(-15, 25) });
    if (done.has('Run') && (day === 'wed' || day === 'sun')) note.run = 'ok';
    if (date >= '2027-02-01' && date <= '2027-03-02' && chance(.86)) note.pushups = true;
    return note;
  }
  function training(docs, today, workouts) {
    const first = workouts[0].start.slice(0, 10);
    range(first, today).forEach(date => {
      const done = new Set(workouts.filter(w => w.start.startsWith(date)).map(w => w.kind));
      const week = Math.floor((parse(date) - parse(first)) / 6048e5), main = done.has('Strength') || done.has('Climbing');
      docs['training_days/' + date] = dayNote(date, done);
      if (main) docs['day_state/' + date] = { date, trained: true };
      if (done.has('Strength') && PLAN[dow(date)] && !(dow(date) === 'fri' && date >= MURPH_START)) sets(docs, date, week);
    });
  }

  /* ---------- everything else ---------- */
  const move = (name, n, reps, time, kind) => ({ name, sets: n, reps, time, rest: null, kind });
  const routine = (title, kind, day, legs, mins, format, moves) => ({ url: '', platform: 'PLAN', creator: '', title, kind, day, moves, format, rest: '60 s', mins, mins_from: '', legs, note: '', added: stamp('2027-02-14', '09:00') });
  function extras(docs, today) {
    docs['saved_workouts/demo-core'] = routine('Ten-minute core finisher', 'Core/Isometrics', 'mon', 'none', 10, '3 rounds', [move('Dead bug', 3, '8', null, 'Core/Isometrics'), move('Side plank', 3, null, '30 s', 'Core/Isometrics'), move('Hollow hold', 3, null, '20 s', 'Core/Isometrics')]);
    docs['saved_workouts/demo-mobility'] = routine('Rest day mobility flow', 'Mobility', 'thu', 'none', 15, '2 rounds', [move('Cat cow', 2, '10', null, 'Mobility'), move('Doorway chest stretch', 2, null, '45 s', 'Mobility'), move('Thread the needle', 2, '6', null, 'Mobility')]);
    docs['saved_workouts/demo-swings'] = routine('Swing and squat ladder', 'Strength', '', 'heavy', 20, '20 min ladder', [move('Two-hand swing', 5, '15', null, 'Strength'), move('Goblet squat', 5, '8', null, 'Strength')]);
    const date = add(today, -10);
    docs['extra_sessions/demo-ride'] = { date, kind: 'cycle', mins: 45, effort: 'medium', note: 'Easy spin', ts: stamp(date, '11:00'), plan: 'well', was: { run: null, walk: false, trained: false, did: null } };
    docs['events/demo-10k'] = { name: 'Spring 10K', date: '2027-04-24', kind: 'Race' };
    docs['events/demo-boulder'] = { name: 'Bouldering league night', date: '2027-03-27', kind: 'Climbing' };
  }
  function checkins(docs, today) {
    for (let i = 0; i < 12; i++) {
      const date = add(today, -i);
      if (i && chance(.35)) continue;
      docs['checkins/' + date] = { date, battery: [60, 80, 80, 100, 40][i % 5], updated: stamp(date, '07:30') };
      docs['body_checkins/' + date] = { date, physio: ['clear'], stress: whole(1, 3), updated: stamp(date, '07:30') };
    }
  }
  function kitchen(docs, today) {
    const recipes = window.DemoRecipes, targets = Object.fromEntries(['rest', 'kettlebell', 'climbing', 'cardio'].map(k => [k, TARGET]));
    const week = planWeek(recipes, { ...TYPES }, targets, 11);
    docs['settings/targets'] = { ...targets };
    docs['settings/training'] = { unit: 'lb' };
    for (const { id, ...r } of recipes) docs['saved_recipes/' + id] = r;
    for (const d of week) docs['weekly_meal_plan/' + d.day] = { ...d, updated: stamp(today, '07:00') };
    groceries(week, recipes).filter((g, i) => i % 3 === 0).forEach(g => { docs['grocery_checks/' + g.id] = { checked: true, qty: g.qty, ts: stamp(today, '07:10') }; });
  }

  // Returns { path: data } for everything the page reads. Nothing is dated after `now`.
  function build(now) {
    rand = rng(2027);
    const docs = {}, today = ymd(now);
    kitchen(docs, today);
    food(docs, today);
    training(docs, today, watch(docs, today, now));
    extras(docs, today);
    checkins(docs, today);
    return docs;
  }
  return { build };
})();
