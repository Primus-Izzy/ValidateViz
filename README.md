# ValidateViz

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

## 1. Summary

ValidateViz is a Google Sheets add-on designed to help users understand, audit, and manage data validation rules within their spreadsheets. It provides a visual representation of all applied data validation rules, making it easy to identify where rules are active, what criteria they enforce, and how they interact. This tool is essential for maintaining data integrity in complex spreadsheets and for troubleshooting validation issues.

## 2. Core Features

*   **Visual Rule Map:**
    *   Generate a visual map of your sheet highlighting cells or ranges with data validation rules.
    *   Use color-coding or icons to indicate different types of validation (e.g., dropdown, number, date).
*   **Rule Details Panel:**
    *   Select a cell or range to view detailed information about the applied data validation rule (criteria, help text, rejection settings).
*   **Rule Audit & Report:**
    *   Scan the entire spreadsheet to list all data validation rules, their applied ranges, and criteria in a summary report.
    *   Identify potentially conflicting or redundant rules.
*   **Broken Rule Finder:**
    *   Identify cells that currently violate their applied data validation rules.

## 3. Technical Stack

*   **Backend:** Google Apps Script, leveraging `SpreadsheetApp.getDataValidation()` to retrieve rule information.
*   **Frontend:** A sidebar built with HTML Service for displaying the visual rule map, rule details, and audit reports.
*   **Data Storage:** The add-on does not store any user data. It analyzes the active spreadsheet.

## 4. Implementation Roadmap

### Phase 1: Basic Rule Visualization (MVP)
*   Implement the core functionality of visually highlighting cells with data validation rules.
*   Create a simple sidebar UI to show basic rule details for selected cells.

### Phase 2: Rule Details Panel & Audit
*   Develop a detailed panel to display all properties of a data validation rule.
*   Implement a feature to audit all rules in the spreadsheet and generate a summary report.

### Phase 3: Broken Rule Finder
*   Add the ability to identify and highlight cells that violate their validation rules.

### Phase 4: Rule Management Integration
*   Explore integration with RuleGuard (Data Validation & Rules Manager) to allow direct editing or creation of rules from ValidateViz.

## 5. Market and Competition

*   **Target Audience:** Google Sheets power users, data managers, and anyone who uses data validation extensively.
*   **Key Competitors:** Google Sheets has built-in data validation features, but lacks a comprehensive visualization or auditing tool. Some third-party add-ons might offer limited aspects.
*   **Competitive Advantage:**
    *   **Clarity:** Provides a clear visual overview of complex data validation setups.
    *   **Troubleshooting:** Helps in quickly identifying and resolving data validation issues.
    *   **Integration:** Seamlessly integrated with Google Sheets.

## 6. Go-To-Market Strategy

*   **Positioning:** "See your data validation rules, understand your data integrity."
*   **Distribution:** Publish on the Google Workspace Marketplace.
*   **Content:** Create tutorials on best practices for data validation and how ValidateViz can improve data quality.

## 7. Technical Feasibility and Quotas

*   The application is technically feasible using Google Apps Script.
*   **Quotas to consider:**
    *   **Script runtime:** Analyzing very large spreadsheets with many validation rules could be slow.
*   **Important Considerations:**
    *   The add-on will need to accurately interpret and display all types of data validation rules.
    *   The user interface should be designed to be as clear and intuitive as possible.
