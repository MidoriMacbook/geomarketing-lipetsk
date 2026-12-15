import { expect } from '@playwright/test';

// The DOM can contain all the values while a sticky header paints over a row.
export async function visibleComparison(table, {initial = false} = {}) {
  await expect(table).toBeVisible();
  await table.evaluate(async table => {
    await document.fonts.ready;
    if (table.parentElement.scrollLeft) table.parentElement.scrollLeft = 0;
  });
  if(initial) {
    // Дождаться конца прокрутки, чтобы не принять промежуточный кадр за результат.
    await table.evaluate(async table=>{
      const heading=table.closest('#comparison').querySelector('h3');
      let previous,stable=0;
      while(stable<5){
        await new Promise(requestAnimationFrame);
        const y=heading.getBoundingClientRect().top;
        stable=y===previous ? stable+1 : 0;
        previous=y;
      }
    });
    await expect.poll(()=>table.evaluate(t=>{
      const heading=t.closest('#comparison').querySelector('h3').getBoundingClientRect();
      return heading.top >= document.querySelector('#site-header').getBoundingClientRect().bottom && heading.bottom < innerHeight;
    })).toBe(true);
  }
  const inspect = () => table.evaluate((table) => {
    const rect = el => el.getBoundingClientRect();
    const rows = [...table.rows];
    const errors = [];
    let bottom = rect(table).top;
    for (const row of rows) {
      for (const cell of row.cells) {
        const r = rect(cell);
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (r.top < bottom - 1 || r.width < 1 || !cell.contains(hit))
          errors.push([cell.textContent, r.top, bottom, hit?.textContent?.slice(0,30)]);
      }
      bottom = Math.max(...[...row.cells].map(el => rect(el).bottom));
    }
    if (Math.abs(rect(rows[0].cells[0]).top - rect(table).top) > 2) errors.push('empty header gap');
    return errors;
  });
  if (!initial) await table.evaluate(t=>t.scrollIntoView({block:'center',behavior:'instant'}));
  await expect.poll(inspect, {timeout: 3500}).toEqual([]);
}
