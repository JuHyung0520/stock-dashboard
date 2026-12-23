/* 내 자산 계산 — 평가·손익·거래세·합계, 저장 형태 정리, 그리드 체결. 화면을 모른다(테스트: test/assets-calc.test.js).
 *
 * 전에는 assets.js 안에 있어 테스트가 하나도 없었다. 거래세를 빼는 대신 더해도, 달러를 원화 합계에 섞어도
 * 화면엔 그럴듯한 숫자가 나왔다. 돈 계산은 여기 두고 화면은 부르기만 한다. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./pure.js'));
  else root.AssetCalc = make(root.Pure);
}(typeof self !== 'undefined' ? self : this, (Pure) => {
  /* 증권거래세(코스피는 농특세 포함) — 코스피·코스닥이 같다. 세율은 '판 날'로 정해진다.
   * 전에는 이미 판 기록까지 지금 고른 세율로 다시 계산해, 버튼 하나에 작년 실현손익이 바뀌었다. */
  const TAX = [['2026-01-01', 0.2], ['2025-01-01', 0.15], ['2024-01-01', 0.18], ['2023-01-01', 0.2], ['2021-01-01', 0.23], ['2019-06-03', 0.25], ['0000', 0.3]];
  const taxOn = (date, fallback) => (/^\d{4}-\d\d-\d\d$/.test(date || '') ? TAX.find(([from]) => date >= from)[1] : fallback);

  /* ── 보유 하나 ── q: 시세(없으면 null), taxPct: '지금 팔면' 세율(%). 0 이면 거래세를 아예 안 본다 */
  function holding(h, q, taxPct) {
    const isKR = h.id.startsWith('KR:'), taxable = isKR && !h.isEtf && taxPct > 0;
    /* 매도 수량이 매수 기록을 넘으면(무상증자분·타 계좌 물량을 헷갈려 넣는 흔한 실수)
     * 보유수량이 음수가 되고, 그 음수 평가금·매입금이 상단 합계에 그대로 더해진다.
     * 0으로 막고 대신 '기록이 안 맞는다'는 신호를 올린다 — 조용히 계산하면 총합이 거짓이 된다. */
    const { avg, qty, buyQty, sellQty, oversold, misordered, soldAt } = Pure.position(h.lots, h.sells);
    const firstBuy = [h.firstBuyDate, ...h.lots.map((l) => l.date)].filter(Boolean).sort()[0];

    const price = q && q.price != null ? q.price : null;      // 실시간(장중) 또는 종가
    const cost = avg * qty, evalAmt = price != null ? price * qty : null;
    const taxRate = taxable ? taxPct / 100 : 0;
    const tax = evalAmt != null ? evalAmt * taxRate : 0;
    const pnlGross = evalAmt != null ? evalAmt - cost : null;
    const pnlNet = pnlGross != null ? pnlGross - tax : null;
    const rate = pnlNet != null && cost > 0 ? (pnlNet / cost) * 100 : null;
    // 하루 새 움직인 돈 — 화면의 등락률과 같은 기준. 개장 전에는 네이버가 전일 대비를 0 으로 비워 보내므로(실측) '변동 없음'이 아니라 '모름'이다
    const day = evalAmt != null && q.change != null && !(q.marketState === 'PREOPEN' && !q.change) ? q.change * qty : null;

    const realized = (h.sells || []).map((s) => {
      if (!(s.price > 0 && s.qty > 0)) return null;
      const at = soldAt.get(s);                                // 그때의 평단 — 나중에 더 사도 이미 번 돈은 안 바뀐다
      const net = (s.price - at) * s.qty - s.price * s.qty * (taxable ? taxOn(s.date, taxPct) / 100 : 0);
      const r = at > 0 ? (net / (at * s.qty)) * 100 : null;
      /* APR 은 보유 기간이 실제로 알려져 있을 때만 낸다.
       * firstBuyDate 는 '처음 수량을 입력한 날'이지 실제 첫 매수일이 아니다.
       * 오늘 입력하고 오늘 매도를 적으면 days=1 로 클램프되어 +1,767% 같은 값이 찍히는데,
       * 이건 정보가 아니라 소음이다. 최소 보유일을 넘길 때만 표시한다. */
      const days = s.date && firstBuy ? (new Date(s.date) - new Date(firstBuy)) / 86400000 : 0;
      return { ...s, net, rate: r, apr: r != null && days >= 7 ? (r / days) * 365 : null, __src: s };
    }).filter(Boolean);

    return { q, isKR, qty, buyQty, sellQty, oversold, misordered, avg, gap: qty > 0 ? Pure.toAvg(price, avg) : null, price, taxRate,
      cost, evalAmt, tax, pnlGross, pnlNet, rate, day, realized, realizedNet: realized.reduce((a, r) => a + r.net, 0),
      marketState: (q && q.marketState) || null, currency: (q && q.currency) || (isKR ? 'KRW' : 'USD') };
  }

  /* 합산은 '전체'와 '계좌별'이 같은 코드를 타야 한다. 원화와 달러는 끝까지 섞지 않는다 */
  function totals(rows) {
    const sum = (arr, k) => arr.reduce((a, r) => a + (r[k] == null ? 0 : r[k]), 0);
    const side = (all) => {
      const live = all.filter((r) => r.evalAmt != null), ev = sum(live, 'evalAmt'), cost = sum(live, 'cost'), net = sum(live, 'pnlNet');
      const moved = live.filter((r) => r.day != null && r.qty > 0), day = moved.length ? sum(moved, 'day') : null, base = sum(moved, 'evalAmt') - (day || 0);
      return { rows: live, has: all.length > 0, eval: ev, cost, tax: sum(live, 'tax'), gross: sum(live, 'pnlGross'), net, rate: cost > 0 ? (net / cost) * 100 : null,
        realized: sum(all, 'realizedNet'), sold: all.some((r) => r.realized.length), day, dayRate: day != null && base > 0 ? (day / base) * 100 : null };
    };
    return { krw: side(rows.filter((r) => r.currency !== 'USD')), usd: side(rows.filter((r) => r.currency === 'USD')),
      pending: rows.filter((r) => r.evalAmt == null && r.cost > 0).length };   // 시세를 못 받아 합계에서 빠진 종목 — 화면에서 밝힌다
  }

  /* ── 저장 형태 ── */
  const migrate = (v1) => ({
    v: 2, taxRate: v1.taxRate == null ? 0.2 : v1.taxRate, accounts: [{ aid: 'a1', name: '일반' }],
    holdings: v1.holdings.map((h) => ({ ...h, aid: 'a1' })),     // 기존 필드는 하나도 건드리지 않는다 — aid만 붙인다 (무손실)
    activeAid: 'all',
  });

  /* 매 로드마다 형태를 강제한다. 손으로 편집한 파일을 가져와도 죽지 않아야 한다. */
  function normalize(d, uid) {
    const out = { v: 2, taxRate: typeof d.taxRate === 'number' ? d.taxRate : 0.2, regenerated: false };
    // 중복 aid 를 남기면 '전체' 보기에서 같은 보유가 두 번 그려지고,
    // 사용자가 중복인 줄 알고 하나를 지우면 하나뿐인 원본이 사라진다
    const seenAid = new Set();
    out.accounts = (Array.isArray(d.accounts) ? d.accounts : [])
      .filter((a) => a && a.aid && !seenAid.has(String(a.aid)) && seenAid.add(String(a.aid)))
      .map((a) => ({ aid: String(a.aid), name: String(a.name || '계좌') }));
    if (!out.accounts.length) out.accounts = [{ aid: 'a1', name: '일반' }];
    const valid = new Set(out.accounts.map((a) => a.aid));
    const first = out.accounts[0].aid;

    /* lots/sells 는 배열인지만 보면 부족하다. 다른 도구에서 만든 JSON 은 숫자를 문자열로 담는데,
     * "100" + "200" 같은 문자열 연산이 섞이면 평단이 조용히 틀려서 그 값으로 손익·세금이 전부 계산된다.
     * null 원소는 렌더를 죽인다. 여기서 한 번에 정규화한다. */
    const list = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && typeof x === 'object');
    const cleanLots = (arr) => list(arr).map((l) => ({ price: Number(l.price) || 0, qty: Number(l.qty) || 0, ...(typeof l.date === 'string' && l.date ? { date: l.date } : {}) }));
    const cleanSells = (arr) => list(arr).map((x) => ({ price: Number(x.price) || 0, qty: Number(x.qty) || 0, date: typeof x.date === 'string' ? x.date : '' }));

    /* 행 식별자는 고유 hid 다.
     * 처음엔 aid|id 복합키를 썼는데, 계좌를 지워 보유를 다른 계좌로 옮길 때
     * 그쪽에 같은 종목이 있으면 키가 겹쳐서 한 행을 고치면 다른 행이 바뀐다. */
    const seen = new Set();
    const raw = Array.isArray(d.holdings) ? d.holdings : [];
    out.holdings = raw.filter((h) => h && h.id).map((h) => {
      let hid = h.hid;
      if (!hid || seen.has(hid)) { hid = uid('h'); out.regenerated = true; }
      seen.add(hid);
      const lots = cleanLots(h.lots);
      return { ...h, hid, aid: valid.has(h.aid) ? h.aid : first,   // 고아 방지 — 계좌를 지운 뒤 남은 보유는 첫 계좌로 흡수한다
        lots: lots.length ? lots : [{ price: 0, qty: 0 }], sells: cleanSells(h.sells) };
    });
    out.dropped = raw.length - out.holdings.length;    // 버린 개수 — 가져오기 확인창에서 알려준다
    out.activeAid = d.activeAid === 'all' || valid.has(d.activeAid) ? d.activeAid : 'all';
    return out;
  }

  /* ── 그리드 체결 ── g 를 직접 고친다. 되돌리기는 마지막 것부터 */
  function gridFill(g, type, cell, taxPct, date) {
    const step = (g.upper - g.lower) / g.cells, px = g.lower + step * (type === 'sell' ? cell + 1 : cell);
    g.fills = g.fills || [];
    if (type === 'buy') {
      g.cellState[cell] = { state: 'held', entryPx: px };
      g.fills.push({ type, cell, px, date, net: 0 });
    } else {
      const entry = g.cellState[cell].entryPx, tax = g.id.startsWith('KR:') && !g.isEtf ? taxPct / 100 : 0;
      g.cellState[cell] = { state: 'cash' };
      g.fills.push({ type, cell, px, entryPx: entry, date, net: (px - entry) * g.qty - px * g.qty * tax });
    }
  }
  function gridUndo(g) {
    const f = (g.fills || []).pop();
    if (f) g.cellState[f.cell] = f.type === 'sell' ? { state: 'held', entryPx: f.entryPx } : { state: 'cash' };
    return f || null;
  }

  return { taxOn, holding, totals, migrate, normalize, gridFill, gridUndo };
}));
