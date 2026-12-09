'use strict';
const { LEVELS, BASIS_LABEL, MODE_LABEL, ITEMS, VERIFY_ITEMS, itemsFor, needsVerify, itemLabel } = window.CRITERIA;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let pass = (() => { try { return sessionStorage.getItem('adminPass') || ''; } catch { return ''; } })();
let state = { entries: [], submissions: {}, settings: { judges: [], rounds: [] } };
let rows = [];          // 편집 중인 출품작
let roundRows = [];     // 편집 중인 심사 구분
let dirty = false, roundsDirty = false;
let statusRound = null, resultRound = null;

const rounds = () => state.settings.rounds || [];
const roundOf = (id) => rounds().find((r) => r.id === id);
const isTarget = (e, id) => (rounds()[0]?.id === id ? e.targets?.[id] !== false : e.targets?.[id] === true);

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', 'X-Admin-Pass': pass } });
  if (opts.raw) { if (!res.ok) throw new Error('요청 실패'); return res; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '서버 오류'), { status: res.status });
  return data;
}

// ---------- 로그인 ----------
$('#login-form').onsubmit = async (ev) => {
  ev.preventDefault();
  pass = $('#pw').value;
  try { await refresh(); try { sessionStorage.setItem('adminPass', pass); } catch {} $('#login').classList.add('hidden'); }
  catch (e) { $('#login-error').textContent = e.message; $('#login-error').classList.remove('hidden'); }
};

async function refresh() {
  state = await api('/api/admin/state');
  if (!dirty) { rows = state.entries.map((e) => ({ ...e, targets: { ...e.targets } })); baseLinks = new Map(state.entries.map((e) => [e.id, new Set((e.links || []).map((l) => l.url))])); }
  if (!roundsDirty) roundRows = rounds().map((r) => ({ ...r }));
  if (!roundOf(statusRound)) statusRound = rounds()[0]?.id;
  if (!roundOf(resultRound)) resultRound = rounds()[0]?.id;
  renderEntries(); renderStatus(); renderResults(); renderRounds(); renderScoring(); renderImportHint();
  $('#judges').value = (state.settings.judges || []).join('\n');
}

// ---------- 탭 ----------
const TABS = [['entries', '출품작 관리'], ['status', '심사 현황'], ['results', '결과 집계'], ['settings', '설정(심사위원·심사 구분)']];
let tab = 'entries';
function renderTabs() {
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<button class="tab ${tab === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('');
  $('#tabs').querySelectorAll('button').forEach((b) => b.onclick = () => {
    tab = b.dataset.k; renderTabs();
    document.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== tab));
    if (tab !== 'entries') refresh().catch((e) => alert(e.message));
  });
}
function roundButtons(el, value, onPick) {
  el.innerHTML = rounds().map((r) => `<button class="seg ${r.id === value ? 'on' : ''}" data-r="${r.id}">${esc(r.name)}</button>`).join('');
  el.querySelectorAll('button').forEach((b) => b.onclick = () => onPick(b.dataset.r));
}

