const KEY = 'formbench-stage-theme';
export const STAGE_THEME_EVENT = 'fb:stage-theme';

export function framesFollowTheme(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setFramesFollowTheme(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    return;
  }
  window.dispatchEvent(new CustomEvent(STAGE_THEME_EVENT));
}
