type Shell = Window & { __TAURI_INTERNALS__?: { invoke: (command: string) => Promise<unknown> } };

const HIDDEN_WAIT = 400;

export function revealWindow(): void {
  const shell = (window as Shell).__TAURI_INTERNALS__;
  if (!shell || window.top !== window) return;
  let told = false;
  const tell = (): void => {
    if (told) return;
    told = true;
    void shell.invoke('app_ready').catch(() => undefined);
  };
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(tell)));
  window.setTimeout(tell, HIDDEN_WAIT);
}