// ---------- 출품작 ----------
// 자료 링크는 { label, url, round? }. round가 없으면 첫 심사 구분 자료
let entryRound = null;  // 출품작 관리에서 보는 심사 구분 ('ALL' = 전체)
const linkRoundOf = (l) => (l.round && roundOf(l.round) ? l.round : rounds()[0]?.id);
const shortRound = (r) => esc((r?.name || '').replace(/\(.*\)/, '').trim());
const linksToText = (links) => (links || []).map((l) => `${l.label}|${l.url}`).join('\n');
const textToLinks = (t) => t.split('\n').map((s) => s.trim()).filter(Boolean).map((s, i) => {
  const k = s.indexOf('|');
  const [a, b] = k >= 0 ? [s.slice(0, k), s.slice(k + 1)] : [`자료${i + 1}`, s];
  return { label: a.trim(), url: (b || '').trim() };
});
const newTargets = () => Object.fromEntries(rounds().map((r, i) => [r.id, i === 0 || r.id === entryRound]));
function renderEntryRound() {
  if (entryRound !== 'ALL' && !roundOf(entryRound)) entryRound = rounds()[rounds().length - 1]?.id || 'ALL';
  const opts = [['ALL', '전체'], ...rounds().map((r) => [r.id, r.name])];
  $('#entry-round').innerHTML = opts.map(([id, name]) => `<button class="seg ${id === entryRound ? 'on' : ''}" data-r="${id}">${esc(name)}</button>`).join('');
  $('#entry-round').querySelectorAll('button').forEach((b) => b.onclick = () => {
    entryRound = b.dataset.r; $('#imp-preview').classList.add('hidden'); renderEntries(); renderImportHint();
  });
}
function renderEntries() {
  renderEntryRound();
  const all = entryRound === 'ALL';
  const list = rows.map((e, i) => [e, i]).filter(([e]) => all || isTarget(e, entryRound));
  const linkHead = all ? '자료 링크(심사 구분별 개수)' : `자료 링크 · ${shortRound(roundOf(entryRound))} 자료`;
  $('#entry-head').innerHTML = `<tr><th class="p-2 text-left">ID</th><th class="p-2 text-left">분야</th><th class="p-2 text-left">결과물명</th><th class="p-2 text-left">대표자</th><th class="p-2 text-left">학과</th><th class="p-2 text-left">지도교수</th><th class="p-2 text-left">${linkHead}</th><th class="p-2">순서</th>${rounds().map((r) => `<th class="p-2 whitespace-nowrap" title="${esc(r.name)}">${shortRound(r)}</th>`).join('')}${all ? '' : `<th class="p-2 whitespace-nowrap text-rose-600" title="체크하면 이 심사 구분에서 채점하지 않고 순위에서 뺍니다(자료는 그대로)">기권</th>`}<th class="p-2 text-left">비고</th><th class="p-2"></th></tr>`;
  const input = (i, f, v, cls = '') => `<input data-i="${i}" data-f="${f}" value="${esc(v)}" class="w-full rounded border border-slate-300 py-1 px-1.5 ${cls}"/>`;
  const linkCell = (e, i) => {
    if (all) {
      const counts = rounds().map((r) => [r, (e.links || []).filter((l) => linkRoundOf(l) === r.id).length]);
      return `<td class="p-2 whitespace-nowrap text-slate-600">${counts.map(([r, n]) => `${shortRound(r)} <b>${n}</b>`).join(' · ')}<br><span class="text-[11px] text-slate-400">수정은 위에서 심사 구분 선택</span></td>`;
    }
    const mine = (e.links || []).filter((l) => linkRoundOf(l) === entryRound);
    return `<td class="p-2"><textarea data-i="${i}" data-f="links" rows="${Math.min(8, Math.max(2, mine.length))}" class="min-w-[18rem] w-full rounded border border-slate-300 py-1 px-1.5 font-mono text-[11px]">${esc(linksToText(mine))}</textarea></td>`;
  };
  const wdOf = (e) => Object.keys(e.withdrawn || {}).filter((id) => roundOf(id));
  $('#entry-rows').innerHTML = list.map(([e, i]) => `<tr class="align-top ${!all && e.withdrawn?.[entryRound] ? 'bg-rose-50/70' : ''}">
    <td class="p-2 text-slate-400">${e.id || '신규'}${all && wdOf(e).length ? `<br><span class="text-[11px] font-bold text-rose-600">${wdOf(e).map((id) => shortRound(roundOf(id))).join('·')} 기권</span>` : ''}</td>
    <td class="p-2"><select data-i="${i}" data-f="level" class="rounded border border-slate-300 py-1">${Object.values(LEVELS).map((l) => `<option value="${l.code}" ${e.level === l.code ? 'selected' : ''}>${l.short}</option>`).join('')}</select></td>
    <td class="p-2">${input(i, 'title', e.title, 'min-w-[16rem]')}</td>
    <td class="p-2">${input(i, 'leader', e.leader, 'min-w-[6rem]')}</td>
    <td class="p-2">${input(i, 'dept', e.dept, 'min-w-[8rem]')}</td>
    <td class="p-2">${input(i, 'advisor', e.advisor, 'min-w-[5rem]')}</td>
    ${linkCell(e, i)}
    <td class="p-2 w-14">${input(i, 'order', e.order || '', 'text-center')}</td>
    ${rounds().map((r) => `<td class="p-2 text-center"><input type="checkbox" data-i="${i}" data-t="${r.id}" ${isTarget(e, r.id) ? 'checked' : ''}/></td>`).join('')}
    ${all ? '' : `<td class="p-2 text-center"><input type="checkbox" data-w="${i}" ${e.withdrawn?.[entryRound] ? 'checked' : ''}/></td>`}
    <td class="p-2">${input(i, 'note', e.note, 'min-w-[10rem]')}</td>
    <td class="p-2"><button data-del="${i}" class="text-rose-500 hover:underline whitespace-nowrap">삭제</button></td></tr>`).join('')
    || `<tr><td colspan="${(all ? 11 : 12) + rounds().length}" class="p-6 text-center text-slate-400">${all ? '출품작이 없습니다. "+ 출품작 추가" 또는 붙여넣기로 등록하세요.' : '이 심사 구분의 대상 출품작이 없습니다.'}</td></tr>`;
  $('#entry-rows').querySelectorAll('[data-f]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
    const r = rows[Number(el.dataset.i)], f = el.dataset.f;
    if (f === 'links') {   // 고른 심사 구분의 링크만 바꾸고 다른 심사 구분 링크는 그대로 둠
      const first = rounds()[0]?.id;
      const others = (r.links || []).filter((l) => linkRoundOf(l) !== entryRound);
      const mine = textToLinks(el.value).map((l) => (entryRound === first ? l : { ...l, round: entryRound }));
      r.links = [...others, ...mine];
    } else r[f] = el.value;
    dirty = true;
  }));
  $('#entry-rows').querySelectorAll('[data-t]').forEach((el) => el.onchange = () => {
    const r = rows[Number(el.dataset.i)];
    r.targets = { ...(r.targets || {}), [el.dataset.t]: el.checked }; dirty = true;
  });
  $('#entry-rows').querySelectorAll('[data-w]').forEach((el) => el.onchange = () => {
    const r = rows[Number(el.dataset.w)];
    const w = { ...(r.withdrawn || {}) };
    if (el.checked) w[entryRound] = '기권'; else delete w[entryRound];
    r.withdrawn = w; dirty = true;
    el.closest('tr').classList.toggle('bg-rose-50/70', el.checked);
  });
  $('#entry-rows').querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
    const r = rows[Number(b.dataset.del)];
    if (!confirm(`"${r.title || '신규'}"을(를) 목록에서 뺄까요? 모든 심사 구분에서 빠집니다. (저장해야 반영)`)) return;
    rows.splice(Number(b.dataset.del), 1); dirty = true; renderEntries();
  });
}
$('#add-row').onclick = () => { rows.push({ id: 0, level: 'L2', title: '', leader: '', dept: '', advisor: '', links: [], targets: newTargets(), order: '', note: '' }); dirty = true; renderEntries(); };
// 화면을 연 뒤 서버에 새로 붙은 링크(자동 동기화 등)는 저장할 때 지우지 않고 그대로 둠
let baseLinks = new Map();
async function keepNewLinks() {
  const now = await api('/api/admin/state');
  let kept = 0;
  for (const r of rows) {
    const sv = now.entries.find((e) => e.id === r.id); if (!sv) continue;
    const base = baseLinks.get(r.id) || new Set();
    for (const l of sv.links || []) if (!base.has(l.url) && !(r.links || []).some((x) => x.url === l.url)) { r.links = [...(r.links || []), l]; kept++; }
  }
  return kept;
}
$('#save-entries').onclick = async () => {
  try {
    const kept = await keepNewLinks();
    if (kept) alert(`화면을 연 뒤 새로 들어온 자료 링크 ${kept}개를 함께 저장합니다(지우지 않음).`);
    const r = await api('/api/admin/entries', { method: 'PUT', body: JSON.stringify({ entries: rows }) });
    dirty = false; await refresh(); alert(`저장했습니다 (${r.entries.length}건).`);
  } catch (e) { alert(e.message); }
};
const LEVEL_WORDS = [['L1', /lv\.?\s*1|level\s*1|아이디어/i], ['L2', /lv\.?\s*2|level\s*2|해커톤/i], ['L3', /lv\.?\s*3|level\s*3|poc|캡스톤|ic-pbl/i]];
$('#paste-add').onclick = () => {
  const lines = $('#paste').value.split(/\r?\n/).filter((l) => l.trim());
  const lr = entryRound !== 'ALL' && entryRound !== rounds()[0]?.id ? entryRound : null;
  let n = 0;
  for (const line of lines) {
    const c = line.split('\t');
    const lv = LEVEL_WORDS.find(([, re]) => re.test(c[0] || ''));
    if (!lv) continue;           // 제목 행 등
    rows.push({ id: 0, level: lv[0], title: (c[1] || '').trim(), leader: (c[2] || '').trim(), dept: (c[3] || '').trim(), advisor: (c[4] || '').trim(),
      links: (c[5] || '').split(/[,\s]+/).filter((u) => /^https?:/.test(u)).map((u, i) => ({ label: `제출자료${i + 1}`, url: u, ...(lr ? { round: lr } : {}) })), targets: newTargets(), order: '', note: '' });
    n++;
  }
  dirty = true; renderEntries(); $('#paste').value = '';
  alert(`${n}건을 목록에 추가했습니다. 확인 후 "저장"을 누르세요.`);
};

