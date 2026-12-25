import { cmd } from '../../engine/client';
import type { ReleaseStatusDTO } from '../../engine/types';
import { busy, h, setAttr, setText } from '../../ui/dom';
import { shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/overlay';
import { onRelease, releaseLoaded, releaseStatus } from './store';

const SOURCE_LABEL: Record<string, string> = { bundled: 'Bundled', cache: 'Cache', download: 'Download' };

let last: ReleaseStatusDTO | null = null;
let asked: Promise<void> | null = null;

onRelease((s) => {
  last = s;
});

export function releaseBadge(): HTMLElement {
  const version = h('span', { class: 'fb-rel-version', text: '\u00a0' });
  const source = h('span', { class: 'fb-rel-source pill', text: '\u00a0' });
  const button = h('button', { class: 'btn btn-small btn-ghost fb-rel-refresh', type: 'button', 'data-min-role': 'maintainer', 'aria-label': 'Refresh: check formai.tools for newer parity data and newer app versions' }, icon('refresh', 's'), h('span', { text: 'Refresh' }));
  const el = h('div', { class: 'fb-rel', role: 'group', 'aria-label': 'Parity data release' },
    h('span', { class: 'fb-rel-label', text: 'Data' }), version, source, button);
  const set = (s: ReleaseStatusDTO) => {
    setText(version, `v${s.version}`);
    setText(source, SOURCE_LABEL[s.source] ?? s.source);
    setAttr(source, 'data-source', s.source);
    const newer = s.newest && s.newest.version !== s.version ? ` A newer release, v${s.newest.version}, was seen ${shortDate(s.newest.checked_at)}.` : '';
    setAttr(el, 'title', `formai-parity v${s.version}, released ${shortDate(s.released)}, methodology ${s.methodology_version}. ${s.counts.comparisons} comparisons, ${s.counts.rows} rows.${newer}`);
    setAttr(el, 'data-newer', newer ? '' : null);
  };
  if (last) set(last);
  else {
    asked ??= releaseStatus().then((s) => {
      if (!last) noteRelease(s);
    }).catch(() => undefined);
  }
  onRelease(set);
  button.addEventListener('click', () => {
    const before = last?.version;
    void busy(button, () => cmd<ReleaseStatusDTO>('parity.release.refresh'))
      .then((s) => {
        last = s;
        releaseLoaded(s);
        if (s.error) toast(`Kept v${s.version}: ${s.error}`, 'fault');
        else if (s.versions_error) toast(`v${s.version} is the newest data. The current app versions could not be read: ${s.versions_error}`, 'fault');
        else toast(before && before !== s.version ? `Loaded parity data v${s.version}` : `v${s.version} is the newest data. App versions checked too.`, 'ok');
      })
      .catch((err: Error) => toast(err.message || 'Could not refresh the parity data', 'fault'));
  });
  return el;
}

export function noteRelease(s: ReleaseStatusDTO): void {
  last = s;
  releaseLoaded(s);
}
