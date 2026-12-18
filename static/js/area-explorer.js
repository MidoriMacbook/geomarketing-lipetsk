import { CAFE_SCOPE } from './result-format.js';
import { $, button, fmt, motionReduced, node } from './ui.js';

const densityFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const moscowDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow' });
const density = value => value === 0 ? '0' : value < 0.01 ? 'меньше 0,01' : densityFormat.format(value);
const reliabilityLabels = { high: 'Высокая', medium: 'Средняя', low: 'Низкая' };
const explorerHash = '#area-explorer';

function describeCount(count) {
  if (count === null) return 'Данные об отметках в круге недоступны';
  return count === 0 ? '0 · В OpenStreetMap нет отметок этой категории' : 'Отметок OpenStreetMap в круге: ' + fmt(count);
}

function hasComparison(row) {
  return row.per_1000 !== null && row.reference_per_1000 !== null;
}

function nextChecks(rows) {
  const withComparison = rows.filter(row => row.count > 0 && hasComparison(row)
    && ['high', 'medium'].includes(row.reliability.level));
  const comparable = withComparison.find(row => row.per_1000 < row.reference_per_1000
    && density(row.per_1000) !== density(row.reference_per_1000)) || withComparison[0];
  const incomplete = rows.filter(row => row.count === 0 || !['high', 'medium'].includes(row.reliability.level));
  const uncertain = incomplete.find(row => row.count === 0) || incomplete[0];
  const next = comparable || uncertain;
  const second = next === comparable
    ? uncertain || withComparison.find(row => row !== next)
    : incomplete.find(row => row !== next);
  return [next, second].filter(Boolean).map(row => ({ row, canCompare: withComparison.includes(row) }));
}

function buildCheck({ row, canCompare }, onCalculate) {
  const item = node('li', 'explorer-next-item');
  item.append(node('h4', 'explorer-check-category', row.label));

  const openLabel = 'Найти места';
  const open = button(openLabel, canCompare ? 'button secondary' : 'explorer-secondary-action', onCalculate);
  open.setAttribute('aria-label', openLabel + ' · ' + row.label);

  if (canCompare) {
    const here = density(row.per_1000), reference = density(row.reference_per_1000);
    const label = row.per_1000 < row.reference_per_1000 && here !== reference
      ? 'На 1 000 жителей здесь отмечено меньше заведений этой категории, чем обычно в других районах проекта.' : 'Сравнение отметок OpenStreetMap';
    item.append(
      node('p', 'explorer-check-label', label),
      node('p', '', 'Отмеченные заведения на 1 000 жителей'),
      figures(row),
      open,
    );
    return item;
  }

  const reason = row.count === 0
    ? `${describeCount(row.count)}. Заведения могли остаться без отметок.`
    : row.reliability.reason?.replace(/\bOSM\b/g, 'OpenStreetMap') || 'Для этой категории не удалось оценить полноту разметки OpenStreetMap.';
  item.append(node('p', '', reason), verification(), open);
  return item;
}

function verification() {
  const verify = node('details', 'explorer-verify');
  verify.append(
    node('summary', 'button secondary', 'Как проверить заведения'),
    node('p', '', 'Сопоставьте названия и адреса в местном справочнике с отметками OpenStreetMap. Спорные адреса проверьте на месте.'),
  );
  return verify;
}

function metric(label, value) {
  const entry = node('div', 'explorer-metric');
  entry.append(node('dt', '', label), node('dd', '', value));
  return entry;
}

function figures(row) {
  const values = node('dl', 'explorer-metrics');
  values.setAttribute('aria-label', 'Отмеченные заведения на 1 000 жителей');
  values.append(
    metric('В этом районе', row.per_1000 === null ? 'Нет оценки' : density(row.per_1000)),
    metric('Обычно в других районах проекта', row.reference_per_1000 === null ? 'Ориентир недоступен' : density(row.reference_per_1000)),
  );
  return values;
}

function buildRow(row, onCalculate) {
  const item = node('li', 'explorer-row');
  item.dataset.category = row.key;
  const heading = node('h4', 'explorer-category', row.label);
  heading.id = 'explorer-category-' + row.key;
  heading.tabIndex = -1;
  const count = node('p', 'explorer-count', describeCount(row.count));
  const details = node('details', 'explorer-reliability');
  const level = reliabilityLabels[row.reliability.level];
  details.dataset.level = row.reliability.level || 'unknown';
  const summary = node('summary', '', level ? 'Надёжность — ' + level.toLowerCase() : 'Надёжность — нет оценки');
  details.append(summary, node('p', '', row.reliability.reason?.replace(/\bOSM\b/g, 'OpenStreetMap')));
  if (row.key === 'cafe') details.append(node('p', '', CAFE_SCOPE));
  if (row.reference_areas > 0 && row.reference_areas < 9) {
    details.append(node('p', '', `Для ориентира доступны ${row.reference_areas} из 9 других районов.`));
  }
  const action = button('Найти места', 'button secondary explorer-map-action', onCalculate);
  action.setAttribute('aria-label', 'Найти места · ' + row.label);
  item.append(heading, count, figures(row), details, action);
  if (row.count === 0 || !level || row.reliability.level === 'low') {
    const verify = verification();
    verify.classList.add('explorer-row-check');
    action.before(verify);
  }
  return item;
}

