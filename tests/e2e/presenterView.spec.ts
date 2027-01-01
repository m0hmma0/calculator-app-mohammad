import { expect, test, type Page } from '@playwright/test';
import { recordWebm, toneWav } from './mediaFixtures';

/**
 * Presenter view on the signed-out board: a second window with only the slides, for
 * sharing or recording a screen, which follows this one and cannot steer it; and
 * here, the usual controls plus each slide's notes.
 */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
});

const SURROUND = '#101217';

async function drag(page: Page, key: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(key);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
}

/** Three frames in a row; only the right-hand one has a rectangle filling most of it. */
async function threeFrames(page: Page) {
  await drag(page, 'KeyR', [700, 160], [860, 300]);
  await drag(page, 'KeyF', [80, 140], [320, 320]);
  await drag(page, 'KeyF', [380, 140], [620, 320]);
  await drag(page, 'KeyF', [680, 140], [920, 320]);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(4);
}

/** How much of a canvas's middle is close to a colour (a CSS colour or a token). */
async function middleFraction(page: Page, canvasId: string, colour: string, share = 0.5) {
  return page.evaluate(
    ([id, wanted, part]) => {
      const resolved = wanted.startsWith('--')
        ? getComputedStyle(document.documentElement).getPropertyValue(wanted).trim()
        : wanted;
      const probe = document.createElement('canvas').getContext('2d')!;
      probe.fillStyle = resolved;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
      const canvas = document.querySelector<HTMLCanvasElement>(`[data-testid="${id}"]`)!;
      const w = Math.round(canvas.width * part);
      const h = Math.round(canvas.height * part);
      const data = canvas
        .getContext('2d')!
        .getImageData(
          Math.round((canvas.width - w) / 2),
          Math.round((canvas.height - h) / 2),
          w,
          h,
        ).data;
      let near = 0;
      for (let index = 0; index < data.length; index += 4) {
        const distance =
          Math.abs(data[index]! - r!) +
          Math.abs(data[index + 1]! - g!) +
          Math.abs(data[index + 2]! - b!);
        if (distance < 40) near += 1;
      }
      return near / (data.length / 4);
    },
    [canvasId, colour, share] as const,
  );
}

/** How much of an area of the board's canvas is close to a colour, in page pixels. */
async function fraction(
  page: Page,
  colour: string,
  area: { x: number; y: number; w: number; h: number },
) {
  return page.evaluate(
    ([wanted, region]) => {
      const probe = document.createElement('canvas').getContext('2d')!;
      probe.fillStyle = wanted;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="board-canvas"]')!;
      const bounds = canvas.getBoundingClientRect();
      const dpr = canvas.width / bounds.width;
      const data = canvas
        .getContext('2d')!
        .getImageData(
          Math.round((region.x - bounds.left) * dpr),
          Math.round((region.y - bounds.top) * dpr),
          Math.max(1, Math.round(region.w * dpr)),
          Math.max(1, Math.round(region.h * dpr)),
        ).data;
      let near = 0;
      for (let index = 0; index < data.length; index += 4) {
        const distance =
          Math.abs(data[index]! - r!) +
          Math.abs(data[index + 1]! - g!) +
          Math.abs(data[index + 2]! - b!);
        if (distance < 40) near += 1;
      }
      return near / (data.length / 4);
    },
    [colour, area] as const,
  );
}

/** Starts presenting and opens the optional audience window. */
async function presentWithAudience(page: Page) {
  await page.getByTestId('present-start').click();
  await expect(page.getByTestId('presentation-bar')).toBeVisible();
  const opened = page.context().waitForEvent('page');
  await page.getByTestId('present-audience').click();
  const audience = await opened;
  await expect(audience.getByTestId('audience')).toBeVisible();
  await expect(page.getByTestId('presenter-notes')).toBeVisible();
  return audience;
}

