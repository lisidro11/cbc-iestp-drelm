/* Dashboard institucional CBC. Usa el padrón y las fichas visibles en la sesión. */
const resGroups = [...new Set(MATRIZ.map(item => item.CBC))];
const resRatings = [1, 2, 3, 4, 5];
const resColors = ['#ad3540', '#bd681d', '#9a771a', '#287c86', '#236849'];
let resSelected = '';
let resVisible = [];

const showBeforeResults = show;
show = function(id) {
  if (id === 'dashboard') id = 'resultados';
  showBeforeResults(id);
  if (id === 'resultados') {
    closeResDetail();
    renderResultados();
  }
};

function resScore(visit, item) {
  const score = Number(visit?.answers?.[item.Variable]?.score);
  return Number.isInteger(score) && score >= 1 && score <= 5 ? score : null;
}

function resCalc(visit) {
  const scores = MATRIZ.map(item => resScore(visit, item));
  const done = scores.filter(score => score !== null).length;
  if (visit?.status !== 'Finalizada' || done !== MATRIZ.length) return { done };
  const sum = scores.reduce((total, score) => total + score, 0);
  const groups = resGroups.map(group => {
    const values = scores.filter((_, index) => MATRIZ[index].CBC === group);
    return 100 * values.reduce((total, score) => total + score, 0) / (5 * values.length);
  });
  return { done, sum, groups, pct: 100 * sum / (5 * scores.length), diagnosis: diagnosis({sum}) };
}

function resData() {
  const institutes = new Map();
  for (const ie of PADRON) {
    const key = String(ie.COD_MOD || '').trim();
    if (!key) continue;
    if (!institutes.has(key)) institutes.set(key, { key, ie, locals: new Set(), visits: [] });
    institutes.get(key).locals.add(String(ie.CODLOCAL || '').trim());
  }
  for (const visit of visits) {
    const institute = institutes.get(String(visit.ie?.COD_MOD || '').trim());
    if (institute && visit.status !== 'Anulada') institute.visits.push(visit);
  }
  return [...institutes.values()].map(row => {
    row.visits.sort((a, b) =>
      String(b.meta?.fecha || '').localeCompare(String(a.meta?.fecha || '')) ||
      String(b.finishedAt || '').localeCompare(String(a.finishedAt || '')) ||
      String(b.meta?.hora || '').localeCompare(String(a.meta?.hora || '')) ||
      String(b.id || '').localeCompare(String(a.id || '')));
    const finalized = row.visits.find(visit => visit.status === 'Finalizada');
    const selected = finalized || row.visits[0];
    const state = finalized ? 'Finalizado' : selected ? 'En proceso' : 'Sin registro';
    return { ...row, selected, state, result: resCalc(selected) };
  }).sort((a, b) => String(a.ie.CEN_EDU).localeCompare(String(b.ie.CEN_EDU), 'es'));
}