export function initAreaExplorer({ calculate, retryCatalog, activeDistrict }) {
  const panel = $('area-explorer'), select = $('explorer-district'), result = $('explorer-results');
  const status = $('explorer-status'), retry = $('explorer-retry'), rows = $('explorer-rows');
  const heading = $('explorer-title'), sample = $('explorer-next-list');
  let districts = [], pending = null, loadedDistrict = null;

  function scrollToTitle(focus) {
    if (focus) heading.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start', behavior: motionReduced() ? 'instant' : 'smooth' });
  }

  function showResult(data) {
    const { district, data_delivery: delivery } = data;
    const population = district.estimated_residents > 0
      ? '≈ ' + fmt(district.estimated_residents) + ' жителей' : 'нет оценки жителей';
    const date = delivery.fetched_at ? moscowDate.format(delivery.fetched_at * 1000) : '';
    const source = date ? 'OpenStreetMap от ' + date : 'OpenStreetMap';
    $('explorer-snapshot').textContent =
      `${district.label} · круг ${fmt(district.radius_m)} м · ${population} · ${source}`;
    const categories = [...data.categories].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    const checks = nextChecks(categories);
    const openCalculation = key => {
      if (calculate(district.key, key)) panel.hidden = true;
    };
    sample.replaceChildren(...checks.map(check => buildCheck(check, () => openCalculation(check.row.key))));
    sample.parentElement.hidden = !checks.length;
    rows.replaceChildren(...categories.map(row => buildRow(row, () => openCalculation(row.key))));
    result.hidden = false;
    status.textContent = delivery.status === 'unavailable'
      ? 'Не удалось проверить обновление. Показана последняя полная выгрузка.'
      : (delivery.fetched_at && Date.now() - delivery.fetched_at * 1000 > 172800000)
        ? 'Выгрузке больше двух суток. Сверьте заведения перед выездом.' : '';
  }

  async function load() {
    pending?.abort();
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 15_000);
    pending = request;
    rows.setAttribute('aria-busy', 'true');
    result.hidden = true;
    rows.replaceChildren();
    retry.hidden = true;
    status.textContent = 'Загружаем данные района…';
    loadedDistrict = null;
    const key = select.value;
    try {
      const params = new URLSearchParams({ district: key });
      const response = await fetch('/api/area-explorer?' + params, { signal: request.signal });
      const data = await response.json();
      if (pending !== request) return;
      if (!response.ok) {
        status.textContent = data.message || 'Не удалось загрузить обзор района. Повторите попытку.';
        retry.hidden = false;
        return;
      }
      if (data.district?.key !== key || !Array.isArray(data.categories) || !data.data_delivery) {
        throw new Error();
      }
      showResult(data);
      loadedDistrict = key;
    } catch {
      if (pending !== request) return;
      status.textContent = 'Не удалось загрузить обзор района. Повторите попытку.';
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
      if (pending === request) {
        pending = null;
        rows.setAttribute('aria-busy', 'false');
      }
    }
  }

  function open(focus = false) {
    panel.hidden = false;
    if (districts.length && !pending && loadedDistrict !== select.value) load();
    scrollToTitle(focus);
  }

  select.addEventListener('change', load);
  retry.addEventListener('click', () => districts.length ? load() : retryCatalog());
  document.addEventListener('gm:explorer-open', () => open(true));
  window.addEventListener('hashchange', () => { if (location.hash === explorerHash) open(); });
  if (location.hash === explorerHash) open();
  return {
    setDistricts(items) {
      const previous = select.value || activeDistrict();
      districts = items;
      select.replaceChildren(...items.map(item => new Option(item.name, item.key)));
      if (items.some(item => item.key === previous)) select.value = previous;
      select.disabled = !items.length;
      status.textContent = 'Выберите район.';
      if (!panel.hidden && items.length) load();
    },
    catalogUnavailable() {
      if (districts.length) return;
      status.textContent = 'Не удалось загрузить список районов.';
      retry.hidden = false;
    },
  };
}
