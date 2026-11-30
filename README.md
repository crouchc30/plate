# Plate

A private, offline food tracker. Runs in the browser, installs to a phone home
screen like a normal app, works with no signal, and keeps everything on the
device — no account, no server, no analytics.

## What it does

Tracks **trying new foods** in small graded steps, instead of tracking nutrition.

- You list the foods you already eat comfortably.
- It suggests new ones built outward from that list, and shows the reason:
  *"Croutons, like Saltine crackers — both crunchy and dry, both salty."*
  Foods are matched on texture, temperature, wetness, colour and form.
- Each new food has a nine-step ladder, from *in the room with me* up to
  *eat a few bites*, with smelling, touching, licking and bite-and-spit between.
- You log how far you got and how you felt before and after.

Design rules it sticks to: no calories, weight, macros, or health ratings
anywhere; a logged attempt counts whether or not you liked the food; nothing ever
asks you to remove a food from your comfortable list; and there are no streaks to
break.

## Campus menus

The app reads W&L's dining menu and tells you what's being served **right now**
that's a small step for you — venue and station included, so you know where to
walk.

`menu.json` is produced by `tools/fetch_menu.py` from W&L's feed at
`https://my.wlu.edu/x21625.xml` (Café 77, Marketplace breakfast/lunch/dinner).
That feed sends no CORS headers, so a browser on github.io cannot read it
directly — instead `.github/workflows/menu.yml` runs the script twice a day and
commits the result, and the app loads it from its own origin.

Menu lines are free text, so `menu.js` tags them: it matches a line to a food
already in `foods.js` where it can, and otherwise infers texture and flavour from
how the dish is cooked and what's in it. Currently 242 of 256 menu lines get
tagged; the rest are topping bars and "Chef's Choice", which are skipped on
purpose.

A launchd job on the Mac (`tools/refresh_menu.sh`, loaded from
`~/Library/LaunchAgents/com.plate.menu.plist`) does the same thing at 7:30am and
4:30pm as a fallback for when the Action isn't set up or the repo is quiet.

**The repo lives at `~/plate`, with an alias at `~/Desktop/bite-by-bite`.** It
can't live on the Desktop: macOS refuses launchd agents access to Desktop,
Documents and Downloads, and the job fails with "Operation not permitted". Keep
it out of those three folders.

If everything stops, run `python3 tools/fetch_menu.py` and commit `menu.json`
yourself — the app behaves identically.

## Install it on a phone

Open the Pages URL in **Safari** (iPhone) or **Chrome** (Android), then
**Share → Add to Home Screen** / **⋮ → Install app**. It opens full-screen and
works offline after that.

The page is public, but **the data is not** — entries live in the browser's
localStorage on that one device and are never uploaded. Anyone else opening the
URL gets an empty app.

## Keeping your data

Three layers, because a phone-only app has exactly one way to lose everything:

1. **Two copies on the device.** Every save writes to localStorage *and* mirrors
   to IndexedDB. If iOS evicts one, the app restores from the other on next open
   and tells you it did.
2. **Persistent storage.** On first run the app asks the browser not to evict it
   (`navigator.storage.persist()`). Granted on Android; iOS treats it as a hint.
3. **Real backups.** Settings → **Back up now** opens the iOS share sheet so the
   file goes straight into Files or iCloud Drive. The app nags you on the home
   screen once it's been 14 days and you have logs to lose. **Restore from
   backup** reads the file back.

None of that survives deleting the app *and* clearing website data *and* having
no exported file. Do step 3 occasionally.

## Editing it

| I want to… | Edit |
|---|---|
| Add foods, change sensory tags | `foods.js` |
| Reword the ladder steps | `LADDER` at the top of `app.js` |
| Change how matching is weighted | `BASE_W` and `weights()` in `app.js` |
| Change what counts as a "tiny step" | `stepSize()` in `app.js` |
| Change colours | the `:root` blocks at the top of `styles.css` |
| Regenerate the icons | `python3 make_icons.py` |

**After any edit, bump the `CACHE` version in `sw.js`** (`plate-v3` → `-v4`).
Otherwise phones keep serving the cached old version.

GitHub Pages also caches files for about ten minutes, so a change can look like
it didn't deploy when it actually did. Wait it out, or pull-to-refresh twice.

You can also add foods from inside the app — My Foods → **Create a food** — which
is the right move for anything specific to one dining hall.

No dependencies and no build step. Open `index.html` and it runs.
