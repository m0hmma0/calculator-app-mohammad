import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { API, createBoard, KEYS, newAccount, signIn, tokenFor } from './accounts';

/**
 * Phase 9, the shared half: a presenter and a follower, a timer and a vote seen from
 * two windows, link previews fetched by the real Worker, the library carried from one
 * board to another, and a PDF's pages stored like any other picture.
 */

const layerItems = (page: Page) => page.getByTestId('layers').locator('li');
const geo = async (page: Page) => ({
  x: Number(await page.getByTestId('geo-x').innerText()),
  y: Number(await page.getByTestId('geo-y').innerText()),
  w: Number(await page.getByTestId('geo-w').innerText()),
  h: Number(await page.getByTestId('geo-h').innerText()),
});

/**
 * One board open in two windows: by the same person, or — `twoPeople` — by its owner
 * and someone they shared it with as an editor.
 */
async function twoWindows(browser: Browser, label: string, twoPeople = false) {
  const account = newAccount(label);
  const other = twoPeople ? newAccount(`${label}-b`) : account;
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const a = await contextA.newPage();
  const b = await contextB.newPage();
  await signIn(a, account);
  const boardId = await createBoard(a);
  if (twoPeople) {
    const shared = await fetch(`${API}/api/shares/board/${boardId}/people`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await tokenFor(account)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: `${other.uid}@example.test`, role: 'editor' }),
    });
    expect(shared.ok).toBe(true);
  }
  await signIn(b, other);
  await b.goto(`/b/${boardId}`);
  for (const page of [a, b]) {
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');
  }
  // Each sees the other — someone else, that is: the owner does not see their own other
  // window as a person on the board (27 November).
  if (twoPeople) await expect(b.getByTestId('peer-avatar').first()).toBeVisible();
  else await expect(b.getByTestId('peer-avatar')).toHaveCount(0);
  return {
    a,
    b,
    account,
    close: async () => {
      await contextA.close();
      await contextB.close();
    },
  };
}

async function drag(page: Page, tool: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(tool);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
}

