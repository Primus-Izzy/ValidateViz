/**
 * ValidateViz - Data Validation Rules Visualization and Management
 * Author: Isreal Oyarinde
 * 
 * A Google Sheets add-on that provides visual representation and management
 * of data validation rules within spreadsheets.
 */

// Global constants
const VALIDATEVIZ_VERSION = '1.0.0';
const MAX_CELLS_TO_ANALYZE = 10000;
const VALIDATION_COLORS = {
  LIST: '#e8f0fe',           // Blue for dropdowns
  NUMBER: '#e8f5e8',         // Green for numbers
  DATE: '#fef7e0',           // Yellow for dates
  TEXT_LENGTH: '#f3e5f5',    // Purple for text length
  CUSTOM: '#fff3e0',         // Orange for custom formulas
  CHECKBOX: '#fce8e6',       // Pink for checkboxes
  ONE_OF_RANGE: '#e1f5fe'    // Light blue for range lists
};

/**
 * Creates the menu when the spreadsheet is opened
 */
function onOpen() {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.createAddonMenu()
      .addItem('Open Validation Visualizer', 'openValidationVisualizer')
      .addItem('Generate Rule Map', 'generateRuleMap')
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
  try {
    const html = HtmlService.createHtmlOutputFromFile('Sidebar')
      .setTitle('ValidateViz - Validation Visualizer')
      .setWidth(400);
    SpreadsheetApp.getUi().showSidebar(html);
  } catch (error) {
    console.error('Error opening validation visualizer:', error);
    SpreadsheetApp.getUi().alert('Error opening validation visualizer. Please try again.');
  }
}

/**
 * Analyzes all data validation rules in the active sheet
 */
