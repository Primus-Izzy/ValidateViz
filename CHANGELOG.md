# Changelog

## 1.1.0 - 2026-12-08

### Fixed

- Running the audit from the sidebar no longer crashes the page: the server returned the new Sheet
  object, which the sidebar receives as `null`.
- Analyzing a sheet with dates or range-based dropdowns no longer crashes the sidebar (Dates and
  Range objects were sent to it).
- Settings opens (the dialog was missing).
- Valid dropdown values are no longer reported as broken, and lists read "One of: Yes, No" instead
  of "List: Yes,No, true".
- Email, URL, valid-date, date-comparison, relative-date, range-dropdown and custom-checkbox rules
  are now actually checked (wrong criteria names and placeholders made them always "valid" or
  always "broken"); number rules no longer accept text such as "12abc"; text rules are no longer
  case-sensitive.
- "Analyze Selected Range" works (it called a server API in the browser).
- Results of the audit, broken-rule search and range analysis now appear (switching tabs from a
  server callback threw an error).
- The visual map highlights empty validated cells too, no longer adds duplicate rules on every run,
  and honors its options.
- "Clear Highlighting" really removes the map (it only showed a message).
- Highlighting invalid data no longer overwrites cell backgrounds and borders.
- "All sheets" audits really cover all sheets; audit options are honored.
- The active sheet is preselected in the sheet list.
- Scanning is done in one batch per sheet instead of one call per cell (large sheets timed out),
  covers rules on empty cells below the data, and says when a sheet is only partly scanned.
- Dates use the spreadsheet's time zone.
- The audit report can no longer write user text as formulas, and long sheet names no longer make
  it fail.
- Rule Details shows every rule in the selection, not only the first.
- Sheet names, criteria, help text and cell values are HTML-escaped in the sidebar.
- An audit never replaces or skips a sheet it did not create: only a report that carries the
  ValidateViz title in A1 is replaced; a sheet of yours with the same name is kept and the report
  gets a numbered name.
- Clearing the rule map no longer risks deleting your own conditional formatting that looks like
  the map's (rules are recognised by a tag the add-on wrote), and works after a sheet is renamed.
- The manifest time zone is `Etc/UTC` instead of a hard-coded zone; displayed dates use the
  spreadsheet's time zone.

### Added

- Settings dialog: default map options, a color per rule type (with reset) and the number of cells
  to scan per sheet (100 to 200,000, default 50,000). The settings keys `maxCellsToAnalyze` and
  `highlightBrokenRules` from the previous build are kept.
- "Clear Rule Map" menu item.
- Optional notes describing each validated cell's rule (only on cells without a note; removed by
  Clear).
- Rule list with ranges, criteria, help text and invalid counts in the sidebar.
- "Not checked" count for custom-formula rules.

### Changed

- The visual map and invalid-data highlighting use conditional formatting tagged as ValidateViz
  rules, so they never change your own formatting and can be removed.
- The audit report lists one row per rule (with merged ranges) followed by the cells with invalid
  data, instead of one row per cell.
- Rules on the same kind of data are shown with friendly type names (Dropdown, Number, Date, Text,
  Email, URL, Checkbox, Custom formula).
- The sidebar and Settings share their styles (`Styles.html`).

### Removed

- The unused settings `autoGenerateMap`, `colorScheme` and `enableRealTimeValidation` (they had no
  effect), the "Include broken rule analysis" audit option (the audit always includes it) and the
  unreachable server helpers `getValidationStatistics`, `checkRuleCompliance`, `getVersion`,
  `analyzeValidationRule`, `getValidationColor` and `formatDate`.

## 1.0.0

- Original release.
