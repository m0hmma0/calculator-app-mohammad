/**
 * Makes a picture lesson and puts it on the live whiteboard. See docs/lessons.md.
 *
 *   node scripts/lesson.mjs icons apple bread        which pictures there are
 *   node scripts/lesson.mjs build my-lesson.json     pictures, board and preview.png
 *   node scripts/lesson.mjs publish my-lesson.json --folder "Name"
 *
 * `build` changes nothing outside lesson-build/. `publish` only ever adds: a new board
 * and its pictures. Add --dry-run to see what it would add.
 */
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'lesson-build');
const ICONS = resolve(OUT, 'icons/node_modules/@iconify-json/fluent-emoji/icons.json');

/** A slide: a phone's shape, as the user's own first lesson has it. */
const W = 406;
const H = 880;
const GAP = 100;
const PER_ROW = 10;

const BACKGROUNDS = {
  red: '#ffe3e3',
  orange: '#ffe8cc',
  yellow: '#fff3bf',
  green: '#e6fcf5',
  cyan: '#e3fafc',
  blue: '#d0ebff',
  purple: '#e5dbff',
  pink: '#ffdeeb',
  cream: '#fff4e0',
  white: '#ffffff',
};

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// ---- pictures ---------------------------------------------------------------

/** Microsoft's Fluent emoji (MIT), fetched once; not a dependency of the app. */
async function loadIcons() {
  if (!existsSync(ICONS)) {
    mkdirSync(resolve(OUT, 'icons'), { recursive: true });
    writeFileSync(resolve(OUT, 'icons/package.json'), '{"private":true}');
    await run('npm', ['install', '--silent', '@iconify-json/fluent-emoji@1'], {
      cwd: resolve(OUT, 'icons'),
    });
  }
  return JSON.parse(readFileSync(ICONS, 'utf8')).icons;
}

/** Drawings the set does not have, or has badly. Centred on 0,0 and 100 across. */
const OWN = {
  'white-milk':
    '<path d="M-36-50H36L28 50Q27 54 22 54H-22Q-27 54-28 50Z" fill="#c5e8fb" stroke="#74c0fc" stroke-width="3" stroke-linejoin="round"/><path d="M-30-26Q-15-32 0-26T30-26L24 47H-24Z" fill="#fff"/><path d="M25-42L19 36" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/>',
};

function drawing(icons) {
  let used = 0;
  return (item) => {
    const { icon, x = 203, y = 350, size = 300, rotate = 0, bites = [] } = item;
    const place = `translate(${x} ${y}) rotate(${rotate})`;
    let art;
    if (OWN[icon]) {
      art = `<g transform="${place} scale(${size / 100})">${OWN[icon]}</g>`;
    } else {
      const found = icons[icon];
      if (!found) {
        fail(`There is no picture called "${icon}". Look with: lesson.mjs icons <word>`);
      }
      // Two copies of a picture must not share the ids of their gradients.
      const own = `i${++used}_`;
      const body = found.body
        .replace(/id="([^"]+)"/g, `id="${own}$1"`)
        .replace(/url\(#([^)]+)\)/g, `url(#${own}$1)`)
        .replace(/href="#([^"]+)"/g, `href="#${own}$1"`);
      art = `<g transform="${place} scale(${size / 32}) translate(-16 -16)">${body}</g>`;
    }
    if (bites.length === 0) return art;
    const mask = `bite${++used}`;
    const holes = bites.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join('');
    return `<mask id="${mask}"><rect width="${W}" height="${H}" fill="#fff"/>${holes}</mask><g mask="url(#${mask})">${art}</g>`;
  };
}

/** A picture file (one of the user's own), fitted into the space above the words. */
function pictureFile(path) {
  const type = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp' }[
    extname(path).toLowerCase()
  ];
  if (!type) fail(`${path}: only PNG, JPG and WebP pictures`);
  const data = readFileSync(path).toString('base64');
  return `<image href="data:image/${type};base64,${data}" x="23" y="90" width="360" height="500" preserveAspectRatio="xMidYMid meet"/>`;
}

// ---- the lesson file --------------------------------------------------------

function readLesson(file) {
  if (!file) fail('Which lesson file?');
  const lesson = JSON.parse(readFileSync(file, 'utf8'));
  if (!lesson.title?.trim()) fail('The lesson needs a "title"');
  if (!Array.isArray(lesson.slides) || lesson.slides.length === 0) fail('No slides');
  lesson.slides.forEach((slide, index) => {
    if (!slide.text?.trim()) fail(`Slide ${index + 1} has no "text"`);
    if (!slide.icon && !slide.scene && !slide.image) {
      fail(`Slide ${index + 1} needs an "icon", a "scene" or an "image"`);
    }
  });
  return { ...lesson, dir: dirname(resolve(file)), out: resolve(OUT, basename(file, '.json')) };
}

