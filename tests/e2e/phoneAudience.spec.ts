import { expect, test, type Page } from '@playwright/test';
import { recordWebm, toneWav } from './mediaFixtures';

/**
 * Asked for on 24 December: on a phone, Audience fills the same page (a new tab would
 * stop the camera), Back returns to presenter view, and the remote control works the
 * phone's camera and the rest. The signed-out board, so the remote is another tab.
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
test.use({
  // As in recording.spec: the headless shell has no camera.
  ...(executablePath ? {} : { channel: 'chromium' }),
  permissions: ['camera', 'microphone'],
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  },
});

async function drag(page: Page, key: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(key);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
}

/** Two slides, presenting the first. */
async function present(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  await drag(page, 'KeyF', [60, 300], [340, 440]);
  await drag(page, 'KeyF', [60, 480], [340, 620]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();
  await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
}

async function openRemote(page: Page) {
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();
  const remote = await page.context().newPage();
  await remote.goto(link);
  await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 1 of 2/);
  return remote;
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('Audience fills this page with the slide and the camera, and Back returns', async ({
    page,
  }) => {
    await present(page);
    await page.getByTestId('presenter-show-record').click();
    await page.getByTestId('record-camera').click();
    await expect(page.getByTestId('presenter-camera')).toBeVisible();
    const address = page.url();

    await page.getByTestId('present-audience').click();
    // No tab of its own; nothing left but the slide and the camera, still playing.
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    expect(page.context().pages()).toHaveLength(1);
    await expect(page.getByTestId('controls')).toBeHidden();
    await expect(page.getByTestId('presentation-bar')).toHaveCount(0);
    await expect(page.getByTestId('slide-next-big')).toHaveCount(0);
    const camera = page.getByTestId('presenter-camera');
    await expect(camera).toBeVisible();
    await expect(page.getByTestId('presenter-camera-size')).toBeHidden();
    // The whole of what a phone's camera sees, not its widescreen picture (4:3).
    const shape = () =>
      camera
        .locator('video')
        .evaluate((video: HTMLVideoElement) => video.videoWidth / video.videoHeight);
    await expect.poll(shape).toBeCloseTo(4 / 3, 2);
    // Where it starts: the middle of the foot of the slide.
    const place = (await camera.boundingBox())!;
    expect(place.x + place.width / 2).toBeCloseTo(195, 0);
    await expect
      .poll(() =>
        camera
          .locator('video')
          .evaluate((video: HTMLVideoElement) => video.videoWidth > 0 && !video.paused),
      )
      .toBe(true);
    // The slide goes edge to edge, and the camera is 30% of its height.
    await expect.poll(async () => (await camera.boundingBox())!.width / 390).toBeCloseTo(0.15, 2);

    await page.evaluate(() => history.back());
    await expect(page.getByTestId('presenter-notes')).toBeVisible();
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
    await expect(camera).toBeVisible();
    expect(page.url()).toBe(address);
  });

  test('leaving full screen (Android’s Back) returns too, but another app does not', async ({
    page,
  }) => {
    await present(page);
    await page.getByTestId('present-audience').click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);

    // The phone goes to another app: full screen is lost, the page hidden, then back.
    await page.evaluate(async () => {
      const as = (value: string) => {
        Object.defineProperty(document, 'visibilityState', { value, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      await document.exitFullscreen();
      as('hidden');
      await new Promise((done) => setTimeout(done, 100));
      as('visible');
    });
    await expect(page.getByTestId('audience-here-tap')).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);

    // A tap fills the screen again; leaving it on this page is the way back.
    await page.touchscreen.tap(200, 700);
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await expect(page.getByTestId('audience-here-tap')).toHaveCount(0);
    await page.waitForTimeout(1600);
    await page.evaluate(() => document.exitFullscreen());
    await expect(page.getByTestId('presenter-notes')).toBeVisible();
    // Its step is off the history, so Audience opens and closes again as at first.
    await page.getByTestId('present-audience').click();
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await page.evaluate(() => history.back());
    await expect(page.getByTestId('presenter-notes')).toBeVisible();
  });

  // Asked for on 24 December: "I want this to be reliable".
  test('the camera starts again by itself after another app, or if it is taken', async ({
    page,
  }) => {
    await present(page);
    await page.getByTestId('presenter-show-record').click();
    await page.getByTestId('record-camera').click();
    const video = page.getByTestId('presenter-camera').locator('video');
    const picture = () =>
      video.evaluate((node: HTMLVideoElement) => {
        const track = (node.srcObject as MediaStream).getVideoTracks()[0]!;
        return { id: track.id, live: track.readyState === 'live' && !node.paused };
      });
    await expect.poll(async () => (await picture()).live).toBe(true);
    const first = (await picture()).id;

    const show = (value: string) =>
      page.evaluate((now) => {
        Object.defineProperty(document, 'visibilityState', { value: now, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
    await show('hidden');
    // The phone stops it, and the first try on the way back finds it still in use.
    await video.evaluate((node: HTMLVideoElement) => {
      (node.srcObject as MediaStream).getVideoTracks()[0]!.stop();
      const devices = navigator.mediaDevices;
      const real = devices.getUserMedia.bind(devices);
      let refused = false;
      devices.getUserMedia = (wanted) => {
        if (refused) return real(wanted);
        refused = true;
        return Promise.reject(new DOMException('In use', 'NotReadableError'));
      };
    });
    await show('visible');
    await expect.poll(async () => (await picture()).id).not.toBe(first);
    await expect.poll(async () => (await picture()).live).toBe(true);

    // Taken while the page is in front.
    const second = (await picture()).id;
    await video.evaluate((node: HTMLVideoElement) => {
      const track = (node.srcObject as MediaStream).getVideoTracks()[0]!;
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
    await expect.poll(async () => (await picture()).id).not.toBe(second);

    // Off is off, whatever comes and goes.
    await page.getByTestId('record-camera').click();
    await show('hidden');
    await show('visible');
    await page.waitForTimeout(500);
    await expect(page.getByTestId('presenter-camera')).toHaveCount(0);
  });

  test('a page the phone threw away carries on, and so does its remote', async ({ page }) => {
    await present(page);
    const remote = await openRemote(page);
    await remote.getByTestId('remote-next-button').click();
    await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 2 of 2/);
    await remote.getByTestId('remote-show-record').click();
    await remote.getByTestId('remote-record-camera').click();
    await remote.getByTestId('remote-audience').click();
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await expect(page.getByTestId('presenter-camera')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('presenter-camera')).toBeVisible();
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await remote.getByTestId('remote-previous').click();
    await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 1 of 2/);
    await page.evaluate(() => history.back());
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');

    // Turned off, the old link is dead; the presentation goes on, and a new link works.
    await page.getByTestId('remote-open').click();
    await page.getByTestId('remote-off').click();
    await expect(remote.getByTestId('remote-status')).toHaveText(/has ended/);
    await expect(page.getByTestId('presentation-counter')).toHaveText('1 / 2');
    await openRemote(page).then((again) => again.close());

    // Ended, it stays ended.
    await page.getByTestId('present-stop').click();
    await page.reload();
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
  });

  test('the remote opens the audience view, and works the camera in it', async ({ page }) => {
    await present(page);
    const remote = await openRemote(page);
    await remote.getByTestId('remote-audience').click();
    await expect(page.getByTestId('presenter-notes')).toHaveCount(0);
    await expect(remote.getByTestId('remote-audience')).toHaveAttribute('aria-checked', 'true');

    // The camera, from there: on, moved, sized, shaped. No picture of it on the remote.
    await expect(remote.getByTestId('remote-camera')).toHaveCount(0);
    await remote.getByTestId('remote-show-record').click();
    await expect(remote.getByTestId('remote-record-hint')).toContainText('screen recorder');
    await remote.getByTestId('remote-record-camera').click();
    const camera = page.getByTestId('presenter-camera');
    await expect(camera).toBeVisible();
    const outline = remote.getByTestId('remote-camera');
    await expect(outline).toBeVisible();
    await expect(remote.locator('video')).toHaveCount(0);

    // The laser is on from the start: the camera stays put under it, until it is off.
    await expect(remote.getByTestId('remote-laser')).toHaveAttribute('aria-checked', 'true');
    await expect(remote.getByTestId('remote-camera-size')).toBeHidden();
    await expect(remote.getByTestId('remote-camera-fixed')).toBeVisible();
    const before = (await camera.boundingBox())!;
    const still = (await outline.boundingBox())!;
    await remote.mouse.move(still.x + still.width / 2, still.y + still.height / 2);
    await remote.mouse.down();
    await remote.mouse.move(still.x - 60, still.y - 40, { steps: 5 });
    await remote.mouse.up();
    await remote.waitForTimeout(300);
    expect((await camera.boundingBox())!.x).toBeCloseTo(before.x, 0);
    await remote.getByTestId('remote-laser').click();
    await expect(remote.getByTestId('remote-camera-fixed')).toHaveCount(0);

    const box = (await outline.boundingBox())!;
    const slide = (await remote.getByTestId('remote-current').boundingBox())!;
    await remote.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await remote.mouse.down();
    await remote.mouse.move(slide.x + 5, slide.y + 5, { steps: 8 });
    await remote.mouse.up();
    await expect.poll(async () => (await camera.boundingBox())!.x).toBeLessThan(before.x - 50);
    // That drag moved the camera, not the slides.
    await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 1 of 2/);

    const handle = (await remote.getByTestId('remote-camera-size').boundingBox())!;
    await remote.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await remote.mouse.down();
    await remote.mouse.move(handle.x + 80, handle.y + 40, { steps: 8 });
    await remote.mouse.up();
    await expect
      .poll(async () => (await camera.boundingBox())!.width)
      .toBeGreaterThan(before.width * 1.3);
    await remote.getByTestId('remote-camera-shape-wide').click();
    await expect
      .poll(async () => {
        const now = (await camera.boundingBox())!;
        return now.height / now.width;
      })
      .toBeCloseTo(9 / 16, 1);

    // Centred, it keeps its height on the slide; reset, it is back where it started.
    const high = (await camera.boundingBox())!.y;
    await remote.getByTestId('remote-camera-centre').click();
    await expect
      .poll(async () => {
        const now = (await camera.boundingBox())!;
        return Math.round(now.x + now.width / 2);
      })
      .toBe(195);
    expect((await camera.boundingBox())!.y).toBeCloseTo(high, 0);
    await remote.getByTestId('remote-camera-shape-circle').click();
    await remote.getByTestId('remote-camera-reset').click();
    await expect.poll(async () => (await camera.boundingBox())!.y).toBeCloseTo(before.y, 0);
    expect((await camera.boundingBox())!.width).toBeCloseTo(before.width, 0);

    // The slides still move from there with the audience view open, and it closes.
    await remote.getByTestId('remote-next-button').click();
    await expect(remote.getByTestId('remote-slide')).toHaveText(/Slide 2 of 2/);
    await remote.getByTestId('remote-audience').click();
    await expect(page.getByTestId('presentation-counter')).toHaveText('2 / 2');
    await remote.getByTestId('remote-record-camera').click();
    await expect(camera).toHaveCount(0);
  });
});

test('a phone whose camera has no 4:3 picture still gets a camera', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const real = devices.getUserMedia.bind(devices);
    devices.getUserMedia = (wanted) =>
      (wanted?.video as MediaTrackConstraints).aspectRatio
        ? Promise.reject(new OverconstrainedError('aspectRatio'))
        : real(wanted);
  });
  await present(page);
  await page.getByTestId('presenter-show-record').click();
  await page.getByTestId('record-camera').click();
  await expect(page.getByTestId('presenter-camera')).toBeVisible();
  await context.close();
});

