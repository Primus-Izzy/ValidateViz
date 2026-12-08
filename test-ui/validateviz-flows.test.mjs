// Browser test of ValidateViz's main flows in a 300 px sidebar, on a sheet whose names, help text and
// values contain HTML: analyze the sheet, analyze a selection, generate and clear the rule map, run
// the audit (and keep a user's own look-alike sheet), find broken rules and open Settings.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright, bridgeScript } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();

/** Open an rt.state.ui entry in Chromium with google.script.run wired to the mock runtime. */
async function openUi(browser, rt, ui, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', d => d.accept());
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      return JSON.stringify({ ok: false, error: e.message });
    }
  });
  await page.exposeBinding('__gasHost', async () => {});
  const bridge = `<script>${bridgeScript(rt.functionNames().filter(n => !n.endsWith('_')))}</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  return { page, errors };
}

test('the sidebar and Settings work in the browser on a sheet with rules and hostile text', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = createAddonRuntime(SRC, {
    spreadsheet: {
      name: 'Orders',
      sheets: {
        '<b>Orders</b>': [['Status', 'Qty'], ['Yes', 5], ['<img src=x onerror=alert(1)>', 50], ['No', 7]],
        'Validation Audit - <b>Orders</b>': [['my own sheet']],
      },
    },
  });
  rt.open('FULL');
  rt.eval(`(function () {
    const sheet = SpreadsheetApp.getActive().getSheets()[0];
    sheet.getRange('A2:A4').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No']).setHelpText('<i>Pick</i> one').build());
    sheet.getRange('B2:B4').setDataValidation(SpreadsheetApp.newDataValidation().requireNumberLessThan(10).build());
  })()`);
  rt.call('openValidationVisualizer');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors } = await openUi(browser, rt, rt.lastUi(), { width: 300, height: 1000 });
    await page.waitForFunction(() => document.querySelectorAll('#sheetSelector option').length >= 2);
    assert.equal(await page.inputValue('#sheetSelector'), '<b>Orders</b>', 'the active sheet is preselected');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal scrolling at 300 px');

    // Analyze the sheet.
    await page.click('text=Analyze Selected Sheet');
    await page.waitForFunction(() => document.querySelector('#resultsSection').style.display !== 'none');
    assert.equal(await page.textContent('#validatedCells'), '6');
    assert.equal(await page.textContent('#brokenRules'), '2');
    assert.match(await page.textContent('#ruleTypesList'), /Dropdown \(list\)/);

    // Analyze the current selection (switches to the Visualize tab).
    rt.select("'<b>Orders</b>'!B2:B4");
    await page.click('text=Analyze Selected Range');
    await page.waitForFunction(() => /Number < 10/.test(document.querySelector('#ruleDetailsContent').textContent));

    // Generate the map, then clear it.
    await page.click('text=Generate Visual Map');
    await page.waitForFunction(() => /Visual map generated/.test(document.querySelector('#alerts').textContent));
    const sheet = rt.spreadsheet.getSheets()[0];
    assert.ok(sheet.getConditionalFormatRules().length >= 2);
    await page.click('text=Clear Highlighting');
    await page.waitForFunction(() => /Removed/.test(document.querySelector('#alerts').textContent));
    assert.equal(sheet.getConditionalFormatRules().length, 0);

    // Audit: the user's look-alike sheet is not replaced.
    await page.click('[data-tab="audit"]');
    await page.click('text=Run Full Audit');
    await page.waitForFunction(() => /Audit completed/.test(document.querySelector('#alerts').textContent));
    assert.deepEqual(rt.values('Validation Audit - <b>Orders</b>'), [['my own sheet']]);
    assert.ok(rt.sheetNames().includes('Validation Audit - <b>Orders</b> (2)'));

    // Broken rules only: the invalid cells are listed as text, never as markup.
    await page.click('[data-tab="audit"]');
    await page.click('text=Find Broken Rules Only');
    await page.waitForFunction(() => document.querySelector('#brokenRulesSection').style.display !== 'none');
    assert.equal(await page.textContent('#brokenRulesCount'), '2');
    assert.equal(await page.locator('#brokenRulesList img').count(), 0, 'cell text is not rendered as HTML');
    assert.match(await page.textContent('#brokenRulesList'), /<img src=x/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }

  // Settings dialog: load, change the scan limit and a color, save.
  rt.call('openSettings');
  const browser2 = await pw.chromium.launch();
  try {
    const { page, errors } = await openUi(browser2, rt, rt.lastUi(), { width: 520, height: 700 });
    await page.waitForSelector('#settingsForm:not(.hidden)');
    await page.fill('#maxCellsToAnalyze', '7000');
    await page.fill('#color-list', '#123abc');
    await page.click('button[type=submit]');
    await page.waitForFunction(() => /Settings saved/.test(document.querySelector('#alerts').textContent));
    assert.equal(rt.call('getUserSettings').maxCellsToAnalyze, 7000);
    assert.equal(rt.call('getUserSettings').colors.list, '#123abc');
    await page.evaluate(() => { document.getElementById('settingsForm').noValidate = true; });
    await page.fill('#maxCellsToAnalyze', '5');
    await page.click('button[type=submit]');
    await page.waitForFunction(() => /from 100 to 200000/.test(document.querySelector('#alerts').textContent));
    assert.deepEqual(errors, []);
  } finally {
    await browser2.close();
  }
});
