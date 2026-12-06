import { expect, test, type Browser, type Page } from '@playwright/test';
import { colorFor, MAX_FRAME_BYTES } from '../../shared/collab';
import { API, createBoard, newAccount, signIn, tokenFor } from './accounts';

/**
 * Phase 7: two windows on one board, each a separate browser context — separate
 * storage, separate socket, exactly as two devices would be. Everything goes through
 * the real Worker and the board's real room.
 */

const layers = (page: Page) => page.getByTestId('layers').locator('li');

/** Shares a board with someone else as an editor, through the API. */
async function shareAsEditor(
  owner: { uid: string; name: string },
  boardId: string,
  other: { uid: string },
) {
  const shared = await fetch(`${API}/api/shares/board/${boardId}/people`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await tokenFor(owner)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: `${other.uid}@example.test`, role: 'editor' }),
  });
  expect(shared.ok).toBe(true);
}

async function twoWindows(browser: Browser, label: string, twoPeople = true) {
  const account = newAccount(label);
  // Two people, as two devices would usually be: one's own other window is never made
  // to follow (26 November), and the owner does not see it as someone else (27 November).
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
  // Each sees the other.
  await expect(a.getByTestId('peer-avatar').first()).toBeVisible();
  await expect(b.getByTestId('peer-avatar').first()).toBeVisible();

  return {
    account,
    boardId,
    a,
    b,
    contextA,
    contextB,
    close: async () => {
      await contextA.close();
      await contextB.close();
    },
  };
}

async function drawRect(page: Page, from: [number, number], to: [number, number], tool = 'KeyR') {
  await page.keyboard.press(tool);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 4 });
  await page.mouse.up();
}

async function geometry(page: Page, id: string) {
  await page.getByTestId(`layer-${id}`).click();
  return {
    x: Number(await page.getByTestId('geo-x').innerText()),
    y: Number(await page.getByTestId('geo-y').innerText()),
  };
}

test('dropping leaves frame items loose and manual grouping synchronizes across editors', async ({
  browser,
}) => {
  const { a, b, close } = await twoWindows(browser, 'frame-group');
  try {
    await drawRect(a, [320, 240], [560, 460], 'KeyF');
    await drawRect(a, [140, 280], [220, 340]);
    await expect(layers(b)).toHaveText(['rect', 'frame']);
    await layers(b).first().getByRole('button').click();
    const x = b.getByTestId('geo-x');
    const before = Number(await x.innerText());

    await a.keyboard.down('Control');
    await a.mouse.move(180, 310);
    await a.mouse.down();
    await a.mouse.move(400, 310, { steps: 8 });
    await a.mouse.up();
    await a.keyboard.up('Control');
    await expect(x).toHaveText(String(before + 220));
    await expect(layers(b)).toHaveText(['rect', 'frame']);
    await a.keyboard.press('ControlOrMeta+KeyA');
    await a.getByTestId('group').click();
    await expect(layers(b)).toHaveText(['frame']);
    await expect(b.getByTestId('ungroup')).toBeEnabled();
    await b.getByTestId('ungroup').click();
    await expect(layers(a)).toHaveText(['rect', 'frame']);
  } finally {
    await close();
  }
});

async function layerIds(page: Page) {
  return page
    .getByTestId('layers')
    .locator('[data-testid^="layer-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')!.slice(6)).sort());
}

/** Fraction of the canvas close to a colour. */
async function colourFraction(
  page: Page,
  hex: string,
  area?: { x: number; y: number; w: number; h: number },
) {
  return page.evaluate(
    ([target, region]) => {
      const rgb = [1, 3, 5].map((index) => parseInt(target.slice(index, index + 2), 16));
      // What is on screen: the board, and the canvas over web pages (laser, selection).
      const board = document.querySelector<HTMLCanvasElement>('[data-testid="board-canvas"]')!;
      const over = document.querySelector<HTMLCanvasElement>('[data-testid="board-over"]');
      const canvas = document.createElement('canvas');
      canvas.width = board.width;
      canvas.height = board.height;
      canvas.getContext('2d')!.drawImage(board, 0, 0);
      if (over && over.width === board.width) canvas.getContext('2d')!.drawImage(over, 0, 0);
      const bounds = board.getBoundingClientRect();
      const dpr = canvas.width / bounds.width;
      const box = region ?? { x: bounds.left, y: bounds.top, w: bounds.width, h: bounds.height };
      const data = canvas
        .getContext('2d')!
        .getImageData(
          Math.round((box.x - bounds.left) * dpr),
          Math.round((box.y - bounds.top) * dpr),
          Math.round(box.w * dpr),
          Math.round(box.h * dpr),
        ).data;
      let near = 0;
      for (let index = 0; index < data.length; index += 4) {
        const distance =
          Math.abs(data[index]! - rgb[0]!) +
          Math.abs(data[index + 1]! - rgb[1]!) +
          Math.abs(data[index + 2]! - rgb[2]!);
        if (distance < 60) near += 1;
      }
      return near / (data.length / 4);
    },
    [hex, area ?? null] as const,
  );
}

