import { requestDefaultCalculation } from './calculation-journey.js';
import {test,expect} from '@playwright/test';
test.setTimeout(60000); // Несколько полных загрузок с локальными шрифтами в одной проверке ширин.

test.beforeEach(async({page,baseURL})=>{
 await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
});

test('название помещается, а точка отделена от букв',async({page})=>{
 for(const width of [320,375,601,768,900,1280,1440,1920]){
  await page.setViewportSize({width,height:1000});await page.goto('/');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1100);
  await expect(page.locator('#page-title em')).toHaveCSS('font-style','italic');
  await expect(page.locator('#page-title em')).toHaveCSS('color','rgb(143, 74, 83)');
  const title=await page.locator('#page-title em').boundingBox();
  const pin=await page.locator('.atlas-place-pin').boundingBox();
  if(width>600)expect(pin.y).toBeGreaterThanOrEqual(title.y+title.height);
  if(width<=600){
   const geo=await page.locator('#page-title .hero-title-word').first().boundingBox();
   const action=await page.locator('#hero-map-link').boundingBox();
   const description=await page.locator('#hero-description').boundingBox();
   const right=await page.locator('#page-title .hero-title-word').first().evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    return range.getBoundingClientRect().right;
   });
   expect(pin.x).toBeGreaterThan(right+8);
   expect(pin.y+pin.height).toBeLessThan(title.y);
   expect(title.y).toBeGreaterThan(geo.y);
   expect(description.y).toBeLessThan(action.y);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});

test('показатели сразу равны значениям расчёта при включённом движении',async({page})=>{
 const request=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/calculate');
 await page.goto('/');
 await requestDefaultCalculation(page);
 const data=await (await request).json();
 await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
 const residents=page.locator('#kpi-residents');
 const format=value=>Math.round(value).toLocaleString('ru-RU');
 await expect(residents).toHaveText(`≈ ${format(data.stats.residents)}`);
 const cards=page.getByTestId('recommendation-card');
 await expect(cards.locator('.place-metrics>div:first-child strong')).toHaveText(
  data.recommendations.map(place=>`≈ ${format(place.residents_in_radius)}`));
 await expect(cards.locator('.place-metrics>div:last-child strong')).toHaveText(
  data.recommendations.map(place=>format(place.competitors_in_radius)));
 await expect(cards.locator('.score')).toHaveText(data.recommendations.map(place=>`${Math.round(place.score*100)} из 100`));
 await expect(page.locator('.counter-visual')).toHaveCount(0);
});

test('смещение подсветки на обложке не расширяет страницу при смене ширины',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');
 await page.locator('#hero-motion-root[data-hero-ready]').waitFor({state:'attached'});
 const light=page.locator('.hero-pointer-light');
 await page.mouse.move(1320,330);
 await expect(light).toHaveAttribute('style',/translate\(/);
 for(const [width,height] of [[390,844],[844,390],[390,844],[320,568]]){
  await page.setViewportSize({width,height});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  if(width<=600)await expect(light).toBeHidden();
 }
});

test('схема и действие доступны с отключённым движением',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const width of [375,768,1440]){
  await page.setViewportSize({width,height:1000});await page.goto('/');
  await expect(page.locator('#hero-map-link')).toBeVisible();
  await expect(page.locator('.atlas-place-pin')).toBeVisible();
  await expect(page.locator('.hero-route-mask')).toHaveCSS('animation-name','none');
  await expect(page.locator('#hero a[href="#area-explorer"]')).toBeVisible();
  await expect(page.locator('#hero-map-link')).toHaveAttribute('href','#settings');
  await expect(page.locator('.hero-steps article')).toHaveCount(0);
 }
});

test('заголовок копируется без разрыва названия и выделение не касается соседних строк',async({page})=>{
 for(const width of [375,768,1440,1920]){
  await page.setViewportSize({width,height:1000});await page.goto('/');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1100);
  const result=await page.locator('#page-title').evaluate(h=>{
   const range=document.createRange();range.setStartBefore(h.firstElementChild);range.setEndAfter(h.querySelector('em'));
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
   const rects=[...range.getClientRects()],top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
   return {text:selection.toString(),topGap:top-document.querySelector('.hero-copy>.eyebrow').getBoundingClientRect().bottom,bottomGap:document.querySelector('#hero-description').getBoundingClientRect().top-bottom,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  expect(result.text).toBe('ГеоМаркетинг');expect(result.topGap).toBeGreaterThan(5);expect(result.bottomGap).toBeGreaterThan(5);expect(result.overflow).toBe(false);
 }
});
