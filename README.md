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

## Install it on a phone

Open the Pages URL in **Safari** (iPhone) or **Chrome** (Android), then
**Share → Add to Home Screen** / **⋮ → Install app**. It opens full-screen and
works offline after that.

The page is public, but **the data is not** — entries live in the browser's
localStorage on that one device and are never uploaded. Anyone else opening the
URL gets an empty app.

## Backups

Settings → **Export a backup file** writes a `.json` you can email or AirDrop to
yourself; **Restore from backup** reads it back. Worth doing occasionally, since
clearing the browser's website data for this site erases everything.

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
