# ValidateViz test report

Version 1.1.0, 2026-12-08. This version is built on the owner's latest ValidateViz (the August 2026
remediation in `/home/user/gsheet/ValidateViz`) with everything from our review of the January copy
ported onto it. Line numbers in the bug list refer to the **owner's** `Code.gs`, `Sidebar.html`
(`Sidebar.html:` entries) as received.

## What the owner's version had already fixed

Of our 27 bugs the owner's version had **fixed 5 completely** (#1, #16, #17, #24, #26), **fixed 5
in part** (#3, #13, #15, #19, #21) and **still had 17** (#2, #4-#12, #14, #18, #20, #22, #23, #25,
#27). Their fixes were kept:

- #1: they wrote a Settings dialog; its two options, "Max cells to analyze" and "Highlight broken
  rules", are kept as the settings `maxCellsToAnalyze` and `highlightBrokenRules`, inside our fuller
  dialog.
- #16 `clearVisualRuleMap`; #17 broken cells use a conditional-format rule; #24 the server wrapper
  `getActiveRangeValidationDetails` (kept as a public function); #26 HTML escaping with a real
  `escapeHtml`.
- Parts of #13 (one batch read per sheet instead of one call per cell), #15 (rules grouped per type,
  tracked and replaced on each run), #19 (all-sheets audit, `analyzeWorkbookValidation`) and #3
  (Range objects turned into text by `serializeCriteriaValues_`).

They also added: sheet names escaped in the selector, `getAllSheets`, `onInstall`,
`createAddonMenu`, and the scan-size and highlight settings.

## How it was tested

| Suite | Command | Result |
|---|---|---|
| Static checks (syntax, sidebar/server wiring, menu handlers, Apps Script API typecheck, manifest scopes, XSS heuristics) | `npm test`, `npm run check` | 0 errors, 0 warnings |
| Runtime smoke tests (loads, menu in every auth mode, every menu item runs on a sample sheet) | `npm test` | pass |
| Unit tests (`test/validateviz.test.mjs`, mock Apps Script runtime) | `npm test` | 17 tests, all pass |
| Browser tests (`test-ui/ui.test.mjs`: every visible button; `test-ui/validateviz-flows.test.mjs`: 300 px sidebar on a sheet with rules and HTML in names, text and help text: analyze sheet, analyze selection, generate and clear the map, audit with a look-alike user sheet, broken rules, Settings load, save and rejected value) | `npm run test:ui` | 4 tests, all pass |

`npm test`: 33 tests, 33 pass, 0 fail. `npm run test:ui`: 4 tests, 4 pass, 0 fail.

The owner's checkers (`/home/user/gsheet/tools`, run on the final `src/`): `addon`, `wiring`,
`smoke`, `ux`, `xss`, `honesty`, `callgraph`, `scopes`, `apisig`, `run`, `idtest`, `crud`,
`formula`, `injection`, `undo`, `finance`, `logic`, `tz`, `locale`, `silent`, `stub`, `dead` and
`blast` all report 0 findings. `dead` found three unreachable functions on the first run
(`checkRuleCompliance`, `getValidationStatistics`, `getVersion`); they were removed. `smoke` only
notes that `Styles.html` makes no server call (it is a shared stylesheet). The checkers agreed with
ours everywhere; no scope or API disagreement came up.

### Unit tests

1. Analysis of a sheet with a range-based dropdown and date rules reaches the sidebar as plain data
   (the original sent Dates and Range objects, so the sidebar got `null`), with correct counts,
   coverage, invalid cells and criteria text.
2. List dropdowns accept their items regardless of case and multi-select values ("Yes, No"); only
   other values are invalid; criteria read "One of: Yes, No".
3. Number (text such as "12abc" is invalid), date-between (whole days in the spreadsheet's time
   zone), text-contains, email, URL and checkbox rules (default and custom values) flag exactly the
   invalid cells.
4. Custom-formula cells are counted as "not checked"; a relative "after today" rule is compared with
   today.