function analyzeSheetValidation(sheetName = null) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = sheetName ? spreadsheet.getSheetByName(sheetName) : spreadsheet.getActiveSheet();
    
    if (!sheet) {
      throw new Error('Sheet not found: ' + sheetName);
    }
    
    const settings = getUserSettings();
    const maxCells = Math.max(100, parseInt(settings.maxCellsToAnalyze, 10) || 5000);

    const dataRange = sheet.getDataRange();
    let numRows = Math.min(dataRange.getNumRows(), 1000); // Limit for performance
    const numCols = Math.min(dataRange.getNumColumns(), 50); // Limit for performance

    // Respect the user's "max cells to analyze" setting
    if (numRows * numCols > maxCells) {
      numRows = Math.max(1, Math.floor(maxCells / numCols));
    }
    
    const analysis = {
      success: true,
      sheetName: sheet.getName(),
      totalCells: numRows * numCols,
      cellsWithValidation: 0,
      validationRules: [],
      ruleTypes: {},
      brokenRules: [],
      timestamp: new Date().toISOString()
    };

    // Batch-read the whole scan area: two Sheets API calls total, regardless of cell count
    const scanRange = sheet.getRange(1, 1, numRows, numCols);
    const validations = scanRange.getDataValidations();
    const values = scanRange.getValues();

    // Analyze each cell for validation rules (pure in-memory work from here on)
    for (let row = 1; row <= numRows; row++) {
      for (let col = 1; col <= numCols; col++) {
        try {
          const validation = validations[row - 1][col - 1];
          if (!validation) {
            continue;
          }

          const value = values[row - 1][col - 1];
          analysis.cellsWithValidation++;

          const ruleInfo = analyzeValidationRule(validation, value, row, col);
          analysis.validationRules.push(ruleInfo);

          // Count rule types
          const type = ruleInfo.criteriaType;
          analysis.ruleTypes[type] = (analysis.ruleTypes[type] || 0) + 1;

          // Check for broken rules
          if (!ruleInfo.isValid) {
            analysis.brokenRules.push({
              row: row,
              col: col,
              address: ruleInfo.address,
              value: value,
              ruleType: ruleInfo.criteriaType,
              criteria: ruleInfo.criteriaDisplay
            });
          }
        } catch (cellError) {
          console.warn(`Error analyzing cell ${row},${col}:`, cellError);
        }
      }
    }

    return analysis;

  } catch (error) {
    console.error('Error analyzing sheet validation:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Converts a 1-based column index to its letter form (handles columns past Z)
 */
function columnToLetter_(col) {
  let letter = '';
  let remaining = col;
  while (remaining > 0) {
    const mod = (remaining - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return letter;
}

/**
 * Builds A1 notation from 1-based row/column indexes without a Sheets API call
 */
function toA1Notation_(row, col) {
  return columnToLetter_(col) + row;
}

/**
 * Makes criteria values safe to return to the client.
 * VALUE_IN_RANGE criteria contain Range objects, which cannot cross google.script.run.
 */
function serializeCriteriaValues_(criteriaValues) {
  try {
    return (criteriaValues || []).map(value => {
      if (value && typeof value.getA1Notation === 'function') {
        return value.getA1Notation();
      }
      return value;
    });
  } catch (error) {
    return [];
  }
}

/**
 * Analyzes a specific data validation rule.
 * Takes the already-read cell value rather than a Range so callers can batch their reads.
 */
function analyzeValidationRule(validation, value, row, col) {
  const address = toA1Notation_(row, col);
  try {
    const criteriaType = validation.getCriteriaType();
    const criteriaValues = validation.getCriteriaValues();
    const helpText = validation.getHelpText();
    const allowInvalid = validation.getAllowInvalid();

    const ruleInfo = {
      row: row,
      col: col,
      address: address,
      criteriaType: criteriaType.toString(),
      criteriaDisplay: getCriteriaDisplayText(criteriaType, criteriaValues),
      criteriaValues: serializeCriteriaValues_(criteriaValues),
      helpText: helpText || '',
      allowInvalid: allowInvalid,
      color: getValidationColor(criteriaType),
      currentValue: value,
      isValid: true
    };

    // Check if current value is valid
    ruleInfo.isValid = checkRuleCompliance(value, validation);

    return ruleInfo;

  } catch (error) {
    console.error('Error analyzing validation rule:', error);
    return {
      row: row,
      col: col,
      address: address,
      criteriaType: 'UNKNOWN',
      criteriaValues: [],
      criteriaDisplay: 'Error analyzing rule',
      helpText: '',
      allowInvalid: true,
      color: '#f1f3f4',
      currentValue: value,
      isValid: false,
      error: error.message
    };
  }
}

/**
 * Converts validation criteria to human-readable text
 */
function getCriteriaDisplayText(criteriaType, criteriaValues) {
  try {
    const type = criteriaType.toString();
    
    switch (type) {
      case 'VALUE_IN_LIST':
        return `List: ${criteriaValues.join(', ')}`;
        
      case 'VALUE_IN_RANGE':
        return `Range: ${criteriaValues[0].getA1Notation()}`;
        
      case 'NUMBER_BETWEEN':
        return `Number between ${criteriaValues[0]} and ${criteriaValues[1]}`;
        
      case 'NUMBER_NOT_BETWEEN':
        return `Number not between ${criteriaValues[0]} and ${criteriaValues[1]}`;
        
      case 'NUMBER_GREATER_THAN':
        return `Number > ${criteriaValues[0]}`;
        
      case 'NUMBER_GREATER_THAN_OR_EQUAL_TO':
        return `Number ≥ ${criteriaValues[0]}`;
        
      case 'NUMBER_LESS_THAN':
        return `Number < ${criteriaValues[0]}`;
        
      case 'NUMBER_LESS_THAN_OR_EQUAL_TO':
        return `Number ≤ ${criteriaValues[0]}`;
        
      case 'NUMBER_EQUAL_TO':
        return `Number = ${criteriaValues[0]}`;
        
      case 'NUMBER_NOT_EQUAL_TO':
        return `Number ≠ ${criteriaValues[0]}`;
        
      case 'TEXT_CONTAINS':
        return `Text contains "${criteriaValues[0]}"`;
        
      case 'TEXT_DOES_NOT_CONTAIN':
        return `Text does not contain "${criteriaValues[0]}"`;
        
      case 'TEXT_EQUAL_TO':
        return `Text equals "${criteriaValues[0]}"`;
        
      case 'TEXT_IS_EMAIL':
        return 'Must be email address';
        
      case 'TEXT_IS_URL':
        return 'Must be URL';
        
      case 'DATE_AFTER':
        return `Date after ${formatDate(criteriaValues[0])}`;
        
      case 'DATE_BEFORE':
        return `Date before ${formatDate(criteriaValues[0])}`;
        
      case 'DATE_BETWEEN':
        return `Date between ${formatDate(criteriaValues[0])} and ${formatDate(criteriaValues[1])}`;
        
      case 'DATE_IS_VALID':
        return 'Must be valid date';
        
      case 'CUSTOM_FORMULA':
        return `Custom formula: ${criteriaValues[0]}`;
        
      case 'CHECKBOX':
        return 'Checkbox (true/false)';
        
      default:
        return type.replace(/_/g, ' ').toLowerCase();
    }
    
  } catch (error) {
    console.error('Error getting criteria display text:', error);
    return 'Unknown criteria';
  }
}

/**
 * Gets color for validation type
 */
function getValidationColor(criteriaType) {
  const type = criteriaType.toString();
  
  if (type.includes('LIST') || type.includes('RANGE')) {
    return VALIDATION_COLORS.LIST;
  } else if (type.includes('NUMBER')) {
    return VALIDATION_COLORS.NUMBER;
  } else if (type.includes('DATE')) {
    return VALIDATION_COLORS.DATE;
  } else if (type.includes('TEXT')) {
    return VALIDATION_COLORS.TEXT_LENGTH;
  } else if (type.includes('CHECKBOX')) {
    return VALIDATION_COLORS.CHECKBOX;
  } else if (type.includes('CUSTOM')) {
    return VALIDATION_COLORS.CUSTOM;
  } else {
    return '#f1f3f4';
  }
}

/**
 * Checks if a cell value complies with its validation rule.
 * Takes the value directly so callers can batch-read with Range.getValues().
 */
function checkRuleCompliance(value, validation) {
  try {
    const criteriaType = validation.getCriteriaType();
    const criteriaValues = validation.getCriteriaValues();
    
    // If empty and validation allows invalid, consider it valid
    if (value === '' || value == null) {
      return true; // Empty cells are generally considered valid
    }
    
    const type = criteriaType.toString();
    
    switch (type) {
      case 'VALUE_IN_LIST':
        return criteriaValues.includes(value);
        
      case 'VALUE_IN_RANGE':
        // This is complex to check without evaluating the range
        return true; // Assume valid for now
        
      case 'NUMBER_BETWEEN':
        const num = parseFloat(value);
        return !isNaN(num) && num >= parseFloat(criteriaValues[0]) && num <= parseFloat(criteriaValues[1]);
        
      case 'NUMBER_NOT_BETWEEN':
        const num2 = parseFloat(value);
        return !isNaN(num2) && (num2 < parseFloat(criteriaValues[0]) || num2 > parseFloat(criteriaValues[1]));
        
      case 'NUMBER_GREATER_THAN':
        const num3 = parseFloat(value);
        return !isNaN(num3) && num3 > parseFloat(criteriaValues[0]);
        
      case 'NUMBER_GREATER_THAN_OR_EQUAL_TO':
        const num4 = parseFloat(value);
        return !isNaN(num4) && num4 >= parseFloat(criteriaValues[0]);
        
      case 'NUMBER_LESS_THAN':
        const num5 = parseFloat(value);
        return !isNaN(num5) && num5 < parseFloat(criteriaValues[0]);
        
      case 'NUMBER_LESS_THAN_OR_EQUAL_TO':
        const num6 = parseFloat(value);
        return !isNaN(num6) && num6 <= parseFloat(criteriaValues[0]);
        
      case 'NUMBER_EQUAL_TO':
        return parseFloat(value) === parseFloat(criteriaValues[0]);
        
      case 'NUMBER_NOT_EQUAL_TO':
        return parseFloat(value) !== parseFloat(criteriaValues[0]);
        
      case 'TEXT_CONTAINS':
        return String(value).includes(criteriaValues[0]);
        
      case 'TEXT_DOES_NOT_CONTAIN':
        return !String(value).includes(criteriaValues[0]);
        
      case 'TEXT_EQUAL_TO':
        return String(value) === criteriaValues[0];
        
      case 'TEXT_IS_EMAIL':
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value));
        
      case 'TEXT_IS_URL':
        return /^https?:\/\//.test(String(value));
        
      case 'DATE_IS_VALID':
        return value instanceof Date || !isNaN(Date.parse(value));
        
      case 'CHECKBOX':
        return value === true || value === false;
        
      default:
        return true; // Assume valid for unknown types
    }
    
  } catch (error) {
    console.warn('Error checking rule compliance:', error);
    return true; // Assume valid on error
  }
}

/**
 * Formats date for display
 */
function formatDate(dateValue) {
  try {
    if (dateValue instanceof Date) {
      return dateValue.toLocaleDateString();
    } else {
      return String(dateValue);
    }
  } catch (error) {
    return String(dateValue);
  }
}

// Document property holding the signatures of the conditional format rules this add-on applied
const VALIDATEVIZ_TRACKED_RULES_KEY = 'validateviz_tracked_format_rules';

/**
 * Collapses a list of {row, col} cells into as few rectangular ranges as possible.
 * Vertical runs are found per column, then identical runs in adjacent columns are merged.
 */
function coalesceCellsToRanges_(sheet, cells) {
  const rowsByCol = {};
  cells.forEach(cell => {
    if (!rowsByCol[cell.col]) {
      rowsByCol[cell.col] = [];
    }
    rowsByCol[cell.col].push(cell.row);
  });

  // Vertical runs within each column
  const runs = [];
  Object.keys(rowsByCol).forEach(colKey => {
    const col = parseInt(colKey, 10);
    const rows = rowsByCol[colKey].sort((a, b) => a - b);
    let start = rows[0];
    let prev = rows[0];

    for (let i = 1; i < rows.length; i++) {
      if (rows[i] === prev + 1) {
        prev = rows[i];
        continue;
      }
      runs.push({ col: col, startRow: start, endRow: prev });
      start = rows[i];
      prev = rows[i];
    }
    runs.push({ col: col, startRow: start, endRow: prev });
  });

  // Merge runs covering identical rows in adjacent columns into rectangles
  const blocksByRows = {};
  runs.forEach(run => {
    const key = run.startRow + ':' + run.endRow;
    if (!blocksByRows[key]) {
      blocksByRows[key] = [];
    }
    blocksByRows[key].push(run.col);
  });

  const ranges = [];
  Object.keys(blocksByRows).forEach(key => {
    const parts = key.split(':');
    const startRow = parseInt(parts[0], 10);
    const numRows = parseInt(parts[1], 10) - startRow + 1;
    const cols = blocksByRows[key].sort((a, b) => a - b);

    let startCol = cols[0];
    let prevCol = cols[0];
    for (let i = 1; i < cols.length; i++) {
      if (cols[i] === prevCol + 1) {
        prevCol = cols[i];
        continue;
      }
      ranges.push(sheet.getRange(startRow, startCol, numRows, prevCol - startCol + 1));
      startCol = cols[i];
      prevCol = cols[i];
    }
    ranges.push(sheet.getRange(startRow, startCol, numRows, prevCol - startCol + 1));
  });

  return ranges;
}

/**
 * Builds a stable fingerprint for a conditional format rule so it can be found again later
 */
function conditionalRuleSignature_(rule) {
  let condition = '';
  let background = '';
  try {
    const booleanCondition = rule.getBooleanCondition();
    if (booleanCondition) {
      condition = String(booleanCondition.getCriteriaType());
      background = booleanCondition.getBackground() || '';
    }
  } catch (error) {
    // Gradient rules have no boolean condition; fall through with empty values
  }

  let ranges = '';
  try {
    ranges = rule.getRanges().map(range => range.getA1Notation()).sort().join(',');
  } catch (error) {
    ranges = '';
  }

  return condition + '|' + background + '|' + ranges;
}

function getTrackedRuleStore_() {
  try {
    const stored = PropertiesService.getDocumentProperties().getProperty(VALIDATEVIZ_TRACKED_RULES_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch (error) {
    console.warn('Error reading tracked format rules:', error);
    return {};
  }
}

function saveTrackedRuleStore_(store) {
  try {
    PropertiesService.getDocumentProperties()
      .setProperty(VALIDATEVIZ_TRACKED_RULES_KEY, JSON.stringify(store));
  } catch (error) {
    console.warn('Error saving tracked format rules:', error);
  }
}

// Tracked rule buckets: the rule map and the broken-rule highlighting are cleared independently
const VALIDATEVIZ_RULE_KINDS = ['map', 'broken'];

function trackedRuleKey_(sheet, kind) {
  return sheet.getName() + '::' + kind;
}

/**
 * Records the conditional format rules this add-on just applied to a sheet
 */
function trackRules_(sheet, kind, rules) {
  const store = getTrackedRuleStore_();
  const signatures = [];

  rules.forEach(rule => {
    const signature = conditionalRuleSignature_(rule);
    if (signatures.indexOf(signature) === -1) {
      signatures.push(signature);
    }
  });

  store[trackedRuleKey_(sheet, kind)] = signatures;
  saveTrackedRuleStore_(store);
}

/**
 * Filters out the conditional format rules this add-on previously applied to a sheet
 */
function removeTrackedRules_(sheet, kinds, rules) {
  const store = getTrackedRuleStore_();
  let signatures = [];
  kinds.forEach(kind => {
    signatures = signatures.concat(store[trackedRuleKey_(sheet, kind)] || []);
  });

  if (signatures.length === 0) {
    return { remaining: rules, removed: 0 };
  }

  let remaining = rules.filter(rule => signatures.indexOf(conditionalRuleSignature_(rule)) === -1);

  if (remaining.length === rules.length) {
    // Sheets can normalise a rule's ranges, so an exact signature may no longer match.
    // Fall back to the condition + colour part of the signature, which still only
    // matches rules shaped like the ones this add-on writes.
    const prefixes = signatures.map(signature => signature.split('|').slice(0, 2).join('|'));
    remaining = rules.filter(rule => {
      const prefix = conditionalRuleSignature_(rule).split('|').slice(0, 2).join('|');
      return prefixes.indexOf(prefix) === -1;
    });
  }

  return { remaining: remaining, removed: rules.length - remaining.length };
}

function forgetTrackedRules_(sheet, kinds) {
  const store = getTrackedRuleStore_();
  kinds.forEach(kind => {
    delete store[trackedRuleKey_(sheet, kind)];
  });
  saveTrackedRuleStore_(store);
}

/**
 * Removes every conditional format rule ValidateViz added to a sheet
 * (both the rule map and the broken-rule highlighting)
 */
function clearVisualRuleMap(sheetName = null) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = sheetName ? spreadsheet.getSheetByName(sheetName) : spreadsheet.getActiveSheet();

    if (!sheet) {
      throw new Error('Sheet not found: ' + sheetName);
    }

    const result = removeTrackedRules_(sheet, VALIDATEVIZ_RULE_KINDS, sheet.getConditionalFormatRules());

    if (result.removed > 0) {
      sheet.setConditionalFormatRules(result.remaining);
    }

    forgetTrackedRules_(sheet, VALIDATEVIZ_RULE_KINDS);

    return {
      success: true,
      sheetName: sheet.getName(),
      rulesRemoved: result.removed
    };

  } catch (error) {
    console.error('Error clearing visual rule map:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Creates a visual rule map by applying conditional formatting
 */
function createVisualRuleMap(sheetName = null) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = sheetName ? spreadsheet.getSheetByName(sheetName) : spreadsheet.getActiveSheet();
    
    if (!sheet) {
      throw new Error('Sheet not found: ' + sheetName);
    }
    
    // Get validation analysis
    const analysis = analyzeSheetValidation(sheetName);
    if (!analysis.success) {
      throw new Error(analysis.error);
    }

    // Drop any rules a previous run of this feature added, so re-running does not stack them
    const existingRules = removeTrackedRules_(sheet, ['map'], sheet.getConditionalFormatRules()).remaining;

    // Group validated cells by criteria type
    const ruleGroups = {};
    analysis.validationRules.forEach(rule => {
      const type = rule.criteriaType;
      if (!ruleGroups[type]) {
        ruleGroups[type] = [];
      }
      ruleGroups[type].push(rule);
    });

    // One conditional format rule per criteria type, covering every cell of that type
    const newRules = [];
    Object.keys(ruleGroups).forEach(type => {
      try {
        const color = getValidationColor({ toString: () => type });
        const ranges = coalesceCellsToRanges_(sheet, ruleGroups[type]);
        if (ranges.length === 0) {
          return;
        }

        newRules.push(
          SpreadsheetApp.newConditionalFormatRule()
            .whenCellNotEmpty()
            .setBackground(color)
            .setRanges(ranges)
            .build()
        );
      } catch (ruleError) {
        console.warn('Error creating conditional format rule:', ruleError);
      }
    });

    // Apply the new rules and remember them so "Clear Highlighting" can take them back out
    sheet.setConditionalFormatRules([...existingRules, ...newRules]);
    trackRules_(sheet, 'map', newRules);

    return {
      success: true,
      rulesCreated: newRules.length,
      cellsHighlighted: analysis.validationRules.length,
      ruleTypes: Object.keys(ruleGroups),
      analysis: analysis
    };

  } catch (error) {
    console.error('Error creating visual rule map:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Analyzes every sheet in the workbook and merges the results into one analysis object.
 * Previously generated audit sheets are skipped so reports do not audit themselves.
 */
function analyzeWorkbookValidation() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const merged = {
    success: true,
    sheetName: 'All Sheets',
    allSheets: true,
    sheetsAudited: [],
    totalCells: 0,
    cellsWithValidation: 0,
    validationRules: [],
    ruleTypes: {},
    brokenRules: [],
    timestamp: new Date().toISOString()
  };

  spreadsheet.getSheets().forEach(sheet => {
    const name = sheet.getName();
    if (name.indexOf('Validation Audit - ') === 0) {
      return;
    }

    const analysis = analyzeSheetValidation(name);
    if (!analysis.success) {
      console.warn(`Skipping sheet "${name}": ${analysis.error}`);
      return;
    }

    merged.sheetsAudited.push(name);
    merged.totalCells += analysis.totalCells;
    merged.cellsWithValidation += analysis.cellsWithValidation;

    analysis.validationRules.forEach(rule => {
      rule.sheetName = name;
      merged.validationRules.push(rule);
    });
    analysis.brokenRules.forEach(brokenRule => {
      brokenRule.sheetName = name;
      merged.brokenRules.push(brokenRule);
    });
    Object.keys(analysis.ruleTypes).forEach(type => {
      merged.ruleTypes[type] = (merged.ruleTypes[type] || 0) + analysis.ruleTypes[type];
    });
  });

  merged.sheetName = `All Sheets (${merged.sheetsAudited.length})`;
  return merged;
}

/**
 * Creates an audit report sheet with all validation rules.
 * Pass allSheets = true to audit every sheet in the workbook instead of a single sheet.
 */
function createValidationAuditSheet(sheetName = null, allSheets = false) {
  try {
    const analysis = allSheets ? analyzeWorkbookValidation() : analyzeSheetValidation(sheetName);
    if (!analysis.success) {
      throw new Error(analysis.error);
    }

    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

    // Delete existing audit sheet if it exists
    const auditSheetName = allSheets ?
      'Validation Audit - All Sheets' :
      `Validation Audit - ${analysis.sheetName}`;
    try {
      const existingSheet = spreadsheet.getSheetByName(auditSheetName);
      if (existingSheet) {
        spreadsheet.deleteSheet(existingSheet);
      }
    } catch (e) {
      // Sheet doesn't exist, continue
    }
    
    // Create new audit sheet
    const auditSheet = spreadsheet.insertSheet(auditSheetName);
    
    // Set up headers ("Sheet" is only meaningful when auditing the whole workbook)
    const headers = (allSheets ? ['Sheet'] : []).concat([
      'Cell', 'Row', 'Col', 'Rule Type', 'Criteria', 'Current Value',
      'Valid', 'Help Text', 'Allow Invalid', 'Color Code'
    ]);

    // Apply header formatting
    const headerRange = auditSheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#4285f4');
    headerRange.setFontColor('white');
    
    // Add summary information
    auditSheet.getRange(2, 1).setValue('VALIDATION AUDIT SUMMARY');
    auditSheet.getRange(2, 1).setFontWeight('bold').setFontSize(14);
    
    auditSheet.getRange(3, 1).setValue(`Sheet: ${analysis.sheetName}`);
    auditSheet.getRange(3, 3).setValue(`Total Cells: ${analysis.totalCells}`);
    auditSheet.getRange(3, 5).setValue(`Cells with Validation: ${analysis.cellsWithValidation}`);
    
    auditSheet.getRange(4, 1).setValue(`Audit Date: ${new Date().toLocaleString()}`);
    auditSheet.getRange(4, 3).setValue(`Broken Rules: ${analysis.brokenRules.length}`);
    
    // Add rule type summary
    let col = 1;
    Object.keys(analysis.ruleTypes).forEach(type => {
      auditSheet.getRange(5, col).setValue(`${type}: ${analysis.ruleTypes[type]}`);
      col++;
    });
    
    // Add data rows
    if (analysis.validationRules.length > 0) {
      const startRow = 7;
      const validColumn = allSheets ? 7 : 6;
      const colorColumn = headers.length - 1;

      const data = analysis.validationRules.map(rule =>
        (allSheets ? [rule.sheetName || ''] : []).concat([
          rule.address,
          rule.row,
          rule.col,
          rule.criteriaType,
          rule.criteriaDisplay,
          rule.currentValue,
          rule.isValid ? 'YES' : 'NO',
          rule.helpText,
          rule.allowInvalid ? 'YES' : 'NO',
          rule.color
        ]));

      const dataRange = auditSheet.getRange(startRow, 1, data.length, headers.length);
      dataRange.setValues(data);

      // Apply color coding in a single batched write instead of one call per row
      const backgrounds = data.map(row => {
        const color = row[colorColumn];
        return headers.map(() => color);
      });
      dataRange.setBackgrounds(backgrounds);

      // Outline broken rules (only the offending rows, not every row)
      data.forEach((row, index) => {
        if (row[validColumn] === 'NO') {
          auditSheet.getRange(startRow + index, 1, 1, headers.length)
            .setBorder(true, true, true, true, true, true, '#d93025', SpreadsheetApp.BorderStyle.SOLID_THICK);
        }
      });
    }

    // Auto-resize columns
    auditSheet.autoResizeColumns(1, headers.length);
    
    // Freeze header row
    auditSheet.setFrozenRows(1);
    
    return {
      success: true,
      auditSheet: auditSheet,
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
 * Gets detailed information about validation rules in a specific range
 */
function getRangeValidationDetails(rangeNotation) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const range = sheet.getRange(rangeNotation);
    
    const details = [];
    const numRows = range.getNumRows();
    const numCols = range.getNumColumns();
    const startRow = range.getRow();
    const startCol = range.getColumn();

    // Batch-read the selection: two API calls regardless of how many cells are selected
    const validations = range.getDataValidations();
    const values = range.getValues();

    for (let row = 0; row < numRows; row++) {
      for (let col = 0; col < numCols; col++) {
        const validation = validations[row][col];

        if (validation) {
          const ruleInfo = analyzeValidationRule(
            validation, values[row][col], startRow + row, startCol + col);
          details.push(ruleInfo);
        }
      }
    }

    return {
      success: true,
      range: rangeNotation,
      rulesFound: details.length,
      details: details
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
 */
function getActiveRangeValidationDetails() {
  return getRangeValidationDetails(SpreadsheetApp.getActiveRange().getA1Notation());
}

/**
 * Finds and highlights cells that violate their validation rules
 */
function findAndHighlightBrokenRules(sheetName = null) {
  try {
    const analysis = analyzeSheetValidation(sheetName);
    if (!analysis.success) {
      throw new Error(analysis.error);
    }
    
    const sheet = sheetName ?
      SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName) :
      SpreadsheetApp.getActiveSheet();

    // Highlight broken rules (unless disabled in settings).
    // Conditional formatting is used rather than setBackground/setBorder so the user's own
    // cell formatting survives and "Clear Highlighting" can take the highlighting back off.
    const highlightEnabled = getUserSettings().highlightBrokenRules !== false;

    // Always clear the previous run's highlighting first
    const existingRules = removeTrackedRules_(sheet, ['broken'], sheet.getConditionalFormatRules()).remaining;
    let highlightedRanges = 0;
    const newRules = [];

    if (highlightEnabled && analysis.brokenRules.length > 0) {
      try {
        const ranges = coalesceCellsToRanges_(sheet, analysis.brokenRules);
        highlightedRanges = ranges.length;

        if (ranges.length > 0) {
          newRules.push(
            SpreadsheetApp.newConditionalFormatRule()
              .whenCellNotEmpty()
              .setBackground('#ffcdd2')
              .setFontColor('#d32f2f')
              .setBold(true)
              .setRanges(ranges)
              .build()
          );
        }
      } catch (rangeError) {
        console.warn('Error highlighting broken rules:', rangeError);
      }
    }

    sheet.setConditionalFormatRules([...existingRules, ...newRules]);
    trackRules_(sheet, 'broken', newRules);

    return {
      success: true,
      brokenRulesFound: analysis.brokenRules.length,
      brokenRules: analysis.brokenRules,
      highlightedCells: highlightEnabled ? analysis.brokenRules.length : 0,
      highlightedRanges: highlightedRanges,
      highlightingEnabled: highlightEnabled
    };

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
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    const sheets = spreadsheet.getSheets();
    
    return sheets.map(sheet => ({
      name: sheet.getName(),
      index: sheet.getIndex(),
      isActive: sheet === spreadsheet.getActiveSheet()
    }));
  } catch (error) {
    console.error('Error getting all sheets:', error);
    return [];
  }
}

/**
 * Gets user settings for ValidateViz
 */
function getUserSettings() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const settingsStr = properties.getProperty('validateviz_user_settings');
    
    if (!settingsStr) {
      // Return default settings
      const defaultSettings = {
        highlightBrokenRules: true,
        showRuleTooltips: true,
        autoGenerateMap: false,
        colorScheme: 'default',
        maxCellsToAnalyze: 5000,
        enableRealTimeValidation: false
      };
      
      // Save default settings
      properties.setProperty('validateviz_user_settings', JSON.stringify(defaultSettings));
      return defaultSettings;
    }
    
    return JSON.parse(settingsStr);
  } catch (error) {
    console.error('Error getting user settings:', error);
    return {
      highlightBrokenRules: true,
      showRuleTooltips: true,
      autoGenerateMap: false,
      colorScheme: 'default',
      maxCellsToAnalyze: 5000,
      enableRealTimeValidation: false
    };
  }
}

/**
 * Updates user settings
 */
function updateUserSettings(newSettings) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const currentSettings = getUserSettings();
    
    // Merge settings
    const updatedSettings = { ...currentSettings, ...newSettings };
    
    properties.setProperty('validateviz_user_settings', JSON.stringify(updatedSettings));
    
    return { success: true, settings: updatedSettings };
  } catch (error) {
    console.error('Error updating user settings:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Gets validation statistics for analytics
 */
function getValidationStatistics(sheetName = null) {
  try {
    const analysis = analyzeSheetValidation(sheetName);
    if (!analysis.success) {
      throw new Error(analysis.error);
    }
    
    const stats = {
      sheetName: analysis.sheetName,
      totalCells: analysis.totalCells,
      cellsWithValidation: analysis.cellsWithValidation,
      validationCoverage: Math.round((analysis.cellsWithValidation / analysis.totalCells) * 100),
      ruleTypes: analysis.ruleTypes,
      brokenRulesCount: analysis.brokenRules.length,
      brokenRulesPercentage: analysis.cellsWithValidation > 0 ? 
        Math.round((analysis.brokenRules.length / analysis.cellsWithValidation) * 100) : 0,
      mostCommonRuleType: null,
      leastCommonRuleType: null
    };
    
    // Find most and least common rule types
    const ruleTypeCounts = Object.entries(analysis.ruleTypes);
    if (ruleTypeCounts.length > 0) {
      ruleTypeCounts.sort((a, b) => b[1] - a[1]);
      stats.mostCommonRuleType = ruleTypeCounts[0][0];
      stats.leastCommonRuleType = ruleTypeCounts[ruleTypeCounts.length - 1][0];
    }
    
    return {
      success: true,
      statistics: stats
    };
    
  } catch (error) {
    console.error('Error getting validation statistics:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Menu functions
 */
function generateRuleMap() {
  try {
    const result = createVisualRuleMap();
    if (result.success) {
      SpreadsheetApp.getUi().alert(
        'Rule Map Generated',
        `Visual rule map created successfully!\n\n` +
        `Cells highlighted: ${result.cellsHighlighted}\n` +
        `Formatting rules used: ${result.rulesCreated}\n` +
        `Rule types: ${result.ruleTypes.join(', ')}\n\n` +
        `Cells are now color-coded by validation type. Use "Clear Highlighting" in the sidebar to remove it.`,
        SpreadsheetApp.getUi().ButtonSet.OK
      );
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    SpreadsheetApp.getUi().alert('Error', 'Failed to generate rule map: ' + error.message, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function auditAllRules() {
  try {
    const result = createValidationAuditSheet();
    if (result.success) {
      SpreadsheetApp.getUi().alert(
        'Audit Complete',
        `Validation audit completed successfully!\n\n` +
        `Rules analyzed: ${result.analysis.cellsWithValidation}\n` +
        `Broken rules found: ${result.analysis.brokenRules.length}\n\n` +
        `Results saved to: "${result.auditSheet.getName()}"`,
        SpreadsheetApp.getUi().ButtonSet.OK
      );
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    SpreadsheetApp.getUi().alert('Error', 'Failed to audit rules: ' + error.message, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function findBrokenRules() {
  try {
    const result = findAndHighlightBrokenRules();
    if (result.success) {
      SpreadsheetApp.getUi().alert(
        'Broken Rules Check',
        `Broken rules check completed!\n\n` +
        `Broken rules found: ${result.brokenRulesFound}\n` +
        `Cells highlighted: ${result.highlightedCells}\n\n` +
        `Broken rules are highlighted in red. Use "Clear Highlighting" in the sidebar to remove it.`,
        SpreadsheetApp.getUi().ButtonSet.OK
      );
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    SpreadsheetApp.getUi().alert('Error', 'Failed to find broken rules: ' + error.message, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function showRuleDetails() {
  try {
    const range = SpreadsheetApp.getActiveRange();
    const result = getRangeValidationDetails(range.getA1Notation());
    
    if (result.success) {
      if (result.rulesFound === 0) {
        SpreadsheetApp.getUi().alert(
          'No Validation Rules',
          `No validation rules found in the selected range: ${result.range}`,
          SpreadsheetApp.getUi().ButtonSet.OK
        );
      } else {
        const details = result.details[0]; // Show first rule for simplicity
        SpreadsheetApp.getUi().alert(
          'Validation Rule Details',
          `Range: ${result.range}\n` +
          `Type: ${details.criteriaType}\n` +
          `Criteria: ${details.criteriaDisplay}\n` +
          `Current Value: ${details.currentValue}\n` +
          `Valid: ${details.isValid ? 'Yes' : 'No'}\n` +
          `Help Text: ${details.helpText || 'None'}\n` +
          `Allow Invalid: ${details.allowInvalid ? 'Yes' : 'No'}`,
          SpreadsheetApp.getUi().ButtonSet.OK
        );
      }
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    SpreadsheetApp.getUi().alert('Error', 'Failed to get rule details: ' + error.message, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function openSettings() {
  try {
    const html = HtmlService.createHtmlOutputFromFile('Settings')
      .setTitle('ValidateViz Settings')
      .setWidth(600)
      .setHeight(500);
    SpreadsheetApp.getUi().showModalDialog(html, 'ValidateViz Settings');
  } catch (error) {
    console.error('Error opening settings:', error);
    SpreadsheetApp.getUi().alert('Error opening settings. Please try again.');
  }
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
 * Gets version information
 */
function getVersion() {
  return {
    version: VALIDATEVIZ_VERSION,
    name: 'ValidateViz',
    author: 'Isreal Oyarinde'
  };
}

/**
 * Runs once, the moment the add-on is installed.
 *
 * Without this the menu only appears the next time the file is opened, so a
 * new user installs the add-on, looks at an unchanged spreadsheet, and
 * reasonably concludes it is broken. onOpen builds the same menu, so this
 * simply runs it now.
 */
function onInstall(e) {
  onOpen(e);
}
