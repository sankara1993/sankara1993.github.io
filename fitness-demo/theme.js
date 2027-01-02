'use strict';
// Light and dark mode. Runs in <head> so the page never flashes the wrong one.
// Order: your last choice in this browser, then the host page's theme, then the device's.
(() => {
  const root = document.documentElement, KEY = 'mode', dark = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  let choice = read();
  const mode = () => (choice === 'light' || choice === 'dark' ? choice : root.dataset.theme || (dark.matches ? 'dark' : 'light'));
  const apply = () => { root.dataset.mode = mode(); document.querySelectorAll('[data-mode-switch]').forEach(s => s.setAttribute('aria-checked', mode() === 'dark')); };
  const flip = () => { choice = mode() === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(KEY, choice); } catch { /* still switches for this visit */ } apply(); };
  apply();
  dark.addEventListener('change', apply);
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  addEventListener('storage', e => { if (e.key === KEY) { choice = read(); apply(); } });
  // Delegated, because the phone app draws its switch after the page has loaded.
  document.addEventListener('click', e => { if (e.target.closest('[data-mode-switch]')) flip(); });
  document.addEventListener('DOMContentLoaded', apply);
})();
