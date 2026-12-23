/* '오늘'을 잘못 알아 생기던 거짓말들 — 휴장일 거래량, 장중 '확정치', 거꾸로 켜지던 미국장, 어제 시총에 붙은 '장중' */
const test = require('node:test');
const assert = require('node:assert');
const M = require('../metrics');
const A = require('../analysis');
const D = require('../lib/data');
const Pure = require('../public/pure.js');
const kst = (s) => new Date(`${s}:00+09:00`);

test('거래량 배수 — 맨 앞 일봉이 오늘 것일 때만 경과율로 보정한다', () => {
  const flat = Array(21).fill(1000), ratio = (now, newest) => M.volumeRatio(flat, { sessionProgress: M.sessionProgress(kst(now), newest) });
  assert.equal(ratio('2026-12-25T09:10', '2026-12-24'), 1);      // 성탄절 아침 — 39배였다
  assert.equal(ratio('2026-12-26T12:00', '2026-12-24'), 1);      // 토요일
  assert.equal(ratio('2026-12-23T12:15', '2026-12-23'), 2);      // 장중 절반 — 하루치면 2배 속도
  assert.equal(ratio('2026-12-23T16:30', '2026-12-23'), 1);
});

test('기관 7종이 다 채워져도 오늘 값이면 확정치라 하지 않는다', () => {
  const inst = A.ACTORS.filter((a) => a.group === 'inst').map((a, i) => [a.key, i - 3]);
  const rows = [{ date: '2026-12-23', breakdown: Object.fromEntries(inst) }];
  const on = (now) => { const s = A.institutionSplit(rows, kst(now)); return [s.provisional, s.isToday]; };
  assert.deepEqual([on('2026-12-23T10:45'), on('2026-12-24T08:00')], [[true, true], [false, false]]);
});

test('장 시간표 — 주말은 그 거래소의 요일로, NXT 는 NXT 상태로', () => {
  const on = (key, now, o) => Pure.sessionOn(key, true, { now: kst(now), ...o });
  assert.equal(on('us', '2026-12-26T02:00'), true, '한국 토요일 새벽 = 뉴욕 금요일');
  assert.equal(on('us', '2026-12-28T03:00'), false, '한국 월요일 새벽 = 뉴욕 일요일');
  assert.equal(on('nxt', '2026-12-23T16:00', { krOpen: false, nxtOpen: true }), true);
  assert.equal(on('nxt', '2026-12-25T16:00', { krOpen: false, nxtOpen: false }), false);
  assert.equal(on('kr', '2026-12-25T10:00', { krOpen: false }), false, '휴장일');
  assert.equal(on('kr', '2026-12-26T10:00'), false, '토요일');
  assert.equal(Pure.sessionOn('kr', false, { krOpen: true }), false);
});

test('전일 종가 — 시세가 찍힌 날보다 앞선 마지막 거래일', () => {
  const rows = [{ date: '20261221', close: 1 }, { date: '20261222', close: 2 }, { date: '20261224', close: 3 }];
  assert.deepEqual(['20261224', '20261223', '20261221', null].map((d) => D.prevCloseOf(rows, d)), [2, 2, null, null]);
});

test('오늘 행 — 장중인데 없으면 붙이고, 닫혀 있으면 만들지 않는다', () => {
  const old = [{ date: '20200102', open: 1, high: 1, low: 1, close: 1, volume: 5 }], today = D.ymd(new Date());
  assert.deepEqual(D.patchToday(old, 9, 'OPEN').map((r) => [r.date, r.close]), [['20200102', 1], [today, 9]]);
  assert.equal(D.patchToday(old, 9, 'CLOSED'), old); assert.equal(D.patchToday(old, 9), old);
  const same = D.patchToday([{ date: today, open: 5, high: 6, low: 4, close: 5, volume: 1 }], 9, 'OPEN');
  assert.deepEqual([same.length, same[0].close, same[0].high], [1, 9, 9]);
});
