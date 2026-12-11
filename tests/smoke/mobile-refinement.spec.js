import { requestDefaultCalculation } from './calculation-journey.js';
import {test,expect} from '@playwright/test';

test.beforeEach(async({page,baseURL})=>{
 await page.route('**/*',route=>new URL(route.request().url()).origin===baseURL?route.continue():route.abort());
});

for(const [width,height] of [[375,667],[390,844],[768,1024]]){
 test.describe(`${width}×${height}`,()=>{
  test.use({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  test('источник открывается листом без потери позиции',async({page})=>{
   await page.goto('/');await requestDefaultCalculation(page);await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
   await expect(page.locator('.hero-city')).toHaveCount(0);
   if(width===375) {
    await page.evaluate(()=>scrollTo(0,0));
    await expect(page.locator('#hero-map-link')).toBeInViewport();
    await expect(page.locator('#hero-example-link')).toBeInViewport();
   }
   await page.locator('#hero-map-link').tap();
   if(width<=600){
    await expect(page.locator('#mobile-settings-dialog')).toBeVisible();
    await page.locator('#run').tap();
    await expect(page.locator('#map-title')).toBeFocused();
   }
   const layers=page.locator(width<=600?'.mobile-map-layers':'#map-title');
   await layers.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   const top=await layers.boundingBox(),header=await page.locator('#site-header').boundingBox();
   expect(top.y).toBeGreaterThanOrEqual(header.y+header.height);
   const chip=page.locator('#trust-summary');await chip.scrollIntoViewIfNeeded();
   expect(await chip.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
   if(width<=600)await expect(page.locator('#map-card .map-footer')).toHaveCSS('margin-bottom','0px');
   await chip.tap();const dialog=page.locator('#source-dialog');await expect(dialog).toBeVisible();
   await expect(dialog.locator('#data-quality')).toContainText('Дома');
   await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(chip).toBeFocused();
   await expect(page.locator('#data-details #data-quality')).toHaveCount(1);
  });
 });
}
