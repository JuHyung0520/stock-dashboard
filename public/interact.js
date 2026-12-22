/* 누르면 반응하고, 올리면 알려준다 — 모든 페이지 공통
 *
 *  ① 물결    누른 자리에서 퍼진다. 실제로 눌리는 것(PRESS)에만
 *  ② 정보창  작은 그래프 · 호가 · 수급 막대 · 표의 줄에 커서를 올리면 계산해서 보여준다
 *  ③ 큰 그래프  지수 카드·작은 그래프·'한 달 그래프' 버튼을 누르면 창으로 연다
 * 표는 5초마다 통째로 다시 그려진다. 그래서 요소마다 리스너를 달지 않고 문서 하나에서 받아 가까운 대상을 찾는다. */
const Interact = (() => {
  const { esc, pct } = Pure;
  const all = (sel, el = document) => [...el.querySelectorAll(sel)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ── ① 물결 ── */
  const PRESS = '.tab, .vt, .flow-link, .theme-btn, .pal-item, .pal-skin, .retry-btn, .inv-verdict, .scard, .peak-row, .h-row, '
    + '.index-card[data-id], .quotes tbody tr[data-id], .search-item, .news-list a';
  addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.(PRESS);
    if (!el || e.button || el.disabled || calm.matches || e.target.closest('input, select, .remove-btn, .card-rm')) return;
    const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const R = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
    const box = document.createElement('div'); box.className = 'press';
    box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(el).borderRadius}`;
    const dot = document.createElement('i'); dot.style.cssText = `left:${x - R}px;top:${y - R}px;width:${R * 2}px;height:${R * 2}px`;
    box.append(dot); (el.closest('dialog') || document.body).append(box);
    setTimeout(() => box.remove(), 600);
  }, { passive: true });

  /* ── 한 달 종가 ── */
  const months = new Map();      // id → { closes, dates } | null(없는 종목)
  let loadedAt = 0, flight = null;
  const FRESH = 600000, RETRY = 60000;
  const month = (id) => months.get(id);
  async function loadMonths(ids) {
    if (flight) await flight;                                  // 받는 중이면 기다렸다가 모자란 것만 더 받는다
    const stale = Date.now() - loadedAt > FRESH;
    const need = stale ? ids : ids.filter((i) => !months.has(i));
    if (!need.length) return;
    flight = (async () => {
      try {
        const { sparks, dates = {} } = await api(`/api/sparks?ids=${need.map(encodeURIComponent).join(',')}`);
        for (const i of need) months.set(i, sparks[i] ? { closes: sparks[i], dates: dates[i] || [] } : null);   // 없는 것도 기억해 5초마다 다시 묻지 않는다
        if (stale) loadedAt = Date.now();
      } catch (e) {
        console.warn('sparks', e);
        for (const i of need) if (!months.has(i)) months.set(i, null);
        loadedAt = Date.now() - FRESH + RETRY;                 // 실패했다고 화면이 바뀔 때마다 두드리지 않는다 — 1분 뒤에 한 번
      }
    })();
    await flight; flight = null;
    dispatchEvent(new Event('monthready'));
  }
  const shownIds = () => [...new Set(all('#quotesBody tr[data-id], #cardGrid .scard[data-id], #indexStrip .index-card[data-id]').map((e) => e.dataset.id))];

  const isIndex = (id) => !/^(KR|US):/.test(id);
  function price(id, v) {
    if (v == null) return '—';
    if (id.startsWith('KR:')) return `${Math.round(v).toLocaleString('ko-KR')}원`;
    const s = v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return id.startsWith('US:') ? `$${s}` : id === 'FX_USDKRW' ? `${s}원` : s;
  }
  const day = (d) => (/^\d{8}$/.test(d || '') ? `${+d.slice(4, 6)}월 ${+d.slice(6)}일 (${'일월화수목금토'[new Date(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6)).getDay()]})` : '');
  const won = (v) => (v >= 1e12 ? `${(v / 1e12).toFixed(1)}조원` : v >= 1e8 ? `${Math.round(v / 1e8).toLocaleString('ko-KR')}억원` : `${Math.round(v / 1e4).toLocaleString('ko-KR')}만원`);
  const usd = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString('en-US')}`);
  const colored = (v, d) => `<span class="${Pure.cls(v)}">${pct(v, d)}</span>`;

  const PAD = 3;
  function sparkSvg(m, dir, w, h) {
    const a = m.closes, s = Pure.monthSummary(a);
    const x = (i) => PAD + (i / (a.length - 1)) * (w - PAD * 2), y = (v) => PAD + (1 - (v - s.lo) / (s.hi - s.lo || 1)) * (h - PAD * 2);
    const pts = a.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<svg class="fx-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="최근 한 달 ${pct(s.pct, 1)}">`
      + `<polygon class="area" points="${PAD},${h} ${pts} ${w - PAD},${h}"/><polyline points="${pts}"/>`
      + `<circle class="${dir}" cx="${x(a.length - 1).toFixed(1)}" cy="${y(s.last).toFixed(1)}" r="3"/></svg>`;
  }

  /* ── ② 정보창 ── */
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  const rows = (list) => `<dl>${list.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const owner = (el) => el.closest('[data-id]');
  const nameOf = (el) => (el.querySelector('.idx-name')?.firstChild?.data || [...(el.querySelector('.q-name')?.childNodes || [])].find((n) => n.nodeType === 3)?.data
    || el.querySelector('.c-name')?.textContent || '').trim();
  const quoteOf = (id) => (typeof state !== 'undefined' && state.quotes instanceof Map ? state.quotes.get(id) : null);

  function sparkTip(svg, x) {
    const id = owner(svg)?.dataset.id, m = month(id); if (!m) return null;
    const r = svg.getBoundingClientRect(), w = svg.viewBox.baseVal.width, h = svg.viewBox.baseVal.height, n = m.closes.length;
    const i = Math.max(0, Math.min(n - 1, Math.round((((x - r.left) / r.width) * w - PAD) / (w - PAD * 2) * (n - 1))));
    const s = Pure.monthSummary(m.closes), cx = PAD + (i / (n - 1)) * (w - PAD * 2), cy = PAD + (1 - (m.closes[i] - s.lo) / (s.hi - s.lo || 1)) * (h - PAD * 2);
    let g = svg.querySelector('.hv');
    if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'hv'); svg.append(g); }
    g.innerHTML = `<line x1="${cx}" x2="${cx}" y1="0" y2="${h}"/><circle cx="${cx}" cy="${cy}" r="3.5"/>`;
    const prev = i ? (m.closes[i] / m.closes[i - 1] - 1) * 100 : null;
    return `<b>${day(m.dates[i]) || '최근 한 달'}</b><div class="big">${price(id, m.closes[i])}</div>${rows([
      prev != null && ['전날보다', colored(prev)], ['한 달 전부터', colored((m.closes[i] / m.closes[0] - 1) * 100)]])}<p>누르면 크게 볼 수 있어요</p>`;
  }
  function monthTip(el) {
    const id = el.dataset.id, m = month(id), q = quoteOf(id), s = m && Pure.monthSummary(m.closes);
    if (!s) return null;
    const amt = q && q.price && q.volume ? q.price * q.volume : null;
    return `<b>${esc(nameOf(el))} · 최근 한 달</b>${rows([['변화', colored(s.pct)], ['최고', price(id, s.hi)], ['최저', price(id, s.lo)],
      amt && ['거래대금(추정)', `약 ${q.currency === 'USD' ? usd(amt) : won(amt)}`]])}`
      + `<div class="rng" aria-hidden="true"><i style="left:${s.pos.toFixed(0)}%"></i></div>${isIndex(id) ? '<p>누르면 크게 볼 수 있어요</p>' : ''}`;
  }
  function bookTip(el) {
    const ask = el.classList.contains('ask'), id = typeof state !== 'undefined' ? state.selectedId || '' : '';
    let list = all(`.ob-row.${ask ? 'ask' : 'bid'}`, el.parentElement);
    if (ask) list.reverse();                                   // 매도는 비싼 것부터 그려진다 — 좋은 가격 순으로
    const lv = list.map((r) => ({ p: +r.dataset.p, v: +r.dataset.v })), i = list.indexOf(el), me = lv[i], got = Pure.sweep(lv, i), q = quoteOf(id);
    if (!got) return null;
    const us = id.startsWith('US:'), n = (v) => `${Math.round(v).toLocaleString('ko-KR')}주`;
    return `<b>${ask ? '팔려는 사람' : '사려는 사람'} · ${price(us ? id : 'KR:', me.p)}</b>${rows([['이 가격에 대기', n(me.v)],
      q?.price && ['현재가보다', colored((me.p / q.price - 1) * 100)],
      [`여기까지 다 ${ask ? '사면' : '팔면'}`, n(got.qty)], ['금액', `약 ${us ? usd(got.amount) : won(got.amount)}`]])}`;
  }
  function flowTip(el) {
    const small = el.classList.contains('inv-row-sm');
    const list = [...el.parentElement.children].filter((r) => r.matches('.inv-row[data-v]') && r.classList.contains('inv-row-sm') === small);
    const vals = list.map((r) => +r.dataset.v), i = list.indexOf(el), v = vals[i], share = Pure.sideShare(vals, i);
    if (share == null) return null;
    const who = el.querySelector('.inv-label').firstChild.data.trim(), buy = v > 0;
    return `<b>${esc(who)} · ${buy ? '순매수' : '순매도'}</b><div class="big ${buy ? 'up' : 'down'}">${Pure.fEok(v)}원</div>`
      + rows([[`${small ? '기관 안에서 ' : ''}${buy ? '사는' : '파는'} 쪽 비중`, `${share.toFixed(0)}%`]]);
  }
  function breadthTip() {
    const g = { up: [], down: [] };
    for (const r of all('#quotesBody tr[data-id]')) for (const k of ['up', 'down']) if (r.cells[3]?.classList.contains(k)) g[k].push(nameOf(r));
    return `<b>관심종목</b>${['up', 'down'].filter((k) => g[k].length).map((k) => `<p><span class="${k}">${k === 'up' ? '상승' : '하락'}</span> ${esc(g[k].join(', '))}</p>`).join('')}`;
  }
  const dataTip = (el) => rows(el.dataset.tip.split(';').map((x) => x.split('|').map(esc)));

  // 위에 있는 것이 먼저. wait: 표의 줄은 읽으며 지나가는 자리라 잠깐 머물 때만
  const TIPS = [['.fx-spark', sparkTip, 0], ['.ob-row[data-p]', bookTip, 0], ['.inv-row[data-v]', flowTip, 0], ['.fx-breadth', breadthTip, 0],
    ['[data-tip]', dataTip, 120], ['#indexStrip .index-card[data-id]', monthTip, 250], ['#quotesBody tr[data-id]', monthTip, 450]];
  let cur = null, timer = 0, at = [0, 0];
  function hide() { clearTimeout(timer); cur?.querySelector?.(':scope > .hv')?.remove(); cur = null; tip.hidden = true; }
  function place() {
    const r = tip.getBoundingClientRect(), G = 14;
    let x = at[0] + G, y = at[1] + G;
    if (x + r.width > innerWidth - 8) x = at[0] - r.width - G;
    if (y + r.height > innerHeight - 8) y = at[1] - r.height - G;
    tip.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(8, y))}px)`;
  }
  function look(target, touch) {
    if (!(target instanceof Element) || target.closest('button, a, input, dialog')) return hide();
    for (const [sel, make, wait] of TIPS) {
      const el = target.closest(sel);
      if (!el || (touch && wait > 200)) continue;              // 손가락으로 누르는 줄·카드는 선택하려는 것 — 정보창이 가리면 안 된다
      const show = () => { const html = make(el, at[0]); if (!html) return hide(); tip.innerHTML = html; tip.hidden = false; place(); };
      if (el !== cur) { hide(); cur = el; if (wait) timer = setTimeout(show, wait); else show(); }
      else if (!tip.hidden) (make === sparkTip ? show : place)();
      return;
    }
    hide();
  }
  addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; at = [e.clientX, e.clientY]; if (e.buttons) hide(); else look(e.target); }, { passive: true });
  addEventListener('pointerdown', (e) => { at = [e.clientX, e.clientY]; if (e.pointerType === 'touch') look(e.target, true); else hide(); }, { passive: true });
  addEventListener('scroll', hide, { passive: true, capture: true });
  document.documentElement.addEventListener('mouseleave', hide);

  /* ── ③ 큰 그래프 창 ── */
  let pop = null, openId = null;
  function nowHtml(id) {
    const card = all('#indexStrip .index-card').find((c) => c.dataset.id === id), q = quoteOf(id);
    if (card) return `${esc(card.querySelector('.idx-value').textContent)}<small class="${card.querySelector('.idx-change').className.replace('idx-change', '').trim()}">${esc(card.querySelector('.idx-change').textContent)}</small>`;
    return q ? `${price(id, q.price)}<small class="${Pure.cls(q.changePct)}">${pct(q.changePct)}</small>` : '';
  }
  async function openChart(id, name) {
    if (typeof Chart === 'undefined') return;
    hide();
    if (!pop) {
      pop = document.createElement('dialog'); pop.className = 'chart-pop'; document.body.append(pop);
      pop.addEventListener('click', (e) => { if (e.target === pop || e.target.closest('.x')) pop.close(); });
      pop.addEventListener('close', () => { openId = null; });
    }
    openId = id;
    pop.setAttribute('aria-label', `${name} 한 달 그래프`);
    pop.innerHTML = `<header><div><h2>${esc(name)}</h2><div class="now">${nowHtml(id)}</div></div><button class="x" type="button" aria-label="닫기">✕</button></header>
      <div class="chart-box"><div class="skel" style="height:100%"></div></div><div class="sum"></div>`;
    if (!pop.open) pop.showModal();
    if (!month(id)) { months.delete(id); await loadMonths([id]); }   // 직접 눌렀으면 아까 실패했어도 다시 받는다
    if (openId !== id) return;
    const m = month(id), box = pop.querySelector('.chart-box');
    if (!m) { box.innerHTML = '<div class="inv-empty">한 달 데이터를 불러오지 못했어요</div>'; return; }
    const s = Pure.monthSummary(m.closes), c = m.closes;
    Chart.line(box, {
      series: [{ key: id, label: '종가', color: Chart.token(s.pct >= 0 ? '--up' : '--down', s.pct >= 0 ? '#f04452' : '#3182f6'), values: c,
        readout: (v, i) => price(id, v) + (i ? ` (전날보다 ${pct((v / c[i - 1] - 1) * 100)})` : '') }],
      labels: c.map((_, i) => (m.dates[i] ? `${+m.dates[i].slice(4, 6)}/${+m.dates[i].slice(6)}` : `${i + 1}`)),
      height: 250, baseline: c[0],
      yFormat: (v) => v.toLocaleString('ko-KR', { maximumFractionDigits: s.hi < 1000 ? 1 : 0 }),
    });
    pop.querySelector('.sum').innerHTML = [['한 달 변화', colored(s.pct)], ['최고', price(id, s.hi)], ['최저', price(id, s.lo)]].map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
  }
  addEventListener('click', (e) => {
    if (e.target.closest?.('#detailChart')) { if (typeof state !== 'undefined' && state.selectedId) openChart(state.selectedId, document.querySelector('#detailName').textContent); return; }
    const el = e.target.closest?.('.fx-spark, #indexStrip .index-card[data-id]'), o = el && owner(el);
    if (!o) return;
    if (typeof justDragged !== 'undefined' && justDragged) return;   // 순서를 끌어 옮긴 끝의 클릭
    if (el !== o) e.stopPropagation();                         // 줄·카드 선택까지 같이 일어나지 않게
    openChart(o.dataset.id, nameOf(o));
  }, true);
  let focusId = null;                                          // 카드가 5초마다 새로 그려져 키보드 초점이 날아간다 — 되돌려 준다
  addEventListener('focusin', (e) => { focusId = e.target.closest?.('#indexStrip .index-card[data-id]')?.dataset.id || null; });
  addEventListener('keydown', (e) => {
    const card = e.target.closest?.('#indexStrip .index-card[data-id]');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openChart(card.dataset.id, nameOf(card)); }
  });

  /* ── 다시 그려진 뒤 ── */
  let queued = 0;
  function after() {
    queued = 0;
    const ids = shownIds(); if (ids.length) loadMonths(ids);
    if (cur && !cur.isConnected) { const show = !tip.hidden; cur = null; clearTimeout(timer); if (show) look(document.elementFromPoint(at[0], at[1])); else tip.hidden = true; }
    if (openId && pop?.open) { const n = pop.querySelector('.now'), h = nowHtml(openId); if (h && n.innerHTML !== h) n.innerHTML = h; }
    if (focusId && document.activeElement === document.body) all('#indexStrip .index-card').find((c) => c.dataset.id === focusId)?.focus({ preventScroll: true });
  }
  new MutationObserver(() => { if (!queued) queued = setTimeout(after, 16); }).observe(document.body, { childList: true, subtree: true });

  return { month, sparkSvg, openChart };
})();
