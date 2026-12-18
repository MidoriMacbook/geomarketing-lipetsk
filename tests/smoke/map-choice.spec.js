import {test, expect} from '@playwright/test';
import {requestDefaultCalculation, revealMapTools, tapMarkerOverlap} from './calculation-journey.js';

test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});

for(const target of ['основное','запасное','заведение','рядом']){
  test('Совпадающие метки: помещение и '+target,async({page,baseURL})=>{
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
    await page.goto('/');
    await requestDefaultCalculation(page);
    if(target==='запасное'){
      await page.locator('.recommendation-pin').first().waitFor();
      await page.locator('#mobile-settings-open').tap();
      await page.locator('#business').evaluate(field=>{
        field.value='fitness';
        field.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await page.locator('#run').click();
      await page.locator('.recommendation-pin.is-alternative').first().waitFor();
    }
    const own=page.locator('.premises-pin');
    const panel=page.locator('#premises');
    await page.locator('.recommendation-pin').first().waitFor();
    await revealMapTools(page);
    await page.locator('#premises-open').tap();
    const point=await page.evaluate(async target=>{
      const {state}=await import('/static/js/state.js');
      return target==='заведение'?state.current.competitors[0]:
        target==='запасное'?state.current.recommendations.find(r=>r.role==='alternative'):state.current.recommendations[0];
    },target);
    const neighbor = target==='заведение' ? page.locator('[data-competitor-id="node:123"]') :
      page.locator('#map .recommendation-pin').filter({hasText:String(point.rank)});
    if(target==='рядом') point.lat+=75/111000;
    await panel.locator('#premises-coordinates-toggle').tap();
    await panel.locator('#premises-coordinates').fill([point.lat,point.lng].join(', '));
    await panel.getByRole('button',{name:'Проверить координаты'}).tap();
    await panel.getByRole('button',{name:'Показать пин помещения'}).tap();
    await expect(own).toBeInViewport();
    if(target==='основное'){
      const zoom=page.locator('.leaflet-control-zoom-in');
      await expect(zoom).toHaveAccessibleName('Приблизить');
      const area=await zoom.boundingBox();
      expect(Math.min(area.width,area.height)).toBeGreaterThanOrEqual(44);
      for(let i=0;i<8 && await zoom.getAttribute('aria-disabled')!=='true';i++){
        await zoom.tap();
        await page.waitForTimeout(330);
      }
      await expect(zoom).toHaveAttribute('aria-disabled','true');
      // Масштаб меняется относительно центра карты, заново находим точку на максимуме.
      await panel.getByRole('button',{name:'Показать пин помещения'}).tap();
      await expect(own).toBeInViewport();
    }
    await tapMarkerOverlap(page,own,neighbor);
    const choice=page.getByRole('dialog',{name:'Что открыть на карте?'});
    await expect(choice).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(choice).toBeHidden();
    await tapMarkerOverlap(page,own,neighbor);
    const label=target==='заведение'?/Заведение.*node:123/:new RegExp((target==='запасное'?'Запасное':'Место')+' №\\s*'+point.rank);
    await choice.getByRole('button',{name:label}).tap();
    if(target==='заведение'){
      await expect(page.locator('.competitor-popup')).toBeVisible();
      await expect(page.locator('.competitor-popup')).toContainText('123');
    }
    else{
      await expect(page.locator('.map-inspection')).toHaveAttribute('data-rank', String(point.rank));
      await expect(page.locator('.recommendation-pin.is-selected')).toHaveText(String(point.rank));
      await expect(own).toHaveAttribute('aria-pressed','false');
      await tapMarkerOverlap(page,own,neighbor);
      await choice.getByRole('button',{name:'Моё помещение'}).tap();
      await expect(own).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('.recommendation-pin.is-selected')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}
