/**
 * ValidateViz - Data Validation Rules Visualization and Management
 * Author: Isreal Oyarinde
 * 
 * A Google Sheets add-on that provides visual representation and management
 * of data validation rules within spreadsheets.
 */

// Global constants
const VALIDATEVIZ_VERSION = '1.1.0';
const SETTINGS_KEY = 'validateviz_user_settings';
const MAP_STATE_KEY_PREFIX = 'validateviz_map_';
const AUDIT_SHEET_PREFIX = 'Validation Audit - ';
// Written to A1 of every audit report sheet; only sheets that carry it are ever replaced or skipped.
const AUDIT_SHEET_TITLE = 'ValidateViz validation audit';
const MIN_CELLS_TO_SCAN = 100;
const MAX_CELLS_TO_SCAN = 200000;
const NOTE_PREFIX = 'ValidateViz: ';
// Always-true formulas that tag the conditional format rules created by ValidateViz.
const MAP_MARKER = 'ValidateViz rule map';
const BROKEN_MARKER = 'ValidateViz invalid data';
const BROKEN_BACKGROUND = '#f4c7c3';
const BROKEN_FONT_COLOR = '#a50e0e';
const MAX_SIDEBAR_INVALID_CELLS = 200;
const MAX_AUDIT_INVALID_ROWS = 10000;
const VALIDATION_COLORS = {
  list: '#e8f0fe',           // Blue for dropdowns (lists and ranges)
  number: '#e8f5e8',         // Green for numbers
  date: '#fef7e0',           // Yellow for dates
  text: '#f3e5f5',           // Purple for text, email and URL rules
  checkbox: '#fce8e6',       // Pink for checkboxes
  custom: '#fff3e0'          // Orange for custom formulas
};
const CATEGORY_ORDER = ['list', 'number', 'date', 'text', 'checkbox', 'custom', 'other'];
const CATEGORY_LABELS = {
  list: 'Dropdown lists & ranges',
  number: 'Number rules',
  date: 'Date rules',
  text: 'Text, email & URL rules',
  checkbox: 'Checkboxes',
  custom: 'Custom formulas',
  other: 'Other rules'
};
const TYPE_LABELS = {
  VALUE_IN_LIST: 'Dropdown (list)',
  VALUE_IN_RANGE: 'Dropdown (range)',
  CHECKBOX: 'Checkbox',
  CUSTOM_FORMULA: 'Custom formula',
  TEXT_IS_VALID_EMAIL: 'Email',
  TEXT_IS_VALID_URL: 'URL'
};
const DEFAULT_SETTINGS = {
  colorByType: true,
  highlightBrokenRules: true,
  showRuleTooltips: false,
  maxCellsToAnalyze: 50000,
  colors: VALIDATION_COLORS
};

/**
 * Creates the menu when the spreadsheet is opened
 * @param {GoogleAppsScript.Events.SheetsOnOpen} e
 */
function onOpen(e) {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.createAddonMenu()
      .addItem('Open Validation Visualizer', 'openValidationVisualizer')
      .addItem('Generate Rule Map', 'generateRuleMap')
      .addItem('Clear Rule Map', 'clearRuleMap')
      .addSeparator()
      .addItem('Audit All Rules', 'auditAllRules')
      .addItem('Find Broken Rules', 'findBrokenRules')
      .addSeparator()
      .addItem('Rule Details', 'showRuleDetails')
      .addItem('Settings', 'openSettings')
      .addSeparator()
      .addItem('About', 'showAbout')
      .addToUi();
  } catch (error) {
    console.error('Error creating menu:', error);
  }
}

/**
 * Opens the main validation visualizer sidebar
 */
function openValidationVisualizer() {
  const html = HtmlService.createTemplateFromFile('Sidebar')
    .evaluate()
    .setTitle('ValidateViz - Validation Visualizer');
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Data the sidebar needs when it opens.
 * @return {Object} {sheets, settings, categories, version}
 */
function getSidebarData() {
  const settings = getUserSettings();
  return {
    sheets: getAllSheets(),
    settings: settings,
    categories: CATEGORY_ORDER.filter(function(category) {
      return category !== 'other';
    }).map(function(category) {
      return { id: category, label: CATEGORY_LABELS[category], color: settings.colors[category] };
    }),
    version: VALIDATEVIZ_VERSION
  };
}

/**
 * Sheet and value helpers
 */

function resolveSheet_(sheetName) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!sheetName) {
    return spreadsheet.getActiveSheet();
  }
  const sheet = spreadsheet.getSheetByName(String(sheetName));
  if (!sheet) {
    throw new Error('There is no sheet named "' + sheetName + '". Click Refresh to update the sheet list.');
  }
  return sheet;
}

function isDateValue_(value) {
  return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime());
}

function isRangeLike_(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.getA1Notation === 'function' && typeof value.getSheet === 'function';
}

