import { isPremises, placeLabel, projectPoint } from './map-analysis.js';
import { isAlternative } from './place-role.js';
import { scoreText, scoreValue, marksInRadius, coverageOf, coverageText, coverageWarning } from './result-format.js';
import { state } from './state.js';
import { $, fmt, coords, distance, LIMITATIONS, node, dateText, sourceText, dataDate } from './ui.js';
import { comparisonRows, savedName, savedCoordinates } from './saved-places.js';
import { qualitySummary, qualityBlock, explanationBlock } from './data-quality.js';
import { describeCompetitor } from './competitor-card.js';

const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright';
const usesOpenStreetMap = source => source === 'osm' || source === 'cache';

export function appendPrintAttribution(report, sources) {
  if (!sources.some(usesOpenStreetMap)) return;
  const footer = node('footer', 'print-osm-attribution', '© участники OpenStreetMap. Данные доступны по лицензии ODbL. ');
  const link = node('a', '', OSM_COPYRIGHT);
  link.href = OSM_COPYRIGHT;
  footer.append(link);
  report.append(footer);
}

export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function downloadCSV(rows, filePrefix) {
  const blob = new Blob(['\uFEFF', rows.map(row => row.map(csvCell).join(';')).join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  });
  const url = URL.createObjectURL(blob), link = node('a');
  link.href = url;
  link.download = `${filePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function competitorSource(competitor, analysis) {
  if (competitor.source === 'manual') return 'вручную';
  return analysis.source === 'demo' ? 'демо' : 'OSM';
}

export function exportCompetitorsCSV(analysis) {
  if (!analysis?.competitors.length) return;
  downloadCSV([
    ['Широта', 'Долгота', 'Идентификатор', 'Источник', 'Название', 'Адрес'],
    ...analysis.competitors.map(row => [row.lat, row.lng, row.id, competitorSource(row, analysis), row.name, row.address])
  ], 'geomarketing-competitors');
}

export function correctionSummary(analysis) {
  const counts = analysis?.correction_context?.counts;
  if (!counts && analysis?.adjusted === false) return 'Без поправок';
  return counts ? `Поправки: добавлено вручную: ${fmt(counts.added)}, убрано: ${fmt(counts.removed)}.` : '';
}

export function networkWeight(analysis) {
  const weight = analysis.network_competition?.weight ?? analysis.network_weight;
  return [0, 0.5, 1].includes(weight) ? weight : 'Нет сведений';
}

function savedContext(item) {
  const rec = item.recommendation;
  return {
    corrections: typeof item.adjusted === 'boolean' ? (item.adjusted ? 'Есть' : 'Нет') : 'Нет сведений',
    weight: networkWeight(item),
    coverage: coverageText(coverageOf(rec)),
    score: rec.origin === 'manual' ? 'Приблизительный по сетке' : 'В узле сетки'
  };
}

export function exportCSV() {
  const rows = [['Категория', 'Район', 'Место', 'Широта', 'Долгота', 'Жителей (оценка)', 'Радиус, м', 'Конкурентов в радиусе', 'Ближайший конкурент, м', 'Относительная оценка (только внутри расчёта) — из 100', 'ID расчёта', 'Коэффициент конкуренции', 'Дата данных', 'Дата сохранения', 'Источник', 'Предупреждения', 'Ограничения модели', 'Свежесть данных', 'Пригодность данных', 'Причины ограничений', 'Название для себя', 'Ручные поправки', 'Вес сетей', 'Охват домов', 'Способ оценки балла'], ...state.saved.map(i => {
    const r = i.recommendation;
    const quality=qualitySummary(i);
    const details=savedContext(i);
    return [i.business_name, i.district_name, r.origin==='manual'||isAlternative(r)?placeLabel(r):r.rank, r.lat, r.lng, r.residents_in_radius, r.radius_m, r.competitors_in_radius, r.nearest_competitor_m, scoreValue(r.score), i.analysis_id, i.parameters.alpha, i.data_date || 'Не указана', i.saved_at, sourceText(i.source), i.warning, LIMITATIONS,quality.freshness,quality.completeness,quality.reasons.join(' | '),savedName(i),details.corrections,details.weight,details.coverage,details.score];
  })];
  downloadCSV(rows, 'geomarketing-lipetsk');
}

function selectedPlace() {
  return state.current?.recommendations.find(place => place.rank === state.selectedRank);
}

export function initCorrectionReportActions() {
  $('competitors-export')?.addEventListener('click', () => exportCompetitorsCSV(state.current));
  $('print-field-checklist')?.addEventListener('click', () => printFieldChecklist(state.current, selectedPlace()));
}

export function updateReportAvailability() {
  $('print-report').disabled = !state.current && !state.comparison.size;
  const exportButton = $('competitors-export'), checklistButton = $('print-field-checklist');
  if (exportButton) exportButton.disabled = !state.current?.competitors.length;
  if (checklistButton) checklistButton.disabled = !selectedPlace();
}

export function printFieldChecklist(analysis, place) {
  if (!analysis || !place) return;
  const [x, y] = projectPoint(place, analysis.center);
  const closest = analysis.competitors.map(competitor => {
    const [cx, cy] = projectPoint(competitor, analysis.center);
    return { competitor, meters: Math.hypot(cx - x, cy - y) };
  }).sort((a, b) => a.meters - b.meters).slice(0, 3);
  const report = $('print-report-content');
  const address = typeof place.address === 'string' && place.address.trim() ? place.address : '________________________';
  const score = isPremises(place) ? `Примерный балл по сетке: ≈ ${scoreText(place.score)}.`
    : `Относительная оценка внутри расчёта: ${scoreText(place.score)}.`;
  report.replaceChildren(
    node('h1', 'field-checklist-heading', 'Чек-лист проверки на месте'),
    node('p', '', `${analysis.district_name} · ${analysis.business_name} · ${placeLabel(place)}`),
    node('p', 'field-checklist-place-address', `Адрес: ${address}`),
    node('p', '', `Координаты: ${coords(place)}. ${score}`)
  );
  const corrections = correctionSummary(analysis);
  if (corrections) report.append(node('p', '', corrections));
  report.append(node('h2', '', 'Ближайшие конкуренты по прямой'));
  if (closest.length) {
    const list = node('ol', 'field-checklist-competitors');
    for (const { competitor, meters } of closest) {
      const details = describeCompetitor(competitor, analysis.source);
      const facts = [distance(meters), coords(competitor), competitorSource(competitor, analysis)];
      if (details.id) facts.push(details.id);
      const item = node('li');
      item.append(node('strong', '', details.title));
      if (details.address) item.append(node('p', 'field-checklist-competitor-address', details.address));
      item.append(node('p', '', facts.join(' · ')));
      list.append(item);
    }
    report.append(list);
  } else {
    report.append(node('p', '', 'В данных расчёта конкуренты не найдены.'));
  }
  report.append(
    node('p', '', `Источник: ${sourceText(analysis.source)}.`),
    node('p', '', 'Проверено: ☐ Подтверждено    ☐ Нет'),
    node('h2', '', 'Заметки'),
    node('p', '', '________________________________________________'),
    node('p', '', '________________________________________________'),
    node('p', '', '________________________________________________')
  );
  appendPrintAttribution(report, [analysis.source]);
  window.print();
}

export function reportPlace(rec, context, { includeContext = true } = {}) {
  const block = node('article', 'report-place');
  const score = rec.origin === 'manual' ? 'Примерный балл по сетке: ≈ ' : 'Относительная оценка внутри расчёта: ';
  block.append(
    node('h3', '', includeContext ? [savedName(context),context.business_name,placeLabel(rec),context.district_name].filter(Boolean).join(' · ') : placeLabel(rec)),
    node('p', '', `Координаты: ${savedCoordinates(rec)}. Жителей в радиусе ${fmt(rec.radius_m)} м: ≈ ${fmt(rec.residents_in_radius)}. ${marksInRadius(rec,context)}. До ближайшей отметки: ${distance(rec.nearest_competitor_m)}.`),
    node('p', '', `${score}${scoreText(rec.score)}.${includeContext ? ` Радиус модели: ${context.parameters.radius_m} м; коэффициент конкуренции: ${context.parameters.alpha.toLocaleString('ru-RU')}. ID расчёта: ${context.analysis_id}.` : ''}`)
  );
  const warning=coverageWarning(coverageOf(rec,context));
  if(warning) block.append(node('p','',warning));
  if (includeContext) {
    if (context.recommendation) {
      const details = savedContext(context);
      block.append(node('p', '', `Ручные поправки: ${details.corrections}. Вес сетей: ${details.weight.toLocaleString('ru-RU')}.`));
    }
    block.append(node('p', '', `Источник: ${sourceText(context.source)}. Дата данных: ${dateText(context.data_date)}${context.saved_at ? `. Сохранено: ${dateText(context.saved_at)}` : ''}.`));
    if (context.warning) block.append(node('p', '', `Предупреждение: ${context.warning}`));
    block.append(qualityBlock(context));
  }
  block.append(explanationBlock(rec, { expanded: true }));
  return block;
}

function reportAnalysis(context) {
  const block = node('section', 'report-analysis-context');
  const center = context.analysis_context?.center || context.center;
  const areaRadius = context.analysis_context?.requested_radius_m || context.half_m;
  block.append(
    node('h2', '', 'Текущий расчёт'),
    node('h3', '', `${context.district_name} · ${context.business_name}`),
    node('p', '', `Центр области: ${center.map(value => value.toFixed(5)).join(', ')}. Радиус области: ${fmt(areaRadius)} м. Радиус модели: ${fmt(context.parameters.radius_m)} м; коэффициент конкуренции: ${context.parameters.alpha.toLocaleString('ru-RU')}.`),
    node('p', '', `Дата расчёта: ${context.calculated_at ? new Date(context.calculated_at).toLocaleString('ru-RU') : 'Не указана'}. ID расчёта: ${context.analysis_id}.`),
    node('p', '', `Жителей в районе — ≈ ${fmt(context.stats.residents)}. Домов — ${fmt(context.stats.houses)}. Учтено заведений, включая окрестности — ${fmt(context.stats.competitors)}.`),
    qualityBlock(context)
  );
  if (context.network_competition) block.append(node('p', '', 'Вес сетей: ' + networkWeight(context).toLocaleString('ru-RU')));
  const corrections = correctionSummary(context);
  if (corrections) block.append(node('p', '', corrections));
  return block;
}

export function printReport({ comparisonOnly = false } = {}) {
  const selected = comparisonRows();
  const single=selected.length===1;
  const items = single || comparisonOnly || !state.current || selected.every(item => item.analysis_id === state.current.analysis_id)
    ? selected : [];
  if (comparisonOnly && items.length < 2) return;
  const report = $('print-report-content');
  report.replaceChildren(node('h1', '', 'ГеоМаркетинг · Липецк'), node('p', '', `Отчёт сформирован ${new Date().toLocaleString('ru-RU')}`));
  if (!comparisonOnly && !single && state.current) {
    const context = {
      ...state.current,
      data_date: dataDate(state.current)
    };
    report.append(reportAnalysis(context), node('h2', '', 'Рекомендации текущего расчёта'));
    if (!state.current.recommendations.length) report.append(node('p', 'report-empty', 'Подходящих мест не найдено. Расчёт не предложил точек; измените область или её радиус и выполните новый расчёт.'));
    state.current.recommendations.forEach(r => report.append(reportPlace(r, context, { includeContext: false })));
  }
  if (items.length) {
    if (items.length >= 2) {
      report.append(node('h2', '', 'Сравнение сохранённых мест'),
        node('p', '', $('comparison-context').textContent),
        node('p', '', $('comparison-differences').innerText),
        $('comparison').querySelector('table').cloneNode(true));
    } else {
      report.append(node('h2', '', 'Сохранённое место'));
    }
    items.forEach(i => report.append(reportPlace(i.recommendation, i)));
  }
  report.append(node('h2', '', 'Ограничения и интерпретация'), node('p', '', LIMITATIONS), node('p', '', 'Перед открытием бизнеса проверьте место на местности. Карта в печатный отчёт не включена.'));
  appendPrintAttribution(report, [comparisonOnly || single ? null : state.current?.source, ...items.map(item => item.source)]);
  window.print();
}
