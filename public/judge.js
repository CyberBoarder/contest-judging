'use strict';
const { LEVELS, BASIS_LABEL, VERIFY_ITEMS, itemsFor, needsVerify } = window.CRITERIA;
let META = { rounds: [], judges: [] };   // 관리자가 설정한 심사 구분·심사위원 명단
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(k, d) { try { const v = sessionStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
  draft(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } },
};

let auth = store.get('auth', null);           // { name, code, round, level }
let sheet = { entries: [], mine: {} };
let currentId = null;

// ---------- API ----------
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) { headers['X-Judge-Name'] = encodeURIComponent(auth.name); headers['X-Judge-Code'] = auth.code; }
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '서버 오류'), { status: res.status });
  return data;
}

// ---------- 로그인 ----------
function segGroup(el, options, value, onPick) {
  el.innerHTML = options.map(([v, label]) => `<button type="button" class="seg ${v === value ? 'on' : ''}" data-v="${v}">${label}</button>`).join('');
  el.querySelectorAll('button').forEach((b) => b.onclick = () => { el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onPick(b.dataset.v); });
}
let loginRound = auth?.round || null, loginLevel = auth?.level || 'ALL';
async function openLogin() {
  try { META = await api('/api/meta'); } catch (e) { alert(e.message); }
  const inputCls = 'w-full rounded-lg border border-slate-300 text-sm py-2.5 px-3 focus:outline-none focus:ring-2 focus:ring-indigo-500';
  $('#login-name-wrap').innerHTML = META.judges.length
    ? `<select id="login-name" required class="${inputCls}"><option value="">선택하세요</option>${META.judges.map((j) => `<option ${j === auth?.name ? 'selected' : ''}>${esc(j)}</option>`).join('')}</select>`
    : `<input id="login-name" required class="${inputCls}" placeholder="예: 김평가" value="${esc(auth?.name || '')}"/>`;
  $('#login-code').value = auth?.code || '';
  if (!META.rounds.some((r) => r.id === loginRound)) loginRound = META.rounds[0]?.id;
  segGroup($('#login-round'), META.rounds.map((r) => [r.id, `${esc(r.name)}<br><span class="text-[11px] font-normal text-slate-400">${esc(r.date)} · ${BASIS_LABEL[r.basis]}</span>`]), loginRound, (v) => loginRound = v);
  const showDesc = (v) => {
    $('#login-level-desc').innerHTML = Object.values(LEVELS).filter((l) => v === 'ALL' || l.code === v)
      .map((l) => `<li><b class="text-slate-700">${l.badge} ${l.name}</b>: ${esc(l.desc)}</li>`).join('');
  };
  segGroup($('#login-level'), [['ALL', '전체'], ...Object.values(LEVELS).map((l) => [l.code, l.short])], loginLevel, (v) => { loginLevel = v; showDesc(v); });
  showDesc(loginLevel);
  $('#login-modal').classList.remove('hidden');
}
$('#login-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const err = $('#login-error'); err.classList.add('hidden');
  try {
    const name = $('#login-name').value.trim(), code = $('#login-code').value;
    await api('/api/judge/login', { method: 'POST', body: JSON.stringify({ name, code }) });
    auth = { name, code, round: loginRound, level: loginLevel };
    store.set('auth', auth);
    $('#login-modal').classList.add('hidden');
    currentId = null;
    await load();
  } catch (e) { err.textContent = e.message; err.classList.remove('hidden'); }
};
$('#change-btn').onclick = openLogin;

// ---------- 데이터 ----------
async function load() {
  if (!META.rounds.length) { try { META = await api('/api/meta'); } catch {} }
  try { sheet = await api(`/api/judge/sheet?round=${encodeURIComponent(auth.round)}`); }
  catch (e) {
    if (e.status === 401) { auth = null; store.set('auth', null); return openLogin(); }
    if (e.status === 400) { alert(e.message); return openLogin(); }
    alert(e.message); return;
  }
  renderHeader();
  renderList();
}
const visible = () => sheet.entries.filter((e) => auth.level === 'ALL' || e.level === auth.level);
const draftKey = (id) => `draft|${auth.round}|${auth.name}|${id}`;
// 기권: 관리자가 이 심사 구분에서 기권 처리한 출품작(채점하지 않음, 발표 순번은 그대로 표시)
const wd = (e) => !!e.withdrawn?.[sheet.round?.id];
function statusOf(e) {
  const s = sheet.mine[e.id];
  if (!s && wd(e)) return 'withdrawn';
  if (s) return s.recuse ? 'recuse' : 'done';
  return store.draft(draftKey(e.id)) ? 'draft' : 'none';
}

// ---------- 머리글·목록 ----------
function renderHeader() {
  const r = sheet.round;
  $('#round-badge').textContent = `${r.name}${r.date ? ` · ${r.date}` : ''}`;
  $('#judge-badge').textContent = `${auth.name} 심사위원`;
  const v = visible();
  const sv = v.filter((e) => !wd(e)), done = sv.filter((e) => sheet.mine[e.id]).length;
  $('#progress-badge').textContent = `${done} / ${sv.length} 제출${sv.length < v.length ? ` · 기권 ${v.length - sv.length}` : ''}`;
  const tabs = [['ALL', '전체', sheet.entries.length], ...Object.values(LEVELS).map((l) => [l.code, `${l.short} · ${l.name}`, sheet.entries.filter((e) => e.level === l.code).length])];
  $('#level-tabs').innerHTML = tabs.map(([c, label, n]) => `<button class="tab ${auth.level === c ? 'on' : ''}" data-c="${c}">${label} <span class="ml-1 text-[11px] text-slate-400">${n}</span></button>`).join('');
  $('#level-tabs').querySelectorAll('button').forEach((b) => b.onclick = () => { auth.level = b.dataset.c; store.set('auth', auth); currentId = null; renderHeader(); renderList(); });
}