/** Ink on the canvas inside a page-space rectangle: anything far from the background. */
async function inkIn(page: Page, area: { x: number; y: number; w: number; h: number }) {
  return page.evaluate((region) => {
    const board = document.querySelector<HTMLCanvasElement>('[data-testid="board-canvas"]')!;
    const over = document.querySelector<HTMLCanvasElement>('[data-testid="board-over"]');
    const canvas = document.createElement('canvas');
    canvas.width = board.width;
    canvas.height = board.height;
    canvas.getContext('2d')!.drawImage(board, 0, 0);
    if (over && over.width === board.width) canvas.getContext('2d')!.drawImage(over, 0, 0);
    const bounds = board.getBoundingClientRect();
    const dpr = canvas.width / bounds.width;
    const probe = document.createElement('canvas').getContext('2d')!;
    probe.fillStyle = getComputedStyle(document.documentElement)
      .getPropertyValue('--canvas-bg')
      .trim();
    probe.fillRect(0, 0, 1, 1);
    const [br, bg, bb] = probe.getImageData(0, 0, 1, 1).data;
    const data = canvas
      .getContext('2d')!
      .getImageData(
        Math.round((region.x - bounds.left) * dpr),
        Math.round((region.y - bounds.top) * dpr),
        Math.round(region.w * dpr),
        Math.round(region.h * dpr),
      ).data;
    let ink = 0;
    for (let index = 0; index < data.length; index += 4) {
      const distance =
        Math.abs(data[index]! - br!) +
        Math.abs(data[index + 1]! - bg!) +
        Math.abs(data[index + 2]! - bb!);
      if (distance > 90) ink += 1;
    }
    return ink / (data.length / 4);
  }, area);
}

