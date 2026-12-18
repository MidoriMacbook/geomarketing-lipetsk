import { test, expect } from '@playwright/test';
import { requestDefaultCalculation } from './calculation-journey.js';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

test('До явного действия есть датированный пример и нет запроса расчёта', async ({ page }) => {
  const calls = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/calculate') calls.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('#run')).toBeEnabled();
  await expect(page.locator('.analysis-context-row')).toBeHidden();
  await expect(page.locator('.hero-example time')).toHaveAttribute('datetime','2026-12-10');
  await expect(page.locator('#hero-map-link')).toHaveAttribute('href','#settings');
  expect(calls).toHaveLength(0);

  await page.getByRole('link', { name:'Обновить пример' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  expect(calls).toHaveLength(1);
  const request = new URL(calls[0]);
  expect(request.searchParams.get('district')).toBe('eleytsky');
  expect(request.searchParams.get('type')).toBe('cafe');
  await expect(page.locator('.analysis-context-row')).toBeVisible();
  await expect(page.locator('#hero-map-link')).toHaveAttribute('href','#settings');
  await expect(page.locator('#trust-summary')).not.toHaveText(/10\.12\.2026/);
});

test('HTTP 503 сохраняет район, категорию, дату и пин прошлого расчёта, повтор загружает новые параметры', async ({ page }) => {
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  const summary = page.locator('#analysis-context'), source = page.locator('#trust-summary');
  const initial = { summary:await summary.innerText(), source:await source.innerText() };
  const id = () => page.evaluate(async () => (await import('/static/js/state.js')).state.current?.analysis_id);
  const oldId = await id();
  let requests = 0;
  await page.route('**/api/calculate?*', route => {
    if (!route.request().url().includes('district=center')) return route.continue();
    if (++requests === 1) return route.fulfill({ status:503, json:{message:'Данные недоступны. Повторите расчёт.'} });
    return route.continue();
  });
  await page.locator('#district').selectOption('center', { force:true });
  await expect(summary).toContainText(initial.summary);
  expect(requests).toBe(0);
  await page.locator('#run').click();
  await expect(page.locator('#retry-analysis')).toBeVisible();
  await expect(summary).toContainText(initial.summary);
  await expect(source).toHaveText(initial.source);
  expect(await id()).toBe(oldId);
  await page.locator('#retry-analysis').click();
  await expect(summary).toContainText('Центр');
  expect(await id()).not.toBe(oldId);
  expect(requests).toBe(2);
});

test('Устаревшая дата и сводка для сверки видны в общих сведениях о данных', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{
    value:{writeText:()=>Promise.reject(new Error('Clipboard unavailable'))}
  }));
  await page.route('**/api/calculate?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.data_delivery = { mode:'daily', status:'current', version:'review-test-snapshot',
      fetched_at:Date.now()/1000-3*86400, checked_at:Date.now()/1000, interval_hours:24 };
    await route.fulfill({response,json:data});
  });
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('#result-data-age')).toContainText('больше двух суток');
  await page.locator('#result-data-open').click();
  const dialog = page.locator('#source-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link',{name:'ODbL 1.0'})).toBeVisible();
  await dialog.getByText('Обновление и сверка',{exact:true}).click();
  await dialog.getByText('Сведения для сверки',{exact:true}).click();
  await dialog.getByRole('button',{name:'Скопировать сведения для сверки'}).click();
  await expect(dialog.getByRole('textbox',{name:'Сведения для сверки'})).toHaveValue(/Район: .*Елецкий[\s\S]+Категория: Кофейня[\s\S]+Координаты: 52\.[\s\S]+Версия данных: review-test-snapshot/);
  await dialog.getByRole('button',{name:'Закрыть сведения о данных'}).click();
  await expect(page.locator('#result-data-open')).toBeFocused();
  await expect(page.locator('#nav-saved-count')).toBeHidden();
});

test('Обычное место можно открыть на карте после перезагрузки без повторного расчёта', async ({ page }) => {
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await page.getByTestId('save-place').first().click();
  await expect(page.getByTestId('saved-card')).toHaveCount(1);

  const calls = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/calculate') calls.push(request.url());
  });
  await page.reload();
  const saved = page.getByTestId('saved-card');
  await expect(saved).toContainText('Место 1');
  await saved.getByTestId('saved-place-open').click();
  const map = page.locator('#map');
  await expect(map.getByRole('region',{name:'Сохранённое место'})).toBeVisible();
  await expect(map.locator('[data-saved-place-id] .recommendation-pin')).toHaveText('1');

  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await page.locator('#nav-toggle').click();
  await page.locator('#nav-menu a[href="#saved-section"]').click();
  await saved.getByTestId('saved-place-open').click();
  await expect(map.getByRole('region',{name:'Сохранённое место'})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    const top=rect('map-card').top,header=rect('site-header').bottom;
    return top>=header && top<=header+12 && rect('hero-example-link').bottom<=header;
  })).toBe(true);
  expect(calls).toHaveLength(0);
});