async function build(file) {
  const lesson = readLesson(file);
  mkdirSync(lesson.out, { recursive: true });
  const { chromium } = await import('@playwright/test');
  const Y = await import('yjs');
  const { generateNKeysBetween } = await import('fractional-indexing');
  const draw = drawing(await loadIcons());

  const shared = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(existsSync(shared) ? { executablePath: shared } : {});
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    deviceScaleFactor: 3,
  });

  const names = Object.keys(BACKGROUNDS).filter((name) => name !== 'white');
  const made = [];
  for (const [index, slide] of lesson.slides.entries()) {
    const colour = slide.background ?? names[index % names.length];
    const edge = BACKGROUNDS[colour] ?? colour;
    const shadow = '<ellipse cx="203" cy="512" rx="105" ry="13" opacity=".1"/>';
    const art = slide.image
      ? pictureFile(resolve(lesson.dir, slide.image))
      : slide.scene
        ? slide.scene.map(draw).join('')
        : shadow + draw({ icon: slide.icon });
    await page.setContent(
      `<body style="margin:0"><svg width="${W}" height="${H}" style="display:block"><radialGradient id="back" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="${edge}"/></radialGradient><rect width="${W}" height="${H}" fill="url(#back)"/>${art}</svg>`,
    );
    const bytes = await page.screenshot({ type: 'jpeg', quality: 90 });

    // As big as fits: one line at 76, and smaller until the longest line has room.
    const lines = slide.text.split('\n');
    const longest = Math.max(...lines.map((line) => line.length));
    const fontSize = Math.max(28, Math.min(lines.length > 1 ? 58 : 76, Math.floor(560 / longest)));
    const hash = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(resolve(lesson.out, `${hash}.jpg`), bytes);
    made.push({ hash, size: bytes.length, text: slide.text, lines: lines.length, fontSize });
  }

  // The board, as the app itself writes one (src/doc/schema.ts).
  const doc = new Y.Doc();
  const elements = doc.getMap('elements');
  const order = generateNKeysBetween(null, null, made.length * 3);
  const slideKeys = generateNKeysBetween(null, null, made.length);
  const id = (type) => `${type}_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
  const plain = {
    fill: null,
    stroke: null,
    strokeWidth: 2,
    dash: 'solid',
    radius: 0,
    shadow: false,
    sides: 5,
    flipX: false,
    reverse: false,
    fontFamily: 'sans',
    fontSize: 20,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'start',
    lineHeight: 1.35,
    letterSpacing: 0,
    list: 'none',
    textColor: null,
    highlighter: false,
  };
  const put = (fields, style, words) => {
    const map = new Y.Map();
    const all = {
      rotation: 0,
      opacity: 1,
      locked: true,
      hidden: false,
      parentId: null,
      lockMode: 'others',
      z: order.shift(),
      ...fields,
    };
    for (const [key, value] of Object.entries(all)) map.set(key, value);
    if (words !== undefined) {
      const text = new Y.Text(words);
      map.set('text', text);
      // The first line is the word being taught; what follows it is blue.
      const from = words.indexOf('\n');
      if (from > 0) text.format(from, words.length - from, { color: '#1971c2' });
    }
    const styles = new Y.Map();
    for (const [key, value] of Object.entries({ ...plain, ...style })) styles.set(key, value);
    map.set('style', styles);
    elements.set(fields.id, map);
  };
  doc.transact(() => {
    made.forEach((slide, index) => {
      const x = (index % PER_ROW) * (W + GAP);
      const y = Math.floor(index / PER_ROW) * (H + GAP + 70);
      const frame = id('frame');
      put(
        { id: frame, type: 'frame', x, y, w: W, h: H, slide: slideKeys[index] },
        { fill: 'var(--surface)', stroke: 'var(--border-strong)', strokeWidth: 1, radius: 2 },
      );
      const src = `/api/files/${slide.hash}`;
      const image = { src, fileId: slide.hash, naturalWidth: W * 3, naturalHeight: H * 3 };
      put({ id: id('image'), type: 'image', x, y, w: W, h: H, parentId: frame, image }, {});
      const h = Math.round(slide.fontSize * 1.35 * slide.lines);
      put(
        { id: id('text'), type: 'text', x: x + 13, y: y + 640, w: W - 26, h, parentId: frame },
        {
          radius: 4,
          fontSize: slide.fontSize,
          fontWeight: 700,
          align: 'center',
          letterSpacing: 1,
          textColor: '#e03131',
        },
        slide.text,
      );
    });
  });
  writeFileSync(resolve(lesson.out, 'board.bin'), Y.encodeStateAsUpdate(doc));
  writeFileSync(resolve(lesson.out, 'slides.json'), JSON.stringify({ title: lesson.title, made }));

  // What the user is shown before anything is published.
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const cards = made.map((slide, index) => {
    const [first, ...rest] = slide.text.split('\n').map(escape);
    const picture = readFileSync(resolve(lesson.out, `${slide.hash}.jpg`)).toString('base64');
    return `<div class="card"><img src="data:image/jpeg;base64,${picture}"><i>${index + 1}</i><p style="font-size:${slide.fontSize}px">${first}<span>${rest.map((line) => `<br>${line}`).join('')}</span></p></div>`;
  });
  const sheet = await browser.newPage({ viewport: { width: 5 * (W + 24) + 24, height: 900 } });
  await sheet.setContent(
    `<style>body{margin:0;padding:12px;font-family:Inter,Arial,sans-serif;display:flex;flex-wrap:wrap;background:#fff}.card{position:relative;margin:12px;width:${W}px;height:${H}px;outline:1px solid #ccc}img{width:100%}p{position:absolute;left:13px;width:${W - 26}px;top:640px;margin:0;text-align:center;font-weight:700;line-height:1.35;letter-spacing:1px;color:#e03131}span{color:#1971c2}i{position:absolute;left:14px;top:10px;font:600 26px Arial;color:#868e96}</style>${cards.join('')}`,
  );
  const preview = resolve(lesson.out, 'preview.jpg');
  await sheet.screenshot({ path: preview, fullPage: true, type: 'jpeg', quality: 80 });
  await browser.close();
  console.log(`${made.length} slides. Show the user: ${preview}`);
}