function resNormalize(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function resPercent(value) {
  return value == null ? '—' : Math.round(value * 10) / 10 + '%';
}

function resDistribution(item) {
  const counts = [0, 0, 0, 0, 0];
  let answered = 0;
  for (const row of resVisible) {
    const score = resScore(row.selected, item);
    if (score === null) continue;
    counts[score - 1]++;
    answered++;
  }
  return {counts, answered, low: answered ? 100 * (counts[0] + counts[1]) / answered : null};
}

function renderResOverview() {
  const group = $('resGroup').value;
  const selected = $('resIndicator').value;
  const rows = MATRIZ.map((item, index) => ({item, index, ...resDistribution(item)}));
  $('resLegend').innerHTML = resRatings.map((score, i) =>
    `<span><i style="background:${resColors[i]}"></i>${score} · ${esc(scoreText(score))}</span>`).join('');
  $('resOverview').innerHTML = resGroups.filter(name => !group || group === name).map(name => {
    const items = rows.filter(row => row.item.CBC === name);
    if ($('resOrder').value === 'low') items.sort((a, b) => (b.low ?? -1) - (a.low ?? -1));
    return `<section><h4>${esc(name)}</h4>` + items.map(({item, index, counts, answered, low}) => {
      const distribution = counts.map((count, i) => `${i + 1}: ${count}`).join(', ');
      const segments = counts.map((count, i) => count ?
        `<span style="width:${100 * count / answered}%;background:${resColors[i]}"></span>` : '').join('');
      return `<button class="resIndicatorRow" aria-pressed="${item.Variable === selected}" onclick="selectResIndicator(MATRIZ[${index}].Variable, true)">
        <span><b>${esc(item.Código)}</b> ${esc(item.Indicador)}</span>
        <span class="resStack" role="img" aria-label="Valoraciones ${distribution}" title="${distribution}">${segments}</span>
        <span class="resIndicatorStats">${answered}/${resVisible.length} respondieron <strong>${resPercent(low)} en 1 y 2</strong></span>
      </button>`;
    }).join('') + '</section>';
  }).join('');
}

function selectResIndicator(variable, scroll = false) {
  $('resIndicator').value = variable;
  $('resRating').value = '';
  closeResDetail();
  renderResOverview();
  renderResIndicator();
  if (scroll) {
    $('resIndicator').focus({preventScroll: true});
    $('resIndicatorPanel').scrollIntoView({behavior: 'smooth', block: 'start'});
  }
}

function renderResultados() {
  const rows = resData();
  const management = $('resGestion');
  const indicator = $('resIndicator');
  const previousManagement = management.value;
  management.replaceChildren(new Option('Todas', ''));
  [...new Set(rows.map(row => row.ie.D_GESTION).filter(Boolean))].sort()
    .forEach(value => management.add(new Option(value, value)));
  management.value = previousManagement;
  if (management.selectedIndex < 0) management.selectedIndex = 0;
  if (!indicator.options.length) {
    MATRIZ.forEach(item => indicator.add(new Option(item.Código + ' · ' + item.Indicador, item.Variable)));
  }
  if ($('resGroup').options.length === 1) {
    resGroups.forEach(group => $('resGroup').add(new Option(group, group)));
    resRatings.forEach(score => $('resRating').add(new Option(score + ' · ' + scoreText(score), score)));
  }
  const query = resNormalize($('resSearch').value.trim());
  const state = $('resStatus').value;
  resVisible = rows.filter(row =>
    (!state || row.state === state) &&
    (!management.value || row.ie.D_GESTION === management.value) &&
    (!query || resNormalize([row.ie.CEN_EDU, row.key, ...row.locals, row.ie.D_DIST].join(' ')).includes(query)));
  const statuses = ['Finalizado', 'En proceso', 'Sin registro'];
  const counts = statuses.map(status => resVisible.filter(row => row.state === status).length);
  const total = resVisible.length;
  const cards = [
    ['Institutos filtrados', total], ['Finalizados', counts[0]], ['En proceso', counts[1]],
    ['Sin registro', counts[2]]
  ];
  $('resCards').innerHTML = cards.map(([label, value]) =>
    `<article><b>${value}</b><span>${label}</span></article>`).join('');
  renderResOverview();
  renderResIndicator();
}

function renderResIndicator() {
  closeResDetail();
  const item = MATRIZ.find(entry => entry.Variable === $('resIndicator').value);
  if (!item) return;
  const {counts, answered} = resDistribution(item);
  const missing = resVisible.length - answered;
  const filter = $('resRating').value;
  const chips = resRatings.map((score, i) => ({
    key: String(score), label: score + ' · ' + scoreText(score), count: counts[i],
    percentage: answered ? 100 * counts[i] / answered : null, color: resColors[i]
  }));
  chips.push({key: 'missing', label: 'Sin respuesta', count: missing, color: '#65768b'});
  $('resRatings').innerHTML = chips.map(({key, label, count, percentage, color}) =>
    `<button class="resRatingChip" style="--rating-color:${color}" aria-pressed="${key === filter}"
      onclick="filterResRating('${key}', this)"><strong>${count}</strong> ${esc(label)}
      <small>${percentage != null ? resPercent(percentage) : ''}</small></button>`).join('');
  let shown = 0;
  $('resInstitutos').innerHTML = resVisible.map((row, index) => {
    const {ie, selected, state} = row;
    const score = resScore(selected, item);
    if (filter && (filter === 'missing' ? score !== null : String(score) !== filter)) return '';
    shown++;
    const a = selected?.answers?.[item.Variable] || {};
    const cells = [row.key, selected?.ie?.CODLOCAL, state, score ?? 'Sin respuesta',
      a.extra, a.obs, a.evidenceName];
    return `<tr><th scope="row"><button class="resLink" onclick="openResDetail(${index})">${esc(ie.CEN_EDU)}</button></th>` +
      cells.map(value => `<td>${esc(value || '—')}</td>`).join('') + '</tr>';
  }).join('') || '<tr><td colspan="8">No hay institutos para los filtros seleccionados.</td></tr>';
  $('resScope').textContent = `${answered} de ${resVisible.length} institutos respondieron · ${missing} sin respuesta · ${shown} en la tabla`;
}

function filterResRating(key, button) {
  const field = $('resRating');
  const buttons = [...$('resRatings').querySelectorAll('button')];
  field.value = field.value === key ? '' : key;
  renderResIndicator();
  $('resRatings').querySelectorAll('button')[buttons.indexOf(button)]?.focus();
}

function openResDetail(index) {
  const row = resVisible[index];
  resSelected = row.key;
  $('resDetailLabel').textContent = row.ie.CEN_EDU + ' · ' + row.key;
  const selector = $('resVisit');
  selector.replaceChildren();
  row.visits.forEach((visit, i) => selector.add(new Option(
    [visit.meta?.fecha, visit.ie?.CODLOCAL, visit.meta?.tipo, visit.status].filter(Boolean).join(' · '), i)));
  if (row.selected) selector.value = row.visits.indexOf(row.selected);
  selector.disabled = !row.selected;
  $('resDetail').classList.remove('hidden');
  renderResDetail();
  $('resDetail').scrollIntoView({behavior: 'smooth', block: 'start'});
}

function closeResDetail() {
  resSelected = '';
  $('resDetail').classList.add('hidden');
}

function renderResDetail() {
  const row = resVisible.find(entry => entry.key === resSelected);
  if (!row) return;
  const visit = row.visits[Number($('resVisit').value)];
  const calc = resCalc(visit);
  $('resDetailSummary').textContent = visit ?
    [visit.meta?.supervisor, calc.done + '/' + MATRIZ.length + ' indicadores registrados',
      calc.diagnosis, calc.groups ? resPercent(calc.pct) : null].filter(Boolean).join(' · ') :
    'Sin registro de evaluación en los locales del instituto.';
  $('resLineal').innerHTML = visit ? MATRIZ.map(item => {
    const a = visit.answers?.[item.Variable] || {};
    return '<tr>' + [item.CBC, item.Código, item.Indicador, resScore(visit, item),
      a.extra, a.extraUrl, a.indicatorGps, a.obs, a.evidenceName]
      .map(value => `<td>${esc(value ?? '—')}</td>`).join('') + '</tr>';
  }).join('') : '';
}

function exportResultados() {
  if (!window.XLSX) return alert('No se ha cargado la biblioteca Excel.');
  if (!resVisible.length) return alert('No hay institutos para exportar.');
  const book = XLSX.utils.book_new();
  const data = resVisible.map(({ie, key, locals, selected, state, result}) => {
    const row = {
      'Instituto': ie.CEN_EDU, 'Código modular': key, 'Gestión': ie.D_GESTION,
      'Locales en padrón': [...locals].filter(Boolean).join(', '),
      'Local de la ficha': selected?.ie?.CODLOCAL ?? '', 'Estado': state,
      'ID de ficha': selected?.id ?? '', 'Fecha de ficha': selected?.meta?.fecha ?? '',
      'Especialista': selected?.meta?.supervisor ?? '', 'Tipo de visita': selected?.meta?.tipo ?? '',
      'Modalidad': selected?.meta?.modalidad ?? '', 'GPS de visita': selected?.meta?.gps ?? '',
      'Observación general': selected?.meta?.obs ?? '',
      'Indicadores registrados': result.done, 'Puntaje sobre 180': result.sum ?? '',
      'Resultado global (%)': result.pct == null ? '' : Number(result.pct.toFixed(2)),
      'Diagnóstico': result.diagnosis ?? ''
    };
    resGroups.forEach((group, i) => row[group + ' (%)'] = result.groups ? Number(result.groups[i].toFixed(2)) : '');
    MATRIZ.forEach(item => {
      const a = selected?.answers?.[item.Variable] || {};
      const prefix = item.Código + ' ';
      row[prefix + 'Valoración'] = resScore(selected, item) ?? '';
      row[prefix + 'Dato complementario'] = a.extra ?? '';
      row[prefix + 'URL'] = a.extraUrl ?? '';
      row[prefix + 'GPS'] = a.indicatorGps ?? '';
      row[prefix + 'Observación'] = a.obs ?? '';
      row[prefix + 'Evidencia'] = a.evidenceName ?? '';
    });
    return row;
  });
  const sheet = XLSX.utils.json_to_sheet(data);
  sheet['!autofilter'] = {ref: sheet['!ref']};
  sheet['!cols'] = Object.keys(data[0]).map((label, i) => ({wch: i === 0 ? 52 : Math.max(16, label.length + 2)}));
  XLSX.utils.book_append_sheet(book, sheet, 'Base por instituto');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(MATRIZ.map(item => ({
    CBC: item.CBC, 'Código': item.Código, Indicador: item.Indicador,
    'Dato complementario': extraSpec(item).label
  }))), 'Diccionario');
  XLSX.writeFile(book, 'OGESUP_Resultados_CBC_IESTP.xlsx');
}
