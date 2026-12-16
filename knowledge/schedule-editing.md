# Editing the schedule

How the programme gets onto the site today, what data the timeline needs, and the options for letting the association edit it themselves.

_Status: built. The plugin (0.2.0) has a Programma page in WP-admin: upload the Excel, keep it as a concept, publish, roll back. Last updated 2026-12-16._

## How it is delivered today

- On the site, the programme is published as **poster images** (PNG). The 2026 set is in `reference/2026/`: an overview, the Waevertent and the horeca.
- Behind the posters is an **Excel workbook** ("Tijdschema 2026"). It is a visual grid, not a list:
  - one tab with a title row, then time labels every half hour from 11:00 (each label spans two columns, so **one column is 15 minutes**);
  - a block per day (Donderdag, Vrijdag, …) with a row per location;
  - acts are **merged cells** stretched over their time slots;
  - each day has separate names for *middag* and *avond*.
- The workbook also holds a scratch tab with **artist fees** and a copy of the grid made for one person. **It must never be committed to this repo or uploaded to the site.** Only the programme itself belongs here.
- A grid like this is fragile to read by program: times come from merged-cell widths and locations from notes in brackets. The template (below) replaces it. **For now the prototype also reads the grid** (see "Temporary: the old grid"), so the association can see their current file on the new timeline while they switch.
- For the concept, the 2026 programme was typed over from the posters into `waeverstad-schedule/data/schedule.json`. Waevertent times were read off the poster.
- Until plugin 0.2.0 only someone comfortable editing JSON could change the programme. Now editors upload the Excel in WP-admin (see "In WordPress" below).

## What changes in 2027

Most days no longer have a separate afternoon and evening name. A day gets **one title** with its parts underneath:

> Maandag: **Uit je heilige losbol**, with *Rondje Waeverstad* as a part

and not "middag: Rondje Waeverstad, avond: Uit je heilige losbol". In the data this is a day theme with `parts` (see the README). The timeline shows it as the day banner with "Met **Rondje Waeverstad**" underneath. A day can still have two titles if it really needs them.

## What the timeline needs

The data format is documented in the README ("Updating the programme"). In plain terms:

**Per act**

| Field | Required | Notes |
|---|---|---|
| Day | yes | A date within the carnival days |
| Location | yes | One of the known locations (Waevertent, Buiten podium, Gij&Ik, Buskens, De Keizer, Dientje) |
| Start and end time | stages | `HH:MM`, with `24:00` for midnight |
| Daypart | horeca | Afternoon, evening or all day. Horeca has no exact times, and we never invent them |
| Name | yes | The act or event |
| "With" line | no | e.g. "Samen met de Gimmertse hoogheden" |
| Label | no | e.g. `18+` |
| Highlight | no | Yes or no. Marks a special moment (red flag), e.g. "Eerste vat aanslaan" |

**Per day:** the date and the title, with optional parts (e.g. "Rondje Waeverstad"), a subtitle and a label. Usually one title per day; two are allowed.

**Fixed per year:** the list of locations and which ones are stages and which are horeca. The daypart times (afternoon 13:00–19:00, evening 19:00–24:00) are also fixed per year.

This fits naturally in a spreadsheet with **one row per act**. The template (below) has three tabs: Programma, Dagen and Locaties.

## Options

| | Option | Effort | Who can edit | Risk |
|---|---|---|---|---|
| 1 | They send it in any format, the maintainer updates the JSON | None | Maintainer only | Every change waits for one person, including during carnival |
| 2 | **Excel template + upload in WP-admin** | Medium | Anyone with WP access | Low: validated and previewed before it goes live |
| 3 | Linked Google Sheet, read by the site directly | Medium | Anyone with access to the sheet | No check before going live. Depends on Google, and needs caching and a fallback |
| 4 | Edit screen inside WordPress (forms per day and act) | High | Anyone with WP access | More code to maintain. Clumsy for long lists of acts |

### Chosen: option 2, with an `.xlsx` template