test.describe('two windows on one board', () => {
  // Checklist items 1, 2 and 3.
  test('drawing, pointers and selections show up in the other window', async ({ browser }) => {
    const { a, b, account, close } = await twoWindows(browser, 'live');

    // 1. A shape drawn in one window appears in the other.
    await drawRect(a, [380, 300], [520, 400]);
    await expect(layers(b)).toHaveCount(1, { timeout: 3000 });

    // 2. A's pointer is in B's window, labelled, in A's colour.
    await a.mouse.move(600, 420);
    await a.mouse.move(640, 440, { steps: 3 });
    const cursor = b.getByTestId('peer-cursor');
    await expect(cursor).toBeVisible();
    await expect(cursor).toContainText(`Person live`);
    expect(
      await cursor
        .locator('span')
        .first()
        .evaluate((node) => getComputedStyle(node).backgroundColor),
    ).toBe(
      await b.evaluate((hex) => {
        const probe = document.createElement('span');
        probe.style.color = hex;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      }, colorFor(account.uid)),
    );

    // 3. What A selects is outlined in B's window, with A's name on it.
    const [id] = await layerIds(a);
    await a.getByTestId(`layer-${id}`).click();
    const halo = b.getByTestId('peer-selection');
    await expect(halo).toBeVisible();
    await expect(halo).toContainText('Person live');

    await close();
  });

  // Checklist item 4 — part of the gate.
  test('both dragging the same shape at once: one result, no duplicate, no freeze', async ({
    browser,
  }) => {
    const { a, b, close } = await twoWindows(browser, 'tug');
    await drawRect(a, [400, 300], [520, 400]);
    await expect(layers(b)).toHaveCount(1);
    const [id] = await layerIds(a);

    for (const page of [a, b]) {
      await page.keyboard.press('KeyV');
      await page.mouse.move(460, 350);
      await page.mouse.down();
    }
    for (let step = 1; step <= 12; step += 1) {
      await a.mouse.move(460 + step * 12, 350);
      await b.mouse.move(460, 350 + step * 10);
    }
    await a.mouse.up();
    await b.mouse.up();

    // Still one shape in each window, and both agree where it ended up.
    await expect(layers(a)).toHaveCount(1);
    await expect(layers(b)).toHaveCount(1);
    await expect
      .poll(async () => JSON.stringify(await geometry(a, id!)), { timeout: 5000 })
      .toBe(JSON.stringify(await geometry(b, id!)));
    await expect
      .poll(async () => JSON.stringify(await geometry(b, id!)))
      .toBe(JSON.stringify(await geometry(a, id!)));

    // And neither froze: both can keep working.
    await drawRect(b, [200, 500], [280, 560], 'KeyO');
    await expect(layers(a)).toHaveCount(2);

    await close();
  });

  // Checklist item 5.
  test('both typing in the same note: every character from both survives', async ({ browser }) => {
    const { a, b, close } = await twoWindows(browser, 'type');

    await a.keyboard.press('KeyN');
    await a.mouse.click(500, 380);
    await expect(a.getByTestId('text-editor')).toBeVisible();
    await a.keyboard.type('Start ');
    await a.keyboard.press('Escape');
    await expect(layers(b)).toHaveCount(1);

    // Both open the note…
    for (const page of [a, b]) {
      await page.keyboard.press('KeyV');
      await page.mouse.dblclick(500, 380);
      await expect(page.getByTestId('text-editor')).toBeVisible();
      await page.keyboard.press('End');
    }
    await expect
      .poll(() => b.getByTestId('text-editor').evaluate((node) => node.textContent))
      .toBe('Start ');

    // …and type at the same time.
    await Promise.all([
      a.keyboard.type('AAAAAA', { delay: 35 }),
      b.keyboard.type('bbbbbb', { delay: 35 }),
    ]);

    const settled = async (page: Page) =>
      page.getByTestId('text-editor').evaluate((node) => node.textContent ?? '');
    await expect.poll(async () => (await settled(a)).length, { timeout: 5000 }).toBe(18);
    await expect.poll(async () => settled(b)).toBe(await settled(a));
    const text = await settled(a);
    expect(text.startsWith('Start ')).toBe(true);
    expect([...text].filter((char) => char === 'A')).toHaveLength(6);
    expect([...text].filter((char) => char === 'b')).toHaveLength(6);

    await close();
  });

  // Checklist item 6 — part of the gate.
  test('undo takes back only your own change', async ({ browser }) => {
    const { a, b, close } = await twoWindows(browser, 'undo');

    await drawRect(a, [300, 300], [400, 380]);
    await expect(layers(b)).toHaveCount(1);
    const [mine] = await layerIds(a);

    await drawRect(b, [600, 300], [700, 380], 'KeyO');
    await expect(layers(a)).toHaveCount(2);
    const theirs = (await layerIds(b)).find((id) => id !== mine)!;

    await a.keyboard.press('Escape');
    await a.keyboard.press('ControlOrMeta+KeyZ');

    for (const page of [a, b]) {
      await expect(page.getByTestId(`layer-${mine}`)).toHaveCount(0);
      await expect(page.getByTestId(`layer-${theirs}`)).toHaveCount(1);
    }
    await close();
  });

  // Checklist item 7 — part of the gate.
  test('work done offline merges when the connection comes back', async ({ browser }) => {
    const { a, b, contextA, close } = await twoWindows(browser, 'offline');

    await contextA.setOffline(true);
    await expect(a.getByTestId('connection-status')).toHaveAttribute('data-status', 'offline');
    await expect(a.getByTestId('status-offline')).toBeVisible();

    // Both keep working, apart.
    await drawRect(a, [300, 300], [380, 360]);
    await drawRect(a, [300, 420], [380, 480], 'KeyO');
    await drawRect(b, [600, 300], [680, 360]);
    await expect(layers(a)).toHaveCount(2);
    await expect(layers(b)).toHaveCount(1);

    await contextA.setOffline(false);
    await expect(a.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');

    // Everything from both sides, in both windows.
    await expect(layers(a)).toHaveCount(3, { timeout: 5000 });
    await expect(layers(b)).toHaveCount(3);
    expect(await layerIds(a)).toEqual(await layerIds(b));

    await close();
  });

  /**
   * What actually happens when wifi drops: often no "offline" event at all, and both
   * sockets — two windows on one laptop — stay open in name only. Here every frame
   * in both directions is silently dropped, and the browser is never told.
   */
  test('a connection that dies silently is noticed, and both windows catch up without a reload', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const account = newAccount('silent');
    const line = { cut: false };
    const contexts = [await browser.newContext(), await browser.newContext()];
    for (const context of contexts) {
      await context.routeWebSocket(/\/room$/, (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((message) => {
          if (!line.cut) server.send(message);
        });
        server.onMessage((message) => {
          if (!line.cut) socket.send(message);
        });
      });
    }
    const [a, b] = [await contexts[0]!.newPage(), await contexts[1]!.newPage()];
    await signIn(a, account);
    const boardId = await createBoard(a);
    await signIn(b, account);
    await b.goto(`/b/${boardId}`);
    for (const page of [a, b]) {
      await expect(page.getByTestId('connection-status')).toHaveAttribute(
        'data-status',
        'connected',
      );
    }

    // A healthy line stays Live: the room answers every ping.
    const watch = (page: Page) =>
      page.evaluate(() => {
        const seen: string[] = [];
        const node = document.querySelector('[data-testid="connection-status"]')!;
        new MutationObserver(() => seen.push(node.getAttribute('data-status')!)).observe(node, {
          attributes: true,
        });
        (window as unknown as { statuses: string[] }).statuses = seen;
      });
    const statuses = (page: Page) =>
      page.evaluate(() => (window as unknown as { statuses: string[] }).statuses);
    await watch(a);
    await a.waitForTimeout(22_000);
    expect(await statuses(a)).toEqual([]);

    // The line goes dead. Nothing tells either browser.
    line.cut = true;
    await drawRect(a, [300, 300], [400, 380]);
    expect(await a.evaluate(() => navigator.onLine)).toBe(true);

    // Both notice on their own, within a ping and its timeout.
    for (const page of [a, b]) {
      await expect(page.getByTestId('connection-status')).not.toHaveAttribute(
        'data-status',
        'connected',
        { timeout: 20_000 },
      );
      await expect(page.getByTestId('status-reconnecting')).toBeVisible();
    }

    // The line comes back: both reconnect, and B has A's shape — no reload.
    line.cut = false;
    for (const page of [a, b]) {
      await expect(page.getByTestId('connection-status')).toHaveAttribute(
        'data-status',
        'connected',
        { timeout: 30_000 },
      );
    }
    await expect(layers(b)).toHaveCount(1);
    expect(await layerIds(b)).toEqual(await layerIds(a));

    for (const context of contexts) await context.close();
  });

  // Checklist item 8.
  test("the laser shows on everyone's screen, in its owner's colour", async ({ browser }) => {
    const { a, b, account, close } = await twoWindows(browser, 'laser');
    const colour = colorFor(account.uid);

    await a.keyboard.press('KeyK');
    await a.mouse.move(300, 300);
    await a.mouse.down();
    const sweep = async () => {
      for (let step = 0; step < 20; step += 1) await a.mouse.move(300 + step * 20, 300 + step * 8);
    };
    await sweep();
    await expect.poll(() => colourFraction(b, colour), { timeout: 3000 }).toBeGreaterThan(0.0005);
    await a.mouse.up();

    // …and it fades there too.
    await expect.poll(() => colourFraction(b, colour), { timeout: 10_000 }).toBe(0);
    await close();
  });

  // Checklist item 9.
  test('following someone keeps your view on theirs, until you move it', async ({ browser }) => {
    const { a, b, close } = await twoWindows(browser, 'follow', true);

    // B opens A's card and follows; a thin frame in A's colour says so, nothing more.
    await b.getByTestId('peer-avatar').first().click();
    await expect(b.getByTestId('peer-follow-status')).toHaveText('Not following anyone');
    await b.getByTestId('peer-follow').click();
    await expect(b.getByTestId('following-frame')).toBeVisible();
    await expect(b.getByText(/^Following /)).toHaveCount(0);

    // A can tell: an eye on B's avatar, and B's card says so.
    await expect(a.getByTestId('follows-you')).toBeVisible();
    await a.getByTestId('peer-avatar').first().click();
    await expect(a.getByTestId('peer-follow-status')).toHaveText('Following you');
    await a.keyboard.press('Escape');

    // A zooms in; B's view follows.
    await a.mouse.move(500, 400);
    for (let step = 0; step < 4; step += 1) await a.keyboard.press('Equal');
    const zoomA = await a.getByTestId('zoom-readout').innerText();
    expect(zoomA).not.toBe('100%');
    await expect(b.getByTestId('zoom-readout')).toHaveText(zoomA);

    // B takes the wheel: following stops, and A sees that too.
    await b.keyboard.press('Escape');
    await b.mouse.move(500, 400);
    await b.mouse.wheel(0, 200);
    await expect(b.getByTestId('following-frame')).toHaveCount(0);
    await expect(a.getByTestId('follows-you')).toHaveCount(0);

    // "On me" brings everyone along without them having to ask, and counts them.
    await expect(a.getByTestId('spotlight')).toHaveText('On me');
    await a.getByTestId('spotlight').click();
    await expect(a.getByTestId('spotlight')).toContainText('On you');
    await expect(b.getByTestId('following-frame')).toBeVisible();
    await expect(a.getByTestId('follower-count')).toHaveText('1/1');

    // Since 27 November it cannot be left: B may zoom about, and still follows…
    const zoomed = await a.getByTestId('zoom-readout').innerText();
    await expect(b.getByTestId('zoom-readout')).toHaveText(zoomed);
    await b.mouse.move(500, 400);
    await b.keyboard.press('Equal');
    await b.keyboard.press('Equal');
    await expect(b.getByTestId('zoom-readout')).not.toHaveText(zoomed);
    await expect(b.getByTestId('following-frame')).toBeVisible();
    await expect(a.getByTestId('follower-count')).toHaveText('1/1');
    // A pointing about (without moving the view) leaves B's zoom as B set it.
    const ownZoom = await b.getByTestId('zoom-readout').innerText();
    await a.mouse.move(300, 300);
    await a.mouse.move(600, 400, { steps: 5 });
    await expect(b.getByTestId('peer-cursor')).toHaveCount(1);
    await expect(b.getByTestId('zoom-readout')).toHaveText(ownZoom);
    // …and cannot stop following from A's card.
    await b.getByTestId('peer-avatar').first().click();
    await expect(b.getByTestId('peer-follow')).toBeDisabled();
    await b.keyboard.press('Escape');
    // When A moves, B is brought back to A's view.
    await a.keyboard.press('Minus');
    const moved = await a.getByTestId('zoom-readout').innerText();
    await expect(b.getByTestId('zoom-readout')).toHaveText(moved);
    await close();
  });

  test('a pointer that stops moving hides after two seconds, and shows again when it moves', async ({
    browser,
  }) => {
    const { a, b, close } = await twoWindows(browser, 'idle-cursor', true);
    await b.mouse.move(400, 300);
    await b.mouse.move(420, 310);
    await expect(a.getByTestId('peer-cursor')).toHaveCount(1);
    await a.waitForTimeout(2800);
    await expect(a.getByTestId('peer-cursor')).toHaveCount(0);
    await b.mouse.move(500, 360);
    await expect(a.getByTestId('peer-cursor')).toHaveCount(1);
    await close();
  });

  test('one person can be put "On me" alone, and let go', async ({ browser }) => {
    const { a, b, close } = await twoWindows(browser, 'summon', true);
    await expect(b.getByTestId('following-frame')).toHaveCount(0);
    // A opens B's card: "On me", for B alone.
    await a.getByTestId('peer-avatar').first().click();
    await a.getByTestId('peer-summon').click();
    await expect(a.getByTestId('peer-summon')).toHaveAttribute('aria-checked', 'true');
    await expect(b.getByTestId('following-frame')).toBeVisible();
    await expect(a.getByTestId('follows-you')).toBeVisible();
    // Everyone was not asked: A's own button is still "On me".
    await expect(a.getByTestId('spotlight')).toHaveText('On me');
    // Let go.
    await a.getByTestId('peer-summon').click();
    await expect(b.getByTestId('following-frame')).toHaveCount(0);
    await close();
  });

  test('a phone following a desktop sees all of its view, and its edges can be shown', async ({
    browser,
  }) => {
    const account = newAccount('phone');
    // Someone else's phone: one's own is never made to follow (26 November).
    const other = newAccount('phone-b');
    const desk = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const phone = await browser.newContext({ viewport: { width: 390, height: 700 } });
    const a = await desk.newPage();
    const b = await phone.newPage();
    await signIn(a, account);
    const boardId = await createBoard(a);
    const shared = await fetch(`${API}/api/shares/board/${boardId}/people`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await tokenFor(account)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: `${other.uid}@example.test`, role: 'editor' }),
    });
    expect(shared.ok).toBe(true);
    await signIn(b, other);
    await b.goto(`/b/${boardId}`);
    for (const page of [a, b]) {
      await expect(page.getByTestId('connection-status')).toHaveAttribute(
        'data-status',
        'connected',
      );
    }

    // Two marks near opposite corners of the desktop's screen, in different colours.
    await drawRect(a, [40, 110], [110, 160]);
    await drawRect(a, [900, 580], [970, 630]);
    await a.getByRole('button', { name: 'Fill var(--shape-4)' }).click();
    await a.keyboard.press('Escape');
    await expect(layers(b)).toHaveCount(2);

    await a.getByTestId('spotlight').click();
    await expect(b.getByTestId('following-frame')).toBeVisible();
    // Both corners are on the phone's screen: it shows the whole desktop view.
    await expect.poll(() => colourFraction(b, '#5b6be8')).toBeGreaterThan(0.0004);
    await expect.poll(() => colourFraction(b, '#c2456b')).toBeGreaterThan(0.0004);

    // The presenter outlines the phone's screen on their board.
    await a.getByTestId('peer-avatar').first().click();
    await expect(a.getByTestId('peer-follow-status')).toHaveText('Following you');
    await a.getByTestId('peer-outline').click();
    const outline = a.locator('[data-testid^="peer-outline-"]');
    await expect(outline).toBeVisible();
    const box = (await outline.boundingBox())!;
    const phoneStage = (await b.getByTestId('stage').boundingBox())!;
    // The outline has the phone screen's shape.
    expect(box.width / box.height).toBeCloseTo(phoneStage.width / phoneStage.height, 1);
    await a.getByTestId('peer-outline').click();
    await expect(outline).toHaveCount(0);

    await desk.close();
    await phone.close();
  });

  test('cursor chat: press /, type, and it appears by your pointer for everyone', async ({
    browser,
  }) => {
    const { a, b, close } = await twoWindows(browser, 'chat');
    await a.mouse.move(500, 400);
    await a.keyboard.press('Slash');
    await expect(a.getByTestId('chat-input')).toBeFocused();
    await a.keyboard.type('look here');
    await expect(b.getByTestId('peer-chat')).toHaveText('look here');
    await a.keyboard.press('Enter');
    // It lingers long enough to read, then goes.
    await expect(b.getByTestId('peer-chat')).toHaveText('look here');
    await expect(b.getByTestId('peer-chat')).toHaveCount(0, { timeout: 8000 });
    await close();
  });
});