// ---- publishing -------------------------------------------------------------

const API = 'https://api.cloudflare.com/client/v4';

/** curl rather than fetch: it goes through a cloud container's proxy as it is. */
async function call(args, raw = false) {
  const { stdout } = await run('curl', ['-sS', '-m', '60', ...auth(), ...args], {
    maxBuffer: 1e8,
    encoding: 'buffer',
  });
  if (raw) return stdout;
  const answer = JSON.parse(stdout.toString());
  if (!answer.success) fail(`Cloudflare refused: ${JSON.stringify(answer.errors)}`);
  return answer.result;
}

/** curl reads the header from the environment, so the key is never an argument. */
const auth = () =>
  process.env.CLOUDFLARE_API_TOKEN
    ? ['--variable', '%CLOUDFLARE_API_TOKEN', '--expand-header'].concat(
        'Authorization: Bearer {{CLOUDFLARE_API_TOKEN}}',
      )
    : [];

/** Every row a new lesson adds, as createBoard and putFile (worker/routes) add them. */
export function rowsFor({ boardId, folder, email, title, made, now, token }) {
  const newId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const owner = folder.owner_id;
  const at = String(now);
  const words = made.map((slide) => slide.text.replace(/\n/g, ' ').toLowerCase()).join(' ');
  const pictures = [...new Map(made.map((slide) => [slide.hash, slide])).values()];
  return [
    ...pictures.map((slide) => [
      'INSERT OR IGNORE INTO files (hash, size, content_type, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?)',
      [slide.hash, String(slide.size), 'image/jpeg', owner, at],
    ]),
    [
      `INSERT INTO boards (id, owner_id, folder_id, title, search_text, snapshot_key, created_at, updated_at, opened_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?7)`,
      [boardId, owner, folder.id, title, words, `boards/${boardId}/snapshot.bin`, at],
    ],
    ...pictures.map((slide) => [
      'INSERT OR IGNORE INTO board_files (board_id, hash) VALUES (?, ?)',
      [boardId, slide.hash],
    ]),
    [
      `INSERT INTO shares (id, resource_type, resource_id, kind, token, role, audience, created_by, created_at)
       VALUES (?, 'board', ?, 'link', ?, 'answer', 'anyone', ?, ?)`,
      [newId('shr'), boardId, token, owner, at],
    ],
    [
      `INSERT INTO audit (id, resource_type, resource_id, actor_uid, actor_email, action, detail, at)
       VALUES (?, 'board', ?, ?, ?, 'link on', 'anyone with the link can answer', ?)`,
      [newId('aud'), boardId, owner, email, at],
    ],
  ];
}

