// Runs before the stylesheet paints: apply the last theme so the window
// doesn't flash the wrong colours while the data loads.
try {
  const theme = localStorage.getItem('cadence-theme') || 'dracula';
  document.documentElement.dataset.theme = theme;
} catch { /* storage unavailable */ }
