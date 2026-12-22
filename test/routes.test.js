/* 라우트를 직접 부르거나 파일 사이 이름이 이어지는지 본다 — routes/ · lib/ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const realFetch = global.fetch;
test.afterEach(() => { global.fetch = realFetch; });
const json = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
async function call(file, route, query) {
  const r = require(path.join(ROOT, 'routes', file)).find((x) => x.path === route);
  let body;
  await r.handle({ req: { method: 'GET', headers: {} }, url: new URL(`http://x${route}?${query}`), p: route,
    res: { writeHead() {}, end(b) { body = JSON.parse(b); } } });
  return body;
}

test('/api/quotes 는 영문이 붙는 국내 종목(00104K)도 조회한다', async () => {
  // \d{6} 으로 걸러서, 검색해 추가할 수는 있는데 시세가 영영 '…' 였다
  let asked = '';
  global.fetch = async (u) => { asked = String(u); return json({ datas: [] }); };
  await call('market.js', '/api/quotes', 'ids=KR:005930,KR:00104K,KR:KOSDAQ,KR:12');
  assert.match(asked, /\/stock\/005930,00104K$/, `업스트림에 물은 주소: ${asked}`);
});

test('/api/sparks — 국내·미국·환율 세 가지 응답을 같은 모양으로, 실패한 종목은 빼고', async () => {
  // 라우트가 실패를 삼키므로, monthCloses 가 사라져도 화면은 조용히 그래프만 잃는다
  const asked = [];
  global.fetch = async (u) => {
    u = String(u); asked.push(u);
    if (u.includes('FX_USDKRW')) return json({ result: [{ localTradedAt: '2026-12-22', closePrice: '1,335.30' }, { localTradedAt: '2026-12-21', closePrice: '1,340.00' }] });   // 최신이 먼저 온다
    if (u.includes('/chart/foreign/item/FAIL')) throw new Error('업스트림 실패');
    if (u.includes('/chart/foreign/')) return json({ priceInfos: [{ localDate: '20261218', closePrice: 10 }, { localDate: '20261221', closePrice: 11.5 }] });
    return { ...json(null), text: async () => '[["날짜","시가","고가","저가","종가","거래량"],\n["20261221",1,9,1,5,100],\n["20261222",1,9,1,6,100]]' };
  };
  const { sparks, dates } = await call('market.js', '/api/sparks', 'ids=KR:00104K,US:TSTA.O,FX_USDKRW,US:FAIL.O,BAD,KR:12,US:../x');
  assert.deepEqual(sparks, { 'KR:00104K': [5, 6], 'US:TSTA.O': [10, 11.5], FX_USDKRW: [1340, 1335.3] });
  assert.deepEqual(dates, { 'KR:00104K': ['20261221', '20261222'], 'US:TSTA.O': ['20261218', '20261221'], FX_USDKRW: ['20261221', '20261222'] });
  assert.equal(asked.length, 4, '이상한 id 는 업스트림에 묻지도 않는다');
});

test('가져오는 이름은 상대 파일이 실제로 내보낸다', () => {
  // 아래 테스트는 '가져왔는가'만 본다. 내보내는 쪽에서 빠지면 undefined 를 가져와 드문 길에서 죽는다
  const bad = [];
  for (const dir of ['lib', 'routes']) for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
    for (const m of src.matchAll(/const\s+\{([^}]*)\}\s*=\s*require\('(\.[^']+)'\)/g)) {
      const mod = require(path.join(ROOT, dir, m[2]));
      for (const k of m[1].replace(/\/\/.*$/gm, '').split(',').map((x) => x.split(':')[0].trim()).filter(Boolean)) if (!(k in mod)) bad.push(`${dir}/${f}: ${k} ← ${m[2]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('파일을 가른 뒤에도 쓰는 이름은 모두 가져왔거나 선언했다', () => {
  // server.js 를 가를 때 cache 를 안 가져와서, 환율이 비는 순간에만 ReferenceError 가 났다.
  // 평소엔 안 지나가는 길이라 실행으로는 안 드러난다 — 그래서 글자로 본다
  const names = new Set([...Object.keys(require('../lib/core')), ...Object.keys(require('../lib/data')),
    'toss', 'analysis', 'M', 'KR_CODE', 'PEAK_CODE', 'sanitizeAlerts', 'fs', 'path', 'cache']);
  const missing = [];
  for (const dir of ['lib', 'routes']) for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    const src = fs.readFileSync(path.join(ROOT, dir, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
    const known = new Set();
    for (const m of src.matchAll(/(?:const|let|var)\s+\{([^}]*)\}/g)) m[1].split(',').forEach((x) => known.add(x.split(':').pop().split('=')[0].trim()));
    for (const m of src.matchAll(/(?:const|let|var|function)\s+([\w$]+)/g)) known.add(m[1]);
    for (const m of src.matchAll(/\[([\w$,\s]+)\]\s*=/g)) m[1].split(',').forEach((x) => known.add(x.trim()));
    for (const n of names) {
      if (!known.has(n) && new RegExp(`(?<![.\\w$'"/-])${n}(?=\\s*[.(\\[])`).test(src)) missing.push(`${dir}/${f}: ${n}`);
    }
  }
  assert.deepEqual(missing, []);
});
