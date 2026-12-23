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
