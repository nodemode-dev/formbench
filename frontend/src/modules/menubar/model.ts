export interface Entry {
  id: string;
  label: string;
  keys?: string;
}

export type Line = Entry | '-';

export interface MenuDef {
  label: string;
  items: Line[];
}

export type Kind = 'windows' | 'linux';

export function menusFor(kind: Kind): MenuDef[] {
  const linux = kind === 'linux';
  const prefs: Entry = { id: 'prefs', label: '&Preferences...', keys: 'Mod+,' };
  return [
    {
      label: '&File',
      items: [
        { id: 'report-new', label: '&New Report...', keys: 'Mod+N' },
        { id: 'test', label: 'Start a &Test Session' },
        ...(linux ? [] : ['-' as const, prefs]),
      ],
    },
    {
      label: '&Edit',
      items: [
        { id: 'undo', label: '&Undo', keys: 'Mod+Z' },
        { id: 'redo', label: '&Redo', keys: linux ? 'Mod+Shift+Z' : 'Mod+Y' },
        '-',
        { id: 'cut', label: 'Cu&t', keys: 'Mod+X' },
        { id: 'copy', label: '&Copy', keys: 'Mod+C' },
        { id: 'paste', label: '&Paste', keys: 'Mod+V' },
        '-',
        { id: 'select-all', label: 'Select &All', keys: 'Mod+A' },
        '-',
        { id: 'find', label: '&Find...', keys: 'Mod+F' },
        ...(linux ? ['-' as const, { ...prefs, label: 'Pr&eferences...' }] : []),
      ],
    },
    {
      label: '&View',
      items: [
        { id: 'go-home', label: '&Home', keys: 'Mod+1' },
        { id: 'go-board', label: '&Board', keys: 'Mod+2' },
        { id: 'go-rankings', label: '&Rankings', keys: 'Mod+3' },
        { id: 'go-compare', label: '&Compare', keys: 'Mod+4' },
        { id: 'go-stage', label: '&Stage', keys: 'Mod+5' },
        '-',
        { id: 'sidebar', label: 'Toggle Side&bar', keys: 'Mod+B' },
        { id: 'agent-dock', label: 'Toggle &Agent Dock', keys: 'Mod+J' },
        { id: 'agent-claude', label: 'Claude Co&de' },
        { id: 'agent-chat', label: 'Chat &with Claude' },
        { id: 'agent-shell', label: 'New &Terminal' },
        '-',
        { id: 'theme-next', label: '&Next Theme' },
        { id: 'theme-prev', label: 'Pre&vious Theme' },
        { id: 'theme-mode', label: '&Light or Dark', keys: 'Mod+Shift+L' },
        { id: 'theme-choose', label: 'Ch&oose Theme...' },
        '-',
        { id: 'fullscreen', label: '&Full Screen', keys: 'F11' },
      ],
    },
    {
      label: '&Data',
      items: [
        { id: 'release-refresh', label: '&Refresh Release', keys: 'Mod+Shift+R' },
        { id: 'benchmarks', label: 'Open &Benchmarks on formai.tools' },
        '-',
        { id: 'maintain', label: '&Propose Change in Maintain', keys: 'Mod+Shift+M' },
      ],
    },
    {
      label: '&Help',
      items: [
        { id: 'scoring', label: 'How &Scoring Works', keys: 'F1' },
        { id: 'report-new', label: '&Report a Problem...' },
        { id: 'github', label: 'FormBench on &GitHub' },
        '-',
        { id: 'about', label: '&About FormBench' },
      ],
    },
  ];
}

export function mnemonic(label: string): string {
  const at = label.indexOf('&');
  return at >= 0 ? label.charAt(at + 1).toLowerCase() : '';
}

export function keysLabel(keys: string, kind: Kind): string {
  const parts = keys.split('+');
  const key = parts.pop() ?? '';
  const held = new Set(parts);
  const order: [string, string][] = kind === 'linux' ? [['Shift', 'Shift'], ['Mod', 'Ctrl'], ['Alt', 'Alt']] : [['Mod', 'Ctrl'], ['Shift', 'Shift'], ['Alt', 'Alt']];
  return [...order.filter(([part]) => held.has(part)).map(([, word]) => word), key].join('+');
}

const PUNCT: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=' };

export function comboOf(e: KeyboardEvent): string {
  let key = '';
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F[0-9]{1,2}$/.test(e.code)) key = e.code;
  else key = PUNCT[e.code] ?? '';
  if (!key) return '';
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Mod');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  if (e.metaKey) parts.push('Meta');
  parts.push(key);
  return parts.join('+');
}

export function normal(keys: string): string {
  const parts = keys.split('+');
  const key = parts.pop() ?? '';
  return [...['Mod', 'Shift', 'Alt', 'Meta'].filter((p) => parts.includes(p)), key].join('+');
}
