const NS = 'http://www.w3.org/2000/svg';
const W = 100;
const H = 40;
const PAD = 3;

export interface Spark {
  el: HTMLElement;
  set: (values: number[]) => void;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function curve(pts: [number, number][]): string {
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = Math.min(H, Math.max(0, p1[1] + (p2[1] - p0[1]) / 6));
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = Math.min(H, Math.max(0, p2[1] - (p3[1] - p1[1]) / 6));
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}

export function spark(label: string): Spark {
  const area = svg('path', { class: 'hm-spark-area', d: '' });
  const line = svg('path', { class: 'hm-spark-line', d: '', 'vector-effect': 'non-scaling-stroke' });
  const base = svg('line', { class: 'hm-spark-base', x1: '0', x2: String(W), y1: String(H - 0.5), y2: String(H - 0.5), 'vector-effect': 'non-scaling-stroke' });
  const box = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  box.append(area, base, line);
  const dot = document.createElement('i');
  dot.className = 'hm-spark-dot';
  dot.hidden = true;
  const el = document.createElement('div');
  el.className = 'hm-spark';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  el.append(box, dot);
  let last = '';
  return {
    el,
    set(values) {
      const key = values.join(',');
      if (key === last) return;
      last = key;
      if (!values.length) {
        line.setAttribute('d', '');
        area.setAttribute('d', '');
        dot.hidden = true;
        return;
      }
      const series = values.length === 1 ? [values[0], values[0]] : values;
      const max = Math.max(...series);
      const min = Math.min(0, ...series);
      const span = max - min || 1;
      const step = W / (series.length - 1);
      const pts = series.map((v, i): [number, number] => [i * step, PAD + (H - PAD * 2) * (1 - (v - min) / span)]);
      const d = curve(pts);
      line.setAttribute('d', d);
      area.setAttribute('d', `${d} L${W},${H} L0,${H} Z`);
      const end = pts[pts.length - 1];
      dot.style.insetBlockStart = `${((end[1] / H) * 100).toFixed(2)}%`;
      dot.hidden = false;
    },
  };
}
