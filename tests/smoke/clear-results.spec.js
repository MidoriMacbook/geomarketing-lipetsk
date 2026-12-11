import { requestDefaultCalculation, openResultAction } from './calculation-journey.js';
import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test.use({viewport:{width:375,height:667},isMobile:true,hasTouch:true,reducedMotion:'reduce'});

test.beforeEach(async({page,baseURL})=>{
  await page.route('**/*',route=>new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
});

test('место можно открыть сразу после записи и найти после перезагрузки',async({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await page.getByTestId('recommendation-marker').first().tap();
  const popover=page.locator('.map-inspection');
  await popover.getByRole('button',{name:'Сохранить',exact:true}).tap();
  const feedback=popover.getByRole('status');
  const openSaved=popover.getByRole('link',{name:'Открыть сохранённые'});
  await expect(feedback).toHaveText('Место сохранено');
  await expect.poll(()=>popover.evaluate(root=>{
    const clip=root.getBoundingClientRect(), group=root.querySelector('.place-save-feedback').getBoundingClientRect();
    return group.top>=clip.top-1 && group.bottom<=clip.bottom+1;
  })).toBe(true);
  await openSaved.tap();
  const saved=page.getByTestId('saved-card').first();
  await expect(saved.locator('h3')).toBeFocused();
  const title=await saved.locator('h3').innerText();
  await expect(page.locator('#saved-count')).toHaveText('1 / 12');
  await page.reload();
  await expect(saved.locator('h3')).toHaveText(title);
  await expect(saved).toBeVisible();
  const exportButton=page.locator('#export-csv');
  await expect(exportButton).toHaveAccessibleDescription(/Скачайте CSV, чтобы сохранить копию списка/);
  const event=page.waitForEvent('download');
  await exportButton.tap();
  const download=await event;
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  expect(await download.failure()).toBeNull();
  const csv=await readFile(await download.path(),'utf8');
  expect(csv).toContain('Широта');
  expect(csv).toContain(title.split(' · ')[0]);
});

test('неудачная запись показывает ошибку без подтверждения',async({page})=>{
  await page.addInitScript(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='geomarketing.saved.v1')throw new DOMException('Write blocked','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await page.getByTestId('recommendation-marker').first().tap();
  const popover=page.locator('.map-inspection');
  await popover.getByRole('button',{name:'Сохранить',exact:true}).tap();
  await expect(popover.getByRole('status')).toContainText('Изменения не сохранены');
  await expect(popover.getByRole('link',{name:'Открыть сохранённые'})).toBeHidden();
  await expect(page.locator('#nav-saved-count')).toHaveText('0');
});

test('настройки карты раскрывают параметры и порог, центры вынесены в дополнительные слои',async({page})=>{
  await page.goto('/');
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await page.locator('#hero-map-link').tap();
  const settings=page.locator('#mobile-settings-dialog');
  await expect(settings.locator('#business-parameters')).toBeHidden();
  await settings.getByText('Настройки карты',{exact:true}).tap();
  await expect(settings.locator('#business-parameters')).toBeVisible();
  const threshold=settings.locator('#thr');
  await expect(threshold).toHaveAccessibleName('Показывать зоны с баллом от');
  await expect(settings.locator('label[for=thr]')).toHaveText('Показывать зоны с баллом от 90');
  await expect(threshold).toHaveValue('90');
  await expect(threshold).toBeVisible();
  const places=()=>page.evaluate(async()=> {
    const {state}=await import('/static/js/state.js');
    return state.current.recommendations.map(({rank,role,lat,lng,score})=>({rank,role,lat,lng,score}));
  });
  const expected=await places();
  const zoneCount=value=>threshold.evaluate(async (input,thresholdValue)=>{
    const original=L.rectangle;
    let count=0;
    L.rectangle=(...args)=>{count++;return original(...args);};
    try {
      input.value=thresholdValue;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(requestAnimationFrame);
      return count;
    } finally {L.rectangle=original;}
  },value);
  expect(await zoneCount('70')).toBeGreaterThan(await zoneCount('99'));
  await zoneCount('80');
  await expect(settings.locator('#thr-out')).toHaveText('80');
  expect(await places()).toEqual(expected);
  await page.locator('#mobile-settings-close').tap();
  const layers=page.locator('.mobile-map-layers');
  await layers.locator(':scope > summary').tap();
  const clusters=layers.locator('[data-layer-key=centroids]');
  await expect(clusters).toBeHidden();
  await layers.getByText('Дополнительные слои',{exact:true}).tap();
  const old=await clusters.getAttribute('aria-pressed');
  await clusters.tap();
  await expect(clusters).toHaveAttribute('aria-pressed',String(old!=='true'));
  await layers.locator(':scope > summary').tap();
  await openResultAction(page, '#scenario-save');
  await page.locator('#scenario-name').fill('Настройки карты');
  await page.locator('#scenario-submit').tap();
  await expect(page.getByTestId('scenario-card')).toHaveCount(1);
  await page.reload();
  await requestDefaultCalculation(page);
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await page.getByText(/Сохранённые расчёты · 1/).tap();
  await page.getByTestId('scenario-open').tap();
  await expect(page.locator('#thr')).toHaveValue('80');
  await expect(page.locator('#thr-out')).toHaveText('80');
  await expect(clusters).toHaveAttribute('aria-pressed',String(old!=='true'));
  expect(await places()).toEqual(expected);
});

test('после ошибки первого расчёта повтор доступен рядом с картой',async({page})=>{
  let attempts=0, release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/calculate?*',async route=>{
    if(++attempts>1)return route.continue();
    await gate;
    return route.fulfill({status:503,json:{message:'Данные пока недоступны.'}});
  });
  await page.goto('/');
  await requestDefaultCalculation(page, {waitForSettings:false});
  await expect(page.locator('#analysis-status')).toContainText('Готовим расчёт');
  const retry=page.locator('#map-card').getByRole('button',{name:'Повторить расчёт'});
  await expect(retry).toBeHidden();
  release();
  await expect(page.locator('#error')).toBeVisible();
  await page.locator('#mobile-settings-close').click();
  await expect(retry).toBeVisible();
  await retry.tap();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await expect(retry).toBeHidden();
  expect(attempts).toBe(2);
});