5. The visual map adds one tagged conditional-format rule per type plus one for invalid data, adds
   notes only to cells without a note, leaves cell colors and the user's own rules alone, replaces
   itself when generated again, and Clear removes exactly what it added.
6. The audit returns the report sheet's name (not a Sheet object), writes one row per rule and one
   per invalid cell, never writes user text as a formula, and replaces its sheet when run again.
7. Auditing all sheets skips audit reports, lists cells with sheet names and can highlight invalid
   data on each sheet.
8. Find Broken Rules highlights only the invalid cells, replaces the previous highlighting when run
   again and does not touch cell formatting.
9. Range details use the current selection when no range is given, group the rules and list the
   invalid cells; an invalid range gives a friendly error.
10. Settings: defaults (reading them writes nothing), invalid colors and limits rejected, values
    saved, and the scan limit is applied and reported ("first 38 of 1000 rows").
11. Menu items report on the active sheet (broken rules with examples, map, clear, audit) and
    explain when a sheet or selection has no rules.
12. Sidebar data marks the active sheet and provides the legend colors.
13. An empty sheet gives zero counts and an empty map; an unknown sheet name gives a friendly error.
14. The sidebar and Settings dialog open with the shared styles.
15. A sheet the add-on did not create is never replaced: a user's sheet named like a report keeps its
    content, the report gets a numbered name, re-running replaces only the add-on's own report, and
    an all-sheets audit skips reports but still scans the user's look-alike sheet.
16. The active-range helper (`getActiveRangeValidationDetails`) returns plain data for the current
    selection.
17. The scan limit accepts 100 to 200,000 cells (rejects values outside), and `onOpen` in
    `AuthMode.NONE` still builds the menu.

## Bugs in the owner's version that were still present (fixed)

Our numbering. "Owner" locations are in the owner's files.

| # | Owner location | Symptom | Fix |
|---|---|---|---|
| 2 | Code.gs:886 | The audit returned the new Sheet object; the sidebar received `null` and crashed. | Returns the sheet name and plain data. |
| 3 | Code.gs:126, 207 | Cell values (Dates) in the analysis reached the sidebar, so the whole result became `null` on sheets with dates. | All text and numbers. |
| 4 | Code.gs:357 | `criteriaValues.includes(value)` ran on `[items, showDropdown]`, so every filled dropdown was "broken". | Checks against the list items. |
| 5 | Code.gs:244 | Lists displayed as "List: Yes,No, true". | "One of: Yes, No". |
| 6 | Code.gs:282-298, 402-409 | `TEXT_IS_EMAIL`, `TEXT_IS_URL`, `DATE_IS_VALID` do not exist (real: `TEXT_IS_VALID_EMAIL`, `TEXT_IS_VALID_URL`, `DATE_IS_VALID_DATE`); no email, URL or date rule was ever checked; date comparisons and relative dates never. | Real criteria names; every rule type checked. |
| 7 | Code.gs:359-361 | Range dropdowns "assume valid for now". | Values compared with the source range (read once per range). |
| 8 | Code.gs:364-391 | `parseFloat` accepted "12abc". | Only real numbers (and dates as serial numbers). |
| 9 | Code.gs:408-409 | "Valid date" accepted any text `Date.parse` reads. | Only date values. |
| 10 | Code.gs:411-412 | Checkboxes with custom values always "broken". | Custom values supported. |
| 11 | Code.gs:393-400 | Text rules were case-sensitive. | Case-insensitive, like Sheets. |
| 12 | Code.gs:414, 420 | Custom formulas, unknown types and errors silently counted as valid. | Reported as "not checked". |
| 13 | Code.gs:75-82 | Silent cap of 1000 rows x 50 columns; rules on empty cells below the data missed (data range only). | Scan of the whole grid up to the configured limit with a notice when partly scanned. |
| 14 | Code.gs:430, 829 | `toLocaleDateString` / `toLocaleString` used the server locale and time zone. | Spreadsheet time zone. |
| 15 | Code.gs:696, 656 | `whenCellNotEmpty` colored only non-empty cells; map options in the sidebar ignored. | Formula-tagged rules that also color empty validated cells; options honored. |
| 18 | Code.gs:806-897 | Audit: header row above the summary, one row per cell, a `setBorder` call per broken row, names over 100 characters failed, text starting with "=" (criteria such as "Custom formula: =A1>0", help text, values) written as formulas. | Summary, one row per rule, invalid-cell list, batch writes, `safeCell_`, truncated names. |
| 19 | Sidebar.html:1125 | The audit checkboxes "create sheet" and "highlight" were never sent. | Sent and honored. |
| 20 | Code.gs:1029 | `sheet === getActiveSheet()` is never true in Apps Script. | Compares sheet IDs. |
| 21 | Code.gs:1040-1093 | `getUserSettings` wrote defaults as a side effect (also on a read-only sidebar open); `updateUserSettings` saved anything. | Read-only defaults; validated values. |
| 22 | Code.gs:1109 | `getValidationStatistics` divided by zero on empty sheets; unreachable. | Removed (the analysis has coverage and counts). |
| 23 | Code.gs:1217, Sidebar.html:995 | Rule Details (menu and sidebar) showed only the first rule. | All rules, grouped. |
| 25 | Sidebar.html:850 | `switchTab` used the global `event`; called from server callbacks it threw, so audit, range and broken-rule results never showed. | Tabs switched by name. |
| 27 | Sidebar.html:1197 | Opening Settings had no handlers. | Both handled. |