/** As in rich.spec.ts: how much of an area is painted close to a colour. */
async function colourFraction(
  page: Page,
  colour: string,
  area: { x: number; y: number; w: number; h: number },
) {
  return page.evaluate(
    ([wanted, region]) => {
      const resolved = wanted.startsWith('--')
        ? getComputedStyle(document.documentElement).getPropertyValue(wanted).trim()
        : wanted;
      const probe = document.createElement('canvas').getContext('2d')!;
      probe.fillStyle = resolved;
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
          Math.round(region.w * dpr),
          Math.round(region.h * dpr),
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

/** Pastes text the way a person would: a paste event carrying it. */
async function pasteText(page: Page, text: string) {
  await page.evaluate((value) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', value);
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
  }, text);
}

/** The middle of the stage, as a page-space area. */
async function stageCentre(page: Page, w = 160, h = 100) {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  return {
    x: stage.x + stage.width / 2 - w / 2,
    y: stage.y + stage.height / 2 - h / 2,
    w,
    h,
  };
}

// Checklist item 1 — the gate, from the follower's side.
test('followers see the frame the presenter is on', async ({ browser }) => {
  const { a, b, close } = await twoWindows(browser, 'present', true);
  try {
    // Two frames side by side; only the first has a rectangle in it.
    await drag(a, 'KeyR', [170, 230], [230, 270]);
    await drag(a, 'KeyF', [100, 180], [300, 320]);
    await drag(a, 'KeyF', [400, 180], [600, 320]);
    await a.keyboard.press('Escape');
    await expect(layerItems(b)).toHaveCount(3);

    await a.getByTestId('present-start').click();
    await expect(a.getByTestId('presentation-counter')).toHaveText('1 / 2');

    // The follower's view fills with the first frame — its rectangle large in the middle.
    const centre = await stageCentre(b);
    await expect.poll(() => colourFraction(b, '--shape-1', centre)).toBeGreaterThan(0.9);

    // The presenter moves on; the follower goes with them.
    await a.keyboard.press('ArrowRight');
    await expect(a.getByTestId('presentation-counter')).toHaveText('2 / 2');
    await expect.poll(() => colourFraction(b, '--shape-1', centre)).toBeLessThan(0.01);
    await a.keyboard.press('ArrowLeft');
    await expect.poll(() => colourFraction(b, '--shape-1', centre)).toBeGreaterThan(0.9);

    await a.keyboard.press('Escape');
    await expect(b.getByTestId('peer-presenting')).toHaveCount(0);
  } finally {
    await close();
  }
});

// Asked for on 26 November: a follower can watch the presentation full screen, with
// no toolbar or anything else about the board, and gets the controls back after.
test('a follower watches full screen: the slide alone, and the controls back after', async ({
  browser,
}) => {
  const { a, b, close } = await twoWindows(browser, 'watch', true);
  try {
    // A wide slide, so its width decides how big it is shown.
    await drag(a, 'KeyR', [340, 220], [460, 280]);
    await drag(a, 'KeyF', [100, 200], [700, 300]);
    await a.keyboard.press('Escape');
    await expect(layerItems(b)).toHaveCount(2);
    await expect(b.getByTestId('watch-prompt')).toHaveCount(0);

    await a.getByTestId('present-start').click();
    const prompt = b.getByTestId('watch-prompt');
    await expect(prompt).toContainText('is presenting');
    // Not for the presenter.
    await expect(a.getByTestId('watch-prompt')).toHaveCount(0);

    await b.getByTestId('watch-fullscreen').click();
    await expect.poll(() => b.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    // Nothing but the board: no controls, no prompt, and the stage is the whole window.
    await expect(b.getByTestId('controls')).toBeHidden();
    await expect(prompt).toHaveCount(0);
    const size = b.viewportSize()!;
    const stage = (await b.getByTestId('stage').boundingBox())!;
    expect(stage.width).toBeCloseTo(size.width, 0);
    expect(stage.height).toBeCloseTo(size.height, 0);
    // The slide fills it, refitted to the bigger stage: its sides come out to the
    // margins, where the controls were.
    const centre = await stageCentre(b);
    await expect.poll(() => colourFraction(b, '--shape-1', centre)).toBeGreaterThan(0.9);
    const near = (x: number) => ({ x, y: size.height / 2 - 5, w: 10, h: 10 });
    await expect.poll(() => colourFraction(b, '--canvas-bg', near(40))).toBeGreaterThan(0.9);
    // Edge to edge, as the audience window shows it: no dark margin at the sides.
    const edge = (x: number) => ({ x, y: size.height / 2 - 5, w: 4, h: 10 });
    await expect.poll(() => colourFraction(b, '--canvas-bg', edge(1))).toBeGreaterThan(0.9);
    await expect
      .poll(() => colourFraction(b, '--canvas-bg', edge(size.width - 5)))
      .toBeGreaterThan(0.9);
    await expect
      .poll(() => colourFraction(b, '--canvas-bg', near(size.width - 50)))
      .toBeGreaterThan(0.9);

    // Out of full screen (Escape, or the browser's own way out): the controls come back.
    await b.evaluate(() => document.exitFullscreen());
    await expect(b.getByTestId('controls')).toBeVisible();
    await expect(prompt).toBeVisible();

    // Waved away, the prompt stays away for this presentation.
    await b.getByTestId('watch-dismiss').click();
    await expect(prompt).toHaveCount(0);

    // Watching again, then the presenter stops: full screen ends by itself.
    await a.getByTestId('present-stop').click();
    await a.getByTestId('present-start').click();
    await expect(prompt).toBeVisible();
    await b.getByTestId('watch-fullscreen').click();
    await expect.poll(() => b.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await a.getByTestId('present-stop').click();
    await expect.poll(() => b.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
    await expect(b.getByTestId('controls')).toBeVisible();
  } finally {
    await close();
  }
});

// Asked for on 26 November: one's own other window or device is left free while one
// presents — edit in one, present in the other — and "Follow me" sits on the slide
// controls, where it turns following off and on for everyone else.
test('one’s own other window is not made to follow; Follow me is on the slide controls', async ({
  browser,
}) => {
  const same = await twoWindows(browser, 'self-present');
  try {
    await drag(same.a, 'KeyF', [100, 180], [300, 320]);
    await same.a.keyboard.press('Escape');
    await expect(layerItems(same.b)).toHaveCount(1);
    await same.a.getByTestId('present-start').click();
    // While presenting, the people bar is there, with "On you" — but not one's own
    // other window, which is nobody else (27 November).
    await expect(same.a.getByTestId('spotlight')).toContainText('On you');
    await expect(same.a.getByTestId('peer-avatar')).toHaveCount(0);
    // The same account's other window: no following frame, no prompt, still editing.
    await same.b.waitForTimeout(1500);
    await expect(same.b.getByTestId('following-frame')).toHaveCount(0);
    await expect(same.b.getByTestId('watch-prompt')).toHaveCount(0);
    await drag(same.b, 'KeyR', [400, 400], [460, 440]);
    await expect(layerItems(same.b)).toHaveCount(2);
  } finally {
    await same.close();
  }

  const { a, b, close } = await twoWindows(browser, 'follow-toggle', true);
  try {
    await drag(a, 'KeyF', [100, 180], [300, 320]);
    await a.keyboard.press('Escape');
    await expect(layerItems(b)).toHaveCount(1);
    await a.getByTestId('present-start').click();
    await expect(b.getByTestId('following-frame')).toBeVisible();
    // The follower shows on the presenter's people bar, with the count.
    await expect(a.getByTestId('follows-you')).toBeVisible();
    await expect(a.getByTestId('follower-count')).toHaveText('1/1');
    // Off: the other person is let go, and the presentation carries on here.
    await a.getByTestId('spotlight').click();
    await expect(a.getByTestId('spotlight')).toHaveText('On me');
    await expect(b.getByTestId('following-frame')).toHaveCount(0);
    await expect(a.getByTestId('presentation-bar')).toBeVisible();
    // On again: they come back.
    await a.getByTestId('spotlight').click();
    await expect(b.getByTestId('following-frame')).toBeVisible();
  } finally {
    await close();
  }
});

// Presenter view on an account board: the audience window opens at the board's own
// address, takes the board from this window rather than the room, and is nobody new
// on the board. The notes are kept on the frame, in the room's copy too.
test('presenter view on an account board: the slides in a window of their own', async ({
  browser,
}) => {
  const { a, b, account, close } = await twoWindows(browser, 'audience', true);
  try {
    await drag(a, 'KeyR', [170, 230], [230, 270]);
    await drag(a, 'KeyF', [100, 180], [300, 320]);
    await drag(a, 'KeyF', [400, 180], [600, 320]);
    await a.keyboard.press('Escape');
    await expect(layerItems(b)).toHaveCount(3);
    const people = await b.getByTestId('peer-avatar').count();

    await a.getByTestId('present-start').click();
    const opened = a.context().waitForEvent('page');
    await a.getByTestId('present-audience').click();
    const audience = await opened;
    expect(new URL(audience.url()).pathname).toBe(new URL(a.url()).pathname);
    await expect(audience.getByTestId('audience')).toBeVisible();
    await expect(a.getByTestId('presentation-counter')).toHaveText('1 / 2');

    // The first slide's rectangle, large in the middle of the audience window.
    await expect
      .poll(() =>
        audience.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>(
            '[data-testid="audience-canvas"]',
          )!;
          const [r, g, bl] = canvas
            .getContext('2d')!
            .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
          return `${r},${g},${bl}`;
        }),
      )
      .not.toBe('255,255,255');
    await expect(audience.locator('button:visible')).toHaveCount(0);

    // Nobody new joined the board, and the follower sees no notes.
    await a.getByTestId('presenter-show-notes').click();
    await a.getByTestId('presenter-notes-field').fill('Only for the presenter');
    await a.getByTestId('slide-next-big').click();
    await expect(b.getByTestId('peer-avatar')).toHaveCount(people);
    await expect(b.getByTestId('presenter-notes')).toHaveCount(0);

    // Kept in the room: the presenter, in a browser that has never opened the board,
    // finds them there.
    await a.getByTestId('present-stop').click();
    await expect.poll(() => audience.isClosed()).toBe(true);
    await a.waitForTimeout(1500);
    const fresh = await browser.newContext();
    try {
      const again = await fresh.newPage();
      await signIn(again, account);
      await again.goto(new URL(a.url()).pathname);
      await expect(layerItems(again)).toHaveCount(3);
      await again.getByTestId('present-start').click();
      await again.getByTestId('presenter-show-notes').click();
      await expect(again.getByTestId('presenter-notes-field')).toHaveValue(
        'Only for the presenter',
      );
    } finally {
      await fresh.close();
    }
  } finally {
    await close();
  }
});

/** Starts the board's timer from the Insert menu with a length typed in. */
async function startTimer(page: Page, minutes: number, seconds: number) {
  await page.getByTestId('insert-menu').click();
  await page.getByTestId('timer-minutes').fill(String(minutes));
  await page.getByTestId('timer-seconds').fill(String(seconds));
  await page.getByTestId('timer-start').click();
}

// Checklist item 2.
test('a timer counts down on every screen and ends on all of them together', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { a, b, close } = await twoWindows(browser, 'timer');
  try {
    // A length in minutes and seconds, typed in.
    await startTimer(a, 0, 20);

    for (const page of [a, b]) {
      await expect(page.getByTestId('timer-display')).toHaveText(/^0:(20|1\d)$/);
    }
    // Both show the same time — they count to the same instant on the room's clock.
    const seconds = async (page: Page) => {
      const [minutes, secs] = (await page.getByTestId('timer-display').innerText()).split(':');
      return Number(minutes) * 60 + Number(secs);
    };
    const [left, right] = await Promise.all([seconds(a), seconds(b)]);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);

    // It runs out on both.
    for (const page of [a, b]) {
      await expect(page.getByTestId('timer-display')).toHaveText("Time's up", {
        timeout: 30_000,
      });
    }
    await expect(a.getByTestId('timer')).toHaveAttribute('data-state', 'done');
    await expect(b.getByTestId('timer')).toHaveAttribute('data-state', 'done');

    // Dismissed in one window, gone from the other.
    await b.getByTestId('timer-stop').click();
    await expect(a.getByTestId('timer')).toBeHidden();
  } finally {
    await close();
  }
});

test('the timer offers the lengths used last, newest first', async ({ browser }) => {
  const { a, b, close } = await twoWindows(browser, 'timer-recent');
  try {
    await startTimer(a, 5, 0);
    for (const page of [a, b]) {
      await expect(page.getByTestId('timer-display')).toHaveText(/^(5:00|4:5\d)$/);
    }
    await startTimer(a, 1, 30);
    await expect(b.getByTestId('timer-display')).toHaveText(/^(1:30|1:2\d)$/);

    // The two lengths used, the latest first; one click starts one again.
    await a.getByTestId('insert-menu').click();
    await expect(a.getByTestId('timer-recent-0')).toHaveText('1:30');
    await expect(a.getByTestId('timer-recent-1')).toHaveText('5:00');
    await expect(a.getByTestId('timer-recent-2')).toHaveCount(0);
    await a.getByTestId('timer-recent-1').click();
    await expect(b.getByTestId('timer-display')).toHaveText(/^(5:00|4:5\d)$/);

    // Still remembered after a reload, and the box starts at the latest length.
    await a.reload();
    await a.getByTestId('insert-menu').click();
    await expect(a.getByTestId('timer-recent-0')).toHaveText('5:00');
    await expect(a.getByTestId('timer-minutes')).toHaveValue('5');
    await expect(a.getByTestId('timer-seconds')).toHaveValue('0');
    await a.keyboard.press('Escape');

    await a.getByTestId('timer-stop').click();
    await expect(b.getByTestId('timer')).toBeHidden();
  } finally {
    await close();
  }
});

/** Two sticky notes, and their ids in the order they were placed. */
async function twoStickies(a: Page, b: Page) {
  for (const [x, y] of [
    [300, 300],
    [600, 300],
  ] as const) {
    await a.keyboard.press('KeyN');
    await a.mouse.click(x, y);
    await a.keyboard.type(`idea ${x}`);
    await a.keyboard.press('Escape');
  }
  await a.keyboard.press('Escape');
  await expect(layerItems(b)).toHaveCount(2);
  const ids = await a
    .getByTestId('layers')
    .locator('[data-testid^="layer-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')!.slice(6)));
  // The layer list is topmost first.
  return [ids[1]!, ids[0]!] as const;
}

