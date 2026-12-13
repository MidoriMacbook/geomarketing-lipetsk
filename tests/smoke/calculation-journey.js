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
