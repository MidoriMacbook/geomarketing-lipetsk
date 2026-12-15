import { revealMapTools } from './calculation-journey.js';
import { requestDefaultCalculation, openResultAction } from './calculation-journey.js';
import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const A = '7782fe7b1fdf8bd716c30e535b8c5c0f374cebdeb7865ed72d2c7ead2a652122';
const B = '43bb81c25b090e6b18127c344d36a3aeb5a0a5e1629179bc53f051f236638404';
const archiveKey = 'geomarketing.scenarios.v1';
const current = page => page.evaluate(async () => {
  const { state } = await import('/static/js/state.js');
  return { data: state.current, rank: state.selectedRank, archive: state.openedScenarioId };
});
const context = ({ data, rank, archive }) => ({
  id: data.analysis_id, date: data.calculated_at, assessed: data.data_quality.assessed_at,
  version: data.data_delivery?.version, weight: data.network_competition?.weight, rank, archive,
  places: data.recommendations.map(({ rank, lat, lng, score, role }) => ({ rank, lat, lng, score, role })),
  corrections: data.correction_context?.applied,
});
const viewport = page => page.evaluate(() => {
  const map = window.contextTestMap;
  const { x, y } = map.project(map.getCenter());
  return { x, y, zoom: map.getZoom() };
});

