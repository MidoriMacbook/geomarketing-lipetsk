import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect, webkit } from '@playwright/test';

const origin = 'http://127.0.0.1:5168';
const mode = process.argv[2] || 'baseline';
const engine = process.argv[3] || 'chromium';
const directory = resolve('tests/artifacts/niche-review-preview');
const variant = name => writeFile(resolve(directory, 'active-variant.txt'), name);
const archiveKey = 'geomarketing.scenarios.v1';
const archive = page => page.evaluate(key => localStorage.getItem(key), archiveKey);
const A = '7782fe7b1fdf8bd716c30e535b8c5c0f374cebdeb7865ed72d2c7ead2a652122';
const B = '43bb81c25b090e6b18127c344d36a3aeb5a0a5e1629179bc53f051f236638404';
const snapshot = page => page.evaluate(async () => {
  const { state } = await import('/static/js/state.js');
  const { current: data, selectedRank, openedScenarioId } = state;
  return { id: data.analysis_id, calculated: data.calculated_at, version: data.data_delivery?.version,
    weight: data.network_competition?.weight, rank: selectedRank, opened: openedScenarioId,
    places: data.recommendations.map(({ rank, score, lat, lng, role }) => ({ rank, score, lat, lng, role })) };
});

const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });

async function ready(page) {
  const response = await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  assert.equal(response.status(), 200);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success', { timeout: 25_000 });
}

async function calculate(page, category) {
  await page.locator('#business').evaluate((select, value) => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, category);
  await page.locator('#run').click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success', { timeout: 25_000 });
}

async function rankTwo(page) {
  await page.locator('#recommendation-list [data-rank="2"] .place-select').click();
  await expect.poll(async () => (await snapshot(page)).rank).toBe(2);
}

async function save(page, name) {
  await page.locator('#scenario-save').click();
  await page.locator('#scenario-name').fill(name);
  await page.locator('#scenario-note').fill('Заметка к месту номер два');
  await page.locator('#scenario-submit').click();
}

async function reopen(page, name) {
  const record = page.getByTestId('scenario-card').filter({ hasText: name });
  await expect(record).toContainText('Заметка к месту номер два');
  await record.getByTestId('scenario-open').click();
  await expect(page.locator('#scenario-snapshot-notice')).toBeVisible();
}

function calculationResponse(page, method) {
  return page.waitForResponse(res => new URL(res.url()).pathname === '/api/calculate'
    && (!method || res.request().method() === method), { timeout: 25_000 });
}

async function checkWeight(archived) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    await variant(mode + '-pinned');
    await ready(page);
    await calculate(page, 'grocery');
    await rankTwo(page);
    const label = 'Реальная версия A';
    if (archived) {
      await save(page, label);
      await reopen(page, label);
    }
    const start = await snapshot(page);
    assert.equal(start.version, A);
    assert.equal(start.weight, 1);
    const saved = await archive(page);
    await variant(mode + '-later');
    const weight = page.locator('#network-weight');
    const answer = calculationResponse(page);
    await weight.selectOption('0.5');
    const result = await (await answer).json();
    assert.equal(result.data_delivery.version, B);
    await expect(weight).toBeEnabled({ timeout: 25_000 });
    const afterB = await snapshot(page);
    const visibleWeightAfterB = await weight.inputValue();
    let refresh;
    if (mode === 'baseline') {
      assert.equal(afterB.version, B);
      assert.equal(afterB.weight, 0.5);
      assert.equal(afterB.opened, null);
      assert.equal(visibleWeightAfterB, '0.5');
    } else {
      assert.deepEqual(afterB, start);
      assert.equal(visibleWeightAfterB, '1');
      await expect(page.locator('#network-feedback')).toContainText('Проверить обновления');
      await page.locator('#refresh-data').evaluate(button => button.click());
      await expect.poll(async () => (await snapshot(page)).version, { timeout: 25_000 }).toBe(B);
      await expect(page.locator('#refresh-status')).toContainText('27.11.2026');
      await weight.selectOption('0.5');
      await expect.poll(async () => (await snapshot(page)).weight, { timeout: 25_000 }).toBe(0.5);
      refresh = { displayed: await page.locator('#refresh-status').textContent(), after: await snapshot(page) };
    }
    assert.equal(await archive(page), saved);
    return { archived, start, responseVersion: result.data_delivery.version, afterB, visibleWeightAfterB, refresh };
  } finally {
    await page.close();
  }
}

async function checkOldSnapshot() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    await variant('old-algorithm');
    await ready(page);
    await page.locator('#district').evaluate(select => {
      select.value = 'center';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect.poll(() => page.evaluate(async () => (await import('/static/js/state.js')).state.current?.district)).toBe('center');
    await calculate(page, 'cafe');
    await rankTwo(page);
    const title = 'Снимок алгоритма 93a28fe';
    await save(page, title);
    await reopen(page, title);
    const old = await snapshot(page);
    assert.equal(old.version, B);
    assert.equal(old.places.length, 3);
    const stored = await archive(page);
    await variant(mode + '-later');
    await ready(page);
    await reopen(page, title);
    const start = await snapshot(page);
    assert.deepEqual(start, old);
    const answer = calculationResponse(page, 'POST');
    await page.locator('#corrections-toggle').click();
    const response = await answer;
    assert.equal(response.status(), 200);
    const context = await response.json();
    assert.equal(context.data_delivery.version, B);
    assert.equal(context.recommendations.filter(point => point.role !== 'alternative').length, 1);
    await expect(page.locator('#correction-add')).toBeEnabled({ timeout: 25_000 });
    const inEditor = await snapshot(page);
    await page.locator('#correction-done').click();
    const after = await snapshot(page);
    assert.deepEqual(after, inEditor);
    assert.equal(await archive(page), stored);
    assert.equal(after.id, start.id);
    assert.equal(after.calculated, start.calculated);
    if (mode === 'baseline') {
      assert.deepEqual(after.places, context.recommendations.map(({ rank, score, lat, lng, role }) => ({ rank, score, lat, lng, role })));
      assert.notDeepEqual(after.places, start.places);
    } else {
      assert.deepEqual(after, start);
    }
    return { oldAlgorithm: '93a28fe769627f9809d8ea8a8fc655ca41340392', start, after,
      responseVersion: context.data_delivery.version, responseCount: context.recommendations.length,
      responsePrimaryCount: context.recommendations.filter(point => point.role !== 'alternative').length };
  } finally {
    await page.close();
  }
}

try {
  const result = { engine, mode, live: await checkWeight(false), archive: await checkWeight(true), old: await checkOldSnapshot() };
  await writeFile(resolve(directory, `context-${mode}-${engine}.json`), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ mode, engine, current: [result.live.start.version, result.live.afterB.version],
    archived: [result.archive.start.opened, result.archive.afterB.opened],
    oldSnapshotPlaces: [result.old.start.places.length, result.old.after.places.length] }));
} finally {
  await variant(mode === 'candidate' ? 'candidate' : 'baseline-pinned');
  await browser.close();
}
