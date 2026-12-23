/* 순수 로직 — 브라우저와 테스트가 같은 코드를 쓴다.
 *
 * 이 파일이 생긴 이유: 프론트 5,392줄에 직접 테스트가 하나도 없었다.
 * 로직이 전부 모듈 스코프에 묶여 있어 부를 수가 없었기 때문이다.
 * DOM·fetch·전역 상태를 건드리지 않는 것만 여기로 옮긴다 —
 * 그리면(render) 안 되고, 계산해서 **값을 돌려주기만** 한다.
 * 그리는 일은 각 페이지가 그대로 맡는다.
 *
 * 브라우저에서는 전역 Pure, Node 에서는 require 로 같은 객체를 얻는다. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pure = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── 종목 코드 형식 ──
   * 클라이언트와 서버가 각자 정규식을 들고 있다가 갈라졌다.
   * 국내 단축코드는 숫자 6자리만이 아니다 — 전환우선주 등은 끝에 영문이 붙는다(00104K).
   * \d{6} 으로 걸렀더니 검색으로는 고를 수 있는데 저장은 거부돼, 하나만 그런 코드여도
   * 다음 새로고침에 **두 종목 다** 기본값으로 초기화됐다. 이제 규칙은 여기 한 곳에만 있다. */
  const KR_CODE = /^\d[0-9A-Z]{5}$/i;        // 국내 단축코드 — 첫 글자는 늘 숫자다(안 보면 지수 'KOSDAQ' 도 6자라 종목이 된다)
  const PEAK_CODE = /^[A-Z0-9]{3,10}$/i;     // 전고대비 — 지수(KOSPI)와 종목을 함께 받는다
  const isKrCode = (v) => KR_CODE.test(String(v ?? ''));
  const isPeakCode = (v) => PEAK_CODE.test(String(v ?? ''));

  /* 'KR:000660' · 'US:AAPL.O' — 주소(?id=)로도 들어오는 값이라 형식이 맞을 때만 쓴다 */
  const isStockId = (v) => /^(KR:\d[0-9A-Z]{5}|US:[A-Za-z0-9.]{1,12})$/.test(String(v ?? ''));
  /* 다른 화면의 종목 이름 → 대시보드에서 바로 열기. 지수처럼 종목이 아니면 글자만 */
  const stockLink = (id, name) => (isStockId(id)
    ? `<a class="stock-link" href="/?id=${encodeURIComponent(id)}" title="대시보드에서 보기">${esc(name)}</a>` : esc(name));

  /* ── 지금 그 장이 열려 있나 ── inWindow = 시간대 안인가. 주말은 그 거래소의 요일로 본다 —
   * 한국 토요일 새벽은 뉴욕 금요일 오후라 미국장이 열려 있다. 휴장일은 서버가 준 상태(false)를 따르고, 모르면(null) 시간대로 추정한다. */
  function sessionOn(key, inWindow, { now = new Date(), krOpen = null, nxtOpen = null } = {}) {
    const weekend = (tz) => ['Sat', 'Sun'].includes(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(now));
    if (!inWindow) return false;
    if (key === 'us') return !weekend('America/New_York');
    return !weekend('Asia/Seoul') && (key === 'nxt' ? nxtOpen : krOpen) !== false;
  }

  /* ── 호가 폴링의 판단 ── 화면·타이머와 떼어 두어, 시계를 돌려 가며 확인할 수 있다.
   * 타이머는 늘 돌고 '지금 물어볼까'만 매번 정한다. 전에는 여는 순간 한 번만 판단해서
   * 08:50 에 열면 장이 시작돼도 안 켜졌고, 15:30 이 지나도 계속 물었고, 한 번 끊기면 되살아나지 않았다.
   * draw 는 성공하면 0, 실패하면 다음까지 쉴 시간(ms)을 돌려준다. */
  function makePoller({ isOpen, hidden, draw, now = Date.now }) {
    let wasOpen = isOpen(), busy = false, nextAt = 0;
    return async function tick() {
      if (busy || hidden() || now() < nextAt) return;
      const open = isOpen();
      if (!open && !wasOpen) return;            // 닫힌 장은 묻지 않는다 — 막 닫혔을 때 한 번만 더(마감 호가)
      busy = true;
      try { const wait = await draw(); if (wait) nextAt = now() + wait; else wasOpen = open; } finally { busy = false; }
    };
  }

  /* ── 프로필 값을 현재가 시점으로 맞추기 ──
   * 프로필은 10분 캐시라 그 안의 price 는 시세(5초)보다 낡다. 시총·PER·PBR 을 그대로 쓰면
   * 한 카드 안에서 현재가만 최신이고 나머지는 10분 전 가격 기준이 된다.
   * 주당값(EPS·BPS·주식수)은 장중에 안 변하므로 가격비만 곱해 같은 시점으로 맞춘다. */
  function liveFacts(p, q) {
    if (!p) return null;
    const k = p.price && q && q.price ? q.price / p.price : 1;
    return {
      marketCap: p.marketCap != null ? p.marketCap * k : null,
      per: p.per != null ? p.per * k : null,
      pbr: p.pbr != null ? p.pbr * k : null,
      upside: p.targetMean && q && q.price ? (p.targetMean / q.price - 1) * 100 : p.targetUpside,
    };
  }

  /* ── 긴 목록을 한 줄에 담기 ──
   * 저장 바는 화면 아래 고정이고 본문은 그만큼(90px)만 비워 둔다 — 한 줄 기준이다.
   * 사유를 전부 이으면 바가 두세 줄이 되어 본문을 덮는다. */
  const brief = (list, n) => {
    const arr = Array.isArray(list) ? list : [];
    const k = n == null ? 2 : n;
    return arr.slice(0, k).join(' · ') + (arr.length > k ? ` 외 ${arr.length - k}개` : '');
  };

  /* ── 데몬 시세 조회 실패율 ──
   * 로그가 실패만 남겨서 "20건 실패"가 3천 번 중인지 200번 중인지 알 수 없었다.
   * 분모 없는 실패 건수로는 나빠지고 있는지 판단할 수 없다.
   * 값만 계산해서 돌려준다 — 문구와 색은 페이지가 정한다. */
  function healthSummary(h, now) {
    if (!h || !Number(h.runs)) return null;
    const recent = String(h.recent || '');
    const recentFails = (recent.match(/0/g) || []).length;
    const t = now == null ? Date.now() : now;
    return {
      runs: Number(h.runs) || 0,
      fails: Number(h.fails) || 0,
      recentTotal: recent.length,
      recentFails,
      ratePct: recent.length ? (recentFails / recent.length) * 100 : 0,
      // 20% 넘으면 빨간불. 한 번이라도 실패했으면 회색, 전부 성공이면 초록
      level: recent.length && recentFails / recent.length >= 0.2 ? 'bad' : recentFails ? 'meh' : 'good',
      lastFailAgoMin: h.lastFailAt ? Math.round((t - h.lastFailAt) / 60000) : null,
      lastFailMsg: h.lastFailMsg || null,
    };
  }



  /* ── 표시 헬퍼 ──
   * 11개 페이지 스크립트가 각자 정의하고 있었다($ 11곳, esc 10곳, cls 8곳, pct 8곳).
   * 같은 것을 여러 번 적으면 갈라진다 — 실제로 pct 는 소수 자릿수가 3종으로 갈라져 있었다.
   * 여기 것은 전부 DOM 을 안 건드리므로 테스트가 직접 부를 수 있다. */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 등락 방향 클래스. null 은 'flat' — 모르는 값을 하락으로 칠하면 안 된다
  const cls = (v) => (v == null ? 'flat' : v > 0 ? 'up' : v < 0 ? 'down' : 'flat');

  // 부호는 −(U+2212). 하이픈은 숫자 옆에서 너무 짧아 마이너스로 안 읽힌다
  const pct = (v, d = 2) => (v == null || isNaN(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`);

  const money = (v) => (v == null ? '—'
    : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B`
    : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M`
    : `$${(v / 1e3).toFixed(0)}K`);

  const fmtKR = new Intl.NumberFormat('ko-KR');
  const fmtUS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ── 그리드 매매 — 칸 상태 ──
   * 시작가 이상에서 '사는' 칸(buyPx ≥ start)은 시작가에 진입해 보유 중으로 시작한다.
   * 새 그리드를 만들 때와 망가진 그리드를 복구할 때가 **같은 규칙**이어야 해서 여기 한 곳에 둔다. */
  function initialCellState(lower, upper, cells, start) {
    const step = (upper - lower) / cells;
    return Array.from({ length: cells }, (_, i) =>
      (Number.isFinite(start) && lower + step * i >= start ? { state: 'held', entryPx: start } : { state: 'cash' }));
  }

  // 칸을 계산할 수 있는가 — 범위가 성립하고 칸 수가 정수여야 한다
  function isUsableGrid(g) {
    return !!(g && g.id && Number.isFinite(g.lower) && Number.isFinite(g.upper) && g.upper > g.lower
      && Number.isInteger(g.cells) && g.cells >= 1 && g.cells <= 200 && Array.isArray(g.cellState)
      && g.cellState.length === g.cells);
  }

  /* 저장된(또는 가져온) 그리드를 엔진이 믿고 쓸 수 있는 모양으로.
   * 보유 종목은 불러올 때 normalize 로 꼼꼼히 정리하는데 그리드는 aid 만 고치고
   * "cellState 등 나머지 필드는 손대지 않았다". 그래서 cellState 가 없는 그리드가 하나라도 섞이면
   * 렌더러의 g.cellState.map 에서 터져 **그리드 탭 전체가 빈 화면**이 됐다. 백업 가져오기로 충분히 들어오는 경로다.
   * 원칙: 지우지 않고 고친다. 고칠 수 없는 것(범위 불성립)은 그대로 두고 화면에서만 따로 표시한다. */
  function repairGrid(raw) {
    if (!raw || typeof raw !== 'object') return { grid: raw, repaired: false };
    const num = (v) => (v == null || v === '' ? NaN : Number(v));
    const g = { ...raw,
      lower: num(raw.lower), upper: num(raw.upper), cells: num(raw.cells), qty: num(raw.qty), start: num(raw.start),
      fills: Array.isArray(raw.fills) ? raw.fills.filter((x) => x && typeof x === 'object') : [] };
    let repaired = !Array.isArray(raw.fills) || g.fills.length !== raw.fills.length
      || ['lower', 'upper', 'cells', 'qty', 'start'].some((k) => raw[k] != null && typeof raw[k] !== 'number');
    const rangeOk = g.id && Number.isFinite(g.lower) && Number.isFinite(g.upper) && g.upper > g.lower
      && Number.isInteger(g.cells) && g.cells >= 1 && g.cells <= 200;
    if (!rangeOk) return { grid: g, repaired };          // 범위를 모르면 칸을 만들 수 없다 — 손대지 않는다
    const ok = (c) => c && (c.state === 'cash' || (c.state === 'held' && Number.isFinite(Number(c.entryPx))));
    const src = Array.isArray(raw.cellState) ? raw.cellState : [];
    const rule = initialCellState(g.lower, g.upper, g.cells, g.start);
    g.cellState = rule.map((r, i) => (ok(src[i])
      ? (src[i].state === 'held' ? { state: 'held', entryPx: Number(src[i].entryPx) } : { state: 'cash' })
      : r));
    if (src.length !== g.cells || src.some((c) => !ok(c))) repaired = true;
    return { grid: g, repaired };
  }


  /* ── 오늘의 장 정리 ──
   * 글 요약은 AI 가 아니라 숫자에서 템플릿으로 만든다 (세력좌표의 대화체 문장과 같은 방식).
   * 틀릴 여지가 없고 비용이 0 이며, 여기 있으니 Node 테스트가 문장을 그대로 검사할 수 있다. */

  // 부호가 같은 연속 개수 — values[0] 이 가장 최근. 0 이나 null 을 만나면 끊는다
  function streak(values) {
    const a = Array.isArray(values) ? values : [];
    if (!a.length || a[0] == null || a[0] === 0) return 0;
    const sign = Math.sign(a[0]);
    let n = 0;
    for (const v of a) { if (v == null || Math.sign(v) !== sign) break; n++; }
    return n;
  }

  /* 서버가 준 연속일(어제까지)에 오늘을 더한다. 오늘 방향이 같으면 하루 더, 다르면 '끊겼다'.
   * 세력좌표가 어제까지만 세서 오늘 페이지는 8일, 세력좌표는 7일이라고 서로 다른 말을 했다. */
  function run(st, today) {
    const sign = Math.sign(today || 0);
    if (!st) return sign ? { direction: sign > 0 ? 'buy' : 'sell', days: 1, flipped: false } : null;
    if (!sign) return { ...st, flipped: false };
    const same = sign === (st.direction === 'buy' ? 1 : -1);
    return { direction: st.direction, days: st.days + (same ? 1 : 0), flipped: !same };
  }

  /* 1분 시세 [{t:'09:00', p}] 와 전일 종가로 시가·고가·저가·종가와 각각의 시각, 전일 대비 % 를 낸다.
   * '저가 마감'은 종가가 저가의 0.1% 안이면 — 정확히 같을 때만 치면 1틱 차이에 문장이 바뀐다. */
  function sessionStats(points, prevClose) {
    const ps = (Array.isArray(points) ? points : []).filter((x) => x && Number.isFinite(x.p));
    if (ps.length < 2 || !Number.isFinite(prevClose) || prevClose <= 0) return null;
    /* 봉의 시·고·저(o/h/l)가 있으면 그걸 쓴다. 분봉 종가(p)만 보면 09:00 봉의 종가를 시가로,
     * 분봉 종가 중 최대를 고가로 적게 된다 — 실측 6,977.46 vs 공식 고가 6,977.77. 정리 페이지에서 공식값과 다르면 안 된다. */
    let hi = { p: -Infinity, t: null }, lo = { p: Infinity, t: null };
    for (const x of ps) {
      const h = Number.isFinite(x.h) ? x.h : x.p, l = Number.isFinite(x.l) ? x.l : x.p;
      if (h > hi.p) hi = { p: h, t: x.t };
      if (l < lo.p) lo = { p: l, t: x.t };
    }
    const open = Number.isFinite(ps[0].o) ? ps[0].o : ps[0].p, close = ps[ps.length - 1].p;
    const pct = (v) => (v / prevClose - 1) * 100;
    return {
      prevClose, open, high: hi.p, low: lo.p, close,
      openT: ps[0].t, highT: hi.t, lowT: lo.t, closeT: ps[ps.length - 1].t,
      openPct: pct(open), highPct: pct(hi.p), lowPct: pct(lo.p), closePct: pct(close),
      rangePct: (hi.p - lo.p) / prevClose * 100,
      closeAtLow: (close - lo.p) / prevClose * 100 < 0.1,
      closeAtHigh: (hi.p - close) / prevClose * 100 < 0.1,
      n: ps.length,
    };
  }

  const fNum = (v) => v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fPct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`;
  const ampm = (t) => (t < '12:00' ? '오전' : '오후');

  /* "전일보다 1.1% 낮게 출발해 오전 10:12에 6,977.77(+0.52%)까지 반등했다가 오후 들어 내리며 6,803.90(−1.98%)에 저가 마감."
   * 규칙:
   *   출발  — 전일 대비 ±0.15% 안이면 '보합권', 아니면 높게/낮게
   *   사건  — 시가에서 0.3%p 넘게 움직인 고가·저가만 시간순으로. 시가 자체가 고가/저가면 사건이 아니다
   *   마감  — 저가/고가 마감이면 그렇게 말하고, 아니면 종가를 그대로 */
  function sessionNarrative(s, opts) {
    if (!s) return '';
    /* 장중(live)에는 '마감'이라고 하면 안 된다 — 마지막 봉은 종가가 아니라 현재가다.
     * 2026-12-22 오전 10시, 장이 열려 있는데 "5,209.43에 저가 마감"이라고 나왔다. */
    const live = !!(opts && opts.live);
    const o = s.openPct;
    const start = Math.abs(o) < 0.15 ? '보합권에서 출발해'
      : `전일보다 ${Math.abs(o).toFixed(1)}% ${o > 0 ? '높게' : '낮게'} 출발해`;

    const ev = [];
    if (s.highPct - s.openPct >= 0.3 && s.highT !== s.openT) {
      ev.push({ kind: 'high', t: s.highT, price: s.high, pct: s.highPct,
        v: o < 0 ? { past: '반등했', mid: '반등하며', attr: '반등한' } : { past: '올랐', mid: '오르며', attr: '오른' } });
    }
    if (s.openPct - s.lowPct >= 0.3 && s.lowT !== s.openT) {
      ev.push({ kind: 'low', t: s.lowT, price: s.low, pct: s.lowPct,
        v: o > 0 ? { past: '밀렸', mid: '밀리며', attr: '밀린' } : { past: '내렸', mid: '내리며', attr: '내린' } });
    }
    ev.sort((a, b) => (a.t < b.t ? -1 : 1));

    const closeStr = `${fNum(s.close)}(${fPct(s.closePct)})`;
    if (!ev.length) {
      const how = s.rangePct < 0.5 ? '큰 움직임 없이' : live ? '좁게 오르내리며' : '좁게 오르내리다';
      return `${start} ${how} ${live ? `지금 ${closeStr}.` : `${closeStr}로 마감.`}`;
    }
    const at = (e) => `${ampm(e.t)} ${e.t}에 ${fNum(e.price)}(${fPct(e.pct)})까지`;
    let out = start;
    for (let i = 0; i < ev.length - 1; i++) out += ` ${at(ev[i])} ${ev[i].v.past}다가`;
    const last = ev[ev.length - 1];
    // 저가·고가가 오전에 나왔으면 "오전 …까지 반등했다가 오전 들어"가 되어 어색하다
    const turn = last.t >= '12:00' ? '오후 들어 ' : ev.length > 1 ? '다시 ' : '';
    const edge = s.closeAtLow && last.kind === 'low' ? '저가' : s.closeAtHigh && last.kind === 'high' ? '고가' : null;
    if (edge) out += ` ${turn}${last.v.mid} ${live ? `지금 ${closeStr}, 오늘 ${edge} 부근.` : `${closeStr}에 ${edge} 마감.`}`;
    else out += ` ${at(last)} ${last.v.attr} 뒤 ${live ? `지금 ${closeStr}.` : `${closeStr}로 마감.`}`;
    return out;
  }

  // 억원 단위 → "3,214억" / "1.2조"
  const fEok = (v) => {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    return a >= 10000 ? `${(a / 10000).toFixed(1)}조` : `${Math.round(a).toLocaleString('ko-KR')}억`;
  };

  /* 시장 수급 한 줄 — "외국인 3,214억 순매도(3일 연속) · 기관 1,108억 순매수 · 개인 2,050억 순매수. 기관 안에선 연기금 +640억이 컸다." */
  function flowNarrative(m, streaks) {
    if (!m) return '';
    const who = [['외국인', m.foreign, streaks && streaks.foreign], ['기관', m.institution, streaks && streaks.institution], ['개인', m.individual, streaks && streaks.individual]];
    const parts = who.filter(([, v]) => v != null).map(([name, v, n]) =>
      `${name} ${fEok(v)} ${v >= 0 ? '순매수' : '순매도'}${n >= 2 ? `(${n}일 연속)` : ''}`);
    if (!parts.length) return '';
    let out = parts.join(' · ') + '.';
    const bd = (m.breakdown || []).filter((b) => b.value != null && b.value !== 0);
    if (bd.length) {
      const top = bd.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
      out += ` 기관 안에선 ${top.label} ${top.value > 0 ? '+' : '−'}${fEok(top.value)}이 가장 컸다.`;
    }
    return out;
  }

  /* ── 커서를 올렸을 때 보여줄 계산 (interact.js) ── */
  // 호가: 최우선 호가(0)부터 i 단계까지 쓸어 담으면 몇 주, 얼마인가. levels 는 좋은 가격 순
  function sweep(levels, i) {
    let qty = 0, amount = 0;
    for (const x of (Array.isArray(levels) ? levels : []).slice(0, i + 1)) {
      if (!Number.isFinite(x.p) || !Number.isFinite(x.v)) return null;   // 하나라도 모르면 누적은 틀린 숫자다
      qty += x.v; amount += x.p * x.v;
    }
    return qty ? { qty, amount, avg: amount / qty } : null;
  }
  // 수급: 같은 방향(사는 쪽/파는 쪽)끼리 모았을 때 내 비중 %
  function sideShare(values, i) {
    const v = values[i];
    if (!Number.isFinite(v) || v === 0) return null;
    const side = values.filter((x) => Number.isFinite(x) && Math.sign(x) === Math.sign(v)).reduce((s, x) => s + Math.abs(x), 0);
    return (Math.abs(v) / side) * 100;
  }
  // 한 달 종가 요약 — pos 는 최저 0 ~ 최고 100 사이 지금 위치
  function monthSummary(closes) {
    const a = (Array.isArray(closes) ? closes : []).filter(Number.isFinite);
    if (a.length < 2) return null;
    const lo = Math.min(...a), hi = Math.max(...a), last = a[a.length - 1];
    return { lo, hi, last, pct: (last / a[0] - 1) * 100, pos: hi === lo ? 50 : ((last - lo) / (hi - lo)) * 100, days: a.length };
  }

  // 일봉의 오늘 칸은 받아온 순간의 값이라 금방 낡는다. 마지막 날짜가 그 시장의 오늘이면 지금 가격으로 바꾼다.
  // 오늘 칸이 아직 없으면(장 시작 전) 만들지 않는다
  function withLive(m, price, today) {
    const n = m && Array.isArray(m.closes) ? m.closes.length : 0;
    if (!n || !Number.isFinite(price) || price <= 0 || (m.dates || [])[n - 1] !== today) return m;
    return { ...m, closes: [...m.closes.slice(0, -1), price], live: true };
  }
  // 큰 금액 — 반올림으로 '10,000억원'이 되지 않게 단위를 먼저 정한다
  const won = (v) => (v < 1e5 ? `${Math.round(v).toLocaleString('ko-KR')}원` : Math.round(v / 1e8) >= 1e4 ? `${(v / 1e12).toFixed(1)}조원`
    : Math.round(v / 1e4) >= 1e4 ? `${Math.round(v / 1e8).toLocaleString('ko-KR')}억원` : `${Math.round(v / 1e4).toLocaleString('ko-KR')}만원`);
  const usd = (v) => (v >= 999.95e6 ? `$${(v / 1e9).toFixed(1)}B` : v >= 999950 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString('en-US')}`);

  /* ── 평단 (내 자산) ── */
  // 지금 가격이 평단에 닿으려면 몇 % 움직여야 하나. +면 올라야 하고, −면 그만큼 여유가 있다
  const toAvg = (price, avg) => (price > 0 && avg > 0 ? (avg / price - 1) * 100 : null);
  // 거래세까지 내고 본전이 되려면. 세금은 판 금액에서 떼므로 평단보다 조금 더 올라야 한다
  const toEven = (price, avg, tax) => (price > 0 && avg > 0 && tax < 1 ? (avg / (price * (1 - tax)) - 1) * 100 : null);
  /* 산 기록·판 기록을 날짜 순서로 밟아 지금 평단을 낸다(이동평균법 — 증권사와 같은 방식).
   * 팔아도 평단은 그대로고, 판 뒤에 산 것은 '남은 수량'하고만 섞인다. 전에는 순서를 모르고 전부 평균 내서
   * 10주@100 → 5주 매도 → 10주@50 이 75 로 나왔다(증권사 66.67). 판 시점의 평단도 나중 매수에 따라 바뀌었다.
   * 날짜 없는 차수는 팔기 전에 산 것으로 본다 — 날짜 칸이 없던 때의 기록이 그대로 같은 값이 나오게. */
  function position(lots, sells) {
    const EPS = 1e-9, day = (x) => x.date || '';
    const buys = (lots || []).filter((l) => l.price > 0 && l.qty > 0), outs = (sells || []).filter((s) => s.qty > 0);
    const sum = (a) => a.reduce((n, x) => n + x.qty, 0), buyQty = sum(buys), sellQty = sum(outs);
    function walk(days, of) {
      let held = 0, cost = 0, avg = 0, ok = true; const soldAt = new Map();
      const buy = (b) => { held += b.qty; cost += b.price * b.qty; avg = cost / held; };
      const sell = (s) => {
        soldAt.set(s, avg); held -= s.qty;
        if (held < -EPS) ok = false;
        if (held < EPS) { held = 0; cost = 0; } else cost = avg * held;      // 다 팔면 다음 매수부터 새 평단
      };
      for (const d of days) {
        const b = of(buys, d), s = of(outs, d);
        // 같은 날이면 판 것부터(팔고 다시 산 경우). 들고 있던 것보다 많이 팔았으면 그날 산 것을 판 것이다
        if (d && held + EPS >= sum(s)) { s.forEach(sell); b.forEach(buy); } else { b.forEach(buy); s.forEach(sell); }
      }
      return { avg, ok, soldAt };
    }
    const oversold = sellQty > buyQty + EPS;
    let r = walk([...new Set([...buys, ...outs].map(day))].sort(), (a, d) => a.filter((x) => day(x) === d));
    const misordered = !r.ok && !oversold;                                   // 사기도 전에 판 날짜 — 날짜를 못 믿으니 빼고 센다
    if (!r.ok) r = walk([''], (a) => a);
    const left = buyQty - sellQty;
    return { avg: r.avg, qty: left > EPS ? left : 0, buyQty, sellQty, oversold, misordered, soldAt: r.soldAt };
  }
  // 추가 매수 뒤의 평단. qty 는 '지금 들고 있는' 수량이다 — 이미 판 주식은 평단에 끼지 않는다(이동평균법)
  function averageDown(avg, qty, addPrice, addQty) {
    if (![avg, qty, addPrice, addQty].every((x) => Number.isFinite(x) && x > 0)) return null;
    const q = qty + addQty, cost = avg * qty + addPrice * addQty, next = cost / q;
    return { avg: next, qty: q, cost, add: addPrice * addQty, change: (next / avg - 1) * 100 };
  }

  /* ── 세대 가드 ──
   * 탭·기간을 빠르게 바꾸면 느린 옛 응답이 나중에 도착해 새 화면을 덮는다.
   * (탭은 ETH 인데 BTC 캔들이 그려지는 식 — 실제로 idx·ram 에서 났던 버그다.)
   *
   * 곳곳에 `let xSeq = 0` 을 손으로 박다 보니 ram.js 는 통째로 빠져 있었다.
   * 빠뜨릴 수 없게 하나로 만든다: start() 로 번호를 받고, await 뒤에 current() 로 확인한다. */
  function makeGuard() {
    let n = 0;
    return {
      start() { return ++n; },
      current(token) { return token === n; },
    };
  }

  return { KR_CODE, PEAK_CODE, isKrCode, isPeakCode, isStockId, stockLink, sessionOn, makePoller, liveFacts, brief, healthSummary, makeGuard,
    esc, cls, pct, money, fmtKR, fmtUS,
    initialCellState, isUsableGrid, repairGrid,
    streak, sessionStats, sessionNarrative, flowNarrative, fEok,
    sweep, sideShare, monthSummary, withLive, won, usd,
    toAvg, toEven, averageDown, position, run };
}));
