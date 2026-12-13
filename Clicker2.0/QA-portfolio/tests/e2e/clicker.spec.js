const { test, expect } = require('@playwright/test');

async function resetState(page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#menu')).toBeVisible();
}

async function seedState(page, state) {
  const seededPage = await page.context().newPage();
  await seededPage.addInitScript((entries) => {
    localStorage.clear();
    Object.entries(entries).forEach(([key, value]) => {
      localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    });
  }, state);
  await seededPage.goto('/');
  await page.close();
  return seededPage;
}

async function startGame(page) {
  await page.locator('#start-btn').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
}

test.describe('Robo Clicker smoke and regression', () => {
  test.beforeEach(async ({ page }) => {
    await resetState(page);
  });

  test('открывает меню без Яндекс SDK', async ({ page }) => {
    await expect(page).toHaveTitle('Robo Clicker');
    await expect(page.locator('.main-title')).toContainText('Robo Clicker');
    await expect(page.locator('#start-btn')).toBeVisible();
    await expect(page.locator('#score')).toHaveText('0');
    await expect(page.locator('#click-power-val')).toHaveText('1');
    await expect(page.locator('#btn-upgrade-click')).toBeDisabled();
    await expect(page.locator('#btn-auto-bot')).toBeDisabled();
  });

  test('открывает и закрывает окна «Об игре» и «Настройки»', async ({ page }) => {
    await page.locator('#about-btn').click();
    await expect(page.locator('#about-modal')).toBeVisible();
    await page.locator('#close-about').click();
    await expect(page.locator('#about-modal')).toBeHidden();

    await page.locator('#settings-btn').click();
    await expect(page.locator('#settings')).toBeVisible();
    await page.locator('#close-settings').click();
    await expect(page.locator('#settings')).toBeHidden();
  });

  test('начинает новую игру', async ({ page }) => {
    await startGame(page);
    await expect(page.locator('#click-object')).toBeVisible();
    await expect(page.locator('.shop-panel')).toBeVisible();
  });

  test('прибавляет монету и обновляет статистику после клика', async ({ page }) => {
    await startGame(page);
    await page.locator('#click-object').click();
    await expect(page.locator('#score')).toHaveText('1');
    await page.locator('#btn-stats').click();
    await expect(page.locator('#stats-coins-current')).toHaveText('1');
    await expect(page.locator('#stats-total-clicks')).toHaveText('1');
  });

  test('переходит на первый уровень после 150 кликов', async ({ page }) => {
    await startGame(page);
    await page.locator('#click-object').evaluate((element) => {
      for (let i = 0; i < 150; i += 1) {
        element.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'mouse',
          button: 0,
          clientX: 100,
          clientY: 100,
        }));
      }
    });
    await expect(page.locator('#level-text')).toHaveText(/LVL 1/);
    await expect(page.locator('#level-bar')).toHaveAttribute('aria-valuenow', '0');
  });

  test('меняет язык в текущем сеансе', async ({ page }) => {
    await page.locator('#settings-btn').click();
    await page.locator('#language-select').selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#start-btn')).toHaveText('Start game');
    await page.locator('#language-select').selectOption('ru');
    await expect(page.locator('#start-btn')).toHaveText('Начать игру');
  });

  test('сохраняет выбранную светлую тему', async ({ page }) => {
    await page.locator('#settings-btn').click();
    await page.locator('.theme-select').selectOption('light');
    await expect(page.locator('body')).toHaveClass(/light_theme/);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/light_theme/);
  });

  test('не покупает улучшение клика, если не хватает одной монеты', async ({ page }) => {
    const seededPage = await seedState(page, { coins: '84', clickPower: '1', clickUpgradePrice: '85' });
    await startGame(seededPage);
    const upgradeButton = seededPage.locator('#btn-upgrade-click');
    await expect(upgradeButton).toBeDisabled();

    // Имитируем событие напрямую, чтобы проверить защиту в игровой логике, а не только кнопку.
    await upgradeButton.dispatchEvent('click');
    await expect(seededPage.locator('#score')).toHaveText('84');
    await expect(seededPage.locator('#click-power-val')).toHaveText('1');
  });

  test('покупает улучшение, когда монет хватает ровно на цену', async ({ page }) => {
    const seededPage = await seedState(page, { coins: '85', clickPower: '1', clickUpgradePrice: '85' });
    await startGame(seededPage);
    await expect(seededPage.locator('#btn-upgrade-click')).toBeEnabled();
    await seededPage.locator('#btn-upgrade-click').click();
    await expect(seededPage.locator('#score')).toHaveText('0');
    await expect(seededPage.locator('#click-power-val')).toHaveText('2');
  });

  test('покупает робота и получает доход без дополнительных кликов', async ({ page }) => {
    const seededPage = await seedState(page, { coins: '200', robotPrice: '200', robotCount: '0', robotIncomePerSecond: '0' });
    await startGame(seededPage);
    await seededPage.locator('#btn-auto-bot').click();
    await expect(seededPage.locator('#robot-info')).toContainText('1 куплено');
    await expect.poll(async () => Number(await seededPage.locator('#score').innerText()), { timeout: 2500 }).toBeGreaterThanOrEqual(1);
  });

  test('покупает и применяет скин', async ({ page }) => {
    const seededPage = await seedState(page, { coins: '800', skinsOwned: '[1]', skinSelected: '1' });
    await startGame(seededPage);
    await seededPage.locator('#btn-skins').click();
    await expect(seededPage.locator('.skin-card')).toHaveCount(16);
    await seededPage.locator('[data-skin-id="2"]').click();
    await expect(seededPage.locator('#score')).toHaveText('0');
    await expect(seededPage.locator('#click-object')).toHaveText('🔧');
  });

  test('покупает временный буст и показывает его среди активных', async ({ page }) => {
    const seededPage = await seedState(page, { coins: '300' });
    await startGame(seededPage);
    await seededPage.locator('#btn-boosts').click();
    await seededPage.locator('[data-boost-id="neon_overdrive"]').click();
    await expect(seededPage.locator('#score')).toHaveText('0');
    await expect(seededPage.locator('#boosts-active-list')).toContainText(/Неоновый разгон|Neon Overdrive/);
    await expect(seededPage.locator('[data-boost-id="neon_overdrive"]')).toBeDisabled();
  });

  test('показывает группы достижений', async ({ page }) => {
    await startGame(page);
    await page.locator('#btn-achievements').click({ force: true });
    await expect(page.locator('#achievements-modal')).toBeVisible();
    await expect(page.locator('.achievement-card')).toHaveCount(11);
    await expect(page.locator('#achievements-summary')).toContainText(/Завершено серий|Series completed/);
  });

  test('сохраняет баланс после перезагрузки', async ({ page }) => {
    await startGame(page);
    await page.locator('#click-object').click();
    await expect(page.locator('#score')).toHaveText('1');
    await page.reload();
    await expect(page.locator('#score')).toHaveText('1');
  });

  test('возвращается в меню без потери монет', async ({ page }) => {
    await startGame(page);
    await page.locator('#click-object').click();
    await page.locator('#back-menu-btn').click();
    await expect(page.locator('#menu')).toBeVisible();
    await page.locator('#start-btn').click();
    await expect(page.locator('#score')).toHaveText('1');
  });

  test('не создаёт горизонтальную прокрутку', async ({ page }) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBeFalsy();
  });
});