async function setup(page, baseURL, { business = 'grocery' } = {}) {
  const feed = { version: A, status: 'current' };
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/static/vendor/leaflet/leaflet.js', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text())
      + '\n;L.Map.addInitHook(function () { window.contextTestMap = this; });' });
  });
  await page.route(/\/api\/calculate(?:\?|$)/, async route => {
    const { version, status } = feed;
    const response = await route.fetch();
    const data = await response.json();
    if (data.status === 'success') {
      data.data_delivery = { mode: 'daily', status, version, fetched_at: version === B ? 1795783841 : 1795548100 };
      if (status === 'unavailable') data.source = 'cache';
    }
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  await page.locator('#business').evaluate((field, value) => {
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, business);
  await page.locator('#run').evaluate(button => button.click());
  await expect.poll(async () => (await current(page)).data.business).toBe(business);
  return feed;
}

async function chooseRankTwo(page) {
  await page.locator('#recommendation-list [data-rank="2"] .place-select').click();
  await expect.poll(async () => (await current(page)).rank).toBe(2);
}

async function saveAndOpen(page, name) {
  await openResultAction(page, '#scenario-save');
  await page.locator('#scenario-name').fill(name);
  await page.locator('#scenario-note').fill('Заметка к выбранному месту');
  await page.locator('#scenario-submit').click();
  const record = page.getByTestId('scenario-card').filter({ hasText: name });
  await expect(record).toContainText('Заметка к выбранному месту');
  await record.getByTestId('scenario-open').click();
  await expect(page.locator('#scenario-snapshot-notice')).toBeVisible();
  return record;
}

for (const archived of [false, true]) {
  test(`вес не меняет версию выгрузки без явного обновления · ${archived ? 'архив' : 'текущий расчёт'}`, async ({ page, baseURL }) => {
    const feed = await setup(page, baseURL);
    await chooseRankTwo(page);
    if (archived) await saveAndOpen(page, 'Исследование на исходной версии');
    const before = await current(page);
    const beforeMap = await viewport(page);
    const beforeArchive = await page.evaluate(key => localStorage.getItem(key), archiveKey);
    feed.version = B;
    // Новая городская версия уже доступна серверу к началу запроса веса.
    feed.status = 'unchanged';
    const select = page.locator('#network-weight');
    await select.selectOption('0.5');
    await expect(select).toBeEnabled();
    expect(context(await current(page))).toEqual(context(before));
    await expect(select).toHaveValue('1');
    await expect(page.locator('#network-feedback')).toContainText('Обновить данные и пересчитать');
    expect(await viewport(page)).toEqual(beforeMap);
    expect(await page.evaluate(key => localStorage.getItem(key), archiveKey)).toBe(beforeArchive);
    if (archived) await expect(page.locator('#scenario-snapshot-notice')).toBeVisible();
    await page.locator('#refresh-data').evaluate(button => button.click());
    await expect.poll(async () => (await current(page)).data.data_delivery.version).toBe(B);
    await expect(page.locator('#refresh-status')).toContainText('27.11.2026');
    await select.selectOption('0.5');
    await expect.poll(async () => (await current(page)).data.network_competition.weight).toBe(0.5);
  });
}

test('сетевой вес принимает подтверждённую резервную копию и отклоняет ответ без версии', async ({ page, baseURL }) => {
  const feed = await setup(page, baseURL);
  const { data } = await current(page);
  const response = await page.request.get('/api/calculate', { params: {
    district: data.district, type: data.business, network_weight: '0.5', include_alternatives: '1',
  } });
  const weighted = (await response.json()).recommendations;
  const stays = data.recommendations.find(place => weighted.some(next => next.lat === place.lat && next.lng === place.lng));
  expect(stays).toBeDefined();
  await page.locator(`#recommendation-list [data-rank="${stays.rank}"] .place-select`).click();
  const select = page.locator('#network-weight');
  const originalMap = await viewport(page);
  feed.status = 'unavailable';
  await select.selectOption('0.5');
  await expect.poll(async () => (await current(page)).data.network_competition.weight).toBe(0.5);
  expect((await current(page)).data.data_delivery.version).toBe(A);
  expect(await viewport(page)).toEqual(originalMap);
  const cached = await current(page);
  const selected = cached.data.recommendations.find(place => place.rank === cached.rank);
  expect([selected.lat, selected.lng]).toEqual([stays.lat, stays.lng]);
  feed.version = null;
  await select.selectOption('0');
  await expect(select).toBeEnabled();
  expect(context(await current(page))).toEqual(context(cached));
  await expect(select).toHaveValue('0.5');
});

test('контекст поправок на той же выгрузке не перезаписывает старый снимок', async ({ page, baseURL }) => {
  await setup(page, baseURL, { business: 'fitness' });
  await chooseRankTwo(page);
  const record = await saveAndOpen(page, 'Снимок прежнего алгоритма');
  const legacy = await page.evaluate(key => {
    const archive = JSON.parse(localStorage.getItem(key));
    const { analysis } = archive.scenarios[0];
    delete analysis.alternatives_requested;
    for (const row of analysis.recommendations) {
      delete row.role;
      delete row.alternative_comparison;
    }
    const raw = JSON.stringify(archive);
    localStorage.setItem(key, raw);
    return raw;
  }, archiveKey);
  await page.reload();
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  await record.getByTestId('scenario-open').click();
  await expect(page.locator('#scenario-snapshot-notice')).toBeVisible();
  const before = await current(page);
  expect(before.rank).toBe(2);
  expect(before.data.recommendations).toHaveLength(3);
  const beforeMap = await viewport(page);
  await revealMapTools(page); await page.locator('#corrections-toggle').click();
  await expect(page.locator('#correction-add')).toBeEnabled();
  await page.locator('#correction-done').click();
  expect(context(await current(page))).toEqual(context(before));
  expect(await viewport(page)).toEqual(beforeMap);
  expect(await page.evaluate(key => localStorage.getItem(key), archiveKey)).toBe(legacy);
});

test('обновление объясняет исчезнувшее исключение и сохраняет действующие поправки', async ({ page, baseURL }) => {
  await setup(page, baseURL);
  await revealMapTools(page); await page.locator('#corrections-toggle').click();
  await expect(page.locator('#correction-add')).toBeEnabled();
  await page.locator('#correction-remove').click();
  await page.locator('#map [data-competitor-id="node:123"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#correction-remove-confirm').click();
  await expect.poll(async () => (await current(page)).data.correction_context?.applied.removed).toEqual(['node:123']);
  const safe = await saveAndOpen(page, 'Исследование с исключением');
  await expect(safe).toContainText('Заметка к выбранному месту');
  const archived = await page.evaluate(key => localStorage.getItem(key), archiveKey);
  await page.unroute(/\/api\/calculate(?:\?|$)/);
  await page.route('**/api/calculate', async route => {
    const body = route.request().postDataJSON();
    const corrected = body.refresh === '1';
    if (corrected) {
      expect(body.previous_data_version).toBe(A);
      expect(body.corrections.removed).toEqual(['node:123']);
    }
    const response = await route.fetch(corrected ? { postData: { ...body, corrections: { ...body.corrections, removed: [] } } } : {});
    const data = await response.json();
    if (corrected) {
      data.competitors = data.competitors.filter(point => point.id !== 'node:123');
      data.correction_context.base_competitors = data.correction_context.base_competitors.filter(point => point.id !== 'node:123');
      data.correction_context.unavailable_removed = ['node:123'];
      data.network_competition.marked = 0;
      data.network_competition.total = data.competitors.length;
      data.stats.competitors = data.competitors.length;
    }
    data.data_delivery = { mode: 'daily', status: 'unchanged', version: B, fetched_at: 1795783841 };
    await route.fulfill({ response, json: data });
  });
  const weight = page.locator('#network-weight');
  await weight.selectOption('0.5');
  await expect(weight).toHaveValue('1');
  expect((await current(page)).data.correction_context.applied.removed).toEqual(['node:123']);
  await page.locator('#refresh-data').evaluate(button => button.click());
  await expect(page.locator('#refresh-status')).toContainText('27.11.2026');
  await expect(page.locator('#refresh-status')).toContainText('node:123');
  await expect.poll(async () => (await current(page)).data.correction_context.applied.removed).toEqual([]);
  await weight.selectOption('0.5');
  await expect.poll(async () => (await current(page)).data.network_competition.weight).toBe(0.5);
  expect(await page.evaluate(key => localStorage.getItem(key), archiveKey)).toBe(archived);
});