test.describe('presenter view', () => {
  test('Present frames starts with the laser and opens Audience only on request', async ({
    page,
  }) => {
    await threeFrames(page);
    await page.getByTestId('present-start').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
    expect(page.context().pages()).toHaveLength(1);
    await expect(page.getByTestId('tool-laser')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('present-stop')).toHaveText('End');
    await expect(page.getByTestId('presenter-notes-field')).toHaveCount(0);
    await expect(page.getByTestId('presenter-next-preview')).toHaveCount(0);

    await page.getByTestId('presenter-show-notes').click();
    await expect(page.getByTestId('presenter-notes-field')).toBeVisible();
    await expect(page.getByTestId('presenter-next-preview')).toHaveCount(0);
    await page.getByTestId('presenter-show-next').click();
    await expect(page.getByTestId('presenter-next-preview')).toBeVisible();
    await page.getByTestId('presenter-show-notes').click();
    await expect(page.getByTestId('presenter-notes-field')).toHaveCount(0);
    await expect(page.getByTestId('presenter-next-preview')).toBeVisible();

    await page.getByTestId('presenter-show-record').click();
    await expect(page.getByTestId('record-start')).toBeEnabled();
    const opened = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Audience', exact: true }).click();
    const audience = await opened;
    await expect(audience.getByTestId('audience')).toBeVisible();
    await expect(page.getByTestId('record-start')).toBeEnabled();
    await page.getByRole('button', { name: 'End', exact: true }).click();
    await expect.poll(() => audience.isClosed()).toBe(true);
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await page.getByTestId('present-start').click();
    await expect(page.getByTestId('presenter-show-notes')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('presenter-show-next')).toHaveAttribute('aria-checked', 'false');
  });

  test('opens a window with only the slide, which follows the presenter', async ({ page }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    await expect(audience).toHaveTitle(/slides/);

    // Nothing to press there: no buttons, no controls, no notes.
    await expect(audience.locator('button:visible')).toHaveCount(0);
    await expect(audience.getByTestId('presenter-notes')).toHaveCount(0);
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');

    // Slide 1 is empty: the slide's own white, edge to edge in the middle.
    await expect
      .poll(() => middleFraction(audience, 'audience-canvas', SURROUND))
      .toBeLessThan(0.05);
    expect(await middleFraction(audience, 'audience-canvas', '--shape-1')).toBeLessThan(0.05);

    // The last slide holds the rectangle; the audience window moves with the presenter.
    await page.keyboard.press('End');
    await expect(page.getByTestId('presentation-counter')).toHaveText('3 / 3');
    await expect
      .poll(() => middleFraction(audience, 'audience-canvas', '--shape-1'))
      .toBeGreaterThan(0.3);

    // The audience window cannot steer: its keys and clicks do nothing.
    await audience.bringToFront();
    await audience.keyboard.press('Home');
    await audience.keyboard.press('ArrowLeft');
    await audience.mouse.click(200, 200);
    await page.bringToFront();
    await expect(page.getByTestId('presentation-counter')).toHaveText('3 / 3');

    // Ending the presentation closes it.
    await page.getByTestId('present-stop').click();
    await expect.poll(() => audience.isClosed()).toBe(true);
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
  });

  test('a blocked Audience popup leaves Presenter view running', async ({ page }) => {
    await threeFrames(page);
    await page.evaluate(() => {
      window.open = () => null;
    });
    await page.getByTestId('present-start').click();
    await page.getByTestId('present-audience').click();
    await expect(page.getByTestId('presenter-view-blocked')).toBeVisible();
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
    await page.getByTestId('slide-next-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
  });

  test('what is drawn on the slide shows in the audience window at once', async ({ page }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    const before = await middleFraction(audience, 'audience-canvas', '--shape-1');
    expect(before).toBeLessThan(0.05);

    // A rectangle drawn across the middle of the first slide, while presenting.
    const stage = (await page.getByTestId('stage').boundingBox())!;
    const notes = (await page.getByTestId('presenter-notes').boundingBox())!;
    const middle = { x: stage.x + stage.width / 2, y: (stage.y + notes.y) / 2 };
    await drag(page, 'KeyR', [middle.x - 150, middle.y - 60], [middle.x + 150, middle.y + 60]);
    await expect
      .poll(() => middleFraction(audience, 'audience-canvas', '--shape-1', 0.2))
      .toBeGreaterThan(0.3);
  });

  test('closing the audience window keeps presenting here', async ({ page }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    await audience.close();
    await expect(page.getByTestId('presenter-notes')).toBeVisible();
    await expect(page.getByTestId('presentation-bar')).toBeVisible();
    await expect(page.getByTestId('present-audience')).toHaveText('Audience');
  });

  test('each slide keeps its own notes, and the arrows type in them', async ({ page }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    await page.getByTestId('presenter-show-notes').click();
    const field = page.getByTestId('presenter-notes-field');

    await field.click();
    await page.keyboard.type('Welcome everyone');
    // Arrows and Space are the note's while typing, not the next slide.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
    await expect(field).toHaveValue('Welcome everyone ');

    await page.getByTestId('slide-next-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
    await expect(field).toHaveValue('');
    await field.fill('The second point');
    await page.getByTestId('slide-previous-big').click();
    await expect(field).toHaveValue('Welcome everyone ');
    // Not in the audience window.
    await expect(audience.getByText('Welcome everyone')).toHaveCount(0);

    // Kept on the frame: there after presenter view and the presentation end, and
    // after a reload.
    await page.getByTestId('present-stop').click();
    await expect.poll(() => audience.isClosed()).toBe(true);
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    await presentWithAudience(page);
    await page.getByTestId('presenter-show-notes').click();
    await expect(field).toHaveValue('Welcome everyone ');
    await page.getByTestId('slide-next-big').click();
    await expect(field).toHaveValue('The second point');
  });

  test('a sound played here is heard in the audience window, not twice', async ({ page }) => {
    await page.getByTestId('insert-menu').click();
    await page.getByTestId('insert-import').click();
    await page
      .getByTestId('import-file')
      .setInputFiles({ name: 'Tone.wav', mimeType: 'audio/wav', buffer: toneWav(4) });
    await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);
    // A frame around everything in view: one slide, with the sound on it.
    await page.mouse.click(1100, 690);
    await drag(page, 'KeyF', [10, 10], [1150, 700]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('layers').locator('li')).toHaveCount(2);

    const audience = await presentWithAudience(page);
    const there = audience.locator('audio[data-testid="embed-player"]');
    const here = page.locator('audio[data-testid="embed-player"]');
    await expect(there).toHaveCount(1);
    // Its play button is the presenter's; the audience window shows the card only.
    await expect(audience.getByTestId('media-play')).toBeHidden();

    await page.getByTestId('media-play').click();
    await expect
      .poll(() => there.evaluate((node: HTMLMediaElement) => !node.paused && node.currentTime > 0))
      .toBe(true);
    expect(await there.evaluate((node: HTMLMediaElement) => node.muted)).toBe(false);
    expect(await here.evaluate((node: HTMLMediaElement) => node.muted)).toBe(true);

    await page.getByTestId('media-play').click();
    await expect.poll(() => there.evaluate((node: HTMLMediaElement) => node.paused)).toBe(true);

    // With the audience window closed, it is heard here again.
    await audience.close();
    await expect.poll(() => here.evaluate((node: HTMLMediaElement) => node.muted)).toBe(false);
  });
});

test.describe('presenter view, round two', () => {
  test('big arrows either side of the slide, and the next slide drawn beside the notes', async ({
    page,
  }) => {
    await threeFrames(page);
    await presentWithAudience(page);
    const stage = (await page.getByTestId('stage').boundingBox())!;
    const previous = (await page.getByTestId('slide-previous-big').boundingBox())!;
    const next = (await page.getByTestId('slide-next-big').boundingBox())!;
    expect(previous.x).toBeLessThan(stage.x + 80);
    expect(next.x + next.width).toBeGreaterThan(stage.x + stage.width - 80);
    expect(next.width).toBeGreaterThanOrEqual(48);
    await expect(page.getByTestId('slide-previous-big')).toBeDisabled();

    // Slide 1: the next slide (2) is empty; from slide 2, the next (3) has the rectangle.
    await page.getByTestId('presenter-show-notes').click();
    await page.getByTestId('presenter-show-next').click();
    const preview = page.getByTestId('presenter-next-preview').locator('canvas');
    await expect(preview).toBeVisible();
    await page.getByTestId('slide-next-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
    await expect
      .poll(() =>
        preview.evaluate((node) => {
          const canvas = node as HTMLCanvasElement;
          const data = canvas
            .getContext('2d')!
            .getImageData(0, 0, canvas.width, canvas.height).data;
          let blue = 0;
          for (let index = 0; index < data.length; index += 4) {
            if (data[index + 2]! > 180 && data[index]! < 140) blue += 1;
          }
          return blue / (data.length / 4);
        }),
      )
      .toBeGreaterThan(0.2);

    // The slide fits between the arrows, not under them.
    const slideLeft = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="board-canvas"]')!;
      const context = canvas.getContext('2d')!;
      const row = context.getImageData(0, Math.round(canvas.height / 3), canvas.width, 1).data;
      for (let x = 0; x < canvas.width; x += 1) {
        if (row[x * 4]! > 200 && row[x * 4 + 1]! > 200)
          return x / (canvas.width / canvas.getBoundingClientRect().width);
      }
      return -1;
    });
    expect(slideLeft).toBeGreaterThan(previous.x + previous.width - stage.x - 1);

    await page.getByTestId('slide-next-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('3 / 3');
    await expect(page.getByTestId('slide-next-big')).toBeDisabled();
    await expect(page.getByTestId('presenter-next-preview')).toContainText('End of the slides');
    await page.getByTestId('slide-previous-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
  });

  test('Space plays and pauses the slide’s sound; it no longer moves to the next slide', async ({
    page,
  }) => {
    await page.getByTestId('insert-menu').click();
    await page.getByTestId('insert-import').click();
    await page
      .getByTestId('import-file')
      .setInputFiles({ name: 'Tone.wav', mimeType: 'audio/wav', buffer: toneWav(4) });
    await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);
    await page.mouse.click(1100, 690);
    await drag(page, 'KeyF', [100, 150], [1000, 600]);
    await drag(page, 'KeyF', [1010, 150], [1150, 300]);
    await page.keyboard.press('Escape');
    await page.getByTestId('present-start').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');

    const audio = page.locator('audio[data-testid="embed-player"]');
    await page.keyboard.press('Space');
    await expect.poll(() => audio.evaluate((node: HTMLMediaElement) => !node.paused)).toBe(true);
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
    await page.keyboard.press('Space');
    await expect.poll(() => audio.evaluate((node: HTMLMediaElement) => node.paused)).toBe(true);
    // The arrows still move on.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 2');
  });

  test('a frame’s transition is chosen in the side panel and plays here and in the audience window', async ({
    page,
  }) => {
    await threeFrames(page);
    // Every frame gets a portal, picked one by one from the object list (the rectangle
    // is not a frame: no transitions offered for it).
    let frames = 0;
    for (let index = 0; index < 4; index += 1) {
      await page.getByTestId('layers').locator('li').nth(index).click();
      if (!(await page.getByTestId('transition-picker').isVisible())) continue;
      frames += 1;
      await expect(page.getByTestId('transition-none')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('transition-portal').hover();
      await page.getByTestId('transition-portal').click();
      await expect(page.getByTestId('transition-portal')).toHaveAttribute('aria-checked', 'true');
    }
    expect(frames).toBe(3);
    // Presenting starts from a selected frame: let go, so it starts from the first.
    await page.keyboard.press('Escape');

    const audience = await presentWithAudience(page);
    const here = page.getByTestId('slide-transition');
    const there = audience.getByTestId('slide-transition');
    await expect(here).toBeHidden();

    // Moving to the next slide plays its transition, on both screens.
    const seen = { here: false, there: false };
    for (let step = 0; step < 1; step += 1) {
      await page.getByTestId('slide-next-big').click();
      for (let tries = 0; tries < 30 && !(seen.here && seen.there); tries += 1) {
        if (await here.isVisible()) seen.here = true;
        if (await there.isVisible()) seen.there = true;
        await page.waitForTimeout(40);
      }
      // Done, it goes away.
      await expect(here).toBeHidden({ timeout: 5000 });
      await expect(there).toBeHidden({ timeout: 5000 });
    }
    expect(seen).toEqual({ here: true, there: true });
  });

  test('every frame is given a random transition at once, and one undo takes them back', async ({
    page,
  }) => {
    await page.getByTestId('tools-menu').click();
    await expect(page.getByTestId('tools-randomise')).toBeDisabled();
    await page.keyboard.press('Escape');
    await threeFrames(page);

    /** Each frame's chosen transition, read from the side panel. */
    const chosen = async () => {
      const kinds: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        await page.getByTestId('layers').locator('li').nth(index).click();
        if (!(await page.getByTestId('transition-picker').isVisible())) continue;
        const tile = page.getByTestId('transition-picker').locator('[aria-checked="true"]');
        kinds.push((await tile.getAttribute('data-testid'))!);
      }
      return kinds;
    };
    const none = Array<string>(3).fill('transition-none');
    expect(await chosen()).toEqual(none);

    // From the Tools menu, with nothing selected.
    await page.keyboard.press('Escape');
    await page.getByTestId('tools-menu').click();
    await page.getByTestId('tools-randomise').click();
    await expect(page.getByTestId('tools-randomise')).toContainText('Done: 3');
    await page.keyboard.press('Escape');
    const first = await chosen();
    expect(first).not.toContain('transition-none');
    expect(new Set(first).size).toBe(3);

    await page.keyboard.press('ControlOrMeta+KeyZ');
    expect(await chosen()).toEqual(none);

    // And from a frame's own panel, for every frame, not only that one.
    for (let index = 0; index < 4; index += 1) {
      await page.getByTestId('layers').locator('li').nth(index).click();
      if (await page.getByTestId('randomise-transitions').isVisible()) break;
    }
    await page.getByTestId('randomise-transitions').click();
    const second = await chosen();
    expect(second).not.toContain('transition-none');
    expect(new Set(second).size).toBe(3);
  });

  test('a video full screen answers its own controls and keys', async ({ page }) => {
    await page.getByTestId('insert-menu').click();
    await page.getByTestId('insert-import').click();
    await page
      .getByTestId('import-file')
      .setInputFiles({ name: 'Clip.webm', mimeType: 'video/webm', buffer: await recordWebm(page) });
    await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);
    const video = page.locator('video[data-testid="embed-player"]');
    await page.locator('[data-media="video"]').hover();
    await page.getByTestId('media-fullscreen').click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('VIDEO');
    expect(await video.evaluate((node) => getComputedStyle(node).pointerEvents)).toBe('auto');
    // The press lands on the video, not the board behind it.
    const box = (await video.boundingBox())!;
    const target = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.tagName,
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(target).toBe('VIDEO');
    // The board's own Space (pan) leaves the key to the video.
    const prevented = await page.evaluate(() => {
      const event = new KeyboardEvent('keydown', {
        code: 'Space',
        key: ' ',
        bubbles: true,
        cancelable: true,
      });
      document.fullscreenElement!.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(false);
    await page.evaluate(() => document.exitFullscreen());
  });
});

// Phase 17c on the signed-out board: there is no room, so the remote control is
// another tab of this browser, fed by the presenter's tab.
test('a remote control in another tab moves the slides, shows the notes, and ends with them', async ({
  page,
}) => {
  await threeFrames(page);
  await page.getByTestId('present-start').click();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();

  const remote = await page.context().newPage();
  await remote.goto(link);
  await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 1 of 3/);
  await expect(remote.getByTestId('remote-notes')).toHaveText(/No notes/);
  await remote.getByTestId('remote-next-button').click();
  await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
  await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 2 of 3/);
  // A swipe across the slide, too, once the laser is off.
  await remote.getByTestId('remote-laser').click();
  const slide = (await remote.getByTestId('remote-current').boundingBox())!;
  await remote.mouse.move(slide.x + slide.width * 0.8, slide.y + slide.height / 2);
  await remote.mouse.down();
  await remote.mouse.move(slide.x + slide.width * 0.2, slide.y + slide.height / 2, { steps: 5 });
  await remote.mouse.up();
  await expect(page.getByTestId('presentation-counter')).toHaveText('3 / 3');

  await page.getByTestId('present-stop').click();
  await expect(remote.getByTestId('remote-status')).toHaveText(/has ended/);
});

