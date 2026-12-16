# Waeverstad

Website work for **Waeverstad Feest!**, the carnival celebration on and around 't Ridderplein in Gemert ([waeverstadfeest.nl](https://waeverstadfeest.nl)).

The first piece is a new programme page. The old page showed the programme as three poster images, which are unreadable on a phone. This replaces them with a timeline that works one-handed in the crowd and still looks like the rest of the site.

**Live concept:** https://baspa.github.io/waeverstad/ (2026 sample programme; use the links in the top bar to simulate a moment during carnival)

**Prototype, Excel upload:** https://baspa.github.io/waeverstad/prototype.html. Upload a filled-in Excel template and the timeline is rebuilt from it. This shows the association how editing could work. For now it also reads the old timetable workbook (the grid with 15-minute columns). It runs entirely in the browser; the real WP-admin upload isn't built yet.

## What's in here

| Path | What |
|---|---|
| `waeverstad-schedule/` | WordPress plugin with the `[waeverstad_schedule]` shortcode |
| `waeverstad-schedule/data/schedule.json` | The sample programme (2026), shown until an editor publishes one in WP-admin |
| `demo/build.php` | Builds the public concept and prototype pages into `docs/` using the same renderer |
| `demo/build-template.py` | Builds the example Excel template from `schedule.json` |
| `waeverstad-schedule/assets/import/` | Reads an uploaded `.xlsx` in the browser: xlsx reader, template importer, temporary importer for the old timetable grid. Used by WP-admin and the prototype |
| `demo/prototype/` | The public upload prototype: its UI, the JS port of the renderer, parity test |
| `docs/` | GitHub Pages output (do not edit by hand; rebuild instead) |
| `reference/2026/` | The old posters and logo, kept as source material |
| `PRODUCT.md` | Product context: who uses this, constraints, principles |
| `DESIGN.md` | The design system as built: colours, type, components, rules |
| `knowledge/` | Background notes and open decisions, e.g. [how the association could edit the schedule](knowledge/schedule-editing.md) |
| `.impeccable/` | Design decision records (surface brief, decision sketches) |

## How the timeline works

