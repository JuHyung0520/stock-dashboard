/* 효과(fx)의 동작 — 겉모습은 fx.css, 고르기는 nav.js
 *
 * 페이지 코드를 건드리지 않는다. 각 페이지는 5초마다 innerHTML 로 표를 통째로 다시 그리므로,
 * 여기서는 '다시 그려진 결과'를 지켜보다가 덧칠만 한다. 덧칠이 실패해도 시세 화면은 그대로다.
 * 원래 글자(textContent)는 절대 바꾸지 않는다 — 화면의 숫자는 언제나 진짜 값이어야 한다. */
(() => {
  const root = document.documentElement;
  const fx = () => root.dataset.fx || 'default';
  const all = (sel, el = document) => [...el.querySelectorAll(sel)];
  const numOf = (t) => { const n = parseFloat(String(t).replace(/−/g, '-').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : null; };

  /* ── 생동감: 바뀐 값 찾기 ── */
  const WATCH = [
    { row: '#quotesBody tr[data-id]', val: 'td:nth-child(2) strong', key: (r) => r.dataset.id },
    { row: '#cardGrid .scard',        val: '.c-price',               key: (r) => `c:${r.dataset.id}` },
    { row: '#indexStrip .index-card', val: '.idx-value',             key: (r) => `i:${r.dataset.id}` },
    { row: '#heroValue', val: null, key: () => `h:${document.querySelector('#heroName, #heroTitle')?.textContent || ''}` },
  ];
  const last = new Map();
  function tick() {
    for (const w of WATCH) for (const row of all(w.row)) {
      const el = w.val ? row.querySelector(w.val) : row;
      if (!el || el.querySelector('.skel')) continue;
      const k = w.key(row), now = el.textContent, before = last.get(k);
      last.set(k, now);
      if (before === undefined || before === now || fx() !== 'live') continue;
      const a = numOf(before), b = numOf(now);
      if (a == null || b == null || a === b) continue;
      const dir = b > a ? 'fx-rise' : 'fx-fall';
      (w.val === 'td:nth-child(2) strong' ? el.parentElement : el).classList.add('fx-flash', dir);
      markDigits(el, before, now, dir);
    }
  }
  // 앞에서부터 같은 자리는 두고, 달라진 자리부터 끝까지만 감싼다 (180,3|00 → 180,5|00)
  function markDigits(el, before, now, dir) {
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.data)) || [...(el.firstElementChild?.childNodes || [])].find((n) => n.nodeType === 3);
    if (!node) return;
    const t = node.data;
    let i = 0;
    if (before.length === now.length) while (i < t.length && t[i] === before[i]) i++;
    if (i >= t.length) return;
    const s = document.createElement('span');
    s.className = `fx-tick ${dir}`; s.textContent = t.slice(i);
    node.data = t.slice(0, i); node.after(s);
  }

  /* ── 생동감: 미끄러지는 탭 표시 · 표시등 · 선 그리기 ── */
  function pills() {
    for (const g of all('.tabs, .view-toggle')) {
      const act = g.querySelector(':scope > .active');
      let p = g.querySelector(':scope > .fx-pill');
      if (fx() !== 'live' || !act || !act.offsetWidth) { g.classList.remove('fx-piled'); p?.remove(); continue; }
      const fresh = !p;
      if (fresh) { p = document.createElement('i'); p.className = 'fx-pill'; p.setAttribute('aria-hidden', 'true'); p.style.transition = 'none'; g.append(p); g.classList.add('fx-piled'); }
      p.style.width = `${act.offsetWidth}px`; p.style.height = `${act.offsetHeight}px`;
      p.style.transform = `translate(${act.offsetLeft}px, ${act.offsetTop}px)`;
      if (fresh) { p.getBoundingClientRect(); p.style.transition = ''; }   // 처음엔 날아오지 않고 제자리에서
    }
  }
  let drawUntil = Date.now() + 6000;      // 페이지를 연 직후와 탭을 누른 직후에만 그린다
  function draws() {
    for (const svg of all('.chart-box svg:not([data-seen])')) {
      svg.dataset.seen = '1';
      if (fx() !== 'live' || Date.now() > drawUntil) continue;
      svg.classList.add('fx-draw');
      setTimeout(() => svg.classList.remove('fx-draw'), 1200);
    }
  }

  /* ── 그래프: 한 달 흐름 · 등락률 농도 · 상승/하락 비율 ── */
  const sparks = new Map();
  let sparkAt = 0, sparkBusy = false;
  const rowId = (r) => r.dataset.id;
  async function loadSparks() {
    const ids = [...new Set(all('#quotesBody tr[data-id], #indexStrip .index-card[data-id]').map(rowId))];
    const need = Date.now() - sparkAt > 600000 ? ids : ids.filter((i) => !sparks.has(i));
    if (!need.length || sparkBusy) return;
    sparkBusy = true;
    try {
      const { sparks: got } = await api(`/api/sparks?ids=${need.map(encodeURIComponent).join(',')}`);
      for (const i of need) sparks.set(i, got[i] || null);      // 없는 것도 기억해 5초마다 다시 묻지 않는다
      if (need === ids) sparkAt = Date.now();
    } catch (e) { console.warn('sparks', e); for (const i of need) if (!sparks.has(i)) sparks.set(i, null); }
    finally { sparkBusy = false; }
    glance();
  }
  function sparkSvg(vals, dir, w, h) {
    const lo = Math.min(...vals), hi = Math.max(...vals), P = 3;
    const x = (i) => P + (i / (vals.length - 1)) * (w - P * 2), y = (v) => P + (1 - (v - lo) / (hi - lo || 1)) * (h - P * 2);
    const pct = Pure.pct((vals[vals.length - 1] / vals[0] - 1) * 100, 1);
    const f = (v) => v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
    const label = `최근 한 달 ${pct} · 최고 ${f(hi)} · 최저 ${f(lo)}`;
    return `<svg class="fx-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}"><title>${label}</title>`
      + `<polyline points="${vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`
      + `<circle class="${dir}" cx="${x(vals.length - 1).toFixed(1)}" cy="${y(vals[vals.length - 1]).toFixed(1)}" r="3"/></svg>`;
  }
  const dirOf = (el) => (el?.classList.contains('up') ? 'up' : el?.classList.contains('down') ? 'down' : 'flat');
  function glance() {
    if (fx() !== 'glance') return;
    const rows = all('#quotesBody tr[data-id]'), n = { up: 0, flat: 0, down: 0 };
    for (const r of rows) {
      const cell = r.querySelector('td:nth-child(4)'), dir = dirOf(cell);
      if (cell && r.cells.length === 6) n[dir]++;
      const s = sparks.get(r.dataset.id), name = r.querySelector('.q-name');
      if (s && name && !name.querySelector('.fx-spark')) name.insertAdjacentHTML('beforeend', sparkSvg(s, dir, 92, 20));
      if (cell && dir !== 'flat' && !cell.querySelector('.fx-heat')) {
        const v = Math.min(Math.abs(numOf(cell.textContent) || 0) / 5, 1);
        const t = cell.textContent; cell.textContent = '';
        const h = document.createElement('span');
        h.className = `fx-heat ${dir}`; h.style.setProperty('--fx-v', (0.2 + v * 0.8).toFixed(2)); h.textContent = t; cell.append(h);
      }
    }
    for (const c of all('#indexStrip .index-card[data-id]')) {
      const s = sparks.get(c.dataset.id);
      if (s && !c.querySelector('.fx-spark')) c.insertAdjacentHTML('beforeend', sparkSvg(s, dirOf(c.querySelector('.idx-change')), Math.max(120, c.clientWidth - 24), 24));
    }
    const head = document.querySelector('#watchlistPanel h2');
    if (head && n.up + n.flat + n.down) {
      let b = document.querySelector('#watchlistPanel .fx-breadth');
      if (!b) { b = document.createElement('span'); b.className = 'fx-breadth'; head.after(b); }
      const html = `<span class="bar" aria-hidden="true">${['up', 'flat', 'down'].filter((k) => n[k]).map((k) => `<i class="${k}" style="--n:${n[k]}"></i>`).join('')}</span>`
        + `상승 ${n.up}${n.flat ? ` · 보합 ${n.flat}` : ''} · 하락 ${n.down}`;
      if (b.dataset.k !== html) { b.dataset.k = html; b.innerHTML = html; }
    }
    loadSparks();
  }

  /* ── 깊이감: 시장 방향 빛 · 마우스 따라 밝아지는 테두리 ── */
  let moodAt = 0;
  async function mood() {
    if (fx() !== 'depth') return;
    const card = document.querySelector('#indexStrip .index-card[data-id="KOSPI"] .idx-change');
    if (card) { root.dataset.mood = dirOf(card); return; }
    if (document.querySelector('#indexStrip') || Date.now() - moodAt < 60000) return;
    moodAt = Date.now();
    try {
      const k = (await api('/api/overview')).indices.find((i) => i.id === 'KOSPI');
      if (k) root.dataset.mood = Pure.cls(k.change);
    } catch { /* 빛 색은 없어도 된다 */ }
  }
  addEventListener('pointermove', (e) => {
    if (fx() !== 'depth') return;
    const p = e.target.closest?.('.panel, .fpanel'); if (!p) return;
    const r = p.getBoundingClientRect();
    p.style.setProperty('--mx', `${e.clientX - r.left}px`); p.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  /* ── 묶어서 한 번 ── */
  function run() {
    for (const e of all('.idx-state, .hero-badge, .c-state')) e.classList.toggle('fx-open', e.textContent.trim() === '장중');
    tick(); draws(); pills(); glance(); mood();
  }
  let queued = 0;
  const later = () => { if (!queued) queued = setTimeout(() => { queued = 0; run(); }, 16); };   // rAF 는 숨은 탭에서 안 돈다
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  addEventListener('click', (e) => { if (e.target.closest?.('.tab, .vt')) { drawUntil = Date.now() + 3000; later(); } });
  addEventListener('resize', later);
  addEventListener('fxchange', () => { drawUntil = Date.now() + 1500; run(); });
  setInterval(() => { if (!document.hidden) mood(); }, 60000);
  document.fonts?.ready.then(later);      // 글꼴이 늦게 오면 탭 폭이 바뀐다
  run();
})();
