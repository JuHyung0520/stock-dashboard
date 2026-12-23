/* 호가 폴링 — 시계를 돌려 가며 '언제 묻는가'만 본다. 네 경우 모두 실제로 겪은 고장이다 */
const test = require('node:test');
const assert = require('node:assert');
const Pure = require('../public/pure.js');
const at = (h, m) => (h * 60 + m) * 60000;

async function run(from, to, { hidden = () => false, fail = () => 0 } = {}) {
  let t = from; const calls = [];
  const tick = Pure.makePoller({ now: () => t, isOpen: () => t >= at(9, 0) && t < at(15, 30), hidden: () => hidden(t), draw: async () => { calls.push(t); return fail(t); } });
  for (; t < to; t += 2000) await tick();
  return calls;
}

test('08:50 에 열어 두면 09:00 에 켜진다', async () => {
  const c = await run(at(8, 50), at(9, 10));
  assert.deepEqual([c[0], c.length], [at(9, 0), 300]);
});

test('15:30 이 지나면 마감 호가를 한 번 더 받고 멈춘다', async () => {
  const c = await run(at(15, 29), at(16, 0));
  assert.deepEqual([c.length, c.at(-1)], [31, at(15, 30)]);
});

test('마감 호가를 받다 실패하면 받을 때까지만 다시 묻는다', async () => {
  const c = await run(at(15, 29), at(16, 0), { fail: (t) => (t >= at(15, 30) && t < at(15, 30) + 9000 ? 5000 : 0) });
  assert.equal(c.filter((t) => t >= at(15, 30)).length, 3);
});

test('한 번 끊겨도 되살아난다 — 5초 쉬고 다시, 막혔을 땐 1분에 한 번', async () => {
  const c = await run(at(10, 0), at(10, 1), { fail: (t) => (t < at(10, 0) + 6000 ? 5000 : 0) });
  assert.deepEqual(c.slice(0, 4).map((t) => t - at(10, 0)), [0, 6000, 8000, 10000]);
  assert.equal((await run(at(10, 0), at(10, 10), { fail: () => 60000 })).length, 10);
});

test('화면을 숨긴 동안에는 묻지 않고, 돌아오면 이어서 묻는다', async () => {
  const c = await run(at(10, 0), at(10, 3), { hidden: (t) => t >= at(10, 1) && t < at(10, 2) });
  assert.equal(c.some((t) => t >= at(10, 1) && t < at(10, 2)), false);
  assert.equal(c.length, 60);
});

test('앞 요청이 안 끝났으면 겹쳐 묻지 않는다', async () => {
  let n = 0, free; const tick = Pure.makePoller({ now: () => 0, isOpen: () => true, hidden: () => false, draw: () => { n += 1; return new Promise((r) => { free = r; }); } });
  const first = tick(); await tick(); assert.equal(n, 1);
  free(0); await first; tick(); assert.equal(n, 2);
});

test('종목 링크 — 형식이 맞는 것만 링크가 되고, 이름은 글자로만 들어간다', () => {
  assert.match(Pure.stockLink('KR:000660', 'SK하이닉스'), /^<a class="stock-link" href="\/\?id=KR%3A000660"/);
  assert.equal(Pure.stockLink('KR:KOSPI', '코스피'), '코스피');
  assert.equal(Pure.stockLink('KR:000660"><img>', '<b>'), '&lt;b&gt;');
  assert.deepEqual(['US:AAPL.O', 'US:BRKb', 'KR:00104K', 'javascript:1', '', null].map(Pure.isStockId), [true, true, true, false, false, false]);
});
