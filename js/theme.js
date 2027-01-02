// Shared light/dark theme. Loaded in <head> before the CSS paints so a reload never flashes the wrong theme.
(function () {
  var KEY = 'travel_theme';
  var root = document.documentElement;

  function apply(dark) {
    root.classList.toggle('theme-dark', dark);
    root.classList.toggle('theme-light', !dark);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      if (!meta.dataset.light) meta.dataset.light = meta.content;
      meta.content = dark ? '#121212' : meta.dataset.light;
    }
    var btn = document.getElementById('themeBtn');
    if (btn) btn.setAttribute('aria-pressed', String(dark));
  }
  // Storage can throw in private browsing; the toggle still works for the current page
  function saved() {
    try { return localStorage.getItem(KEY) === 'dark'; } catch (e) { return false; }
  }

  apply(saved());
  document.addEventListener('DOMContentLoaded', function () {
    apply(root.classList.contains('theme-dark'));
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var dark = !root.classList.contains('theme-dark');
      apply(dark);
      try { localStorage.setItem(KEY, dark ? 'dark' : 'light'); } catch (e) {}
    });
  });
  // Another tab, or coming back with the browser's Back button, may hold an older theme
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(saved()); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) apply(saved()); });
})();