async function startVote(page: Page) {
  await page.getByTestId('insert-menu').click();
  await page.getByTestId('vote-start').click();
}

// Checklist item 3.
test('dot votes from two people add up live on both screens', async ({ browser }) => {
  test.setTimeout(60_000);
  const { a, b, close } = await twoWindows(browser, 'vote', true);
  try {
    const [first, second] = await twoStickies(a, b);
    await startVote(a);
    await expect(a.getByTestId('votes-left')).toHaveText('3 dots left');
    await expect(b.getByTestId('votes-left')).toHaveText('3 dots left');

    // Both vote at once.
    await Promise.all([
      (async () => {
        await a.getByTestId(`vote-add-${first}`).click();
        await a.getByTestId(`vote-add-${first}`).click();
      })(),
      (async () => {
        await b.getByTestId(`vote-add-${first}`).click();
        await b.getByTestId(`vote-add-${second}`).click();
      })(),
    ]);
    for (const page of [a, b]) {
      await expect(page.getByTestId(`vote-count-${first}`)).toHaveText('3');
      await expect(page.getByTestId(`vote-count-${second}`)).toHaveText('1');
    }
    // Each has their own dots to spend.
    await expect(a.getByTestId('votes-left')).toHaveText('1 dot left');
    await expect(b.getByTestId('votes-left')).toHaveText('1 dot left');

    // Taking one back is seen everywhere too.
    await b.getByTestId(`vote-remove-${second}`).click();
    await expect(a.getByTestId(`vote-count-${second}`)).toHaveText('0');
    await expect(b.getByTestId('votes-left')).toHaveText('2 dots left');

    // Spending the last dot leaves the other person's untouched.
    await a.getByTestId(`vote-add-${second}`).click();
    await expect(a.getByTestId('votes-left')).toHaveText('0 dots left');
    await expect(a.getByTestId(`vote-add-${second}`)).toBeDisabled();
    await expect(b.getByTestId(`vote-add-${second}`)).toBeEnabled();

    // Closing the vote keeps the result and stops the voting.
    await a.getByTestId('insert-menu').click();
    await a.getByTestId('vote-end').click();
    await expect(b.getByTestId(`vote-add-${first}`)).toBeHidden();
    await expect(b.getByTestId(`vote-count-${first}`)).toHaveText('3');
    await expect(b.getByTestId('vote-status')).toHaveText('Voting closed');
  } finally {
    await close();
  }
});

