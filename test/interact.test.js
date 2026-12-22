/* 커서 정보창·큰 그래프(public/interact.js)가 보여주는 숫자 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Pure = require('../public/pure.js');

test('호가 누적 — 좋은 가격부터 그 단계까지 더한다', () => {
  const asks = [{ p: 100, v: 10 }, { p: 101, v: 20 }, { p: 102, v: 30 }];
  assert.deepEqual(Pure.sweep(asks, 0), { qty: 10, amount: 1000, avg: 100 });
  assert.deepEqual(Pure.sweep(asks, 1), { qty: 30, amount: 3020, avg: 3020 / 30 });
  assert.equal(Pure.sweep([{ p: 100, v: 10 }, { p: 101, v: NaN }], 1), null, '모르는 값이 끼면 틀린 합을 보여주지 않는다');
  assert.equal(Pure.sweep(null, 0), null);
});

test('수급 비중 — 같은 방향끼리만 나눈다', () => {
  const v = [10019, -8021, -2511, 513];
  assert.equal(Math.round(Pure.sideShare(v, 1)), 76);
  assert.equal(Math.round(Pure.sideShare(v, 0)), 95);
  assert.equal(Pure.sideShare([0, 5], 0), null);
  assert.equal(Pure.sideShare([NaN, 5], 0), null);
});

test('한 달 요약 — 최저·최고·위치', () => {
  const s = Pure.monthSummary([100, 80, 120, 110]);
  assert.deepEqual([s.lo, s.hi, s.last, s.pos, s.days], [80, 120, 110, 75, 4]);
  assert.ok(Math.abs(s.pct - 10) < 1e-9);
  assert.equal(Pure.monthSummary([5, 5]).pos, 50, '변화가 없으면 0 으로 나누지 않는다');
  assert.equal(Pure.monthSummary([5]), null);
});

test('모든 페이지가 interact 를 fx 보다 먼저 싣는다', () => {
  const dir = path.join(__dirname, '..', 'public');
  for (const h of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
    const s = fs.readFileSync(path.join(dir, h), 'utf8');
    const at = ['pure.js', 'interact.js', 'fx.js'].map((f) => s.indexOf(`<script src="${f}"`));
    assert.ok(at.every((x) => x > 0) && at[0] < at[1] && at[1] < at[2], `${h}: ${at}`);
    assert.ok(s.includes('href="interact.css"'), h);
  }
});
