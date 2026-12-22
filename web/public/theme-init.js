// Loaded synchronously from <head>, before React mounts.
(function () {
  var storedTheme = localStorage.getItem('explorer.theme');
  var theme;
  if (storedTheme === 'light' || storedTheme === 'dark') {
    theme = storedTheme;
  } else {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);

  var storedDensity = localStorage.getItem('explorer.density');
  var density = (storedDensity === 'compact' || storedDensity === 'comfy' || storedDensity === 'regular')
    ? storedDensity : 'regular';
  document.documentElement.setAttribute('data-density', density);
})();
