// Unit tests for ValidateViz, run against the mock Apps Script runtime (tools/gas-mock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
// Midnight in New York, the mock spreadsheet's time zone.
const nyDate = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 5));
const plain = value => JSON.parse(JSON.stringify(value));

/** A runtime whose sheets get data validation rules from Apps Script code run inside the mock. */
function runtimeWithRules(sheets, rulesCode, options = {}) {
  const rt = createAddonRuntime(SRC, { spreadsheet: { name: 'Test', sheets }, ...options });
  rt.eval(`(function () {
    const ss = SpreadsheetApp.getActive();
    const dv = () => SpreadsheetApp.newDataValidation();
    const ny = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 5));
    ${rulesCode}
  })()`);
  return rt;
}

const groupFor = (analysis, typeLabel) => analysis.ruleGroups.find(group => group.typeLabel === typeLabel);

test('analysis returns plain data the sidebar can receive, even with dates and range dropdowns', () => {
  const rt = runtimeWithRules({
    Data: [['Region', 'Due'], ['North', nyDate(2024, 1, 5)], ['Mars', nyDate(2023, 12, 1)]],
    Lists: [['North'], ['South']],
  }, `
    const data = ss.getSheetByName('Data');
    data.getRange('A2:A3').setDataValidation(dv().requireValueInRange(ss.getSheetByName('Lists').getRange('A1:A2')).build());
    data.getRange('B2:B3').setDataValidation(dv().requireDateAfter(ny(2024, 1, 1)).build());
  `);
  const analysis = rt.callFromClient('analyzeSheetValidation', 'Data');

  assert.notEqual(analysis, null, JSON.stringify(rt.state.clientProblems));
  assert.equal(analysis.success, true);
  assert.equal(analysis.cellsWithValidation, 4);
  assert.equal(analysis.totalCells, 6);
  assert.equal(analysis.coverage, 67);
  assert.equal(analysis.brokenCount, 2);
  assert.deepEqual(analysis.brokenRules.map(cell => cell.address), ['A3', 'B3']);
  assert.equal(groupFor(analysis, 'Dropdown (range)').criteria, 'One of the values in Lists!A1:A2');
  assert.equal(groupFor(analysis, 'Date').criteria, 'Date after 2024-01-01');
});

test('dropdown lists accept their items regardless of case and flag other values', () => {
  const rt = runtimeWithRules({ Sheet1: [['Status'], ['Yes'], ['no'], ['maybe'], ['Yes, No'], ['']] }, `
    ss.getSheetByName('Sheet1').getRange('A2:A10').setDataValidation(dv().requireValueInList(['Yes', 'No']).setHelpText('Pick one').build());
  `);
  const analysis = plain(rt.call('analyzeSheetValidation', 'Sheet1'));
  const group = groupFor(analysis, 'Dropdown (list)');

  assert.equal(group.criteria, 'One of: Yes, No');
  assert.equal(group.ranges, 'A2:A10');
  assert.equal(group.cellCount, 9);
  assert.equal(group.helpText, 'Pick one');
  // "Yes", "no" and the multi-select value "Yes, No" are valid; only "maybe" is not.
  assert.deepEqual(analysis.brokenRules.map(cell => `${cell.address}=${cell.value}`), ['A4=maybe']);
});