## New bugs found in the owner's version

| # | Owner location | Symptom | Fix |
|---|---|---|---|
| N1 | Code.gs:595-604 | When a map rule's exact ranges no longer matched, `removeTrackedRules_` fell back to deleting every rule with the same condition and background, which includes a user's own "cell not empty" rule of the same color. | Rules are recognised by a formula tag the add-on wrote (`ISTEXT("ValidateViz ...")`); the stored range fingerprint is used only when a rule's condition cannot be read. |
| N2 | Code.gs:557 | The tracked-rule store was keyed by sheet name, so renaming a sheet orphaned its rules. | Keyed by sheet ID and recognised by the tag. |
| N3 | Code.gs:796-803 | The audit deleted any sheet named "Validation Audit - X", even one the user made (data loss). | Only sheets whose A1 holds the ValidateViz title (and whose name has the prefix) are replaced or skipped; otherwise the report gets a numbered name. Covered by a test. |
| N4 | Code.gs:748 | The all-sheets audit skipped any sheet whose name started with "Validation Audit - ", including the user's own. | Skips only sheets that carry the ValidateViz title. |
| N5 | appsscript.json | Time zone `Africa/Lagos` hard-coded. | `Etc/UTC`; every displayed date uses the spreadsheet's time zone. |

## Features ported from our version (the owner's lacked them)

- Real checking of every rule type (see bugs 4-12), including relative dates, range dropdowns,
  custom checkbox values and a "not checked" count for custom formulas.
- Rule list with ranges, criteria in words, help text, "rejects or warns" and invalid counts.
- Visual map with conditional formatting that is tagged and removable (rule colors per type are
  configurable), optional notes describing each validated cell's rule (only on cells without a
  note), "Clear Rule Map" menu item, `LockService` around the changes.
- Audit report with summary, one row per rule and invalid-cell list; options honored.
- Settings dialog: colors per rule type with reset, map defaults, scan limit (100 to 200,000, default
  50,000 -- the owner's default of 5,000 came from the per-cell loops and would have cut most
  sheets short; their key `maxCellsToAnalyze` is kept, a value they saved is respected).
- Sidebar: one server call at load, legend from settings, stat cards, tab switching by name,
  Refresh, 300 px layout.

## Owner features kept