function renderList() {
  const v = visible();
  const icon = { done: '<span class="text-emerald-600">●</span>', recuse: '<span class="text-slate-400">⊘</span>', draft: '<span class="text-amber-500">◐</span>', none: '<span class="text-slate-300">○</span>', withdrawn: '<span class="text-rose-500 font-bold">✕</span>' };
  let html = '', opts = '';
  for (const lv of Object.values(LEVELS)) {
    const list = v.filter((e) => e.level === lv.code);
    if (!list.length) continue;
    html += `<div class="px-4 pt-3 pb-1 text-[11px] font-bold text-slate-400">${lv.badge} ${lv.name}</div>`;
    opts += `<optgroup label="${lv.badge} ${lv.name}">`;
    list.forEach((e, i) => {
      const st = statusOf(e);
      html += `<button data-id="${e.id}" class="w-full text-left px-4 py-2.5 text-sm flex gap-2 items-start hover:bg-slate-50 ${e.id === currentId ? 'bg-indigo-50 border-l-4 border-indigo-500' : 'border-l-4 border-transparent'}">
        <span class="w-4 flex-shrink-0">${icon[st]}</span>
        <span class="min-w-0"><span class="block font-semibold leading-snug ${st === 'withdrawn' ? 'text-slate-400 line-through' : 'text-slate-800'}">${i + 1}. ${esc(e.title)}</span>
        <span class="block text-xs text-slate-400">${esc(e.leader)}${st === 'recuse' ? ' · 회피' : ''}${st === 'withdrawn' ? ' · <b class="text-rose-600">기권(채점 안 함)</b>' : ''}</span></span></button>`;
      opts += `<option value="${e.id}" ${e.id === currentId ? 'selected' : ''}>${i + 1}. ${esc(e.title)} (${esc(e.leader)})${wd(e) ? ' - 기권' : ''}</option>`;
    });
    opts += '</optgroup>';
  }
  $('#sidebar').innerHTML = html;
  $('#mobile-select').innerHTML = opts;
  $('#sidebar').querySelectorAll('button').forEach((b) => b.onclick = () => select(Number(b.dataset.id)));
  $('#mobile-select').onchange = (ev) => select(Number(ev.target.value));
  $('#empty').classList.toggle('hidden', v.length > 0);
  if (!v.length) { $('#detail').innerHTML = ''; return; }
  if (!v.some((e) => e.id === currentId)) select((v.find((e) => !sheet.mine[e.id] && !wd(e)) || v[0]).id);
  else renderDetail();
}
function select(id) { currentId = id; renderList(); window.scrollTo({ top: 0 }); }

