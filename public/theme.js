// Applies the saved theme before the first paint, so the page does not flash the other one.
// It is a separate blocking script because the Content-Security-Policy forbids inline scripts.
try {
  const theme = localStorage.getItem('rifanolo:theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Storage unavailable: follow the system theme.
}