test('one person voting from two windows keeps every dot, from one budget', async ({ browser }) => {
  test.setTimeout(60_000);
  const { a, b, close } = await twoWindows(browser, 'vote-same');
  try {
    const [first, second] = await twoStickies(a, b);
    await startVote(a);
    await Promise.all([
      (async () => {
        await a.getByTestId(`vote-add-${first}`).click();
        await a.getByTestId(`vote-add-${first}`).click();
      })(),
      b.getByTestId(`vote-add-${second}`).click(),
    ]);
    // Neither window's dots overwrote the other's.
    for (const page of [a, b]) {
      await expect(page.getByTestId(`vote-count-${first}`)).toHaveText('2');
      await expect(page.getByTestId(`vote-count-${second}`)).toHaveText('1');
      await expect(page.getByTestId('votes-left')).toHaveText('0 dots left');
    }
    // A dot given in one window can be taken back in the other.
    await b.getByTestId(`vote-remove-${first}`).click();
    await expect(a.getByTestId(`vote-count-${first}`)).toHaveText('1');
    await expect(a.getByTestId('votes-left')).toHaveText('1 dot left');
  } finally {
    await close();
  }
});

// Checklist item 4.
test.describe('pasted links', () => {
  test('a YouTube link becomes a video that plays in place', async ({ page }) => {
    await signIn(page, newAccount('video'));
    await createBoard(page);
    await pasteText(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    const video = page.getByTestId('embed-video');
    await expect(video).toBeVisible();
    await expect(video.locator('img')).toHaveAttribute('src', /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//);

    // One click on its play button, nothing more.
    await video.getByTestId('media-play').click();
    await expect(page.getByTestId('embed-player')).toHaveAttribute(
      'src',
      /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/,
    );
  });

  test('a video that was played can still be selected and deleted', async ({ page }) => {
    await signIn(page, newAccount('video-delete'));
    await createBoard(page);
    await pasteText(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const video = page.getByTestId('embed-video');
    await video.getByTestId('media-play').click();

    // Playing it hands the keyboard to the player.
    await page.getByTestId('embed-player').focus();
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');

    // The strip along its top is the board's: a press there selects it and takes the
    // keyboard back, so Delete works without reloading.
    await page.getByTestId('embed-grip').click();
    await expect(page.getByTestId('embed-title')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(video).toHaveCount(0);
  });

  test('an article link becomes a card with its title and picture', async ({ page }) => {
    await signIn(page, newAccount('card'));
    await createBoard(page);
    await pasteText(page, `${KEYS}/article`);

    // The picture is the page's own og:image, resolved against the page.
    await expect(page.getByTestId('embed-card-image').locator('img')).toHaveAttribute(
      'src',
      `${KEYS}/article.png`,
    );
    // The title is drawn on the card; the inspector reads it out.
    await expect(page.getByTestId('embed-title')).toHaveText('Workshops that work');
  });
});

// Checklist item 8.
test('a styled group saved to the library drops onto another board intact', async ({ page }) => {
  await signIn(page, newAccount('library'));
  await createBoard(page);

  // Two rectangles, one restyled, grouped.
  await drag(page, 'KeyR', [300, 300], [400, 380]);
  await page.getByRole('button', { name: 'Fill var(--shape-4)' }).click();
  await drag(page, 'KeyR', [450, 300], [520, 360]);
  await page.keyboard.press('ControlOrMeta+KeyA');
  await page.keyboard.press('ControlOrMeta+KeyG');
  await expect(layerItems(page)).toHaveText(['group']);
  const saved = await geo(page);

  await page.getByTestId('tools-menu').click();

  await page.getByTestId('library-menu').click();
  await page.getByTestId('library-name').fill('Starter kit');
  await page.getByTestId('library-save').click();
  await expect(page.getByTestId('library-insert-0')).toContainText('Starter kit');
  await expect(page.getByTestId('library-insert-0')).toContainText('3 items');
  await page.keyboard.press('Escape');

  // A different board.
  await page.goto('/');
  await createBoard(page);
  await expect(layerItems(page)).toHaveCount(0);
  await page.getByTestId('tools-menu').click();
  await page.getByTestId('library-menu').click();
  await page.getByTestId('library-insert-0').click();

  // The same group, the same size, the same colours.
  await expect(layerItems(page)).toHaveText(['group']);
  const dropped = await geo(page);
  expect({ w: dropped.w, h: dropped.h }).toEqual({ w: saved.w, h: saved.h });
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const all = { x: stage.x, y: stage.y, w: stage.width - 250, h: stage.height };
  await expect.poll(() => colourFraction(page, '--shape-4', all)).toBeGreaterThan(0.005);
  expect(await colourFraction(page, '--shape-1', all)).toBeGreaterThan(0.002);

  await page.keyboard.press('ControlOrMeta+Shift+KeyG');
  await expect(layerItems(page)).toHaveText(['rect', 'rect']);

  // It is still there after a reload, and can be removed.
  await page.reload();
  await page.getByTestId('tools-menu').click();
  await page.getByTestId('library-menu').click();
  await expect(page.getByTestId('library-insert-0')).toContainText('Starter kit');
  await page.getByTestId('library-remove-0').click();
  await expect(page.getByTestId('library-insert-0')).toBeHidden();
});

/** A small PDF, written out by hand: each page one coloured square. */
function makePdf(colours: [number, number, number][]): Buffer {
  const objects: string[] = [];
  const pageIds = colours.map((_, index) => 3 + index * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${colours.length} >>`;
  colours.forEach(([r, g, b], index) => {
    const pageId = pageIds[index]!;
    const stream = `${r} ${g} ${b} rg 50 50 200 200 re f`;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = body.length;
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = body.length;
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    body += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

// Checklist item 9, second half; since Phase 13 each page is also a numbered frame.
test('a PDF comes in as one stored picture per page, each in its own frame', async ({ page }) => {
  await signIn(page, newAccount('pdf'));
  await createBoard(page);
  await page.getByTestId('insert-menu').click();
  await page.getByTestId('insert-import').click();
  await page.getByTestId('import-file').setInputFiles({
    name: 'deck.pdf',
    mimeType: 'application/pdf',
    buffer: makePdf([
      [0.9, 0.1, 0.1],
      [0.1, 0.6, 0.2],
      [0.1, 0.2, 0.8],
    ]),
  });

  await expect(layerItems(page)).toHaveCount(6, { timeout: 20_000 });
  const names = await layerItems(page).allInnerTexts();
  expect(names.filter((name) => /image/i.test(name))).toHaveLength(3);
  expect(names.filter((name) => /frame/i.test(name))).toHaveLength(3);
  await expect(page.getByTestId('import-status')).toBeHidden();
  // Each page's picture is the page: the first page's red square is on the board.
  await page.keyboard.press('Shift+Digit1');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const all = { x: stage.x, y: stage.y, w: stage.width - 250, h: stage.height };
  await expect.poll(() => colourFraction(page, '#e61a1a', all)).toBeGreaterThan(0.002);
  await expect.poll(() => colourFraction(page, '#1a9933', all)).toBeGreaterThan(0.002);

  // And the pictures are stored, not just drawn: they survive a reload.
  await page.reload();
  await expect(layerItems(page)).toHaveCount(6);
  await page.keyboard.press('Shift+Digit1');
  await expect.poll(() => colourFraction(page, '#1a33cc', all)).toBeGreaterThan(0.002);
});

test('a celebration plays for everyone on the board, and ends by itself', async ({ browser }) => {
  const { a, b, close } = await twoWindows(browser, 'party');
  try {
    await a.getByTestId('insert-menu').click();
    await a.getByTestId('celebrate-confetti').click();
    for (const page of [a, b]) {
      await expect(page.getByTestId('celebration')).toHaveAttribute('data-effect', 'confetti');
    }
    await expect(b.getByTestId('celebration')).toHaveCount(0, { timeout: 8000 });

    // A new one, from the number pad, plays for the other window too.
    await a.keyboard.press('Numpad8');
    await expect(b.getByTestId('celebration')).toHaveAttribute('data-effect', 'fireworks');

    // While presenting too, number pad 2 is a drum roll — for the audience as well.
    await drag(a, 'KeyF', [200, 200], [500, 400]);
    await a.getByTestId('present-start').click();
    await a.keyboard.press('Numpad2');
    await expect(b.getByTestId('celebration')).toHaveAttribute('data-effect', 'drumroll');

    // Someone arriving afterwards does not get an old celebration replayed.
    await b.reload();
    await expect(b.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');
    await expect(b.getByTestId('celebration')).toHaveCount(0);
  } finally {
    await close();
  }
});

// Web pages, shared: a student uses the page; the teacher watches their page, then
// leads, and the student's page follows the teacher's.
test.describe('web pages with a class', () => {
  const lessonHtml = readFileSync(new URL('./fixtures/lesson.html', import.meta.url));
  const frameOf = (page: Page) => page.frameLocator('[data-testid="web-page"]');

  /** A real click at a thing's place on screen: the page is scaled with the board. */
  async function clickIn(page: Page, selector: string) {
    const frame = (await page.getByTestId('web-page').boundingBox())!;
    const inner = await frameOf(page)
      .locator(selector)
      .evaluate((node) => {
        const box = node.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: innerWidth };
      });
    const scale = frame.width / inner.width;
    await page.mouse.click(frame.x + inner.x * scale, frame.y + inner.y * scale);
  }

  test('the teacher watches a student’s page, and the student follows the teacher’s', async ({
    browser,
  }) => {
    test.slow();
    const teacherAccount = newAccount('teacher');
    const studentAccount = newAccount('student');
    const teacherContext = await browser.newContext();
    const studentContext = await browser.newContext();
    try {
      const teacher = await teacherContext.newPage();
      const student = await studentContext.newPage();
      await signIn(teacher, teacherAccount);
      const boardId = await createBoard(teacher);
      const shared = await fetch(`${API}/api/shares/board/${boardId}/people`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await tokenFor(teacherAccount)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: `${studentAccount.uid}@example.test`, role: 'answer' }),
      });
      expect(shared.ok).toBe(true);

      await teacher.getByTestId('insert-menu').click();
      await teacher.getByTestId('insert-import').click();
      await teacher
        .getByTestId('import-file')
        .setInputFiles({ name: 'lesson.html', mimeType: 'text/html', buffer: lessonHtml });
      await expect(frameOf(teacher).locator('h1')).toHaveText('Fractions');

      await signIn(student, studentAccount);
      await student.goto(`/b/${boardId}`);
      await expect(student.getByTestId('connection-status')).toHaveAttribute(
        'data-status',
        'connected',
      );
      // A student uses the page straight away, and the room keeps what they do.
      await expect(student.getByTestId('web-page')).toHaveAttribute('data-usable', 'true');
      await expect(frameOf(student).locator('h1')).toHaveText('Fractions');
      await clickIn(student, '#choices button:text-is("3/4")');
      await expect(frameOf(student).locator('#result')).toHaveText('Correct!');
      await clickIn(student, '#name');
      await student.keyboard.type('Sam');

      // The teacher watches: their page is the student's, live.
      await teacher.getByTestId('layers').locator('li').first().click();
      const watch = teacher.getByTestId('web-page-watch');
      await expect(watch.locator('option')).toHaveCount(2);
      await watch.selectOption(studentAccount.uid);
      await expect(teacher.getByTestId('web-page-watching')).toContainText('Watching');
      await expect(frameOf(teacher).locator('#result')).toHaveText('Correct!');
      await expect(frameOf(teacher).locator('#name')).toHaveValue('Sam');
      await clickIn(student, '#choices button:text-is("1/8")');
      await expect(frameOf(teacher).locator('#result')).toHaveText('Try again');
      await watch.selectOption('');

      // The teacher leads: the student's page follows the teacher's, and is not theirs
      // to use meanwhile.
      await clickIn(teacher, '#choices button:text-is("2/6")');
      await expect(frameOf(teacher).locator('#result')).toHaveText('Try again');
      await teacher.getByTestId('web-page-lead').click();
      await expect(student.getByTestId('web-page-following')).toBeVisible();
      await expect(student.getByTestId('web-page')).not.toHaveAttribute('data-usable', 'true');
      await expect(frameOf(student).locator('#choices .chosen')).toHaveText('2/6');
      await clickIn(teacher, '#choices button:text-is("3/4")');
      await expect(frameOf(student).locator('#choices .chosen')).toHaveText('3/4');

      // Leading ends: the student's own page is back, as they left it.
      await teacher.getByTestId('web-page-lead').click();
      await expect(student.getByTestId('web-page-following')).toHaveCount(0);
      await expect(frameOf(student).locator('#choices .chosen')).toHaveText('1/8');
      await expect(frameOf(student).locator('#name')).toHaveValue('Sam');

      // And after a reload, from the room.
      await student.waitForTimeout(1500);
      await student.reload();
      await expect(frameOf(student).locator('#name')).toHaveValue('Sam');
      await expect(frameOf(student).locator('#choices .chosen')).toHaveText('1/8');
    } finally {
      await teacherContext.close();
      await studentContext.close();
    }
  });

  // 6 December: a student "On me" saw the teacher's laser drift off the words on a page
  // the teacher had scrolled, more the further down — their copy stayed where it was,
  // and a phone lays the same page out taller.
  test('a student On me sees a page scrolled where the teacher’s is, the same words in the middle', async ({
    browser,
  }) => {
    test.slow();
    // Taller lines on a phone (a touch screen), as different fonts would make them.
    const longPage = `<!doctype html><html><head><style>
      body { margin: 0; font: 16px sans-serif; }
      p { margin: 0; line-height: 24px; }
      @media (pointer: coarse) { p { line-height: 37px; } }
    </style></head><body>${Array.from({ length: 200 }, (_, i) => `<p>Line ${i + 1}</p>`).join('')}</body></html>`;
    const teacherAccount = newAccount('scroller');
    const studentAccount = newAccount('scrolled');
    const teacherContext = await browser.newContext();
    const studentContext = await browser.newContext({ hasTouch: true });
    try {
      const teacher = await teacherContext.newPage();
      const student = await studentContext.newPage();
      await signIn(teacher, teacherAccount);
      const boardId = await createBoard(teacher);
      const shared = await fetch(`${API}/api/shares/board/${boardId}/people`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await tokenFor(teacherAccount)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: `${studentAccount.uid}@example.test`, role: 'answer' }),
      });
      expect(shared.ok).toBe(true);
      await teacher.getByTestId('insert-menu').click();
      await teacher.getByTestId('insert-import').click();
      await teacher.getByTestId('import-file').setInputFiles({
        name: 'long.html',
        mimeType: 'text/html',
        buffer: Buffer.from(longPage),
      });
      await expect(frameOf(teacher).locator('p').first()).toHaveText('Line 1');

      await signIn(student, studentAccount);
      await student.goto(`/b/${boardId}`);
      await expect(frameOf(student).locator('p').first()).toHaveText('Line 1');
      await teacher.getByTestId('spotlight').click();
      await expect(student.getByTestId('peer-avatar').first()).toBeVisible();

      // What sits in the middle of each copy of the page.
      const middle = (page: Page) =>
        frameOf(page)
          .locator('body')
          .evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.textContent);
      const scrolled = (page: Page) =>
        frameOf(page)
          .locator('body')
          .evaluate(() => document.scrollingElement!.scrollTop);

      // Where a page stops, once the wheel's smooth scrolling has finished gliding.
      const settled = async (page: Page) => {
        let last = -1;
        for (let tries = 0; tries < 40; tries += 1) {
          const now = await scrolled(page);
          if (now === last) return now;
          last = now;
          await page.waitForTimeout(150);
        }
        return last;
      };

      // The teacher scrolls well down their page, with the wheel over it.
      const box = (await teacher.getByTestId('web-page').boundingBox())!;
      await teacher.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height, 400) / 2);
      for (let turn = 0; turn < 6; turn += 1) await teacher.mouse.wheel(0, 500);
      await expect.poll(() => scrolled(teacher)).toBeGreaterThan(1500);
      await settled(teacher);
      const wanted = await middle(teacher);
      expect(wanted).toMatch(/^Line \d+$/);
      // The student's page follows, to the same words, though its lines are taller.
      await expect.poll(() => middle(student), { timeout: 10_000 }).toBe(wanted);
      expect(await settled(student)).toBeGreaterThan((await settled(teacher)) * 1.3);

      // Back up a little: the student's page comes too.
      await teacher.mouse.wheel(0, -700);
      await expect.poll(() => middle(teacher)).not.toBe(wanted);
      await settled(teacher);
      const after = await middle(teacher);
      await expect.poll(() => middle(student), { timeout: 10_000 }).toBe(after);
    } finally {
      await teacherContext.close();
      await studentContext.close();
    }
  });
});
