import { visibleComparison } from './comparison-layout.js';
import { requestDefaultCalculation, openResultAction } from './calculation-journey.js';
import { test, expect } from '@playwright/test';

async function fixture(page, baseURL, mainCount, alternatives, alternativeScore) {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/api/calculate?**', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.recommendations = data.recommendations.slice(0, mainCount).concat(alternatives.map((comparison, index) => ({
      ...data.recommendations[mainCount + index],
      score: alternativeScore ?? data.recommendations[mainCount + index].score,
      role: 'alternative',
      alternative_comparison: comparison,
    })));
    await route.fulfill({ response, json: data });
  });
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/api/calculate');
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  return new URL((await request).url()).searchParams;
}

const comparisons = [
  { rank: 1, distance_m: 640, shared_residents_fraction: .25 },
  { rank: 2, distance_m: 710, shared_residents_fraction: null },
];

test('результат запрашивает запасные места и показывает отдельную группу после основных', async ({ page, baseURL }) => {
  const query = await fixture(page, baseURL, 1, comparisons);
  expect(query.get('include_alternatives')).toBe('1');
  const result = page.locator('#result');
  await expect(result).toContainText('Основных мест: 1. Запасных мест: 2.');
  await expect(result.getByRole('heading', { name: 'Запасные места', exact: true })).toBeVisible();
  const cards = result.getByTestId('recommendation-card');
  await expect(cards.locator('.place-select')).toHaveText(['Место 1', 'Запасное место № 2', 'Запасное место № 3']);
  await expect(cards.nth(1)).toContainText('25\u00a0%');
  await expect(cards.nth(1)).toContainText('640\u00a0м');
  await expect(cards.nth(2)).toContainText('Доля общих жителей не оценена');
  const pin = page.getByRole('button', { name: /^Запасное место № 2, оценка/ });
  const mainPin = page.getByRole('button', { name: /^Место 1, оценка/ });
  expect(await pin.locator('.recommendation-pin').evaluate(el => getComputedStyle(el).borderRadius))
    .not.toBe(await mainPin.locator('.recommendation-pin').evaluate(el => getComputedStyle(el).borderRadius));
  await cards.nth(1).locator('.place-select').click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.map-inspection')).toHaveAttribute('aria-label', /Запасное место №\s*2 · оценка/);
  await expect(cards.nth(1)).toHaveClass(/selected/);
});

test('ноль запасных мест показан без пустой группы', async ({ page, baseURL }) => {
  await fixture(page, baseURL, 3, []);
  const result = page.locator('#result');
  await expect(result).toContainText('Основных мест: 3. Запасных мест: 0.');
  await expect(result.getByRole('heading', { name: 'Запасные места', exact: true })).toHaveCount(0);
  await openResultAction(page, '#scenario-save');
  await page.locator('#scenario-name').fill('Исследование без запасных');
  await page.locator('#scenario-submit').click();
  const saved = page.getByTestId('scenario-card').filter({ hasText: 'Исследование без запасных' });
  await saved.getByTestId('scenario-open').click();
  await expect(page.locator('#scenario-snapshot-notice')).toBeVisible();
  await expect(page.locator('#place-count-summary')).toBeVisible();
  await expect(page.locator('#place-count-summary')).toHaveText('Основных мест: 3. Запасных мест: 0.');
});

test('запасная роль объясняется отбором при балле выше основного места', async ({ page, baseURL }) => {
  await fixture(page, baseURL, 2, comparisons.slice(0, 1), 1);
  const cards = page.getByTestId('recommendation-card');
  const alternative = cards.filter({ has: page.getByText('Запасное место № 3', { exact: true }) });
  await expect(alternative.locator('.score')).toHaveText('100 из 100');
  await expect(cards.nth(1).locator('.score')).not.toHaveText('100 из 100');
  await expect(alternative.locator('.place-difference')).toContainText('Сначала выбираем основные места с разным охватом.');
  await expect(alternative.locator('.place-difference')).toContainText('640 м.');
  await expect(alternative.locator('.place-difference')).toContainText('25 % от числа жителей в меньшем охвате');
});

test('пересчёт с поправками запрашивает запасные места тем же флагом', async ({ page, baseURL }) => {
  await fixture(page, baseURL, 3, []);
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/api/calculate' && r.method() === 'POST');
  await page.evaluate(async () => {
    const { fetchCalculation } = await import('/static/js/api.js');
    const { state } = await import('/static/js/state.js');
    await fetchCalculation(new URLSearchParams(state.currentRequestKey), undefined, { added: [], removed: [] });
  });
  expect((await request).postDataJSON()).toMatchObject({
    include_alternatives: '1',
    corrections: { added: [], removed: [] },
  });
});