// ---------- 심사표 ----------
function renderDetail() {
  const e = sheet.entries.find((x) => x.id === currentId);
  if (!e) return;
  const round = sheet.round, lv = LEVELS[e.level], items = itemsFor(e.level, round), verify = needsVerify(e.level, round);
  const sub = sheet.mine[e.id];
  const locked = !!sub;
  const W = wd(e) && !sub;   // 기권 출품작: 정보·자료만 보이고 평가표는 숨김
  const st = sub || store.draft(draftKey(e.id)) || { scores: {}, verify: {}, recuse: false };
  st.verify = st.verify || {}; st.verify.notes = st.verify.notes || {};
  const idx = visible().filter((x) => x.level === e.level).findIndex((x) => x.id === e.id) + 1;


  const itemRows = items.map((it) => {
    const val = st.scores[it.key] ?? '';
    return `<div class="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
      <div class="md:col-span-6">
        <p class="font-semibold text-sm text-slate-800">${esc(it.label)} <span class="text-xs text-slate-400 font-medium">(${it.max}점)</span></p>
        <p class="text-xs text-slate-500 mt-1 leading-relaxed">${esc(it.desc)}</p>
      </div>
      <div class="md:col-span-4"><input type="range" min="0" max="${it.max}" step="1" value="${val === '' ? 0 : val}" data-range="${it.key}" class="w-full ${val === '' ? 'opacity-40' : ''}"/></div>
      <div class="md:col-span-2 flex items-center gap-1 justify-end">
        <input type="number" min="0" max="${it.max}" step="1" inputmode="numeric" value="${val}" data-score="${it.key}" class="w-20 text-right rounded-lg border border-slate-300 py-2 px-2 text-base font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="-"/>
        <span class="text-xs text-slate-400">/ ${it.max}</span>
      </div></div>`;
  }).join('');

  const verifyHtml = !verify ? '' : `
  <section class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
    <div class="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200">
      <h2 class="font-bold text-sm sm:text-base text-slate-800">작동 검증표 [서식 3]</h2>
      <p class="text-xs text-slate-500 mt-0.5">4개 항목을 모두 통과해야 "작동 검증 통과"입니다. 작동 검증을 통과한 출품작만 수상 대상입니다.</p>
    </div>
    <div class="divide-y divide-slate-100">
      ${VERIFY_ITEMS.map((vi, i) => `<div class="p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div class="md:col-span-5"><p class="font-semibold text-sm">${i + 1}. ${vi.label}</p><p class="text-xs text-slate-500 mt-0.5">${vi.desc}</p></div>
        <input data-vnote="${vi.key}" value="${esc(st.verify.notes[vi.key] || '')}" class="md:col-span-5 rounded-lg border border-slate-300 py-2 px-3 text-sm" placeholder="실제 결과(시연·실행로그)"/>
        <div class="md:col-span-2 flex gap-1 justify-end">
          <button type="button" class="pick ${st.verify[vi.key] === true ? 'yes' : ''}" data-v="${vi.key}" data-val="1">통과</button>
          <button type="button" class="pick ${st.verify[vi.key] === false ? 'no' : ''}" data-v="${vi.key}" data-val="0">미통과</button>
        </div></div>`).join('')}
      <div class="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
        <label><span class="block text-xs font-semibold text-slate-500 mb-1">자동화 전 1회 평균 처리시간(분)</span><input type="number" step="0.1" min="0" data-time="timeBefore" value="${st.verify.timeBefore ?? ''}" class="w-full rounded-lg border border-slate-300 py-2 px-3"/></label>
        <label><span class="block text-xs font-semibold text-slate-500 mb-1">자동화 후 1회 평균 처리시간(분)</span><input type="number" step="0.1" min="0" data-time="timeAfter" value="${st.verify.timeAfter ?? ''}" class="w-full rounded-lg border border-slate-300 py-2 px-3"/></label>
        <div><span class="block text-xs font-semibold text-slate-500 mb-1">절감률</span><p id="saving" class="py-2 font-bold text-indigo-700">-</p></div>
        <div class="sm:col-span-3 flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-slate-500">결과 정확도</span>
          <button type="button" class="pick ${st.verify.accuracy === 'keep' ? 'yes' : ''}" data-acc="keep">유지</button>
          <button type="button" class="pick ${st.verify.accuracy === 'drop' ? 'no' : ''}" data-acc="drop">저하</button>
          <input data-accreason value="${esc(st.verify.accuracyReason || '')}" class="flex-1 min-w-[12rem] rounded-lg border border-slate-300 py-2 px-3 text-sm" placeholder="저하 사유 (저하인 경우)"/>
        </div>
        <p class="sm:col-span-3 text-xs text-slate-400">※ 측정값은 참가팀 [양식 5] 처리시간 측정 기록표와 대조합니다. 처리시간이 줄었더라도 정확도가 낮아지면 업무개선 효과를 높게 평가하지 않습니다.</p>
      </div>
    </div>
  </section>`;

  const total = items.reduce((a, it) => a + (Number(st.scores[it.key]) || 0), 0);
  // 발표 순서대로 넘기는 이동 막대 (화면 위에 고정)
  const seq = visible(), pos = seq.findIndex((x) => x.id === e.id);
  const prev = seq[pos - 1], next = seq[pos + 1];
  const lvList = seq.filter((x) => x.level === e.level);
  const navBtn = (x, label) => x
    ? `<button data-go="${x.id}" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50 whitespace-nowrap" title="${esc(x.title)}">${label}</button>`
    : `<span class="px-3 py-2 text-sm text-slate-300 whitespace-nowrap">${label}</span>`;
  const stateText = W ? '<b class="text-rose-600">기권 · 채점 안 함</b>' : locked ? (sub.recuse ? '<b class="text-slate-500">회피 제출</b>' : `<b class="text-emerald-600">제출 완료 ${sub.total}점</b>`) : `<span class="text-slate-500">현재 총점 <b id="total-bar" class="text-indigo-700">${total}</b> / 100</span>`;
  const nav = `<div class="sticky top-[7.25rem] z-40 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-2 bg-slate-100/95 backdrop-blur border-b border-slate-200 flex items-center gap-2">
    ${navBtn(prev, '◀ 이전 팀')}
    <div class="flex-1 min-w-0 text-center leading-tight">
      <p class="text-xs font-bold text-indigo-700">${lv.badge} ${lv.name} · 발표 ${idx} / ${lvList.length}</p>
      <p class="text-sm font-semibold text-slate-800 truncate">${esc(e.title)} <span class="text-slate-400 font-normal">(${esc(e.leader)})</span> · ${stateText}</p>
    </div>
    ${navBtn(next, '다음 팀 ▶')}
  </div>`;
  $('#detail').innerHTML = `${nav}
  ${W ? `<div class="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm font-semibold">이 팀은 2차 최종 심사 참가를 포기(기권)했습니다. 채점하지 않습니다. ${esc(typeof e.withdrawn[round.id] === 'string' && e.withdrawn[round.id] !== '기권' ? e.withdrawn[round.id] : '')} 다음 팀으로 넘어가세요.</div>` : ''}
  ${locked ? `<div class="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm font-semibold">${sub.recuse ? '회피로 제출한 심사표입니다.' : `제출 완료된 심사표입니다 (${sub.total}점).`} ${new Date(sub.submittedAt).toLocaleString('ko-KR')} 제출 · 수정은 사업단에 제출 취소 요청</div>` : ''}
  <section class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
    <div class="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-2">
      <h2 class="font-bold text-sm sm:text-base text-slate-800">심사 대상 출품작</h2>
      <span class="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">${lv.badge} ${lv.name} · ${idx}번</span>
    </div>
    <div class="p-5 space-y-3">
      <p class="text-xs text-indigo-700 bg-indigo-50/60 rounded-lg px-3 py-2"><b>${lv.name}</b>: ${esc(lv.desc)}</p>
      <p class="text-lg font-bold text-slate-900 leading-snug">${esc(e.title)}</p>
      <div class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-600">
        <span>대표자 <b class="text-slate-800">${esc(e.leader)}</b></span>
        <span>학과 <b class="text-slate-800">${esc(e.dept)}</b></span>
        ${e.advisor ? `<span>지도교수 <b class="text-slate-800">${esc(e.advisor)}</b></span>` : ''}
      </div>
      <div id="links-box" class="pt-1">${linksHtml(e, round)}</div>
      ${e.note ? `<p class="text-xs text-slate-500 bg-slate-50 rounded-lg p-3">${esc(e.note)}</p>` : ''}
    </div>
  </section>
  ${W ? '' : `
  <section class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 ${locked ? 'locked' : ''}">
    <label class="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" id="recuse" ${st.recuse ? 'checked' : ''} ${locked ? 'disabled' : ''} class="mt-1 w-4 h-4"/>
      <span><span class="font-semibold text-sm">이해충돌로 이 출품작 심사를 회피합니다</span>
      <span class="block text-xs text-slate-500">지도교수이거나 팀원과 친족·지도 관계인 경우. 회피한 출품작은 나머지 심사위원 점수의 평균으로 산정합니다.</span></span>
    </label>
    <input id="recuse-reason" value="${esc(st.recuseReason || '')}" class="${st.recuse ? '' : 'hidden'} mt-3 w-full rounded-lg border border-slate-300 py-2 px-3 text-sm" placeholder="관계 (예: 지도교수)"/>
  </section>

  <div id="score-wrap" class="space-y-6 ${st.recuse ? 'hidden' : ''} ${locked ? 'locked' : ''}">
    <section class="bg-gradient-to-br from-slate-900 to-indigo-950 rounded-xl text-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-lg">
      <div><p class="text-xs text-indigo-200">${esc(round.name)} · ${BASIS_LABEL[round.basis]} · ${lv.name} 평가표</p>
      <p class="text-sm text-slate-300 mt-1">${round.mode === 'advance' ? `분야별 고득점순 ${round.count}팀이 다음 심사에 진출합니다. 이 점수는 진출팀 선정에만 씁니다.` : '심사위원 평균 점수로 분야별 1·2·3등을 정합니다.'}</p></div>
      <div class="text-right"><p class="text-xs text-indigo-200">현재 총점</p><p class="text-3xl font-extrabold"><span id="total">${total}</span><span class="text-base text-slate-400"> / 100</span></p></div>
    </section>
    <section class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200">
        <h2 class="font-bold text-sm sm:text-base text-slate-800">평가 항목</h2>
        <p class="text-xs text-slate-500 mt-0.5">항목별 배점 안에서 정수로 입력하세요.</p>
      </div>
      <div class="divide-y divide-slate-100">${itemRows}</div>
    </section>
    ${verifyHtml}
  </div>

  <section class="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3 ${locked ? 'locked' : ''}">
    <label class="block"><span class="block text-xs font-semibold text-slate-500 mb-1">심사 의견 (선택${verify ? ', 작동 검증 의견 포함' : ''})</span>
      <textarea id="comment" rows="3" class="w-full rounded-lg border border-slate-300 py-2 px-3 text-sm" placeholder="${round.basis === 'plan' ? '보완 기획안에 반영할 의견 등' : '판단 근거, 보완 사항 등'}">${esc(st.comment || '')}</textarea></label>
    <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
      <p class="text-xs text-slate-500">심사위원 <b>${esc(auth.name)}</b> · 심사일 ${esc(round.date)} · 배점 기준에 따라 공정하게 평가하였음을 확인합니다.</p>
      ${locked ? '' : `<div class="flex gap-2"><button id="save-draft" class="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50">임시 저장</button>
      <button id="submit" class="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold">제출</button></div>`}
    </div>
  </section>`}`;

  $('#detail').querySelectorAll('[data-go]').forEach((b) => b.onclick = () => select(Number(b.dataset.go)));
  renderGuide();
  if (W) return;
  if (locked) { updateSaving(st); return; }
  bindEditor(e, items, verify, st);
}