// Phase 17c: presenter view's parts behind switches, a divider, notes that keep their
// place, and full screen in the audience window.
test.describe('presenter view, tidied', () => {
  test('recording, stamps and celebrations show only when switched on, and stay so', async ({
    page,
  }) => {
    await threeFrames(page);
    await presentWithAudience(page);
    // All hidden to begin with.
    await expect(page.getByTestId('record-camera')).toHaveCount(0);
    await expect(page.getByTestId('presenter-stamps')).toHaveCount(0);
    await expect(page.getByTestId('presenter-celebrations')).toHaveCount(0);

    await page.getByTestId('presenter-show-record').click();
    await expect(page.getByTestId('record-camera')).toBeVisible();
    await page.getByTestId('presenter-show-stamps').click();
    await page.getByTestId('presenter-stamp-⭐').click();
    await expect(page.getByTestId('presenter-stamp-⭐')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('presenter-show-celebrations').click();
    const celebrations = page.getByTestId('presenter-celebrations').getByRole('button');
    const positions = await celebrations.evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { top: box.top, height: box.height };
      }),
    );
    expect(new Set(positions.map(({ top }) => top)).size).toBeGreaterThan(1);
    expect(positions.every(({ height }) => height >= 48)).toBe(true);
    await page.getByTestId('presenter-celebrate-confetti').click();
    await expect(page.getByTestId('celebration-play').first()).toBeAttached();

    // Switched off, gone; and the choices are remembered next time.
    await page.getByTestId('presenter-show-record').click();
    await expect(page.getByTestId('record-camera')).toHaveCount(0);
    await page.getByTestId('present-stop').click();
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await page.getByTestId('present-start').click();
    await expect(page.getByTestId('presenter-stamps')).toBeVisible();
    await expect(page.getByTestId('presenter-celebrations')).toBeVisible();
    await expect(page.getByTestId('record-camera')).toHaveCount(0);
  });

  test('the divider gives the notes more room, and the slide fits what is left', async ({
    page,
  }) => {
    await threeFrames(page);
    await presentWithAudience(page);
    await page.getByTestId('presenter-show-notes').click();
    const notes = page.getByTestId('presenter-notes');
    const before = (await notes.boundingBox())!;
    const handle = (await page.getByTestId('presenter-divider').boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y - 150, { steps: 6 });
    await page.mouse.up();
    const after = (await notes.boundingBox())!;
    expect(after.height).toBeGreaterThan(before.height + 120);
    // The slide sits above the notes still: the surround just above them, nothing of
    // the slide under them.
    const stage = (await page.getByTestId('stage').boundingBox())!;
    const above = { x: stage.x, y: after.y - 12, w: stage.width, h: 8 };
    await expect.poll(() => fraction(page, SURROUND, above)).toBeGreaterThan(0.95);
    // Remembered.
    await page.reload();
    await page.getByTestId('present-start').click();
    await page.getByTestId('presenter-show-notes').click();
    const again = (await page.getByTestId('presenter-notes').boundingBox())!;
    expect(Math.abs(again.height - after.height)).toBeLessThan(4);
  });

  test('each slide’s notes keep their place, and the wheel scrolls them', async ({ page }) => {
    await threeFrames(page);
    await presentWithAudience(page);
    await page.getByTestId('presenter-show-notes').click();
    const field = page.getByTestId('presenter-notes-field');
    const long = Array.from({ length: 40 }, (_, index) => `Line ${index + 1}`).join('\n');
    await field.fill(long);
    await field.evaluate((node) => (node.scrollTop = 0));

    // The wheel over the notes scrolls them, not the board.
    const box = (await field.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => field.evaluate((node) => node.scrollTop)).toBeGreaterThan(100);
    const kept = await field.evaluate((node) => node.scrollTop);

    // To the next slide and back: where it was.
    await page.getByTestId('slide-next-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 3');
    await page.getByTestId('slide-previous-big').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 3');
    await expect.poll(() => field.evaluate((node) => node.scrollTop)).toBe(kept);
  });

  test('on a phone on its side the notes sit down the right', async ({ page }) => {
    await threeFrames(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await presentWithAudience(page);
    await page.getByTestId('presenter-show-notes').click();
    const notes = page.getByTestId('presenter-notes');
    await expect(notes).toHaveAttribute('data-side', 'right');
    const box = (await notes.boundingBox())!;
    expect(box.x + box.width).toBeCloseTo(844, 0);
    expect(box.height).toBeGreaterThan(300);
  });

  test('the audience window zooms into the slide, and the next slide starts whole', async ({
    page,
  }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    const surround = () => middleFraction(audience, 'audience-canvas', SURROUND, 0.95);
    // Drawn first: before that all of the window is the dark surround.
    await expect.poll(surround).toBeLessThan(0.9);
    const whole = await surround();
    expect(whole).toBeGreaterThan(0.05);
    // The wheel zooms in: the slide fills more of the window, its dark surround less.
    await audience.mouse.move(640, 360);
    for (let turn = 0; turn < 6; turn += 1) await audience.mouse.wheel(0, -200);
    await expect.poll(surround).toBeLessThan(whole / 2);
    // It never zooms out past the slide's own size.
    for (let turn = 0; turn < 20; turn += 1) await audience.mouse.wheel(0, 400);
    await expect.poll(surround).toBeCloseTo(whole, 1);
    // Zoomed in again, the next slide starts whole.
    for (let turn = 0; turn < 6; turn += 1) await audience.mouse.wheel(0, -200);
    await expect.poll(surround).toBeLessThan(whole / 2);
    await page.getByTestId('slide-next-big').click();
    await expect.poll(surround).toBeCloseTo(whole, 1);
  });

  test('the audience window’s full-screen button leaves only the slide', async ({ page }) => {
    await threeFrames(page);
    const audience = await presentWithAudience(page);
    await audience.mouse.move(300, 300);
    await audience.getByTestId('audience-fullscreen').click();
    await expect
      .poll(() => audience.evaluate(() => Boolean(document.fullscreenElement)))
      .toBe(true);
    await audience.mouse.move(320, 320);
    await expect(audience.getByTestId('audience-fullscreen')).toHaveCount(0);
  });
});

