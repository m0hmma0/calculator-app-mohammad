import { expect, test, type Page } from '@playwright/test';
import { createBoard, newAccount, signIn } from './accounts';
import { toneWav } from './mediaFixtures';

/**
 * Phase 17c on a board with a room: the presenter's remote control link opens
 * presenter view on another device — no sign-in — and moves the slides there; it
 * stops working when the presentation ends.
 */

async function drag(page: Page, key: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(key);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
}

test('a remote control link moves the slides from another device, and ends with them', async ({
  browser,
}) => {
  const owner = newAccount('remote');
  const presenterContext = await browser.newContext();
  const page = await presenterContext.newPage();
  await signIn(page, owner);
  await createBoard(page);
  await drag(page, 'KeyF', [80, 140], [320, 320]);
  await drag(page, 'KeyF', [380, 140], [620, 320]);
  await drag(page, 'KeyF', [680, 140], [920, 320]);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(3);

  await page.getByTestId('present-start').click();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
  await page.getByTestId('remote-open').click();
  await expect(page.getByTestId('remote-qr')).toBeVisible();
  const link = await page.getByTestId('remote-link').inputValue();
  expect(link).toContain('#remote=');
  await page.getByTestId('remote-done').click();

  // Somebody else's phone: no account, nothing but the link.
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await phoneContext.newPage();
  await phone.goto(link);
  await expect(phone.getByTestId('remote-slide')).toHaveText(/Slide 1 of 3/);
  await expect(phone.getByTestId('remote-current')).toBeVisible();
  await expect(phone.getByTestId('remote-next')).toBeVisible();
  // It is nobody on the board: the presenter's people do not count it.
  await expect(page.getByTestId('peer-avatar')).toHaveCount(0);

  // The phone moves the slides…
  await phone.getByTestId('remote-next-button').tap();
  await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
  await expect(phone.getByTestId('remote-slide')).toHaveText(/Slide 2 of 3/);
  // …and follows the presenter's own moves.
  await page.keyboard.press('ArrowRight');
  await expect(phone.getByTestId('remote-slide')).toHaveText(/Slide 3 of 3/);
  await expect(phone.getByTestId('remote-next-button')).toBeDisabled();
  await phone.getByTestId('remote-previous').tap();
  await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');

  // The presentation ends: so does the link, for this phone and any other.
  await page.getByTestId('present-stop').click();
  await expect(phone.getByTestId('remote-status')).toHaveText(/has ended/);
  const late = await phoneContext.newPage();
  await late.goto(link);
  await expect(late.getByTestId('remote-status')).toHaveText(/has ended/);

  await presenterContext.close();
  await phoneContext.close();
});

test('a made-up remote key is refused while a real one works, and gets nothing', async ({
  browser,
}) => {
  const owner = newAccount('remote-forged');
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, owner);
  const boardId = await createBoard(page);
  await drag(page, 'KeyF', [80, 140], [320, 320]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await page.getByTestId('remote-open').click();
  const real = await page.getByTestId('remote-link').inputValue();
  const strangerContext = await browser.newContext();
  const stranger = await strangerContext.newPage();
  // The same board, a key of the right shape that is not the presenter's.
  // It is told to wait (the room cannot tell it from a link made a moment ago), and
  // is shown nothing of the board.
  await stranger.goto(`/#remote=${'x'.repeat(24)}&b=${boardId}`);
  await expect(stranger.getByTestId('remote-status')).toHaveText(/Waiting/);
  await stranger.waitForTimeout(1500);
  await expect(stranger.getByTestId('remote-current')).toHaveCount(0);
  // The real one, at the same moment, works.
  await stranger.goto(real);
  await expect(stranger.getByTestId('remote-slide')).toHaveText(/Slide 1 of 1/);
  await context.close();
  await strangerContext.close();
});

