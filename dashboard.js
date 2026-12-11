/* ===== v3.1: Tablero y Resultados CBC rediseñados =====
   Solo lectura: reutiliza visits, PADRON, MATRIZ, visitCalc, operationalRow, ensureMeasures.
   No cambia permisos, SQL ni la lógica de registro. */

const DV_PER_PAGE = 12;
const DV_SEG = ['Seguimiento', 'Subsanación', 'Verificación'];
const DV_STATES = [
  ['Visitado', 'st-ok'], ['Medidas pendientes', 'st-warn'], ['Con seguimiento', 'st-follow'],
  ['En proceso', 'st-prog'], ['Sin visitar', 'st-none']
];
const DV_LV = ['#c8414b', '#ec9b86', '#b8bec7', '#6aabf1', '#1b64be'];
const DV_LV_LABEL = ['Deficiente', 'Inicio', 'En proceso', 'Satisfactorio', 'Sobresaliente'];
const DV_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
let dvPage = 0, dvVisPage = 0, dvActiveTab = 'ie', dvPresetSel = 'all', dvSpecNames = [];

/* ---------- utilidades ---------- */
function dvDate(s) { if (!s) return null; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? null : d }
function dvIso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
function dvFmt(s, short) { const d = dvDate(s); if (!d) return '—'; return d.getDate() + ' ' + DV_MONTHS[d.getMonth()] + (short ? '' : ' ' + d.getFullYear()) }
function dvToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
function dvDays(s) { const d = dvDate(s); return d ? Math.round((d - dvToday()) / 864e5) : null }
function dvPctOf(n, d) { return d ? Math.round(n / d * 100) : 0 }
function dvShortCbc(cbc) { return String(cbcName(cbc) || cbc).replace(/\s*\(.*\)\s*$/, '') }
function dvDiagClass(sum) { return sum >= 162 ? 'good' : sum >= 126 ? 'warn' : 'bad' }
function dvIdxBar(p, sum) { if (p == null) return '<span class="dvMuted">—</span>'; const c = dvDiagClass(sum ?? p * 1.8); return `<span class="dvIdx ${c}"><i style="width:${p}%"></i></span><b>${p}%</b>` }
function dvEmpty(t) { return `<div class="dvEmpty">${t}</div>` }
function dvData() { return dashFilteredVisits().filter(v => v.status !== 'Anulada') }
function dvLvColor(avg) { if (avg == null || avg === '') return '#eef2f6'; const x = Math.max(1, Math.min(5, avg)) - 1, i = Math.min(3, Math.floor(x)), t = x - i; const a = DV_LV[i], b = DV_LV[i + 1]; const h = k => parseInt(k, 16); const mix = j => Math.round(h(a.substr(j, 2)) * (1 - t) + h(b.substr(j, 2)) * t).toString(16).padStart(2, '0'); return '#' + mix(1) + mix(3) + mix(5) }
function dvPager(id, page, total, fn) {
  const pages = Math.max(1, Math.ceil(total / DV_PER_PAGE)), from = total ? page * DV_PER_PAGE + 1 : 0, to = Math.min(total, (page + 1) * DV_PER_PAGE);
  $(id).innerHTML = `<span>${from}–${to} de ${total}</span><div><button class="secondary" ${page <= 0 ? 'disabled' : ''} onclick="${fn}(-1)">‹ Anterior</button><button class="secondary" ${page >= pages - 1 ? 'disabled' : ''} onclick="${fn}(1)">Siguiente ›</button></div>`;
}

