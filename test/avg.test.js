/* 내 자산 — 평단까지 남은 거리와 물타기 계산(public/pure.js) */
const test = require('node:test');
const assert = require('node:assert');
const Pure = require('../public/pure.js');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} ≠ ${b}`);

test('평단까지 — 20% 빠졌으면 25% 올라야 한다', () => {
  near(Pure.toAvg(80, 100), 25);
  near(Pure.toAvg(125, 100), -20, '이미 위에 있으면 빠져도 되는 폭');
  near(Pure.toAvg(100, 100), 0);
  for (const [p, a] of [[0, 100], [null, 100], [100, 0], [undefined, 100], [NaN, 100]]) assert.equal(Pure.toAvg(p, a), null);
});

test('거래세까지 — 그만큼 오른 값에 팔면 정확히 본전', () => {
  const price = 80, avg = 100, tax = 0.0015, up = Pure.toEven(price, avg, tax);
  assert.ok(up > Pure.toAvg(price, avg));
  near(price * (1 + up / 100) * (1 - tax), avg);
  near(Pure.toEven(price, avg, 0), Pure.toAvg(price, avg), '면제 종목은 같다');
});

test('물타기 — 새 평단은 두 매수의 가중 평균', () => {
  const r = Pure.averageDown(100, 10, 80, 10);
  assert.deepEqual([r.avg, r.qty, r.cost, r.add], [90, 20, 1800, 800]);
  near(r.change, -10);
  near(Pure.toAvg(80, r.avg), 12.5, '25% → 12.5%');
  assert.ok(Pure.averageDown(100, 10, 120, 10).avg > 100, '비싸게 사면 평단이 오른다');
  near(Pure.averageDown(100, 1.5, 50, 0.5).avg, 87.5, '소수점 매수');
});

test('물타기 — 아무리 사도 새 평단은 매수가 아래로 내려가지 않는다', () => {
  for (const n of [1, 100, 1e6]) { const a = Pure.averageDown(100, 10, 80, n).avg; assert.ok(a > 80 && a < 100); }
});

test('물타기 — 비었거나 이상한 값이면 계산하지 않는다', () => {
  for (const args of [[0, 10, 80, 10], [100, 0, 80, 10], [100, 10, null, 10], [100, 10, 80, 0], [100, 10, 80, NaN], [100, 10, 80, -5]]) assert.equal(Pure.averageDown(...args), null);
});

/* ── 산 기록·판 기록 순서대로 밟는 평단 ── */
const L = (price, qty, date) => ({ price, qty, ...(date ? { date } : {}) });

test('평단 — 팔고 나서 산 것은 남은 수량하고만 섞인다(증권사와 같은 값)', () => {
  const sell = { price: 120, qty: 5, date: '2026-12-10' };
  const p = Pure.position([L(100, 10), L(50, 10, '2026-12-15')], [sell]);
  near(p.avg, 200 / 3); assert.equal(p.qty, 15);
  near(p.soldAt.get(sell), 100, '판 시점의 평단 — 나중에 더 사도 이미 번 돈은 안 바뀐다');
});

test('평단 — 날짜가 없으면 전과 똑같이 전체 평균(기존 기록이 달라지면 안 된다)', () => {
  const p = Pure.position([L(210000, 10), L(198000, 10)], [{ price: 220000, qty: 5, date: '2026-12-01' }]);
  assert.deepEqual([p.avg, p.qty, p.oversold, p.misordered], [204000, 15, false, false]);
});

test('평단 — 다 팔고 다시 사면 새로 시작한다', () => {
  const p = Pure.position([L(100, 10), L(70, 4, '2026-12-20')], [{ price: 90, qty: 10, date: '2026-12-10' }]);
  assert.deepEqual([p.avg, p.qty], [70, 4]);
  assert.deepEqual([Pure.position([L(100, 10)], [{ price: 90, qty: 10, date: '2026-12-10' }])].map((x) => [x.avg, x.qty])[0], [100, 0]);
});

test('평단 — 같은 날은 판 것부터, 들고 있던 게 모자라면 그날 산 것을 판 것', () => {
  near(Pure.position([L(100, 10), L(50, 10, '2026-12-10')], [{ price: 120, qty: 5, date: '2026-12-10' }]).avg, 200 / 3);
  const day = Pure.position([L(100, 10, '2026-12-10')], [{ price: 120, qty: 5, date: '2026-12-10' }]);
  assert.deepEqual([day.avg, day.qty, day.misordered], [100, 5, false]);
});

test('평단 — 사기 전에 판 날짜면 날짜를 빼고 세고, 그렇다고 알린다', () => {
  const p = Pure.position([L(100, 10, '2026-12-20')], [{ price: 120, qty: 5, date: '2026-12-01' }]);
  assert.deepEqual([p.avg, p.qty, p.misordered], [100, 5, true]);
});

test('평단 — 산 것보다 많이 팔았으면 0주 + 신호. 소수점 오차는 신호가 아니다', () => {
  const p = Pure.position([L(100, 10)], [{ price: 120, qty: 11 }]);
  assert.deepEqual([p.qty, p.oversold, p.misordered], [0, true, false]);
  const f = Pure.position([L(100, 0.3)], [{ price: 120, qty: 0.1 }, { price: 120, qty: 0.2 }]);
  assert.deepEqual([f.qty, f.oversold], [0, false], '0.1+0.2 는 0.3 이다');
});

test('물타기 계산기의 새 평단 = 진짜로 차수를 넣었을 때의 평단(판 기록이 있어도)', () => {
  const lots = [L(210, 7), L(190, 5)], sells = [{ price: 230, qty: 4, date: '2026-12-10' }];
  const now = Pure.position(lots, sells);
  near(Pure.averageDown(now.avg, now.qty, 150, 6).avg, Pure.position([...lots, L(150, 6, '2026-12-23')], sells).avg);
});

test('자산 화면이 산 날짜를 저장·복원에서 떨어뜨리지 않는다', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/assets.js'), 'utf8');
  const body = src.match(/const cleanLots = [\s\S]*?\}\)\);/)[0];
  const clean = new Function(`${body}; return cleanLots;`)();
  assert.deepEqual(clean([{ price: '100', qty: 2, date: '2026-12-20' }, { price: 1, qty: 1 }, null]),
    [{ price: 100, qty: 2, date: '2026-12-20' }, { price: 1, qty: 1 }]);
});
