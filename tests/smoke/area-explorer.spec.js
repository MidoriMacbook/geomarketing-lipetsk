import { requestDefaultCalculation } from './calculation-journey.js';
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
    category('pharmacy', 'Аптека', null, null, null, null, 'Сведения об отметках недоступны.'),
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
  const comparison = panel.locator('.explorer-next-item').filter({ hasText: 'Кофейня' });
  await expect(comparison.getByText('На 1 000 жителей здесь отмечено меньше заведений этой категории, чем обычно в других районах проекта.', {exact:true})).toBeVisible();
  await expect(comparison).toContainText('0,6');
  await expect(comparison).toContainText('1,2');
  await expect(comparison).toContainText('Обычно в других районах проекта');
  const uncertain = panel.locator('.explorer-next-item').filter({ hasText: 'Фитнес' });
  await expect(uncertain).toContainText('В OpenStreetMap нет отметок этой категории');
  const verify = uncertain.getByText('Как проверить заведения', {exact:true});
  await expect.poll(() => verify.evaluate(summary => {
    const icon = summary.querySelector('.ui-icon');
    if (!icon) return 0;
    const label = document.createRange();
    label.selectNodeContents(summary.firstChild);
    return icon.getBoundingClientRect().left - label.getBoundingClientRect().right;
  })).toBeGreaterThanOrEqual(6);
  await verify.click();
  await expect(uncertain.locator('details')).toHaveAttribute('open', '');
  await expect(uncertain).toContainText('могли остаться без отметок');
  await verify.click();
  const fitness = panel.locator('#explorer-rows [data-category="fitness"]');
  await expect(fitness).toContainText('В OpenStreetMap нет отметок этой категории');
  await fitness.locator('.explorer-reliability > summary').click();
  await expect(fitness).toContainText('В OpenStreetMap в круге поиска нет объектов');
  await expect(fitness.getByText('Как проверить заведения',{exact:true})).toBeVisible();
  const unavailable = panel.locator('#explorer-rows [data-category="pharmacy"]');
  await expect(unavailable).toContainText('Данные об отметках в круге недоступны');
  await expect(unavailable.locator('.explorer-count')).not.toContainText('0');
  await expect(panel.locator('#explorer-rows [data-category="grocery"]')).toContainText('Отметок OpenStreetMap в круге: 15');
  const bakery = panel.locator('[data-category="bakery"]');
  await expect(bakery).toContainText('Нет оценки');
  await expect(bakery).toContainText('Ориентир недоступен');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await comparison.getByRole('button', {name:/Найти места/}).click();
  await expect.poll(async () => [(await result())?.district, (await result())?.business]).toEqual(['center','cafe']);
  await expect(page.locator('#map-title')).toBeFocused();
  await page.goBack();
  await expect(panel).toBeVisible();
  await uncertain.getByRole('button', {name:/Найти места/}).click();
  await expect.poll(async () => [(await result())?.district, (await result())?.business]).toEqual(['center','fitness']);
  await page.goBack();
  await expect(panel).toBeVisible();
  await panel.locator('#explorer-rows [data-category="grocery"]').getByRole('button', {name:'Найти места'}).click();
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
  await requestDefaultCalculation(page);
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
