import { expect, test, type Page } from '@playwright/test';
import { createBoard, newAccount, signIn } from './accounts';

/**
 * The remote control on an iPad too old for the rest of the app (software 12). Such a
 * browser cannot read the main script, so it is kept away here, and what the browser
 * lacks is taken out: the page has to manage with `src/old`.
 */
async function makeOld(page: Page) {
  await page.route(/\/assets\/index-[^/]*\.js$/, (route) => route.abort());
  await page.addInitScript(() => {
    const scope = window as unknown as Record<string, unknown>;
    scope.Function = function () {
      throw new SyntaxError('Unexpected token');
    };
    for (const name of ['PointerEvent', 'ResizeObserver', 'BroadcastChannel']) delete scope[name];
    const lacks: Array<[object, string[]]> = [
      [Array.prototype, ['at', 'findLast', 'toSorted']],
      [String.prototype, ['at', 'replaceAll']],
      [Promise, ['allSettled']],
      [CanvasRenderingContext2D.prototype, ['roundRect']],
      [Element.prototype, ['setPointerCapture', 'releasePointerCapture']],
      [Crypto.prototype, ['randomUUID']],
    ];
    for (const [target, names] of lacks) {
      for (const name of names) delete (target as Record<string, unknown>)[name];
    }
  });
}

async function frame(page: Page, from: [number, number], to: [number, number]) {
  await page.keyboard.press('KeyF');
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

test('an old iPad is a remote control: buttons, swipes and the laser', async ({ browser }) => {
  const presenting = await browser.newContext();
  const page = await presenting.newPage();
  await signIn(page, newAccount('old-remote'));
  await createBoard(page);
  await frame(page, [80, 140], [320, 320]);
  await frame(page, [380, 140], [620, 320]);
  await frame(page, [680, 140], [920, 320]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();

  const old = await browser.newContext({
    viewport: { width: 1024, height: 698 },
    isMobile: true,
    hasTouch: true,
  });
  const ipad = await old.newPage();
  const errors: string[] = [];
  ipad.on('pageerror', (error) => errors.push(error.message));
  await makeOld(ipad);
  await ipad.goto(link);
  const slide = ipad.getByTestId('remote-slide');
  const counter = page.getByTestId('presentation-counter');
  await expect(slide).toHaveText(/Slide 1 of 3/);
  await expect(ipad.locator('script[src="/assets/old-remote.js"]')).toHaveCount(1);

  await ipad.getByTestId('remote-next-button').tap();
  await expect(counter).toHaveText('2 / 3');
  await expect(slide).toHaveText(/Slide 2 of 3/);

  // Touches alone, sent as a finger makes them.
  const cdp = await old.newCDPSession(ipad);
  const box = (await ipad.getByTestId('remote-slide-area').boundingBox())!;
  const y = box.y + box.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x: box.x + box.width * x, y }],
    });

  // The laser is on from the start: a finger points, and moves no slide.
  await touch('touchStart', 0.3);
  await touch('touchMove', 0.5);
  await expect(ipad.locator('[data-mode="laser"] > span')).toBeVisible();
  await touch('touchEnd');
  await expect(ipad.locator('[data-mode="laser"] > span')).toHaveCount(0);
  await expect(counter).toHaveText('2 / 3');

  // With it off, the same finger moves the slides.
  await ipad.getByTestId('remote-laser').tap();
  await touch('touchStart', 0.7);
  await touch('touchMove', 0.5);
  await touch('touchMove', 0.3);
  await touch('touchEnd');
  await expect(counter).toHaveText('3 / 3');

  await page.getByTestId('present-stop').click();
  await expect(ipad.getByTestId('remote-status')).toHaveText(/has ended/);
  expect(errors).toEqual([]);
  await presenting.close();
  await old.close();
});

test('an old iPad opening the app itself is told what it can do', async ({ page }) => {
  await makeOld(page);
  await page.goto('/');
  await expect(page.locator('#root')).toContainText('it can be a remote control');
});