// ---------- 구글 폼 응답 불러오기 (심사 구분별) ----------
let importReq = null;   // 미리보기에 쓴 요청(반영 때 같은 원천으로 다시 계산)
const fmtAt = (s) => { if (!s) return ''; const d = new Date(s); return `${d.getMonth() + 1}.${d.getDate()}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function renderImportHint() {
  const all = entryRound === 'ALL';
  const r = roundOf(entryRound);
  const isFirst = !all && rounds()[0]?.id === entryRound;
  const c = (state.importConfig?.rounds || {})[entryRound] || (isFirst ? state.importConfig : null) || {};
  $('#imp-title').textContent = all ? '구글 폼 응답 불러오기' : `${r?.name || ''} 제출 폼 불러오기`;
  $('#imp-form').disabled = all || !c.form;
  $('#imp-csv').disabled = all;
  $('#imp-csv-label').classList.toggle('opacity-40', all);
  if (all) { $('#imp-hint').innerHTML = '불러오기는 위에서 심사 구분(1차·2차 등)을 먼저 고른 뒤 사용합니다. 심사 구분마다 제출 폼이 다릅니다.'; return; }
  $('#imp-hint').innerHTML = (c.form
    ? '서버에 연결된 이 심사 구분의 구글 폼 응답을 가져옵니다.'
    : `이 심사 구분의 구글 폼 연결(${isFirst ? 'FORM_SYNC_URL' : `FORM_SYNC_URL_${esc(entryRound)}`})이 설정되지 않았습니다. 응답 시트에서 <b>파일 &gt; 다운로드 &gt; CSV</b>로 받은 파일을 올리면 같은 방식으로 불러옵니다.`)
    + ' 학번·연락처·이메일은 읽지 않습니다.'
    + (isFirst
      ? ' 같은 분야·같은 대표자의 중복 제출은 마지막 제출본 1건으로 묶고, 이미 등록된 출품작은 새 파일 링크만 덧붙입니다.'
      : ' 이 심사 대상 출품작에 분야·대표자(또는 결과물명)로 연결해 파일 링크를 이 심사 구분 자료로 붙입니다. 새 출품작은 만들지 않으며, 자동 연결되지 않은 응답은 미리보기에서 직접 연결할 수 있습니다.')
    + (c.deadline ? ` 마감 기준: ${esc(fmtAt(c.deadline))}` : '')
    + (c.auto ? `<br><b>자동 동기화</b>: ${esc(fmtAt(c.auto.from))}부터 ${esc(fmtAt(c.auto.to))}까지 ${c.auto.every}분마다 자동 연결되는 파일 링크만 덧붙임(마감 후 제출·연결 안 된 응답은 여기서 직접 처리). ${c.auto.last ? (c.auto.last.error ? `<span class="text-rose-600">마지막 시도 ${esc(fmtAt(c.auto.last.at))}: ${esc(c.auto.last.error)}</span>` : `마지막 동기화 ${esc(fmtAt(c.auto.last.at))}: 파일 추가 ${c.auto.last.updated}건, 연결 안 됨 ${c.auto.last.unmatched}건, 미제출 ${c.auto.last.missing}팀`) : '아직 실행 전'}` : '');
}
async function runImportPreview(req) {
  if (entryRound === 'ALL') return alert('심사 구분을 먼저 고르세요.');
  if (dirty && !confirm('저장하지 않은 출품작 수정 내용이 있습니다. 불러오기를 반영하면 수정 내용이 사라집니다. 계속할까요?')) return;
  const box = $('#imp-preview');
  box.classList.remove('hidden'); box.innerHTML = '<p class="text-slate-500">불러오는 중...</p>';
  try {
    importReq = { ...req, round: entryRound, includeLate: $('#imp-late').checked };
    const plan = await api('/api/admin/import/preview', { method: 'POST', body: JSON.stringify(importReq) });
    const lvShort = (c) => LEVELS[c]?.short || c;
    const later = rounds()[0]?.id !== entryRound;
    const row = (it, kind) => `<tr class="align-top"><td class="p-1.5"><input type="checkbox" data-key="${esc(it.key)}" checked/></td>
      <td class="p-1.5 whitespace-nowrap">${kind === 'add' ? '<b class="text-emerald-700">신규</b>' : '<b class="text-amber-700">파일 추가</b>'}${it.late ? ' <b class="text-rose-600">마감 후</b>' : ''}</td>
      <td class="p-1.5">${esc(lvShort(it.level))}</td><td class="p-1.5">${esc(it.title)}</td><td class="p-1.5 whitespace-nowrap">${esc(it.leader)}${it.formLeader && it.formLeader !== it.leader ? `<br><span class="text-[11px] text-slate-400">응답: ${esc(it.formLeader)}</span>` : ''}</td>
      <td class="p-1.5 whitespace-nowrap">${esc(fmtAt(it.lastAt))}${it.count > 1 ? ` (${it.count}회)` : ''}</td>
      <td class="p-1.5">${(kind === 'add' ? it.links : it.newLinks).map((l) => esc(l.label)).join(', ')}</td></tr>`;
    const items = [...plan.add.map((x) => row(x, 'add')), ...plan.update.map((x) => row(x, 'upd'))];
    const cands = plan.candidates || [];
    const um = (plan.unmatched || []).map((it) => `<tr class="align-top bg-rose-50/50"><td class="p-1.5"></td>
      <td class="p-1.5 whitespace-nowrap"><b class="text-rose-700">연결 안 됨</b>${it.late ? ' <b class="text-rose-600">마감 후</b>' : ''}</td>
      <td class="p-1.5">${esc(lvShort(it.level))}</td><td class="p-1.5">${esc(it.title || '(결과물명 없음)')}</td><td class="p-1.5 whitespace-nowrap">${esc(it.leader)}</td>
      <td class="p-1.5 whitespace-nowrap">${esc(fmtAt(it.lastAt))}${it.count > 1 ? ` (${it.count}회)` : ''}</td>
      <td class="p-1.5"><select data-assign="${esc(it.key)}" class="rounded border border-slate-300 py-1 max-w-[18rem]"><option value="">연결할 출품작 선택(반영 안 함)</option>${cands.map((e) => `<option value="${e.id}">${esc(lvShort(e.level))} · ${esc(e.leader)} · ${esc(e.title.slice(0, 30))}</option>`).join('')}</select>
      <div class="text-[11px] text-slate-500 mt-1">${it.links.map((l) => esc(l.label)).join(', ')}</div></td></tr>`);
    const missing = later && plan.missing?.length
      ? `<p class="text-slate-600">아직 제출 응답이 없는 대상 출품작 ${plan.missing.length}건: ${plan.missing.map((e) => `${esc(lvShort(e.level))} ${esc(e.leader)}`).join(', ')}</p>` : '';
    box.innerHTML = `<p class="text-slate-700">응답 ${plan.total}건 확인 · ${later ? '' : `신규 출품작 <b>${plan.add.length}</b>건 · `}기존 출품작 파일 추가 <b>${plan.update.length}</b>건 · 변동 없음 ${plan.unchanged}건${um.length ? ` · <b class="text-rose-700">연결 안 됨 ${um.length}건</b>` : ''}${plan.late ? ` · 마감 후 제출 ${plan.late}건${importReq.includeLate ? '(포함)' : '(제외)'}` : ''}${plan.skipped ? ` · 분야·대표자 누락으로 제외 ${plan.skipped}건` : ''}</p>${missing}`
      + (items.length || um.length
        ? `<div class="overflow-x-auto bg-white rounded border border-slate-200"><table class="min-w-full"><thead class="bg-slate-50 text-slate-500"><tr><th></th><th class="p-1.5 text-left">구분</th><th class="p-1.5 text-left">분야</th><th class="p-1.5 text-left">결과물명</th><th class="p-1.5 text-left">대표자</th><th class="p-1.5 text-left">마지막 제출</th><th class="p-1.5 text-left">연결 파일</th></tr></thead><tbody class="divide-y divide-slate-100">${items.join('')}${um.join('')}</tbody></table></div>
           <div class="flex gap-2"><button id="imp-apply" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">체크한 항목 반영(저장)</button><button id="imp-close" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold">닫기</button></div>`
        : '<p class="text-slate-500">새로 반영할 내용이 없습니다.</p>');
    const close = $('#imp-close'); if (close) close.onclick = () => box.classList.add('hidden');
    const apply = $('#imp-apply');
    if (apply) apply.onclick = async () => {
      const exclude = [...box.querySelectorAll('[data-key]')].filter((c) => !c.checked).map((c) => c.dataset.key);
      const assign = Object.fromEntries([...box.querySelectorAll('[data-assign]')].filter((s) => s.value).map((s) => [s.dataset.assign, Number(s.value)]));
      try {
        const r = await api('/api/admin/import/apply', { method: 'POST', body: JSON.stringify({ ...importReq, exclude, assign }) });
        dirty = false; await refresh();
        box.innerHTML = `<p class="text-emerald-700 font-semibold">${later ? '' : `신규 ${r.added}건 등록, `}기존 ${r.updated}건에 파일 링크를 추가했습니다. 아래 목록에서 확인하세요.</p>`;
      } catch (e) { alert(e.message); }
    };
  } catch (e) { box.innerHTML = `<p class="text-rose-600 font-semibold">${esc(e.message)}</p>`; }
}
$('#imp-form').onclick = () => runImportPreview({ source: 'form' });
$('#imp-csv').onchange = async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (f) runImportPreview({ source: 'csv', csv: await f.text() });
};

// ---------- 심사 현황 ----------
function renderStatus() {
  roundButtons($('#status-round'), statusRound, (r) => { statusRound = r; renderStatus(); });
  if (!statusRound) { $('#status-body').innerHTML = ''; return; }
  const subs = Object.entries(state.submissions).filter(([, s]) => s.round === statusRound);
  const judges = [...new Set([...(state.settings.judges || []), ...subs.map(([, s]) => s.judge)])];
  let html = '';
  for (const lv of Object.values(LEVELS)) {
    const list = state.entries.filter((e) => e.level === lv.code && isTarget(e, statusRound));
    if (!list.length) continue;
    html += `<div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto"><div class="px-4 py-2.5 border-b font-bold text-sm">${lv.badge} ${lv.name} <span class="text-xs text-slate-400 font-normal">${list.length}건</span></div>
    <table class="min-w-full text-xs"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2 text-left">결과물명(대표자)</th>${judges.map((j) => `<th class="p-2">${esc(j)}</th>`).join('')}</tr></thead><tbody class="divide-y divide-slate-100">
    ${list.map((e) => `<tr class="${e.withdrawn?.[statusRound] ? 'bg-rose-50/70' : ''}"><td class="p-2">${esc(e.title)} <span class="text-slate-400">(${esc(e.leader)})</span>${e.withdrawn?.[statusRound] ? ' <b class="text-rose-600">기권</b>' : ''}</td>${judges.map((j) => {
      const k = `${statusRound}|${e.id}|${j}`, s = state.submissions[k];
      if (!s) return `<td class="p-2 text-center text-slate-300">${e.withdrawn?.[statusRound] ? '기권' : '-'}</td>`;
      return `<td class="p-2 text-center whitespace-nowrap"><b class="${s.recuse ? 'text-slate-400' : 'text-indigo-700'}">${s.recuse ? '회피' : s.total}</b> <button data-undo="${esc(k)}" class="text-[11px] text-rose-500 underline ml-1">취소</button></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  $('#status-body').innerHTML = html || '<p class="text-sm text-slate-400">이 심사 구분의 대상 출품작이 없습니다.</p>';
  $('#status-body').querySelectorAll('[data-undo]').forEach((b) => b.onclick = async () => {
    if (!confirm('이 제출을 취소할까요? 심사위원이 다시 입력·제출할 수 있게 됩니다.')) return;
    try { await api(`/api/admin/submission?key=${encodeURIComponent(b.dataset.undo)}`, { method: 'DELETE' }); await refresh(); } catch (e) { alert(e.message); }
  });
}
$('#refresh').onclick = () => refresh().catch((e) => alert(e.message));

// ---------- 결과 ----------
async function renderResults() {
  roundButtons($('#result-round'), resultRound, (r) => { resultRound = r; renderResults(); });
  const round = roundOf(resultRound);
  if (!round) { $('#result-body').innerHTML = ''; return; }
  const idx = rounds().indexOf(round), next = rounds()[idx + 1];
  $('#advance').classList.toggle('hidden', !(round.mode === 'advance' && next));
  if (next) $('#advance').textContent = `이 결과로 "${next.name}" 진출팀 지정`;
  let data;
  try { data = await api(`/api/admin/results?round=${encodeURIComponent(resultRound)}`); } catch { return; }
  let html = `<p class="text-xs text-slate-600 bg-white rounded-lg border border-slate-200 px-3 py-2"><b>${esc(round.name)}</b> · ${BASIS_LABEL[round.basis]} · ${MODE_LABEL[round.mode]} · 분야별 ${round.count}팀${round.verify ? ' · 해커톤·PoC 작동 검증 적용' : ''}</p>`;
  // 최종 수상자 명단(수상 방식 심사 구분만): 분야별 1·2·3등을 한 표로 모아 시상식에 바로 씀
  if (round.mode === 'award') {
    const win = Object.values(LEVELS).flatMap((lv) => (data.results[lv.code] || []).filter((r) => /^\d+등$/.test(r.result)).map((r) => ({ lv, r })));
    const done = Object.values(LEVELS).every((lv) => (data.results[lv.code] || []).filter((r) => r.judges.length).every((r) => r.judges.length >= (state.settings.judges || []).length)) && win.length > 0;
    const key = (s) => String(s || '').replace(/\s/g, '').toLowerCase();
    const dup = win.filter((w) => win.some((x) => x !== w && x.lv.code !== w.lv.code && key(x.r.leader) === key(w.r.leader)));
    const rowsHtml = win.map(({ lv, r }) => `<tr class="${dup.some((d) => d.r === r) ? 'bg-amber-50' : ''}"><td class="p-2">${esc(lv.name)}</td><td class="p-2 text-center font-bold">${esc(r.result)}</td><td class="p-2">${esc(r.title)}</td><td class="p-2 text-center">${esc(r.leader)}</td><td class="p-2 text-center">${esc(r.dept || '')}</td><td class="p-2 text-center">${r.average.toFixed(2)}</td></tr>`).join('');
    html += `<div id="winners" class="bg-white rounded-xl border-2 ${done ? 'border-emerald-300' : 'border-amber-300'} shadow-sm overflow-x-auto">
      <div class="px-4 py-2.5 border-b flex flex-wrap items-center gap-2"><b class="text-sm">최종 수상자 명단</b>
        <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">${done ? '모든 심사위원 채점 완료 · 확정 가능' : '잠정(채점 진행 중)'}</span>
        <button id="print-winners" class="ml-auto text-xs px-3 py-1 rounded-lg border border-slate-300 hover:bg-slate-50">명단 인쇄</button></div>
      <table class="min-w-full text-xs"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2 text-left">분야</th><th class="p-2">등위</th><th class="p-2 text-left">결과물명</th><th class="p-2">대표자</th><th class="p-2">학과</th><th class="p-2">평균</th></tr></thead>
      <tbody class="divide-y divide-slate-100">${rowsHtml || `<tr><td colspan="6" class="p-3 text-center text-slate-400">아직 산정된 수상작이 없습니다.</td></tr>`}</tbody></table>
      <p class="px-4 py-2 text-[11px] text-slate-500">평균 점수순 · 동점 시 세부 항목순 · 해커톤·PoC는 작동 검증 통과(심사위원 과반)만 수상. 적격 팀이 3팀보다 적으면 그 등위는 미선정.${dup.length ? ` <b class="text-amber-700">노란 줄: 같은 대표자가 두 분야에서 수상권입니다. 운영 기준(점수 높은 분야만 수상 등)에 따라 확인하세요.</b>` : ''}</p></div>`;
  }
  for (const lv of Object.values(LEVELS)) {
    const list = data.results[lv.code] || [];
    if (!list.length) { html += `<div class="bg-white rounded-xl border border-slate-200 p-4 text-sm"><b>${lv.badge} ${lv.name}</b> <span class="text-slate-400 ml-2">대상 출품작 없음 (적격 출품작이 없으면 해당 부문 미선정)</span></div>`; continue; }
    const items = itemsFor(lv.code, round);
    const verify = needsVerify(lv.code, round);
    // 심사위원별 총점을 열로 보여 줌(명단 순서 + 명단 밖 제출자)
    const judges = [...new Set([...(state.settings.judges || []), ...list.flatMap((r) => r.judges.map((j) => j.judge))])];
    const live = list.filter((r) => !r.withdrawn);   // 기권 출품작은 채점 수에서 뺌
    const need = live.length * judges.length;
    const got = live.reduce((a, r) => a + r.judges.length, 0);
    const jCell = (r, name) => {
      const j = r.judges.find((x) => x.judge === name);
      if (!j) return '<td class="p-2 text-center text-slate-300">-</td>';
      return `<td class="p-2 text-center ${j.recuse ? 'text-slate-400' : 'font-semibold'}">${j.recuse ? '회피' : j.total}</td>`;
    };
    const cols = 4 + judges.length + items.length + (verify ? 1 : 0);
    html += `<div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto"><div class="px-4 py-2.5 border-b font-bold text-sm flex flex-wrap items-center gap-2">${lv.badge} ${lv.name}
      <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${got >= need && need ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">채점 ${got} / ${need}${got >= need && need ? ' · 전원 제출 완료' : ''}</span>
      <span class="text-xs font-normal text-slate-400">평균 점수 높은 순 · 동점 시 세부 항목 순</span></div>
    <table class="min-w-full text-xs"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2">순위</th><th class="p-2 text-left">결과물명(대표자)</th><th class="p-2 bg-indigo-50 text-indigo-700">평균</th>${judges.map((j) => `<th class="p-2 whitespace-nowrap">${esc(j)}</th>`).join('')}${items.map((it) => `<th class="p-2">${esc(it.label)}<br><span class="font-normal">평균/${it.max}</span></th>`).join('')}${verify ? '<th class="p-2">작동 검증</th>' : ''}<th class="p-2">결과</th></tr></thead><tbody class="divide-y divide-slate-100">
    ${list.map((r) => `<tr class="${r.withdrawn ? 'bg-rose-50/70 text-slate-400' : /진출|등/.test(r.result) ? 'bg-emerald-50/60' : ''}"><td class="p-2 text-center font-bold">${r.rank ?? '-'}</td><td class="p-2">${esc(r.title)} <span class="text-slate-400">(${esc(r.leader)})</span>${r.judges.length ? ` <button data-detail="${r.id}" class="text-[11px] text-indigo-600 underline whitespace-nowrap">상세</button>` : ''}</td>
      <td class="p-2 text-center font-bold text-indigo-700 bg-indigo-50/50">${r.average == null ? '-' : r.average.toFixed(2)}</td>
      ${judges.map((j) => jCell(r, j)).join('')}
      ${items.map((it) => `<td class="p-2 text-center">${r.itemAvg[it.key] == null ? '-' : r.itemAvg[it.key].toFixed(1)}</td>`).join('')}
      ${verify ? `<td class="p-2 text-center">${r.verify ? `${r.verify.passed ? '<b class="text-emerald-600">통과</b>' : '<b class="text-rose-600">미통과</b>'} (${r.verify.pass}/${r.verify.judged})` : '-'}</td>` : ''}
      <td class="p-2 text-center font-bold">${esc(r.result)}</td></tr>
      ${r.judges.length ? `<tr data-detail-row="${r.id}" class="hidden bg-slate-50"><td></td><td colspan="${cols}" class="p-2">${judgeDetail(r, items, verify)}</td></tr>` : ''}`).join('')}</tbody></table></div>`;
  }
  $('#result-body').innerHTML = html;
  if ($('#print-winners')) $('#print-winners').onclick = () => {
    const w = window.open('', '_blank');
    w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>최종 수상자 명단</title><style>body{font-family:'Malgun Gothic',sans-serif;padding:20mm}h1{text-align:center;font-size:20pt}table{border-collapse:collapse;width:100%;font-size:12pt}th,td{border:1px solid #444;padding:6px 8px}th{background:#eef}p{font-size:10pt;color:#333}button,.ml-auto,span.rounded-full{display:none}</style></head><body><h1>${esc(round.name)} 최종 수상자 명단</h1>${$('#winners').querySelector('table').outerHTML}<p>${new Date().toLocaleString('ko-KR')} 기준 · 온라인 심사시스템 집계</p></body></html>`);
    w.document.close(); w.focus(); w.print();
  };
  $('#result-body').querySelectorAll('[data-detail]').forEach((b) => {
    const row = $(`#result-body [data-detail-row="${b.dataset.detail}"]`);
    const show = (open) => { row.classList.toggle('hidden', !open); b.textContent = open ? '접기' : '상세'; };
    if (openDetails.has(b.dataset.detail)) show(true);   // 자동 갱신 때 펼친 상세 유지
    b.onclick = () => { const open = row.classList.contains('hidden'); open ? openDetails.add(b.dataset.detail) : openDetails.delete(b.dataset.detail); show(open); };
  });
}
var openDetails = new Set();
// 심사 현황·결과 집계 탭을 보고 있으면 15초마다 자동 갱신
setInterval(() => {
  if ((tab === 'status' || tab === 'results') && document.visibilityState === 'visible' && $('#login').classList.contains('hidden')) refresh().catch(() => {});
}, 15000);
// 위원별 채점 상세 (항목 점수·총점·작동 검증·의견)
function judgeDetail(r, items, verify) {
  const time = (t) => (t ? new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const vCell = (v) => {
    if (!v) return '-';
    const fails = VERIFY_ITEMS.filter((vi) => v[vi.key] !== true).map((vi) => vi.label);
    const cut = v.timeBefore > 0 && v.timeAfter != null ? ` · 절감 ${Math.round((1 - v.timeAfter / v.timeBefore) * 100)}%` : '';
    const acc = v.accuracy === 'keep' ? ' · 정확도 유지' : v.accuracy === 'drop' ? ' · 정확도 저하' : '';
    return `${fails.length ? `<b class="text-rose-600">미통과</b> (${esc(fails.join(', '))})` : '<b class="text-emerald-600">4개 통과</b>'}${cut}${acc}`;
  };
  return `<table class="min-w-full text-xs bg-white rounded border border-slate-200"><thead class="text-slate-500"><tr><th class="p-1.5 text-left">심사위원</th>${items.map((it) => `<th class="p-1.5">${esc(it.label)}<br><span class="font-normal">/${it.max}</span></th>`).join('')}<th class="p-1.5">총점</th>${verify ? '<th class="p-1.5">작동 검증</th>' : ''}<th class="p-1.5 text-left">의견</th><th class="p-1.5">제출</th></tr></thead><tbody class="divide-y divide-slate-100">
  ${r.judges.map((j) => j.recuse
    ? `<tr><td class="p-1.5 font-semibold whitespace-nowrap">${esc(j.judge)}</td><td colspan="${items.length + (verify ? 2 : 1)}" class="p-1.5 text-slate-500">회피 — ${esc(j.recuseReason)}</td><td class="p-1.5 text-slate-600">${esc(j.comment)}</td><td class="p-1.5 text-center text-slate-400 whitespace-nowrap">${time(j.submittedAt)}</td></tr>`
    : `<tr><td class="p-1.5 font-semibold whitespace-nowrap">${esc(j.judge)}</td>${items.map((it) => `<td class="p-1.5 text-center">${j.scores[it.key] ?? '-'}</td>`).join('')}<td class="p-1.5 text-center font-bold text-indigo-700">${j.total}</td>${verify ? `<td class="p-1.5 text-center">${vCell(j.verify)}</td>` : ''}<td class="p-1.5 text-slate-600 whitespace-pre-wrap">${esc(j.comment) || '-'}</td><td class="p-1.5 text-center text-slate-400 whitespace-nowrap">${time(j.submittedAt)}</td></tr>`).join('')}
  </tbody></table>`;
}
$('#advance').onclick = async () => {
  const round = roundOf(resultRound), next = rounds()[rounds().indexOf(round) + 1];
  if (!confirm(`"${round.name}" 결과(분야별 상위 ${round.count}팀)로 "${next.name}" 대상을 지정합니다. 기존 "${next.name}" 체크는 덮어씁니다. 진행할까요?`)) return;
  try { const r = await api('/api/admin/advance', { method: 'POST', body: JSON.stringify({ round: resultRound }) }); dirty = false; await refresh(); alert(`${r.advanced}팀을 "${r.next}" 대상으로 지정했습니다. 출품작 관리에서 확인·조정할 수 있습니다.`); } catch (e) { alert(e.message); }
};
async function download(path, name) {
  try { const res = await api(path, { raw: true }); const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href); }
  catch (e) { alert(e.message); }
}
$('#csv').onclick = () => download(`/api/admin/export?round=${encodeURIComponent(resultRound)}`, `심사결과_${roundOf(resultRound)?.name || ''}.csv`);
$('#backup').onclick = () => download('/api/admin/backup', 'db-backup.json');

// ---------- 설정: 심사위원 ----------
$('#save-judges').onclick = async () => {
  try { await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ judges: $('#judges').value.split('\n') }) }); await refresh(); alert('심사위원 명단을 저장했습니다. 접속 화면에서 목록으로 선택합니다.'); } catch (e) { alert(e.message); }
};

