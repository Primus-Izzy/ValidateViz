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
    ui.createMenu('ValidateViz')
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
    
    const dataRange = sheet.getDataRange();
    const numRows = Math.min(dataRange.getNumRows(), 1000); // Limit for performance
    const numCols = Math.min(dataRange.getNumColumns(), 50); // Limit for performance
    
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
    
    // Analyze each cell for validation rules
    for (let row = 1; row <= numRows; row++) {
      for (let col = 1; col <= numCols; col++) {
        try {
          const cell = sheet.getRange(row, col);
          const validation = cell.getDataValidation();
          
          if (validation) {
            analysis.cellsWithValidation++;
            
            const ruleInfo = analyzeValidationRule(validation, cell, row, col);
            analysis.validationRules.push(ruleInfo);
            
            // Count rule types
            const type = ruleInfo.criteriaType;
            analysis.ruleTypes[type] = (analysis.ruleTypes[type] || 0) + 1;
            
            // Check for broken rules
            const isValid = checkRuleCompliance(cell, validation);
            if (!isValid) {
              analysis.brokenRules.push({
                row: row,
                col: col,
                address: cell.getA1Notation(),
                value: cell.getValue(),
                ruleType: ruleInfo.criteriaType,
                criteria: ruleInfo.criteriaDisplay
              });
            }
          }
        } catch (cellError) {
          console.warn(`Error analyzing cell ${row},${col}:`, cellError);
        }
        
        // Add periodic delays to avoid timeout
        if ((row * numCols + col) % 100 === 0) {
          Utilities.sleep(10);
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
 * Analyzes a specific data validation rule
 */
function analyzeValidationRule(validation, cell, row, col) {
  try {
    const criteriaType = validation.getCriteriaType();
    const criteriaValues = validation.getCriteriaValues();
    const helpText = validation.getHelpText();
    const allowInvalid = validation.getAllowInvalid();
    
    const ruleInfo = {
      row: row,
      col: col,
      address: cell.getA1Notation(),
      criteriaType: criteriaType.toString(),
      criteriaValues: criteriaValues,
      criteriaDisplay: getCriteriaDisplayText(criteriaType, criteriaValues),
      helpText: helpText || '',
      allowInvalid: allowInvalid,
      color: getValidationColor(criteriaType),
      currentValue: cell.getValue(),
      isValid: true
    };
    
    // Check if current value is valid
    ruleInfo.isValid = checkRuleCompliance(cell, validation);
    
    return ruleInfo;
    
  } catch (error) {
    console.error('Error analyzing validation rule:', error);
    return {
      row: row,
      col: col,
      address: cell.getA1Notation(),
      criteriaType: 'UNKNOWN',
      criteriaValues: [],
      criteriaDisplay: 'Error analyzing rule',
      helpText: '',
      allowInvalid: true,
      color: '#f1f3f4',
      currentValue: cell.getValue(),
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
 * Checks if a cell's current value complies with its validation rule
 */
function checkRuleCompliance(cell, validation) {
  try {
    const value = cell.getValue();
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
    
    // Clear existing conditional formatting
    const rules = sheet.getConditionalFormatRules();
    const filteredRules = rules.filter(rule => {
      // Keep existing non-validation related rules
      return true; // For now, keep all existing rules
    });
    
    // Create new conditional formatting rules for validation
    const newRules = [];
    const ruleGroups = {};
    
    // Group rules by criteria type
    analysis.validationRules.forEach(rule => {
      const type = rule.criteriaType;
      if (!ruleGroups[type]) {
        ruleGroups[type] = [];
      }
      ruleGroups[type].push(rule);
    });
    
    // Create conditional formatting for each rule type
    Object.keys(ruleGroups).forEach(type => {
      const rules = ruleGroups[type];
      const color = getValidationColor({ toString: () => type });
      
      rules.forEach(rule => {
        try {
          const range = sheet.getRange(rule.row, rule.col);
          const conditionalRule = SpreadsheetApp.newConditionalFormatRule()
            .whenFormulaSatisfied(`=NOT(ISBLANK(${rule.address}))`)
            .setBackground(color)
            .setRanges([range])
            .build();
          
          newRules.push(conditionalRule);
        } catch (ruleError) {
          console.warn('Error creating conditional format rule:', ruleError);
        }
      });
    });
    
    // Apply the new rules
    sheet.setConditionalFormatRules([...filteredRules, ...newRules]);
    
    return {
      success: true,
      rulesCreated: newRules.length,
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
 * Creates an audit report sheet with all validation rules
 */
function createValidationAuditSheet(sheetName = null) {
  try {
    const analysis = analyzeSheetValidation(sheetName);
    if (!analysis.success) {
      throw new Error(analysis.error);
    }
    
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    
    // Delete existing audit sheet if it exists
    const auditSheetName = `Validation Audit - ${analysis.sheetName}`;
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
    
    // Set up headers
    const headers = [
      'Cell', 'Row', 'Col', 'Rule Type', 'Criteria', 'Current Value',
      'Valid', 'Help Text', 'Allow Invalid', 'Color Code'
    ];
    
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
      const data = analysis.validationRules.map(rule => [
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
      ]);
      
      const dataRange = auditSheet.getRange(startRow, 1, data.length, headers.length);
      dataRange.setValues(data);
      
      // Apply color coding
      data.forEach((row, index) => {
        const rowRange = auditSheet.getRange(startRow + index, 1, 1, headers.length);
        rowRange.setBackground(row[9]); // Color from last column
        
        // Highlight broken rules
        if (row[6] === 'NO') {
          rowRange.setBorder(true, true, true, true, true, true, '#d93025', SpreadsheetApp.BorderStyle.SOLID_THICK);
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
    
    for (let row = 0; row < numRows; row++) {
      for (let col = 0; col < numCols; col++) {
        const cell = sheet.getRange(startRow + row, startCol + col);
        const validation = cell.getDataValidation();
        
        if (validation) {
          const ruleInfo = analyzeValidationRule(validation, cell, startRow + row, startCol + col);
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
    
    // Clear existing broken rule highlighting
    // This is a simplified approach - in practice you'd want to be more selective
    
    // Highlight broken rules
    const brokenRanges = [];
    analysis.brokenRules.forEach(brokenRule => {
      try {
        const range = sheet.getRange(brokenRule.row, brokenRule.col);
        range.setBackground('#ffcdd2'); // Light red background
        range.setBorder(true, true, true, true, true, true, '#d32f2f', SpreadsheetApp.BorderStyle.SOLID_THICK);
        brokenRanges.push(range);
      } catch (rangeError) {
        console.warn('Error highlighting broken rule:', rangeError);
      }
    });
    
    return {
      success: true,
      brokenRulesFound: analysis.brokenRules.length,
      brokenRules: analysis.brokenRules,
      highlightedRanges: brokenRanges.length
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
        `Rules highlighted: ${result.rulesCreated}\n` +
        `Rule types: ${result.ruleTypes.join(', ')}\n\n` +
        `Cells are now color-coded by validation type.`,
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
        `Cells highlighted: ${result.highlightedRanges}\n\n` +
        `Broken rules are highlighted with red borders.`,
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