test.describe('мобильные карточки и карта', () => {
  test.use({ isMobile: true, hasTouch: true, reducedMotion: 'reduce' });

  for (const [width, height] of [[320, 568], [375, 667], [390, 500]]) {
  test(`краткий список и запасной пин помещаются при размере ${width} × ${height}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await fixture(page, baseURL, 1, comparisons);
    await page.locator('#map').evaluate(el => scrollTo({ top: scrollY + el.getBoundingClientRect().top - 110, behavior: 'instant' }));
    const sheet = page.locator('#recommendations');
    await expect(sheet).toHaveAttribute('data-sheet-active', 'true');
    const rail = sheet.locator('.sheet-rail');
    const alternative = rail.getByRole('button', { name: /^Запасное место № 2, оценка/ });
    await expect(alternative).toBeVisible();
    await expect.poll(async () => alternative.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    })).toBe(true);
    await alternative.tap();
    await expect(alternative).toHaveAttribute('aria-pressed', 'true');
    const pin = page.getByRole('button', { name: /^Запасное место № 2, оценка/ }).filter({ has: page.locator('.recommendation-pin') });
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.tap();
    const popup = page.locator('.map-inspection');
    await expect(popup).toContainText('Запасное место № 2');
    await expect(popup.getByText('25\u00a0% от числа жителей в меньшем охвате', { exact: false })).toBeHidden();
    const info = popup.getByRole('button', { name: 'Пояснение оценки и данных' });
    await info.tap();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    await expect(popup.getByText('25\u00a0% от числа жителей в меньшем охвате', { exact: false })).toBeVisible();
    await info.tap();
    await expect(info).toHaveAttribute('aria-expanded', 'false');
    const zoom = page.locator('#map .leaflet-control-zoom-in');
    await expect.poll(async () => {
      const box = await popup.boundingBox(), sheetBox = await sheet.boundingBox(), zoomBox = await zoom.boundingBox();
      const actions = await popup.locator('.map-inspection-actions').boundingBox();
      const gaps = {
        left: box.x, right: width - box.x - box.width,
        inSheet: box.y - sheetBox.y,
        belowZoom: box.y - zoomBox.y - zoomBox.height,
        beforeSheet: sheetBox.y - zoomBox.y - zoomBox.height,
        visibleActions: Math.min(height,box.y + box.height) - actions.y - actions.height,
      };
      return Object.entries(gaps).filter(([, gap]) => gap < 0);
    }).toEqual([]);
    await zoom.tap({ trial: true });
    await popup.getByRole('button', { name: 'Сохранить', exact: true }).tap({ trial: true });
    await popup.getByRole('button', { name: 'Закрыть выноску' }).tap();
    await expect(popup).toHaveCount(0);
    await expect(pin).toBeFocused();
    await expect(sheet.locator('.recommendations-context-row')).toBeHidden();
    await sheet.locator('.sheet-handle').tap();
    await expect(sheet.getByRole('button', { name: 'Свернуть результаты' })).toBeVisible();
    await expect(sheet.locator('.recommendations-context-row')).toBeVisible();
    expect(await sheet.evaluate(el => {
      const ids = [...el.querySelectorAll('[id]')].map(node => node.id);
      return document.documentElement.scrollWidth <= innerWidth && ids.length === new Set(ids).size;
    })).toBe(true);
  });
  }
});

for (const width of [375, 1440]) {
  test(`сравнение показывает одну роль места и сохранённый вес сетей · ${width}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 844 });
    await fixture(page, baseURL, 1, comparisons);
    await page.evaluate(async () => {
      const { state } = await import('/static/js/state.js');
      const { savePlace } = await import('/static/js/saved-places.js');
      const data = state.current;
      for (let index = 0; index < data.recommendations.length; index++) {
        if (index === 0) delete data.network_competition;
        else data.network_competition = { eligible: true, weight: index === 1 ? .5 : 0 };
        await savePlace(data.recommendations[index]);
      }
    });
    await page.reload();
    await requestDefaultCalculation(page);
    await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
    const saved = page.locator('.mobile-secondary-details').filter({ has: page.locator('#saved-section') });
    if (await saved.count() && await saved.getAttribute('open') === null) await saved.locator(':scope > summary').click();
    for (const checkbox of await page.getByTestId('compare-place').all()) await checkbox.check();
    const comparison = page.locator('#comparison');
    await expect(comparison).toBeVisible();
    await expect(comparison.getByText('Запасное место № 2', { exact: width < 600 })).toBeVisible();
    await expect(comparison.getByText('Вариант 2', { exact: true })).toHaveCount(0);
    const weight = comparison.getByRole('row', { name: /^Учёт сетей/ });
    await expect(weight.getByRole('cell')).toHaveText(['—','С половинным весом','Исключены из оценки']);
    await expect(comparison.getByText('Балл из 100')).toHaveCount(0);
    await expect(comparison).toContainText('Расстояния по прямой. Вес сетей меняет вклад отметок в балл.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test.describe('Одна карточка для выбранного места',()=>{
  test.use({isMobile:true,hasTouch:true,viewport:{width:375,height:667}});
  for(const [first,last] of [[1,3],[3,1]])test(`Пин ${first} → список → ${last} → сравнение и возврат`,async({page,baseURL})=>{
    await fixture(page,baseURL,2,[comparisons[0]],.56);
    const sheet=page.locator('#recommendations');
    await expect(sheet).toHaveAttribute('data-sheet-active','true');
    const pin=rank=>page.locator('#map .recommendation-pin').filter({hasText:new RegExp('^'+rank+'$')});
    await pin(first).tap();
    const box=sheet.locator('.map-inspection');
    await box.getByRole('button',{name:'Сохранить',exact:true}).tap();
    await expect(box.getByRole('status')).toHaveText('Место сохранено');
    await sheet.locator('.sheet-handle').tap();
    const card=sheet.locator('article[data-rank="'+last+'"]');
    const toggle=card.locator('.mobile-rec-toggle');
    await toggle.tap();
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.tap();
    await card.getByTestId('save-place').tap();
    const inputs=page.getByTestId('compare-place');
    await expect(inputs).toHaveCount(2);
    for(const input of await inputs.all())await expect(input).not.toBeChecked();
    await page.locator('#comparison-guide-open').tap();
    for(const input of await inputs.all())await expect(input).toBeChecked();
    await page.locator('#comparison-map-link').tap();
    const data=await page.evaluate(async()=> (await import('/static/js/state.js')).state.current);
    const chosen=data.recommendations.find(r=>r.rank===last);
    await expect(pin(last)).toHaveClass(/is-selected/);
    await expect(page.locator('#map .map-inspection')).toHaveCount(0);
    await expect(box).toHaveAttribute('data-analysis-id',data.analysis_id);
    await expect(box).toHaveAttribute('data-point',[chosen.lat,chosen.lng].join(','));
    await expect(box.locator('.map-inspection-score')).toContainText(Math.round(chosen.score*100)+' из 100');
    await expect(box.locator('.map-inspection-mobile-summary')).toContainText(chosen.residents_in_radius.toLocaleString('ru-RU'));
    const metrics=box.locator('.inspection-metric strong');
    await expect(metrics.last()).toHaveText(String(chosen.competitors_in_radius));
    if(Number.isFinite(chosen.nearest_competitor_m))
      await expect(box.locator('.inspection-distance')).toContainText(Math.round(chosen.nearest_competitor_m).toLocaleString('ru-RU'));
    await expect(box.locator('.map-inspection-save')).toBeDisabled();
    await expect(box.locator('.map-inspection-place-label')).toContainText(last===3?'Запасное место № 3':'Место 1');
    await box.getByRole('button',{name:'О месте'}).tap();
    await expect(card).toHaveClass(/selected/);
    await expect(card.locator('.mobile-rec-toggle')).toBeInViewport();
  });
});

for (const [width,height] of [[1366,768],[1440,900]]) {
  test('Все ячейки сравнения видны после перехода и выбора пары · '+width, async({page,baseURL})=>{
    await page.setViewportSize({width,height});
    await fixture(page,baseURL,2,[comparisons[0]],.56);
    const recs=await page.evaluate(async()=> (await import('/static/js/state.js')).state.current.recommendations);
    const table=page.locator('#comparison table');
    const save=page.getByTestId('save-place');
    const check=async(indices,initial=false)=>{
      await visibleComparison(table,{initial});
      for (const [i,key] of ['residents_in_radius','competitors_in_radius'].entries()) {
        await expect(table.locator('tbody tr').nth(i).locator('td')).toHaveText(
          indices.map(n=>recs[n][key].toLocaleString('ru-RU')));
      }
    };
    await save.nth(0).click();
    await save.nth(2).click();
    await page.locator('#comparison-guide-open').click();
    await check([0,2],true);
    await page.evaluate(()=>window.scrollBy({top:200,behavior:'instant'}));
    await check([0,2]);
    await save.nth(1).click();
    const choices=page.getByTestId('compare-place');
    // Запись асинхронна. Пока не добавлена третья карточка, последняя галочка уже стоит.
    await expect(choices).toHaveCount(3);
    await expect(choices.last()).not.toBeChecked();
    await choices.last().check();
    await expect(page.locator('#saved-compare')).toHaveText('Сравнить 3 места');
    await page.locator('#saved-compare').click();
    await check([0,2,1],true);
    await choices.nth(1).uncheck();
    await page.locator('#saved-compare').click();
    await check([0,1],true);
    await page.setViewportSize({width:390,height:844});
    await check([0,1]);
    await page.setViewportSize({width,height});
    await check([0,1]);
  });
}