test.describe('a large board', () => {
  test('5,000 shapes travel through the room in pieces and arrive whole', async ({
    browser,
    request,
  }) => {
    const { a, b, account, boardId, close } = await twoWindows(browser, 'large');
    const total = (page: Page) =>
      page.getByTestId('stat-visible').evaluate((node) => node.textContent!.split('/')[1]!.trim());

    for (const page of [a, b]) {
      await page.keyboard.press('ControlOrMeta+KeyK');
      await page.getByTestId('command-dev-panel').click();
    }
    await a.getByTestId('load-5000').click();
    await expect.poll(() => total(b), { timeout: 20_000 }).toBe('5,000');

    // The board really is bigger than one message can carry, so it was split.
    const auth = { authorization: `Bearer ${await tokenFor(account)}` };
    await expect
      .poll(
        async () =>
          (
            await (
              await request.get(`${API}/api/boards/${boardId}/snapshot`, { headers: auth })
            ).body()
          ).length,
        { timeout: 15_000 },
      )
      .toBeGreaterThan(MAX_FRAME_BYTES);

    // A third window, starting from nothing, gets all of it from the room.
    const third = await browser.newContext();
    const c = await third.newPage();
    await signIn(c, account);
    await c.goto(`/b/${boardId}`);
    // The palette's keys belong to the board, so the board has to be there first.
    await expect(c.getByTestId('board-canvas')).toBeVisible();
    await c.keyboard.press('ControlOrMeta+KeyK');
    await c.getByTestId('command-dev-panel').click();
    await expect.poll(() => total(c), { timeout: 20_000 }).toBe('5,000');
    await third.close();
    await close();
  });
});

