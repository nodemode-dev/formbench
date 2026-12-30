import './system.css';
import { contribute } from '../../app/registry';
import { CLIENT_HEADER } from '../../engine/client';
import { h } from '../../ui/dom';

async function noticesText(): Promise<string> {
  const res = await fetch('/api/notices', { credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' } });
  if (!res.ok) throw new Error(`/api/notices answered ${res.status}`);
  return res.text();
}

function noticesSection(): HTMLElement {
  const text = h('pre', { class: 'sys-notices-text', tabindex: '0', text: 'Loading the notices...' });
  const section = h('details', { class: 'sys-notices' }, h('summary', { text: 'Third-party notices' }), text);
  let asked = false;
  section.addEventListener('toggle', () => {
    if (!section.open || asked) return;
    asked = true;
    noticesText()
      .then((body) => { text.textContent = body; })
      .catch(() => {
        asked = false;
        text.textContent = 'The notices could not be loaded. THIRD-PARTY-NOTICES.txt beside the app holds the same text.';
      });
  });
  return section;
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
  const section = h('details', { class: 'sys-notices' }, h('summary', { text: 'NodeAgentc Revenue-Limited License 1.0' }), text);
  let asked = false;
  section.addEventListener('toggle', () => {
    if (!section.open || asked) return;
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
    section);
}

function aboutPanel(): HTMLElement {
  return h('div', { class: 'section sys-about' },
    h('h3', { class: 'section-title', text: 'About FormBench' }),
    h('p', { class: 'sys-note', text: 'Your test sessions, notes, pictures, reports and votes stay on this computer. FormBench sends a benchmark only when you press Submit on the screen that shows every row, note and picture that goes, or when you drop a saved file on formai.tools/benchmarks/ yourself. No agent can send one for you.' }),
    h('p', { class: 'sys-note', text: 'A submitted benchmark shows on the page straight away as awaiting review, from "A tester". Your name, notes, pictures and GitHub name stay hidden until nodemode-ai or gbarnai has verified it, and only that review gives the Verified badge.' }),
    h('p', { class: 'sys-note', text: 'FormBench is licensed under the Apache License 2.0. The software it ships with keeps its own licences, listed here in full.' }),
    stageSection(),
    noticesSection());
}

contribute('settings.panels', { id: 'about', label: 'About', order: 90, icon: 'info', render: aboutPanel });