test('number, date, text, email, URL and checkbox rules are checked like Sheets does', () => {
  const rt = runtimeWithRules({
    Sheet1: [
      ['Qty', 'Due', 'Code', 'Email', 'Site', 'Done', 'Answer'],
      [5, nyDate(2024, 1, 31), 'xABCx', 'a@b.co', 'example.com', true, 'Yes'],
      [50, nyDate(2024, 2, 1), 'xyz', 'bad-email', 'not a url', 'Yes', 'Maybe'],
      ['12abc', 'soon', '', '', 'https://x.org/a?b=1', false, true],
    ],
  }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A4').setDataValidation(dv().requireNumberBetween(1, 10).setAllowInvalid(false).build());
    sheet.getRange('B2:B4').setDataValidation(dv().requireDateBetween(ny(2024, 1, 1), ny(2024, 1, 31)).build());
    sheet.getRange('C2:C4').setDataValidation(dv().requireTextContains('abc').build());
    sheet.getRange('D2:D4').setDataValidation(dv().requireTextIsEmail().build());
    sheet.getRange('E2:E4').setDataValidation(dv().requireTextIsUrl().build());
    sheet.getRange('F2:F4').setDataValidation(dv().requireCheckbox().build());
    sheet.getRange('G2:G4').setDataValidation(dv().requireCheckbox('Yes', 'No').build());
  `);
  const analysis = plain(rt.call('analyzeSheetValidation', 'Sheet1'));

  assert.deepEqual(analysis.brokenRules.map(cell => cell.address).sort(), ['A3', 'A4', 'B3', 'B4', 'C3', 'D3', 'E3', 'F3', 'G3', 'G4'].sort());
  assert.equal(groupFor(analysis, 'Number').allowInvalid, false);
  assert.equal(groupFor(analysis, 'Email').criteria, 'Valid email address');
  assert.equal(groupFor(analysis, 'URL').criteria, 'Valid URL');
  assert.equal(groupFor(analysis, 'Date').criteria, 'Date between 2024-01-01 and 2024-01-31');
  assert.equal(analysis.ruleGroups.find(group => group.criteria.startsWith('Checkbox (checked')).criteria, 'Checkbox (checked "Yes", unchecked "No")');
});

test('custom formulas are reported as not checked, and relative dates are compared with today', () => {
  const rt = runtimeWithRules({ Sheet1: [['Code', 'When'], ['AB', nyDate(2000, 1, 1)], ['ABC', nyDate(2100, 1, 1)]] }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A3').setDataValidation(dv().requireFormulaSatisfied('=LEN(A2)=2').build());
    sheet.getRange('B2:B3').setDataValidation(dv().withCriteria(SpreadsheetApp.DataValidationCriteria.DATE_AFTER_RELATIVE, [SpreadsheetApp.RelativeDate.TODAY]).build());
  `);
  const analysis = plain(rt.call('analyzeSheetValidation', 'Sheet1'));

  assert.equal(analysis.uncheckedCount, 2);
  assert.equal(groupFor(analysis, 'Custom formula').uncheckedCount, 2);
  assert.equal(groupFor(analysis, 'Custom formula').invalidCount, 0);
  assert.equal(groupFor(analysis, 'Date').criteria, 'Date after today');
  assert.deepEqual(analysis.brokenRules.map(cell => cell.address), ['B2']);
});

test('the visual map colors validated cells with tagged conditional formatting and can be regenerated and cleared', () => {
  const rt = runtimeWithRules({ Sheet1: [['Status', 'Qty'], ['Yes', 5], ['maybe', 50]] }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A5').setDataValidation(dv().requireValueInList(['Yes', 'No']).build());
    sheet.getRange('B2:B3').setDataValidation(dv().requireNumberBetween(1, 10).build());
    sheet.getRange('A2').setNote('My own note');
    sheet.getRange('A3').setBackground('#00ff00');
    const own = SpreadsheetApp.newConditionalFormatRule().whenCellEmpty().setBackground('#000000').setRanges([sheet.getRange('D1:D9')]).build();
    sheet.setConditionalFormatRules([own]);
  `);
  const sheet = rt.spreadsheet.getSheetByName('Sheet1');
  const rangesOf = () => plain(sheet.getConditionalFormatRules().map(rule => rule.getRanges().map(r => r.getA1Notation()).join(',')));

  let result = plain(rt.callFromClient('createVisualRuleMap', 'Sheet1', { colorByType: true, highlightBroken: true, showTooltips: true }));
  assert.equal(result.rulesCreated, 2);
  assert.equal(result.brokenHighlighted, 2);
  assert.equal(result.notesAdded, 5);
  assert.deepEqual(rangesOf(), ['A3:B3', 'A2:A5', 'B2:B3', 'D1:D9']);
  assert.equal(rt.spreadsheet.getRange('Sheet1!A2').getNote(), 'My own note');
  assert.match(rt.spreadsheet.getRange('Sheet1!A4').getNote(), /^ValidateViz: Dropdown \(list\): One of: Yes, No/);
  assert.equal(rt.spreadsheet.getRange('Sheet1!A3').getBackground(), '#00ff00');

  // Generating again replaces the previous map instead of piling up rules.
  rt.call('createVisualRuleMap', 'Sheet1', { colorByType: false, highlightBroken: false, showTooltips: false });
  assert.deepEqual(rangesOf(), ['A2:A5,B2:B3', 'D1:D9']);
  assert.equal(rt.spreadsheet.getRange('Sheet1!A4').getNote(), '');

  rt.call('createVisualRuleMap', 'Sheet1', { showTooltips: true });
  result = plain(rt.call('clearVisualRuleMap', 'Sheet1'));
  assert.deepEqual([result.rulesRemoved, result.notesRemoved], [3, 5]);
  assert.deepEqual(rangesOf(), ['D1:D9']);
  assert.equal(rt.spreadsheet.getRange('Sheet1!A2').getNote(), 'My own note');
});

test('the audit returns plain data with the report sheet name and writes one row per rule plus the invalid cells', () => {
  const rt = runtimeWithRules({ Sheet1: [['Status', 'Note'], ['Yes', '=formula?'], ['maybe', 'x']] }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A10').setDataValidation(dv().requireValueInList(['Yes', 'No']).build());
    sheet.getRange('B2:B3').setDataValidation(dv().requireTextEqualTo('x').setHelpText('=not a formula').build());
  `);
  rt.spreadsheet.getRange('Sheet1!B2').setValue("'=formula?");
  const result = rt.callFromClient('createValidationAuditSheet', 'Sheet1', { scope: 'current', createSheet: true });

  assert.notEqual(result, null, JSON.stringify(rt.state.clientProblems));
  assert.equal(result.auditSheetName, 'Validation Audit - Sheet1');
  assert.equal(result.analysis.ruleGroups.length, 2);
  const rows = rt.values('Validation Audit - Sheet1');
  const header = rows.findIndex(row => row[0] === 'Sheet' && row[1] === 'Range');
  assert.deepEqual(rows[header + 1].slice(0, 5), ['Sheet1', 'A2:A10', 'Dropdown (list)', 'One of: Yes, No', 'Warning']);
  assert.equal(rows[header + 2][5], '=not a formula');
  assert.equal(rt.formulas('Validation Audit - Sheet1').length, 0, 'user text is never written as a formula');
  const invalidHeader = rows.findIndex(row => row[1] === 'Cell');
  assert.deepEqual(rows.slice(invalidHeader + 1, invalidHeader + 3).map(row => `${row[1]}=${row[2]}`), ['B2==formula?', 'A3=maybe']);

  // Running the audit again replaces the report instead of adding another sheet.
  rt.call('createValidationAuditSheet', 'Sheet1', { scope: 'current' });
  assert.deepEqual(rt.sheetNames(), ['Sheet1', 'Validation Audit - Sheet1']);
});