test.describe('version history', () => {
  // Checklist items 10 and 11.
  test('scrubbing rewinds the board; restoring brings both windows back; nothing is lost', async ({
    browser,
  }) => {
    const { a, b, close } = await twoWindows(browser, 'history');
    const first = { x: 300, y: 300, w: 100, h: 80 };
    const second = { x: 600, y: 300, w: 100, h: 80 };

    await drawRect(a, [first.x, first.y], [first.x + first.w, first.y + first.h]);
    await expect(layers(b)).toHaveCount(1);

    // Name this moment.
    await a.getByTestId('tools-menu').click();
    await a.getByTestId('open-history').click();
    await a.getByTestId('checkpoint-name').fill('One box');
    await a.getByTestId('save-checkpoint').click();
    await expect(a.getByTestId('checkpoints')).toContainText('One box');
    await a.getByTestId('close-history').click();

    await drawRect(a, [second.x, second.y], [second.x + second.w, second.y + second.h], 'KeyO');
    await expect(layers(b)).toHaveCount(2);
    const inset = (box: typeof first) => ({
      x: box.x + 10,
      y: box.y + 10,
      w: box.w - 20,
      h: box.h - 20,
    });
    const shapeInk = (page: Page, box: typeof first) => inkIn(page, inset(box));
    expect(await shapeInk(a, second)).toBeGreaterThan(0.2);

    // 10. Drag the scrubber to the very start: the board rewinds to empty.
    await a.getByTestId('tools-menu').click();
    await a.getByTestId('open-history').click();
    const scrubber = a.getByTestId('history-scrubber');
    await expect(scrubber).toHaveAttribute('max', /[1-9]/);
    await scrubber.fill('0');
    await expect.poll(() => shapeInk(a, first)).toBeLessThan(0.02);
    expect(await shapeInk(a, second)).toBeLessThan(0.02);
    // The other window is untouched by someone else looking at the past.
    await expect(layers(b)).toHaveCount(2);

    // 11. The named checkpoint: one box, not two.
    await a
      .getByTestId('checkpoints')
      .getByRole('button', { name: /One box/ })
      .click();
    await expect.poll(() => shapeInk(a, first)).toBeGreaterThan(0.2);
    expect(await shapeInk(a, second)).toBeLessThan(0.02);

    // Restoring it is a change like any other: both windows go back to one box.
    await a.getByTestId('restore-version').click();
    await expect(a.getByTestId('history-panel')).toHaveCount(0);
    await expect(layers(a)).toHaveCount(1);
    await expect(layers(b)).toHaveCount(1);

    // And what came after is still in history.
    await a.getByTestId('tools-menu').click();
    await a.getByTestId('open-history').click();
    const max = Number(await a.getByTestId('history-scrubber').getAttribute('max'));
    await a.getByTestId('history-scrubber').fill(String(max - 1));
    await expect.poll(() => shapeInk(a, second)).toBeGreaterThan(0.2);
    await a.getByTestId('close-history').click();

    // The restore was A's own edit, so A can undo it.
    await a.keyboard.press('ControlOrMeta+KeyZ');
    await expect(layers(b)).toHaveCount(2);

    await close();
  });
});