async function publish(file, folderName, dryRun) {
  if (!folderName) fail('Which folder? --folder "Name"');
  const lesson = readLesson(file);
  const built = resolve(lesson.out, 'slides.json');
  if (!existsSync(built)) fail('Build it first, and show the user the preview');
  const { title, made } = JSON.parse(readFileSync(built, 'utf8'));
  const same = made.length === lesson.slides.length && title === lesson.title;
  if (!same || made.some((slide, index) => slide.text !== lesson.slides[index].text)) {
    fail('The lesson file changed since it was built: build it again');
  }

  const wrangler = readFileSync(resolve(ROOT, 'wrangler.toml'), 'utf8');
  const setting = (name) => wrangler.match(new RegExp(`^${name} = "([^"]+)"`, 'm'))[1];
  const accounts = await call([`${API}/accounts`]);
  if (accounts.length !== 1) fail(`Expected one Cloudflare account, found ${accounts.length}`);
  const account = `${API}/accounts/${accounts[0].id}`;
  const query = async (sql, params = []) => {
    const body = JSON.stringify({ sql, params });
    const url = `${account}/d1/database/${setting('database_id')}/query`;
    return (await call([url, '-H', 'content-type: application/json', '-d', body]))[0].results;
  };
  const object = (key) => `${account}/r2/buckets/${setting('bucket_name')}/objects/${key}`;

  const folders = await query(
    `SELECT folders.id, owner_id, folders.name, email FROM folders JOIN users ON users.id = owner_id
     WHERE lower(folders.name) = lower(?) AND deleted_at IS NULL`,
    [folderName],
  );
  if (folders.length !== 1) fail(`${folders.length} folders are called "${folderName}"`);
  const [folder] = folders;
  const taken = await query(
    'SELECT id FROM boards WHERE folder_id = ? AND title = ? AND deleted_at IS NULL',
    [folder.id, title],
  );
  if (taken.length > 0) fail(`"${title}" is already in that folder (${taken[0].id})`);

  const boardId = `brd_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const token = randomBytes(18).toString('base64url');
  const { email } = folder;
  const rows = rowsFor({ boardId, folder, email, title, made, now: Date.now(), token });
  if (dryRun) {
    console.log(
      `Would add "${title}" to "${folder.name}": ${made.length} slides, ${rows.length} rows`,
    );
    return;
  }

  // Files first and the board last, so a failure half-way leaves no broken board.
  const board = resolve(lesson.out, 'board.bin');
  const files = [
    ...made.map(({ hash }) => [`files/${hash}`, resolve(lesson.out, `${hash}.jpg`), 'image/jpeg']),
    [`boards/${boardId}/snapshot.bin`, board, 'application/octet-stream'],
  ];
  await Promise.all(
    files.map(async ([key, path, type]) => {
      const put = ['-X', 'PUT', '-H', `content-type: ${type}`, '--data-binary', `@${path}`];
      await call([...put, object(key)]);
      const back = await call([object(key)], true);
      if (!back.equals(readFileSync(path))) fail(`${key} was not stored as sent`);
    }),
  );
  for (const [sql, params] of rows) await query(sql, params);
  const [saved] = await query(
    `SELECT title, (SELECT count(*) FROM board_files WHERE board_id = boards.id) AS pictures
     FROM boards WHERE id = ?`,
    [boardId],
  );
  console.log(`Published "${saved.title}" with ${saved.pictures} pictures, all read back:`);
  console.log(`https://${setting('CANONICAL_HOST')}/b/${boardId}`);
}

// ---- commands ---------------------------------------------------------------

async function main([command, ...rest]) {
  if (command === 'icons') {
    const names = Object.keys({ ...(await loadIcons()), ...OWN });
    // Skin tones are left out of the list; they work ("boy-medium-light").
    const all = names.filter((name) => !/-(light|medium|dark)$/.test(name));
    for (const word of rest) {
      const found = all.filter((name) => name.includes(word.toLowerCase()));
      console.log(`${word}: ${found.slice(0, 25).join(', ') || 'none'}`);
    }
  } else if (command === 'build') {
    await build(rest[0]);
  } else if (command === 'publish') {
    const at = rest.indexOf('--folder');
    await publish(rest[0], at > 0 ? rest[at + 1] : null, rest.includes('--dry-run'));
  } else {
    fail('Use: icons <words> | build <file> | publish <file> --folder "Name" [--dry-run]');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