function collect(items, st) {
  const out = { recuse: $('#recuse').checked, recuseReason: $('#recuse-reason').value.trim(), scores: {}, verify: { ...st.verify, notes: {} }, comment: $('#comment').value };
  for (const it of items) { const v = document.querySelector(`[data-score="${it.key}"]`).value; if (v !== '') out.scores[it.key] = Number(v); }
  document.querySelectorAll('[data-vnote]').forEach((i) => out.verify.notes[i.dataset.vnote] = i.value);
  document.querySelectorAll('[data-time]').forEach((i) => out.verify[i.dataset.time] = i.value === '' ? null : Number(i.value));
  const ar = document.querySelector('[data-accreason]'); if (ar) out.verify.accuracyReason = ar.value;
  return out;
}

function pickState(v) {
  const o = { accuracy: v.accuracy ?? null };
  for (const vi of VERIFY_ITEMS) if (typeof v[vi.key] === 'boolean') o[vi.key] = v[vi.key];
  return o;
}

function updateSaving(st) {
  const el = $('#saving'); if (!el) return;
  const b = Number(st.verify?.timeBefore), a = Number(st.verify?.timeAfter);
  el.textContent = b > 0 && a >= 0 && st.verify.timeBefore != null && st.verify.timeAfter != null ? `${(((b - a) / b) * 100).toFixed(1)}%` : '-';
}

function bindEditor(e, items, verify, st) {
  const key = draftKey(e.id);
  const persist = () => { Object.assign(st, collect(items, st)); store.draft(key, st); renderListIconsOnly(); if (guideOpen && guideTab === 'sheet') renderGuide(); };
  const recalc = () => {
    const t = items.reduce((a, it) => a + (Number(document.querySelector(`[data-score="${it.key}"]`).value) || 0), 0);
    $('#total').textContent = t; if ($('#total-bar')) $('#total-bar').textContent = t;
  };

  // 점수 칸: 누르면 전체 선택, Enter = 다음 항목(마지막 항목에서는 제출 버튼)
  const scoreInputs = [...document.querySelectorAll('[data-score]')];
  scoreInputs.forEach((inp, i) => {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const nx = scoreInputs[i + 1];
      if (nx) nx.focus(); else $('#submit').focus();
    });
  });

  document.querySelectorAll('[data-score]').forEach((inp) => {
    const it = items.find((x) => x.key === inp.dataset.score);
    const range = document.querySelector(`[data-range="${it.key}"]`);
    inp.addEventListener('input', () => {
      let v = inp.value;
      if (v !== '') { v = Math.max(0, Math.min(it.max, Math.round(Number(v)))); if (String(v) !== inp.value) inp.value = v; range.value = v; range.classList.remove('opacity-40'); }
      recalc(); persist();
    });
    range.addEventListener('input', () => { inp.value = range.value; range.classList.remove('opacity-40'); recalc(); persist(); });
  });
  $('#recuse').onchange = () => { $('#score-wrap').classList.toggle('hidden', $('#recuse').checked); $('#recuse-reason').classList.toggle('hidden', !$('#recuse').checked); persist(); };
  $('#recuse-reason').oninput = persist;
  $('#comment').oninput = persist;
  document.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => {
    st.verify[b.dataset.v] = b.dataset.val === '1';
    document.querySelectorAll(`[data-v="${b.dataset.v}"]`).forEach((x) => x.classList.remove('yes', 'no'));
    b.classList.add(b.dataset.val === '1' ? 'yes' : 'no'); persist();
  });
  document.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => {
    st.verify.accuracy = b.dataset.acc;
    document.querySelectorAll('[data-acc]').forEach((x) => x.classList.remove('yes', 'no'));
    b.classList.add(b.dataset.acc === 'keep' ? 'yes' : 'no'); persist();
  });
  document.querySelectorAll('[data-vnote],[data-time],[data-accreason]').forEach((i) => i.addEventListener('input', () => { persist(); updateSaving(st); }));
  updateSaving(st);

  $('#save-draft').onclick = () => { persist(); const b = $('#save-draft'); b.textContent = '저장됨'; setTimeout(() => (b.textContent = '임시 저장'), 1200); };
  $('#submit').onclick = () => {
    const d = collect(items, st);
    const missing = d.recuse ? (d.recuseReason ? [] : ['회피 사유']) : [
      ...items.filter((it) => d.scores[it.key] == null).map((it) => it.label),
      ...(verify ? VERIFY_ITEMS.filter((vi) => typeof st.verify[vi.key] !== 'boolean').map((vi) => `작동 검증: ${vi.label}`) : []),
    ];
    if (missing.length) return alert(`아래 항목을 입력하세요.\n- ${missing.join('\n- ')}`);
    const total = items.reduce((a, it) => a + d.scores[it.key], 0);
    const pass = verify ? VERIFY_ITEMS.every((vi) => st.verify[vi.key] === true) : null;
    $('#confirm-body').innerHTML = `<p class="font-semibold">${esc(e.title)} <span class="text-slate-400 font-normal">(${esc(e.leader)})</span></p>` + (d.recuse
      ? `<p>이해충돌 <b>회피</b>로 제출합니다. 사유: ${esc(d.recuseReason)}</p>`
      : `<ul class="text-xs space-y-1">${items.map((it) => `<li class="flex justify-between"><span>${esc(it.label)}</span><b>${d.scores[it.key]} / ${it.max}</b></li>`).join('')}</ul>
         <p class="flex justify-between border-t pt-2"><span>총점</span><b class="text-indigo-700">${total} / 100</b></p>
         ${verify ? `<p class="flex justify-between"><span>작동 검증</span><b class="${pass ? 'text-emerald-600' : 'text-rose-600'}">${pass ? '통과' : '미통과'}</b></p>` : ''}`);
    $('#confirm-modal').classList.remove('hidden');
    $('#confirm-ok').onclick = async () => {
      $('#confirm-ok').disabled = true;
      try {
        const r = await api('/api/judge/submit', { method: 'POST', body: JSON.stringify({ round: auth.round, entryId: e.id, ...d, verify: { ...d.verify, ...pickState(st.verify) } }) });
        sheet.mine[e.id] = r.submission; store.draft(key, null);
        $('#confirm-modal').classList.add('hidden');
        // 다음 발표 팀(지금 팀 뒤에서 아직 안 낸 첫 팀, 없으면 앞쪽에서 남은 팀)
        const seq = visible(), at = seq.findIndex((x) => x.id === e.id);
        const next = [...seq.slice(at + 1), ...seq.slice(0, at)].find((x) => !sheet.mine[x.id] && !wd(x));
        renderHeader();
        if (next) select(next.id); else { renderList(); alert('선택한 분야의 심사표를 모두 제출했습니다. 감사합니다.'); }
      } catch (err) { alert(err.message); }
      finally { $('#confirm-ok').disabled = false; }
    };
  };
}
$('#confirm-cancel').onclick = () => $('#confirm-modal').classList.add('hidden');

