// 模擬用：切換學生、日夜、小狗泡泡。網址參數 ?kid=milo &time=night &bubble &debug 用來截圖。
(() => {
  const q = new URLSearchParams(location.search);
  const body = document.body;
  const KIDS = {
    enisa: { exam: '國一下・第二次段考', avg: '83.6', stamp: 'stable', verdict: '穩定發揮', count: 5,
      cork: ['ms-rank-up', 'ms-semester', 'ms-avg-high'] },
    milo: { exam: '國一下・第一次段考', avg: '78.5', stamp: 'progress', verdict: '進步中', count: 4,
      cork: ['ms-streak', 'ms-semester', 'ms-subject-high'] },
  };
  const setKid = (id) => {
    body.classList.toggle('is-milo', id === 'milo');
    const k = KIDS[id];
    const $ = (n) => document.querySelector(`[data-k="${n}"]`);
    if (!$('exam')) return;
    $('exam').textContent = k.exam;
    $('avg').textContent = k.avg;
    $('stamp').src = `../assets/journal/stamp-${k.stamp}.webp`;
    $('verdict').textContent = k.verdict;
    $('progress').querySelector('b').textContent = k.count;
    $('cork').querySelectorAll('img').forEach((img, i) => { img.src = `../assets/journal/${k.cork[i]}.webp`; });
    document.querySelectorAll('[data-kid]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kid === id)));
  };
  if (q.get('kid') === 'milo') setKid('milo');
  if (['evening', 'night'].includes(q.get('time'))) body.dataset.time = q.get('time');
  if (q.has('debug')) body.classList.add('debug');
  if (q.has('notch')) document.documentElement.classList.add('sim-notch');
  const bubble = document.getElementById('bubble');
  if (bubble && q.has('bubble')) bubble.hidden = false;

  document.querySelectorAll('[data-kid]').forEach((b) => b.addEventListener('click', () => setKid(b.dataset.kid)));
  document.getElementById('lampBtn')?.addEventListener('click', () => {
    body.dataset.time = body.dataset.time === 'night' ? 'day' : 'night';
  });
  document.getElementById('puppyBtn')?.addEventListener('click', () => { bubble.hidden = !bubble.hidden; });

  // 方格紙折線圖（假資料，18 個記錄點）
  const DATA = { avg: [80.8, 83.0, 82.1, 84.4, 83.6], math: [78, 85, 81, 88, 86] };
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  document.querySelectorAll('svg[data-chart]').forEach((svg) => {
    const vals = DATA[svg.dataset.chart];
    const lo = 70, hi = 95;
    const X = (i) => 46 + i * 33, Y = (v) => 168 - ((v - lo) / (hi - lo)) * 140;
    for (let g = 0; g < 3; g++) {
      if (g % 2 === 0) svg.append(el('rect', { class: 'slot', x: X(g * 6) - 16, y: 20, width: 33 * 6, height: 150 }));
      svg.append(el('text', { x: X(g * 6) + 82, y: 212, 'text-anchor': 'middle' }, ['國一', '國二', '國三'][g]));
    }
    for (const v of [70, 80, 90]) {
      svg.append(el('line', { class: 'ax', x1: 30, x2: 628, y1: Y(v), y2: Y(v), 'stroke-dasharray': '3 4' }));
      svg.append(el('text', { x: 24, y: Y(v) + 4, 'text-anchor': 'end' }, v));
    }
    for (let i = 0; i < 18; i++) {
      svg.append(el('text', { x: X(i), y: 190, 'text-anchor': 'middle' }, `${i % 6 < 3 ? '上' : '下'}${(i % 3) + 1}`));
    }
    svg.append(el('polyline', { class: 'line', points: vals.map((v, i) => `${X(i)},${Y(v)}`).join(' ') }));
    vals.forEach((v, i) => {
      svg.append(el('circle', { class: `dot${i === vals.length - 1 ? ' dot--last' : ''}`, cx: X(i), cy: Y(v), r: 5 }));
      svg.append(el('text', { class: 'val', x: X(i), y: Y(v) - 11, 'text-anchor': 'middle' }, v));
    });
  });
})();
