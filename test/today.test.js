/* /api/today 라우트를 직접 부른다 — routes/today.js
 *
 * 문장 함수는 테스트가 있었는데도 "장중인데 마감"이 나갔다. 라우트가 장 상태를 함수에 안 넘긴 게 원인이라
 * 함수만 검사해서는 잡을 수 없었다. 그래서 가짜 네이버 응답을 물려 라우트의 최종 응답을 본다. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const realFetch = global.fetch;
const fresh = () => { for (const k of Object.keys(require.cache)) if (k.startsWith(ROOT) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k]; };
test.afterEach(() => { global.fetch = realFetch; fresh(); });

const json = (body, status = 200) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
const bar = (hhmm, p) => ({ localDateTime: `20261222${hhmm}00`, currentPrice: p, openPrice: p, highPrice: p, lowPrice: p, accumulatedTradingVolume: 1 });

async function getToday(marketStatus) {
  fresh();
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/realtime/domestic/index/')) {
      return json({ datas: ['KOSPI', 'KOSDAQ'].map((id) => ({ itemCode: id, closePriceRaw: '5209.43', compareToPreviousClosePriceRaw: '-80.97',
        compareToPreviousPrice: { name: 'FALLING' }, fluctuationsRatioRaw: '-1.53', marketStatus })) });
    }
    if (u.includes('/minute')) return json([bar('0900', 5261.63), bar('0904', 5289.79), bar('0957', 5204.96), bar('0959', 5209.43)]);
    return json({ error: 'down' }, 500);   // 수급·랭킹이 다 죽어도 지수 정리는 나와야 한다
  };
  let status, body;
  await require('../routes/today.js')[0].handle({ res: { writeHead: (s) => { status = s; }, end: (b) => { body = JSON.parse(b); } } });
  assert.equal(status, 200);
  return body;
}

test('장중이면 두 지수 모두 현재형으로 말한다', async () => {
  for (const ix of (await getToday('OPEN')).indices) {
    assert.ok(!/마감/.test(ix.narrative), `장중인데: ${ix.narrative}`);
    assert.match(ix.narrative, /지금 5,209\.43/);
  }
});

test('장이 끝나면 마감으로 말한다', async () => {
  for (const ix of (await getToday('CLOSE')).indices) assert.match(ix.narrative, /5,209\.43\(−1\.53%\)에 저가 마감\.$/);
});

test('수급·랭킹이 다 실패해도 지수 정리는 나온다', async () => {
  const d = await getToday('OPEN');
  assert.equal(d.indices.length, 2);
  assert.ok(d.indices[0].stats && d.indices[0].points.length === 4);
  assert.equal(d.rankings.amount, null);
});