test('auditing all sheets covers every sheet except audit reports and can highlight the invalid data', () => {
  const rt = runtimeWithRules({ One: [['A'], ['bad']], Two: [['B'], [99]] }, `
    ss.getSheetByName('One').getRange('A2').setDataValidation(dv().requireValueInList(['ok']).build());
    ss.getSheetByName('Two').getRange('A2').setDataValidation(dv().requireNumberLessThan(10).build());
  `);
  rt.call('createValidationAuditSheet', 'One', { scope: 'current' });
  const result = plain(rt.call('createValidationAuditSheet', null, { scope: 'all', highlightIssues: true }));

  assert.equal(result.sheetsAudited, 2);
  assert.equal(result.highlightedSheets, 2);
  assert.deepEqual(result.analysis.sheets, ['One', 'Two']);
  assert.deepEqual(result.analysis.brokenRules.map(cell => cell.address), ['One!A2', 'Two!A2']);
  assert.equal(rt.spreadsheet.getSheetByName('Two').getConditionalFormatRules().length, 1);
  assert.ok(rt.sheetNames().includes('Validation Audit - All Sheets'));
});

test('finding broken rules highlights only the invalid cells and replaces the previous highlighting', () => {
  const rt = runtimeWithRules({ Sheet1: [['Qty'], [5], [50], [70]] }, `
    ss.getSheetByName('Sheet1').getRange('A2:A4').setDataValidation(dv().requireNumberLessThanOrEqualTo(10).build());
  `);
  const sheet = rt.spreadsheet.getSheetByName('Sheet1');
  let result = plain(rt.call('findAndHighlightBrokenRules', 'Sheet1'));
  assert.equal(result.brokenRulesFound, 2);
  assert.equal(result.highlightedRanges, 1);
  assert.deepEqual(plain(sheet.getConditionalFormatRules().map(rule => rule.getRanges()[0].getA1Notation())), ['A3:A4']);

  rt.setValues('Sheet1', [['Qty'], [5], [6], [70]]);
  result = plain(rt.call('findAndHighlightBrokenRules', 'Sheet1'));
  assert.equal(result.brokenRulesFound, 1);
  assert.deepEqual(plain(sheet.getConditionalFormatRules().map(rule => rule.getRanges()[0].getA1Notation())), ['A4']);
  assert.equal(rt.spreadsheet.getRange('Sheet1!A4').getBackground(), '#ffffff', 'cell formatting is not touched');
});

