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

function aboutPanel(): HTMLElement {
  return h('div', { class: 'section sys-about' },
    h('h3', { class: 'section-title', text: 'About FormBench' }),
    h('p', { class: 'sys-note', text: 'Your test sessions, notes, pictures, reports and votes stay on this computer. FormBench sends a benchmark only when you press Submit on the screen that shows every row, note and picture that goes, or when you drop a saved file on formai.tools/benchmarks/ yourself. No agent can send one for you.' }),
    h('p', { class: 'sys-note', text: 'A submitted benchmark shows on the page straight away as awaiting review. Its notes, pictures and GitHub name stay hidden until nodemode-ai or gbarnai has reviewed it, and only that review gives the Verified badge.' }),
    h('p', { class: 'sys-note', text: 'FormBench is licensed under the Apache License 2.0. The software it ships with keeps its own licences, listed here in full.' }),
    noticesSection());
}

contribute('settings.panels', { id: 'about', label: 'About', order: 90, icon: 'info', render: aboutPanel });
