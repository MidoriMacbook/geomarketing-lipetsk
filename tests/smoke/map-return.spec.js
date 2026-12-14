import { test, expect } from '@playwright/test';

test.beforeEach(async ({page,baseURL}) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

for (const width of [1366,1440]) test('Инструменты выше карты доступны без прокрутки '+width, async ({page})=>{
  await page.setViewportSize({width,height:width===1366?768:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await page.locator('#hero-map-link').click();
  async function checkTools(){
    for(const id of ['premises-open','corrections-toggle']){
      await expect.poll(()=>page.locator('#'+id).evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.top >= document.getElementById('site-header').getBoundingClientRect().bottom
          && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })).toBe(true);
    }
  }
  await checkTools();
  await page.locator('#run').click();
  await expect(page.locator('html')).toHaveAttribute('data-analysis-state','success');
  await checkTools();
  await page.locator('#premises-open').click();
  await expect(page.locator('#premises')).toBeVisible();
  await page.locator('#premises-close').click();
  await page.locator('#nav-menu a[href="#area-explorer"]').click();
  await expect(page.locator('#nav-menu [aria-current]')).toHaveAttribute('href','#area-explorer');
});
