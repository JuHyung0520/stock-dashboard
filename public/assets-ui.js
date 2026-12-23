/* 보유 자산 조작 — 행 이벤트, 계좌 관리, 거래세 탭, 종목 검색·추가, 백업(내보내기·가져오기).
 *
 * assets.js 가 1,025줄 한 덩어리라 구획 단위로 갈랐다. 모두 클래식 스크립트라
 * 최상위 선언을 서로 공유한다(같은 전역 렉시컬 환경) — 같은 이름을 두 파일에 선언하면 즉사한다. */

/* ── 이벤트 (위임) ── */
$('#holdingsBody').addEventListener('click', (e) => {
  const holdingEl = e.target.closest('.holding');
  if (!holdingEl) return;
  const key = holdingEl.dataset.key;
  const h = findByKey(key);
  if (!h) return;

  if (e.target.closest('[data-add-lot]')) {
    h.lots.push({ price: 0, qty: 0, ...((h.sells || []).length ? { date: dayNow() } : {}) });   // 판 적이 있으면 '팔고 나서 산 것'이 보통이다
    save(); reopen(key); return;
  }
  if (e.target.closest('[data-add-sell]')) {
    h.sells = h.sells || [];
    h.sells.push({ price: 0, qty: 0, date: dayNow() });
    save(); reopen(key); return;
  }
  const delLot = e.target.closest('[data-del-lot]');
  if (delLot) { dropLine(key, 'lots', +delLot.dataset.delLot, '매수 차수'); return; }
  const delSell = e.target.closest('[data-del-sell]');
  if (delSell) { dropLine(key, 'sells', +delSell.dataset.delSell, '매도 기록'); return; }
  if (e.target.closest('[data-del-holding]')) {
    if (!confirm(`${h.name}${state.activeAid === 'all' ? ` (${accName(h.aid)})` : ''} 을(를) 삭제할까요? 입력한 차수·매도 기록이 함께 지워져요.`)) return;
    state.holdings = state.holdings.filter((x) => keyOf(x) !== key);
    save(); forceRender(); return;
  }
  if (e.target.closest('[data-avg-calc]')) { AvgDown.open(key); return; }
  if (e.target.closest('[data-toggle]')) {
    state.openKey = state.openKey === key ? null : key;
    forceRender();
  }
});

/* ✕ 는 작아서 빗나가기 쉬운데, 잃는 것은 다시 만들기 가장 어려운 기록이다. 매번 묻는 대신 되돌릴 수 있게 한다 */
function dropLine(key, kind, i, what) {
  const h = findByKey(key), [gone] = h[kind].splice(i, 1);
  save(); reopen(key);
  if (!gone || !(gone.price || gone.qty)) return;      // 빈 줄은 되돌릴 것도 없다
  toast(`${h.name} ${what} 삭제됨`, () => {
    const cur = findByKey(key); if (!cur) return;
    cur[kind] = cur[kind] || []; cur[kind].splice(Math.min(i, cur[kind].length), 0, gone);
    save(); reopen(key);
  });
}

// 구조가 바뀐 뒤엔 커서 가드를 무시하고 반드시 다시 그린다.
// 그리드 탭이 열려 있으면 그쪽도 계좌 필터가 바뀌므로 같이 갱신한다.
function forceRender() {
  renderAccounts(); renderSummary(); renderHoldings();
  if (!$('#gridPanel').hidden) renderGrids();
  AvgDown.refresh();
}
function reopen(key) { state.openKey = key; forceRender(); }

// 입력 반영 — input 이벤트로 즉시 재계산 (렌더는 blur에서, 커서 유지)
$('#holdingsBody').addEventListener('input', (e) => {
  const holdingEl = e.target.closest('.holding');
  if (!holdingEl) return;
  const h = findByKey(holdingEl.dataset.key);
  if (!h) return;
  const t = e.target;
  const v = t.type === 'date' ? t.value : parseFloat(t.value) || 0;
  if (t.dataset.lotPrice != null) h.lots[+t.dataset.lotPrice].price = v;
  else if (t.dataset.lotQty != null) h.lots[+t.dataset.lotQty].qty = v;
  else if (t.dataset.lotDate != null) h.lots[+t.dataset.lotDate].date = t.value;
  else if (t.dataset.sellPrice != null) h.sells[+t.dataset.sellPrice].price = v;
  else if (t.dataset.sellQty != null) h.sells[+t.dataset.sellQty].qty = v;
  else if (t.dataset.sellDate != null) h.sells[+t.dataset.sellDate].date = t.value;
  if (!h.firstBuyDate && h.lots.some((l) => l.qty > 0)) h.firstBuyDate = dayNow();
  save();
  renderSummary(); patchHoldings();   // 입력칸은 두고 숫자만 — 전체를 다시 그리면 커서가 날아간다
});
$('#holdingsBody').addEventListener('focusout', (e) => {
  // blur 직후엔 activeElement가 body로 빠지므로 render()의 커서 가드에 걸리지 않는다.
  // 다만 같은 패널 안 다른 입력으로 옮겨가는 중이면 가드가 걸려 재렌더를 건너뛴다 — 의도된 동작.
  if (e.target.matches('input')) setTimeout(render, 0);
});

