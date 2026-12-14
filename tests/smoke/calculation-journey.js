export async function requestDefaultCalculation(page, { waitForSettings = true } = {}) {
  const settings = page.locator('#mobile-settings-dialog');
  if (await page.locator('#mobile-settings-open').isVisible() && !await settings.isVisible()) {
    await page.locator('#mobile-settings-open').click();
  }
  const wasOpen = await settings.isVisible();
  await page.locator('#run').click();
  if (wasOpen && waitForSettings) await settings.waitFor({ state:'hidden' });
}

export async function openResultAction(page, selector) {
  const menu = page.locator('#result-actions');
  if (await menu.getAttribute('open') === null) {
    await menu.locator(':scope > summary').click();
  }
  await menu.locator(selector).click();
}

export async function tapFreeMapPoint(page, x = .72, y = .51) {
  const map = page.locator('#map');
  const position = await map.evaluate((element, [x, y]) => {
    const box = element.getBoundingClientRect();
    for (const [px, py] of [[x, y], [.62, .46], [.42, .53], [.48, .42]]) {
      const offset = { x: box.width * px, y: box.height * py };
      const target = document.elementFromPoint(box.left + offset.x, box.top + offset.y);
      if (target && element.contains(target) &&
          !target.closest('.leaflet-marker-icon,.leaflet-popup,.leaflet-control,.leaflet-tooltip')) return offset;
    }
    return null;
  }, [x, y]);
  if (!position) throw new Error('В видимой части карты нет свободной точки');
  await map.tap({ position });
}

export async function revealMapTools(page) {
 const tools=page.locator('.map-tools');
 if (await tools.isVisible() && await tools.getAttribute('open')===null) await tools.locator(':scope > summary').click();
}