// Asked for on 26 November: the audience window shared as a link — the slides alone,
// on any device, following the presenter, unable to move them.
test('a slides link shows the slides on another device, and cannot move them', async ({
  browser,
}) => {
  const owner = newAccount('watch-link');
  const presenterContext = await browser.newContext();
  const page = await presenterContext.newPage();
  await signIn(page, owner);
  const boardId = await createBoard(page);
  await drag(page, 'KeyF', [80, 140], [320, 320]);
  await drag(page, 'KeyF', [380, 140], [620, 320]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');

  await page.getByTestId('watch-link-open').click();
  await expect(page.getByTestId('watch-link-qr')).toBeVisible();
  // A board with a room: no "only in this browser" note.
  await expect(page.getByTestId('watch-link-local')).toHaveCount(0);
  const link = await page.getByTestId('watch-link-link').inputValue();
  expect(link).toContain('#watch=');
  await page.getByTestId('watch-link-done').click();

  const screenContext = await browser.newContext();
  const screen = await screenContext.newPage();
  await screen.goto(link);
  const audience = screen.getByTestId('audience');
  await expect(audience).toBeVisible();
  await expect(audience).not.toHaveAttribute('data-frame', '');
  const first = (await audience.getAttribute('data-frame'))!;
  // The slide is drawn: its white fills the middle of the dark screen.
  const middle = () =>
    screen.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="audience-canvas"]')!;
      const [r, g, b] = canvas
        .getContext('2d')!
        .getImageData(Math.round(canvas.width / 2), Math.round(canvas.height / 2), 1, 1).data;
      return r! + g! + b!;
    });
  await expect.poll(middle).toBeGreaterThan(600);
  // The presenter moves on; the screen follows.
  await page.keyboard.press('ArrowRight');
  await expect(audience).not.toHaveAttribute('data-frame', first);
  await expect(audience).not.toHaveAttribute('data-frame', '');

  // Sent by hand with the slides link's key, a "next" is ignored: it only looks.
  const watchKey = new URL(link).hash.match(/watch=([\w-]+)/)![1]!;
  await screen.evaluate(
    ([board, key]) =>
      new Promise<void>((resolve) => {
        const ws = new WebSocket(
          `${location.origin.replace('http', 'ws')}/api/boards/${board}/room`,
        );
        ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: '', remote: key }));
        ws.onmessage = (event) => {
          if (typeof event.data === 'string' && event.data.includes('"ready"')) {
            ws.send(JSON.stringify({ t: 'remote', action: 'previous' }));
            setTimeout(() => {
              ws.close();
              resolve();
            }, 800);
          }
        };
      }),
    [boardId, watchKey] as const,
  );
  await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 2');

  // The presentation ends: so does the link.
  await page.getByTestId('present-stop').click();
  await expect(screen.getByTestId('audience-link-status')).toHaveText(/has ended/);

  await presenterContext.close();
  await screenContext.close();
});

// Asked for on 26 November: a slides link plays the presenter's sound along, paused and
// played by them, and shows their laser.
test('a slides link plays and pauses with the presenter, and shows the laser', async ({
  browser,
}) => {
  const owner = newAccount('watch-media');
  const presenterContext = await browser.newContext();
  const page = await presenterContext.newPage();
  await signIn(page, owner);
  await createBoard(page);
  await page.getByTestId('insert-menu').click();
  await page.getByTestId('insert-import').click();
  await page
    .getByTestId('import-file')
    .setInputFiles({ name: 'Tone.wav', mimeType: 'audio/wav', buffer: toneWav(6) });
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);
  await page.mouse.click(1100, 690);
  await drag(page, 'KeyF', [10, 10], [1150, 700]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await page.getByTestId('watch-link-open').click();
  const link = await page.getByTestId('watch-link-link').inputValue();
  await page.getByTestId('watch-link-done').click();

  const screenContext = await browser.newContext();
  const screen = await screenContext.newPage();
  await screen.goto(link);
  await expect(screen.getByTestId('audience')).not.toHaveAttribute('data-frame', '');
  const there = screen.locator('audio[data-element-id]');
  await expect(there).toHaveCount(1);
  const playing = () => there.evaluate((node: HTMLMediaElement) => !node.paused);

  // Space plays the slide's sound here; it plays there too, and pauses with it.
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(false);

  // The laser drawn here shows there.
  await page.getByTestId('tool-laser').click();
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(700, 320, { steps: 10 });
  const laserThere = () =>
    screen.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-board-over]')!;
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index]! > 40) painted += 1;
      return painted;
    });
  await expect.poll(laserThere).toBeGreaterThan(100);
  await page.mouse.up();

  await presenterContext.close();
  await screenContext.close();
});