/* ── 다른 탭에서 바뀌면 이 탭도 따라간다 ── 이 이벤트는 '다른' 탭에서만 온다 — 사용자의 손은 여기에 없으므로 다시 그려도 된다 */
addEventListener('storage', (e) => {
  if (e.key === 'assets-v2' && e.newValue && adopt(e.newValue)) { paintTax(); forceRender(); }
  if (e.key === 'grids-v1') { grids = loadGrids(); renderGrids(); }
});

/* ── 계좌 관리 ── */
$('#accountBar').addEventListener('click', (e) => {
  const chip = e.target.closest('.acc');
  if (chip) {
    state.activeAid = chip.dataset.aid;
    state.openKey = null;
    save(); forceRender(); return;
  }
  if (e.target.id === 'accAdd') {
    const name = prompt('계좌 이름 (예: ISA, 연금저축)');
    if (!name?.trim()) return;
    const aid = uid('a');
    state.accounts.push({ aid, name: name.trim() });
    state.activeAid = aid;
    save(); forceRender(); return;
  }
  if (e.target.id === 'accRename') {
    const a = state.accounts.find((x) => x.aid === state.activeAid);
    if (!a) return;
    const name = prompt('새 이름', a.name);
    if (!name?.trim()) return;
    a.name = name.trim();
    save(); forceRender(); return;
  }
  if (e.target.id === 'accDel') {
    if (state.accounts.length <= 1) { alert('계좌가 하나뿐이라 삭제할 수 없어요.'); return; }
    const a = state.accounts.find((x) => x.aid === state.activeAid);
    const n = state.holdings.filter((h) => h.aid === a.aid).length;
    const other = state.accounts.find((x) => x.aid !== a.aid);
    const dupCount = state.holdings.filter((h) => h.aid === a.aid
      && state.holdings.some((x) => x.aid === other.aid && x.id === h.id)).length;
    if (!confirm(n
      ? `${a.name} 계좌를 삭제하면 보유 ${n}종목이 '${other.name}'으로 옮겨집니다.`
        + (dupCount ? `\n그중 ${dupCount}종목은 '${other.name}'에 이미 있어 차수·매도 기록이 합쳐집니다(평단이 다시 계산됩니다).` : '')
        + `\n계속할까요?`
      : `${a.name} 계좌를 삭제할까요?`)) return;
    /* 보유 데이터는 지우지 않고 다른 계좌로 옮긴다 — 계좌 삭제로 기록이 사라지면 안 된다.
     * 옮겨갈 계좌에 같은 종목이 이미 있으면 차수·매도 기록을 합친다.
     * (한 계좌에 같은 종목이 두 줄로 남으면 평단이 둘로 갈려 읽을 수 없다) */
    for (const h of state.holdings.filter((x) => x.aid === a.aid)) {
      const dup = state.holdings.find((x) => x.aid === other.aid && x.id === h.id);
      if (dup) {
        // 값이 0인 줄은 '아직 입력 중'일 수 있다 — 병합 과정에서 말없이 지우지 않는다
        const merged = [...dup.lots, ...h.lots];
        const real = merged.filter((l) => l.price > 0 || l.qty > 0);   // 완전히 빈 줄만 버린다 — 평단만 적어둔 '입력 중' 줄은 남긴다
        dup.lots = real.length ? real : [{ price: 0, qty: 0 }];
        dup.sells = [...(dup.sells || []), ...(h.sells || [])];
        // 보유 기간(APR 계산 기준)은 더 이른 쪽을 남긴다
        if (h.firstBuyDate && (!dup.firstBuyDate || h.firstBuyDate < dup.firstBuyDate)) dup.firstBuyDate = h.firstBuyDate;
        h.__merged = true;
      } else {
        h.aid = other.aid;
      }
    }
    state.holdings = state.holdings.filter((h) => !h.__merged);

    // 그리드도 같이 옮긴다. 안 옮기면 삭제된 계좌 소속으로 남아
    // 어느 계좌 탭에서도 안 보이고, 사용자는 사라진 줄 알고 같은 걸 새로 만든다.
    let moved = 0;
    for (const g of grids) if (g.aid === a.aid) { g.aid = other.aid; moved++; }
    if (moved) saveGrids();

    state.accounts = state.accounts.filter((x) => x.aid !== a.aid);
    state.activeAid = 'all';
    save(); forceRender();
  }
});

