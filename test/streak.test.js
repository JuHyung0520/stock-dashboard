/* 연속 매수·매도일 — 오늘 페이지(Pure.streak)와 세력좌표(metrics.streak + Pure.run)가 같은 말을 해야 한다 */
const test = require('node:test');
const assert = require('node:assert');
const Pure = require('../public/pure.js');
const M = require('../metrics');
const A = require('../analysis');

test('두 화면의 연속일이 같다', () => {
  for (const s of [[5, 3, 2, 1, -1], [5, 3, -2, 1], [-1, -4, -2, -9, 3, 1]]) {
    assert.equal(Pure.run(M.streak(s), s[0]).days, Pure.streak(s), JSON.stringify(s));
  }
});

test('오늘 방향이 바뀌면 어제까지의 연속일과 반전 표시', () => {
  assert.deepEqual(Pure.run(M.streak([5, -1, -2, -3, 4]), 5), { direction: 'sell', days: 3, flipped: true });
});

test('오늘 값이 아직 없으면 어제까지 — 하루를 빼먹지 않는다', () => {
  assert.deepEqual(Pure.run(M.streak([null, 2, 3, -1]), null), { direction: 'buy', days: 2, flipped: false });
});

test('판정 문장 — 순매도 제목 밑에 "순매수 N일째"를 붙이지 않는다', () => {
  const p = (today, streak) => [{ key: 'individual', label: '개인', group: 'main', today, streak }];
  assert.match(A.verdict(p(-900, { direction: 'buy', days: 5 })).detail, /순매수 5일 뒤 반전/);
  assert.match(A.verdict(p(900, { direction: 'buy', days: 5 })).detail, /순매수 6일째/);
});