test('on a computer Audience is still a window of its own', async ({ page }) => {
  await present(page);
  const opened = page.waitForEvent('popup');
  await page.getByTestId('present-audience').click();
  const audience = await opened;
  await expect(audience.getByTestId('audience')).toBeVisible();
  await expect(page.getByTestId('presenter-notes')).toBeVisible();
});

// Asked for on 24 December: videos and sounds are played from the remote, and heard only
// where they are presented.
test('the remote plays and pauses the slide’s videos and sounds, silently itself', async ({
  page,
}) => {
  // YouTube is not reached from the tests: a page that notes what it is told.
  await page.context().route(/youtube-nocookie\.com/, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>addEventListener('message', (e) => (document.title += e.data))</script>`,
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  const importFile = async (name: string, mimeType: string, buffer: Buffer) => {
    await page.getByTestId('insert-menu').click();
    await page.getByTestId('insert-import').click();
    await page.getByTestId('import-file').setInputFiles({ name, mimeType, buffer });
  };
  await importFile('Clip.webm', 'video/webm', await recordWebm(page));
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(1);
  await importFile('Song.wav', 'audio/wav', toneWav(20));
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(2);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  });
  await expect(page.getByTestId('layers').locator('li')).toHaveCount(3);
  await page.mouse.click(1100, 690);
  await drag(page, 'KeyF', [10, 10], [1150, 700]);
  await page.keyboard.press('Escape');
  await page.getByTestId('present-start').click();

  await page.context().addInitScript(() => {
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() {
        super();
        document.documentElement.dataset.sounded = 'yes';
      }
    };
  });
  await page.getByTestId('remote-open').click();
  const link = await page.getByTestId('remote-link').inputValue();
  await page.getByTestId('remote-done').click();
  const remote = await page.context().newPage();
  await remote.goto(link);
  await expect(remote.getByTestId('remote-media')).toHaveCount(3);

  const playing = (kind: string) =>
    page
      .locator(`${kind}[data-element-id]`)
      .evaluate((media: HTMLMediaElement) => !media.paused && !media.muted);
  const song = remote.getByRole('button', { name: /Song/ });
  await song.click();
  await expect.poll(() => playing('audio')).toBe(true);
  await expect(song).toHaveAttribute('aria-pressed', 'true');
  // Starting the video pauses the sound, and the remote says so.
  await remote.getByRole('button', { name: /Clip/ }).click();
  await expect.poll(() => playing('video')).toBe(true);
  await expect(song).toHaveAttribute('aria-pressed', 'false');
  await song.click();
  await expect.poll(() => playing('audio')).toBe(true);
  await expect(song).toHaveAttribute('aria-pressed', 'true');
  await song.click();
  await expect.poll(() => playing('audio')).toBe(false);

  const tube = remote.getByRole('button', { name: /YouTube/ });
  await tube.click();
  const player = page.frameLocator('iframe[src*="youtube"]');
  await expect(player.locator('html')).toBeAttached();
  await expect(tube).toHaveAttribute('aria-pressed', 'true');
  const told = () =>
    page
      .frames()
      .find((frame) => frame.url().includes('youtube'))!
      .title();
  await page
    .frames()
    .find((frame) => frame.url().includes('youtube'))!
    .waitForLoadState();
  await tube.click();
  await expect.poll(told).toContain('pauseVideo');
  await expect(tube).toHaveAttribute('aria-pressed', 'false');
  await tube.click();
  await expect.poll(told).toContain('playVideo');

  // A celebration from the remote is heard there too, and nothing is played here.
  await remote.getByTestId('remote-show-celebrations').click();
  await remote.getByTestId('remote-celebrate-applause').click();
  await expect(page.getByTestId('celebration-play').first()).toBeAttached();
  await remote.waitForTimeout(500);
  expect(await remote.evaluate(() => document.documentElement.dataset.sounded)).toBeUndefined();
  await expect(remote.locator('video, audio, iframe')).toHaveCount(0);

  // The next slide's picture is small, in the slide's own shape.
  const next = (await remote
    .getByTestId('remote-next')
    .or(remote.getByText('End of the slides'))
    .first()
    .boundingBox())!;
  expect(next.width).toBeLessThan(230);
});
