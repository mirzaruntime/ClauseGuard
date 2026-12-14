(() => {
  try {
    const stored = localStorage.getItem('clauseguard-theme');
    const valid = stored === 'light' || stored === 'dark' || stored === 'system';
    const preference = valid ? stored : 'system';
    const isDark = preference === 'dark' || (
      preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches
    );
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  } catch {
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.style.colorScheme = 'light';
  }
})();
