import { $, button, fmt, motionReduced, node } from './ui.js';

const densityFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const moscowDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow' });
const density = value => value === 0 ? '0' : value < 0.01 ? 'меньше 0,01' : densityFormat.format(value);
const reliabilityLabels = { high: 'Высокая', medium: 'Средняя', low: 'Низкая' };
const explorerHash = '#area-explorer';

function describeCount(count) {
  if (count === null) return 'Нет данных о точках OSM';
  return count === 0 ? 'В OSM не отмечены точки' : 'В OSM отмечено ' + fmt(count);
}

function hasComparison(row) {
  return row.per_1000 !== null && row.reference_per_1000 !== null;
}

function nextChecks(rows) {
  const withComparison = rows.filter(row => row.count > 0 && hasComparison(row)
    && ['high', 'medium'].includes(row.reliability.level));
  const comparable = withComparison.find(row => row.per_1000 < row.reference_per_1000
    && density(row.per_1000) !== density(row.reference_per_1000)) || withComparison[0];
  const incomplete = rows.filter(row => !['high', 'medium'].includes(row.reliability.level));
  const uncertain = incomplete.find(row => row.count === 0) || incomplete[0];
  const next = comparable || uncertain;
  const second = next === comparable
    ? uncertain || withComparison.find(row => row !== next)
    : incomplete.find(row => row !== next);
  const checks = [next, second].filter(Boolean).map(row => {
    if (withComparison.includes(row)) {
      const { per_1000: here, reference_per_1000: usual } = row;
      const relation = density(here) === density(usual) ? 'на уровне' : here < usual ? 'ниже' : 'выше';
      return { row, reason: `${density(here)} на 1 000 жителей, ${relation} ориентира (${density(usual)}). Посмотрите, где отмечены заведения.` };
    }
    const reason = row.count === 0
      ? 'В OSM не отмечены точки. Сверьте, есть ли заведения в районе.'
      : 'Разметка неполная или её трудно оценить. Сверьте список заведений.';
    return { row, reason };
  });
  return checks;
}

function metric(label, value) {
  const entry = node('div', 'explorer-metric');
  entry.append(node('dt', '', label), node('dd', '', value));
  return entry;
}

function buildRow(row, onCalculate) {
  const item = node('li', 'explorer-row');
  item.dataset.category = row.key;
  const heading = node('h4', 'explorer-category', row.label);
  heading.id = 'explorer-category-' + row.key;
  heading.tabIndex = -1;
  const count = node('p', 'explorer-count', describeCount(row.count));
  const figures = node('dl', 'explorer-metrics');
  figures.append(
    metric('На 1 000 жителей', row.per_1000 === null ? 'Нет оценки' : density(row.per_1000)),
    metric('Ориентир', row.reference_per_1000 === null ? 'Ориентир недоступен' : density(row.reference_per_1000)),
  );
  const details = node('details', 'explorer-reliability');
  const level = reliabilityLabels[row.reliability.level];
  details.dataset.level = row.reliability.level || 'unknown';
  const summary = node('summary', '', level ? 'Надёжность — ' + level.toLowerCase() : 'Надёжность — нет оценки');
  details.append(summary, node('p', '', row.reliability.reason));
  if (row.reference_areas > 0 && row.reference_areas < 9) {
    details.append(node('p', '', `Для ориентира доступны ${row.reference_areas} из 9 других районов.`));
  }
  const action = button('Найти места', 'button secondary explorer-map-action', onCalculate);
  action.setAttribute('aria-label', 'Найти места · ' + row.label);
  item.append(heading, count, figures, details, action);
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
    const source = date ? 'OpenStreetMap от ' + date : 'OpenStreetMap · дата неизвестна';
    $('explorer-snapshot').textContent =
      `${district.label} · круг ${fmt(district.radius_m)} м · ${population} · ${source}`;
    const categories = [...data.categories].sort((a, b) => a.label.localeCompare(b.label, 'ru'));
    const checks = nextChecks(categories);
    sample.replaceChildren(...checks.map(({ row, reason }) => {
      const item = node('li', 'explorer-next-item');
      const link = node('a', '', row.label);
      link.href = '#explorer-category-' + row.key;
      link.addEventListener('click', event => {
        event.preventDefault();
        const target = document.querySelector(link.hash);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'start', behavior: motionReduced() ? 'instant' : 'smooth' });
      });
      item.append(link, node('p', '', reason));
      return item;
    }));
    sample.parentElement.hidden = !checks.length;
    rows.replaceChildren(...categories.map(row => buildRow(row, () => {
      if (calculate(district.key, row.key)) panel.hidden = true;
    })));
    result.hidden = false;
    status.textContent = delivery.status === 'unavailable'
      ? 'Не удалось проверить обновление. Показана последняя полная выгрузка.' : '';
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