function renderListIconsOnly() {
  // 작성중 표시만 갱신 (입력 포커스 유지)
  document.querySelectorAll('#sidebar button').forEach((b) => {
    const e = sheet.entries.find((x) => x.id === Number(b.dataset.id));
    const st = statusOf(e);
    const span = b.querySelector('span');
    if (st === 'draft') span.innerHTML = '<span class="text-amber-500">◐</span>';
  });
}

// ---------- 제출 자료 표시 ----------
// 링크 이름 "문항: 파일 이름 [종류]"을 문항별로 묶어 무슨 자료인지 바로 보이게 함
const LINK_CATS = [
  ['발표자료', '발표 자료', '현장 발표에 쓰는 슬라이드'],
  ['보완기획안', '보완 기획안', '1차 심사 의견을 반영한 기획안 [양식 2]'],
  ['제출양식', '제출 양식', '결과보고서 · 처리시간 측정 기록표 · 테스트 결과표 · 계정 활용 내역서 등'],
  ['시연영상', '시연영상', '작동 장면 녹화 · 작동 검증 판단 자료'],
  ['자동화결과물', '자동화 결과물', '실행파일 · 워크플로 · 실행로그 · 측정 원자료'],
  ['추가개선내역', '추가 개선 내역', '수업 종료 후 추가 개선 · 현장검증 자료(PoC)'],
  ['대용량 링크', '대용량 공유 링크', '용량이 커서 드라이브 링크로 낸 자료(영상 등)'],
];
const VERIFY_DOC = /테스트|처리시간|실행로그|로그|결과보고서|측정|시연/;
// 파일명 규칙(분야_학과_대표자_결과물명_서류구분)으로 낸 긴 이름에서 서류 이름만 남김
const nz = (s) => String(s || '').replace(/[\s·.,'"‘’“”()\-]/g, '').toLowerCase();
const DOC_NAMES = [[/양식\s*4|결과\s*보고/, '결과보고서 [양식 4]'], [/양식\s*5|처리\s*시간/, '처리시간 측정 기록표 [양식 5]'], [/양식\s*6|테스트/, '테스트 결과표 [양식 6]'],
  [/양식\s*7|추가\s*개선/, '추가 개선내역서·현장검증 보고서 [양식 7]'], [/양식\s*8|계정/, '계정 활용 내역서 [양식 8]']];
function tidyName(name, e) {
  let parts = String(name).replace(/[ᄀ-ᇿ㄰-㆏]+$/, '').split('_').map((s) => s.trim()).filter(Boolean);
  // 서버에서 50자로 잘린 이름은 마지막 칸이 중간에 끊긴 것이므로 버림
  if (parts.length >= 3 && String(name).length >= 48) parts.pop();
  if (parts.length >= 3 && e) {
    const t = nz(e.title), ld = nz(e.leader), dp = nz(e.dept);
    const keep = parts.filter((p) => {
      const q = nz(p);
      if (!q) return false;
      if (/^(아이디어(공모전)?|(ai)?자동화해커톤|해커톤|poc|icpbl.*|캡스톤.*|lv\d|level\d|l\d)$/.test(q)) return false;
      if (q === ld || (dp && q === dp) || /^[가-힣]{2,10}(학과|과)$/.test(p.trim())) return false;
      if (q.length >= 3 && (t.includes(q) || q.includes(t.slice(0, Math.max(4, Math.min(8, t.length)))))) return false;
      return true;
    });
    // 남는 칸이 없으면 이름이 잘린 것: 서류 종류를 이름으로 알 수 없음
    if (keep.length) parts = keep; else return '';
  }
  let out = parts.join(' · ').replace(/^\[양식\s*(\d+)\]\s*/, '양식$1 ');
  const doc = DOC_NAMES.find(([re]) => re.test(out) && out.length <= 24 && !/로그|원자료|증빙|캡처|캡쳐/.test(out));
  if (doc) out = doc[1] + (/_0?(\d+)$/.test(name) ? ` ${name.match(/_0?(\d+)$/)[1]}` : '');
  return out;
}
function parseLink(l, e) {
  let label = String(l.label || '자료').normalize('NFC'), old = '', type = '';
  const m = label.match(/^\(이전 제출 ([^)]*)\)\s*/); if (m) { old = m[1]; label = label.slice(m[0].length); }
  const t = label.match(/\s*\[([^\]]{1,8})\]$/); if (t) { type = t[1]; label = label.slice(0, t.index); }
  const c = label.match(/^([^:]{1,20}):\s*(.+)$/);
  const base = c ? c[1].trim() : label.replace(/\s*\d+$/, '').trim();
  const cat = LINK_CATS.find(([k]) => k === base);
  const num = label.match(/\s(\d+)$/);
  const raw = cat ? (c ? c[2].trim() : num ? `파일 ${num[1]}` : cat[1]) : label;
  const name = cat && c ? (tidyName(raw, e) || `${cat[1]} (이름 잘림 · 열어서 확인)`) : raw;
  if (type === '코드') type = '웹·코드';
  return { cat: cat ? cat[0] : null, name, raw, type, old, url: l.url };
}
// 분야별로 꼭 있어야 할 서류가 제출 자료에 있는지(파일 이름 기준) 한 줄로 보여 줌
function docCheck(e, round, ps) {
  const has = (f) => ps.some((p) => !p.old && f(p));
  const nm = (re) => (p) => re.test(p.name) || re.test(p.raw || '');
  const list = needsVerify(e.level, round)
    ? [['발표 자료', (p) => p.cat === '발표자료'], ['결과보고서', nm(/결과\s*보고/)], ['처리시간 측정 기록표', nm(/처리\s*시간/)], ['테스트 결과표', nm(/테스트/)],
       ['계정 활용 내역서', nm(/계정/)], ['시연영상', (p) => p.cat === '시연영상' || p.cat === '대용량 링크' || p.type === '영상'], ['실행로그', nm(/로그/)],
       ...(e.level === 'L3' ? [['추가 개선 내역', (p) => p.cat === '추가개선내역' || /추가\s*개선|현장\s*검증/.test(p.name)]] : [])]
    : [['보완 기획안', (p) => p.cat === '보완기획안' && !/계정/.test(p.name)], ['발표 자료', (p) => p.cat === '발표자료'], ['계정 활용 내역서', nm(/계정/)]];
  const rows = list.map(([n, f]) => [n, has(f)]);
  const miss = rows.filter(([, ok]) => !ok).length;
  return `<div class="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]"><span class="font-bold text-slate-600">필수 서류</span>${rows.map(([n, ok]) => `<span class="px-1.5 py-0.5 rounded ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}">${ok ? '✓' : '✕'} ${esc(n)}</span>`).join('')}${miss ? '<span class="text-slate-400">✕는 파일 이름으로 찾지 못한 서류(다른 이름으로 냈을 수 있음)</span>' : ''}</div>`;
}
const TYPE_CLS = { PDF: 'bg-rose-100 text-rose-700', PPT: 'bg-orange-100 text-orange-700', 영상: 'bg-violet-100 text-violet-700', 엑셀: 'bg-emerald-100 text-emerald-700', Word: 'bg-sky-100 text-sky-700', 한글: 'bg-sky-100 text-sky-700' };
function linkBtn(p, verifyLv, ref) {
  const hint = verifyLv && !ref && (p.cat === '시연영상' || VERIFY_DOC.test(p.name));
  return `<a href="${esc(p.url)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${ref ? 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100' : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50'} ${p.old ? 'opacity-60' : ''}">
    ${p.type ? `<span class="px-1 rounded text-[10px] font-bold ${TYPE_CLS[p.type] || 'bg-slate-100 text-slate-600'}">${esc(p.type)}</span>` : ''}<span title="${esc(p.raw || p.name)}">${esc(p.name)}</span>${p.old ? `<span class="text-[10px] font-normal text-slate-500">이전 제출 ${esc(p.old)}</span>` : ''}${hint ? '<span class="text-[10px] font-bold text-emerald-700">검증 참고</span>' : ''}<span class="text-slate-400">↗</span></a>`;
}
function linksHtml(e, round) {
  const rIdx = META.rounds.findIndex((r) => r.id === round.id);
  const lr = (l) => (l.round && META.rounds.some((r) => r.id === l.round) ? l.round : META.rounds[0]?.id);
  const verifyLv = needsVerify(e.level, round);
  const mine = (e.links || []).filter((l) => lr(l) === round.id).map((l) => parseLink(l, e));
  let html = '';
  if (mine.length) {
    const groups = [...LINK_CATS.map(([k, n, d]) => [k, n, d, mine.filter((p) => p.cat === k)]), [null, '기타 자료', '', mine.filter((p) => !p.cat)]].filter((g) => g[3].length);
    html += `<p class="text-xs font-bold text-slate-700 mb-2">${esc(round.name)} 제출 자료 <span class="font-normal text-slate-400">${mine.length}개 · 누르면 새 창으로 열림</span></p>${rIdx > 0 ? docCheck(e, round, mine) : ''}
    <div class="rounded-lg border border-slate-200 divide-y divide-slate-100">${groups.map(([, n, d, ps]) => `<div class="p-2.5 grid grid-cols-1 lg:grid-cols-12 gap-2 items-start">
      <div class="lg:col-span-3"><p class="text-xs font-bold text-slate-800">${esc(n)}</p>${d ? `<p class="text-[11px] text-slate-500 leading-snug">${esc(d)}</p>` : ''}</div>
      <div class="lg:col-span-9 flex flex-wrap gap-1.5">${ps.map((p) => linkBtn(p, verifyLv, false)).join('')}</div></div>`).join('')}</div>`;
  } else if (rIdx > 0) {
    html += `<p class="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">${esc(round.name)} 제출 자료가 아직 없습니다. 제출 마감 후 자동으로 표시됩니다(1분마다 확인).</p>`;
  } else html += '<p class="text-xs text-slate-400">등록된 자료 링크 없음</p>';
  const prev = META.rounds.map((r, i) => [r, i]).filter(([r, i]) => r.id !== round.id && (rIdx < 0 || i < rIdx))
    .map(([r]) => [r, (e.links || []).filter((l) => lr(l) === r.id)]).filter(([, ls]) => ls.length);
  for (const [r, ls] of prev) html += `<details class="mt-2"><summary class="text-xs font-semibold text-slate-500 cursor-pointer">${esc(r.name)} 자료(참고) ${ls.length}개</summary><div class="flex flex-wrap gap-1.5 mt-2">${ls.map((l) => linkBtn({ ...parseLink(l), name: l.label, type: '' }, false, true)).join('')}</div></details>`;
  return html;
}

