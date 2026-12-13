import { requestDefaultCalculation } from './calculation-journey.js';
import {test,expect} from '@playwright/test';
test.use({viewport:{width:375,height:667},isMobile:true,hasTouch:true});
test('меню проходит промежуточные состояния и отменяет незавершённое открытие',async({page})=>{
 await page.goto('/');await requestDefaultCalculation(page);await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
 const panel=page.locator('#mobile-navigation'),toggle=page.locator('#nav-toggle');
 const {opening,interpolation}=await page.evaluate(async()=>{
  const panel=document.querySelector('#mobile-navigation');
  const opened=new Promise(resolve=>{
   const observer=new MutationObserver(()=>{
    if(panel.dataset.phase!=='open')return;
    observer.disconnect();
    // Sample the transition when it starts, even if the opening frame was delayed.
    const animations=panel.getAnimations();
    for(const animation of animations){animation.pause();animation.currentTime=120;}
    const opacity=+getComputedStyle(panel).opacity;
    for(const animation of animations)animation.play();
    resolve(opacity);
   });
   observer.observe(panel,{attributes:true,attributeFilter:['data-phase']});
  });
  document.querySelector('#nav-toggle').click();
  const style=getComputedStyle(panel);
  const opening={opacity:+style.opacity,y:new DOMMatrixReadOnly(style.transform).m42};
  return {opening,interpolation:await opened};
 });
 expect(opening.opacity).toBe(0);expect(opening.y).toBe(-8);
 expect(interpolation).toBeGreaterThan(0);expect(interpolation).toBeLessThan(1);
 await expect(panel).toHaveCSS('opacity','1');
 await page.keyboard.press('Escape');await expect(panel).not.toBeVisible();await expect(toggle).toBeFocused();
 await toggle.evaluate(el=>{el.click();el.click();el.click();});await expect(panel).toHaveCSS('opacity','1');
 await page.locator('#nav-close').tap();await expect(panel).not.toBeVisible();
 await toggle.evaluate(el=>{el.click();el.click();});await expect(panel).not.toBeVisible();await expect(page.locator('html')).toHaveAttribute('data-nav-open','false');
 await toggle.tap();await page.locator('#nav-menu a[href="#workspace"]').tap();await expect(panel).not.toBeVisible();await expect(page).toHaveURL(/#workspace$/);
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await toggle.tap();
 await panel.evaluate(el=>{for(const [type,key,y] of [['touchstart','touches',200],['touchend','changedTouches',100]]){const event=new Event(type);Object.defineProperty(event,key,{value:[{clientY:y}]});el.dispatchEvent(event);}});await expect(panel).not.toBeVisible();
 await page.emulateMedia({reducedMotion:'reduce'});await toggle.tap();await expect(panel).toHaveCSS('transform','none');
 await page.mouse.click(2,650);await expect(panel).not.toBeVisible();
});
