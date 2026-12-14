import { $, node, button, fmt, coords, dateText, dataDate, distance } from './ui.js';
import { state } from './state.js';
import { createMapAnalysis, projectPoint } from './map-analysis.js';
import { focusPremisesPin, setPremisesPicking, showPremisesPin } from './map.js';
import { isAlternative, recommendationLabel } from './place-role.js';
import { appendComparisonRows, createSaveFeedback, placeComparisonMetrics, savePlace } from './saved-places.js';
import { printFieldChecklist } from './report.js';
import { parsePremisesCoordinates, premisesDifferences, residentsCoverage } from './premises-data.js';
import { competitorCountText, scoreText } from './result-format.js';

const primary = 'button primary', secondary = 'button secondary';
const coverageNote = 'Часть радиуса выходит за границу выборки домов. Жители за этой границей не учтены.';
const signed = value => `${value < 0 ? '−' : '+'}${fmt(Math.abs(value))}`;

function metric(list, label, value, note = '') {
  const row = node('div');
  row.append(node('dt', '', label), node('dd', '', value));
  if (note) row.lastChild.append(node('small', '', note));
  list.append(row);
}
function correctionCounts(data) {
  const applied = data.correction_context?.applied;
  return { added: applied?.added?.length || 0, removed: applied?.removed?.length || 0 };
}

function comparisonTable(own, recommendation, partial) {
  const table = node('table', 'premises-table'), header = table.createTHead().insertRow();
  for (const text of ['Показатель', 'Ваше помещение', recommendationLabel(recommendation)]) {
    const column = node('th', '', text);
    column.scope = 'col';
    header.append(column);
  }
  const fields = placeComparisonMetrics.map(([name, value], index) => {
    if (index === 0) return [name, rec => `${value(rec)}${partial.get(rec) ? ' · часть охвата' : ''}`];
    if (index === 4) return ['Балл из 100', rec => `${rec === own ? '≈ ' : ''}${value(rec)}`];
    return [name, value];
  });
  appendComparisonRows(table.createTBody(), [own, recommendation], fields);
  return table;
}

