# ValidateViz

See, audit and troubleshoot the data validation rules in your Google Sheets.

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy) ·
Repository: https://github.com/Primus-Izzy/ValidateViz ·
Website: https://primus-izzy.github.io/ValidateViz/

## Features

- **Analysis** of a sheet or of the selected cells: cells in use, cells with validation, coverage,
  cells with invalid data, and every distinct rule with the ranges it covers, its criteria in plain
  words, its help text and whether invalid data is rejected or only warned about.
- **Checks every rule type** against the current cell values: dropdowns from a list or a range,
  number rules, date rules (fixed and relative dates such as "after today"), text contains / does
  not contain / is exactly, valid email, valid URL and checkboxes (including custom checked and
  unchecked values). Text comparisons ignore upper and lower case, like Sheets. Custom-formula rules
  cannot be evaluated by a script, so their cells are reported as "not checked".
- **Visual rule map**: colors the cells that have validation by rule type (dropdowns, numbers,
  dates, text/email/URL, checkboxes, custom formulas), highlights invalid data in red and can add a
  note to each validated cell describing its rule. The map is made with conditional formatting, so
  your own cell colors are never changed; generating it again replaces the old map and
  **Clear Highlighting** removes everything it added (your own notes are kept).
- **Broken-rule finder**: lists the cells whose data breaks their rule and highlights them in red.
- **Audit report**: a sheet named "Validation Audit - ..." with a summary, one row per rule (sheet,
  ranges, type, criteria, invalid-data behavior, help text, cell counts) and every cell with
  invalid data, for the selected sheet or for all sheets. Running the audit again replaces only a
  report ValidateViz wrote earlier; a sheet of yours that happens to have the same name is never
  touched (the new report gets a numbered name).
- **Settings**: the default map options, the color of each rule type and how many cells to scan
  per sheet (100 to 200,000, default 50,000; results say when a sheet was only partly scanned).

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**a) Without any tools**

1. Create a Google Sheets spreadsheet and open **Extensions > Apps Script**.
2. In **Project Settings**, tick **Show "appsscript.json" manifest file in editor**.
3. For each file in [`src/`](src/), create a file with the same name in the editor and paste its
   contents: `Code.gs` (script file), `Sidebar.html`, `Styles.html`, `Settings.html` (HTML files)
   and replace `appsscript.json` (its time zone is `Etc/UTC`; dates in reports use your spreadsheet's
   own time zone).
4. Save, reload the spreadsheet and open **Extensions > ValidateViz** (the first run asks you to
   authorize the add-on).

**b) With [clasp](https://github.com/google/clasp)** (turn on the Apps Script API at
https://script.google.com/home/usersettings first)

```bash
npm install
npm run deploy -- login
npm run deploy -- setup
npm run deploy -- push
```

Then, in the Apps Script editor (`npm run deploy -- open`), choose **Deploy > Test deployments >
Install** and open the test spreadsheet.

## Usage

1. Open **Extensions > ValidateViz > Open Validation Visualizer**.
2. Choose a sheet under **Sheet Selection** (the active sheet is preselected) and click
   **Analyze Selected Sheet**. The results list each rule with its ranges and the number of cells
   with invalid data.
3. To inspect particular cells, select them in the sheet and click **Analyze Selected Range**; the
   **Visualize** tab shows their rules and invalid cells.
4. On the **Visualize** tab, choose the options and click **Generate Visual Map**. Click
   **Clear Highlighting** to remove the map.
5. On the **Audit** tab, choose the scope and click **Run Full Audit** to create the audit report
   sheet, or **Find Broken Rules Only** to list and highlight invalid data.
6. **Settings** (in the sidebar or the menu) sets the map defaults, colors and scan limit.

The same actions are in the **Extensions > ValidateViz** menu for the active sheet: Generate Rule
Map, Clear Rule Map, Audit All Rules, Find Broken Rules and Rule Details (for the selected cells).

## Permissions

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Read the validation rules and values of the spreadsheet the add-on is used in, add the map's conditional formatting and notes, create the audit report sheet, and store the settings in that spreadsheet. No other files are accessed. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the ValidateViz menu, sidebar and dialogs inside Google Sheets. |

## Privacy

ValidateViz runs entirely inside your Google account and makes no external network calls. It reads
the spreadsheet it is used in and writes only what you ask for (the rule map's conditional
formatting and notes, the audit report sheet). Settings and the bookkeeping needed to remove the
rule map are stored in the spreadsheet's document properties. No data leaves Google.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar and dialogs in headless Chromium (needs: npx playwright install chromium)
npm run check     # readable static-check report
```

- `src/`: the add-on (Apps Script server code, HTML for the sidebar and Settings dialog, manifest)
- `test/`: unit tests (`validateviz.test.mjs`) plus the shared static and smoke tests
- `test-ui/`: browser tests of the sidebar and the Settings dialog (`ui.test.mjs`, `validateviz-flows.test.mjs`)
- `tools/`: mock Apps Script runtime, static checker, browser harness and the clasp deploy helper
- `specs/`: the original design documents

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on
[GitHub](https://github.com/Primus-Izzy/ValidateViz/issues). Please run `npm test` and
`npm run test:ui` before opening a pull request.

## License

[MIT](LICENSE)
