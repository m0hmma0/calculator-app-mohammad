# Making a lesson

For "make a lesson about animals in the … folder". This page and the example are all
there is to read; it takes four steps. Do not read the app's code for it.

What the user likes: **the picture and its word on the same slide, pictures only** (no
videos), phone-shaped slides, one idea a slide, simple words. Usually about ten words,
then about five actions that use those words again ("Eat / the apple"). Follow what they
ask for over this.

## 1. Find the pictures

```bash
npm ci   # once in a new checkout
node scripts/lesson.mjs icons dog cat horse
```

Names from a free picture set (Microsoft's Fluent emoji, MIT), plus `white-milk`.

## 2. Write the lesson

Copy the shape of [`lessons/food.json`](lessons/food.json), the lesson the user approved,
into `docs/lessons/<topic>.json`. **No student names in the file.** A slide has a `text`
and one of:

- `"icon": "dog"`: one big picture.
- `"scene": [...]`: several pictures for an action, each `icon`, `x`, `y` (its middle),
  `size` and `rotate`, the later ones on top. The slide is 406 × 880 and the words start
  at y = 640, so keep pictures above 620. `bites` cuts round holes, `[x, y, radius]`.
- `"image": "dog.png"`: a picture of the user's own (from Canva, say), by its path from
  the lesson file.

In `text`, `\n` starts a second line: the first is red (the word being taught), the rest
blue. `background` is red, orange, yellow, green, cyan, blue, purple, pink, cream or white;
left out, the slides take turns.

## 3. Build it and show the user

```bash
node scripts/lesson.mjs build docs/lessons/animals.json
```

**Look at `lesson-build/animals/preview.jpg` yourself**, fix what is unclear, then send it
to the user. Nothing has been published yet.

## 4. Publish when they say so

```bash
node scripts/lesson.mjs publish docs/lessons/animals.json --folder "Folder name"
```

Run it as one plain command. It adds a new board and never changes another one; it stops if
the folder is not found or already has a lesson with that title. It needs the user's
Cloudflare key (D1 and R2, edit) in the environment and `api.cloudflare.com` allowed; never
ask for the key in chat. `--dry-run` only looks.

Give the user the link it prints, and say that the live site could not be opened from here.
Like every new board, it has a link that lets anyone who has it answer; Share turns it off.

To change a published lesson, the user edits the board, or publish it under a new title and
let them delete the old one. Never write over a board: its room keeps the live copy.