test('range details use the current selection and group the rules found in it', () => {
  const rt = runtimeWithRules({ Sheet1: [['Status', 'Qty'], ['Yes', 5], ['maybe', 7]] }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A3').setDataValidation(dv().requireValueInList(['Yes', 'No']).build());
    sheet.getRange('B2:B3').setDataValidation(dv().requireNumberGreaterThan(0).build());
  `);
  rt.select('Sheet1!A1:B3');
  const details = rt.callFromClient('getRangeValidationDetails');

  assert.equal(details.range, 'Sheet1!A1:B3');
  assert.equal(details.rulesFound, 4);
  assert.deepEqual(details.details.map(group => `${group.ranges} ${group.typeLabel}`), ['A2:A3 Dropdown (list)', 'B2:B3 Number']);
  assert.deepEqual(details.brokenRules.map(cell => cell.address), ['A3']);
  assert.match(rt.call('getRangeValidationDetails', 'Nope!A1').error, /is not a valid range/);
});

test('settings have defaults, reject invalid values and limit how much of a sheet is scanned', () => {
  const rt = runtimeWithRules({ Sheet1: [['Status'], ['Yes']] }, `
    ss.getSheetByName('Sheet1').getRange('A2:A1000').setDataValidation(dv().requireValueInList(['Yes']).build());
  `);
  const defaults = plain(rt.call('getUserSettings'));
  assert.deepEqual([defaults.colorByType, defaults.highlightBrokenRules, defaults.showRuleTooltips, defaults.maxCellsToAnalyze], [true, true, false, 50000]);
  assert.equal(rt.state.properties.document.size, 0, 'reading settings does not write them');

  assert.match(rt.call('updateUserSettings', { colors: { list: 'blue' } }).error, /Colors must look like/);
  assert.match(rt.call('updateUserSettings', { maxCellsToAnalyze: 10 }).error, /from 100 to 200000/);
  const saved = plain(rt.call('updateUserSettings', { maxCellsToAnalyze: 1000, showRuleTooltips: true, colors: { list: '#123ABC' } }));
  assert.equal(saved.settings.colors.list, '#123abc');
  assert.equal(plain(rt.call('getUserSettings')).showRuleTooltips, true);

  const analysis = plain(rt.call('analyzeSheetValidation', 'Sheet1'));
  assert.equal(analysis.cellsWithValidation, 37);
  assert.deepEqual(analysis.truncated, ['Sheet1 (first 38 of 1000 rows)']);
});

test('menu items report on the active sheet and explain when there is nothing to show', () => {
  const rt = runtimeWithRules({ Sheet1: [['Qty'], [5], [50]], Empty: [['x']] }, `
    ss.getSheetByName('Sheet1').getRange('A2:A3').setDataValidation(dv().requireNumberBetween(1, 10).build());
  `);
  rt.call('findBrokenRules');
  assert.match(rt.state.alerts.at(-1).prompt, /Cells with invalid data: 1[\s\S]*A3: "50" \(Number between 1 and 10\)/);
  rt.call('generateRuleMap');
  assert.match(rt.state.alerts.at(-1).prompt, /Cells with validation: 2/);
  rt.call('clearRuleMap');
  assert.match(rt.state.toasts.at(-1).message, /Removed 2 highlighting rule/);
  rt.call('auditAllRules');
  assert.match(rt.state.alerts.at(-1).prompt, /Results saved to: "Validation Audit - Sheet1"/);

  rt.spreadsheet.setActiveSheet(rt.spreadsheet.getSheetByName('Empty'));
  rt.call('generateRuleMap');
  assert.match(rt.state.alerts.at(-1).prompt, /No data validation rules were found on "Empty"/);
  rt.select('Empty!A1');
  rt.call('showRuleDetails');
  assert.match(rt.state.alerts.at(-1).prompt, /No validation rules found in the selected range: Empty!A1/);
});

test('sidebar data lists the sheets with the active one marked and the legend colors', () => {
  const rt = createAddonRuntime(SRC, { spreadsheet: { name: 'Test', sheets: { First: [['a']], Second: [['b']] }, active: 'Second' } });
  const data = rt.callFromClient('getSidebarData');

  assert.deepEqual(data.sheets.map(sheet => `${sheet.name}:${sheet.isActive}`), ['First:false', 'Second:true']);
  assert.deepEqual(data.categories.map(category => category.id), ['list', 'number', 'date', 'text', 'checkbox', 'custom']);
  assert.equal(data.categories[0].color, '#e8f0fe');
});

test('an empty sheet or an unknown sheet gives a friendly result', () => {
  const rt = createAddonRuntime(SRC, { spreadsheet: { name: 'Test', sheets: { Blank: [] } } });
  const analysis = plain(rt.call('analyzeSheetValidation', 'Blank'));
  assert.deepEqual([analysis.success, analysis.totalCells, analysis.cellsWithValidation, analysis.coverage], [true, 0, 0, 0]);
  assert.equal(plain(rt.call('createVisualRuleMap', 'Blank')).rulesCreated, 0);
  assert.match(rt.call('analyzeSheetValidation', 'Missing').error, /There is no sheet named "Missing"/);
});

test('the sidebar and the Settings dialog open with the shared styles', () => {
  const rt = createAddonRuntime(SRC);
  rt.call('openValidationVisualizer');
  assert.equal(rt.lastUi().type, 'sidebar');
  assert.ok(rt.lastUi().html.includes('.quick-action {'));
  rt.call('openSettings');
  assert.deepEqual([rt.lastUi().type, rt.lastUi().title], ['modal', 'ValidateViz Settings']);
  assert.ok(rt.lastUi().html.includes('.quick-action {'));
});

test('a sheet the add-on did not create is never replaced by an audit report', () => {
  const rt = runtimeWithRules({
    Data: [['Status'], ['maybe']],
    'Validation Audit - Data': [['My own notes'], ['do not delete me']],
  }, `
    ss.getSheetByName('Data').getRange('A2').setDataValidation(dv().requireValueInList(['Yes']).build());
  `);
  const result = plain(rt.call('createValidationAuditSheet', 'Data', { scope: 'current' }));

  assert.equal(result.auditSheetName, 'Validation Audit - Data (2)');
  assert.deepEqual(rt.values('Validation Audit - Data'), [['My own notes'], ['do not delete me']]);
  assert.equal(rt.values('Validation Audit - Data (2)')[0][0], 'ValidateViz validation audit');

  // Running again replaces only the report this add-on wrote.
  rt.call('createValidationAuditSheet', 'Data', { scope: 'current' });
  assert.deepEqual(rt.sheetNames(), ['Data', 'Validation Audit - Data', 'Validation Audit - Data (2)']);
  assert.deepEqual(rt.values('Validation Audit - Data'), [['My own notes'], ['do not delete me']]);

  // A whole-workbook audit skips ValidateViz reports but still scans the user's look-alike sheet.
  const all = plain(rt.call('createValidationAuditSheet', null, { scope: 'all' }));
  assert.deepEqual(all.analysis.sheets, ['Data', 'Validation Audit - Data']);
  assert.deepEqual(rt.values('Validation Audit - Data'), [['My own notes'], ['do not delete me']]);
});

test('the active-range helper returns plain data for the current selection', () => {
  const rt = runtimeWithRules({ Sheet1: [['N', 'S'], [5, 'x'], [50, 'y']] }, `
    const sheet = ss.getSheetByName('Sheet1');
    sheet.getRange('A2:A3').setDataValidation(dv().requireNumberLessThan(10).build());
    sheet.getRange('B2:B3').setDataValidation(dv().requireValueInList(['x', 'y']).build());
  `);
  rt.select('Sheet1!A2:B3');
  const details = rt.callFromClient('getActiveRangeValidationDetails');
  assert.equal(details.success, true);
  assert.equal(details.rulesFound, 4);
  assert.equal(details.brokenCount, 1);
});

test('the scan limit accepts 100 to 200,000 cells and the install and open handlers are safe', () => {
  const rt = createAddonRuntime(SRC, { spreadsheet: { name: 'Test', sheets: { Sheet1: [['a']] } } });
  assert.equal(rt.call('updateUserSettings', { maxCellsToAnalyze: 99 }).success, false);
  assert.equal(rt.call('updateUserSettings', { maxCellsToAnalyze: 200001 }).success, false);
  assert.equal(rt.call('updateUserSettings', { maxCellsToAnalyze: 5000 }).success, true);
  assert.equal(rt.call('getUserSettings').maxCellsToAnalyze, 5000);
  rt.open('NONE');
  assert.ok(rt.menuItems().length >= 8);
});