The programme is already drafted in Excel, so volunteers keep their tool. What changes is the **shape** of the sheet: a list with one row per act instead of a drawn grid. Uploading the `.xlsx` directly (no CSV export) keeps it one step.

**Prototype:** https://baspa.github.io/waeverstad/prototype.html. It shows the flow to the association before any WordPress work is done:

1. Download the example Excel (`demo/assets/waeverstad-programma-voorbeeld.xlsx`, generated from `schedule.json` by `demo/build-template.py`). It holds the 2026 programme, with Monday already in the 2027 form.
2. Edit it in Excel, Numbers or Google Sheets and save as `.xlsx`.
3. Upload it on the prototype page: the timeline below is rebuilt from the file, or a list says per tab and row what is wrong.

The prototype reads the file in the browser and sends or stores nothing. The import scripts are shared with WP-admin:

| File | Role |
|---|---|
| `waeverstad-schedule/assets/import/xlsx-reader.js` | Unzips the `.xlsx` and reads cell values and fill colours; no library |
| `waeverstad-schedule/assets/import/import.js` | Maps the three tabs to the `schedule.json` format and checks every row; `fromBook` picks the template or the old grid |
| `waeverstad-schedule/assets/import/import-grid.js` | Temporary: reads the old timetable grid |
| `demo/prototype/renderer.js` | JavaScript port of the PHP renderer; `parity-test.mjs` checks the output is byte for byte the same |
| `demo/prototype/prototype.js` | The prototype's upload UI |

**The template** (column names are matched loosely, so "Van (of dagdeel)" and "van" both work):

- **Programma:** Dag, Locatie, Van, Tot, Naam, Met, Label, Bijzonder. Horeca puts *middag*, *avond* or *hele dag* in Van and leaves Tot empty.
- **Dagen:** Dag, Datum, Titel, Onderdelen (comma-separated), Ondertitel, Label. Two rows for the same day give two titles.
- **Locaties:** Naam, Soort (podium/horeca), Waar.
- **Uitleg:** instructions in Dutch, including "no prices, contact details or internal notes in this file".

**Checks** (errors block the upload; the message names the tab and row):
- The day exists in Dagen, and the date matches the weekday.
- The location exists in Locaties.
- Stages have a start and end time, and horeca has a daypart and no times.
- Times are readable (`19:30`, `19.30u`, `19u` or an Excel time). The end is after the start, and `00:00` as an end time means midnight. Acts running past midnight are refused with an explanation, because the timeline stops at 00:00.
- Acts on the same stage don't overlap.
- Highlights (`Bijzonder`) are only allowed on stages.
- Not a `.xlsx` (an old `.xls`, a password-protected or empty file, the old grid workbook): a plain message saying what to do.

### Temporary: the old grid

At the request of the site maintainer, the prototype and WP-admin also accept the old timetable workbook (`waeverstad-schedule/assets/import/import-grid.js`). It is a bridge, not a second format to keep. Once the association works from the template it can be removed: the file, its script tag in `demo/build.php`, its `wp_enqueue_script` in `includes/class-admin.php`, and the grid branch of `fromBook` in `import.js`.

How the grid is read:
- **Header row:** evenly spaced times (`11.00u`, `11.30u`, …) give the time of every column (15 minutes in the 2026 file).
- **Days:** a weekday name left of the times (Donderdag … Dinsdag) starts a day. That row holds the day titles, usually one for middag and one for avond. They show as "Titel A & Titel B" in the banner, as in 2026. A title block before 13:00 isn't used as a title.
- **Acts:** the rows below the day row. Each cell, usually merged over its slots, is one act.
- **Text in brackets:**
  - a location, e.g. `(tent)`, `(buiten)`, `(Gij&ik)`, `(buiten + tent)`;
  - a start time such as `(22.55u)`, which becomes "Begint om 22:55" if it differs from the block;
  - `(ovb)`, which becomes an "o.v.b." label;
  - anything else becomes the line under the name.
