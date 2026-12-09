# Publishing ValidateViz on the Google Workspace Marketplace

This guide takes ValidateViz from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for ValidateViz and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/ValidateViz/ |
| Privacy policy | https://primus-izzy.github.io/ValidateViz/privacy.html |
| Terms of service | https://primus-izzy.github.io/ValidateViz/terms.html |
| Support | https://github.com/Primus-Izzy/ValidateViz/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "ValidateViz" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > ValidateViz**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `validateviz`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `ValidateViz` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Reads the validation rules and values of the spreadsheet the add-on is used in, adds the rule map and the audit report sheet there, and stores the settings in that spreadsheet. No other files are accessed. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Shows the ValidateViz menu, sidebar and Settings dialog inside Google Sheets. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing ValidateViz, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "ValidateViz 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/ValidateViz/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | ValidateViz |
| Short description (200 characters max) | Map every data validation rule by type, find cells whose data breaks its rule, and create an audit report of all rules and invalid data in Google Sheets. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Utilities |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/ValidateViz/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/ValidateViz/privacy.html |
| Support URL | https://github.com/Primus-Izzy/ValidateViz/issues |

Detailed description to paste:

```text
ValidateViz shows you where data validation is used in a spreadsheet, what each rule allows and which cells break their rules. It is made for anyone who maintains shared sheets with dropdowns, number or date limits and other validation rules.

Analyze a sheet or a selection to get a plain-language list of every distinct rule with the ranges it covers, its help text, whether invalid data is rejected or only warned about, and how many cells currently hold invalid data. Every rule type is checked: dropdowns from a list or a range, number and date rules (including relative dates such as after today), text rules, email, URL and checkboxes. Custom-formula rules cannot be evaluated by a script and are reported as not checked.

The visual rule map colors validated cells by rule type, highlights invalid data in red and can add a note describing each cell's rule. It uses conditional formatting, so your own formatting is never changed, and one click removes everything it added.

The audit creates a report sheet with a summary, one row per rule and the list of cells with invalid data, for one sheet or for the whole spreadsheet. Colors, map defaults and the scan size can be changed in Settings. Everything runs inside your Google account.

Features:
- Plain-language list of every data validation rule with its ranges and help text
- Checks dropdown, number, date, text, email, URL and checkbox rules against current values
- Visual rule map that colors validated cells by type and highlights invalid data
- Optional notes that describe each validated cell's rule
- One-click removal of everything the map added; your own formatting is never changed
- Audit report sheet for one sheet or the whole spreadsheet
- Broken-rule finder that lists and highlights cells with invalid data
- Customizable colors, map defaults and scan size (100 to 200,000 cells per sheet)
- Audit reports never replace a sheet you created; only ValidateViz's own earlier report is replaced

How to use:
1. Open Extensions > ValidateViz > Open Validation Visualizer.
2. Pick a sheet and click Analyze Selected Sheet to list its rules and invalid data.
3. Select cells and click Analyze Selected Range to see the rules they use.
4. On the Visualize tab, click Generate Visual Map; click Clear Highlighting to remove it.
5. On the Audit tab, click Run Full Audit to create the audit report sheet, or Find Broken Rules Only.
6. Use Settings to change colors, map defaults and how many cells are scanned.

ValidateViz is free and open source: https://github.com/Primus-Izzy/ValidateViz
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