test.describe('the room', () => {
  const roomUrl = (boardId: string) => `${API.replace('http', 'ws')}/api/boards/${boardId}/room`;

  function closeCode(url: string, firstMessage: string | null) {
    return new Promise<number>((resolve) => {
      const socket = new WebSocket(url);
      socket.onopen = () => {
        if (firstMessage !== null) socket.send(firstMessage);
      };
      socket.onclose = (event) => resolve(event.code);
    });
  }

  test('lets in only the board owner, after a verified handshake', async ({ request }) => {
    const owner = await tokenFor(newAccount('room-owner'));
    const created = await request.post(`${API}/api/boards`, {
      headers: { authorization: `Bearer ${owner}` },
      data: { title: 'Room', folderId: null },
    });
    const { board } = (await created.json()) as { board: { id: string } };

    // Anything before signing in is refused.
    expect(await closeCode(roomUrl(board.id), JSON.stringify({ t: 'presence', state: {} }))).toBe(
      4401,
    );
    // A token nobody issued.
    expect(
      await closeCode(roomUrl(board.id), JSON.stringify({ t: 'auth', token: 'not.a.token' })),
    ).toBe(4401);
    // A real account that is not the owner.
    const intruder = await tokenFor(newAccount('room-intruder'));
    expect(await closeCode(roomUrl(board.id), JSON.stringify({ t: 'auth', token: intruder }))).toBe(
      4404,
    );
  });
});

