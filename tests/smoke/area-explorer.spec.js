import { test, expect } from '@playwright/test';

const coverage = (level, reason) => ({ level, reason });
const category = (key, label, count, density, median, level, reason) => ({
  key, label, count, per_1000: density, reference_per_1000: median, reference_areas: median === null ? 0 : 9,
  reliability: coverage(level, reason),
});
const city = {
  data_delivery: { version: 'a'.repeat(64), fetched_at: 1796047487, status: 'current' },
  categories: [
    category('cafe', 'Кофейня', 8, 0.6, 1.2, 'medium', 'Часть адресов не указана.'),
    category('grocery', 'Продуктовый магазин', 15, 1.1, 0.9, 'medium', 'Часть адресов не указана.'),
    category('fitness', 'Фитнес', 0, 0, 0.4, 'low', 'В OSM в круге поиска нет объектов этой категории.'),
    category('bakery', 'Пекарня', 4, null, null, null, 'Не удалось оценить полноту.'),
  ],
};

test('из района к сравнению категорий и к расчёту с обоими параметрами', async ({page, baseURL}) => {
  await page.setViewportSize({ width: 320, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/api/area-explorer?*', route => {
    const key = new URL(route.request().url()).searchParams.get('district');
    return route.fulfill({ json: {...city, district: { key, label: key === 'center' ? 'Центр' : 'Елецкий', radius_m: 1000, estimated_residents: 13000 }} });
  });
  const result = () => page.evaluate(async () => (await import('/static/js/state.js')).state.current);
  await page.goto('/');
  await page.locator('#hero-map-link').click();
  await expect(page.locator('#mobile-settings-dialog')).toBeVisible();
  await page.locator('#mobile-settings-close').click();
  await page.getByRole('link', {name:'Изучить район', exact:true}).last().click();
  const panel = page.locator('#area-explorer');
  await expect(panel).toBeVisible();
  const select = panel.locator('#explorer-district');
  await select.selectOption('center');
  await expect(panel.locator('#explorer-snapshot')).toContainText('Центр');
  await expect(panel.locator('.explorer-next')).toContainText('Кофейня');
  await expect(panel.locator('.explorer-next')).toContainText('Фитнес');
  const fitness = panel.locator('[data-category="fitness"]');
  await expect(fitness).toContainText('В OSM не отмечены точки');
  await fitness.locator('summary').click();
  await expect(fitness).toContainText('В OSM в круге поиска нет объектов');
  const bakery = panel.locator('[data-category="bakery"]');
  await expect(bakery).toContainText('Нет оценки');
  await expect(bakery).toContainText('Ориентир недоступен');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await panel.locator('[data-category="grocery"]').getByRole('button', {name:'Найти места'}).click();
  await expect.poll(async () => [(await result())?.district, (await result())?.business]).toEqual(['center','grocery']);
  await expect(page.locator('#map-title')).toBeFocused();
  await expect(page.locator('#district')).toHaveValue('center');
  await expect(page.locator('#business')).toHaveValue('grocery');
  await page.goBack();
  await expect(panel).toBeVisible();
  await expect(select).toHaveValue('center');
  await expect(panel.locator('#explorer-snapshot')).toContainText('Центр');
});

test('без полной выгрузки обзор сообщает об этом и предлагает повтор', async ({page, baseURL}) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/api/area-explorer?*', route => route.fulfill({ status:503, json:{message:'Полная городская выгрузка OSM недоступна.'} }));
  await page.goto('/#area-explorer', {waitUntil:'domcontentloaded'});
  await expect(page.locator('#explorer-status')).toContainText('Полная городская выгрузка OSM недоступна');
  await expect(page.locator('#area-explorer').getByRole('button', {name:'Повторить загрузку', exact:true})).toBeVisible();
  await expect(page.locator('#explorer-rows > li')).toHaveCount(0);
});

test('итоговый показатель по-прежнему включает связанный слой карты', async ({page, baseURL}) => {
  await page.setViewportSize({width:1440, height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  const residents = page.locator('[data-kpi="residents"]');
  const layer = residents.getByRole('button', {name:/Показать на карте/});
  await expect(layer).toBeEnabled();
  const number = await residents.locator('strong').innerText();
  await layer.click();
  await expect(page.locator('#map-card')).toHaveAttribute('data-kpi-focus','residents');
  await expect(residents.locator('strong')).toHaveText(number);
  await page.keyboard.press('Escape');
  await expect(page.locator('#map-card')).not.toHaveAttribute('data-kpi-focus','residents');
});
