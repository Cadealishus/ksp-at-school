// The bookmark. On the game's launcher it loads the fixes, anywhere else it opens the launcher.
// make.js squeezes this into one line and puts it in index.html and launcher.html.
(() => {
  const game = 'https://ksp.ishotupa.school/ksp/';
  if (!location.href.startsWith(game)) { location.href = game; return; }
  const s = document.createElement('script');
  s.src = 'https://cadealishus.github.io/ksp-at-school/kspweb-fixes.user.js';
  s.onerror = () => alert('The fixes did not load.');
  document.head.append(s);
})();
