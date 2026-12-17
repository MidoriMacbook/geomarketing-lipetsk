import { visibleComparison } from './comparison-layout.js';
import { revealMapTools, tapFreeMapPoint } from './calculation-journey.js';
import { requestDefaultCalculation } from './calculation-journey.js';
import { test, expect } from '@playwright/test';

async function openPremises(page, baseURL, width = 375) {
  await page.setViewportSize({ width, height: width < 600 ? 730 : 950 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.fallback() : route.abort());
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  await revealMapTools(page); await page.getByRole('button', { name: 'Проверить своё помещение' }).click();
  return page.locator('#premises');
}

for (const width of [320, 375, 390, 1440]) {
  test(`помещение: координаты, сравнение, сохранённый пин ${width} px`, async ({ page, baseURL }) => {
    const panel = await openPremises(page, baseURL, width);
    await panel.getByRole('button', { name: 'Ввести координаты' }).click();
    const input = panel.getByLabel('Координаты помещения');
    await input.fill('52,59610,39,48729');
    await panel.getByRole('button', { name: 'Проверить координаты' }).click();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveValue('52,59610,39,48729');
    const center = await page.evaluate(async () => (await import('/static/js/state.js')).state.current.center);
    await input.fill(center.map(value => value.toFixed(5).replace('.', ',')).join('; '));
    await panel.getByRole('button', { name: 'Проверить координаты' }).click();
    await expect(panel.getByRole('heading', { name: 'Ваше помещение' })).toBeVisible();
    await panel.getByRole('button', { name: 'Сравнить с рекомендацией' }).click();
    await expect(panel.getByRole('table')).toContainText('Ваше помещение');
    await expect(panel.getByRole('table')).toContainText('Место 1');
    await expect.poll(async () => panel.getByRole('table').evaluate(table =>
      table.getBoundingClientRect().right <= table.closest('.premises').getBoundingClientRect().right
    )).toBe(true);
    const pair = panel.getByLabel('Место для сравнения');
    const second = await pair.locator('option').nth(1).textContent();
    await pair.selectOption({ index: 1 });
    await expect(panel.getByRole('table')).toContainText(second);
    await visibleComparison(panel.getByRole('table'));
    await page.evaluate(() => { window.print = () => {}; });
    await panel.getByRole('button', { name: 'Открыть чек-лист' }).click();
    await expect(page.locator('#print-report-content')).toContainText('Примерный балл по сетке');
    await expect(page.locator('#print-report-content')).toContainText('Заметки');
    await panel.getByRole('button', { name: 'Вернуться к пину помещения' }).click();
    await expect(page.getByRole('button', { name: 'Пин помещения', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Пин помещения', exact: true }).click();
    const chooser = page.getByRole('dialog', {name:'Что открыть на карте?'});
    if (await chooser.isVisible()) {
      await chooser.getByRole('button', {name:'Моё помещение'}).click();
      await expect(chooser).toBeHidden();
    }
    await panel.getByRole('button', { name: 'Сохранить для проверки' }).click();
    await expect(panel.getByRole('status')).toContainText('Место сохранено');
    await panel.getByRole('link', { name: 'Открыть сохранённое место' }).click();
    const card = page.locator('[data-testid="saved-card"]').filter({ hasText: 'Ваше помещение' });
    await expect(card).toBeVisible();
    await page.reload();
    await expect(card).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'initial');
    await card.getByRole('button', { name: 'Открыть на карте', exact: false }).click();
    await expect(page.getByRole('button', { name: 'Пин помещения', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel).toContainText('Сохранённый расчёт');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

async function enterCoordinates(page, panel, northMetres = 0) {
  const [lat, lng] = await page.evaluate(async () => (await import('/static/js/state.js')).state.current.center);
  await panel.getByRole('button', { name: 'Ввести координаты' }).click();
  await panel.getByLabel('Координаты помещения').fill(`${(lat + northMetres / 111000).toFixed(6)}, ${lng}`);
  await panel.getByRole('button', { name: 'Проверить координаты' }).click();
}

test('вне круга: явный пересчёт, ошибка и повтор сохраняют пин', async ({ page, baseURL }) => {
  const panel = await openPremises(page, baseURL, 390);
  await enterCoordinates(page, panel, 1350);
  await expect(panel).toContainText('Точка вне круга текущего расчёта');
  const position = await panel.locator('.premises-position').textContent();
  let calls = 0;
  await page.route('**/api/calculate?**', async route => {
    calls += 1;
    if (calls === 1) await route.fulfill({ status: 503, json: { status: 'error' } });
    else await route.continue();
  });
  await panel.getByRole('button', { name: 'Изменить область поиска' }).click();
  const settings = page.locator('#mobile-settings-dialog');
  await expect(settings).toBeVisible();
  expect(calls).toBe(0);
  await expect(settings.locator('#custom-hint')).toContainText(position);
  await settings.getByRole('button', { name: 'Найти места' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'error');
  await expect(panel.locator('.premises-position')).toHaveText(position);
  await settings.locator('#run').click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  await expect(panel).toContainText('Сведения о помещении обновлены');
  await expect(panel.locator('.premises-position')).toHaveText(position);
  await expect(panel.getByRole('button', { name: 'Сохранить для проверки' })).toBeVisible();
  expect(calls).toBe(2);
});

for (const missing of [false, true]) {
  test(`пограничный охват и ${missing ? 'отсутствие оценки' : 'ноль конкурентов без рекомендаций'}`, async ({ page, baseURL }) => {
    await page.route('**/api/calculate?**', async route => {
      const response = await route.fetch();
      const data = await response.json();
      data.recommendations = [];
      data.competitors = [];
      if (missing) { data.source = 'demo'; data.grid.scores = []; }
      await route.fulfill({ response, json: data });
    });
    const panel = await openPremises(page, baseURL);
    await enterCoordinates(page, panel, 850);
    await expect(panel).toContainText('Часть радиуса выходит за границу выборки домов');
    await expect(panel.getByRole('button', { name: 'Сравнить с рекомендацией' })).toHaveCount(0);
    if (missing) {
      await expect(panel).toContainText('балл по сетке недоступен');
      await expect(panel).not.toContainText('В OSM не отмечены конкуренты');
      await expect(panel.getByRole('button', { name: 'Сохранить для проверки' })).toHaveCount(0);
    } else {
      await expect(panel).toContainText('В OSM не отмечены конкуренты в этом радиусе');
      await panel.getByRole('button', { name: 'Сохранить для проверки' }).click();
      await expect(panel.locator('.premises-save-feedback')).toContainText('Место сохранено');
    }
  });
}

test('режимы карты, обычный пин и жест не создают случайное помещение', async ({ page, baseURL }) => {
  const panel = await openPremises(page, baseURL, 1440);
  const map = page.locator('#map');
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 90, y: 120 } });
  await expect(page.locator('.premises-pin')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Выбрать на карте' }).click();
  await page.locator('.recommendation-pin').first().click();
  await expect(page.locator('.map-inspection')).toBeVisible();
  await expect(page.locator('.premises-pin')).toHaveCount(0);
  await page.getByRole('button', { name: 'Закрыть выноску' }).click();
  await revealMapTools(page); await page.locator('#corrections-toggle').click();
  await expect(map).not.toHaveClass(/is-picking-premises/);
  await expect(panel).toContainText('Сейчас открыты «Изменить список заведений»');
  await page.locator('#correction-done').click();
  await panel.getByRole('button', { name: 'Выбрать на карте' }).click();
  await panel.getByRole('button', { name: 'Отмена' }).click();
  await expect(map).not.toHaveClass(/is-picking-premises/);
  await panel.getByRole('button', { name: 'Выбрать на карте' }).click();
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 150, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.premises-pin')).toHaveCount(0);
  await map.evaluate(element => {
    const start = new Event('touchstart', { bubbles: true });
    Object.defineProperty(start, 'touches', { value: [{ clientX: 100, clientY: 120 }, { clientX: 180, clientY: 130 }] });
    element.dispatchEvent(start);
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 120, clientY: 130 }));
  });
  await expect(page.locator('.premises-pin')).toHaveCount(0);
  await map.click({ position: { x: Math.round(box.width * .42), y: Math.round(box.height * .52) } });
  await expect(page.locator('.premises-pin')).toHaveCount(1);
});

test('оценка помещения интерполируется по текущей сетке', async ({ page, baseURL }) => {
  await page.route('**/api/calculate?**', async route => {
    const response = await route.fetch(), data = await response.json();
    data.grid.scores = data.grid.scores.map(() => .42);
    await route.fulfill({ response, json: data });
  });
  const panel = await openPremises(page, baseURL);
  await enterCoordinates(page, panel);
  await expect(panel).toContainText(/примерный балл по сетке ≈\s42\sиз\s100/);
  await panel.getByRole('button', { name: 'Сохранить для проверки' }).click();
  await expect(panel.locator('.premises-save-feedback')).toContainText('Место сохранено');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geomarketing.saved.v1')));
  expect(saved[0].recommendation).toMatchObject({ origin: 'manual', rank: 0, premises: { partial_residents: false, added: 0, removed: 0 }, score: .42 });
});

test('смена веса, категории и поправок обновляет контекст помещения', async ({ page, baseURL }) => {
  const panel = await openPremises(page, baseURL, 1440);
  await enterCoordinates(page, panel);
  const position = await panel.locator('.premises-position').textContent();
  await page.locator('#business').evaluate(select => {
    select.value = 'grocery';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#run').click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state', 'success');
  await expect(panel.locator('#premises-context')).toContainText('Продуктовый магазин');
  await page.locator('#network-weight').selectOption('0.5');
  await expect(panel.locator('#premises-context')).toContainText('Сети учитываются с половинным весом');
  await expect(panel.locator('.premises-position')).toHaveText(position);

  await revealMapTools(page); await page.locator('#corrections-toggle').click();
  await expect(page.locator('#correction-add')).toBeEnabled();
  const map = page.locator('#map');
  await map.scrollIntoViewIfNeeded();
  const positionOnMap = await map.evaluate(element => {
    const box = element.getBoundingClientRect();
    for (const x of [.5, .47, .53, .42, .58]) {
      for (const y of [.5, .45, .55]) {
        const target = document.elementFromPoint(box.left + x * box.width, box.top + y * box.height);
        if (element.contains(target) && !target.closest('.leaflet-marker-icon,.leaflet-control,.leaflet-popup')) {
          return { x: x * box.width, y: y * box.height };
        }
      }
    }
    throw new Error('В центре карты нет свободного участка');
  });
  await map.click({ position: positionOnMap });
  await expect(panel.locator('#premises-context')).toContainText('поправки +1/−0');
  await page.locator('#correction-done').click();
  await expect(panel.locator('.premises-position')).toHaveText(position);
  await panel.getByRole('button', { name: 'Сохранить для проверки' }).click();
  await expect(panel.locator('.premises-save-feedback')).toContainText('Место сохранено');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geomarketing.saved.v1')));
  expect(saved[0]).toMatchObject({ network_weight: .5, recommendation: { premises: {added: 1, removed: 0} } });
});

test('При смене роли только один пин и его круг активны', async ({page,baseURL})=>{
  const panel=await openPremises(page,baseURL,375);
  await panel.locator('#premises-coordinates-toggle').click();
  const center=await page.evaluate(async ()=>(await import('/static/js/state.js')).state.current.center);
  await panel.locator('#premises-coordinates').fill(center.join(', '));
  await panel.getByRole('button',{name:'Проверить координаты'}).click();
  const own=page.locator('.premises-pin'), selected=page.locator('.recommendation-pin.is-selected');
  await expect(own).toHaveAttribute('aria-pressed','true');
  await expect(selected).toHaveCount(0);
  await page.locator('#map .recommendation-pin').filter({hasText:'2'}).first().click();
  await expect(own).toHaveAttribute('aria-pressed','false');
  await expect(selected).toHaveText('2');
  await panel.getByRole('button',{name:'Показать пин помещения'}).click();
  await expect(own).toBeInViewport();
  await own.click();
  const chooser = page.getByRole('dialog', {name:'Что открыть на карте?'});
  if (await chooser.isVisible()) {
    await chooser.getByRole('button', {name:'Моё помещение'}).click();
    await expect(chooser).toBeHidden();
  }
  await expect(own).toHaveAttribute('aria-pressed','true');
  await expect(selected).toHaveCount(0);
  await expect(page.locator('.sheet-place[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator('.leaflet-accessibility-pane path')).toHaveCount(1);
});

test('Помещение у границы сохраняет оговорки в сравнении и выгрузке', async ({page,baseURL})=>{
  const panel=await openPremises(page,baseURL,390);
  await enterCoordinates(page,panel,900);
  await panel.getByRole('button',{name:'Сравнить с рекомендацией'}).click();
  await expect(panel).toContainText('Часть радиуса');
  await expect(panel.locator('.premises-differences')).not.toContainText('жител');
  await panel.getByRole('button',{name:'Сохранить для проверки'}).click();
  const card=page.getByTestId('saved-card').first();
  await expect(card.locator('.saved-score')).toContainText('≈');
  const download=page.waitForEvent('download');
  await page.locator('#export-csv').evaluate(el=>el.click());
  const {readFile}=await import('node:fs/promises');
  const text=await readFile(await (await download).path(),'utf8');
  expect(text).toContain('Вес сетей');
  expect(text).toContain('Ручные поправки');
  expect(text).toContain('Приблизительный по сетке');
  expect(text).toContain('Частичный');
});

test('геометрия при вводе координат с коротким видимым экраном', async ({page,baseURL})=>{
  const panel=await openPremises(page,baseURL,375);
  await page.setViewportSize({width:375,height:430});
  await enterCoordinates(page,panel);
  await expect(page.locator('.premises-pin')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.locator('#map').evaluate(map=>{
    const rect=map.getBoundingClientRect();
    const pin=map.querySelector('.premises-pin').getBoundingClientRect();
    return Math.abs(pin.top + pin.height / 2 - rect.top - rect.height / 2) / rect.height;
  })).toBeLessThan(0.45);
});

test('При перемещении помещения карту не закрывает предыдущий результат', async ({browser,baseURL})=>{
  const page=await browser.newPage({baseURL,isMobile:true,hasTouch:true});
  try {
    const panel=await openPremises(page,baseURL,375);
    await page.setViewportSize({width:375,height:430});
    await enterCoordinates(page,panel,150);
    const previous=await panel.locator('.premises-position').textContent();
    await page.setViewportSize({width:667,height:375});
    await page.setViewportSize({width:390,height:844});
    const pick=panel.getByRole('button',{name:'Переместить точку'});
    await pick.tap();
    await expect.poll(()=>page.locator('#map').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width*.31,r.top+r.height*.46));
    })).toBe(true);
    await panel.getByRole('button',{name:'Отмена'}).tap();
    await expect(panel.locator('.premises-position')).toHaveText(previous);
    await pick.tap();
    await tapFreeMapPoint(page,.31,.46);
    await expect(panel.locator('.premises-position')).not.toHaveText(previous);
    await expect(page.locator('.premises-pin')).toHaveAttribute('aria-pressed','true');
  } finally {await page.close();}
});