// ---------- 자료·제출 상태 자동 갱신(1분마다) ----------
async function refreshSheet() {
  if (!auth || !sheet.round || document.visibilityState !== 'visible') return;
  let s; try { s = await api(`/api/judge/sheet?round=${encodeURIComponent(auth.round)}`); } catch { return; }
  const sig = (x) => JSON.stringify(x.entries.map((e) => [e.id, e.order]));
  const lsig = (x) => JSON.stringify(x.entries.map((e) => e.links));
  const msig = (x) => JSON.stringify(Object.keys(x.mine).sort());
  const typing = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (sig(s) !== sig(sheet) || (msig(s) !== msig(sheet) && !typing)) { sheet = s; renderHeader(); renderList(); return; }
  if (lsig(s) !== lsig(sheet)) {
    sheet.entries = s.entries;
    const e = sheet.entries.find((x) => x.id === currentId);
    if (e && $('#links-box')) $('#links-box').innerHTML = linksHtml(e, sheet.round);
  }
}
setInterval(refreshSheet, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshSheet(); });

// ---------- 오른쪽 안내 패널 ----------
const GUIDE = window.GUIDE || {};
const GTABS = [['time', '타임테이블'], ['criteria', '평가 기준'], ['sheet', '내 평가표'], ['notice', '진행 안내']];
let guideOpen = store.draft('guideOpen');
if (guideOpen === null) guideOpen = window.innerWidth >= 1500;
let guideTab = store.draft('guideTab') || 'time';
let guideLevel = null;
const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const SHORT = { problem: '문제', creative: '창의', impl: '구현', effect: '효과', feasible: '실현', account: '계정' };
function setGuide(open) {
  guideOpen = open; store.draft('guideOpen', open);
  $('#guide').classList.toggle('hidden', !open);
  $('#guide-btn').textContent = open ? '안내 패널 닫기 ◂' : '타임테이블·평가 기준·평가표 ▸';
  renderGuide();
}
$('#guide-btn').onclick = () => setGuide(!guideOpen);
$('#guide-close').onclick = () => setGuide(false);
function goEntry(id) {
  if (!visible().some((x) => x.id === id)) { auth.level = 'ALL'; store.set('auth', auth); renderHeader(); }
  select(id);
  if (window.innerWidth < 768) setGuide(false);
}
function renderGuide() {
  if (!guideOpen || !sheet.round) return;
  $('#guide-tabs').innerHTML = GTABS.map(([k, l]) => `<button class="tab ${guideTab === k ? 'on' : ''}" data-g="${k}">${l}</button>`).join('');
  $('#guide-tabs').querySelectorAll('button').forEach((b) => b.onclick = () => { guideTab = b.dataset.g; store.draft('guideTab', guideTab); renderGuide(); });
  const body = { time: guideTime, criteria: guideCriteria, sheet: guideSheet, notice: guideNotice }[guideTab] || guideTime;
  $('#guide-body').innerHTML = body();
  $('#guide-body').querySelectorAll('[data-pick]').forEach((el) => el.onclick = () => goEntry(Number(el.dataset.pick)));
  $('#guide-body').querySelectorAll('[data-lv]').forEach((el) => el.onclick = () => { guideLevel = el.dataset.lv; renderGuide(); });
}
const stIcon = (e) => ({ done: '<span class="text-emerald-600">●</span>', recuse: '<span class="text-slate-400">⊘</span>', draft: '<span class="text-amber-500">◐</span>', none: '<span class="text-slate-300">○</span>', withdrawn: '<span class="text-rose-500 font-bold">✕</span>' }[statusOf(e)]);
function guideTime() {
  const g = GUIDE[auth.round];
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = g && today === g.date ? d.getHours() * 60 + d.getMinutes() : -1;
  if (!g) return `<p class="text-slate-500">이 심사 구분의 일정 정보가 없습니다.</p>`;
  let html = `<p class="text-xs text-slate-500 mb-2">${esc(g.date)} · ${esc(g.place)}<br>팀당 ${g.slotMin}분(발표 3분 + 질의응답 1분 + 교대 1분) · 팀을 누르면 그 팀 심사표로 이동</p>`;
  for (const b of g.schedule) {
    const on = now >= toMin(b.from) && now < toMin(b.to);
    html += `<div class="mt-2 rounded-lg ${on ? 'bg-amber-50 border border-amber-300' : 'bg-slate-50 border border-slate-200'} px-3 py-2 flex justify-between gap-2"><b class="text-slate-800">${esc(b.title)}</b><span class="text-xs text-slate-500 whitespace-nowrap">${b.from} ~ ${b.to}${on ? ' · 지금' : ''}</span></div>`;
    if (!b.level) continue;
    const list = sheet.entries.filter((e) => e.level === b.level);
    html += `<div class="mt-1 divide-y divide-slate-100">${list.map((e, i) => {
      const s = toMin(b.from) + g.slotMin * i, live = now >= s && now < s + g.slotMin;
      return `<button data-pick="${e.id}" class="w-full text-left px-2 py-1.5 flex gap-2 items-start hover:bg-indigo-50 ${e.id === currentId ? 'bg-indigo-50 border-l-4 border-indigo-500' : 'border-l-4 border-transparent'}">
        <span class="text-[11px] text-slate-500 w-[4.6rem] flex-shrink-0 pt-0.5">${hhmm(s)}~${hhmm(s + g.slotMin)}</span>
        <span class="w-4 flex-shrink-0">${stIcon(e)}</span>
        <span class="min-w-0 text-xs"><b>${i + 1}. ${esc(e.leader)}</b>${wd(e) ? ' <b class="text-rose-600">기권</b>' : live ? ' <b class="text-amber-600">발표 중</b>' : ''}<br><span class="text-slate-500">${esc(e.title)}</span></span></button>`;
    }).join('')}</div>`;
  }
  return html;
}
function guideCriteria() {
  const round = sheet.round;
  const levels = Object.values(LEVELS).filter((l) => sheet.entries.some((e) => e.level === l.code));
  const cur = sheet.entries.find((x) => x.id === currentId);
  const lv = LEVELS[guideLevel && levels.some((l) => l.code === guideLevel) ? guideLevel : cur?.level || levels[0]?.code];
  if (!lv) return '<p class="text-slate-500">대상 출품작이 없습니다.</p>';
  const items = itemsFor(lv.code, round);
  const verify = needsVerify(lv.code, round);
  const tie = (window.CRITERIA.TIE_BREAK[lv.code] || []).map((k) => items.find((it) => it.key === k)?.label).filter(Boolean);
  return `<div class="flex gap-1 mb-3">${levels.map((l) => `<button data-lv="${l.code}" class="seg ${l.code === lv.code ? 'on' : ''}">${esc(l.short)}</button>`).join('')}</div>
  <p class="text-xs text-indigo-700 bg-indigo-50 rounded-lg px-3 py-2 mb-2"><b>${esc(lv.name)}</b>: ${esc(lv.desc)}</p>
  <table class="w-full text-xs border border-slate-200"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-1.5 text-left">평가 항목</th><th class="p-1.5 w-10">배점</th></tr></thead><tbody class="divide-y divide-slate-100">
  ${items.map((it) => `<tr class="align-top"><td class="p-1.5"><b>${esc(it.label)}</b><br><span class="text-slate-500">${esc(it.desc)}</span></td><td class="p-1.5 text-center font-bold">${it.max}</td></tr>`).join('')}
  <tr class="bg-slate-50"><td class="p-1.5 font-bold">합계</td><td class="p-1.5 text-center font-bold">${items.reduce((a, it) => a + it.max, 0)}</td></tr></tbody></table>
  ${verify ? `<p class="mt-3 text-xs font-bold text-slate-700">작동 검증 4개 항목 <span class="font-normal text-slate-500">(제출한 시연영상·테스트 결과표·실행로그로 판단)</span></p>
  <ol class="mt-1 text-xs text-slate-600 list-decimal pl-5 space-y-0.5">${VERIFY_ITEMS.map((vi) => `<li><b>${esc(vi.label)}</b>: ${esc(vi.desc)}</li>`).join('')}</ol>
  <p class="mt-1 text-xs text-rose-700">4개 모두 통과해야 "작동 검증 통과"이며, 통과한 출품작만 수상 대상입니다.</p>` : ''}
  <p class="mt-3 text-xs font-bold text-slate-700">순위 결정</p>
  <ul class="mt-1 text-xs text-slate-600 list-disc pl-5 space-y-0.5">
    <li>${round.mode === 'award' ? `분야별 1·2·3등은 심사위원 평균 점수로 정합니다${round.basis === 'demo' ? '(1차 점수는 반영하지 않음)' : ''}.` : `분야별 고득점순 ${round.count}팀이 다음 심사에 진출합니다.`}</li>
    ${tie.length ? `<li>동점 시: ${tie.map(esc).join(' → ')} 순으로 비교</li>` : ''}
    <li>이해충돌 팀은 "회피"로 제출하며, 나머지 심사위원 점수의 평균으로 산정합니다.</li></ul>`;
}
function guideSheet() {
  const round = sheet.round;
  let html = '<p class="text-xs text-slate-500 mb-2">내가 입력한 점수(제출 ● · 임시 저장 ◐). 줄을 누르면 그 팀 심사표로 이동합니다.</p>';
  for (const lv of Object.values(LEVELS)) {
    const list = visible().filter((e) => e.level === lv.code);
    if (!list.length) continue;
    const items = itemsFor(lv.code, round), verify = needsVerify(lv.code, round);
    let sum = 0, cnt = 0;
    const rows = list.map((e, i) => {
      const sub = sheet.mine[e.id], st = sub || store.draft(draftKey(e.id)) || null;
      const sc = Object.fromEntries(Object.entries(st?.scores || {}).filter(([, x]) => x !== '' && x != null));
      const filled = items.filter((it) => sc[it.key] != null).length;
      const total = items.reduce((a, it) => a + (Number(sc[it.key]) || 0), 0);
      if (sub && !sub.recuse) { sum += sub.total; cnt++; }
      const v = verify && st?.verify ? (VERIFY_ITEMS.every((vi) => st.verify[vi.key] === true) ? '<b class="text-emerald-600">통과</b>' : VERIFY_ITEMS.some((vi) => st.verify[vi.key] === false) ? '<b class="text-rose-600">미통과</b>' : '-') : '-';
      return `<tr data-pick="${e.id}" class="cursor-pointer hover:bg-indigo-50 ${e.id === currentId ? 'bg-indigo-50' : ''}">
        <td class="p-1 text-center">${stIcon(e)}</td><td class="p-1 whitespace-nowrap">${i + 1}. ${esc(e.leader.length > 6 ? e.leader.slice(0, 6) + '…' : e.leader)}</td>
        ${!sub && wd(e) ? `<td colspan="${items.length + 1}" class="p-1 text-center text-rose-500">기권</td>` : st?.recuse ? `<td colspan="${items.length + 1}" class="p-1 text-center text-slate-400">회피</td>` : `${items.map((it) => `<td class="p-1 text-center">${sc[it.key] ?? '<span class="text-slate-300">-</span>'}</td>`).join('')}<td class="p-1 text-center font-bold ${sub ? 'text-indigo-700' : 'text-amber-600'}">${filled ? total : '-'}</td>`}
        ${verify ? `<td class="p-1 text-center">${st?.recuse || (!sub && wd(e)) ? '' : v}</td>` : ''}</tr>`;
    }).join('');
    html += `<p class="mt-3 mb-1 text-xs font-bold text-slate-700">${esc(lv.badge)} ${esc(lv.name)} <span class="font-normal text-slate-500">제출 ${list.filter((e) => sheet.mine[e.id]).length}/${list.filter((e) => !wd(e)).length}${cnt ? ` · 내 평균 ${(sum / cnt).toFixed(1)}` : ''}</span></p>
    <div class="overflow-x-auto"><table class="w-full text-[11px] border border-slate-200"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-1"></th><th class="p-1 text-left">팀</th>${items.map((it) => `<th class="p-1 font-semibold" title="${esc(it.label)}">${SHORT[it.key] || esc(it.label.slice(0, 2))}<br><span class="font-normal">${it.max}</span></th>`).join('')}<th class="p-1">합계</th>${verify ? '<th class="p-1">검증</th>' : ''}</tr></thead><tbody class="divide-y divide-slate-100">${rows}</tbody></table></div>`;
  }
  return html;
}
function guideNotice() {
  const g = GUIDE[auth.round];
  if (!g) return '<p class="text-slate-500">이 심사 구분의 진행 안내가 없습니다.</p>';
  return `<p class="text-xs text-slate-500 mb-2">${esc(sheet.round.name)} · ${esc(g.date)} · ${esc(g.place)}</p>
  <dl class="space-y-2">${g.notice.map(([k, v]) => `<div class="rounded-lg border border-slate-200 p-2.5"><dt class="text-xs font-bold text-indigo-700">${esc(k)}</dt><dd class="text-xs text-slate-700 mt-0.5 leading-relaxed">${esc(v)}</dd></div>`).join('')}</dl>`;
}
setInterval(() => { if (guideOpen && guideTab === 'time') renderGuide(); }, 30000);
$('#guide').classList.toggle('hidden', !guideOpen);
$('#guide-btn').textContent = guideOpen ? '안내 패널 닫기 ◂' : '타임테이블·평가 기준·평가표 ▸';

// ---------- 시작 ----------
if (auth) load(); else openLogin();
