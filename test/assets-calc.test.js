/* 내 자산의 돈 계산(public/assets-calc.js) — 부호 하나, 통화 하나가 바뀌어도 여기서 걸려야 한다 */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../public/assets-calc.js');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} ≠ ${b}`);
const H = (id, lots, sells = [], more = {}) => ({ id, lots: lots.map(([price, qty, date]) => ({ price, qty, ...(date ? { date } : {}) })),
  sells: sells.map(([price, qty, date]) => ({ price, qty, date })), ...more });
const Q = (price, change = 0, currency = 'KRW') => ({ price, change, currency, marketState: 'OPEN' });

test('거래세는 손익에서 빼고, ETF·미국 주식에는 없다', () => {
  const r = C.holding(H('KR:005930', [[100, 10]]), Q(120), 0.2);
  near(r.tax, 2.4); near(r.pnlGross, 200); near(r.pnlNet, 197.6); near(r.rate, 19.76);
  assert.equal(C.holding(H('KR:122630', [[100, 10]], [], { isEtf: true }), Q(120), 0.2).pnlNet, 200);
  assert.equal(C.holding(H('US:AAPL.O', [[100, 10]]), Q(120, 0, 'USD'), 0.2).pnlNet, 200);
});

test('이미 판 것은 판 해의 세율 — 지금 고른 세율을 바꿔도 안 바뀐다', () => {
  const h = H('KR:005930', [[100000, 10]], [[120000, 5, '2025-11-03']]);
  near(C.holding(h, Q(1), 0.2).realizedNet, 99100); near(C.holding(h, Q(1), 0.15).realizedNet, 99100);
  near(C.holding(h, Q(1), 0).realizedNet, 100000, '미적용을 고르면 세금을 아예 안 본다');
  assert.deepEqual(['2026-01-01', '2025-12-31', '2024-05-01', '2023-05-01', '2022-01-01', ''].map((d) => C.taxOn(d, 9)), [0.2, 0.15, 0.18, 0.2, 0.23, 9]);
});

test('실현손익은 이익이면 +, 나중에 더 사도 그대로', () => {
  const sold = [[120000, 10, '2026-03-02']];
  const one = C.holding(H('KR:005930', [[100000, 10]], sold), Q(200000), 0);
  const two = C.holding(H('KR:005930', [[100000, 10], [200000, 10, '2026-06-01']], sold), Q(200000), 0);
  assert.equal(one.realizedNet, 200000);
  assert.deepEqual([two.realizedNet, two.avg, two.cost, two.pnlNet], [200000, 200000, 2000000, 0]);
});

test('산 것보다 많이 팔았으면 0주 — 음수 평가금이 합계에 섞이지 않는다', () => {
  const r = C.holding(H('KR:005930', [[100, 10]], [[120, 15, '2026-03-02']]), Q(120), 0.2);
  assert.deepEqual([r.qty, r.cost, r.evalAmt, r.oversold], [0, 0, 0, true]);
});

test('합계 — 원화와 달러를 섞지 않고, 시세가 없는 종목은 빼고 센다', () => {
  const t = C.totals([
    C.holding(H('KR:005930', [[100, 10]]), Q(110, 5), 0),
    C.holding(H('US:AAPL.O', [[200, 10]], [[260, 5, '2026-03-02']]), Q(250, -2, 'USD'), 0.2),
    C.holding(H('KR:000660', [[100, 1]]), null, 0),
  ]);
  assert.deepEqual([t.krw.eval, t.krw.cost, t.krw.net, t.krw.day], [1100, 1000, 100, 50]);
  assert.deepEqual([t.usd.eval, t.usd.cost, t.usd.net, t.usd.realized, t.usd.day], [1250, 1000, 250, 300, -10]);
  near(t.krw.dayRate, (50 / 1050) * 100); assert.equal(t.pending, 1);
});

test('하루 움직임 — 전일 대비를 모르면 0 이 아니라 없음', () => {
  const t = C.totals([C.holding(H('KR:005930', [[100, 10]]), { price: 110, currency: 'KRW' }, 0)]);
  assert.deepEqual([t.krw.day, t.krw.dayRate], [null, null]);
  assert.equal(C.holding(H('US:AAPL.O', [[100, 10]]), { ...Q(110, 0, 'USD'), marketState: 'PREOPEN' }, 0).day, null, '개장 전 0 은 변동 없음이 아니다');
});

test('불러오기 — 산 날짜와 모르는 필드를 지키고, 문자열 숫자를 고치고, 고아는 첫 계좌로', () => {
  let n = 0;
  const out = C.normalize({ v: 2, accounts: [{ aid: 'a1', name: '일반' }], holdings: [
    { hid: 'h1', aid: '없는계좌', id: 'KR:005930', memo: 'x', lots: [{ price: '100', qty: '2', date: '2026-12-20' }, null], sells: [{ price: '5', qty: 1 }] },
    { hid: 'h1', aid: 'a1', id: 'KR:000660' }, { name: 'id 없음' }] }, () => `새${++n}`);
  assert.deepEqual(out.holdings[0], { hid: 'h1', aid: 'a1', id: 'KR:005930', memo: 'x', lots: [{ price: 100, qty: 2, date: '2026-12-20' }], sells: [{ price: 5, qty: 1, date: '' }] });
  assert.deepEqual([out.holdings[1].hid, out.dropped, out.regenerated, out.taxRate], ['새1', 1, true, 0.2]);
});

test('옛 형식(v1) 이전 — 종목을 하나도 버리지 않는다', () => {
  const v2 = C.normalize(C.migrate({ taxRate: 0.18, holdings: [H('KR:005930', [[1, 1]]), H('KR:000660', [[2, 2]])] }), () => Math.random().toString(36));
  assert.deepEqual([v2.holdings.map((h) => h.id), v2.taxRate, v2.holdings[0].aid], [['KR:005930', 'KR:000660'], 0.18, 'a1']);
});

test('그리드 — 팔면 세금을 뺀 수익, 취소하면 진입가까지 그대로 돌아온다', () => {
  const g = { id: 'KR:005930', lower: 55000, upper: 65000, cells: 10, qty: 10, cellState: Array.from({ length: 10 }, () => ({ state: 'held', entryPx: 60000 })), fills: [] };
  C.gridFill(g, 'sell', 9, 0.15, '2026-12-23');
  near(g.fills[0].net, 49025); assert.deepEqual(g.cellState[9], { state: 'cash' });
  C.gridFill(g, 'buy', 9, 0.15, '2026-12-23');
  assert.deepEqual(g.cellState[9], { state: 'held', entryPx: 64000 });
  C.gridUndo(g); C.gridUndo(g);
  assert.deepEqual([g.cellState[9], g.fills, C.gridUndo(g)], [{ state: 'held', entryPx: 60000 }, [], null]);
});
