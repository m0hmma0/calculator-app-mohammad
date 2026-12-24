import { expect, test, type Browser, type Page } from '@playwright/test';
import { API, createBoard, newAccount, signIn, tokenFor } from './accounts';

/**
 * Remote control as a permission (24 December): an account given it in Share opens a
 * board as the remote control of whoever presents it, waits when nobody does, and
 * stays one until it is taken away. No link and no code.
 */

type Account = ReturnType<typeof newAccount>;
const emailOf = (account: Account) => `${account.uid}@example.test`;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function person(browser: Browser, label: string, phone = false, account?: Account) {
  const who = account ?? newAccount(label);
  const context = await browser.newContext(phone ? PHONE : {});
  const page = await context.newPage();
  await signIn(page, who);
  return { account: who, context, page };
}

async function slides(page: Page, count: number) {
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('KeyF');
    await page.mouse.move(80 + index * 300, 140);
    await page.mouse.down();
    await page.mouse.move(320 + index * 300, 320, { steps: 5 });
    await page.mouse.up();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(count);
}

async function giveRemote(owner: Page, someone: Account) {
  await owner.getByTestId('open-share').click();
  await owner.getByTestId('person-email').fill(emailOf(someone));
  await owner.getByTestId('person-role').selectOption('remote');
  await expect(owner.getByTestId('remote-role-note')).toBeVisible();
  await owner.getByTestId('add-person').click();
  await expect(owner.getByTestId('person-row')).toHaveCount(1);
  await expect(owner.getByTestId('person-row-role')).toHaveValue('remote');
  await owner.getByTestId('close-share').click();
}

const counter = (page: Page) => page.getByTestId('presentation-counter');
const status = (page: Page) => page.getByTestId('remote-status');
const slide = (page: Page) => page.getByTestId('remote-slide');

test('an account given Remote control waits, controls each presentation, and stops when removed', async ({
  browser,
}) => {
  const owner = await person(browser, 'perm-owner');
  const boardId = await createBoard(owner.page);
  await slides(owner.page, 3);
  const phone = await person(browser, 'perm-phone', true);
  await giveRemote(owner.page, phone.account);

  // The board opens as the remote, not as a board, and waits.
  await phone.page.goto(`/b/${boardId}`);
  await expect(status(phone.page)).toHaveText(/Ready.*when a presentation starts/);
  await expect(phone.page.getByTestId('board-canvas')).toHaveCount(0);
  // It is nobody on the board.
  await expect(owner.page.getByTestId('peer-avatar')).toHaveCount(0);

  // No link is made, and Audience is not opened.
  await owner.page.getByTestId('present-start').click();
  await expect(slide(phone.page)).toHaveText(/Slide 1 of 3/);
  await phone.page.getByTestId('remote-next-button').tap();
  await expect(counter(owner.page)).toHaveText('2 / 3');
  await expect(slide(phone.page)).toHaveText(/Slide 2 of 3/);

  // Reloading either device changes nothing for long.
  await phone.page.reload();
  await expect(slide(phone.page)).toHaveText(/Slide 2 of 3/);
  await owner.page.reload();
  await expect(counter(owner.page)).toHaveText('2 / 3');
  await expect(slide(phone.page)).toHaveText(/Slide 2 of 3/);
  await expect(async () => {
    await phone.page.getByTestId('remote-next-button').tap({ timeout: 1000 });
    await expect(counter(owner.page)).toHaveText('3 / 3', { timeout: 1500 });
  }).toPass();

  // The end of one is not the end of the remote.
  await owner.page.getByTestId('present-stop').click();
  await expect(status(phone.page)).toHaveText(/Ready/);
  await owner.page.getByTestId('present-start').click();
  await expect(slide(phone.page)).toHaveText(/Slide \d of 3/);

  // Taken away in Share: at once.
  await owner.page.getByTestId('present-stop').click();
  await owner.page.getByTestId('open-share').click();
  await owner.page.getByTestId('person-remove').click();
  await expect(owner.page.getByTestId('person-row')).toHaveCount(0);
  await expect(status(phone.page)).toHaveCount(0);
  await expect(phone.page.getByTestId('remote-next-button')).toHaveCount(0);
  await owner.context.close();
  await phone.context.close();
});

test('opening Sabboura is enough: the remote goes to what is presented', async ({ browser }) => {
  const owner = await person(browser, 'perm-home');
  await createBoard(owner.page);
  await slides(owner.page, 2);
  const phone = await person(browser, 'perm-home-phone', true);
  await giveRemote(owner.page, phone.account);

  await phone.page.goto('/');
  await expect(phone.page.getByTestId('remote-waiting')).toBeVisible();
  await owner.page.getByTestId('present-start').click();
  await expect(slide(phone.page)).toHaveText(/Slide 1 of 2/, { timeout: 15_000 });
  await phone.page.getByTestId('remote-next-button').tap();
  await expect(counter(owner.page)).toHaveText('2 / 2');

  // Leaving it is respected: the same presentation does not pull the phone back.
  await phone.page.getByTestId('remote-leave').tap();
  await expect(phone.page.getByTestId('remote-waiting')).toBeVisible();
  await phone.page.waitForTimeout(6000);
  await expect(slide(phone.page)).toHaveCount(0);
  await owner.context.close();
  await phone.context.close();
});