// Asked for on 24 December: presenter view's other controls, from the remote.
test('the remote points the laser, stamps, celebrates and ends the presentation', async ({
  browser,
}) => {
  const owner = newAccount('remote-all');
  const presenterContext = await browser.newContext();
  const page = await presenterContext.newPage();
  await signIn(page, owner);
  const boardId = await createBoard(page);
  await drag(page, 'KeyF', [80, 140], [620, 440]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();
  await page.getByTestId('watch-link-open').click();
  const watch = await page.getByTestId('watch-link-link').inputValue();
  await page.getByTestId('watch-link-done').click();

  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await phoneContext.newPage();
  await phone.goto(link);
  await expect(phone.getByTestId('remote-slide')).toHaveText(/Slide 1 of 1/);

  // The laser: drawn on the phone, it shows on the presenter's board.
  const laserThere = () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-board-over]')!;
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index]! > 40) painted += 1;
      return painted;
    });
  expect(await laserThere()).toBe(0);
  // On from the start.
  await expect(phone.getByTestId('remote-laser')).toHaveAttribute('aria-checked', 'true');
  const slide = (await phone.getByTestId('remote-current').boundingBox())!;
  const middle = slide.y + slide.height / 2;
  await phone.mouse.move(slide.x + 100, middle);
  await phone.mouse.down();
  await phone.mouse.move(slide.x + 260, middle + 10, { steps: 12 });
  await expect.poll(laserThere).toBeGreaterThan(100);
  await phone.mouse.up();
  await phone.getByTestId('remote-laser').tap();

  // A stamp, put where the slide is tapped: one new thing on the presenter's board.
  await phone.getByTestId('remote-show-stamps').tap();
  await phone.getByTestId('remote-stamp-⭐').tap();
  await phone.touchscreen.tap(slide.x + slide.width / 2, middle);

  await phone.getByTestId('remote-show-celebrations').tap();
  await phone.getByTestId('remote-celebrate-confetti').tap();
  await expect(page.getByTestId('celebration-play').first()).toBeAttached();

  // A slides link may only look: it is not told of the controls, and cannot use them.
  const watchKey = new URL(watch).hash.match(/watch=([\w-]+)/)![1]!;
  const heard = await phone.evaluate(
    ([board, key]) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(
          `${location.origin.replace('http', 'ws')}/api/boards/${board}/room`,
        );
        const texts: string[] = [];
        ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: '', remote: key }));
        ws.onmessage = (event) => {
          if (typeof event.data !== 'string') return;
          texts.push(event.data);
          if (event.data.includes('"ready"')) {
            ws.send(JSON.stringify({ t: 'remote-do', command: { do: 'end' } }));
            setTimeout(() => {
              ws.close();
              resolve(texts.join('\n'));
            }, 800);
          }
        };
      }),
    [boardId, watchKey] as const,
  );
  expect(heard).toContain('remote-state');
  expect(heard).not.toContain('panel');
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 1');

  // End takes two presses, and ends the link with the presentation.
  await phone.getByTestId('remote-end').tap();
  await expect(page.getByTestId('presentation-counter')).toBeVisible();
  await phone.getByTestId('remote-end').tap();
  await expect(phone.getByTestId('remote-status')).toHaveText(/has ended/);
  await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(2);

  await presenterContext.close();
  await phoneContext.close();
});

