// Applied before the page draws, so the saved theme never flashes. Dark is the default.
try { document.documentElement.dataset.theme = localStorage.getItem('wiki-dash-theme') === 'light' ? 'light' : 'dark'; } catch { /* storage off */ }