/* ── 거래세 탭 ── */
function paintTax() {
  document.querySelectorAll('#taxTabs .tab').forEach((b) => b.classList.toggle('active', parseFloat(b.dataset.tax) === state.taxRate));
  const now = AssetCalc.taxOn(dayNow()), off = state.taxRate > 0 && state.taxRate !== now;
  $('#taxNote').innerHTML = `거래세는 지금 다 팔 때를 가정해 평가손익에서 빼요. 이미 판 기록은 판 해의 세율로 계산해요. ETF·미국 종목은 없어요.${
    off ? ` <b class="warn">지금 파는 주식의 세율은 ${now}%인데 ${state.taxRate}%가 골라져 있어요.</b>` : ''}`;
}
paintTax();
$('#taxTabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (!b) return;
  state.taxRate = parseFloat(b.dataset.tax);
  save(); paintTax(); render();
});

/* ── 검색 → 종목 추가 (대시보드와 같은 UX + 키보드) ── */
const searchInput = $('#searchInput');
const searchResults = $('#searchResults');
let searchTimer = null, searchSeq = 0, searchIdx = -1;

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (!q) { ++searchSeq; searchResults.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq;
    try {
      const { results } = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeq) return;
      searchIdx = -1;
      searchResults.innerHTML = results.length ? results.slice(0, 8).map((r) => {
        // '추가됨' 판정은 현재 계좌 기준 — 다른 계좌에 있다고 못 넣을 이유가 없다
        const targetAid = state.activeAid === 'all' ? state.accounts[0].aid : state.activeAid;
        const added = state.holdings.some((h) => h.aid === targetAid && h.id === r.id);
        return `<button class="search-item" data-add='${esc(JSON.stringify(r))}' ${added ? 'disabled' : ''}>
          <span class="badge ${r.id.startsWith('KR') ? 'kr' : 'us'}">${r.isEtf ? 'ETF' : r.id.startsWith('KR') ? '국내' : '미국'}</span>
          <span>${esc(r.name)}</span><span class="si-code">${esc(r.code)}</span>
          ${added ? '<span class="si-added">추가됨</span>' : ''}</button>`;
      }).join('') : '<div class="search-empty">검색 결과 없음</div>';
      searchResults.hidden = false;
    } catch {}
  }, 250);
});

searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { ++searchSeq; searchResults.hidden = true; searchInput.blur(); return; }
  if (searchResults.hidden) return;
  const items = [...searchResults.querySelectorAll('.search-item:not([disabled])')];
  if (!items.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    searchIdx = e.key === 'ArrowDown' ? (searchIdx + 1) % items.length : (searchIdx - 1 + items.length) % items.length;
    items.forEach((el, i) => el.classList.toggle('active', i === searchIdx));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    (items[searchIdx] || items[0]).click();
  }
});

searchResults.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-add]');
  if (!btn || btn.disabled) return;
  const r = JSON.parse(btn.dataset.add);
  // '전체' 보기에서 추가하면 첫 계좌로 들어간다
  const aid = state.activeAid === 'all' ? state.accounts[0].aid : state.activeAid;
  const h = { hid: uid('h'), aid, id: r.id, name: r.name, isEtf: !!r.isEtf, lots: [{ price: 0, qty: 0 }], sells: [] };
  state.holdings.push(h);
  save();
  searchResults.hidden = true;
  searchInput.value = '';
  state.openKey = keyOf(h);   // 추가하면 바로 입력할 수 있게 펼친다
  refreshQuotes();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.searchbox')) { searchResults.hidden = true; gridSearchResults.hidden = true; }
});