- **Location:** an act without one takes the first location named in the day title above it, and otherwise the Waevertent. Every location in the grid is drawn as a stage with times.
- **Highlights:** an orange cell (`FFC000`) of at most 30 minutes is a special moment with the red flag. Longer orange blocks (sing-alongs, the Cantus) are ordinary acts.
- **Dates:** the grid has none. They follow from the year in the title: carnival Thursday is 52 days before Easter, so 2027 runs from 4 to 9 February.
- **Left out, with a warning:**
  - "Opbouw" and "soundcheck" items;
  - a Wednesday;
  - a day that appears twice;
  - acts past midnight;
  - an act overlapping another in the same place (the first one stays).
  The grid is lenient on purpose: it shows what it can, and the warnings say what is missing.
- **Not in the grid:** the horeca and the parts per day. Those only come through the template.

With the 2026 workbook this gives 53 acts on 6 days, in the Waevertent, Buiten podium and Gij&Ik. That is the concept version: the posters were made from a later one.

### In WordPress: the Programma page

Editors (the `edit_pages` capability: editors and administrators, not authors or contributors) find **Programma** in the WP-admin menu.

- **Reading the file happens in the browser,** with the same scripts as the prototype, so the messages are the same. No PHP port of the importer was needed, and the `.xlsx` itself never reaches the server: only the resulting programme is posted, as JSON.
- **The server doesn't trust that JSON.** `includes/class-validator.php` rebuilds it field by field: known fields only, valid UTF-8 without control characters, length limits, real dates, stage times as HH:MM with the end after the start, horeca without times, at most 400 items a day. Text is escaped when the timeline is drawn. The form has a nonce, and every action checks the capability.
- **Concept, live, previous** (`includes/class-store.php`). An upload becomes the concept. Publishing moves the live version to *previous* and the concept to *live*. "Vorige versie terugzetten" swaps live and previous, so an undo can itself be undone. Before the first publish, *previous* is the bundled sample. Both actions purge LiteSpeed Cache and fire `waeverstad_schedule_live_changed`.
- **Storage is the database,** in three `wp_options` rows that aren't autoloaded. Files in the plugin folder can be downloaded by URL, so a programme that isn't announced yet must never be put there.
- **Checking a concept on the site:** a draft page with `[waeverstad_schedule source="concept"]` shows the concept with the site's own theme and fonts, with a "Concept" note above it. Anyone without `edit_pages` sees only the "not available" line, even if the page is published by mistake. The page is marked `DONOTCACHEPAGE` so a caching plugin doesn't keep a copy.
- **Tested** against a local WordPress with editor, contributor and logged-out sessions: upload (template, grid, a file with errors), concept page, publish, roll back twice, requests without a nonce or capability (403), and no unpublished names in what visitors or contributors receive.

Option 3 is attractive for last-minute changes during carnival. It could be added later as a second source, but not as the only source. A Google Sheet with the same three tabs would work with the same importer.

Whether a field plugin such as ACF is installed is unknown, because the front-end page doesn't show it. Check in WP-admin before considering option 4.

## Things to keep in mind

- **Stars depend on the act's identity.** A visitor's "Mijn programma" is stored per act, keyed on date, location, start time (or daypart) and name. Renaming an act or moving its start time during carnival removes it from visitors' stars. Fixing a typo before the programme is published is fine; changing names afterwards should be rare.
- **Stars are stored per year** (`year` in the data). A new year starts with an empty "Mijn programma".
- **No invented times for horeca.** If the association does have exact horeca times one year, the format would need to change. Don't put made-up times in the daypart fields.
- **Keep internal data out.** Fees, phone numbers and notes stay in the association's own workbook. The template only has the columns the site shows, and the importer ignores any other tabs or columns. It still can't stop someone typing a price into the "Met" field.

## Questions for the association

1. ~~What do you make the programme in today?~~ An Excel grid (see above).
2. Who puts it together, and who should be able to change it on the site? Can they work from the template instead of the grid?
3. How often does it change after it is published, and do changes happen during carnival itself?
4. Do the horeca venues ever have exact times, or always afternoon/evening?
5. When will the 2027 programme be ready? (2027 carnival: 4–9 February.)
