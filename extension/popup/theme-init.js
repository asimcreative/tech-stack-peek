// Applies a saved theme before first paint. Without a saved choice the
// stylesheet follows the operating system's light/dark preference.
(function () {
  try {
    var saved = localStorage.getItem('tsp-theme');
    if (saved === 'light' || saved === 'dark') document.documentElement.setAttribute('data-theme', saved);
  } catch (e) {
    /* storage unavailable: fall back to the system theme */
  }
})();