/* ---------- tooltip compartido ---------- */
(function () {
  document.addEventListener('mousemove', e => {
    const t = e.target.closest?.('[data-tip]'), view = e.target.closest?.('.view'), tip = view?.querySelector('.dvTip');
    document.querySelectorAll('.dvTip.on').forEach(x => { if (x !== tip || !t) x.classList.remove('on') });
    if (!t || !tip) return;
    tip.innerHTML = t.dataset.tip; tip.classList.add('on');
    const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
})();

/* ---------- filtros de periodo ---------- */
function dvPreset(p) {
  dvPresetSel = p; const t = dvToday(); let from = '';
  if (p === 'month') from = dvIso(new Date(t.getFullYear(), t.getMonth(), 1));
  else if (p === '30' || p === '90') { const d = new Date(t); d.setDate(d.getDate() - Number(p) + 1); from = dvIso(d) }
  $('dashFrom').value = from; $('dashTo').value = p === 'all' ? '' : dvIso(t); renderDash();
}
function dvCustom() { dvPresetSel = 'custom'; renderDash() }
clearDashFilters = function () { if ($('dashSpecialist')) $('dashSpecialist').value = ''; dvPreset('all') };
function dvSetSpec(i) { $('dashSpecialist').value = dvSpecNames[i] || ''; renderDash() }

/* ---------- pestañas de tablas ---------- */
function dvTab(t) {
  dvActiveTab = t; $('dvPaneIe')?.classList.toggle('hidden', t !== 'ie'); $('dvPaneVis')?.classList.toggle('hidden', t !== 'vis');
  $('dvTabIe')?.classList.toggle('active', t === 'ie'); $('dvTabVis')?.classList.toggle('active', t === 'vis');
  if (t === 'ie') renderCoverageTable(); else renderDashDetail();
}
function dvScrollTable() { $('dashDetailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
setCoverageStatus = function (s) { if ($('coverageStatus')) $('coverageStatus').value = s || ''; dvPage = 0; dvTab('ie'); dvScrollTable() };
setDashDetail = function (f, title) { dashDetailFilter = f || 'all'; dvVisPage = 0; dvTab('vis'); dvScrollTable() };
clearDashDetail = function () { dashDetailFilter = 'all'; dvVisPage = 0; renderDashDetail() };
function dvPageIe(d) { dvPage += d; renderCoverageTable() }
function dvPageVis(d) { dvVisPage += d; renderDashDetail() }
function dvSearchMatch(ie) { const q = ($('coverageSearch')?.value || '').trim().toLowerCase(); return !q || [ie?.CEN_EDU, ie?.COD_MOD, ie?.CODLOCAL, ie?.D_DIST, ie?.D_GESTION].join(' ').toLowerCase().includes(q) }

/* ---------- tabla: instituciones del padrón ---------- */
renderCoverageTable = function () {
  if (!$('coverageBody')) return;
  const st = $('coverageStatus')?.value || '', all = coverageRows().filter(r => dvSearchMatch(r.ie));
  const cnt = s => all.filter(r => r.state === s).length;
  $('dvStateChips').innerHTML = [['', 'Todos', all.length, '']].concat(DV_STATES.map(([s, c]) => [s, s, cnt(s), c])).map(([v, l, n, c]) => `<button class="dvChip ${st === v ? 'active' : ''}" onclick="setCoverageStatus('${v}')">${c ? `<i class="sw ${c}"></i>` : ''}${l}<b>${n}</b></button>`).join('');
  const rows = all.filter(r => !st || r.state === st);
  const order = { 'En proceso': 0, 'Medidas pendientes': 1, 'Con seguimiento': 2, 'Visitado': 3, 'Sin visitar': 4 };
  rows.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9) || String(b.lastFinal?.meta?.fecha || b.draft?.meta?.fecha || '').localeCompare(String(a.lastFinal?.meta?.fecha || a.draft?.meta?.fecha || '')) || String(a.ie.CEN_EDU || '').localeCompare(String(b.ie.CEN_EDU || ''), 'es'));
  const pages = Math.max(1, Math.ceil(rows.length / DV_PER_PAGE)); dvPage = Math.min(Math.max(0, dvPage), pages - 1);
  $('coverageBody').innerHTML = rows.slice(dvPage * DV_PER_PAGE, (dvPage + 1) * DV_PER_PAGE).map(r => {
    const v = r.lastFinal || r.draft || r.vv[0], c = r.lastFinal ? visitCalc(r.lastFinal) : null, mine = r.draft && (!r.draft.ownerId || r.draft.ownerId === authUser?.id);
    const cm = String(r.ie.COD_MOD || '').replace(/'/g, ''), cl = String(r.ie.CODLOCAL || '').replace(/'/g, '');
    let action;
    if (r.draft) action = (mine || isAdmin()) ? `<button class="dvAct" onclick="resumeVisit('${r.draft.id}')">Ver proceso</button>` : `<span class="dvMuted">A cargo de ${esc(r.draft.meta?.supervisor || 'otro especialista')}</span>`;
    else if (r.lastFinal) action = `<button class="dvAct" onclick="openFicha('${r.lastFinal.id}')">Ver ficha</button>`;
    else action = `<button class="dvAct" onclick="selectIE('${cm}','${cl}')">Nueva visita</button>`;
    return `<tr><td><b>${esc(r.ie.CEN_EDU || '')}</b><small>CM ${esc(r.ie.COD_MOD || '')} · CL ${esc(r.ie.CODLOCAL || '')} · ${esc(r.ie.D_GESTION || '')}</small></td><td>${esc(r.ie.D_DIST || '')}</td><td>${stateBadge(r.state)}</td><td class="nowrap">${v ? dvFmt(v.meta?.fecha) : '—'}</td><td>${esc(v?.meta?.supervisor || '—')}</td><td class="num">${c ? dvIdxBar(c.pct, c.sum) : '<span class="dvMuted">—</span>'}</td><td class="act">${action}</td></tr>`;
  }).join('') || `<tr><td colspan="7">${dvEmpty('No hay IESTP para los filtros seleccionados.')}</td></tr>`;
  dvPager('dvPagerIe', dvPage, rows.length, 'dvPageIe');
};

/* ---------- tabla: visitas registradas ---------- */
renderDashDetail = function () {
  if (!$('dashDetailBody')) return;
  const all = dvData().filter(v => dvSearchMatch(v.ie));
  const sets = { all: all, final: all.filter(v => v.status === 'Finalizada'), draft: all.filter(v => v.status === 'Borrador'), follow: all.filter(v => DV_SEG.includes(v.meta?.tipo)) };
  const f = sets[dashDetailFilter] ? dashDetailFilter : 'all';
  $('dvVisChips').innerHTML = [['all', 'Todas', ''], ['final', 'Cerradas', 's-closed'], ['draft', 'En proceso', 's-draft'], ['follow', 'Seguimientos', '']].map(([k, l, c]) => `<button class="dvChip ${f === k ? 'active' : ''}" onclick="setDashDetail('${k}')">${c ? `<i class="sw ${c}"></i>` : ''}${l}<b>${sets[k].length}</b></button>`).join('');
  const rows = sets[f].slice().sort((a, b) => String(b.meta?.fecha || '').localeCompare(String(a.meta?.fecha || '')));
  const pages = Math.max(1, Math.ceil(rows.length / DV_PER_PAGE)); dvVisPage = Math.min(Math.max(0, dvVisPage), pages - 1);
  $('dashDetailBody').innerHTML = rows.slice(dvVisPage * DV_PER_PAGE, (dvVisPage + 1) * DV_PER_PAGE).map(v => {
    const c = visitCalc(v), fin = v.status === 'Finalizada';
    return `<tr><td class="nowrap">${dvFmt(v.meta?.fecha)}</td><td><b>${esc(v.ie?.CEN_EDU || '')}</b><small>${esc(v.ie?.D_DIST || '')}</small></td><td>${esc(v.meta?.supervisor || '—')}</td><td>${esc(v.meta?.tipo || '')}</td><td class="num">${fin ? dvIdxBar(c.pct, c.sum) : `<span class="dvMuted">${c.res.reduce((a, r) => a + r.done, 0)}/36 ítems</span>`}</td><td>${fin ? '<span class="statusPill green">Cerrada</span>' : v.status === 'Borrador' ? '<span class="statusPill yellow">En proceso</span>' : `<span class="statusPill">${esc(v.status || '')}</span>`}</td><td class="act"><button class="dvAct" onclick="openFicha('${v.id}')">${fin ? 'Ver ficha' : 'Ver estado'}</button></td></tr>`;
  }).join('') || `<tr><td colspan="7">${dvEmpty('No hay visitas para este filtro.')}</td></tr>`;
  dvPager('dvPagerVis', dvVisPage, rows.length, 'dvPageVis');
};

/* ---------- tablero principal ---------- */
renderDash = function () {
  if (!$('dvCoverage')) return;
  const sel = $('dashSpecialist');
  if (sel) { const keep = sel.value, names = [...new Set(visits.map(v => v.meta?.supervisor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')); sel.innerHTML = '<option value="">Todos</option>' + names.map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join('') }
  document.querySelectorAll('.dvPresets button').forEach(b => b.classList.toggle('active', b.dataset.p === dvPresetSel));

  const data = dvData(), finals = data.filter(v => v.status === 'Finalizada'), drafts = data.filter(v => v.status === 'Borrador');
  const calcs = new Map(finals.map(v => [v, visitCalc(v)]));
  const avg = finals.length ? Math.round([...calcs.values()].reduce((s, c) => s + c.pct, 0) / finals.length) : null;
  const cr = coverageRows(), N = PADRON.length, byState = Object.fromEntries(DV_STATES.map(([s]) => [s, cr.filter(r => r.state === s).length]));
  const visited = cr.filter(r => r.finals.length).length, cov = dvPctOf(visited, N);
  const follow = data.filter(v => DV_SEG.includes(v.meta?.tipo)).length;
  const measures = data.flatMap(v => ensureMeasures(v).map(m => ({ m, v })));
  const open = measures.filter(x => x.m.status !== 'Subsanada'), overdue = open.filter(x => (dvDays(x.m.due_date) ?? 1) < 0);
  const specs = new Set(data.map(v => v.meta?.supervisor).filter(Boolean));
  const from = $('dashFrom')?.value, to = $('dashTo')?.value, sp = $('dashSpecialist')?.value;
  const period = !from && !to ? 'Todo el registro' : `${from ? dvFmt(from) : 'inicio'} – ${to ? dvFmt(to) : 'hoy'}`;
  $('dvSub').innerHTML = `${period}${sp ? ' · ' + esc(sp) : ''} · <b>${data.length}</b> visitas en el periodo · padrón de <b>${N}</b> IESTP`;

  /* Cobertura */
  const R = 54, C = 2 * Math.PI * R;
  $('dvCoverage').innerHTML = `<div class="dvCH"><div><h3>Cobertura del padrón</h3><p>IESTP con al menos una ficha cerrada · todo el registro</p></div></div>
  <div class="dvCovBody"><div class="dvRing" data-tip="<b>${visited}</b> de ${N} IESTP con ficha cerrada"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${R}" class="trk"/>${cov ? `<circle cx="64" cy="64" r="${R}" class="val" stroke-dasharray="${C * cov / 100} ${C}" transform="rotate(-90 64 64)"/>` : ''}</svg><div><b>${cov}%</b><span>${visited} de ${N}</span></div></div>
  <div class="dvCovRight"><div class="dvStack" role="img" aria-label="Estado del padrón">${DV_STATES.map(([s, c]) => byState[s] ? `<span class="${c}" style="flex:${byState[s]}" data-tip="<b>${s}</b><br>${byState[s]} IESTP · ${dvPctOf(byState[s], N)}%" onclick="setCoverageStatus('${s}')"></span>` : '').join('')}</div>
  <ul class="dvStateList">${DV_STATES.map(([s, c]) => `<li onclick="setCoverageStatus('${s}')"><i class="sw ${c}"></i><span>${s}</span><b>${byState[s]}</b><em>${dvPctOf(byState[s], N)}%</em></li>`).join('')}</ul></div></div>`;

  /* KPIs */
  const avgCls = avg == null ? '' : dvDiagClass(avg * 1.8), avgLbl = avg == null ? 'Sin fichas cerradas' : { good: 'Satisfactorio / óptimo', warn: 'Aceptable con observaciones', bad: 'En riesgo / crítico' }[avgCls];
  const k = (val, lbl, sub, on, cls = '') => `<article class="dvKpi ${cls}" ${on ? `onclick="${on}" tabindex="0" role="button"` : ''}><span>${lbl}</span><b>${val}</b><small>${sub}</small></article>`;
  $('dashCards').innerHTML =
    k(avg == null ? '—' : avg + '%', 'Índice global promedio', `<i class="dot ${avgCls}"></i>${avgLbl}`, '', 'dvKpiHero') +
    k(finals.length, 'Fichas cerradas', `de ${data.length} visitas registradas`, "setDashDetail('final')") +
    k(drafts.length, 'Visitas en proceso', drafts.length ? 'borradores por completar' : 'ningún borrador abierto', "setDashDetail('draft')") +
    k(follow, 'Seguimientos', 'seguimiento, subsanación o verificación', "setDashDetail('follow')") +
    k(open.length, 'Medidas abiertas', overdue.length ? `<span class="dvBad">${overdue.length} vencida${overdue.length > 1 ? 's' : ''}</span>` : 'ninguna vencida', "document.getElementById('dashMeasures').scrollIntoView({behavior:'smooth',block:'center'})") +
    k(specs.size, 'Especialistas activos', 'con visitas en el periodo', '');

  /* Desempeño por CBC */
  const sums = Array(7).fill(0), cnts = Array(7).fill(0);
  calcs.forEach(c => c.res.forEach((r, i) => { sums[i] += r.pct; cnts[i]++ }));
  const cbcs = [...new Set(MATRIZ.map(m => m.CBC))];
  $('dashBars').innerHTML = finals.length ? `<div class="dvCbcScale"><span></span><div><em class="l" style="left:70%">Aceptable 70% ┆</em><em style="left:90%">┆ 90% Óptimo</em></div><span></span></div>` + cbcs.map((cb, i) => {
    const p = cnts[i] ? Math.round(sums[i] / cnts[i]) : 0;
    return `<button class="dvCbcRow" onclick="show('resultados');resOpenCBC(${i})" data-tip="<b>${esc(cb)}</b> · ${esc(dvShortCbc(cb))}<br>Promedio ${p}% · ${cnts[i]} fichas"><span class="lbl"><b>${esc(cb)}</b><small>${esc(dvShortCbc(cb))}</small></span><span class="trk"><i class="${dvDiagClass(p * 1.8)}" style="width:${p}%"></i><u style="left:70%"></u><u style="left:90%"></u></span><span class="val">${p}%</span></button>`;
  }).join('') : dvEmpty('Aún no hay fichas cerradas en el periodo seleccionado.');

  /* Diagnóstico */
  const dg = { good: 0, warn: 0, bad: 0 }, bins = Array(10).fill(0);
  calcs.forEach(c => { dg[dvDiagClass(c.sum)]++; bins[Math.min(9, Math.floor(c.pct / 10))]++ });
  const maxBin = Math.max(1, ...bins);
  $('dvDiag').innerHTML = finals.length ? `<div class="dvDiagRows">${[['good', '✓', 'Satisfactorio / óptimo', '≥ 162 pts (90%)'], ['warn', '!', 'Aceptable con observaciones', '126 – 161 pts'], ['bad', '✕', 'En riesgo / crítico', '< 126 pts (70%)']].map(([c, ic, l, r]) => `<div class="dvDiagRow ${c}"><i>${ic}</i><span><b>${l}</b><small>${r}</small></span><strong>${dg[c]}</strong><em>${dvPctOf(dg[c], finals.length)}%</em></div>`).join('')}</div>
  <div class="dvHistHead">Distribución del índice global</div><div class="dvHist">${bins.map((n, i) => `<div class="col" data-tip="${i * 10}–${i === 9 ? 100 : i * 10 + 9}%: <b>${n}</b> ficha${n === 1 ? '' : 's'}">${n ? `<span>${n}</span>` : ''}<i class="${dvDiagClass((i * 10 + 5) * 1.8)}" style="height:${n / maxBin * 82}%"></i></div>`).join('')}</div><div class="dvHistAxis"><span>0%</span><span>50%</span><span>100%</span></div>` : dvEmpty('Sin fichas cerradas en el periodo.');

  /* Ritmo semanal */
  const wk = d => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return dvIso(x) };
  const dated = data.filter(v => dvDate(v.meta?.fecha));
  if (dated.length) {
    const ds = dated.map(v => dvDate(v.meta.fecha)), min = new Date(Math.min(...ds)), max = new Date(Math.max(...ds)), weeks = [];
    for (let d = dvDate(wk(min)); d <= max; d.setDate(d.getDate() + 7)) weeks.push(dvIso(d));
    const W = Object.fromEntries(weeks.map(w => [w, { c: 0, d: 0 }]));
    dated.forEach(v => { const o = W[wk(dvDate(v.meta.fecha))]; if (o) v.status === 'Finalizada' ? o.c++ : o.d++ });
    const mx = Math.max(1, ...weeks.map(w => W[w].c + W[w].d)), step = Math.ceil(mx / 4) || 1, top = step * 4, every = Math.ceil(weeks.length / 8);
    $('dashByDay').innerHTML = `<div class="dvCols"><div class="grid">${[4, 3, 2, 1, 0].map(i => `<span><em>${i * step}</em></span>`).join('')}</div><div class="bars">${weeks.map((w, i) => { const o = W[w]; return `<div class="col" data-tip="Semana del <b>${dvFmt(w)}</b><br>${o.c} cerrada${o.c === 1 ? '' : 's'} · ${o.d} en proceso"><div class="stk" style="height:${(o.c + o.d) / top * 100}%">${o.d ? `<i class="s-draft" style="flex:${o.d}"></i>` : ''}${o.c ? `<i class="s-closed" style="flex:${o.c}"></i>` : ''}</div><small>${i % every === 0 ? dvFmt(w, true) : ''}</small></div>` }).join('')}</div></div>`;
  } else $('dashByDay').innerHTML = dvEmpty('Sin visitas con fecha en el periodo.');

  /* Especialistas */
  const bySpec = {};
  data.forEach(v => { const n = v.meta?.supervisor || 'Sin identificar', o = bySpec[n] ??= { c: 0, d: 0, sum: 0, ies: new Set(), last: '' }; o.ies.add(v.ie?.COD_MOD); if (v.status === 'Finalizada') { o.c++; o.sum += calcs.get(v)?.pct || 0 } else o.d++; if ((v.meta?.fecha || '') > o.last) o.last = v.meta.fecha });
  const sr = Object.entries(bySpec).sort((a, b) => (b[1].c + b[1].d) - (a[1].c + a[1].d)); dvSpecNames = sr.map(x => x[0]);
  const smx = Math.max(1, ...sr.map(([, o]) => o.c + o.d));
  $('dashBySpecialist').innerHTML = sr.length ? `<div class="dvSpecHead"><span>Especialista</span><span>Visitas</span><span class="num">Índice prom.</span></div>` + sr.map(([n, o], i) => { const a = o.c ? Math.round(o.sum / o.c) : null; return `<button class="dvSpecRow ${sp === n ? 'active' : ''}" onclick="dvSetSpec(${sp === n ? -1 : i})" data-tip="<b>${esc(n)}</b><br>${o.c} cerradas · ${o.d} en proceso<br>${o.ies.size} IESTP · última visita ${dvFmt(o.last)}"><span class="nm">${esc(n)}</span><span class="sb"><span class="stk" style="width:${(o.c + o.d) / smx * 100}%">${o.c ? `<i class="s-closed" style="flex:${o.c}"></i>` : ''}${o.d ? `<i class="s-draft" style="flex:${o.d}"></i>` : ''}</span><b>${o.c + o.d}</b></span><span class="num">${a == null ? '<span class="dvMuted">—</span>' : `<span class="dvPill ${dvDiagClass(a * 1.8)}">${a}%</span>`}</span></button>` }).join('') + `<p class="dvFoot">Clic en un especialista para filtrar el tablero.</p>` : dvEmpty('Sin registros para los filtros seleccionados.');

  /* Medidas correctivas */
  const ms = { Pendiente: 0, 'En proceso': 0, Subsanada: 0 }; measures.forEach(x => { ms[x.m.status in ms ? x.m.status : 'Pendiente']++ });
  const list = open.slice().sort((a, b) => String(a.m.due_date || '9').localeCompare(String(b.m.due_date || '9'))).slice(0, 8);
  $('dashMeasures').innerHTML = measures.length ? `<div class="dvMeasures"><div class="dvMSum">
    <div class="dvMNums">${[['Total', measures.length, ''], ['Pendientes', ms.Pendiente, 'm-pend'], ['En proceso', ms['En proceso'], 'm-prog'], ['Subsanadas', ms.Subsanada, 'm-done']].map(([l, n, c]) => `<div><span>${c ? `<i class="sw ${c}"></i>` : ''}${l}</span><b>${n}</b></div>`).join('')}</div>
    <div class="dvStack thin">${[['Subsanada', 'm-done'], ['En proceso', 'm-prog'], ['Pendiente', 'm-pend']].map(([s, c]) => ms[s] ? `<span class="${c}" style="flex:${ms[s]}" data-tip="<b>${s}</b>: ${ms[s]} (${dvPctOf(ms[s], measures.length)}%)"></span>` : '').join('')}</div>
    <p class="dvMuted">${dvPctOf(ms.Subsanada, measures.length)}% de las medidas ya fueron subsanadas.</p>
    ${overdue.length ? `<div class="dvAlert"><b>⚠ ${overdue.length} medida${overdue.length > 1 ? 's' : ''} vencida${overdue.length > 1 ? 's' : ''}</b><span>Requieren seguimiento inmediato.</span></div>` : `<div class="dvAlert ok"><b>✓ Sin medidas vencidas</b><span>Todas están dentro de plazo o subsanadas.</span></div>`}
  </div><div class="dvMList"><div class="dvMListHead">Próximos vencimientos</div>${list.length ? `<table class="dvMini"><tbody>${list.map(({ m, v }) => { const d = dvDays(m.due_date); const when = d == null ? '—' : d < 0 ? `<span class="dvBad">vencida hace ${-d} d</span>` : d === 0 ? '<span class="dvWarn">vence hoy</span>' : d <= 7 ? `<span class="dvWarn">en ${d} d</span>` : `en ${d} d`; return `<tr><td><b>${esc(v.ie?.CEN_EDU || '')}</b><small>${esc(m.rec_code || '')} · ${esc(m.cbc || '')} · ${esc(m.status || '')}</small></td><td class="nowrap">${dvFmt(m.due_date)}<small>${when}</small></td><td class="act"><button class="dvAct" onclick="openFicha('${v.id}')">Ficha</button></td></tr>` }).join('')}</tbody></table>` : dvEmpty('No hay medidas abiertas.')}</div></div>` : dvEmpty('Sin medidas correctivas registradas en el periodo.');

  dvTab(dvActiveTab);
};

/* ======================= RESULTADOS CBC ======================= */
resTab = function (tab) { resActiveTab = tab; resPage = 0; renderResultados() };
renderResultados = function () {
  if (!$('resCards')) return;
  for (const [id, key] of [['resGestion', 'D_GESTION'], ['resDistrict', 'D_DIST']]) { const e = $(id); if (e.options.length === 1) [...new Set(PADRON.map(x => x[key]).filter(Boolean))].sort().forEach(x => e.add(new Option(x, x))) }
  const rows = resFiltered(), n = rows.length, f = rows.filter(r => r.state === 'Finalizado').length, p = rows.filter(r => r.state === 'En proceso').length, cur = $('resStatus').value;
  $('resCards').innerHTML = [['IESTP en la selección', n, '', 'de ' + PADRON.length + ' del padrón'], ['Finalizados', f, 'Finalizado', dvPctOf(f, n) + '% de la selección'], ['En proceso', p, 'En proceso', dvPctOf(p, n) + '% de la selección'], ['Sin registro', n - f - p, 'Sin registro', dvPctOf(n - f - p, n) + '% de la selección']]
    .map(([l, v, k, s]) => `<article class="dvKpi ${cur === k && k ? 'sel' : ''}" role="button" tabindex="0" onclick="$('resStatus').value='${cur === k ? '' : k}';renderResultados()"><span>${l}</span><b>${v}</b><small>${s}</small></article>`).join('');
  resPage = 0; resLevel = null;
  ['overview', 'chart', 'base'].forEach(t => { const K = t[0].toUpperCase() + t.slice(1); $('res' + K + 'Panel').classList.toggle('hidden', t !== resActiveTab); $('resTab' + K).classList.toggle('active', t === resActiveTab); $('resTab' + K).classList.remove('secondary') });
  if (resActiveTab === 'overview') resOverview(rows); else if (resActiveTab === 'chart') renderResItems(); else renderResWide(rows);
};

function dvLegendLv() { return `<div class="dvLegend">${DV_LV.map((c, i) => `<span><i class="sw" style="background:${c}"></i>${i + 1} · ${DV_LV_LABEL[i]}</span>`).join('')}</div>` }
function dvOpenItem(v) { resTab('chart'); const m = MATRIZ.find(x => x.Variable === v); $('resCBC').value = m?.CBC || ''; renderResItems(); $('resItem').value = v; renderResItemDetail() }

resOverview = function (rows) {
  const stats = resItemStats(rows), n = rows.length, groups = [...new Set(MATRIZ.map(m => m.CBC))];
  const f = rows.filter(r => r.state === 'Finalizado').length, p = rows.filter(r => r.state === 'En proceso').length, reg = f + p;
  const R = 54, C = 2 * Math.PI * R, cov = dvPctOf(reg, n);
  const cbcRows = groups.map((g, i) => {
    const ss = stats.filter(s => s.CBC === g), ns = [1, 2, 3, 4, 5].map(k => ss.reduce((a, s) => a + s['Nivel ' + k], 0)), t = ns.reduce((a, b) => a + b, 0), avg = t ? ns.reduce((a, v, j) => a + v * (j + 1), 0) / t : null;
    return `<button class="dvLvRow" onclick="resOpenCBC(${i})"><span class="lbl"><b>${esc(g)}</b><small>${esc(dvShortCbc(g))}</small></span><span class="dvStack">${t ? ns.map((v, j) => v ? `<span style="flex:${v};background:${DV_LV[j]}" data-tip="<b>${esc(g)}</b> · Nivel ${j + 1} (${DV_LV_LABEL[j]})<br>${v} valoraciones · ${(100 * v / t).toFixed(1)}%"></span>` : '').join('') : '<span class="none"></span>'}</span><span class="val">${avg == null ? '—' : avg.toFixed(2)}<small>/ 5</small></span></button>`;
  }).join('');
  const heat = groups.map(g => `<div class="dvHeatRow"><b>${esc(g)}</b><div>${stats.filter(s => s.CBC === g).map(s => { const m = MATRIZ.find(x => x.CBC === s.CBC && x.Código === s.Codigo); const dark = s.Promedio !== '' && (s.Promedio <= 1.6 || s.Promedio >= 4.2); return `<button class="cell ${dark ? 'dk' : ''}" style="background:${dvLvColor(s.Promedio)}" onclick="dvOpenItem('${m?.Variable}')" data-tip="<b>${esc(s.Codigo)} · ${esc(s.Indicador)}</b><br>Promedio ${s.Promedio === '' ? '—' : s.Promedio + ' / 5'} · ${s.Evaluados} evaluados"><span>${esc(s.Codigo)}</span><em>${s.Promedio === '' ? '—' : Number(s.Promedio).toFixed(1)}</em></button>` }).join('')}</div></div>`).join('');
  const crit = stats.filter(s => s.Promedio !== '').sort((a, b) => a.Promedio - b.Promedio).slice(0, 6);
  $('resOverviewPanel').innerHTML = `<div class="dvRow dvResTop">
    <article class="dvCard"><div class="dvCH"><div><h3>Avance de registro</h3><p>IESTP de la selección con ficha</p></div></div><div class="dvCovBody col"><div class="dvRing"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${R}" class="trk"/>${cov ? `<circle cx="64" cy="64" r="${R}" class="val" stroke-dasharray="${C * cov / 100} ${C}" transform="rotate(-90 64 64)"/>` : ''}</svg><div><b>${cov}%</b><span>${reg} de ${n}</span></div></div>
      <div class="dvCovRight"><div class="dvStack">${[[f, 'st-ok', 'Finalizado'], [p, 'st-prog', 'En proceso'], [n - reg, 'st-none', 'Sin registro']].map(([v, c, l]) => v ? `<span class="${c}" style="flex:${v}" data-tip="<b>${l}</b>: ${v}"></span>` : '').join('')}</div><ul class="dvStateList">${[[f, 'st-ok', 'Finalizado'], [p, 'st-prog', 'En proceso'], [n - reg, 'st-none', 'Sin registro']].map(([v, c, l]) => `<li onclick="$('resStatus').value='${l}';renderResultados()"><i class="sw ${c}"></i><span>${l}</span><b>${v}</b><em>${dvPctOf(v, n)}%</em></li>`).join('')}</ul></div></div></article>
    <article class="dvCard"><div class="dvCH"><div><h3>Valoraciones por CBC</h3><p>Distribución de puntajes y promedio · clic para ver sus indicadores</p></div></div>${cbcRows}${dvLegendLv()}</article></div>
  <div class="dvRow dvResBottom"><article class="dvCard"><div class="dvCH"><div><h3>Mapa de indicadores</h3><p>Promedio de cada uno de los 36 indicadores · clic para ver el detalle</p></div><div class="dvScale"><span>1</span><i style="background:linear-gradient(90deg,${DV_LV.join(',')})"></i><span>5</span></div></div><div class="dvHeat">${heat}</div></article>
  <article class="dvCard"><div class="dvCH"><div><h3>Indicadores más débiles</h3><p>Menor promedio en la selección</p></div></div>${crit.length ? crit.map(s => { const m = MATRIZ.find(x => x.CBC === s.CBC && x.Código === s.Codigo); return `<button class="dvCrit" onclick="dvOpenItem('${m?.Variable}')"><span class="code">${esc(s.Codigo)}</span><span class="nm">${esc(s.Indicador)}<small>${s.Evaluados} evaluados · ${s['Nivel 1'] + s['Nivel 2']} en nivel 1–2</small></span><span class="avg"><span class="trk"><i style="width:${s.Promedio / 5 * 100}%;background:${dvLvColor(s.Promedio)}"></i></span><b>${Number(s.Promedio).toFixed(2)}</b></span></button>` }).join('') : dvEmpty('Aún no hay valoraciones registradas.')}</article></div>`;
};

renderResItemDetail = function () {
  resLevel = null; const m = MATRIZ.find(m => m.Variable === $('resItem').value); if (!m) { $('resGraph').innerHTML = ''; return }
  const s = resItemStats(resFiltered()).find(x => x.Codigo === m.Código && x.CBC === m.CBC), mx = Math.max(1, ...[1, 2, 3, 4, 5].map(k => s['Nivel ' + k]));
  $('resGraph').innerHTML = `<div class="dvItemHead"><span class="dvTag">${esc(m.CBC)} · ${esc(m.Código)}</span><h3>${esc(m.Indicador)}</h3><p>${esc(m['Criterio técnico de verificación'] || '')}</p></div>
  <div class="dvItemGrid"><div class="dvItemStats">${[['Promedio', s.Promedio === '' ? '—' : Number(s.Promedio).toFixed(2), '/ 5'], ['Evaluados', s.Evaluados, 'IESTP'], ['Pendientes', s.Pendiente, 'sin valorar', 0], ['Sin visita', s['Sin visita'], 'IESTP', -1]].map(([l, v, u, d]) => `<${d == null ? 'div' : `button onclick="resDrill(${d})"`} class="dvStat"><span>${l}</span><b>${v}</b><small>${u}</small></${d == null ? 'div' : 'button'}>`).join('')}</div>
  <div class="dvLvCols">${[1, 2, 3, 4, 5].map((k, i) => { const v = s['Nivel ' + k], p = s.Evaluados ? 100 * v / s.Evaluados : 0; return `<button class="col" onclick="resDrill(${k})" data-tip="Nivel ${k} · ${DV_LV_LABEL[i]}<br><b>${v}</b> IESTP · ${p.toFixed(1)}%"><span class="v">${v}<small>${p.toFixed(0)}%</small></span><span class="lb"><i style="height:${v / mx * 100}%;background:${DV_LV[i]}"></i></span><span class="l"><b>${k}</b>${DV_LV_LABEL[i]}</span></button>` }).join('')}</div></div><p class="dvFoot">Clic en una columna para listar los IESTP de ese nivel.</p>`;
  $('resDrill').innerHTML = '';
};
const _dvResDrill = resDrill;
resDrill = function (k) { _dvResDrill(k); const d = $('resDrill'); d.classList.add('dvDrill'); d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) };

/* ---------- v3.1.1: filtro por especialista y base horizontal detallada ---------- */
const _dvResFiltered = resFiltered;
resFiltered = function () { const sp = $('resSpec')?.value || ''; return _dvResFiltered().filter(r => !sp || (r.last?.meta?.supervisor || '') === sp) };
function dvResNoStatus() { const e = $('resStatus'), k = e.value; e.value = ''; const r = resFiltered(); e.value = k; return r }
const _dvRenderRes = renderResultados;
renderResultados = function () {
  const e = $('resSpec'); if (e) { const keep = e.value, names = [...new Set(visits.map(v => v.meta?.supervisor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')); e.innerHTML = '<option value="">Todos</option>' + names.map(n => `<option ${n === keep ? 'selected' : ''}>${esc(n)}</option>`).join('') }
  _dvRenderRes();
};
resReset = function () { ['resSearch', 'resDistrict', 'resGestion', 'resStatus', 'resSpec', 'resBaseCbc'].forEach(k => { if ($(k)) $(k).value = '' }); renderResultados() };

const DV_RES_STATES = [['Finalizado', 'st-ok', 'green'], ['En proceso', 'st-prog', 'yellow'], ['Sin registro', 'st-none', 'red']];
const dvOpenRows = new Set();
function dvKey(ie) { return (ie.COD_MOD || '') + '|' + (ie.CODLOCAL || '') }
function dvResSetState(s) { $('resStatus').value = s; renderResultados(); resTab('base') }
function dvToggleRow(k) { dvOpenRows.has(k) ? dvOpenRows.delete(k) : dvOpenRows.add(k); renderResWide(resFiltered()) }
function dvResPage(d) { resPage += d; renderResWide(resFiltered()); $('resBasePanel').scrollIntoView({ behavior: 'smooth', block: 'start' }) }

renderResWide = function (rows) {
  const cbcs = [...new Set(MATRIZ.map(m => m.CBC))], selC = $('resBaseCbc');
  if (selC && selC.options.length === 1) cbcs.forEach(c => selC.add(new Option(c + ' · ' + dvShortCbc(c), c)));
  const only = selC?.value || '', groups = cbcs.filter(c => !only || c === only), size = Number($('resBaseSize')?.value || 25), st = $('resStatus').value;
  /* chips de estado */
  const pool = dvResNoStatus();
  $('resBaseChips').innerHTML = [['', 'Todos', pool.length, '']].concat(DV_RES_STATES.map(([s, c]) => [s, s, pool.filter(r => r.state === s).length, c])).map(([v, l, n, c]) => `<button class="dvChip ${st === v ? 'active' : ''}" onclick="dvResSetState('${v}')">${c ? `<i class="sw ${c}"></i>` : ''}${l}<b>${n}</b></button>`).join('');
  $('resBaseLegend').innerHTML = `<span class="dvMuted">Puntaje:</span>${DV_LV.map((c, i) => `<span><i class="dvSq" style="background:${c}">${i + 1}</i>${DV_LV_LABEL[i]}</span>`).join('')}<span><i class="dvSq empty">·</i>Sin valorar</span><span class="dvMuted">· El % de cada CBC es el logro sobre su puntaje máximo.</span>`;
  /* orden */
  const info = new Map(rows.map(r => [r, r.last ? visitCalc(r.last) : null]));
  const rank = { 'Finalizado': 0, 'En proceso': 1, 'Sin registro': 2 }, sort = $('resBaseSort')?.value || 'state', nm = (a, b) => String(a.ie.CEN_EDU || '').localeCompare(String(b.ie.CEN_EDU || ''), 'es');
  const idx = r => r.state === 'Finalizado' ? info.get(r).pct : null;
  rows = rows.slice().sort({
    state: (a, b) => rank[a.state] - rank[b.state] || nm(a, b),
    name: nm,
    idxd: (a, b) => (idx(b) ?? -1) - (idx(a) ?? -1) || nm(a, b),
    idxa: (a, b) => (idx(a) ?? 999) - (idx(b) ?? 999) || nm(a, b),
    date: (a, b) => String(b.last?.meta?.fecha || '').localeCompare(String(a.last?.meta?.fecha || '')) || nm(a, b)
  }[sort]);
  dvResLastRows = rows;
  const pages = Math.max(1, Math.ceil(rows.length / size)); resPage = Math.min(Math.max(0, resPage), pages - 1);
  const fin = rows.filter(r => r.state === 'Finalizado'), avgI = fin.length ? Math.round(fin.reduce((a, r) => a + info.get(r).pct, 0) / fin.length) : null;
  $('resCount').innerHTML = `<b>${rows.length}</b> IESTP${avgI != null ? ` · índice promedio <b>${avgI}%</b>` : ''}`;
  /* cabecera */
  const nCols = groups.reduce((a, g) => a + MATRIZ.filter(m => m.CBC === g).length + 1, 0);
  $('resWideHead').innerHTML = `<tr class="g"><th class="stk s0" rowspan="2"></th><th class="stk s1" rowspan="2">Institución</th><th rowspan="2">Estado</th><th rowspan="2">Última visita</th><th rowspan="2" class="num">Índice<br>global</th>${groups.map(g => `<th class="grp" colspan="${MATRIZ.filter(m => m.CBC === g).length + 1}" data-tip="<b>${esc(g)}</b><br>${esc(cbcName(g))}">${esc(g)}<small>${esc(dvShortCbc(g))}</small></th>`).join('')}</tr>
  <tr class="c">${groups.map(g => MATRIZ.filter(m => m.CBC === g).map((m, j) => `<th class="ind ${j === 0 ? 'gs' : ''}" data-tip="<b>${esc(m.Código)}</b> · ${esc(m.Indicador)}">${esc(m.Código)}</th>`).join('') + `<th class="pct">%</th>`).join('')}</tr>`;
  /* filas */
  const cbcIdx = Object.fromEntries(cbcs.map((c, i) => [c, i]));
  $('resWideBody').innerHTML = rows.slice(resPage * size, (resPage + 1) * size).map(r => {
    const k = dvKey(r.ie), open = dvOpenRows.has(k), v = r.last, c = info.get(r), pill = DV_RES_STATES.find(x => x[0] === r.state);
    const cm = String(r.ie.COD_MOD || '').replace(/'/g, ''), cl = String(r.ie.CODLOCAL || '').replace(/'/g, ''), kk = k.replace(/'/g, '');
    let cells;
    if (!v) cells = `<td class="none" colspan="${nCols}">Sin ficha registrada para este IESTP${authUser ? ` · <button class="dvAct" onclick="event.stopPropagation();selectIE('${cm}','${cl}')">Iniciar visita</button>` : ''}</td>`;
    else cells = groups.map(g => MATRIZ.filter(m => m.CBC === g).map((m, j) => { const s = resScore(v.answers?.[m.Variable]), o = v.answers?.[m.Variable]?.obs; return `<td class="sc ${j === 0 ? 'gs' : ''}" ${s ? `data-tip="<b>${esc(m.Código)}</b> · ${esc(m.Indicador)}<br>Nivel ${s} · ${DV_LV_LABEL[s - 1]}${o ? '<br><i>' + esc(o) + '</i>' : ''}"` : ''}>${s ? `<i class="dvSq" style="background:${DV_LV[s - 1]}">${s}</i>` : '<i class="dvSq empty">·</i>'}</td>` }).join('') + (() => { const x = c.res[cbcIdx[g]]; return `<td class="pct">${x.done ? `<b class="${dvDiagClass(x.pct * 1.8)}">${x.pct}%</b>` : '—'}</td>` })()).join('');
    let detail = '';
    if (open && v) {
      const low = MATRIZ.map(m => ({ m, a: v.answers?.[m.Variable] })).filter(x => { const s = resScore(x.a); return s && s <= 2 });
      const meas = ensureMeasures(v), done = c.res.reduce((a, x) => a + x.done, 0);
      detail = `<tr class="det"><td colspan="${5 + nCols}"><div class="dvDet">
        <div class="dvDetBox"><h4>Datos de la visita</h4><dl><dt>Fecha</dt><dd>${dvFmt(v.meta?.fecha)}${v.meta?.hora ? ' · ' + esc(v.meta.hora) : ''}</dd><dt>Tipo</dt><dd>${esc(v.meta?.tipo || '—')}</dd><dt>Modalidad</dt><dd>${esc(v.meta?.modalidad || '—')}</dd><dt>Especialista</dt><dd>${esc(v.meta?.supervisor || '—')}</dd><dt>Avance</dt><dd>${done} de ${MATRIZ.length} indicadores</dd><dt>Visitas</dt><dd>${r.vv.length} registrada${r.vv.length === 1 ? '' : 's'} · ${r.finals.length} cerrada${r.finals.length === 1 ? '' : 's'}</dd><dt>Puntaje</dt><dd>${c.sum} / 180${v.status === 'Finalizada' ? ' · ' + esc(diagnosis(c)) : ''}</dd><dt>Medidas</dt><dd>${meas.length ? `${meas.length} · ${meas.filter(m => m.status !== 'Subsanada').length} abiertas` : 'Ninguna'}</dd></dl>${v.meta?.obs ? `<p class="dvObs">“${esc(v.meta.obs)}”</p>` : ''}<div class="dvDetAct"><button class="dvAct" onclick="event.stopPropagation();openFicha('${v.id}')">${v.status === 'Finalizada' ? 'Ver ficha' : 'Ver estado'}</button><button class="dvAct" onclick="event.stopPropagation();dvFichaOnePDF('${v.id}')">⬇ PDF</button><button class="dvAct" onclick="event.stopPropagation();dvFichaOneXlsx('${v.id}')">⬇ Excel</button></div></div>
        <div class="dvDetBox"><h4>Logro por CBC</h4>${c.res.map((x, i) => `<div class="dvDetBar"><span><b>${esc(x.cbc)}</b> ${esc(dvShortCbc(x.cbc))}</span><span class="trk"><i class="${dvDiagClass(x.pct * 1.8)}" style="width:${x.done ? x.pct : 0}%"></i><u style="left:70%"></u><u style="left:90%"></u></span><b>${x.done ? x.pct + '%' : '—'}</b></div>`).join('')}</div>
        <div class="dvDetBox"><h4>Indicadores en nivel 1–2 <span class="dvMuted">(${low.length})</span></h4>${low.length ? `<ul class="dvLow">${low.map(({ m, a }) => `<li><i class="dvSq" style="background:${DV_LV[a.score - 1]}">${a.score}</i><div><b>${esc(m.Código)} · ${esc(m.Indicador)}</b><small>${a.obs ? esc(a.obs) : 'Sin observación registrada'}</small></div></li>`).join('')}</ul>` : '<p class="dvMuted">Ningún indicador en nivel crítico.</p>'}</div>
      </div></td></tr>`;
    }
    return `<tr class="row ${r.state === 'Sin registro' ? 'nov' : ''} ${open ? 'open' : ''}" ${v ? `onclick="dvToggleRow('${kk}')"` : ''}><td class="stk s0">${v ? `<span class="chev">${open ? '▾' : '▸'}</span>` : ''}</td><td class="stk s1"><b>${esc(r.ie.CEN_EDU || '')}</b><small>CM ${esc(r.ie.COD_MOD || '')} · ${esc(r.ie.D_DIST || '')} · ${esc(r.ie.D_GESTION || '')}</small></td><td><span class="statusPill ${pill[2]}">${esc(r.state)}</span></td><td class="nowrap">${v ? `${dvFmt(v.meta?.fecha)}<small>${esc(v.meta?.supervisor || '')}</small>` : '—'}</td><td class="num">${r.state === 'Finalizado' ? dvIdxBar(c.pct, c.sum) : v ? `<span class="dvMuted">${c.res.reduce((a, x) => a + x.done, 0)}/36</span>` : '—'}</td>${cells}</tr>${detail}`;
  }).join('') || `<tr><td colspan="${5 + nCols}">${dvEmpty('No hay IESTP para los filtros seleccionados.')}</td></tr>`;
  const from = rows.length ? resPage * size + 1 : 0, to = Math.min(rows.length, (resPage + 1) * size);
  $('resPager').innerHTML = `<span>${from}–${to} de ${rows.length} · página ${resPage + 1} de ${pages}</span><div><button class="secondary" ${resPage <= 0 ? 'disabled' : ''} onclick="dvResPage(-1)">‹ Anterior</button><button class="secondary" ${resPage >= pages - 1 ? 'disabled' : ''} onclick="dvResPage(1)">Siguiente ›</button></div>`;
};

/* ---------- v3.1.2: descargas desde la base horizontal ---------- */
let dvResLastRows = [];
document.addEventListener('click', e => { if (!e.target.closest('.dvMenu')) document.querySelectorAll('.dvMenu.open').forEach(m => m.classList.remove('open')) });
function dvStamp() { return dvIso(new Date()) }
function dvSafe(t) { return String(t || 'IESTP').replace(/[^a-z0-9áéíóúñÁÉÍÓÚÑ_-]+/gi, '_').slice(0, 55) }
function dvNeedXlsx() { if (!window.XLSX) { alert('No se pudo cargar la biblioteca Excel. Verifica tu conexión a internet.'); return false } return true }
function dvNeedPdf() { if (!window.jspdf?.jsPDF) { alert('No se pudo cargar el generador PDF. Verifica tu conexión a internet.'); return false } return true }
function dvRowsWithFicha() { return dvResLastRows.filter(r => r.last) }

/* Excel de la vista actual (mismo filtro, orden y bloque CBC) */
function dvExportBaseXlsx() {
  if (!dvNeedXlsx()) return;
  const rows = dvResLastRows, cbcs = [...new Set(MATRIZ.map(m => m.CBC))], only = $('resBaseCbc')?.value || '', groups = cbcs.filter(c => !only || c === only);
  const h1 = ['Código modular', 'Código local', 'IESTP', 'Distrito', 'Gestión', 'Estado', 'Fecha última visita', 'Especialista', 'Tipo de visita', 'Visitas', 'Puntaje (máx. 180)', 'Índice global (%)', 'Diagnóstico'];
  const top = h1.map(() => ''), head = h1.slice(), merges = [];
  groups.forEach(g => { const ms = MATRIZ.filter(m => m.CBC === g); merges.push({ s: { r: 0, c: head.length }, e: { r: 0, c: head.length + ms.length } }); ms.forEach((m, j) => { top.push(j ? '' : `${g} · ${dvShortCbc(g)}`); head.push(`${m.Código} ${m.Indicador}`) }); top.push(''); head.push(`${g} logro (%)`) });
  const body = rows.map(r => {
    const v = r.last, c = v ? visitCalc(v) : null, fin = r.state === 'Finalizado';
    const out = [r.ie.COD_MOD || '', r.ie.CODLOCAL || '', r.ie.CEN_EDU || '', r.ie.D_DIST || '', r.ie.D_GESTION || '', r.state, v?.meta?.fecha || '', v?.meta?.supervisor || '', v?.meta?.tipo || '', r.vv.length, fin ? c.sum : '', fin ? c.pct : '', fin ? diagnosis(c) : ''];
    groups.forEach(g => { MATRIZ.filter(m => m.CBC === g).forEach(m => out.push(v ? (resScore(v.answers?.[m.Variable]) ?? '') : '')); const x = c?.res.find(z => z.cbc === g); out.push(x && x.done ? x.pct : '') });
    return out;
  });
  const ws = XLSX.utils.aoa_to_sheet([top, head, ...body]);
  ws['!merges'] = merges; ws['!cols'] = head.map((t, i) => ({ wch: i === 2 ? 42 : i < 13 ? 14 : 9 })); ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: body.length + 1, c: head.length - 1 } }) };
  const filtros = [['Filtro', 'Valor'], ['Buscar', $('resSearch').value || 'Todos'], ['Distrito', $('resDistrict').value || 'Todos'], ['Gestión', $('resGestion').value || 'Todas'], ['Especialista', $('resSpec')?.value || 'Todos'], ['Estado', $('resStatus').value || 'Todos'], ['Bloque', only || 'Las 7 CBC'], ['Orden', $('resBaseSort').selectedOptions[0]?.text || ''], ['IESTP exportados', rows.length], ['Generado', new Date().toLocaleString('es-PE')], [], ['Escala', '1 Deficiente / No cumple · 2 Inicio / Insuficiente · 3 En proceso / Regular · 4 Satisfactorio / Bueno · 5 Sobresaliente / Excelente']];
  const wf = XLSX.utils.aoa_to_sheet(filtros); wf['!cols'] = [{ wch: 18 }, { wch: 90 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Base_horizontal'); XLSX.utils.book_append_sheet(wb, wf, 'Filtros_aplicados');
  XLSX.writeFile(wb, `Base_horizontal_CBC_${($('resStatus').value || 'todos').replace(/\s+/g, '_')}_${dvStamp()}.xlsx`);
}

/* Ficha en formato hoja de Excel */
function dvFichaSheet(v) {
  const ie = v.ie || {}, m = v.meta || {}, c = visitCalc(v), A = [];
  A.push(['DIRECCIÓN REGIONAL DE EDUCACIÓN DE LIMA METROPOLITANA']);
  A.push(['FICHA DE MONITOREO DE CONDICIONES BÁSICAS DE CALIDAD – IESTP']);
  A.push(['EEM · OPP · DRELM · 2026']); A.push([]);
  A.push(['Institución', ie.CEN_EDU || '', '', 'Código modular', ie.COD_MOD || '', 'Código local', ie.CODLOCAL || '']);
  A.push(['Gestión / distrito', `${ie.D_GESTION || ''} · ${ie.D_DIST || ''}`, '', 'Fecha / hora', `${m.fecha || ''} ${m.hora || ''}`.trim(), 'Especialista', m.supervisor || '']);
  A.push(['Tipo / modalidad', `${m.tipo || ''} · ${m.modalidad || ''}`, '', 'Estado', v.status || '', 'Código de visita', typeof visitCode === 'function' ? visitCode(v) : v.id]);
  A.push(['Índice global', `${c.pct}%`, '', 'Puntaje', `${c.sum} / 180`, 'Diagnóstico', diagnosis(c)]);
  A.push(['Observación general', m.obs || '—']); A.push([]);
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 9 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 9 } }, { s: { r: 2, c: 0 }, e: { r: 2, c: 9 } }, { s: { r: 8, c: 1 }, e: { r: 8, c: 9 } }];
  for (let r = 4; r <= 7; r++) merges.push({ s: { r, c: 1 }, e: { r, c: 2 } });
  Object.entries(grouped()).forEach(([cbc, arr]) => {
    const r = c.res.find(z => z.cbc === cbc) || {};
    merges.push({ s: { r: A.length, c: 0 }, e: { r: A.length, c: 9 } });
    A.push([`${cbc} · ${cbcName(cbc)} — logro ${r.pct || 0}% (${r.sum || 0}/${r.max || 0} pts)`]);
    A.push(['Código', 'Indicador', 'Criterio técnico de verificación', 'Evidencias exigibles', 'Puntaje', 'Valoración', 'Dato complementario', 'URL', 'Observación / sustento', 'Evidencia registrada']);
    arr.forEach(x => { const a = v.answers?.[x.Variable] || {}; A.push([x.Código, x.Indicador, x['Criterio técnico de verificación'] || '', x['Evidencias exigibles'] || '', a.score ? Number(a.score) : '', a.score ? scoreText(a.score) : 'Sin registrar', a.extra || '', a.extraUrl || '', a.obs || '', a.evidenceName || '']) });
    A.push([]);
  });
  const meas = ensureMeasures(v);
  merges.push({ s: { r: A.length, c: 0 }, e: { r: A.length, c: 9 } }); A.push(['MEDIDAS CORRECTIVAS Y SEGUIMIENTO']);
  if (meas.length) { A.push(['Código', 'CBC', 'Indicador', 'Medida correctiva', 'Plazo (días)', 'Vencimiento', 'Responsable', 'Estado', 'Seguimiento']); meas.forEach(x => A.push([x.rec_code || '', x.cbc || '', x.codigo || '', x.action || '', x.days || '', x.due_date || '', x.responsible || '', x.status || '', x.followup || ''])) }
  else A.push(['Sin medidas correctivas registradas.']);
  A.push([]); A.push(['Ficha generada desde Monitoreo CBC · IESTP el ' + new Date().toLocaleString('es-PE') + '. Información de trabajo: validar institucionalmente antes de su uso oficial.']);
  const ws = XLSX.utils.aoa_to_sheet(A); ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 18 }, { wch: 34 }, { wch: 46 }, { wch: 40 }, { wch: 9 }, { wch: 24 }, { wch: 20 }, { wch: 22 }, { wch: 44 }, { wch: 26 }];
  return ws;
}
function dvSheetName(t, used) { let b = String(t || 'IESTP').replace(/[\\\/\?\*\[\]:]/g, ' ').trim().slice(0, 27) || 'IESTP', n = b, i = 2; while (used.has(n.toLowerCase())) n = b.slice(0, 25) + ' ' + i++; used.add(n.toLowerCase()); return n }
function dvFichaOneXlsx(id) { if (!dvNeedXlsx()) return; const v = visits.find(x => x.id === id); if (!v) return; const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, dvFichaSheet(v), 'Ficha'); XLSX.writeFile(wb, `Ficha_CBC_${dvSafe(v.ie?.CEN_EDU)}_${v.meta?.fecha || ''}.xlsx`) }
function dvExportFichasXlsx() {
  if (!dvNeedXlsx()) return; const rows = dvRowsWithFicha(); if (!rows.length) return alert('No hay IESTP con ficha en la selección actual.');
  const wb = XLSX.utils.book_new(), used = new Set();
  const idx = [['N°', 'Hoja', 'IESTP', 'Código modular', 'Estado', 'Fecha', 'Especialista', 'Índice global (%)', 'Diagnóstico']];
  const sheets = rows.map((r, i) => { const n = dvSheetName(`${i + 1} ${r.ie.CEN_EDU}`, used), c = visitCalc(r.last); idx.push([i + 1, n, r.ie.CEN_EDU || '', r.ie.COD_MOD || '', r.state, r.last.meta?.fecha || '', r.last.meta?.supervisor || '', r.state === 'Finalizado' ? c.pct : '', r.state === 'Finalizado' ? diagnosis(c) : '']); return [n, dvFichaSheet(r.last)] });
  const wi = XLSX.utils.aoa_to_sheet(idx); wi['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 44 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 14 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, wi, 'Indice'); sheets.forEach(([n, ws]) => XLSX.utils.book_append_sheet(wb, ws, n));
  XLSX.writeFile(wb, `Fichas_CBC_${rows.length}_IESTP_${dvStamp()}.xlsx`);
}

/* Ficha en PDF (mismo formato que la ficha oficial) */
function dvFichaToPdf(doc, v, startNew) {
  const ie = v.ie || {}, m = v.meta || {}, c = visitCalc(v), pageW = doc.internal.pageSize.getWidth();
  const addHeader = () => { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text('DIRECCIÓN REGIONAL DE EDUCACIÓN DE LIMA METROPOLITANA', 14, 10); doc.setFontSize(14); doc.text('FICHA DE MONITOREO DE CONDICIONES BÁSICAS DE CALIDAD – IESTP', 14, 17); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text('EEM · OPP · DRELM · 2026', 14, 22); doc.text(String(ie.CEN_EDU || ''), pageW - 14, 22, { align: 'right' }); doc.line(14, 25, pageW - 14, 25) };
  if (startNew) doc.addPage(); addHeader();
  doc.autoTable({ startY: 29, theme: 'grid', styles: { fontSize: 7, cellPadding: 2 }, body: [['Institución', ie.CEN_EDU || '', 'Código modular', ie.COD_MOD || '', 'Código local', ie.CODLOCAL || ''], ['Gestión / distrito', `${ie.D_GESTION || ''} · ${ie.D_DIST || ''}`, 'Fecha / hora', `${m.fecha || ''} ${m.hora || ''}`, 'Especialista', m.supervisor || ''], ['Tipo / modalidad', `${m.tipo || ''} · ${m.modalidad || ''}`, 'Estado', v.status || '', 'Índice global', `${c.pct}% · ${c.sum}/180 · ${diagnosis(c)}`], ['Observación general', m.obs || '—', '', '', '', '']] });
  let y = doc.lastAutoTable.finalY + 6;
  Object.entries(grouped()).forEach(([cbc, arr]) => {
    const r = c.res.find(z => z.cbc === cbc) || {};
    if (y > 175) { doc.addPage(); addHeader(); y = 29 }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(`${cbc} · ${cbcName(cbc)} — ${r.pct || 0}%`, 14, y); y += 3;
    const body = arr.map(x => { const a = v.answers?.[x.Variable] || {}; return [x.Código, x.Indicador, x['Criterio técnico de verificación'] || '', x['Evidencias exigibles'] || '', a.score ? `${a.score}/5 · ${scoreText(a.score)}` : 'Sin registrar', a.extra || '—', a.obs || '—', a.evidenceName || '—'] });
    doc.autoTable({ startY: y, theme: 'grid', margin: { left: 14, right: 14, top: 29 }, styles: { fontSize: 5.8, cellPadding: 1.3, overflow: 'linebreak' }, headStyles: { fillColor: [10, 111, 196], fontSize: 6 }, head: [['Código', 'Indicador', 'Criterio técnico', 'Evidencias exigibles', 'Valoración', 'Dato complementario', 'Observación / sustento', 'Evidencia registrada']], body, columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 30 }, 2: { cellWidth: 48 }, 3: { cellWidth: 48 }, 4: { cellWidth: 24 }, 5: { cellWidth: 24 }, 6: { cellWidth: 48 }, 7: { cellWidth: 30 } }, didDrawPage: d => { if (d.pageNumber > 1 && d.cursor && d.settings) {} } });
    y = doc.lastAutoTable.finalY + 7;
  });
  const meas = ensureMeasures(v);
  if (meas.length) { if (y > 170) { doc.addPage(); addHeader(); y = 29 } doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Medidas correctivas y seguimiento', 14, y); y += 3; doc.autoTable({ startY: y, theme: 'grid', margin: { left: 14, right: 14, top: 29 }, styles: { fontSize: 6.5, cellPadding: 1.5 }, headStyles: { fillColor: [10, 111, 196] }, head: [['Código', 'CBC', 'Medida correctiva', 'Vencimiento', 'Responsable', 'Estado']], body: meas.map(x => [x.rec_code || '', x.cbc || '', x.action || '', x.due_date || '', x.responsible || '', x.status || '']) }) }
}
function dvPdfFooter(doc) { const n = doc.internal.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.text(`Ficha generada desde Monitoreo CBC · IESTP | Página ${i} de ${n}`, 14, 202) } }
function dvFichaOnePDF(id) { if (!dvNeedPdf()) return; const v = visits.find(x => x.id === id); if (!v) return; const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }); dvFichaToPdf(doc, v, false); dvPdfFooter(doc); doc.save(`Ficha_CBC_${dvSafe(v.ie?.CEN_EDU)}_${v.meta?.fecha || ''}.pdf`) }
async function dvExportFichasPDF() {
  if (!dvNeedPdf()) return; const rows = dvRowsWithFicha(); if (!rows.length) return alert('No hay IESTP con ficha en la selección actual.');
  if (rows.length > 60 && !confirm(`Se generará un PDF con ${rows.length} fichas (unas ${rows.length * 4} páginas). Puede tardar un momento. ¿Continuar?`)) return;
  const btn = document.querySelector('.dvMenu > button'), txt = btn.textContent; btn.disabled = true;
  const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  for (let i = 0; i < rows.length; i++) { btn.textContent = `Generando ${i + 1}/${rows.length}…`; dvFichaToPdf(doc, rows[i].last, i > 0); if (i % 5 === 4) await new Promise(r => setTimeout(r, 0)) }
  dvPdfFooter(doc); doc.save(`Fichas_CBC_${rows.length}_IESTP_${dvStamp()}.pdf`); btn.textContent = txt; btn.disabled = false;
}