// ---------- 설정: 심사 구분 ----------
function renderRounds() {
  const sel = (i, f, opts, v) => `<select data-ri="${i}" data-rf="${f}" class="rounded border border-slate-300 py-1">${opts.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $('#round-rows').innerHTML = roundRows.map((r, i) => `<tr>
    <td class="p-2 text-center whitespace-nowrap"><b>${i + 1}</b> <button data-up="${i}" class="text-slate-400 hover:text-slate-700 ${i === 0 ? 'invisible' : ''}">▲</button><button data-down="${i}" class="text-slate-400 hover:text-slate-700 ${i === roundRows.length - 1 ? 'invisible' : ''}">▼</button></td>
    <td class="p-2"><input data-ri="${i}" data-rf="name" value="${esc(r.name)}" class="min-w-[12rem] w-full rounded border border-slate-300 py-1 px-1.5"/></td>
    <td class="p-2"><input data-ri="${i}" data-rf="date" value="${esc(r.date)}" class="min-w-[9rem] w-full rounded border border-slate-300 py-1 px-1.5" placeholder="2026. 12. 9.(수)"/></td>
    <td class="p-2 text-center">${sel(i, 'basis', [['plan', '기획안 서면'], ['demo', '발표·시연']], r.basis)}</td>
    <td class="p-2 text-center"><input type="checkbox" data-ri="${i}" data-rf="verify" ${r.verify ? 'checked' : ''}/></td>
    <td class="p-2 text-center">${sel(i, 'mode', [['advance', '다음 심사 진출'], ['award', '수상(1·2·3등)']], r.mode)}</td>
    <td class="p-2 text-center"><input type="number" min="1" max="30" data-ri="${i}" data-rf="count" value="${r.count}" class="w-16 text-center rounded border border-slate-300 py-1"/></td>
    <td class="p-2"><button data-rdel="${i}" class="text-rose-500 hover:underline whitespace-nowrap">삭제</button></td></tr>`).join('');
  $('#round-rows').querySelectorAll('[data-rf]').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
    const r = roundRows[Number(el.dataset.ri)], f = el.dataset.rf;
    r[f] = el.type === 'checkbox' ? el.checked : f === 'count' ? Number(el.value) : el.value;
    roundsDirty = true;
    if (f === 'basis' || f === 'name') renderScoring();
  }));
  renderScoring();
  const move = (i, d) => { const [x] = roundRows.splice(i, 1); roundRows.splice(i + d, 0, x); roundsDirty = true; renderRounds(); };
  $('#round-rows').querySelectorAll('[data-up]').forEach((b) => b.onclick = () => move(Number(b.dataset.up), -1));
  $('#round-rows').querySelectorAll('[data-down]').forEach((b) => b.onclick = () => move(Number(b.dataset.down), 1));
  $('#round-rows').querySelectorAll('[data-rdel]').forEach((b) => b.onclick = () => {
    if (roundRows.length === 1) return alert('심사 구분은 1개 이상 있어야 합니다.');
    if (!confirm(`"${roundRows[Number(b.dataset.rdel)].name}"을(를) 삭제할까요? (저장해야 반영)`)) return;
    roundRows.splice(Number(b.dataset.rdel), 1); roundsDirty = true; renderRounds();
  });
}
$('#add-round').onclick = () => { roundRows.push({ id: '', name: '추가 심사', date: '', basis: 'demo', verify: true, mode: 'award', count: 3 }); roundsDirty = true; renderRounds(); };
$('#save-rounds').onclick = async () => {
  try {
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ rounds: roundRows }) });
    roundsDirty = false; dirty = false; await refresh(); alert('심사 구분을 저장했습니다.');
  } catch (e) { alert(e.message); }
};

// ---------- 설정: 배점 ----------
let scoringRound = null;
function effectiveScoring(r) {
  // 화면에 보일 배점: 저장된 값이 있으면 그 값, 없으면 현재 적용 중인 기본 배점
  const out = {};
  for (const lv of Object.keys(LEVELS)) {
    const items = itemsFor(lv, r);
    out[lv] = Object.fromEntries(ITEMS.map((it) => [it.key, items.find((x) => x.key === it.key)?.max ?? '']));
  }
  return out;
}
function renderScoring() {
  if (!roundRows.length) { $('#scoring-body').innerHTML = ''; return; }
  if (scoringRound == null || scoringRound >= roundRows.length) scoringRound = 0;
  $('#scoring-rounds').innerHTML = roundRows.map((r, i) => `<button class="seg ${i === scoringRound ? 'on' : ''}" data-si="${i}">${esc(r.name || `${i + 1}번째 심사`)}</button>`).join('');
  $('#scoring-rounds').querySelectorAll('button').forEach((b) => b.onclick = () => { scoringRound = Number(b.dataset.si); renderScoring(); });
  const r = roundRows[scoringRound];
  const cur = r.scoring ? { ...effectiveScoring({ ...r, scoring: null }), ...r.scoring } : effectiveScoring(r);
  $('#scoring-body').innerHTML = Object.values(LEVELS).map((lv) => {
    const vals = cur[lv.code] || {};
    const sum = ITEMS.reduce((a, it) => a + (Number(vals[it.key]) || 0), 0);
    return `<div class="rounded-lg border border-slate-200">
      <div class="px-3 py-2 bg-slate-50 text-xs font-bold flex justify-between"><span>${esc(lv.short)}</span><span class="${sum === 100 ? 'text-emerald-600' : 'text-rose-600'}">합계 ${sum}${sum === 100 ? '' : ' (100 아님)'}</span></div>
      <table class="w-full text-xs"><tbody class="divide-y divide-slate-100">${ITEMS.map((it) => `<tr>
        <td class="p-2">${esc(itemLabel(it, r.basis))}</td>
        <td class="p-2 text-right"><input type="number" min="0" max="100" step="1" data-lv="${lv.code}" data-k="${it.key}" value="${!Number(vals[it.key]) ? '' : vals[it.key]}" class="w-16 text-right rounded border border-slate-300 py-1 px-1.5" placeholder="-"/></td></tr>`).join('')}</tbody></table></div>`;
  }).join('');
  $('#scoring-body').querySelectorAll('input[data-lv]').forEach((inp) => inp.addEventListener('change', () => {
    const rr = roundRows[scoringRound];
    const base = rr.scoring ? { ...effectiveScoring({ ...rr, scoring: null }), ...rr.scoring } : effectiveScoring(rr);
    const sc = {};
    for (const lv of Object.keys(LEVELS)) sc[lv] = { ...base[lv] };
    const v = inp.value.trim();
    sc[inp.dataset.lv][inp.dataset.k] = v === '' ? 0 : Math.max(0, Math.min(100, Math.round(Number(v)) || 0));
    for (const lv of Object.keys(sc)) for (const k of Object.keys(sc[lv])) if (sc[lv][k] === '') sc[lv][k] = 0;
    rr.scoring = sc; roundsDirty = true; renderScoring();
  }));
}
$('#reset-scoring').onclick = () => {
  const r = roundRows[scoringRound]; if (!r) return;
  if (!confirm(`"${r.name}" 배점을 코드에 정한 기본 배점으로 되돌릴까요? (배점 저장을 눌러야 반영)`)) return;
  r.scoring = null; roundsDirty = true; renderScoring();
};
$('#save-scoring').onclick = async () => {
  const r = roundRows[scoringRound];
  const bad = r && r.scoring ? Object.values(LEVELS).filter((lv) => ITEMS.reduce((a, it) => a + (Number(r.scoring[lv.code]?.[it.key]) || 0), 0) !== 100).map((lv) => lv.short) : [];
  if (bad.length && !confirm(`합계가 100점이 아닌 분야가 있습니다: ${bad.join(', ')}\n그대로 저장할까요?`)) return;
  $('#save-rounds').onclick();
};

window.addEventListener('beforeunload', (e) => { if (dirty || roundsDirty) { e.preventDefault(); e.returnValue = ''; } });

renderTabs();
if (pass) refresh().then(() => $('#login').classList.add('hidden')).catch(() => {});
