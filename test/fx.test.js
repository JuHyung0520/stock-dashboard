/* 효과(fx) — public/fx.css · fx.js
 *
 * 빛과 색을 얹는 효과는 눈으로 보면 늘 괜찮아 보인다. 첫 버전은 224개 조합 중 48개가 4.5:1 에 못 미쳤다
 * (빛이 비친 카드 위의 등락 숫자, 라이트 모드의 등락률 칸). 그래서 fx.css 에 적힌 값을 읽어 직접 겹쳐 계산한다. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const TOKENS = read('tokens.css'), FX = read('fx.css');
const decls = (css, sel) => {
  const out = {};
  for (let i = 0; (i = css.indexOf(`${sel} {`, i)) !== -1; i++) {
    for (const m of css.slice(i, css.indexOf('}', i)).matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  }
  return out;
};
const tokensFor = (p, theme) => Object.assign({}, decls(TOKENS, ':root'),
  theme === 'light' ? decls(TOKENS, ':root[data-theme="light"]') : {},
  p === 'default' ? {} : decls(TOKENS, `:root[data-palette="${p}"]`),
  p !== 'default' && theme === 'light' ? decls(TOKENS, `:root[data-theme="light"][data-palette="${p}"]`) : {});
const fxFor = (theme) => Object.fromEntries(Object.entries(Object.assign({}, decls(FX, ':root'),
  theme === 'light' ? decls(FX, ':root[data-theme="light"]') : {})).map(([k, v]) => [k, parseFloat(v) / 100]));

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((x, i) => x * t + b[i] * (1 - t));
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

for (const p of ['default', 'slate', 'mocha', 'violet', 'ocean', 'forest', 'rose']) for (const theme of ['dark', 'light']) {
  test(`효과 대비 — ${p}/${theme}`, () => {
    const t = tokensFor(p, theme), f = fxFor(theme), c = (k) => rgb(t[k]);
    const low = [];
    const check = (what, fg, bg) => { const r = ratio(fg, bg); if (r < 4.5) low.push(`${what} ${r.toFixed(2)}`); };
    for (const mood of ['up', 'down']) {
      const lit = mix(c(mood), c('bg'), f['fx-glow']);                       // 빛이 가장 센 맨 위
      check(`깊이감 메뉴(${mood})`, c('text-faint'), mix(c('bg'), lit, f['fx-nav']));
      const card = mix(c('text'), mix(c('panel'), lit, f['fx-glass']), f['fx-top']);
      for (const k of ['text-faint', 'text-dim', 'up', 'down', 'accent']) check(`깊이감 카드(${mood}) --${k}`, c(k), card);
    }
    for (const k of ['text', 'text-dim', 'up', 'down']) check(`정보창 --${k}`, c(k), c('panel-2'));
    const selected = mix(c('accent'), c('panel'), theme === 'light' ? 0.06 : 0.035);
    const [, tr, tg, tb, ta] = t['tint-active'].match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/).map(Number);
    const hovered = mix([tr, tg, tb], c('panel'), ta);                     // 커서를 올린 줄
    for (const k of ['up', 'down']) for (const [on, base] of [['판', c('panel')], ['선택된 행', selected], ['커서 올린 행', hovered]]) {
      check(`그래프 등락률 칸(${on}) --on-${k}-tint`, c(`on-${k}-tint`), mix(c(k), base, f['fx-heat']));
    }
    assert.deepEqual(low, []);
  });
}

test('시스템 추종 라이트와 수동 라이트의 효과 값이 같다', () => {
  assert.deepEqual(decls(FX, ':root:not([data-theme="dark"])'), decls(FX, ':root[data-theme="light"]'));
});

const HTMLS = fs.readdirSync(path.join(__dirname, '..', 'public')).filter((x) => x.endsWith('.html'));
const NAV = read('nav.js');
const NAMES = [...NAV.match(/const FXS = \[([\s\S]*?)\];/)[1].matchAll(/v: '(\w+)'/g)].map((m) => m[1]);
const DEFAULT = NAV.match(/const FX_DEFAULT = '(\w+)'/)[1];

test('효과 이름이 nav · fx.css · fx.js 에서 같다', () => {
  assert.deepEqual([...NAMES].sort(), ['depth', 'glance', 'live', 'none']);
  assert.ok(NAMES.includes(DEFAULT));
  for (const v of NAMES.filter((x) => x !== 'none')) {
    assert.ok(FX.includes(`[data-fx="${v}"]`), `fx.css 에 ${v} 가 없다`);
    assert.ok(read('fx.js').includes(`'${v}'`), `fx.js 에 ${v} 가 없다`);
  }
});

// 첫 화면이 그려지기 전에 도는 한 줄을 진짜로 돌려 본다. nav.js 와 어긋나면 새로고침 때 깜빡인다
test('부트스트랩이 고른 효과를 그대로 켠다 — 12페이지', () => {
  const boot = (html, getItem) => {
    const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((c) => c.includes('fx-v1'));
    const dataset = {};
    vm.runInNewContext(code, { document: { documentElement: { dataset } }, localStorage: { getItem } });
    return dataset.fx;
  };
  for (const h of HTMLS) {
    const html = read(h), saved = (v) => boot(html, (k) => (k === 'fx-v1' ? v : null));
    assert.equal(saved(null), DEFAULT, `${h}: 고른 적 없음`);
    assert.equal(saved('default'), DEFAULT, `${h}: 예전 저장값`);
    for (const v of NAMES) assert.equal(saved(v), v === 'none' ? undefined : v, `${h}: ${v}`);
    assert.equal(boot(html, () => { throw new Error('막힘'); }), DEFAULT, `${h}: 저장소가 막힌 브라우저`);
  }
});
