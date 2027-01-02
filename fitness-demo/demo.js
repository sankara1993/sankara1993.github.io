'use strict';
// Demo runtime: a fixed start time, an in-memory database, canned AI replies and the credit bar.
// Loaded first, so every other script sees the demo clock.
(() => {
  /* ---------- clock: "now" starts at the same moment on every load, then ticks ---------- */
  const Real = Date, START = new Real(2027, 2, 10, 16, 40).getTime(), loaded = Real.now();
  const now = () => START + (Real.now() - loaded);
  function DemoDate(...args) {
    if (!new.target) return new Real(now()).toString();
    return Reflect.construct(Real, args.length ? args : [now()], new.target);
  }
  DemoDate.prototype = Real.prototype;
  DemoDate.now = now;
  DemoDate.parse = Real.parse;
  DemoDate.UTC = Real.UTC;
  window.Date = DemoDate;

  /* ---------- in-memory database, reset on reload ---------- */
  const copy = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const store = new Map(), listeners = new Set(), meta = { fromCache: false };
  let serial = 0;
  const snapDoc = path => {
    const data = copy(store.get(path));
    return { id: path.split('/').pop(), exists: data !== undefined, data: () => copy(data), metadata: meta };
  };
  const snapList = (name, filter) => {
    const paths = [...store.keys()].filter(k => k.startsWith(name + '/')).sort();
    const docs = paths.map(snapDoc).filter(d => !filter || d.data()[filter.field] >= filter.value);
    return { docs, metadata: meta };
  };
  function listen(path, read, next) {
    const entry = { path, run: () => next(read()) };
    listeners.add(entry);
    setTimeout(() => { if (listeners.has(entry)) entry.run(); }, 0);
    return () => listeners.delete(entry);
  }
  function changed(path) {
    const parent = path.split('/')[0];
    setTimeout(() => listeners.forEach(l => { if (l.path === path || l.path === parent) l.run(); }), 0);
  }
  function write(path, data) {
    if (data === undefined) store.delete(path); else store.set(path, copy(data));
    changed(path);
    return Promise.resolve();
  }
  const docRef = path => ({
    id: path.split('/').pop(),
    set: data => write(path, data),
    update: patch => write(path, { ...store.get(path), ...patch }),
    delete: () => write(path),
    onSnapshot: next => listen(path, () => snapDoc(path), next)
  });
  const query = (name, filter) => ({
    onSnapshot: next => listen(name, () => snapList(name, filter), next)
  });
  const db = {
    doc: docRef,
    collection: name => ({
      ...query(name),
      doc: id => docRef(`${name}/${id || 'demo-' + (++serial).toString(36).padStart(6, '0')}`),
      where: (field, op, value) => {
        if (op !== '>=') throw new Error('The demo database only supports >=');
        return query(name, { field, value });
      }
    })
  };

  /* ---------- canned AI ---------- */
  const FOODS = [
    [/egg/i, { kcal: 220, p: 18, c: 2, f: 15, art: 'eggs' }],
    [/chicken|turkey|fish|salmon/i, { kcal: 520, p: 45, c: 40, f: 18, art: 'bowl' }],
    [/oat|yogurt|granola/i, { kcal: 380, p: 28, c: 48, f: 9, art: 'oats' }],
    [/shake|smoothie|latte|coffee/i, { kcal: 240, p: 22, c: 28, f: 5, art: 'shake' }],
    [/salad|greens/i, { kcal: 340, p: 20, c: 22, f: 19, art: 'salad' }],
    [/rice|pasta|bowl|curry/i, { kcal: 640, p: 32, c: 82, f: 18, art: 'rice' }]
  ];
  function mealReply(prompt) {
    const text = (/<entry>([\s\S]*?)<\/entry>/.exec(prompt)?.[1] || 'Meal').trim();
    const water = /^\s*(a )?(glass|bottle)? ?(of )?water\b/i.test(text);
    const hit = FOODS.find(([re]) => re.test(text))?.[1] || { kcal: 450, p: 25, c: 50, f: 16, art: 'curry' };
    const body = water ? { kcal: 0, p: 0, c: 0, f: 0, water_ml: 250, art: 'shake' } : { ...hit, water_ml: 0 };
    return { is_food: true, description: text.slice(0, 60), ...body, assumed: 'sample numbers, this demo does not analyse food' };
  }
  const REPLIES = [
    [/nutritionist|the Nutrition coach/i, 'Demo reply: dinner is still open. A rice bowl with a palm or two of protein and some vegetables fits what is left. Add a glass of water with it.'],
    [/Physio/i, 'Demo reply: the check-in shows nothing flagged. Train as planned, start with an easy warm-up and stop if anything hurts.'],
    [/coach|team/i, 'Demo reply: do the planned session. Start easier than you want to, keep two or three good reps in reserve, then eat and get to bed on time.']
  ];
  const reply = prompt => REPLIES.find(([re]) => re.test(prompt.slice(0, 200)))?.[1] || 'Demo reply: this page uses canned answers, so nothing was sent anywhere.';
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  async function sample(prompt, options = {}) {
    await wait(350);
    const text = reply(String(prompt));
    options.onText?.({ text });
    return { text };
  }
  sample.json = async prompt => { await wait(350); return mealReply(String(prompt)); };
  sample.limits = async () => ({ images: false });

  let seeded = false;
  function seed() {
    if (seeded) return;
    seeded = true;
    for (const [path, data] of Object.entries(window.DemoData.build(new Date()))) store.set(path, data);
  }
  const CAPABILITIES = { db: () => { seed(); return db; }, sample: () => sample };
  window.claude = { use: async name => CAPABILITIES[name]?.() ?? null };

  /* ---------- credit and demo label ---------- */
  const NOTE = 'All numbers are invented. The clock starts at Wed, Mar 10, 2027, 4:40 pm on each load, so they never go stale. Changes reset when you reload.';
  function credit({ name, url, text }) {
    const box = document.createElement('span'), link = document.createElement('a');
    link.textContent = name;
    if (/^https:\/\//.test(url)) Object.assign(link, { href: url, target: '_blank', rel: 'noopener' });
    box.append(text + ' ', link);
    return box;
  }
  function bar() {
    const box = document.createElement('aside'), label = document.createElement('strong');
    box.id = 'demo-bar';
    box.setAttribute('aria-label', 'About this demo');
    label.textContent = 'Demo · sample data';
    label.title = NOTE;
    box.append(label, ...window.DEMO_CREDITS.map(credit));
    document.body.prepend(box);
  }
  document.addEventListener('DOMContentLoaded', bar);
})();