- **Phone:** time runs horizontally and every location is a row. You swipe through the day; location labels stay pinned on the left. On a carnival day it opens on the current time, with a red **NU** sticker on the time line.
- **Desktop** (timeline at least 1000px wide): the axis turns and time runs downwards, like the old Waevertent poster. The whole day fits without horizontal scrolling.
- **Horeca** only has *middag*/*avond* (afternoon/evening), not exact times. Those entries span the daypart instead of pretending to have a start time. Several entries in the same daypart get their own lane.
- **Stars** save acts to "Mijn programma", which shows the starred acts of every day as one list. Tapping an act jumps back to it on the timeline. Stars are stored in the visitor's browser (localStorage), with no account and nothing sent anywhere.
- **The NOW line** runs behind the programme blocks, so it never strikes through an act's name; the act that is on now gets a white block with a red outline.
- **Without JavaScript** every day renders stacked underneath each other, so the content is always there.

The HTML is rendered server-side in PHP (`includes/class-renderer.php`); `schedule.js` only adds day switching, the NOW line and stars.

## Installing on the WordPress site

1. Zip the plugin folder: `zip -r waeverstad-schedule.zip waeverstad-schedule -x '*.DS_Store'`
2. In WordPress: *Plugins → Add New → Upload Plugin*, choose the zip, activate.
3. Edit the `/programma/` page in Divi, add a **Code** (or Text) module and put in:
   ```
   [waeverstad_schedule]
   ```
   Optional: `[waeverstad_schedule title=""]` hides the plugin's own "Programma" heading, if the Divi hero already shows one.

   Until a programme is published in WP-admin (see below), this shows the 2026 sample.
4. Recommended page tweaks in Divi:
   - Remove the three poster images.
   - Make the hero on this page short (or remove it), so the timeline is visible without scrolling on a phone.
   - On phones, give the row containing the shortcode a width of 100% with ~16px padding. On touch screens the timeline already runs edge to edge.
   - If the site header is fixed on desktop, set its height so sticky labels don't hide behind it:
     ```css
     .wvp { --wvp-sticky-top: 80px; }
     ```

The plugin uses the theme's own fonts: `WAEV` (Intro Rust, already loaded by the theme) for display text and Poppins for body text. It doesn't load any fonts itself.

## Updating the programme

Editors (anyone who may edit pages) do this in WP-admin under **Programma**:

1. Choose the filled-in Excel file: the template, or for now the old timetable grid. The browser reads it and lists what is wrong per tab and row, or what will be saved.
2. **Opslaan als concept.** The server checks the programme again and stores it as the concept. Visitors don't see it.
3. Check it in the preview on that page, or on a *draft* page with `[waeverstad_schedule source="concept"]`. That shortcode only shows the concept to logged-in editors (everyone else gets the "not available" line) and keeps the page out of the cache.
4. **Publiceren op de site.** Every `[waeverstad_schedule]` now shows it. The version it replaced is kept: **Vorige versie terugzetten** swaps the two, and pressing it again swaps them back.

Publishing and rolling back purge the LiteSpeed Cache (which the site uses) so visitors don't keep the old timeline. Another page cache can hook `waeverstad_schedule_live_changed`.

**Unpublished programmes stay out of files.** The plugin stores the live, concept and previous programme in the database (`wp_options`: `waeverstad_schedule_live`, `waeverstad_schedule_concept`, `waeverstad_schedule_previous`, not autoloaded). Anything in the plugin folder can be downloaded by URL, so never put an unreleased programme in `data/`, and never in this public repo. Deactivating the plugin keeps the options; deleting it in WordPress removes them.

### The format

The importers produce this structure, the server stores it, and the bundled sample uses it:

```jsonc
{
  "year": 2027,
  "sample": false,                 // true shows a "Voorbeeldprogramma" tag
  "note": "Optional line shown under the timeline.",
  "dayparts": {
    "afternoon": {"label": "Middag", "from": "13:00", "to": "19:00"},
    "evening":   {"label": "Avond",  "from": "19:00", "to": "24:00"}
  },
  "locations": [
    {"id": "waevertent", "name": "Waevertent", "kind": "stage"},
    {"id": "buiten", "name": "Buiten podium", "kind": "stage", "where": "op ’t Waeverplein"},
    {"id": "gijik", "name": "Gij&Ik", "kind": "bar"}
  ],
  "days": [
    {
      "date": "2027-02-04",
      // usually one title per day; parts show as "Met Rondje Waeverstad" under it
      "themes": [{"title": "Uit je heilige losbol", "parts": ["Rondje Waeverstad"], "with": "Optional subtitle", "label": "18+"}],
      "items": [
        // stages: exact times
        {"location": "waevertent", "session": "Carnaval XXL", "from": "19:00", "to": "20:30", "title": "Act name", "with": "Optional line"},
        // special moment (red flag)
        {"location": "waevertent", "from": "15:15", "to": "15:30", "title": "Eerste vat aanslaan", "highlight": true},
        // bars: afternoon | evening | allday
        {"location": "gijik", "daypart": "evening", "title": "Apres ski party", "with": "DJ MCHL"}
      ]
    }
  ]
}
```

- `kind: "stage"` locations get a time axis; `kind: "bar"` locations sit under the HORECA divider and use dayparts.
- Use `"24:00"` for midnight.
- An upload is rebuilt by `includes/class-validator.php` before it is stored: unknown fields (such as `note` and `session`) are dropped, text is cleaned and limited in length, `dayparts` is fixed, and `year` follows from the dates. Anything that breaks the rules above is refused with a Dutch message.
- A different file for the sample can be set with the `waeverstad_schedule_data_path` filter.
- A visitor's stars are stored per `year`, so a new year starts with a clean "Mijn programma".

## Building the demo pages

```sh
python3 demo/build-template.py        # only when schedule.json changed: rebuilds the example Excel (needs openpyxl)
php demo/build.php                    # writes docs/index.html, docs/prototype.html and docs/assets/
node demo/prototype/parity-test.mjs   # the JS renderer must give byte-identical HTML to the PHP one
```

Serve `docs/` locally (e.g. `php -S 127.0.0.1:8000 -t docs`), or push: GitHub Pages serves `docs/` from `main`. Add `?now=2026-02-14T16:20` to any URL to pretend it's that moment.

The prototype can't rely on PHP, so `demo/prototype/renderer.js` is a line-by-line port of `class-renderer.php`. Change both together and run the parity test. The Excel template's tabs and column names are the contract with `waeverstad-schedule/assets/import/import.js`; [knowledge/schedule-editing.md](knowledge/schedule-editing.md) describes them and the checks.

Never commit the association's own programme workbook: it contains artist fees.

The demo uses **Lilita One** as a stand-in, because Intro Rust is a commercial font and isn't included in this public repo. Lilita One and Poppins are OFL fonts and are self-hosted from `demo/assets/fonts/` (licences next to them), so the demo makes no requests to Google. Never add Intro Rust or other commercial font files there: `.gitignore` only lets that folder through.

## Open points

- The 2027 programme is only partly known and is kept out of this repo; it goes in through WP-admin as a concept. The bundled 2026 data is a sample; times in the Waevertent were read off the poster.
- A clean cut-out of the mascot illustration would be nice for the page, but we need to ask the association for the original file.
- Linking programme items to the Tickets page hasn't been decided.
- Editing by volunteers: built as the Programma page in WP-admin (Excel template, concept, publish, roll back). The association still has to switch from the old grid to the template; the grid importer is temporary.
- Ideas for later, from the design review: a cue for what's up next when the live act ends; the page title as the tilted ribbon banner from the posters; a sharper version of the woven background for phones.