export function initPremises({ canUse, correctionMode, prepareCustomArea }) {
  const panel = $('premises'), launch = $('premises-open'), title = $('premises-title');
  const status = $('premises-status'), context = $('premises-context'), output = $('premises-result');
  const methods = $('premises-methods'), pickingHelp = $('premises-picking'), pick = $('premises-pick');
  const form = $('premises-form'), toggle = $('premises-coordinates-toggle'), input = $('premises-coordinates');
  const settings = $('premises-settings'), retry = $('premises-retry'), error = $('premises-error');
  let point = null, view = null, snapshot = null, picking = false, compare = false, compareRank = null;
  let pendingArea = false;

  function showPanel(focus = true) {
    panel.hidden = false;
    launch.setAttribute('aria-expanded', 'true');
    if (focus) {
      title.focus({ preventScroll: true });
      panel.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  }
  function showForm(open) {
    form.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) input.focus({ preventScroll: true });
  }
  function setPicking(active) {
    picking = active;
    pickingHelp.hidden = !active;
    pick.setAttribute('aria-pressed', String(active));
    setPremisesPicking(active, { fit: active });
  }
  function clearError() {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  }
  function canCompare() {
    return !snapshot && view?.data === state.current && view.rec && view.data.recommendations.length;
  }
  function dataLabel(data) {
    const fetched = data.data_delivery?.fetched_at;
    return dateText(Number.isFinite(fetched) ? fetched * 1000 : dataDate(data));
  }
  function liveView(data) {
    const analysis = createMapAnalysis(data);
    const sample = analysis.sample(point);
    const available = data.source !== 'demo'
      && Array.isArray(data.houses) && Array.isArray(data.competitors);
    const values = sample.inside && available ? (sample.coverage || analysis.coverage(point)) : null;
    const coverage = residentsCoverage(data, point, data.parameters.radius_m);
    const rec = values && sample.available
      ? { ...sample.recommendation, premises: { partial_residents: coverage === 'partial', ...correctionCounts(data) } }
      : null;
    const location = projectPoint(point, data.center);
    const excluded = values && !values.nearby.length && data.correction_context?.base_competitors?.some(candidate => {
      if (!data.correction_context.applied?.removed?.includes(candidate.id)) return false;
      const other = projectPoint(candidate, data.center);
      return Math.hypot(other[0] - location[0], other[1] - location[1]) <= data.parameters.radius_m;
    });
    return { data, rec, values, coverage, excluded, inside: sample.inside };
  }
  function markPoint(pan = false) {
    const radius = snapshot?.recommendation.radius_m || (view?.inside ? view.data.parameters.radius_m : null);
    showPremisesPin(point, {
      radius, partial: view?.coverage === 'partial' || snapshot?.recommendation.premises?.partial_residents === true,
      onOpen: () => { compare = false; render(); showPanel(); },
    });
    if (pan) focusPremisesPin({ scroll: false });
  }
  function choosePoint(next, { pan = false } = {}) {
    point = next;
    snapshot = null;
    pendingArea = false;
    compare = false;
    compareRank = null;
    setPicking(false);
    showForm(false);
    clearError();
    input.value = `${next.lat.toFixed(5)}, ${next.lng.toFixed(5)}`;
    view = liveView(state.current);
    status.textContent = '';
    render();
    showPanel();
    markPoint(pan);
  }
  function saveButton(rec, actions) {
    const feedback = createSaveFeedback('Открыть сохранённое место');
    feedback.element.classList.add('premises-save-feedback');
    feedback.link.classList.add('button', 'secondary');
    const save = button('Сохранить для проверки', primary, async () => {
      if (view?.rec !== rec || view.data !== state.current) return;
      save.disabled = true;
      const result = await savePlace(rec, { feedback });
      if (!feedback.element.isConnected) return;
      if (!result?.success || !result.saved) {
        save.disabled = false;
        return;
      }
      save.hidden = true;
      feedback.link.focus({ preventScroll: true });
      feedback.link.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    actions.append(save);
    if (rec) actions.append(button('Открыть чек-лист', secondary, () => printFieldChecklist(view.data, rec)));
    output.append(actions, feedback.element);
  }
  function compareReport(own, actions) {
    const data = view.data;
    const recommendation = data.recommendations.find(rec => rec.rank === compareRank)
      || data.recommendations.find(rec => !isAlternative(rec)) || data.recommendations[0];
    const heading = node('h4', '', 'Сравнение с рекомендацией');
    heading.tabIndex = -1;
    output.append(heading);
    if (data.recommendations.length > 1) {
      const label = node('label', 'field-label', 'Место для сравнения');
      label.htmlFor = 'premises-recommendation';
      const options = node('select');
      options.id = label.htmlFor;
      for (const rec of data.recommendations) options.add(new Option(recommendationLabel(rec), rec.rank));
      options.value = String(recommendation.rank);
      options.addEventListener('change', () => {
        compareRank = Number(options.value);
        render();
        $('premises-recommendation').focus({ preventScroll: true });
      });
      output.append(label, options);
    }
    const partial = new Map([
      [own, view.coverage !== 'complete'],
      [recommendation, residentsCoverage(data, recommendation, recommendation.radius_m) !== 'complete'],
    ]);
    output.append(comparisonTable(own, recommendation, partial));
    const differences = premisesDifferences(own, recommendation, {
      fullCoverage: ![...partial.values()].some(Boolean), sameCalculation: true,
    });
    const lines = [
      differences.residents === null ? '' : differences.residents === 0 ? 'Оценка жителей одинаковая.'
        : `У помещения примерно на ${fmt(Math.abs(differences.residents))} ${differences.residents > 0 ? 'больше' : 'меньше'} жителей в том же радиусе.`,
      differences.competitors === null ? '' : differences.competitors === 0 ? 'Учтено одинаковое число конкурентов в радиусе.'
        : `В радиусе помещения учтено на ${competitorCountText(Math.abs(differences.competitors))} ${differences.competitors > 0 ? 'больше' : 'меньше'}.`,
      differences.nearest === null || differences.nearest === 0 ? ''
        : `Ближайший конкурент к помещению на ${fmt(Math.abs(differences.nearest))} м ${differences.nearest > 0 ? 'дальше' : 'ближе'}.`,
      differences.score ? `Примерная разница баллов в этом расчёте: ${signed(differences.score)}.` : '',
    ].filter(Boolean);
    if (lines.length) {
      const list = node('ul', 'premises-differences');
      list.append(...lines.slice(0, 3).map(text => node('li', '', text)));
      output.append(list);
    }
    if ([...partial.values()].some(Boolean)) output.append(node('p', 'hint', coverageNote));
    actions.append(button('Вернуться к пину помещения', secondary, () => {
      compare = false;
      render();
      markPoint();
      focusPremisesPin();
    }));
    saveButton(own, actions);
    return heading;
  }
  function render() {
    const current = Boolean(canUse()), phase = document.documentElement.dataset.analysisState;
    const result = snapshot?.recommendation || view?.rec;
    const data = snapshot || view?.data || state.current;
    const calculating = phase === 'calculating' || phase === 'refreshing';
    title.textContent = point ? 'Ваше помещение' : 'Укажите помещение';
    pick.textContent = point ? 'Переместить точку' : 'Выбрать на карте';
    methods.hidden = !current || correctionMode() || compare;
    settings.hidden = current || calculating || Boolean(snapshot);
    retry.hidden = phase !== 'error' || state.activeRequest !== null || Boolean(snapshot);
    context.hidden = !data;
    if (data) {
      const weight = snapshot?.network_weight ?? data.network_competition?.weight;
      const sourceDate = snapshot ? dateText(snapshot.data_date) : dataLabel(data);
      const date = sourceDate === 'Не указана' ? 'дата данных неизвестна' : `данные от ${sourceDate}`;
      const { added = 0, removed = 0 } = snapshot?.recommendation.premises || correctionCounts(data);
      const corrections = added || removed ? ` · поправки +${added}/−${removed}` : '';
      context.textContent = `${snapshot ? 'Сохранённый расчёт · ' : ''}${data.district_name} · ${data.business_name} · ${date}${weight === 0 ? ' · Сети исключены из оценки' : weight === .5 ? ' · Сети учитываются с половинным весом' : ''}${corrections}`;
    }
    output.replaceChildren();
    if (!point) return;
    output.append(node('p', 'premises-position', coords(point)));
    const actions = node('div', 'premises-actions');
    if (!snapshot && !view?.inside) {
      output.append(node('p', 'premises-note', 'Точка вне круга текущего расчёта.'));
      const change = button('Изменить область поиска', secondary, () => {
        if (!prepareCustomArea(point)) return;
        pendingArea = true;
        status.textContent = 'Подтвердите новую область кнопкой «Найти места».';
        settings.click();
      });
      actions.append(change);
      output.append(actions);
      return;
    }
    if (compare && canCompare()) return compareReport(result, actions);
    const facts = node('dl', 'premises-metrics'), radius = result?.radius_m ?? data?.parameters.radius_m;
    const residents = result?.residents_in_radius ?? view?.values?.residents;
    const competitors = result?.competitors_in_radius ?? view?.values?.nearby.length;
    const nearest = result?.nearest_competitor_m ?? view?.values?.nearestDistance;
    const partial = view?.coverage === 'partial' || result?.premises?.partial_residents === true;
    metric(facts, 'Жителей в радиусе', Number.isFinite(residents) ? `≈ ${fmt(residents)}` : 'Нет данных', partial ? coverageNote : '');
    metric(facts, 'Учтённых конкурентов в радиусе', Number.isFinite(competitors) ? fmt(competitors) : 'Нет данных',
      competitors === 0 ? (view?.excluded ? 'Отмеченные конкуренты исключены поправками.' : 'В OSM не отмечены конкуренты в этом радиусе') : '');
    metric(facts, 'Ближайший известный конкурент', Number.isFinite(nearest) ? distance(nearest)
      : Number.isFinite(competitors) ? 'Нет отметок в выборке' : 'Нет данных');
    output.append(facts, node('p', 'hint', `Радиус доступности ${fmt(radius)} м · ${result ? `примерный балл по сетке ≈ ${scoreText(result.score)}` : 'балл по сетке недоступен'}`));
    const locate = button('Показать пин помещения', secondary, () => {
      markPoint();
      focusPremisesPin();
    });
    if (snapshot) {
      if (current) actions.append(button('Проверить в текущем расчёте', secondary, () => choosePoint(point)));
      actions.append(locate);
      output.append(actions);
      return;
    }
    if (!result) {
      output.append(node('p', 'premises-note', 'Оценка этой точки недоступна для сохранения. Можно изменить место или повторить расчёт.'));
      if (current && !calculating) actions.append(button('Повторить расчёт', secondary, () => $('run').click()));
    }
    if (canCompare()) actions.append(button('Сравнить с рекомендацией', secondary, () => {
      setPicking(false);
      showForm(false);
      compare = true;
      render()?.focus({ preventScroll: true });
    }));
    if (result && !view.data.recommendations.length) output.append(node('p', 'hint', 'В этом расчёте нет мест для сравнения.'));
    actions.append(locate);
    if (result && view.data === state.current && !calculating && !correctionMode()) saveButton(result, actions);
    else output.append(actions);
  }

  function onSettings(event) {
    if (!matchMedia('(max-width:600px), (max-width:950px) and (max-height:500px) and (pointer:coarse)').matches) {
      event.preventDefault();
      const heading = $('settings-title');
      heading.focus({ preventScroll: true });
      $('settings').scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  }
  settings.addEventListener('click', onSettings);
  const hero = $('hero-premises');
  hero.addEventListener('click', () => {
    if (canUse()) launch.click();
    else {
      hero.dataset.awaitingCalculation = 'true';
      $('hero-map-link').click();
    }
  });
  document.addEventListener('gm:premises-ready', () => {
    if (!hero.dataset.awaitingCalculation || !canUse()) return;
    delete hero.dataset.awaitingCalculation;
    launch.click();
  });
  launch.addEventListener('click', () => {
    if (correctionMode()) status.textContent = 'Нажмите «Готово» в разделе «Изменить список заведений», чтобы выбрать помещение.';
    if (point && !snapshot && canUse() && view?.data !== state.current) view = liveView(state.current);
    render();
    showPanel();
    if (point) markPoint();
    if (!canUse() && !state.activeRequest && !correctionMode()) settings.click();
  });
  $('premises-close').addEventListener('click', () => {
    setPicking(false);
    showForm(false);
    panel.hidden = true;
    showPremisesPin(null);
    launch.setAttribute('aria-expanded', 'false');
    const trigger = launch.closest('.map-tools:not([open])')?.querySelector('summary') ?? launch;
    trigger.focus({ preventScroll: true });
  });
  pick.addEventListener('click', () => {
    if (!canUse() || correctionMode()) return;
    showForm(false);
    setPicking(true);
    document.dispatchEvent(new Event('gm:map-focus'));
    pickingHelp.querySelector('button').focus({ preventScroll: true });
    pickingHelp.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  function cancelPicking() {
    setPicking(false);
    pick.focus({ preventScroll: true });
  }
  $('premises-cancel').addEventListener('click', cancelPicking);
  document.addEventListener('keydown', event => {
    if (!event.defaultPrevented && event.key === 'Escape' && picking) cancelPicking();
  });
  toggle.addEventListener('click', () => { setPicking(false); showForm(form.hidden); });
  input.addEventListener('input', clearError);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const parsed = parsePremisesCoordinates(input.value);
    if (!parsed.point) {
      input.setAttribute('aria-invalid', 'true');
      error.textContent = parsed.error;
      input.focus();
    } else if (canUse() && !correctionMode()) choosePoint(parsed.point, { pan: true });
  });
  retry.addEventListener('click', () => $('run').click());
  document.addEventListener('gm:saved-place-open', event => {
    const item = event.detail.item;
    if (item.recommendation.origin !== 'manual') return;
    setPicking(false);
    showForm(false);
    snapshot = item;
    point = item.recommendation;
    pendingArea = false;
    view = null;
    compare = false;
    input.value = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
    status.textContent = '';
    render();
    showPanel(false);
    markPoint();
    focusPremisesPin();
  });
  document.addEventListener('gm:analysis-rendered', () => {
    if (panel.hidden) return;
    setPicking(false);
    const updated = point && !snapshot && view?.data !== state.current;
    if (updated) {
      view = liveView(state.current);
      pendingArea = false;
      compare = false;
      compareRank = null;
      status.textContent = 'Сведения о помещении обновлены для нового расчёта.';
    }
    render();
    if (point) markPoint();
  });
  new MutationObserver(() => {
    if (panel.hidden) return;
    const phase = document.documentElement.dataset.analysisState;
    if (!snapshot && point && phase === 'error') status.textContent = 'Расчёт недоступен. Координаты помещения сохранены, можно повторить попытку.';
    if (pendingArea && phase === 'refreshing') status.textContent = 'Рассчитываем новую область. Координаты помещения сохранены.';
    if (phase === 'refreshing' || phase === 'calculating') setPicking(false);
    render();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-analysis-state'] });
  return {
    mapTap(next) { if (picking && canUse() && !correctionMode()) choosePoint(next); },
    correctionChanged(active) {
      if (panel.hidden) return;
      if (active) setPicking(false);
      status.textContent = active ? 'Сейчас открыты «Изменить список заведений».' : '';
      render();
    },
  };
}
