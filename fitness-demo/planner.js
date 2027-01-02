// Pure functions shared by the page and the demo data: meal plan search and grocery maths.
const SLOTS = ['breakfast', 'lunch', 'snack', 'dinner'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// Same daily calories, shifted by training: more carbs on kettlebell (hard) days, more protein on rest days.
// Climbing and cardio days stay balanced. Values are grams added to the saved targets.
const LEAN = { kettlebell: { p: -4, c: 14, f: -4 }, rest: { p: 14, c: -18, f: 1 } };
const aimFor = (type, t) => ({ ...t, ...Object.fromEntries(Object.entries(LEAN[type] || {}).map(([k, v]) => [k, Math.max(0, t[k] + v)])) });

function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scaled(r, servings, slot) {
  const x = k => Math.round(r[k] * servings);
  return { slot, recipe_id: r.id, title: r.title, servings, kcal: x('kcal'), p: x('p'), c: x('c'), f: x('f') };
}

const total = (list, k) => list.reduce((s, m) => s + (Number(m[k]) || 0), 0);

// Tries many breakfast/lunch/snack/dinner combinations per day and keeps the one closest to target,
// favouring variety, your own recipes, and recipes suited to that day type.
function planWeek(recipes, types, targets, seed) {
  const ok = recipes.filter(r => r.vegetarian !== false && r.kcal > 0);
  if (!ok.length) return null;
  const rand = rng(seed), used = {}, pick = a => a[Math.floor(rand() * a.length)];
  const pool = {};
  for (const s of SLOTS) {
    pool[s] = ok.filter(r => (r.slots || []).includes(s));
    if (!pool[s].length) pool[s] = ok;
  }
  return DAYS.map(day => {
    const type = types[day], t = aimFor(type, targets[type]);
    let best = null, low = Infinity;
    for (let i = 0; i < 6000; i++) {
      const rs = SLOTS.map(s => pool[s][Math.floor(rand() * pool[s].length)]);
      if (rs[1] === rs[3] && new Set([...pool.lunch, ...pool.dinner]).size > 1) continue;
      const meals = rs.map((r, j) => scaled(r, pick([1, 1, 1.25, 1.5]), SLOTS[j]));
      const off = k => Math.abs(total(meals, k) - t[k]) / Math.max(1, t[k]);
      let cost = off('kcal') * 10 + off('p') * 6 + off('c') * 6 + off('f') * 3;
      rs.forEach((r, j) => {
        cost += (used[r.id] || 0) * 0.16 + (meals[j].servings - 1) * 0.05;
        if (r.platform !== 'starter') cost -= 0.3;
        if (r.best_day === type) cost -= 0.05;
      });
      if (cost < low) { low = cost; best = meals; }
    }
    best.forEach(m => { used[m.recipe_id] = (used[m.recipe_id] || 0) + 1; });
    return { day, type, meals: best };
  });
}

const slug = s => {
  const a = String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  if (a) return a;
  let h = 7;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return 'x' + h;
};

// "Onions" and "onion" are one line on the list.
const single = s => String(s).toLowerCase().trim().replace(/ies\b/g, 'y').replace(/oes\b/g, 'o').replace(/([^s\W])s\b/g, '$1');

function groceries(plan, recipes) {
  const by = Object.fromEntries(recipes.map(r => [r.id, r])), out = {};
  for (const d of plan) for (const m of d.meals || []) {
    const r = by[m.recipe_id];
    if (!r) continue;
    const share = (m.servings || 1) / (r.servings || 1);
    for (const g of r.ingredients || []) {
      const unit = g.unit || '', id = slug(single(g.item) + (unit ? ' ' + unit : ''));
      const e = out[id] || (out[id] = { id, item: g.item, unit, qty: 0, aisle: g.aisle, loose: false });
      if (g.qty > 0) e.qty += g.qty * share; else e.loose = true;
    }
  }
  return Object.values(out).sort((a, b) => a.item.localeCompare(b.item));
}