/* ── 백업 ── */
const LISTS = { 'watchlist-v1': '관심종목', 'etf-v1': 'ETF', 'peak-codes-v1': '전고대비', 'mcap-picks-v1': '시총비교' };   // 다른 화면의 목록도 같이 담는다
function paintBackupAge() {
  const at = localStorage.getItem('assets-export-at'), days = at ? Math.round((new Date(dayNow()) - new Date(at)) / 86400000) : null;
  $('#backupAge').textContent = days == null ? '아직 백업한 적 없음 ·' : `마지막 백업 ${days <= 0 ? '오늘' : `${days}일 전`} ·`;
}
paintBackupAge();
/* 덮어쓰기 전에 지금 것을 남긴다. 최근 3개만 — 계속 쌓이면 저장 공간이 차서 정작 저장이 실패한다 */
function keepCopy(key) {
  const raw = localStorage.getItem(key); if (!raw) return;
  const old = Object.keys(localStorage).filter((k) => k.startsWith(`${key}-backup-2`)).sort();
  for (const k of old.slice(0, Math.max(0, old.length - 2))) localStorage.removeItem(k);
  try { localStorage.setItem(`${key}-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`, raw); } catch { /* 용량 초과 시 백업 생략 */ }
}
const countOf = (d) => `종목 ${d.holdings.length}개 · 매수 ${d.holdings.reduce((n, h) => n + h.lots.filter((l) => l.qty > 0).length, 0)}건 · 매도 ${d.holdings.reduce((n, h) => n + (h.sells || []).length, 0)}건 · 계좌 ${d.accounts.length}개`;
$('#exportBtn').addEventListener('click', () => {
  /* 그리드를 반드시 포함한다 — 전에는 빠져 있어서 "백업했다"고 믿고
   * 그리드 체결 기록을 잃을 수 있었다. */
  const payload = {
    v: 2, taxRate: state.taxRate, accounts: state.accounts,
    holdings: state.holdings, grids: tryParse(localStorage.getItem('grids-v1')) || [],
    lists: Object.fromEntries(Object.keys(LISTS).map((k) => [k, tryParse(localStorage.getItem(k))]).filter(([, v]) => Array.isArray(v))),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `assets-${dayNow()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  try { localStorage.setItem('assets-export-at', dayNow()); } catch { /* 날짜를 못 적어도 백업은 됐다 */ }
  paintBackupAge();
});
$('#importBtn').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.holdings)) throw new Error('형식이 다름');
    // v1 파일(계좌 없음)도 그대로 받아서 마이그레이션한다
    const norm = normalize(d.v === 2 ? d : migrateV1toV2(d));

    /* ⚠️ 그리드 처리가 가장 위험한 지점이다.
     * 내보내기는 그리드가 하나도 없던 시점에도 `grids: []` 를 넣는다. 그 파일을 몇 달 뒤
     * 가져오면 빈 배열이 '유효한 값'으로 통과해 그동안 쌓은 체결 기록을 전멸시킨다.
     * 게다가 확인창이 그리드를 언급조차 하지 않아 사용자는 종목만 덮어쓰는 줄 안다.
     * → 그리드 증감을 확인창에 명시하고, 덮어쓰기 전에 현재 그리드를 따로 백업한다. */
    const curGrids = tryParse(localStorage.getItem('grids-v1')) || [];
    const fileGrids = Array.isArray(d.grids) ? d.grids : null;
    const gridLine = fileGrids === null
      ? `\n· 그리드: 파일에 없음 → 현재 ${curGrids.length}개 그대로 둡니다`
      : `\n· 그리드: 현재 ${curGrids.length}개 → 파일의 ${fileGrids.length}개로 교체`
        + (curGrids.length && !fileGrids.length ? '  ⚠️ 지금 있는 그리드가 전부 사라집니다' : '');

    const dropLine = norm.dropped > 0 ? `\n· 형식이 잘못된 ${norm.dropped}건은 제외됩니다` : '';
    const lists = Object.entries(d.lists && typeof d.lists === 'object' ? d.lists : {}).filter(([k, v]) => Object.hasOwn(LISTS, k) && Array.isArray(v));
    const listLine = lists.length ? `\n· ${lists.map(([k]) => LISTS[k]).join('·')} 목록도 파일 것으로 바꿉니다` : '';
    if (!confirm(`지금: ${countOf(state)}\n파일: ${countOf(norm)}${gridLine}${listLine}${dropLine}\n\n지금 데이터를 파일 것으로 바꿉니다. 계속할까요?`)) return;
    const before = Object.fromEntries(['assets-v2', 'grids-v1', ...lists.map(([k]) => k)].map((k) => [k, localStorage.getItem(k)]));

    // 되돌릴 길을 남긴다 — 전에는 그리드만 남기고 정작 보유 기록은 그냥 덮었다
    keepCopy('assets-v2');
    if (fileGrids !== null && curGrids.length) keepCopy('grids-v1');

    state.holdings = norm.holdings;
    state.accounts = norm.accounts;
    state.activeAid = norm.activeAid;
    state.taxRate = norm.taxRate;
    if (fileGrids !== null) {
      localStorage.setItem('grids-v1', JSON.stringify(fileGrids));
      // 메모리 배열도 반드시 다시 읽는다. 안 그러면 다음 그리드 조작 한 번에
      // saveGrids() 가 옛 배열을 통째로 다시 써서 방금 복구한 것이 날아간다.
      grids = loadGrids();
      renderGrids();
    }
    for (const [k, v] of lists) localStorage.setItem(k, JSON.stringify(v));
    save(); paintTax(); forceRender(); refreshQuotes();
    toast('파일을 가져왔어요', () => {
      for (const [k, v] of Object.entries(before)) if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v);
      adopt(before['assets-v2']); grids = loadGrids();
      paintTax(); forceRender(); refreshQuotes();
    });
  } catch (err) {
    alert('가져오기 실패: ' + err.message);
  } finally {
    e.target.value = '';      // 취소해도 비운다 — 안 비우면 같은 파일을 다시 골라도 반응이 없다
  }
});