// Asked for on 24 December: leaving for another app, on either phone, must not lose it.
test('the remote lives through either phone dropping out, and the presenter’s page reloading', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const phoneLike = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const presenterContext = await browser.newContext(phoneLike);
  const page = await presenterContext.newPage();
  await signIn(page, newAccount('remote-steady'));
  await createBoard(page);
  await drag(page, 'KeyF', [60, 300], [340, 440]);
  await drag(page, 'KeyF', [60, 480], [340, 620]);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await page.getByTestId('present-start').click();
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();
  await page.getByTestId('watch-link-open').click();
  const watch = await page.getByTestId('watch-link-link').inputValue();
  await page.getByTestId('watch-link-done').click();

  const phoneContext = await browser.newContext(phoneLike);
  const phone = await phoneContext.newPage();
  await phone.goto(link);
  const screen = await phoneContext.newPage();
  await screen.goto(watch);
  await expect(screen.getByTestId('audience')).not.toHaveAttribute('data-frame', '');
  const where = phone.getByTestId('remote-slide');
  const paused = phone.getByTestId('remote-paused');
  await expect(where).toHaveText(/Slide 1 of 2/);

  // The presenting phone shows another app: said at once, and the buttons wait.
  const show = (value: string) =>
    page.evaluate((now) => {
      Object.defineProperty(document, 'visibilityState', { value: now, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
  await show('hidden');
  await expect(paused).toHaveText(/not on the presenting device/);
  await expect(phone.getByTestId('remote-next-button')).toBeDisabled();
  await show('visible');
  await expect(paused).toHaveCount(0);

  // It takes a press and says nothing (a line that died quietly): the remote says so.
  await page.evaluate(() => {
    const real = WebSocket.prototype.send;
    WebSocket.prototype.send = () => {};
    Object.assign(window, { speakAgain: () => (WebSocket.prototype.send = real) });
  });
  await phone.getByTestId('remote-next-button').tap();
  await expect(paused).toHaveText(/No answer/);
  await page.evaluate(() => (window as unknown as { speakAgain: () => void }).speakAgain());
  await page.keyboard.press('ArrowLeft');
  await expect(paused).toHaveCount(0);

  // It loses its line altogether.
  await presenterContext.setOffline(true);
  await expect(paused).toHaveText(/not on the presenting device/);
  await expect(where).toHaveText(/Slide 1 of 2/);
  await presenterContext.setOffline(false);
  await expect(paused).toHaveCount(0);
  await expect(where).toHaveText(/Slide 1 of 2/);

  // Its page is gone: the remote stays as it is, and picks up when the page is back.
  await page.goto('about:blank');
  await expect(paused).toHaveText(/not on the presenting device/);
  await expect(where).toHaveText(/Slide 1 of 2/);
  // Someone opening the link meanwhile waits, and is let in when it is back.
  const late = await phoneContext.newPage();
  await late.goto(link);
  await expect(late.getByTestId('remote-status')).toHaveText(/Waiting/);
  await page.goBack();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
  await expect(paused).toHaveCount(0);
  await expect(late.getByTestId('remote-slide')).toHaveText(/Slide 1 of 2/);
  await phone.getByTestId('remote-next-button').tap();
  await expect(where).toHaveText(/Slide 2 of 2/);

  // The remote's own line.
  await phoneContext.setOffline(true);
  await expect(paused).toHaveText(/Reconnecting/);
  await phoneContext.setOffline(false);
  await expect(paused).toHaveCount(0);
  await phone.getByTestId('remote-previous').tap();
  await expect(where).toHaveText(/Slide 1 of 2/);
  await phone.getByTestId('remote-next-button').tap();
  await expect(where).toHaveText(/Slide 2 of 2/);

  // The phone threw the presenter's page away: it comes back presenting, same link.
  await page.reload();
  await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 2');
  await expect(paused).toHaveCount(0);
  await phone.getByTestId('remote-previous').tap();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
  await expect(where).toHaveText(/Slide 1 of 2/);
  await page.getByTestId('remote-open').click();
  expect(await page.getByTestId('remote-link').inputValue()).toBe(link);

  // Off: this link only. The slides link goes on, until the presentation ends.
  await page.getByTestId('remote-off').click();
  await expect(phone.getByTestId('remote-status')).toHaveText(/has ended/);
  await page.keyboard.press('ArrowRight');
  await expect(screen.getByTestId('audience-link-status')).toHaveCount(0);
  await page.getByTestId('present-stop').click();
  await expect(screen.getByTestId('audience-link-status')).toHaveText(/has ended/);

  await presenterContext.close();
  await phoneContext.close();
});