// 26 November: the slides shared as a link; on the signed-out board, another tab.
test('a slides link in another tab shows the slide alone and follows the presenter', async ({
  page,
}) => {
  await threeFrames(page);
  await page.getByTestId('present-start').click();
  await page.getByTestId('watch-link-open').click();
  // The signed-out board says where its links work.
  await expect(page.getByTestId('watch-link-local')).toContainText('only in other tabs');
  const link = await page.getByTestId('watch-link-link').inputValue();
  await page.getByTestId('watch-link-done').click();

  const screen = await page.context().newPage();
  await screen.goto(link);
  const audience = screen.getByTestId('audience');
  await expect(audience).not.toHaveAttribute('data-frame', '');
  const first = (await audience.getAttribute('data-frame'))!;
  await expect
    .poll(() => middleFraction(screen, 'audience-canvas', '#ffffff'))
    .toBeGreaterThan(0.5);
  await page.keyboard.press('ArrowRight');
  await expect(audience).not.toHaveAttribute('data-frame', first);

  await page.getByTestId('present-stop').click();
  await expect(screen.getByTestId('audience-link-status')).toHaveText(/has ended/);
});

test('a slides link in another tab plays and pauses with the presenter, and shows the laser', async ({
  page,
}) => {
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

  const screen = await page.context().newPage();
  await screen.goto(link);
  await expect(screen.getByTestId('audience')).not.toHaveAttribute('data-frame', '');
  const there = screen.locator('audio[data-element-id]');
  await expect(there).toHaveCount(1);
  const playing = () => there.evaluate((node: HTMLMediaElement) => !node.paused);
  await page.bringToFront();
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(false);

  await page.getByTestId('tool-laser').click();
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(700, 320, { steps: 10 });
  await expect
    .poll(() =>
      screen.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-board-over]')!;
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        let painted = 0;
        for (let index = 3; index < data.length; index += 4) if (data[index]! > 40) painted += 1;
        return painted;
      }),
    )
    .toBeGreaterThan(100);
  await page.mouse.up();
});
