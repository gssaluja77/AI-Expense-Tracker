/**
 * Runs in <head>: the browser may offer the install before React has loaded,
 * and it only does so once per page.
 */
export const installPromptScript = `
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__installPrompt = e;
  window.dispatchEvent(new Event('trackflow-install'));
});
`;