/**
 * Windows that went without saying goodbye. A's socket runs through a stand-in for
 * the network that can be cut silently, and that never passes on a close — the room
 * keeps the far end open, exactly as it does when a laptop loses its wifi or is shut.
 */
test.describe('who is on the board', () => {
  async function ghostlyContext(browser: Browser) {
    const lines: Array<{ cut: boolean }> = [];
    // Once the network is gone for good, nothing new gets through either.
    const network = { gone: false };
    const context = await browser.newContext();
    await context.routeWebSocket(/\/room$/, (socket) => {
      if (network.gone) {
        socket.close();
        return;
      }
      const line = { cut: false };
      lines.push(line);
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        if (!line.cut) server.send(message);
      });
      server.onMessage((message) => {
        if (!line.cut) socket.send(message);
      });
      // The goodbye is lost: the room's end stays open.
      socket.onClose(() => {});
    });
    return { context, lines, network };
  }

  const avatars = (page: Page) => page.getByTestId('peer-avatar');

  test('a window whose connection died and came back shows once, not twice', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const account = newAccount('ghost');
    // Someone else watches: the owner does not see their own other windows (27 November).
    const watcher = newAccount('ghost-b');
    const { context: contextA, lines } = await ghostlyContext(browser);
    const contextB = await browser.newContext();
    const [a, b] = [await contextA.newPage(), await contextB.newPage()];
    await signIn(a, account);
    const boardId = await createBoard(a);
    await shareAsEditor(account, boardId, watcher);
    await signIn(b, watcher);
    await b.goto(`/b/${boardId}`);
    await expect(avatars(b)).toHaveCount(1);

    // A's line goes dead. A notices (its pings go unanswered) and connects again.
    for (const line of lines) line.cut = true;
    const cut = lines.length;
    await expect.poll(() => lines.length, { timeout: 40_000 }).toBeGreaterThan(cut);
    await expect(a.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');

    // B sees A once: the new connection took the dead one's place straight away.
    await expect(avatars(b)).toHaveCount(1, { timeout: 4000 });
    await contextA.close();
    await contextB.close();
  });

  test('a window that vanished is dropped once it has been silent a while', async ({ browser }) => {
    test.setTimeout(150_000);
    const account = newAccount('vanish');
    // B and C are two other people: the owner does not see their own other windows.
    const others = [newAccount('vanish-b'), newAccount('vanish-c')];
    const { context: contextA, lines, network } = await ghostlyContext(browser);
    const contextB = await browser.newContext();
    const contextC = await browser.newContext();
    const [a, b, c] = [
      await contextA.newPage(),
      await contextB.newPage(),
      await contextC.newPage(),
    ];
    await signIn(a, account);
    const boardId = await createBoard(a);
    for (const [index, page] of [b, c].entries()) {
      await shareAsEditor(account, boardId, others[index]!);
      await signIn(page, others[index]!);
      await page.goto(`/b/${boardId}`);
    }
    await expect(avatars(b)).toHaveCount(2);

    // A's network goes and does not come back: the room still holds its socket open.
    network.gone = true;
    for (const line of lines) line.cut = true;
    await expect(avatars(b)).toHaveCount(2);

    // Once A has been silent past the limit (45 seconds on the test server), the next
    // thing anyone does on the board clears it — and C, still pinging, stays.
    await expect
      .poll(
        async () => {
          await b.mouse.move(300 + Math.random() * 200, 300);
          return avatars(b).count();
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toBe(1);
    await expect(avatars(c)).toHaveCount(1);
    await contextA.close();
    await contextB.close();
    await contextC.close();
  });
});