/* ---------- v3.1.3: matriz, diccionario y escala en los Excel ---------- */
const DV_DIAG_ROWS = [['SATISFACTORIO / ÓPTIMO', '162 a 180 puntos', '90% a 100%'], ['ACEPTABLE CON OBSERVACIONES', '126 a 161 puntos', '70% a 89%'], ['EN RIESGO / CRÍTICO', '0 a 125 puntos', 'menos de 70%']];
function dvSheet(rows, widths) { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Sin registros': 'No hay registros para los filtros seleccionados' }]); if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] }; if (widths) ws['!cols'] = widths.map(w => ({ wch: w })); return ws }
function dvMatrizRows() {
  return MATRIZ.map((m, i) => { const sp = typeof extraSpec === 'function' ? extraSpec(m) : {}; return { 'N°': i + 1, CBC: m.CBC, 'Nombre de la CBC': cbcName(m.CBC), 'Código': m.Código, 'Indicador': m.Indicador, 'Criterio técnico de verificación': m['Criterio técnico de verificación'] || '', 'Evidencias exigibles': m['Evidencias exigibles'] || '', 'Tipo de evaluación': m['Tipo de evaluación (fuente)'] || '', 'Tipo de campo': m['Tipo de campo propuesto'] || '', 'Captura en la app': m['Captura propuesta en app'] || '', 'Variable': m.Variable, 'Escala': '1 a 5', 'Dato cuantitativo': sp.showExtra ? (sp.label || 'Sí') : 'No aplica', 'Requiere URL': sp.needsUrl ? 'Sí' : 'No', 'Requiere GPS': sp.needsGps ? 'Sí' : 'No', 'Puntaje máximo': 5 } });
}
function dvDiccionarioRows() {
  const D = [], add = (hoja, campo, desc, tipo, valores = '', cbc = '', ind = '') => D.push({ Hoja: hoja, Campo: campo, 'Descripción': desc, Tipo: tipo, 'Valores / formato': valores, CBC: cbc, Indicador: ind });
  const H = 'Base_horizontal';
  [['COD_MOD', 'Código modular del IESTP (padrón MINEDU)', 'Texto', '7 dígitos'], ['CODLOCAL', 'Código de local', 'Texto', '6 dígitos'], ['IESTP', 'Nombre de la institución', 'Texto', ''], ['DISTRITO', 'Distrito del local', 'Texto', ''], ['GESTION', 'Tipo de gestión', 'Texto', 'Pública / Privada…'], ['ESTADO', 'Estado de registro del IESTP', 'Categoría', 'Finalizado; En proceso; Sin registro'], ['ID_VISITA', 'Identificador de la última visita', 'Texto (UUID)', ''], ['FECHA', 'Fecha de la última visita', 'Fecha', 'AAAA-MM-DD'], ['ESPECIALISTA', 'Responsable de la visita', 'Texto', ''], ['TIPO', 'Tipo de visita', 'Categoría', 'Monitoreo inicial; Seguimiento; Subsanación; Verificación'], ['VISITAS', 'Número de visitas registradas al IESTP', 'Entero', ''], ['FINALIZADAS', 'Número de fichas cerradas', 'Entero', ''], ['RESULTADO_FINAL', 'Índice global de la ficha cerrada (puntaje/180 × 100)', 'Porcentaje', '0 a 100']].forEach(x => add(H, ...x));
  MATRIZ.forEach(m => { const k = m.Variable; add(H, k, 'Puntaje del indicador', 'Ordinal', '1=Deficiente/No cumple; 2=Inicio/Insuficiente; 3=En proceso/Regular; 4=Satisfactorio/Bueno; 5=Sobresaliente/Excelente; vacío=sin valorar', m.CBC, `${m.Código} ${m.Indicador}`); add(H, k + '_DATO', 'Dato complementario cuantitativo', 'Texto/número', m['Tipo de evaluación (fuente)'] || '', m.CBC, m.Código); add(H, k + '_OBS', 'Observación o sustento de la valoración', 'Texto', '', m.CBC, m.Código); add(H, k + '_EVIDENCIA', 'Nombre del archivo de evidencia', 'Texto', m['Evidencias exigibles'] || '', m.CBC, m.Código); add(H, k + '_RUTA', 'Ruta del archivo en el almacenamiento', 'Texto', '', m.CBC, m.Código); add(H, k + '_URL', 'Enlace de verificación', 'URL', '', m.CBC, m.Código); add(H, k + '_GPS', 'Coordenadas registradas en el indicador', 'Texto', 'latitud, longitud', m.CBC, m.Código) });
  [['IESTP', 'Nombre de la institución', 'Texto'], ['Código modular', 'Código modular', 'Texto'], ['Fecha', 'Fecha de la visita', 'Fecha'], ['Tipo visita', 'Tipo de visita', 'Categoría'], ['Estado ficha', 'Finalizada / Borrador / Anulada', 'Categoría'], ['CBC', 'Condición básica de calidad', 'Texto'], ['Código indicador', 'Código del indicador (ej. 1.1)', 'Texto'], ['Puntaje', 'Puntaje 1 a 5', 'Ordinal'], ['Observación', 'Sustento de la valoración', 'Texto']].forEach(x => add('Registro_lineal_CBC', ...x));
  [['Nivel 1 … Nivel 5', 'Número de IESTP con ese puntaje en el indicador', 'Entero'], ['Pendiente', 'IESTP con ficha pero sin valorar el indicador', 'Entero'], ['Sin visita', 'IESTP sin ficha registrada', 'Entero'], ['Evaluados', 'IESTP con puntaje válido', 'Entero'], ['Promedio', 'Promedio ponderado de puntajes (1 a 5)', 'Decimal']].forEach(x => add('Resultados_items', ...x));
  [['CBCn_LOGRO', 'Logro de la CBC: suma de puntajes / (indicadores × 5) × 100', 'Porcentaje'], ['PUNTAJE_TOTAL', 'Suma de los 36 puntajes (máx. 180)', 'Entero'], ['INDICE_GLOBAL', 'Puntaje total / 180 × 100', 'Porcentaje'], ['DIAGNOSTICO', 'Clasificación según puntaje total', 'Categoría']].forEach(x => add('Resumen_CBC', ...x));
  [['ESTADO', 'Estado de la medida', 'Categoría', 'Pendiente; En proceso; Subsanada'], ['VENCIMIENTO', 'Fecha límite', 'Fecha', 'AAAA-MM-DD'], ['PLAZO_DIAS', 'Plazo otorgado', 'Entero', 'días']].forEach(x => add('Medidas_correctivas', ...x));
  return D;
}
function dvEscalaSheet() {
  const A = [['ESCALA DE VALORACIÓN'], ['Puntaje', 'Nivel', 'Descripción'], ...[1, 2, 3, 4, 5].map(n => [n, DV_LV_LABEL[n - 1], scoreText(n)]), [], ['DIAGNÓSTICO GLOBAL (36 indicadores × 5 = 180 puntos)'], ['Diagnóstico', 'Puntaje total', 'Índice global'], ...DV_DIAG_ROWS, [], ['CONDICIONES BÁSICAS DE CALIDAD'], ['CBC', 'Nombre', 'N° indicadores', 'Puntaje máximo'], ...[...new Set(MATRIZ.map(m => m.CBC))].map(c => { const n = MATRIZ.filter(m => m.CBC === c).length; return [c, cbcName(c), n, n * 5] }), [], ['Fórmulas'], ['Logro de una CBC = suma de puntajes de sus indicadores / (n° indicadores × 5) × 100'], ['Índice global = suma de los 36 puntajes / 180 × 100']];
  const ws = XLSX.utils.aoa_to_sheet(A); ws['!cols'] = [{ wch: 30 }, { wch: 80 }, { wch: 18 }, { wch: 16 }]; return ws;
}
function dvAppendReference(wb) {
  XLSX.utils.book_append_sheet(wb, dvSheet(dvMatrizRows(), [5, 7, 40, 7, 38, 60, 55, 22, 14, 30, 10, 7, 26, 10, 10, 10]), 'Matriz_cuestionario');
  XLSX.utils.book_append_sheet(wb, dvSheet(dvDiccionarioRows(), [20, 24, 50, 14, 60, 8, 40]), 'Diccionario_datos');
  XLSX.utils.book_append_sheet(wb, dvEscalaSheet(), 'Escala_y_diagnostico');
}
function dvFiltrosAoa(extra = []) { return [['Filtro', 'Valor'], ['Buscar', $('resSearch')?.value || 'Todos'], ['Distrito', $('resDistrict')?.value || 'Todos'], ['Gestión', $('resGestion')?.value || 'Todas'], ['Especialista', $('resSpec')?.value || 'Todos'], ['Estado', $('resStatus')?.value || 'Todos'], ...extra, ['Generado', new Date().toLocaleString('es-PE')]] }
function dvLeeme(contenido, n) { const ws = XLSX.utils.aoa_to_sheet([['MONITOREO CBC · IESTP — DRELM · EEM · OPP'], ['Reporte de resultados de Condiciones Básicas de Calidad'], [], ...dvFiltrosAoa([['IESTP incluidos', n]]), [], ['Hoja', 'Contenido'], ...contenido, [], ['Información de trabajo: debe ser validada institucionalmente antes de su uso oficial.']]); ws['!cols'] = [{ wch: 26 }, { wch: 95 }]; return ws }

/* Excel de la vista: añade portada y hojas de referencia */
const _dvExportBase = dvExportBaseXlsx;
dvExportBaseXlsx = function () {
  if (!dvNeedXlsx()) return; const real = XLSX.writeFile; let wb0;
  XLSX.writeFile = (wb, name) => { wb0 = [wb, name] }; try { _dvExportBase() } finally { XLSX.writeFile = real }
  if (!wb0) return; const [wb, name] = wb0;
  dvAppendReference(wb);
  const lee = dvLeeme([['Base_horizontal', 'Una fila por IESTP con los 36 puntajes, el logro por CBC, el índice y el diagnóstico (según filtros y orden de la vista)'], ['Filtros_aplicados', 'Filtros, bloque CBC y orden usados'], ['Matriz_cuestionario', 'Los 36 indicadores con criterio técnico, evidencias exigibles y tipo de captura'], ['Diccionario_datos', 'Descripción, tipo y valores de cada campo'], ['Escala_y_diagnostico', 'Escala 1–5, umbrales del diagnóstico, CBC y fórmulas']], dvResLastRows.length);
  wb.SheetNames.unshift('Leeme'); wb.Sheets.Leeme = lee; XLSX.writeFile(wb, name);
};

/* Botón principal "Descargar Excel": reporte completo con referencias */
exportResultados = function () {
  if (!authUser || profile?.activo === false) return; if (!dvNeedXlsx()) return;
  const rows = resFiltered(), wb = XLSX.utils.book_new();
  const resumen = rows.map(r => ({ IESTP: r.ie.CEN_EDU, 'Código modular': r.ie.COD_MOD, 'Código local': r.ie.CODLOCAL, Distrito: r.ie.D_DIST, 'Gestión': r.ie.D_GESTION, Estado: r.state, Visitas: r.vv.length, Finalizadas: r.finals.length, 'Última visita': r.last?.meta?.fecha || '', Especialista: r.last?.meta?.supervisor || '', 'Resultado final (%)': r.finals.length ? visitCalc(r.finals[0]).pct : '' }));
  const cbcRes = rows.filter(r => r.last).map(r => { const c = visitCalc(r.last), o = { COD_MOD: r.ie.COD_MOD, IESTP: r.ie.CEN_EDU, ESTADO: r.state, FECHA: r.last.meta?.fecha || '', ESPECIALISTA: r.last.meta?.supervisor || '' }; c.res.forEach((x, i) => o[`CBC${i + 1}_LOGRO`] = x.done ? x.pct : ''); o.PUNTAJE_TOTAL = c.sum; o.INDICE_GLOBAL = c.pct; o.DIAGNOSTICO = r.state === 'Finalizado' ? diagnosis(c) : 'Ficha en proceso'; return o });
  const visitas = rows.flatMap(r => r.vv.map(v => ({ IESTP: r.ie.CEN_EDU, 'Código modular': r.ie.COD_MOD, 'Código local': r.ie.CODLOCAL, Fecha: v.meta?.fecha, Tipo: v.meta?.tipo, Modalidad: v.meta?.modalidad || '', Especialista: v.meta?.supervisor, Estado: v.status, 'Resultado (%)': v.status === 'Finalizada' ? visitCalc(v).pct : '' })));
  const lineal = rows.flatMap(r => resIndicatorRows(r).map(({ visita: v, matriz: m, answer: a }) => ({ IESTP: r.ie.CEN_EDU, 'Código modular': r.ie.COD_MOD, 'Código local': r.ie.CODLOCAL, Fecha: v.meta?.fecha, 'Tipo visita': v.meta?.tipo, 'Estado ficha': v.status, CBC: m.CBC, 'Código indicador': m.Código, Indicador: m.Indicador, Puntaje: a.score ?? '', Nivel: a.score ? scoreText(a.score) : '', 'Dato complementario': a.extra || '', Observación: a.obs || '', Evidencia: a.evidenceName || '' })));
  const medidas = rows.flatMap(r => r.vv.flatMap(v => ensureMeasures(v).map(m => ({ IESTP: r.ie.CEN_EDU, COD_MOD: r.ie.COD_MOD, FECHA_VISITA: v.meta?.fecha || '', ESPECIALISTA: v.meta?.supervisor || '', CBC: m.cbc, COD_INDICADOR: m.codigo || '', COD_MEDIDA: m.rec_code || '', MEDIDA_CORRECTIVA: m.action || '', RESPONSABLE: m.responsible || '', PLAZO_DIAS: m.days || '', VENCIMIENTO: m.due_date || '', ESTADO: m.status || '', SEGUIMIENTO: m.followup || '' }))));
  const sheets = [['Base_horizontal', dvSheet(rows.map(resWide)), 'Una fila por IESTP: puntaje, dato, observación, evidencia, URL y GPS de cada indicador'], ['Resumen_CBC', dvSheet(cbcRes, [10, 42, 12, 12, 20]), 'Logro por CBC, puntaje total, índice global y diagnóstico por IESTP'], ['Resultados_items', dvSheet(resItemStats(rows), [8, 8, 40]), 'Distribución de niveles 1–5 y promedio de cada indicador'], ['Estado_IESTP', dvSheet(resumen, [42, 12, 12, 22, 16, 12]), 'Estado de registro de cada IESTP del padrón filtrado'], ['Visitas', dvSheet(visitas, [42, 12, 12, 12, 18]), 'Todas las visitas registradas'], ['Registro_lineal_CBC', dvSheet(lineal, [42, 12, 12, 12]), 'Una fila por visita e indicador (formato largo para análisis)'], ['Medidas_correctivas', dvSheet(medidas, [42, 10, 12, 20]), 'Medidas correctivas con plazo, vencimiento y estado']];
  XLSX.utils.book_append_sheet(wb, dvLeeme([...sheets.map(s => [s[0], s[2]]), ['Matriz_cuestionario', 'Los 36 indicadores con criterio técnico, evidencias exigibles y tipo de captura'], ['Diccionario_datos', 'Descripción, tipo y valores de cada campo'], ['Escala_y_diagnostico', 'Escala 1–5, umbrales del diagnóstico, CBC y fórmulas']], rows.length), 'Leeme');
  sheets.forEach(([n, ws]) => XLSX.utils.book_append_sheet(wb, ws, n)); dvAppendReference(wb);
  XLSX.writeFile(wb, `Resultados_CBC_IESTP_${dvStamp()}.xlsx`);
};
/* Fichas en Excel: añade la matriz y la escala */
const _dvFichasX = dvExportFichasXlsx;
dvExportFichasXlsx = function () { if (!dvNeedXlsx()) return; const real = XLSX.writeFile; XLSX.writeFile = (wb, name) => { XLSX.writeFile = real; dvAppendReference(wb); real(wb, name) }; try { _dvFichasX() } finally { XLSX.writeFile = real } };

/* ---------- v3.1.3: buscador con lista de institutos según todos los filtros ---------- */
function dvNorm(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() }
function dvAutocomplete(id, source) {
  const inp = $(id); if (!inp || inp.dataset.ac) return; inp.dataset.ac = 1; inp.setAttribute('autocomplete', 'off');
  const wrap = document.createElement('div'); wrap.className = 'dvAcWrap'; inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
  const box = document.createElement('div'); box.className = 'dvAc'; wrap.appendChild(box);
  let items = [], hi = -1;
  const fire = () => inp.dispatchEvent(new Event('input', { bubbles: true }));
  const pick = i => { const it = items[i]; if (!it) return; const dup = PADRON.filter(x => x.CEN_EDU === it.ie.CEN_EDU).length > 1; inp.value = dup ? it.ie.COD_MOD : it.ie.CEN_EDU; close(); fire() };
  const close = () => { box.classList.remove('on'); hi = -1 };
  const draw = () => {
    const q = dvNorm(inp.value.trim()), all = source(), terms = q.split(/\s+/).filter(Boolean);
    const match = all.filter(r => { const h = dvNorm([r.ie.CEN_EDU, r.ie.COD_MOD, r.ie.CODLOCAL, r.ie.D_DIST, r.ie.D_GESTION].join(' ')); return terms.every(t => h.includes(t)) });
    match.sort((a, b) => (dvNorm(a.ie.CEN_EDU).startsWith(q) ? 0 : 1) - (dvNorm(b.ie.CEN_EDU).startsWith(q) ? 0 : 1) || String(a.ie.CEN_EDU).localeCompare(String(b.ie.CEN_EDU), 'es'));
    items = match.slice(0, 50); hi = -1;
    const hl = t => { let s = esc(t); terms.forEach(x => { const i = dvNorm(t).indexOf(x); if (i >= 0) { const raw = String(t); s = esc(raw.slice(0, i)) + '<mark>' + esc(raw.slice(i, i + x.length)) + '</mark>' + esc(raw.slice(i + x.length)) } }); return s };
    box.innerHTML = `<div class="dvAcHead">${match.length} instituto${match.length === 1 ? '' : 's'} ${q ? 'coinciden' : 'disponibles'} con los filtros actuales${match.length > 50 ? ' · se muestran 50' : ''}</div>` + (items.length ? items.map((r, i) => `<button type="button" data-i="${i}"><span><b>${hl(r.ie.CEN_EDU)}</b><small>CM ${esc(r.ie.COD_MOD)} · CL ${esc(r.ie.CODLOCAL || '')} · ${esc(r.ie.D_DIST || '')} · ${esc(r.ie.D_GESTION || '')}</small></span>${r.state ? `<em class="dvAcSt" data-s="${esc(r.state)}">${esc(r.state)}</em>` : ''}</button>`).join('') : '<div class="dvAcEmpty">Ningún instituto coincide. Revisa la búsqueda o los filtros.</div>');
    box.classList.add('on');
  };
  inp.addEventListener('focus', draw); inp.addEventListener('input', e => { if (e.isTrusted) draw() });
  inp.addEventListener('keydown', e => { const bs = box.querySelectorAll('button'); if (!box.classList.contains('on')) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, Math.min(bs.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1))); bs.forEach((b, i) => b.classList.toggle('hi', i === hi)); bs[hi]?.scrollIntoView({ block: 'nearest' }) } else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); pick(hi) } else if (e.key === 'Escape') close() });
  box.addEventListener('mousedown', e => { const b = e.target.closest('button[data-i]'); if (b) { e.preventDefault(); pick(+b.dataset.i) } });
  inp.addEventListener('blur', () => setTimeout(close, 120));
}
function dvWithout(id, fn) { const e = $(id), k = e?.value; if (e) e.value = ''; try { return fn() } finally { if (e) e.value = k } }
function dvInitSearch() {
  dvAutocomplete('resSearch', () => dvWithout('resSearch', () => resFiltered()).map(r => ({ ie: r.ie, state: r.state })));
  dvAutocomplete('coverageSearch', () => { const st = $('coverageStatus')?.value || ''; return coverageRows().filter(r => !st || r.state === st) });
  dvAutocomplete('searchIE', () => { const g = $('gestion')?.value || '', d = $('distrito')?.value || '', st = $('ieStatus')?.value || ''; return PADRON.map(operationalRow).filter(r => (!g || r.ie.D_GESTION === g) && (!d || r.ie.D_DIST === d) && (!st || st === 'Mis borradores' ? (!st || (r.draft && (!r.draft.ownerId || r.draft.ownerId === authUser?.id))) : r.state === st)) });
}
dvInitSearch();
