import { requestDefaultCalculation } from './calculation-journey.js';
import {test,expect} from '@playwright/test';

test.use({ viewport:{width:375,height:667},isMobile:true,hasTouch:true,reducedMotion:'reduce' });

for(const [width,height] of [[320,568],[375,667],[390,844]]){
 test(`обложка, выбор района, карта и сохранение · ${width} px`,async({page,baseURL})=>{
  await page.setViewportSize({width,height});
  await page.route('**/*',route=>new URL(route.request().url()).origin===baseURL?route.continue():route.abort());
  await page.goto('/');
  await expect(page.locator('#catalog-status')).toBeHidden();
  await page.locator('#hero-map-link').tap();
  const settings=page.locator('#mobile-settings-dialog');
  await expect(settings).toBeVisible();
  await settings.locator('#district-trigger').tap();
  await page.getByRole('option',{name:'мкр. Елецкий',exact:true}).tap();
  await settings.locator('#business-trigger').tap();
  await page.getByRole('option',{name:'Аптека',exact:true}).tap();
  await settings.locator('#run').tap();
  await expect(settings).toBeHidden();
  await expect(page.locator('#map-title')).toBeFocused();
  await expect(page.locator('#mobile-settings-selection')).toHaveText('Елецкий · Аптека');
  const sheet=page.locator('#recommendations');
  await expect(sheet).toHaveAttribute('data-sheet-active','true');
  await expect(sheet.locator('.sheet-place')).toHaveCount(3);
  expect(await sheet.locator('.sheet-rail').evaluate(rail=>
    rail.scrollWidth<=rail.clientWidth&&[...rail.querySelectorAll('button')].every(button=>{
      const {width,height}=button.getBoundingClientRect();
      return width>=44&&height>=44;
    }))).toBe(true);
  await sheet.locator('.sheet-place').first().tap();
  await page.locator('#map .recommendation-pin.is-selected').tap();
  const popup=page.locator('.map-inspection');
  await expect(popup).toBeVisible();
  await popup.getByRole('button',{name:'Сохранить',exact:true}).tap();
  await expect(popup.getByRole('status')).toHaveText('Место сохранено');
  await expect(popup.getByRole('link',{name:'Открыть сохранённые'})).toBeInViewport();
  await popup.getByRole('button',{name:'Закрыть выноску'}).tap();
  await expect(popup).toHaveCount(0);
  await expect(page.locator('#scenario-save')).toBeEnabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 });
}

test('три места сравниваются с возвратом к выбранному пину', async({page,baseURL})=>{
 await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await page.goto('/');
 await expect(page.locator('#catalog-status')).toBeHidden();
 await page.locator('#hero-map-link').tap();
 await expect(page.locator('#mobile-settings-dialog')).toBeVisible();
 await page.locator('#run').tap();
 await expect(page.locator('#map-title')).toBeFocused();
 const layers=page.locator('.mobile-map-layers');
 await layers.locator(':scope > summary').tap();
 await layers.getByText('Дополнительные слои',{exact:true}).tap();
 await expect(layers.getByRole('button',{name:/Где сосредоточены жители/})).toBeVisible();
 await layers.locator(':scope > summary').tap();
 await page.locator('#map').evaluate(el=>scrollTo({top:scrollY+el.getBoundingClientRect().top-135,behavior:'instant'}));
 const sheet=page.locator('#recommendations');
 await expect(sheet).toHaveAttribute('data-sheet-active','true');
 for(const place of await page.locator('.sheet-place').all()){
  const box=await place.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(375);
  expect(box.y+box.height).toBeLessThanOrEqual(667);
 }
 const pin=page.locator('.recommendation-pin').nth(1);
 await pin.tap();
 const popup=page.locator('.map-inspection');
 await expect(popup).toContainText('Место 2');
 await expect(popup).toContainText(/отмечен|нет отметок|Отметок в радиусе/);
 await expect.poll(()=>page.evaluate(()=>{
  const popup=document.querySelector('.map-inspection').getBoundingClientRect();
  const zoom=document.querySelector('.leaflet-control-zoom').getBoundingClientRect();
  const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  return [...document.querySelectorAll('.recommendation-pin')].every(el=>{
   const pin=el.getBoundingClientRect();
   return !overlaps(pin,popup)&&!overlaps(pin,zoom);
  });
 })).toBe(true);
 await popup.getByRole('button',{name:'О месте'}).tap();
 await expect(sheet).toHaveAttribute('data-snap','expanded');
 const cards=page.getByTestId('recommendation-card');
 for(const card of [cards.nth(2), cards.nth(0), cards.nth(1)]){
  const disclosure=card.locator('.mobile-rec-toggle');
  if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.tap();
  await card.getByTestId('save-place').tap();
 }
 const rank=await page.locator('.recommendation-pin.is-selected').innerText();
 await page.locator('#comparison-guide-open').tap();
 await expect(sheet).toHaveAttribute('data-snap','peek');
 for(const checkbox of await page.getByTestId('compare-place').all())await checkbox.check();
 await page.locator('#saved-compare').tap();
 await expect(page.locator('#comparison-title')).toBeFocused();
 await expect(sheet).toHaveAttribute('data-sheet-active','false');
 const table=page.locator('#comparison .table-scroll');
 await expect(table.locator('thead th')).toHaveCount(4);
 await expect(table.locator('tbody tr')).toHaveCount(4);
 const metrics=await table.evaluate(el=>{
  const boundary=el.getBoundingClientRect(),first=el.querySelector('tbody th'),second=first.nextElementSibling;
  const initial=second.getBoundingClientRect().right<=boundary.right;
  el.scrollLeft=el.scrollWidth;
  return {initial,last:el.querySelector('td:last-child').getBoundingClientRect().right<=boundary.right+2,
   sticky:Math.abs(first.getBoundingClientRect().left-boundary.left)<=2,overflow:document.documentElement.scrollWidth-innerWidth};
 });
 expect(metrics).toEqual({initial:true,last:true,sticky:true,overflow:0});
 expect(await table.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.locator('#compare-coverage').tap();
 await expect(page.locator('.coverage-pair')).toHaveCount(3);
 for(const label of ['Сравнить варианты 3 и 1','Сравнить варианты 3 и 2','Сравнить варианты 1 и 2']){
  await page.getByRole('button',{name:label,exact:true}).tap();
  await expect(page.locator('.map-overlap')).toBeVisible();
  await page.getByRole('button',{name:'Закрыть сравнение на карте'}).tap();
 }
 await page.locator('#comparison-map-link').tap();
 await expect(page.locator('#map-title')).toBeFocused();
 await expect(page.locator('.recommendation-pin.is-selected')).toHaveText(rank);
});

test('ошибка расчёта на телефоне оставляет действие для повтора', async({page,baseURL})=>{
 await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 let fail=false,release;
 const barrier=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/calculate?**',async route=>{
  if(!fail)return route.continue();
  await barrier;
  return route.fulfill({status:503,json:{}});
 });
 await page.goto('/');
 await requestDefaultCalculation(page);
 await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
 await page.locator('#mobile-settings-open').tap();
 fail=true;
 await page.locator('#run').tap();
 await expect(page.locator('html')).toHaveAttribute('data-analysis-state','refreshing');
 await expect(page.locator('#run')).toBeDisabled();
 release();
 await expect(page.locator('#error')).toContainText('повторить расчёт');
 await expect(page.locator('#error')).not.toContainText('503');
 await expect(page.locator('#run')).toBeEnabled();
 await expect(page.locator('#mobile-settings-dialog')).toBeVisible();
});
