/* 물타기 계산기 — 더 사면 평단이 얼마가 되고, 본전까지 몇 % 가 남나.
 *
 * 저장된 자산을 읽기만 한다. '만약'을 넣어 보는 곳이라, 여기서 만진 숫자가 진짜 기록에 섞이면 안 된다.
 * 계산은 pure.js(averageDown · toAvg · toEven). 시세는 5초마다 바뀌므로 입력칸은 그대로 두고 결과만 다시 쓴다. */
const AvgDown = (() => {
  const MANUAL = '';                 // 직접 입력
  let key = null, by = 'qty';        // 고른 보유의 hid · 수량과 금액 중 마지막에 친 쪽
  const field = (id) => { const v = parseFloat($(id).value); return v > 0 ? v : null; };
  const owned = () => viewHoldings().map((h) => ({ h, c: calc(h) })).filter((x) => x.c.avg > 0 && x.c.qty > 0);
  const nQty = (v) => v.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
  // 같으면 안 건드린다 — 누르는 중에 버튼이 바뀌지 않게. 바꿀 때는 키보드 초점을 새 버튼에 돌려준다
  function setHtml(sel, html) {
    const el = $(sel); if (el.dataset.k === html) return;
    const a = el.contains(document.activeElement) ? document.activeElement.dataset : null;
    el.dataset.k = html; el.innerHTML = html;
    if (a) [...el.querySelectorAll('button')].find((x) => x.dataset.av === a.av && x.dataset.n === a.n)?.focus({ preventScroll: true });
  }

  function base() {
    if (key === MANUAL) return { avg: field('#avAvg'), qty: field('#avQty'), price: field('#avPrice'), cur: $('#avCur').value, tax: 0, whole: $('#avCur').value === 'KRW' };
    const x = owned().find((o) => keyOf(o.h) === key);
    return x && { avg: x.c.avg, qty: x.c.qty, price: x.c.price, cur: x.c.currency, tax: x.c.taxRate, whole: x.c.isKR, sold: x.c.sellQty > 0 };
  }

  function drawPick(list) {
    const many = state.accounts.length > 1;
    setHtml('#avPick', list.map(({ h, c }) => `<button class="tab${keyOf(h) === key ? ' active' : ''}" data-av="${esc(keyOf(h))}" aria-pressed="${keyOf(h) === key}">${esc(h.name)}${many ? ` · ${esc(accName(h.aid))}` : ''}${
      c.gap > 0 ? ` <small>${pct(c.gap)}</small>` : ''}</button>`).join('')
      + `<button class="tab${key === MANUAL ? ' active' : ''}" data-av="" aria-pressed="${key === MANUAL}">직접 입력</button>`);
  }

  // 현재가 ─── 새 평단 ─── 지금 평단. 새 평단이 왼쪽으로 올수록 본전이 가까워진 것
  function track(b, r) {
    if (!(b.price < r.avg && r.avg < b.avg)) return '';
    const pos = ((r.avg - b.price) / (b.avg - b.price)) * 100;
    return `<div class="av-track" aria-hidden="true"><i class="fill" style="width:${pos.toFixed(1)}%"></i><i class="dot" style="left:${pos.toFixed(1)}%"></i></div>
      <div class="av-ends" aria-hidden="true"><span>현재가 ${money(b.price, b.cur)}</span><span>지금 평단 ${money(b.avg, b.cur)}</span></div>`;
  }

  function refresh() {
    if ($('#avgPanel').hidden) return;
    const list = owned();
    if (key !== MANUAL && !list.some((o) => keyOf(o.h) === key)) key = list.length ? keyOf(list[0].h) : MANUAL;   // 처음이거나, 고른 종목이 이 계좌에 없다
    drawPick(list);
    $('#avManual').hidden = key !== MANUAL;
    const b = base(), ready = b.avg && b.qty, stat = (k, v) => `<div class="gc-stat"><span class="k">${k}</span><span class="v">${v}</span></div>`;
    setHtml('#avNow', key === MANUAL ? '' : stat('내 평단', money(b.avg, b.cur)) + stat('보유 수량', `${nQty(b.qty)}주`)
      + stat('현재가', b.price ? money(b.price, b.cur) : '불러오는 중…')
      + stat(b.price >= b.avg ? '평단까지 여유' : '평단까지', !b.price ? '—' : b.price >= b.avg ? `${Math.abs(Pure.toAvg(b.price, b.avg)).toFixed(2)}%` : pct(Pure.toAvg(b.price, b.avg))));

    $('#avAddPrice').placeholder = b.price ? `지금 가격 ${moneyShort(b.price, b.cur)}` : '매수가';
    const p = field('#avAddPrice') ?? b.price;
    // 수량과 금액은 한쪽을 치면 다른 쪽이 따라온다. 국내 주식은 한 주 단위라 금액을 넘지 않게 내림
    let q = field('#avAddQty');
    if (by === 'amt') {
      const amt = field('#avAddAmt');
      q = amt && p ? (b.whole ? Math.floor(amt / p + 1e-9) : Math.floor((amt / p) * 1e4) / 1e4) : null;
      $('#avAddQty').value = q == null ? '' : q;
    } else $('#avAddAmt').value = q && p ? +(q * p).toFixed(b.cur === 'USD' ? 2 : 0) : '';

    const r = ready && p && q ? Pure.averageDown(b.avg, b.qty, p, q) : null;
    let out;
    if (!ready) out = '<p class="av-hint">내 평단과 보유 수량을 넣어 주세요.</p>';
    else if (!p) out = '<p class="av-hint">현재가나 추가 매수가가 있어야 계산할 수 있어요.</p>';
    else if (by === 'amt' && q === 0) out = `<p class="av-hint">한 주 값(${money(p, b.cur)})보다 적은 금액이에요.</p>`;
    else if (!r) out = '<p class="av-hint">추가 수량이나 금액을 넣거나, 아래에서 골라 보세요.</p>';
    else {
      const g0 = Pure.toAvg(b.price, b.avg), g1 = Pure.toAvg(b.price, r.avg);
      const gapTxt = (g) => (g == null ? '—' : g > 0 ? pct(g) : '본전 위');
      out = `<div class="av-main">
          <div><span class="k">새 평단</span><span class="old">${money(b.avg, b.cur)} →</span><span class="big">${money(r.avg, b.cur)}</span><span class="diff">${pct(r.change)}</span></div>
          <div><span class="k">평단까지 올라야 하는 폭</span><span class="old">${gapTxt(g0)} →</span><span class="big">${gapTxt(g1)}</span>${
            g0 > 0 && g1 != null ? `<span class="diff">${Math.abs(g0 - Math.max(g1, 0)).toFixed(2)}%p ${g1 < g0 ? '줄어요' : '늘어요'}</span>` : ''}</div>
        </div>${b.price ? track(b, r) : ''}
        <div class="gc-stats av-stats">${stat('추가로 드는 돈', money(r.add, b.cur))}${stat('총 수량', `${nQty(r.qty)}주`)}${stat('총 투입금', money(r.cost, b.cur))}${
          b.tax && g1 > 0 ? stat('거래세까지 치면', pct(Pure.toEven(b.price, r.avg, b.tax))) : ''}${
          b.price && Math.abs(p / b.price - 1) > 1e-9 && r.avg > p ? stat('매수가에서 새 평단까지', pct(Pure.toAvg(p, r.avg))) : ''}</div>`
        + (p > b.avg ? '<p class="av-hint">지금 평단보다 비싸게 사는 거라 평단이 올라가요.</p>' : '')
        + (b.sold ? '<p class="av-hint">판 기록이 있는 종목이에요. 여기는 남은 수량으로 계산해서, 보유 탭에 새 차수를 넣었을 때 나오는 평단과 다를 수 있어요.</p>' : '');
    }
    setHtml('#avOut', out);

    setHtml('#avCases', ready && p ? `<div class="hd-title av-step">이만큼 사면</div><div class="av-cases">${[0.5, 1, 2, 3].map((x) => {
      const n = b.whole ? Math.max(1, Math.round(b.qty * x)) : +(b.qty * x).toFixed(4), c = Pure.averageDown(b.avg, b.qty, p, n), g = Pure.toAvg(b.price, c.avg);
      return `<button class="av-case${r && q === n ? ' on' : ''}" data-n="${n}"><b>${x === 0.5 ? '절반' : `${x}배`} 더</b><span>${nQty(n)}주 · ${b.cur === 'USD' ? Pure.usd(c.add) : Pure.won(c.add)}</span>
        <span>평단 <b>${money(c.avg, b.cur)}</b></span><span>${g == null ? '' : g > 0 ? `평단까지 <b>${pct(g)}</b>` : '본전 위'}</span></button>`;
    }).join('')}</div>` : '');
  }

  function clear() { for (const id of ['#avAddPrice', '#avAddQty', '#avAddAmt']) $(id).value = ''; by = 'qty'; }
  $('#avPick').addEventListener('click', (e) => {
    const t = e.target.closest('[data-av]');
    if (!t || t.dataset.av === key) return;
    key = t.dataset.av; clear(); refresh();                    // 앞 종목의 매수가·수량이 남으면 엉뚱한 계산이 된다
  });
  $('#avgPanel').addEventListener('input', (e) => {
    if (e.target.id === 'avAddQty') by = 'qty';
    if (e.target.id === 'avAddAmt') by = 'amt';
    refresh();
  });
  $('#avCases').addEventListener('click', (e) => {
    const t = e.target.closest('[data-n]'); if (!t) return;
    by = 'qty'; $('#avAddQty').value = t.dataset.n; refresh();
  });
  return { refresh, open(k) { key = k; clear(); $('#assetTabs [data-atab="avg"]').click(); } };
})();