test.describe('Карта и страница на телефоне', () => {
  test.use({ viewport:{width:390,height:667}, isMobile:true, hasTouch:true, reducedMotion:'reduce' });

  test('Вертикальный свайп не меняет точку, рабочий режим оставляет зум и перемещение', async ({ page, browserName }) => {
    await page.goto('/');
    await requestDefaultCalculation(page);
    const map = page.locator('#map'), move = map.getByRole('button',{name:'Двигать карту'});
    await expect(map).toHaveClass(/map-page-scroll/);
    await expect(move).toHaveAttribute('aria-pressed','false');
    await expect(map.locator('.leaflet-control-zoom-in')).toBeVisible();
    if (browserName === 'chromium') {
      await map.evaluate(el => scrollBy({top:el.getBoundingClientRect().top-135,behavior:'instant'}));
      const origin = await map.boundingBox();
      const session = await page.context().newCDPSession(page);
      const before = await page.evaluate(()=>scrollY);
      const point = delta => ({x:origin.x+origin.width*.58,y:origin.y+140-delta});
      const dispatch = (type,touchPoints) => session.send('Input.dispatchTouchEvent',{type,touchPoints});
      await dispatch('touchStart',[point(0)]);
      for (let dy=12;dy<=96;dy+=12) await dispatch('touchMove',[point(dy)]);
      await dispatch('touchEnd',[]);
      await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(before);
      await expect(map.locator('.map-probe-target')).toHaveCount(0);
      await expect(map.locator('.recommendation-pin.is-selected')).toHaveText('1');
    }
    await move.click();
    await expect(map).not.toHaveClass(/map-page-scroll/);
    await expect(map.getByRole('button',{name:'Готово'})).toHaveAttribute('aria-pressed','true');
    await expect(map.locator('.leaflet-control-zoom-in')).toBeInViewport();
    await map.getByRole('button',{name:'Готово'}).click();
    await expect(map).toHaveClass(/map-page-scroll/);
  });
});

test('Название выводится текстом, обновляется после перезагрузки и не меняет точку', async ({page}) => {
  await page.goto('/');
  await requestDefaultCalculation(page);
  await page.getByTestId('save-place').first().click();
  const saved = page.getByTestId('saved-card');
  const expand = saved.locator('.saved-metadata > summary');
  await expand.click();
  const text = '<b>У парка</b> & «А»';
  const link = saved.locator('.external-point');
  const url = await link.getAttribute('href');
  expect(url).toMatch(/^https:\/\/www\.openstreetmap\.org\/\?mlat=52\./);
  await saved.getByRole('button',{name:/Изменить название/}).click();
  await saved.getByLabel('Название для себя').fill(text);
  await saved.getByRole('button',{name:'Сохранить название'}).click();
  await expect(saved.locator('h3')).toContainText(text);
  await page.reload();
  await expect(saved.locator('h3')).toContainText(text);
  await expect(saved.locator('h3 b')).toHaveCount(0);
  await expand.click();
  await expect(link).toHaveAttribute('href',url);
  await saved.getByRole('button',{name:/Изменить название/}).click();
  await saved.getByLabel('Название для себя').fill('');
  await saved.getByRole('button',{name:'Сохранить название'}).click();
  await expect(saved.locator('h3')).not.toContainText(text);
});

test.describe('Прямой вход с обложки', () => {
  test.use({viewport:{width:375,height:667},isMobile:true,hasTouch:true});
  test('Помещение открывает параметры, затем выбор точки. Отмена сбрасывает намерение', async ({page}) => {
    await page.goto('/');
    const hero=page.locator('#hero-premises');
    await hero.tap();
    await expect(page.locator('#mobile-settings-dialog')).toBeVisible();
    await page.locator('#mobile-settings-close').tap();
    await expect(page.locator('#mobile-settings-dialog')).toBeHidden();
    await expect(hero).not.toHaveAttribute('data-awaiting-calculation','true');
    await hero.tap();
    await page.locator('#run').tap();
    await expect(page.locator('#premises-pick')).toBeInViewport();
    await expect(page.locator('#premises-coordinates-toggle')).toBeVisible();
  });
});