function quoteSheetName_(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : "'" + name.replace(/'/g, "''") + "'";
}

function rangeLabel_(range) {
  try {
    return quoteSheetName_(range.getSheet().getName()) + '!' + range.getA1Notation();
  } catch (error) {
    return 'a deleted range';
  }
}

function columnLetter_(column) {
  let letters = '';
  while (column > 0) {
    const remainder = (column - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    column = Math.floor((column - 1) / 26);
  }
  return letters;
}

function a1_(row, column, numRows, numColumns) {
  const start = columnLetter_(column) + row;
  if ((numRows || 1) === 1 && (numColumns || 1) === 1) {
    return start;
  }
  return start + ':' + columnLetter_(column + numColumns - 1) + (row + numRows - 1);
}

/**
 * Merge cells into as few rectangles as possible: vertical runs per column, then runs with the same
 * rows in neighbouring columns.
 * @param {Array<Array<number>>} cells - [row, column] pairs
 * @return {Array<{row: number, column: number, numRows: number, numColumns: number}>}
 */
function rangesFromCells_(cells) {
  const byColumn = {};
  cells.forEach(function(cell) {
    (byColumn[cell[1]] = byColumn[cell[1]] || []).push(cell[0]);
  });
  const columns = Object.keys(byColumn).map(Number).sort(function(a, b) { return a - b; });
  const open = {};
  const rectangles = [];
  columns.forEach(function(column) {
    const rows = byColumn[column].sort(function(a, b) { return a - b; });
    const runs = [];
    rows.forEach(function(row) {
      const last = runs[runs.length - 1];
      if (last && row === last.end + 1) {
        last.end = row;
      } else if (!last || row !== last.end) {
        runs.push({ start: row, end: row });
      }
    });
    runs.forEach(function(run) {
      const key = run.start + ':' + run.end;
      const rectangle = open[key];
      if (rectangle && rectangle.column + rectangle.numColumns === column) {
        rectangle.numColumns++;
      } else {
        open[key] = { row: run.start, column: column, numRows: run.end - run.start + 1, numColumns: 1 };
        rectangles.push(open[key]);
      }
    });
  });
  return rectangles;
}

function rangeListText_(rectangles, maxLength) {
  const text = rectangles.map(function(r) {
    return a1_(r.row, r.column, r.numRows, r.numColumns);
  }).join(', ');
  return maxLength && text.length > maxLength ? text.slice(0, maxLength - 3) + '...' : text;
}

/** Day number (yyyyMMdd) of a date in the spreadsheet's time zone, for whole-day comparisons. */
function dayNumber_(date, timeZone) {
  return Number(Utilities.formatDate(date, timeZone, 'yyyyMMdd'));
}

/** The Sheets serial number of a date (days since 1899-12-30) in the spreadsheet's time zone. */
function serialNumber_(date, timeZone) {
  const parts = Utilities.formatDate(date, timeZone, 'yyyy-MM-dd-HH-mm-ss').split('-').map(Number);
  const utc = Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
  return (utc - Date.UTC(1899, 11, 30)) / 86400000;
}

function formatCriteriaValue_(value, timeZone) {
  if (isDateValue_(value)) {
    return Utilities.formatDate(value, timeZone, 'yyyy-MM-dd');
  }
  if (isRangeLike_(value)) {
    return rangeLabel_(value);
  }
  return String(value);
}

/**
 * Rule descriptions
 */

function categoryOf_(type) {
  if (type === 'VALUE_IN_LIST' || type === 'VALUE_IN_RANGE') return 'list';
  if (type === 'CHECKBOX') return 'checkbox';
  if (type === 'CUSTOM_FORMULA') return 'custom';
  if (type.indexOf('NUMBER_') === 0) return 'number';
  if (type.indexOf('DATE_') === 0) return 'date';
  if (type.indexOf('TEXT_') === 0) return 'text';
  return 'other';
}

function typeLabel_(type) {
  if (TYPE_LABELS[type]) {
    return TYPE_LABELS[type];
  }
  const category = categoryOf_(type);
  return { number: 'Number', date: 'Date', text: 'Text' }[category] || type.replace(/_/g, ' ').toLowerCase();
}

/**
 * Converts validation criteria to human-readable text
 * @param {GoogleAppsScript.Spreadsheet.DataValidationCriteria|string} criteriaType
 * @param {Array} criteriaValues - As returned by DataValidation.getCriteriaValues()
 * @param {string=} timeZone - Time zone for dates (defaults to the spreadsheet's)
 * @return {string}
 */
function getCriteriaDisplayText(criteriaType, criteriaValues, timeZone) {
  try {
    const type = String(criteriaType);
    const values = criteriaValues || [];
    const zone = timeZone || SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    const v = function(index) {
      return formatCriteriaValue_(values[index], zone);
    };

    switch (type) {
      case 'VALUE_IN_LIST':
        return 'One of: ' + listItems_(values[0]).join(', ');
      case 'VALUE_IN_RANGE':
        return 'One of the values in ' + v(0);
      case 'NUMBER_BETWEEN':
        return 'Number between ' + v(0) + ' and ' + v(1);
      case 'NUMBER_NOT_BETWEEN':
        return 'Number not between ' + v(0) + ' and ' + v(1);
      case 'NUMBER_GREATER_THAN':
        return 'Number > ' + v(0);
      case 'NUMBER_GREATER_THAN_OR_EQUAL_TO':
        return 'Number ≥ ' + v(0);
      case 'NUMBER_LESS_THAN':
        return 'Number < ' + v(0);
      case 'NUMBER_LESS_THAN_OR_EQUAL_TO':
        return 'Number ≤ ' + v(0);
      case 'NUMBER_EQUAL_TO':
        return 'Number = ' + v(0);
      case 'NUMBER_NOT_EQUAL_TO':
        return 'Number ≠ ' + v(0);
      case 'TEXT_CONTAINS':
        return 'Text contains "' + v(0) + '"';
      case 'TEXT_DOES_NOT_CONTAIN':
        return 'Text does not contain "' + v(0) + '"';
      case 'TEXT_EQUAL_TO':
        return 'Text is exactly "' + v(0) + '"';
      case 'TEXT_IS_VALID_EMAIL':
        return 'Valid email address';
      case 'TEXT_IS_VALID_URL':
        return 'Valid URL';
      case 'DATE_IS_VALID_DATE':
        return 'Valid date';
      case 'DATE_AFTER':
        return 'Date after ' + v(0);
      case 'DATE_BEFORE':
        return 'Date before ' + v(0);
      case 'DATE_EQUAL_TO':
        return 'Date is ' + v(0);
      case 'DATE_ON_OR_AFTER':
        return 'Date on or after ' + v(0);
      case 'DATE_ON_OR_BEFORE':
        return 'Date on or before ' + v(0);
      case 'DATE_BETWEEN':
        return 'Date between ' + v(0) + ' and ' + v(1);
      case 'DATE_NOT_BETWEEN':
        return 'Date not between ' + v(0) + ' and ' + v(1);
      case 'DATE_AFTER_RELATIVE':
        return 'Date after ' + relativeDateLabel_(values[0]);
      case 'DATE_BEFORE_RELATIVE':
        return 'Date before ' + relativeDateLabel_(values[0]);
      case 'DATE_EQUAL_TO_RELATIVE':
        return 'Date is ' + relativeDateLabel_(values[0], true);
      case 'CUSTOM_FORMULA':
        return 'Custom formula ' + v(0);
      case 'CHECKBOX':
        return values.length ? 'Checkbox (checked "' + v(0) + '"' + (values.length > 1 ? ', unchecked "' + v(1) + '"' : '') + ')' : 'Checkbox (TRUE/FALSE)';
      default:
        return type.replace(/_/g, ' ').toLowerCase();
    }
  } catch (error) {
    console.error('Error getting criteria display text:', error);
    return 'Unknown criteria';
  }
}

function relativeDateLabel_(relativeDate, within) {
  const name = String(relativeDate);
  const labels = {
    TODAY: 'today',
    TOMORROW: 'tomorrow',
    YESTERDAY: 'yesterday',
    PAST_WEEK: within ? 'in the past week' : 'one week ago',
    PAST_MONTH: within ? 'in the past month' : 'one month ago',
    PAST_YEAR: within ? 'in the past year' : 'one year ago'
  };
  return labels[name] || name.toLowerCase();
}

/** The reference day (yyyyMMdd) of a relative date. */
function relativeDay_(relativeDate, timeZone) {
  const date = new Date();
  switch (String(relativeDate)) {
    case 'TOMORROW':
      date.setDate(date.getDate() + 1);
      break;
    case 'YESTERDAY':
      date.setDate(date.getDate() - 1);
      break;
    case 'PAST_WEEK':
      date.setDate(date.getDate() - 7);
      break;
    case 'PAST_MONTH':
      date.setMonth(date.getMonth() - 1);
      break;
    case 'PAST_YEAR':
      date.setFullYear(date.getFullYear() - 1);
      break;
    case 'TODAY':
      break;
    default:
      return null;
  }
  return dayNumber_(date, timeZone);
}

function listItems_(list) {
  return (Array.isArray(list) ? list : []).map(function(item) {
    return String(item);
  });
}

/**
 * Rule checking
 */

function normalizeText_(value) {
  return String(value).trim().toLowerCase();
}

/**
 * Build a function that checks one non-empty cell against a validation rule. It returns 'valid',
 * 'invalid' or 'unchecked' (custom formulas cannot be evaluated by a script).
 * Text comparisons are not case-sensitive, like data validation in Sheets.
 * @param {string} type - Criteria type name
 * @param {Array} values - Criteria values
 * @param {Object} context - {timeZone, rangeCache}
 * @return {function({value: *, display: string}): string}
 */
function createRuleChecker_(type, values, context) {
  const timeZone = context.timeZone;
  const verdict = function(passes) {
    return passes ? 'valid' : 'invalid';
  };
  const unchecked = function() {
    return 'unchecked';
  };
  const numberRule = function(test) {
    const limits = values.map(Number);
    if (limits.some(function(limit) { return !isFinite(limit); })) {
      return unchecked;
    }
    return function(cell) {
      let number = null;
      if (typeof cell.value === 'number') {
        number = cell.value;
      } else if (isDateValue_(cell.value)) {
        number = serialNumber_(cell.value, timeZone);
      }
      return verdict(number !== null && test(number, limits));
    };
  };
  const dateRule = function(test, limits) {
    if (!limits || limits.some(function(limit) { return limit === null; })) {
      return unchecked;
    }
    return function(cell) {
      return verdict(isDateValue_(cell.value) && test(dayNumber_(cell.value, timeZone), limits));
    };
  };
  const absoluteDays = function() {
    return values.map(function(value) {
      return isDateValue_(value) ? dayNumber_(value, timeZone) : null;
    });
  };
  const relativeDays = function() {
    return [relativeDay_(values[0], timeZone)];
  };

  switch (type) {
    case 'VALUE_IN_LIST':
      return listChecker_(new Set(listItems_(values[0]).map(normalizeText_)));
    case 'VALUE_IN_RANGE': {
      const items = rangeItems_(values[0], context);
      return items ? listChecker_(items) : unchecked;
    }
    case 'CHECKBOX': {
      const allowed = values.length ? values.slice(0, 2) : [true, false];
      if (allowed.length === 1) {
        allowed.push(false);
      }
      return function(cell) {
        return verdict(allowed.some(function(option) {
          return typeof option === 'boolean' ? cell.value === option : normalizeText_(cell.value) === normalizeText_(option);
        }));
      };
    }
    case 'NUMBER_BETWEEN':
      return numberRule(function(n, l) { return n >= Math.min(l[0], l[1]) && n <= Math.max(l[0], l[1]); });
    case 'NUMBER_NOT_BETWEEN':
      return numberRule(function(n, l) { return n < Math.min(l[0], l[1]) || n > Math.max(l[0], l[1]); });
    case 'NUMBER_GREATER_THAN':
      return numberRule(function(n, l) { return n > l[0]; });
    case 'NUMBER_GREATER_THAN_OR_EQUAL_TO':
      return numberRule(function(n, l) { return n >= l[0]; });
    case 'NUMBER_LESS_THAN':
      return numberRule(function(n, l) { return n < l[0]; });
    case 'NUMBER_LESS_THAN_OR_EQUAL_TO':
      return numberRule(function(n, l) { return n <= l[0]; });
    case 'NUMBER_EQUAL_TO':
      return numberRule(function(n, l) { return n === l[0]; });
    case 'NUMBER_NOT_EQUAL_TO':
      return numberRule(function(n, l) { return n !== l[0]; });
    case 'TEXT_CONTAINS': {
      const needle = normalizeText_(values[0]);
      return function(cell) { return verdict(normalizeText_(cell.display).indexOf(needle) >= 0); };
    }
    case 'TEXT_DOES_NOT_CONTAIN': {
      const needle = normalizeText_(values[0]);
      return function(cell) { return verdict(normalizeText_(cell.display).indexOf(needle) < 0); };
    }
    case 'TEXT_EQUAL_TO': {
      const expected = normalizeText_(values[0]);
      return function(cell) { return verdict(normalizeText_(cell.display) === expected); };
    }
    case 'TEXT_IS_VALID_EMAIL':
      return function(cell) { return verdict(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(cell.display).trim())); };
    case 'TEXT_IS_VALID_URL':
      return function(cell) {
        return verdict(/^(?:(?:https?|ftp):\/\/)?(?:[^\s:@\/]+(?::[^\s:@\/]*)?@)?[^\s\/?#.]+(?:\.[^\s\/?#.]+)+(?::\d+)?(?:[\/?#]\S*)?$/i.test(String(cell.display).trim()));
      };
    case 'DATE_IS_VALID_DATE':
      return function(cell) { return verdict(isDateValue_(cell.value)); };
    case 'DATE_AFTER':
      return dateRule(function(d, l) { return d > l[0]; }, absoluteDays());
    case 'DATE_BEFORE':
      return dateRule(function(d, l) { return d < l[0]; }, absoluteDays());
    case 'DATE_EQUAL_TO':
      return dateRule(function(d, l) { return d === l[0]; }, absoluteDays());
    case 'DATE_ON_OR_AFTER':
      return dateRule(function(d, l) { return d >= l[0]; }, absoluteDays());
    case 'DATE_ON_OR_BEFORE':
      return dateRule(function(d, l) { return d <= l[0]; }, absoluteDays());
    case 'DATE_BETWEEN':
      return dateRule(function(d, l) { return d >= Math.min(l[0], l[1]) && d <= Math.max(l[0], l[1]); }, absoluteDays());
    case 'DATE_NOT_BETWEEN':
      return dateRule(function(d, l) { return d < Math.min(l[0], l[1]) || d > Math.max(l[0], l[1]); }, absoluteDays());
    case 'DATE_AFTER_RELATIVE':
      return dateRule(function(d, l) { return d > l[0]; }, relativeDays());
    case 'DATE_BEFORE_RELATIVE':
      return dateRule(function(d, l) { return d < l[0]; }, relativeDays());
    case 'DATE_EQUAL_TO_RELATIVE': {
      const name = String(values[0]);
      if (name.indexOf('PAST_') === 0) {
        const today = relativeDay_('TODAY', timeZone);
        return dateRule(function(d, l) { return d >= l[0] && d <= today; }, relativeDays());
      }
      return dateRule(function(d, l) { return d === l[0]; }, relativeDays());
    }
    default:
      // Custom formulas (and unknown criteria) cannot be evaluated by a script.
      return unchecked;
  }
}

/** Dropdown check: the value (or every item of a multi-select value) must be in the list. */
function listChecker_(items) {
  return function(cell) {
    const candidates = [normalizeText_(cell.value), normalizeText_(cell.display)];
    if (candidates.some(function(candidate) { return items.has(candidate); })) {
      return 'valid';
    }
    const parts = String(cell.display).split(',').map(normalizeText_).filter(String);
    return parts.length > 1 && parts.every(function(part) { return items.has(part); }) ? 'valid' : 'invalid';
  };
}

/** Allowed values of a range-based dropdown, read once per range. */
function rangeItems_(range, context) {
  if (!isRangeLike_(range)) {
    return null;
  }
  const key = rangeLabel_(range);
  if (!context.rangeCache[key]) {
    try {
      const items = new Set();
      const values = range.getValues();
      const displays = range.getDisplayValues();
      values.forEach(function(row, r) {
        row.forEach(function(value, c) {
          if (value !== '' && value !== null) {
            items.add(normalizeText_(value));
            items.add(normalizeText_(displays[r][c]));
          }
        });
      });
      context.rangeCache[key] = items;
    } catch (error) {
      console.warn('Could not read dropdown range ' + key + ': ' + error);
      return null;
    }
  }
  return context.rangeCache[key];
}

/**
 * Scanning
 */

function serializeCriteriaValue_(value) {
  if (Array.isArray(value)) {
    return value.map(serializeCriteriaValue_);
  }
  if (isDateValue_(value)) {
    return 'date:' + value.getTime();
  }
  if (isRangeLike_(value)) {
    return 'range:' + rangeLabel_(value);
  }
  if (value && typeof value === 'object') {
    return String(value);
  }
  return value;
}

/** Group key and description of one cell's rule. */
function describeRule_(rule, context) {
  const type = String(rule.getCriteriaType());
  const values = Array.from(rule.getCriteriaValues() || []);
  const allowInvalid = rule.getAllowInvalid();
  const helpText = rule.getHelpText() || '';
  return {
    key: [type, JSON.stringify(values.map(serializeCriteriaValue_)), allowInvalid, helpText].join('|'),
    type: type,
    values: values,
    allowInvalid: allowInvalid,
    helpText: helpText,
    context: context
  };
}

/**
 * Scan a range: read values and validation rules in one batch, group identical rules and check
 * every non-empty validated cell.
 * @param {GoogleAppsScript.Spreadsheet.Range} range
 * @param {Object} context - {timeZone, rangeCache}
 * @return {Object} Scan result (server-side only; may contain Apps Script objects)
 */
function scanRange_(range, context) {
  const sheet = range.getSheet();
  const top = range.getRow();
  const left = range.getColumn();
  const validations = range.getDataValidations();
  const values = range.getValues();
  const displays = range.getDisplayValues();
  const groups = {};
  const order = [];
  const invalidCells = [];
  let validatedCells = 0;
  let invalidCount = 0;
  let uncheckedCount = 0;
  let usedRows = 0;
  let usedColumns = 0;

  for (let r = 0; r < values.length; r++) {
    for (let c = 0; c < values[r].length; c++) {
      const rule = validations[r][c];
      const value = values[r][c];
      const filled = value !== '' && value !== null;
      if (filled || rule) {
        usedRows = Math.max(usedRows, r + 1);
        usedColumns = Math.max(usedColumns, c + 1);
      }
      if (!rule) {
        continue;
      }
      validatedCells++;
      const info = describeRule_(rule, context);
      let group = groups[info.key];
      if (!group) {
        group = {
          key: info.key,
          type: info.type,
          category: categoryOf_(info.type),
          typeLabel: typeLabel_(info.type),
          criteria: getCriteriaDisplayText(info.type, info.values, context.timeZone),
          allowInvalid: info.allowInvalid,
          helpText: info.helpText,
          check: createRuleChecker_(info.type, info.values, context),
          cells: [],
          invalid: 0,
          unchecked: 0
        };
        groups[info.key] = group;
        order.push(info.key);
      }
      group.cells.push([top + r, left + c]);
      if (!filled) {
        continue;
      }
      const status = group.check({ value: value, display: displays[r][c] });
      if (status === 'invalid') {
        group.invalid++;
        invalidCount++;
        invalidCells.push({ row: top + r, column: left + c, value: value, display: displays[r][c], group: group });
      } else if (status === 'unchecked') {
        group.unchecked++;
        uncheckedCount++;
      }
    }
  }

  return {
    sheet: sheet,
    sheetName: sheet.getName(),
    top: top,
    left: left,
    scannedCells: values.length * (values[0] ? values[0].length : 0),
    usedRows: usedRows,
    usedColumns: usedColumns,
    usedCells: usedRows * usedColumns,
    validatedCells: validatedCells,
    invalidCount: invalidCount,
    uncheckedCount: uncheckedCount,
    groups: order.map(function(key) { return groups[key]; }),
    invalidCells: invalidCells,
    truncatedAtRow: 0,
    totalRows: 0
  };
}

/** Scan a whole sheet (all rows and columns, up to the configured cell limit). */
function scanSheet_(sheet, settings, context) {
  const maxRows = sheet.getMaxRows();
  const maxColumns = sheet.getMaxColumns();
  const rows = Math.max(1, Math.min(maxRows, Math.floor(settings.maxCellsToAnalyze / maxColumns)));
  const scan = scanRange_(sheet.getRange(1, 1, rows, maxColumns), context);
  if (rows < maxRows) {
    scan.truncatedAtRow = rows;
    scan.totalRows = maxRows;
  }
  return scan;
}

function newContext_() {
  return { timeZone: SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), rangeCache: {} };
}

/** Turn one or more scans into plain data for the sidebar (no Dates or Apps Script objects). */
function buildAnalysis_(scans, settings, invalidLimit) {
  const multiSheet = scans.length > 1;
  const analysis = {
    success: true,
    sheetName: multiSheet ? 'All sheets (' + scans.length + ')' : scans[0].sheetName,
    sheets: scans.map(function(scan) { return scan.sheetName; }),
    totalCells: 0,
    cellsWithValidation: 0,
    coverage: 0,
    ruleGroups: [],
    ruleTypes: {},
    brokenRules: [],
    brokenCount: 0,
    uncheckedCount: 0,
    truncated: [],
    timestamp: new Date().toISOString()
  };
  scans.forEach(function(scan) {
    const prefix = multiSheet ? quoteSheetName_(scan.sheetName) + '!' : '';
    analysis.totalCells += scan.usedCells;
    analysis.cellsWithValidation += scan.validatedCells;
    analysis.brokenCount += scan.invalidCount;
    analysis.uncheckedCount += scan.uncheckedCount;
    if (scan.truncatedAtRow) {
      analysis.truncated.push(scan.sheetName + ' (first ' + scan.truncatedAtRow + ' of ' + scan.totalRows + ' rows)');
    }
    scan.groups.forEach(function(group) {
      const rectangles = rangesFromCells_(group.cells);
      analysis.ruleTypes[group.type] = (analysis.ruleTypes[group.type] || 0) + group.cells.length;
      analysis.ruleGroups.push({
        sheet: scan.sheetName,
        ranges: rangeListText_(rectangles, 300),
        rangeCount: rectangles.length,
        type: group.type,
        typeLabel: group.typeLabel,
        category: group.category,
        criteria: group.criteria,
        helpText: group.helpText,
        allowInvalid: group.allowInvalid,
        color: settings.colors[group.category] || '#f1f3f4',
        cellCount: group.cells.length,
        invalidCount: group.invalid,
        uncheckedCount: group.unchecked
      });
    });
    scan.invalidCells.forEach(function(cell) {
      if (analysis.brokenRules.length < invalidLimit) {
        analysis.brokenRules.push({
          sheet: scan.sheetName,
          row: cell.row,
          col: cell.column,
          address: prefix + a1_(cell.row, cell.column),
          value: String(cell.display).slice(0, 200),
          ruleType: cell.group.typeLabel,
          criteria: cell.group.criteria
        });
      }
    });
  });
  analysis.coverage = analysis.totalCells ? Math.round((analysis.cellsWithValidation / analysis.totalCells) * 100) : 0;
  return analysis;
}

/**
 * Analyzes all data validation rules in a sheet
 * @param {string=} sheetName - Sheet to analyze (default: the active sheet)
 * @return {Object} Plain analysis data for the sidebar
 */
function analyzeSheetValidation(sheetName) {
  try {
    const settings = getUserSettings();
    const scan = scanSheet_(resolveSheet_(sheetName), settings, newContext_());
    return buildAnalysis_([scan], settings, MAX_SIDEBAR_INVALID_CELLS);
  } catch (error) {
    console.error('Error analyzing sheet validation:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Visual rule map (conditional formatting tagged as ValidateViz rules, so it can be removed)
 */

function readMapState_(sheet) {
  const json = PropertiesService.getDocumentProperties().getProperty(MAP_STATE_KEY_PREFIX + sheet.getSheetId());
  try {
    const state = json ? JSON.parse(json) : {};
    return { map: state.map || [], broken: state.broken || [] };
  } catch (error) {
    return { map: [], broken: [] };
  }
}

function writeMapState_(sheet, state) {
  const properties = PropertiesService.getDocumentProperties();
  const key = MAP_STATE_KEY_PREFIX + sheet.getSheetId();
  if (!state.map.length && !state.broken.length) {
    properties.deleteProperty(key);
  } else {
    properties.setProperty(key, JSON.stringify(state));
  }
}

/** Fingerprint of a conditional format rule's ranges. */
function signatureOf_(ranges) {
  const text = ranges.map(function(range) {
    return range.getA1Notation();
  }).sort().join(',');
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text));
}

/**
 * Whether a conditional format rule carries one of ValidateViz's markers: true or false, or null
 * when the rule's condition cannot be read (then the stored range fingerprint decides).
 */
function hasMarker_(rule, markers) {
  try {
    const condition = rule.getBooleanCondition();
    if (!condition) {
      return false;
    }
    const formulas = condition.getCriteriaValues();
    return formulas.some(function(formula) {
      return markers.some(function(marker) {
        return String(formula).indexOf(marker) >= 0;
      });
    });
  } catch (error) {
    return null;
  }
}

/** Remove the conditional format rules ValidateViz created on a sheet; returns how many. */
function removeMarkedRules_(sheet, signatures, markers) {
  const known = new Set(signatures);
  const rules = sheet.getConditionalFormatRules();
  const kept = rules.filter(function(rule) {
    const marked = hasMarker_(rule, markers);
    if (marked !== null) {
      return !marked;
    }
    // The condition could not be read: fall back to the fingerprint of the ranges this add-on wrote.
    try {
      return !known.has(signatureOf_(rule.getRanges()));
    } catch (error) {
      return true;
    }
  });
  if (kept.length !== rules.length) {
    sheet.setConditionalFormatRules(kept);
  }
  return rules.length - kept.length;
}

function buildMarkedRule_(sheet, cells, marker, background, fontColor) {
  const ranges = rangesFromCells_(cells).map(function(r) {
    return sheet.getRange(r.row, r.column, r.numRows, r.numColumns);
  });
  const builder = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=ISTEXT("' + marker + '")')
    .setBackground(background)
    .setRanges(ranges);
  if (fontColor) {
    builder.setFontColor(fontColor);
  }
  return { rule: builder.build(), signature: signatureOf_(ranges) };
}

function brokenRule_(sheet, scan) {
  if (!scan.invalidCells.length) {
    return null;
  }
  return buildMarkedRule_(sheet, scan.invalidCells.map(function(cell) {
    return [cell.row, cell.column];
  }), BROKEN_MARKER, BROKEN_BACKGROUND, BROKEN_FONT_COLOR);
}

/**
 * Notes that describe each validated cell's rule (only on cells without a note of their own).
 * @return {number} Notes added
 */
function applyRuleNotes_(sheet, scan) {
  if (!scan.usedRows || !scan.usedColumns) {
    return 0;
  }
  const range = sheet.getRange(1, 1, scan.usedRows, scan.usedColumns);
  const notes = range.getNotes();
  notes.forEach(function(row) {
    row.forEach(function(note, c) {
      if (String(note).indexOf(NOTE_PREFIX) === 0) {
        row[c] = '';
      }
    });
  });
  let added = 0;
  scan.groups.forEach(function(group) {
    const text = (NOTE_PREFIX + group.typeLabel + ': ' + group.criteria +
      (group.helpText ? '\nHelp text: ' + group.helpText : '') +
      '\nInvalid data: ' + (group.allowInvalid ? 'shows a warning' : 'is rejected')).slice(0, 500);
    group.cells.forEach(function(cell) {
      const r = cell[0] - 1;
      const c = cell[1] - 1;
      if (r < notes.length && c < notes[r].length && !notes[r][c]) {
        notes[r][c] = text;
        added++;
      }
    });
  });
  range.setNotes(notes);
  return added;
}

/** Remove the notes added by "Add rule notes"; returns how many. */
function removeRuleNotes_(sheet, settings) {
  const columns = sheet.getMaxColumns();
  const rows = Math.max(1, Math.min(sheet.getMaxRows(), Math.floor(settings.maxCellsToAnalyze / columns)));
  const range = sheet.getRange(1, 1, rows, columns);
  const notes = range.getNotes();
  let removed = 0;
  notes.forEach(function(row) {
    row.forEach(function(note, c) {
      if (String(note).indexOf(NOTE_PREFIX) === 0) {
        row[c] = '';
        removed++;
      }
    });
  });
  if (removed) {
    range.setNotes(notes);
  }
  return removed;
}

function withDocumentLock_(callback) {
  const lock = LockService.getDocumentLock();
  if (lock && !lock.tryLock(15000)) {
    throw new Error('ValidateViz is busy with another request on this spreadsheet. Please try again in a moment.');
  }
  try {
    return callback();
  } finally {
    if (lock) {
      lock.releaseLock();
    }
  }
}

/**
 * Creates a visual rule map: validated cells are colored by rule type with conditional formatting
 * (your own cell colors are not changed), cells with invalid data can be highlighted in red and
 * rule notes can be added. Generating again replaces the previous map; clearVisualRuleMap removes it.
 * @param {string=} sheetName - Sheet to map (default: the active sheet)
 * @param {Object=} options - {colorByType, highlightBroken, showTooltips}; defaults come from Settings
 * @return {Object} Result object
 */
function createVisualRuleMap(sheetName, options) {
  try {
    const settings = getUserSettings();
    const opts = Object.assign({
      colorByType: settings.colorByType,
      highlightBroken: settings.highlightBrokenRules,
      showTooltips: settings.showRuleTooltips
    }, options || {});
    const sheet = resolveSheet_(sheetName);

    return withDocumentLock_(function() {
      const scan = scanSheet_(sheet, settings, newContext_());
      const state = readMapState_(sheet);
      removeMarkedRules_(sheet, state.map.concat(state.broken), [MAP_MARKER, BROKEN_MARKER]);
      removeRuleNotes_(sheet, settings);

      const created = [];
      const newState = { map: [], broken: [] };
      if (opts.highlightBroken) {
        const broken = brokenRule_(sheet, scan);
        if (broken) {
          created.push(broken.rule);
          newState.broken.push(broken.signature);
        }
      }
      const ruleTypes = [];
      if (opts.colorByType) {
        CATEGORY_ORDER.forEach(function(category) {
          const cells = [];
          scan.groups.forEach(function(group) {
            if (group.category === category) {
              Array.prototype.push.apply(cells, group.cells);
            }
          });
          if (cells.length) {
            const mapped = buildMarkedRule_(sheet, cells, MAP_MARKER, settings.colors[category] || '#f1f3f4', null);
            created.push(mapped.rule);
            newState.map.push(mapped.signature);
            ruleTypes.push(CATEGORY_LABELS[category]);
          }
        });
      } else if (scan.validatedCells) {
        const allCells = [];
        scan.groups.forEach(function(group) {
          Array.prototype.push.apply(allCells, group.cells);
        });
        const mapped = buildMarkedRule_(sheet, allCells, MAP_MARKER, settings.colors.list, null);
        created.push(mapped.rule);
        newState.map.push(mapped.signature);
        ruleTypes.push('All validation rules');
      }

      // ValidateViz rules come first so they take precedence while the map is shown.
      if (created.length) {
        sheet.setConditionalFormatRules(created.concat(sheet.getConditionalFormatRules()));
      }
      writeMapState_(sheet, newState);
      const notesAdded = opts.showTooltips ? applyRuleNotes_(sheet, scan) : 0;

      return {
        success: true,
        sheetName: scan.sheetName,
        rulesCreated: newState.map.length,
        cellsHighlighted: scan.validatedCells,
        brokenHighlighted: newState.broken.length ? scan.invalidCount : 0,
        notesAdded: notesAdded,
        ruleTypes: ruleTypes,
        truncated: scan.truncatedAtRow ? scan.sheetName + ' (first ' + scan.truncatedAtRow + ' of ' + scan.totalRows + ' rows)' : ''
      };
    });
  } catch (error) {
    console.error('Error creating visual rule map:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Removes the rule map, the invalid-data highlighting and the rule notes ValidateViz added.
 * @param {string=} sheetName - Sheet to clear (default: the active sheet)
 * @return {Object} Result object
 */
function clearVisualRuleMap(sheetName) {
  try {
    const settings = getUserSettings();
    const sheet = resolveSheet_(sheetName);
    return withDocumentLock_(function() {
      const state = readMapState_(sheet);
      const rulesRemoved = removeMarkedRules_(sheet, state.map.concat(state.broken), [MAP_MARKER, BROKEN_MARKER]);
      const notesRemoved = removeRuleNotes_(sheet, settings);
      writeMapState_(sheet, { map: [], broken: [] });
      return { success: true, sheetName: sheet.getName(), rulesRemoved: rulesRemoved, notesRemoved: notesRemoved };
    });
  } catch (error) {
    console.error('Error clearing visual rule map:', error);
    return { success: false, error: error.message };
  }
}

/** Replace the invalid-data highlighting of one scanned sheet; returns true when cells were highlighted. */
function highlightBrokenCells_(scan) {
  const sheet = scan.sheet;
  const state = readMapState_(sheet);
  removeMarkedRules_(sheet, state.broken, [BROKEN_MARKER]);
  const broken = brokenRule_(sheet, scan);
  if (broken) {
    sheet.setConditionalFormatRules([broken.rule].concat(sheet.getConditionalFormatRules()));
  }
  state.broken = broken ? [broken.signature] : [];
  writeMapState_(sheet, state);
  return Boolean(broken);
}

/**
 * Audit report
 */

function auditSheets_(scope, sheetName) {
  if (scope !== 'all') {
    return [resolveSheet_(sheetName)];
  }
  return SpreadsheetApp.getActiveSpreadsheet().getSheets().filter(function(sheet) {
    return !isAuditSheet_(sheet);
  });
}

/** True only for report sheets written by this add-on (name prefix and the title in A1). */
function isAuditSheet_(sheet) {
  if (sheet.getName().indexOf(AUDIT_SHEET_PREFIX) !== 0) {
    return false;
  }
  try {
    return sheet.getRange(1, 1).getValue() === AUDIT_SHEET_TITLE;
  } catch (error) {
    return false;
  }
}

/** Keep text written to the report from being read as a formula. */
function safeCell_(value) {
  const text = String(value === null || value === undefined ? '' : value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function writeAuditSheet_(scans, scopeLabel, auditSheetName, settings) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const timeZone = spreadsheet.getSpreadsheetTimeZone();
  // Only a report this add-on wrote earlier is replaced; any other sheet with the same name is left
  // alone and the report gets a numbered name instead.
  let name = auditSheetName;
  let existing = spreadsheet.getSheetByName(name);
  let counter = 1;
  while (existing && !isAuditSheet_(existing)) {
    counter++;
    name = auditSheetName.slice(0, 94) + ' (' + counter + ')';
    existing = spreadsheet.getSheetByName(name);
  }
  if (existing) {
    spreadsheet.deleteSheet(existing);
  }
  const auditSheet = spreadsheet.insertSheet(name);
  const totals = { scanned: 0, validated: 0, groups: 0, invalid: 0, unchecked: 0 };
  const truncated = [];
  scans.forEach(function(scan) {
    totals.scanned += scan.usedCells;
    totals.validated += scan.validatedCells;
    totals.groups += scan.groups.length;
    totals.invalid += scan.invalidCount;
    totals.unchecked += scan.uncheckedCount;
    if (scan.truncatedAtRow) {
      truncated.push(scan.sheetName + ': first ' + scan.truncatedAtRow + ' of ' + scan.totalRows + ' rows');
    }
  });

  const width = 9;
  const pad = function(row) {
    while (row.length < width) {
      row.push('');
    }
    return row;
  };
  const rows = [
    pad([AUDIT_SHEET_TITLE]),
    pad(['Scope', safeCell_(scopeLabel)]),
    pad(['Audited at', Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd HH:mm') + ' (' + timeZone + ')']),
    pad(['Cells in use', totals.scanned]),
    pad(['Cells with validation', totals.validated]),
    pad(['Distinct rules', totals.groups]),
    pad(['Cells with invalid data', totals.invalid]),
    pad(['Cells not checked (custom formulas)', totals.unchecked])
  ];
  if (truncated.length) {
    rows.push(pad(['Partly scanned', safeCell_(truncated.join('; ') + '. Raise "Cells to scan" in Settings to scan more.')]));
  }
  rows.push(pad([]));
  const rulesHeaderRow = rows.length + 1;
  rows.push(['Sheet', 'Range', 'Rule type', 'Criteria', 'Invalid data', 'Help text', 'Cells', 'Invalid', 'Not checked']);
  const ruleColors = [];
  scans.forEach(function(scan) {
    scan.groups.forEach(function(group) {
      rows.push([
        safeCell_(scan.sheetName),
        safeCell_(rangeListText_(rangesFromCells_(group.cells), 1000)),
        group.typeLabel,
        safeCell_(group.criteria),
        group.allowInvalid ? 'Warning' : 'Rejected',
        safeCell_(group.helpText),
        group.cells.length,
        group.invalid,
        group.unchecked
      ]);
      ruleColors.push(settings.colors[group.category] || '#f1f3f4');
    });
  });
  if (!ruleColors.length) {
    rows.push(pad(['No data validation rules found.']));
  }
  rows.push(pad([]));
  const invalidHeaderRow = rows.length + 1;
  rows.push(pad(['Sheet', 'Cell', 'Value', 'Rule type', 'Criteria']));
  let listed = 0;
  scans.forEach(function(scan) {
    scan.invalidCells.forEach(function(cell) {
      if (listed < MAX_AUDIT_INVALID_ROWS) {
        rows.push(pad([safeCell_(scan.sheetName), a1_(cell.row, cell.column), typeof cell.value === 'string' ? safeCell_(cell.value) : cell.value, cell.group.typeLabel, safeCell_(cell.group.criteria)]));
        listed++;
      }
    });
  });
  if (!totals.invalid) {
    rows.push(pad(['No invalid data found.']));
  } else if (totals.invalid > listed) {
    rows.push(pad(['... ' + (totals.invalid - listed) + ' more cells with invalid data are not listed.']));
  }

  auditSheet.getRange(1, 1, rows.length, width).setValues(rows);
  auditSheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  auditSheet.getRange(2, 1, rulesHeaderRow - 3, 1).setFontWeight('bold');
  [rulesHeaderRow, invalidHeaderRow].forEach(function(row) {
    auditSheet.getRange(row, 1, 1, width).setFontWeight('bold').setBackground('#673ab7').setFontColor('#ffffff');
  });
  if (ruleColors.length) {
    auditSheet.getRange(rulesHeaderRow + 1, 3, ruleColors.length, 1).setBackgrounds(ruleColors.map(function(color) {
      return [color];
    }));
  }
  auditSheet.autoResizeColumns(1, width);
  return auditSheet.getName();
}

/**
 * Creates an audit report sheet with all validation rules
 * @param {string=} sheetName - Sheet to audit when scope is 'current' (default: active sheet)
 * @param {Object=} options - {scope: 'current'|'all', createSheet: boolean, highlightIssues: boolean}
 * @return {Object} Plain result: {success, auditSheetName, sheetsAudited, analysis}
 */
function createValidationAuditSheet(sheetName, options) {
  try {
    const opts = Object.assign({ scope: 'current', createSheet: true, highlightIssues: false }, options || {});
    const settings = getUserSettings();
    const context = newContext_();
    const sheets = auditSheets_(opts.scope, sheetName);
    if (!sheets.length) {
      throw new Error('There are no sheets to audit (audit report sheets are skipped).');
    }
    const scans = sheets.map(function(sheet) {
      return scanSheet_(sheet, settings, context);
    });
    const analysis = buildAnalysis_(scans, settings, MAX_SIDEBAR_INVALID_CELLS);

    let highlightedSheets = 0;
    if (opts.highlightIssues) {
      withDocumentLock_(function() {
        scans.forEach(function(scan) {
          if (highlightBrokenCells_(scan)) {
            highlightedSheets++;
          }
        });
      });
    }

    let auditSheetName = null;
    if (opts.createSheet !== false) {
      const label = opts.scope === 'all' ? 'All Sheets' : scans[0].sheetName;
      auditSheetName = writeAuditSheet_(scans, opts.scope === 'all' ? 'All sheets: ' + analysis.sheets.join(', ') : scans[0].sheetName,
        (AUDIT_SHEET_PREFIX + label).slice(0, 100), settings);
    }

    return {
      success: true,
      auditSheetName: auditSheetName,
      sheetsAudited: scans.length,
      highlightedSheets: highlightedSheets,
      analysis: analysis
    };
  } catch (error) {
    console.error('Error creating validation audit sheet:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Gets detailed information about validation rules in a range
 * @param {string=} rangeNotation - A1 notation (default: the current selection)
 * @return {Object} {success, range, rulesFound, details, brokenRules}
 */
function getRangeValidationDetails(rangeNotation) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    let range;
    if (rangeNotation) {
      try {
        range = String(rangeNotation).indexOf('!') >= 0 ? spreadsheet.getRange(rangeNotation) : spreadsheet.getActiveSheet().getRange(rangeNotation);
      } catch (error) {
        throw new Error('"' + rangeNotation + '" is not a valid range. Use A1 notation such as A1:C10.');
      }
    } else {
      range = spreadsheet.getActiveRange();
      if (!range) {
        throw new Error('Select a range in the sheet first.');
      }
    }
    const settings = getUserSettings();
    const cells = range.getNumRows() * range.getNumColumns();
    if (cells > settings.maxCellsToAnalyze) {
      throw new Error('The selection has ' + cells + ' cells; select at most ' + settings.maxCellsToAnalyze + ' cells (see Settings).');
    }
    const scan = scanRange_(range, newContext_());
    const analysis = buildAnalysis_([scan], settings, MAX_SIDEBAR_INVALID_CELLS);

    return {
      success: true,
      range: rangeLabel_(range),
      rulesFound: scan.validatedCells,
      details: analysis.ruleGroups,
      brokenRules: analysis.brokenRules,
      brokenCount: analysis.brokenCount,
      uncheckedCount: analysis.uncheckedCount
    };
  } catch (error) {
    console.error('Error getting range validation details:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Gets validation details for the currently selected range
 * @return {Object} Same as getRangeValidationDetails()
 */
function getActiveRangeValidationDetails() {
  return getRangeValidationDetails();
}

/**
 * Finds cells that violate their validation rules and highlights them in red with a conditional
 * format rule (removed by clearVisualRuleMap or replaced the next time).
 * @param {string=} sheetName - Sheet to check (default: the active sheet)
 * @return {Object} Result object
 */
function findAndHighlightBrokenRules(sheetName) {
  try {
    const settings = getUserSettings();
    const sheet = resolveSheet_(sheetName);
    return withDocumentLock_(function() {
      const scan = scanSheet_(sheet, settings, newContext_());
      highlightBrokenCells_(scan);
      const analysis = buildAnalysis_([scan], settings, MAX_SIDEBAR_INVALID_CELLS);
      return {
        success: true,
        sheetName: scan.sheetName,
        cellsWithValidation: scan.validatedCells,
        brokenRulesFound: scan.invalidCount,
        uncheckedCount: scan.uncheckedCount,
        brokenRules: analysis.brokenRules,
        highlightedRanges: rangesFromCells_(scan.invalidCells.map(function(cell) {
          return [cell.row, cell.column];
        })).length
      };
    });
  } catch (error) {
    console.error('Error finding broken rules:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Gets list of all sheets in the spreadsheet
 */
function getAllSheets() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const activeId = spreadsheet.getActiveSheet().getSheetId();
  return spreadsheet.getSheets().map(function(sheet) {
    return {
      name: sheet.getName(),
      index: sheet.getIndex(),
      isActive: sheet.getSheetId() === activeId
    };
  });
}

/**
 * Settings
 */

/**
 * Gets user settings for ValidateViz (stored in this spreadsheet)
 */
function getUserSettings() {
  let stored = {};
  try {
    stored = JSON.parse(PropertiesService.getDocumentProperties().getProperty(SETTINGS_KEY) || '{}') || {};
  } catch (error) {
    console.warn('Ignoring unreadable settings: ' + error);
  }
  const settings = Object.assign({}, DEFAULT_SETTINGS, stored);
  settings.colors = Object.assign({}, VALIDATION_COLORS, stored.colors || {});
  return settings;
}

/**
 * Validates and saves settings.
 * @param {Object} newSettings - colorByType, highlightBrokenRules, showRuleTooltips,
 *     maxCellsToAnalyze (100-200000), colors {list, number, date, text, checkbox, custom}
 * @return {Object} {success, settings} or {success: false, error}
 */
function updateUserSettings(newSettings) {
  try {
    const input = newSettings || {};
    return withDocumentLock_(function() {
      const settings = getUserSettings();
      ['colorByType', 'highlightBrokenRules', 'showRuleTooltips'].forEach(function(key) {
        if (input[key] !== undefined) {
          settings[key] = input[key] === true;
        }
      });
      if (input.maxCellsToAnalyze !== undefined) {
        const limit = Number(input.maxCellsToAnalyze);
        if (!(limit >= MIN_CELLS_TO_SCAN && limit <= MAX_CELLS_TO_SCAN) || Math.floor(limit) !== limit) {
          throw new Error('Cells to scan must be a whole number from ' + MIN_CELLS_TO_SCAN + ' to ' + MAX_CELLS_TO_SCAN + '.');
        }
        settings.maxCellsToAnalyze = limit;
      }
      if (input.colors) {
        Object.keys(VALIDATION_COLORS).forEach(function(category) {
          const color = input.colors[category];
          if (color !== undefined) {
            if (!/^#[0-9a-f]{6}$/i.test(String(color))) {
              throw new Error('Colors must look like #e8f0fe.');
            }
            settings.colors[category] = String(color).toLowerCase();
          }
        });
      }
      PropertiesService.getDocumentProperties().setProperty(SETTINGS_KEY, JSON.stringify({
        colorByType: settings.colorByType,
        highlightBrokenRules: settings.highlightBrokenRules,
        showRuleTooltips: settings.showRuleTooltips,
        maxCellsToAnalyze: settings.maxCellsToAnalyze,
        colors: settings.colors
      }));
      return { success: true, settings: settings };
    });
  } catch (error) {
    console.error('Error updating user settings:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Settings dialog data, including the defaults for "Reset colors".
 */
function getSettingsData() {
  return {
    settings: getUserSettings(),
    defaultColors: VALIDATION_COLORS,
    categories: Object.keys(VALIDATION_COLORS).map(function(category) {
      return { id: category, label: CATEGORY_LABELS[category] };
    })
  };
}

/**
 * Menu functions
 */
function generateRuleMap() {
  const ui = SpreadsheetApp.getUi();
  const result = createVisualRuleMap();
  if (!result.success) {
    ui.alert('Error', 'Failed to generate rule map: ' + result.error, ui.ButtonSet.OK);
    return;
  }
  if (!result.cellsHighlighted) {
    ui.alert('Rule Map', 'No data validation rules were found on "' + result.sheetName + '".', ui.ButtonSet.OK);
    return;
  }
  ui.alert(
    'Rule Map Generated',
    'Cells with validation are now colored by rule type on "' + result.sheetName + '".\n\n' +
    'Cells with validation: ' + result.cellsHighlighted + '\n' +
    'Rule types: ' + result.ruleTypes.join(', ') + '\n' +
    'Cells with invalid data highlighted in red: ' + result.brokenHighlighted +
    (result.notesAdded ? '\nRule notes added: ' + result.notesAdded : '') +
    (result.truncated ? '\n\nOnly part of the sheet was scanned: ' + result.truncated + '.' : '') +
    '\n\nYour own cell colors are not changed. Use Clear Rule Map to remove the map.',
    ui.ButtonSet.OK
  );
}

function clearRuleMap() {
  const ui = SpreadsheetApp.getUi();
  const result = clearVisualRuleMap();
  if (!result.success) {
    ui.alert('Error', 'Failed to clear the rule map: ' + result.error, ui.ButtonSet.OK);
    return;
  }
  SpreadsheetApp.getActiveSpreadsheet().toast(
    'Removed ' + result.rulesRemoved + ' highlighting rule(s) and ' + result.notesRemoved + ' rule note(s) from "' + result.sheetName + '".',
    'ValidateViz', 5);
}

function auditAllRules() {
  const ui = SpreadsheetApp.getUi();
  const result = createValidationAuditSheet(null, { scope: 'current', createSheet: true });
  if (!result.success) {
    ui.alert('Error', 'Failed to audit rules: ' + result.error, ui.ButtonSet.OK);
    return;
  }
  const analysis = result.analysis;
  ui.alert(
    'Audit Complete',
    'Validation audit of "' + analysis.sheetName + '" completed.\n\n' +
    'Cells with validation: ' + analysis.cellsWithValidation + '\n' +
    'Distinct rules: ' + analysis.ruleGroups.length + '\n' +
    'Cells with invalid data: ' + analysis.brokenCount + '\n' +
    'Cells not checked (custom formulas): ' + analysis.uncheckedCount + '\n\n' +
    'Results saved to: "' + result.auditSheetName + '"',
    ui.ButtonSet.OK
  );
}

function findBrokenRules() {
  const ui = SpreadsheetApp.getUi();
  const result = findAndHighlightBrokenRules();
  if (!result.success) {
    ui.alert('Error', 'Failed to find broken rules: ' + result.error, ui.ButtonSet.OK);
    return;
  }
  const examples = result.brokenRules.slice(0, 10).map(function(cell) {
    return '• ' + cell.address + ': "' + cell.value + '" (' + cell.criteria + ')';
  }).join('\n');
  ui.alert(
    'Broken Rules Check',
    'Cells with validation on "' + result.sheetName + '": ' + result.cellsWithValidation + '\n' +
    'Cells with invalid data: ' + result.brokenRulesFound + '\n' +
    (result.uncheckedCount ? 'Cells not checked (custom formulas): ' + result.uncheckedCount + '\n' : '') +
    (result.brokenRulesFound ? '\n' + examples + (result.brokenRulesFound > 10 ? '\n...' : '') +
      '\n\nThese cells are highlighted in red. Use Clear Rule Map to remove the highlighting.' : '\nNo invalid data found.'),
    ui.ButtonSet.OK
  );
}

function showRuleDetails() {
  const ui = SpreadsheetApp.getUi();
  const result = getRangeValidationDetails();
  if (!result.success) {
    ui.alert('Error', 'Failed to get rule details: ' + result.error, ui.ButtonSet.OK);
    return;
  }
  if (result.rulesFound === 0) {
    ui.alert('No Validation Rules', 'No validation rules found in the selected range: ' + result.range, ui.ButtonSet.OK);
    return;
  }
  const lines = result.details.slice(0, 6).map(function(rule) {
    return '• ' + rule.ranges + ': ' + rule.typeLabel + ' - ' + rule.criteria + '\n' +
      '   Invalid data: ' + (rule.allowInvalid ? 'shows a warning' : 'is rejected') +
      (rule.helpText ? ' | Help text: ' + rule.helpText : '') +
      ' | Cells: ' + rule.cellCount + ', invalid: ' + rule.invalidCount +
      (rule.uncheckedCount ? ', not checked: ' + rule.uncheckedCount : '');
  });
  ui.alert(
    'Validation Rule Details',
    'Range: ' + result.range + '\n' +
    'Cells with validation: ' + result.rulesFound + '\n\n' +
    lines.join('\n') +
    (result.details.length > 6 ? '\n... and ' + (result.details.length - 6) + ' more rules (see the sidebar).' : ''),
    ui.ButtonSet.OK
  );
}

function openSettings() {
  const html = HtmlService.createTemplateFromFile('Settings')
    .evaluate()
    .setTitle('ValidateViz Settings')
    .setWidth(520)
    .setHeight(560);
  SpreadsheetApp.getUi().showModalDialog(html, 'ValidateViz Settings');
}

function showAbout() {
  const ui = SpreadsheetApp.getUi();
  ui.alert(
    'About ValidateViz',
    `ValidateViz v${VALIDATEVIZ_VERSION}\n\n` +
    'Data Validation Rules Visualization and Management\n' +
    'Created by Isreal Oyarinde\n\n' +
    'Features:\n' +
    '• Visual mapping of validation rules\n' +
    '• Comprehensive rule auditing\n' +
    '• Broken rule detection and highlighting\n' +
    '• Detailed rule analysis and reporting\n' +
    '• Color-coded rule visualization\n' +
    '• Export audit reports to new sheets',
    ui.ButtonSet.OK
  );
}

/**
 * Include external HTML files
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Runs when the add-on is installed from the Google Workspace Marketplace, so the menu
 * appears without reloading the spreadsheet.
 * @param {GoogleAppsScript.Events.AddonOnInstall} e
 */
function onInstall(e) {
  onOpen(e);
}