test('the same account on another device is asked, and may say no', async ({ browser }) => {
  const desk = await person(browser, 'perm-same');
  const boardId = await createBoard(desk.page);
  await slides(desk.page, 2);
  await desk.page.getByTestId('present-start').click();
  await expect(counter(desk.page)).toHaveText('1 / 2');

  // On the board itself: not now, and it stays a board.
  const phone = await person(browser, 'perm-same', true, desk.account);
  await expect(phone.page.getByTestId('remote-offer')).toBeVisible({ timeout: 15_000 });
  await phone.page.getByTestId('remote-offer-no').tap();
  await expect(phone.page.getByTestId('remote-offer')).toHaveCount(0);
  await phone.page.goto(`/b/${boardId}`);
  await expect(phone.page.getByTestId('board-canvas')).toBeVisible();
  await expect(phone.page.getByTestId('remote-offer')).toBeVisible();
  // The presenter is not asked.
  await expect(desk.page.getByTestId('remote-offer')).toHaveCount(0);

  await phone.page.getByTestId('remote-offer-yes').tap();
  await expect(slide(phone.page)).toHaveText(/Slide 1 of 2/);
  await phone.page.getByTestId('remote-next-button').tap();
  await expect(counter(desk.page)).toHaveText('2 / 2');

  // When it ends, one's own board comes back.
  await desk.page.getByTestId('present-stop').click();
  await expect(phone.page.getByTestId('board-canvas')).toBeVisible();
  await desk.context.close();
  await phone.context.close();
});

test('a folder given as a remote covers its boards, and gives no more than that', async ({
  browser,
}) => {
  const owner = await person(browser, 'perm-folder');
  const phone = await person(browser, 'perm-folder-phone', true);
  const as = async (account: Account, method: string, path: string, body?: unknown) =>
    fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await tokenFor(account)}`,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const made = await as(owner.account, 'POST', '/api/folders', { name: 'Lessons' });
  const { folder } = (await made.json()) as { folder: { id: string } };
  const shared = await as(owner.account, 'POST', `/api/shares/folder/${folder.id}/people`, {
    email: emailOf(phone.account),
    role: 'remote',
  });
  expect(shared.ok).toBe(true);

  const boardId = await createBoard(owner.page);
  const moved = await as(owner.account, 'PATCH', `/api/boards/${boardId}`, { folderId: folder.id });
  expect(moved.ok).toBe(true);
  await slides(owner.page, 2);
  await owner.page.getByTestId('present-start').click();
  await phone.page.goto('/');
  await expect(slide(phone.page)).toHaveText(/Slide 1 of 2/, { timeout: 15_000 });

  // Nothing but the remote: no comment, no rename, no snapshot written.
  const comment = await as(phone.account, 'POST', `/api/boards/${boardId}/comments`, {
    body: 'Hello',
    x: 0,
    y: 0,
  });
  expect(comment.status).toBe(403);
  const rename = await as(phone.account, 'PATCH', `/api/boards/${boardId}`, { title: 'Mine' });
  expect(rename.ok).toBe(false);

  // The presenter's page closed: nothing is being presented, and it says so.
  const targets = async () =>
    ((await (await as(phone.account, 'GET', '/api/remote')).json()) as { boards: unknown[] }).boards
      .length;
  expect(await targets()).toBe(1);
  await owner.page.close();
  await expect(phone.page.getByTestId('remote-paused')).toBeVisible();
  await expect.poll(targets).toBe(0);
  await owner.context.close();
  await phone.context.close();
});

test('going back to the boards ends the presentation for its remotes', async ({ browser }) => {
  const desk = await person(browser, 'perm-leave');
  await createBoard(desk.page);
  await slides(desk.page, 2);
  const phone = await person(browser, 'perm-leave-phone', true);
  await giveRemote(desk.page, phone.account);
  await phone.page.goto('/');
  await desk.page.getByTestId('present-start').click();
  await expect(slide(phone.page)).toHaveText(/Slide 1 of 2/, { timeout: 15_000 });
  await desk.page.goBack();
  await expect(desk.page.getByTestId('dashboard')).toBeVisible();
  await expect(phone.page.getByTestId('remote-next-button')).toHaveCount(0);
  // Nor is the presenter asked to be the remote of what they just left.
  await desk.page.waitForTimeout(1500);
  await expect(desk.page.getByTestId('remote-offer')).toHaveCount(0);
  await desk.context.close();
  await phone.context.close();
});