test('Печать одной записи не возвращает снятую со сравнения точку', async ({page}) => {
  await page.goto('/');
  await requestDefaultCalculation(page);
  for(const idx of [0,1]) await page.getByTestId('save-place').nth(idx).click();
  const checks=page.getByTestId('compare-place');
  await checks.first().check();
  await checks.last().check();
  const print=()=>page.evaluate(async()=>{
    window.print=()=>{};
    (await import('/static/js/report.js')).printReport();
  });
  const report=page.locator('#print-report-content');
  await print();
  await expect(report.locator('table.comparison-transposed')).toHaveCount(1);
  await checks.last().uncheck();
  await print();
  await expect(report.locator('table.comparison-transposed')).toHaveCount(0);
  await expect(report).toContainText('Сохранённое место');
  await expect(report.locator('.report-place')).toHaveCount(1);
});

test('Имя и меню последней записи доступны с клавиатуры, удаление требует подтверждения', async ({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  for (const n of [0,1]) await page.getByTestId('save-place').nth(n).click();
  const saved=page.getByTestId('saved-card').last();
  const edit=saved.getByRole('button',{name:/Изменить название/});
  await edit.press('Enter');
  const input=saved.getByLabel('Название для себя');
  await input.fill('Не сохранять');
  await input.press('Escape');
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(input).toHaveValue('');
  const text='=Точка у парка '+ 'Я'.repeat(43);
  await input.fill(text);
  await input.press('Enter');
  await expect(edit).toBeFocused();
  await page.locator('#saved-compare').click();
  await expect(page.locator('#comparison thead')).toContainText(text);
  const csv=page.waitForEvent('download');
  await page.locator('#export-csv').click();
  const { readFile }=await import('node:fs/promises');
  expect(await readFile(await (await csv).path(),'utf8')).toContain("'"+text);
  await page.evaluate(()=>{window.print=()=>{};});
  await page.locator('#comparison-print').evaluate(el=>el.closest('details').open=true);
  await page.locator('#comparison-print').click();
  await expect(page.locator('#print-report-content')).toContainText(text);
  const toggle=saved.getByRole('button',{name:/Ещё.*места/});
  await toggle.press('Enter');
  const remove=saved.getByRole('button',{name:/Удалить место/});
  await expect(remove).toBeFocused();
  await remove.press('Escape');
  await expect(toggle).toBeFocused();
  for(const accept of [false,true]){
    await toggle.click();
    page.once('dialog',dialog=>accept?dialog.accept():dialog.dismiss());
    await remove.click();
    await expect(page.getByTestId('saved-card')).toHaveCount(accept?1:2);
  }
});

test('Сравнение из старого расчёта не сохраняет и не печатает новый',async ({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  for(const idx of [0,1]) await page.getByTestId('save-place').nth(idx).click();
  await page.locator('#saved-compare').click();
  const save=page.locator('#comparison-research-button');
  await expect(save).toBeEnabled();
  await page.locator('#business').evaluate(el=>{
    el.value='pharmacy';
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await page.locator('#run').click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await expect(page.locator('#scenario-save')).toBeEnabled();
  await page.locator('#comparison-print').evaluate(el=>el.closest('details').open=true);
  await expect(save).toBeDisabled();
  await page.evaluate(()=>{window.print=()=>{};});
  await page.locator('#comparison-print').click();
  const report=page.locator('#print-report-content');
  await expect(report).toContainText('Сравнение сохранённых мест');
  await expect(report).not.toContainText('Аптека');
  await expect(report.locator('.report-place')).toHaveCount(2);
});

test('Два помещения имеют разные подписи и сохраняют контекст расчёта в CSV и печати',async ({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  await page.getByTestId('save-place').first().waitFor();
  await page.evaluate(async()=>{
    const {state}=await import('/static/js/state.js');
    const {savePlace}=await import('/static/js/saved-places.js');
    const [a,b,c]=state.current.recommendations;
    state.current.network_competition={eligible:true,weight:0.5};
    state.current.correction_context={counts:{added:1,removed:0}};
    for(const point of [a,b]){
      await savePlace({...point,rank:0,origin:'manual',premises:{
        partial_residents:point===a,added:1,removed:0
      }});
    }
    await savePlace(c);
    window.print=()=>{};
  });
  const checks=page.getByTestId('compare-place');
  for(const check of await checks.all()) await check.check();
  const heading=page.locator('#comparison-differences h4').first();
  await expect(heading).not.toContainText('ваше помещение отличается от помещения');
  await page.locator('#compare-coverage').click();
  const pairs=page.locator('.coverage-pair');
  await expect(pairs).toHaveCount(3);
  expect(new Set(await pairs.allTextContents()).size).toBe(3);
  await page.locator('#comparison-print').evaluate(el=>el.closest('details').open=true);
  await page.locator('#comparison-print').click();
  const report=page.locator('#print-report-content');
  await expect(report).toContainText('Часть радиуса');
  await expect(report).toContainText('Примерный балл по сетке');
  await expect(report).toContainText('Вес сетей: 0,5');
  if (!await pairs.first().isVisible()) await page.locator('#compare-coverage').click();
  await pairs.first().click();
  await expect(page.locator('.coverage-location')).toHaveText(['А','Б']);
  const pending=page.waitForEvent('download');
  await page.locator('#export-csv').click();
  const {readFile}=await import('node:fs/promises');
  const csv=await readFile(await (await pending).path(),'utf8');
  expect(csv).toContain('"Есть";"0.5";"Частичный";"Приблизительный по сетке"');
});

test('Близкие помещения с одинаковым названием различимы после перезагрузки',async({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  await page.getByTestId('save-place').first().waitFor();
  await page.evaluate(async()=>{
    const {state}=await import('/static/js/state.js');
    const {savePlace}=await import('/static/js/saved-places.js');
    const {STORAGE_KEY}=await import('/static/js/ui.js');
    for(const lat of [52.5961001,52.5961002]){
      await savePlace({...state.current.recommendations[0],lat,lng:39.48729,rank:0,origin:'manual',
        premises:{partial_residents:false,added:0,removed:1},competitors_in_radius:0});
    }
    const items=JSON.parse(localStorage.getItem(STORAGE_KEY));
    for(const item of items){item.custom_name='У парка';item.adjusted=true;delete item.recommendation.house_coverage;}
    delete items[1].recommendation.premises;
    localStorage.setItem(STORAGE_KEY,JSON.stringify(items));
  });
  await page.reload();
  for(const id of ['compare-place','saved-place-open']){
    const labels=await page.getByTestId(id).evaluateAll(els=>els.map(e=>e.getAttribute('aria-label')));
    expect(new Set(labels).size).toBe(2);
  }
  for(const el of await page.getByTestId('compare-place').all())await el.check();
  await expect(page.locator('#comparison-differences')).toContainText('неизвестен');
  await expect(page.locator('#comparison-differences')).not.toContainText(/жител.*(больше|меньше)/);
  await page.evaluate(()=>{window.print=()=>{};});
  await page.locator('#comparison-print').evaluate(el=>el.closest('details').open=true);
  await page.locator('#comparison-print').click();
  for(const coord of ['52.5961001','52.5961002']){
    await expect(page.locator('#comparison thead')).toContainText(coord);
    await expect(page.locator('#print-report-content')).toContainText(coord);
  }
  await page.getByTestId('saved-place-open').first().click();
  await expect(page.locator('#premises')).not.toContainText('В OSM не отмечены конкуренты');
});

test('Оба CSV сохраняют вес, пропуски, источник и многострочное название',async ({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  await page.getByTestId('save-place').first().waitFor();
  const {readFile}=await import('node:fs/promises');
  for(const type of ['places','scenarios']){
    const download=page.waitForEvent('download');
    await page.evaluate(async type=>{
      const {state}=await import('/static/js/state.js');
      const {savePlace}=await import('/static/js/saved-places.js');
      const {exportCSV}=await import('/static/js/report.js');
      const {exportScenariosCSV}=await import('/static/js/scenario-report.js');
      const name='У "сквера";\nпроверка';
      const weights=[1,0.5,0,undefined];
      if(type==='places'){
        await savePlace(state.current.recommendations[0]);
        const original=state.saved[0];
        state.saved=weights.map(network_weight=>({...original,custom_name:name,network_weight,
          adjusted:true, data_date:'2026-12-14',source:'osm'}));
        exportCSV();
      }else{
        exportScenariosCSV(weights.map(weight=>({
          name,view:{threshold:90,selected_rank:1},selection:{area_radius_m:1000},
          analysis:{...state.current,network_competition:{weight},correction_context:{counts:{added:1,removed:0}}}
        })));
      }
    },type);
    const csv=await readFile(await (await download).path(),'utf8');
    expect(csv).toContain('"У ""сквера"";\nпроверка"');
    for(const weight of ['1','0.5','0','Нет сведений']){
      expect(csv).toContain(type==='places' ? '"Есть";"'+weight+'";' :
        '"'+weight+'";"Поправки: добавлено вручную: 1, убрано: 0."');
    }
    if(type==='places')expect(csv).toContain('"2026-12-14"');
  }
});
