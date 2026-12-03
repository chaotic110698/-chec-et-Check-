// Classic (blocking) script: applies the saved theme before first paint to avoid a flash.
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('chessLearn.v1') || '{}');
    if (s.theme === 'light' || s.theme === 'dark') document.documentElement.dataset.theme = s.theme;
  } catch (e) { /* ignore */ }
})();