Settings keys `maxCellsToAnalyze` and `highlightBrokenRules`; the public functions `getAllSheets`,
`getActiveRangeValidationDetails`, `analyzeSheetValidation`, `createVisualRuleMap`,
`clearVisualRuleMap`, `createValidationAuditSheet`, `findAndHighlightBrokenRules`, `getUserSettings`,
`updateUserSettings`; the menu (`createAddonMenu`, same items plus Clear Rule Map); `onInstall`;
all-sheets audit; the owner's header comment. Nothing of theirs was removed except the unreachable
helpers `checkRuleCompliance`, `getValidationStatistics`, `getVersion` (flagged by their own `dead`
checker; the original had them and nothing called them) and the unused settings
(`showRuleTooltips` is now a real option; `autoGenerateMap`, `colorScheme` and
`enableRealTimeValidation` had no effect and were dropped).

## Known limitations

- Custom-formula rules cannot be evaluated by a script; their cells are reported as "not checked".
- Text comparisons are case-insensitive and dropdown values are compared as displayed; a very
  unusual number format could make a valid dropdown value look different from its list item.
- Relative date rules are compared with today's date in the spreadsheet's time zone at scan time.
- Each sheet is scanned from the top up to "Cells to scan"; results say when a sheet was only
  partly scanned. The audit lists at most 10,000 invalid cells; the sidebar shows the first 200.
- If you edit the formula of a ValidateViz map rule by hand, Clear may leave that rule behind;
  delete it in Format > Conditional formatting (its formula mentions "ValidateViz").
- Re-running an audit replaces only the report ValidateViz wrote; if a sheet of yours has the same
  name, the report is named "... (2)", "... (3)".

## Mock runtime differences found (worked around in the tests)

- The mock returns the same object for the same sheet, so `sheet === spreadsheet.getActiveSheet()`
  is true in the mock but false in real Apps Script (the active-sheet bug did not show).
- Conditional format rules built in the mock do not implement `getBooleanCondition()`, so the rule's
  formula tag cannot be read; the add-on then uses its stored range fingerprint, which is what the
  tests exercise. The tag path (real Sheets) is covered only by the manual checklist.
- The shared sample spreadsheet has no data validation, so scenarios use their own fixtures (rules
  created through `SpreadsheetApp.newDataValidation()` inside the mock).

## Manual checklist (real Google Sheets)

1. Install a test deployment; Extensions > ValidateViz appears, also before authorizing.
2. Add a list dropdown (Yes, No), a range dropdown on another sheet, a number rule, a date rule, an
   email rule, a checkbox with custom values and a custom-formula rule; type valid and invalid
   values, including "yes" in lower case.
3. Analyze Selected Sheet: every rule is listed with its ranges; the invalid count matches the red
   triangles Sheets shows; custom-formula cells are "not checked".
4. Generate Visual Map with notes: cells are colored by type, invalid ones red, notes appear only
   on cells without a note; your own cell colors are unchanged. Add your own conditional format rule
   (same color as a map color) first: after Generate and Clear it is still there (N1). Generate
   again: Format > Conditional formatting shows no duplicates. Rename the sheet, then Clear: the map
   is removed (N2).
5. Run Full Audit for all sheets: the report lists each rule once plus the invalid cells, with the
   audit time in the spreadsheet's time zone (File > Settings > Time zone different from UTC). Create
   your own sheet named "Validation Audit - <sheet>" with some data first: it is untouched and the
   report is named "(2)" (N3). Run it again: only "(2)" is replaced.
6. Find Broken Rules from the menu: invalid cells are highlighted and listed in the message.
7. Select a few cells and use Rule Details (menu) and Analyze Selected Range (sidebar).
8. Settings: change a color and the scan limit, save, generate the map again: the new color is used.
9. Every menu item on an empty sheet and with no rules gives a message or a toast (no silent no-op).
10. Nothing in your own cells is changed: values, formulas and formats stay (only notes starting with
    "ValidateViz:" are added and removed).
11. Open the sidebar at the standard 300 px width: no horizontal scrolling.
