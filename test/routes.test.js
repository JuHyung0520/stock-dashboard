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
