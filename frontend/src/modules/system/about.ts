import './system.css';
import { withBase } from '../../app/base';
import { CLIENT_HEADER, publicConfig } from '../../engine/client';
import { h, setText } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { openDialog } from '../../ui/overlay';

function whenOpened(inside: HTMLElement, run: () => void): void {
  queueMicrotask(() => inside.closest('details')?.addEventListener('toggle', (e) => {
    if ((e.currentTarget as HTMLDetailsElement).open) run();
  }));
}

async function noticesText(): Promise<string> {
  const res = await fetch('/api/notices', { credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' } });
  if (!res.ok) throw new Error(`/api/notices answered ${res.status}`);
  return res.text();
}

function noticesSection(): HTMLElement {
  const text = h('pre', { class: 'sys-notices-text', tabindex: '0', text: 'Loading the notices...' });
  let asked = false;
  whenOpened(text, () => {
    if (asked) return;
    asked = true;
    noticesText()
      .then((body) => { text.textContent = body; })
      .catch(() => {
        asked = false;
        text.textContent = 'The notices could not be loaded. THIRD-PARTY-NOTICES.txt beside the app holds the same text.';
      });
  });
  return text;
}

function stageLicence(all: string): string {
  const from = all.indexOf('\nadapted: FormDirector ');
  const begin = all.indexOf('[[ begin file LICENSE ]]\n', from);
  const end = all.indexOf('\n[[ end file LICENSE ]]', begin);
  if (from < 0 || begin < 0 || end < 0) throw new Error('no FormDirector licence in the notices');
  return all.slice(begin + '[[ begin file LICENSE ]]\n'.length, end);
}

function stageSection(): HTMLElement {
  const text = h('pre', { class: 'sys-notices-text', tabindex: '0', text: 'Loading the licence...' });
  let asked = false;
  whenOpened(text, () => {
    if (asked) return;
    asked = true;
    noticesText()
      .then((body) => { text.textContent = stageLicence(body); })
      .catch(() => {
        asked = false;
        text.textContent = 'The licence could not be loaded. It is the first part of THIRD-PARTY-NOTICES.txt beside the app.';
      });
  });
  return h('div', { class: 'sys-stage-licence' },
    h('p', { class: 'sys-note', text: 'One part is not Apache-2.0. The test stage, with the guide that points inside an app, is adapted from FormDirector and keeps FormDirector\'s licence, the NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. It is source-available, not open source. Its full text:' }),
    text);
}

const LINKS: [string, string, string][] = [
  ['https://formai.tools/formbench/', 'FormBench', 'formai.tools/formbench'],
  ['https://formai.tools/benchmarks/', 'Benchmarks', 'The grades and how they are made'],
  ['https://github.com/nodemode-dev/formbench/releases', 'Releases', 'Downloads for macOS, Windows and Linux'],
  ['https://github.com/nodemode-dev/formbench', 'Source code', 'github.com/nodemode-dev/formbench'],
];

function fold(title: string, hint: string, ...inside: (HTMLElement | null)[]): HTMLElement {
  return h('details', { class: 'sys-fold' },
    h('summary', null, icon('chevron-right', 's', 'sys-fold-turn'), h('span', { class: 'sys-fold-title', text: title }), h('span', { class: 'sys-fold-hint', text: hint })),
    h('div', { class: 'sys-fold-body' }, ...inside));
}

export function aboutContent(): HTMLElement {
  const version = h('span', { class: 'sys-version', text: 'FormBench' });
  const env = h('span', { class: 'sys-note', text: '\u00a0' });
  void publicConfig().then((c) => {
    setText(version, `FormBench ${c.version}`);
    setText(env, `${c.env === 'desktop' ? 'Desktop' : c.env} build${c.local ? ', on this computer' : ''}. Copyright 2026 NodeAgentc, Inc.`);
  }).catch(() => undefined);
  const folds = [
    fold('What leaves this computer', 'Only what you submit',
      h('p', { class: 'sys-note', text: 'Your test sessions, notes, pictures, reports and votes stay on this computer. FormBench sends a benchmark only when you press Submit on the screen that shows every row, note and picture that goes, or when you drop a saved file on formai.tools/benchmarks/ yourself. No agent can send one for you.' }),
      h('p', { class: 'sys-note', text: 'A submitted benchmark shows on the page straight away as awaiting review, from "A tester". Your name, notes, pictures and GitHub name stay hidden until nodemode-ai or gbarnai has verified it, and only that review gives the Verified badge.' }),
      h('p', { class: 'sys-note', text: 'Linking GitHub is optional. It asks for no permissions, and only your GitHub name and account number are kept: here, and by formai.tools with the benchmarks you submit.' })),
    fold('Licence', 'Apache License 2.0',
      h('p', { class: 'sys-note' }, 'FormBench is free and open source under the Apache License 2.0, but for the test stage below. ',
        h('a', { class: 'link-btn', href: 'https://github.com/nodemode-dev/formbench/blob/main/LICENSE', target: '_blank', rel: 'noopener', text: 'Read the licence' }))),
    fold('The test stage\u2019s licence', 'NodeAgentc Revenue-Limited License 1.0', stageSection()),
    fold('Third-party notices', 'The software FormBench ships with', noticesSection()),
  ];
  for (const one of folds) {
    one.addEventListener('toggle', () => {
      if ((one as HTMLDetailsElement).open) for (const other of folds) if (other !== one) (other as HTMLDetailsElement).open = false;
    });
  }
  return h('div', { class: 'sys-about' },
    h('div', { class: 'sys-about-head' }, h('img', { class: 'sys-about-mark', src: withBase('/favicon.png'), alt: '', width: '48', height: '48' }),
      h('div', null, version, env)),
    h('div', { class: 'sys-about-links' }, ...LINKS.map(([href, label, hint]) => h('a', { class: 'sys-about-link', href, target: '_blank', rel: 'noopener' },
      icon('external', 's'), h('span', null, h('b', { text: label }), h('span', { class: 'sys-fold-hint', text: hint }))))),
    h('div', { class: 'sys-folds' }, ...folds));
}

export function openAbout(): void {
  openDialog({ title: 'About FormBench', body: aboutContent(), wide: true });
}