/** What a page sends to the room, as it sends it: presence, and changes to the board. */
function wire(page: Page) {
  const sent: Array<string | Buffer> = [];
  page.on('websocket', (socket) => {
    socket.on('framesent', (frame) => sent.push(frame.payload));
  });
  return {
    mark: () => sent.length,
    presenceSince: (mark: number) =>
      sent.slice(mark).filter((each) => typeof each === 'string' && each.includes('"presence"'))
        .length,
    changesSince: (mark: number) =>
      sent.slice(mark).filter((each) => typeof each !== 'string').length,
  };
}

/** A slow drag of whatever is at `from`, the way a hand moves: about a second long. */
async function slowDrag(page: Page, from: [number, number], by: [number, number]) {
  await page.keyboard.press('KeyV');
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let step = 1; step <= 25; step += 1) {
    await page.mouse.move(from[0] + (by[0] * step) / 25, from[1] + (by[1] * step) / 25);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
}

test.describe('what goes to the room', () => {
  // Every message is a request the account is billed for, and every change rows the
  // room stores: alone on a board, nobody needs either live.
  test('alone, a page sends no presence, and a drag goes as a few messages', async ({ page }) => {
    const sent = wire(page);
    await signIn(page, newAccount('alone'));
    await createBoard(page);
    await expect(page.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');
    await drawRect(page, [300, 300], [420, 390]);
    await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);

    const moving = sent.mark();
    for (let step = 0; step < 20; step += 1) {
      await page.mouse.move(500 + step * 10, 200 + step * 5);
      await page.waitForTimeout(50);
    }
    expect(sent.presenceSince(moving)).toBe(0);

    const dragging = sent.mark();
    const x = await page.getByTestId('geo-x').innerText();
    await slowDrag(page, [360, 345], [200, 100]);
    await expect(page.getByTestId('geo-x')).not.toHaveText(x);
    await page.waitForTimeout(800);
    // About a second of dragging: a handful of messages, not one every few frames.
    expect(sent.changesSince(dragging)).toBeGreaterThan(0);
    expect(sent.changesSince(dragging)).toBeLessThanOrEqual(6);
  });

  test('typing with someone else there is saved a second at a time, not a letter at a time', async ({
    browser,
  }) => {
    const { a, b, close } = await twoWindows(browser, 'typing');
    await a.keyboard.press('KeyT');
    await a.mouse.move(300, 300);
    await a.mouse.down();
    await a.mouse.move(700, 380, { steps: 4 });
    await a.mouse.up();
    await a.keyboard.type('Ab');
    await expect(b.getByTestId('layers').locator('li')).toHaveCount(1);
    // Version history steps through what the room has saved, one entry at a time.
    const savedSteps = async () => {
      await a.getByTestId('tools-menu').click();
      await a.getByTestId('open-history').click();
      const max = Number(await a.getByTestId('history-scrubber').getAttribute('max'));
      await a.getByTestId('close-history').click();
      return max;
    };
    await a.keyboard.press('Escape');
    const before = await savedSteps();

    // About a second of typing, sent live — a message every few letters.
    await a.mouse.dblclick(500, 330);
    await expect(a.getByTestId('text-editor')).toBeVisible();
    await a.keyboard.press('End');
    await a.keyboard.type(' quick brown fox jumps', { delay: 45 });
    await a.keyboard.press('Escape');

    // Opening history writes whatever the room holds; a last batch still on its way
    // could only make the count smaller.
    const added = (await savedSteps()) - before;
    expect(added).toBeGreaterThanOrEqual(1);
    expect(added).toBeLessThanOrEqual(4);
    await close();
  });

  test('with someone else there, presence and a drag go live', async ({ browser }) => {
    const { a, b, close } = await twoWindows(browser, 'company');
    const sent = wire(a);
    // The listener sees sockets opened after it: open the board again.
    await a.reload();
    await expect(a.getByTestId('connection-status')).toHaveAttribute('data-status', 'connected');
    await expect(a.getByTestId('peer-avatar').first()).toBeVisible();
    await drawRect(a, [300, 300], [420, 390]);
    await expect(b.getByTestId('layers').locator('li')).toHaveCount(1);

    const moving = sent.mark();
    for (let step = 0; step < 20; step += 1) {
      await a.mouse.move(500 + step * 10, 200 + step * 5);
      await a.waitForTimeout(50);
    }
    expect(sent.presenceSince(moving)).toBeGreaterThan(5);

    const dragging = sent.mark();
    await slowDrag(a, [360, 345], [200, 100]);
    expect(sent.changesSince(dragging)).toBeGreaterThan(10);
    await close();
  });
});
