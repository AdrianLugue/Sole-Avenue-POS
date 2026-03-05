# Sole Avenue POS

A web-based Point of Sale system for Sole Avenue retail, built on Google Apps Script with a vanilla JavaScript frontend. Handles product sales, returns/exchanges, inventory tracking, payment processing, receipt printing, and transaction analytics.

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Features](#features)
- [File Structure](#file-structure)
- [Database Schema](#database-schema)
- [Technologies](#technologies)
- [Setup & Deployment](#setup--deployment)
- [Application Flow](#application-flow)
- [Configuration](#configuration)
- [Printing](#printing)
- [Security](#security)

---

## Overview

Sole Avenue POS is a single-page application (SPA) deployed as a Google Apps Script web app. It uses Google Sheets as a backend database and supports full retail operations including multi-payment transactions, inventory control, returns with exchanges, and thermal receipt printing.

---

## Architecture

\```
Browser (HTML/CSS/JS)
        |
        | google.script.run (async RPC)
        |
Google Apps Script (code.gs)
        |
        |— Google Sheets (Sales_Database, System_Users)
        |— Google CacheService (session tokens)
        |— External Inventory Spreadsheet (read-only)
\```

- **Frontend**: Pure vanilla JavaScript, Tailwind CSS, Chart.js
- **Backend**: Google Apps Script (serverless)
- **Storage**: Google Sheets as a flat-file database
- **Printing**: QZ Tray for thermal printers, mobile share as fallback

---

## Features

### Point of Sale
- Item search against a live inventory cache
- Add/remove items and adjust quantities in cart
- Per-item discounts (fixed amount or percentage)
- Cart-level discounts
- Live receipt preview that updates in real time
- Blocks items already marked as sold in inventory

### Payment Processing
- Accepts multiple payment types in a single transaction:
  - Cash
  - Bank Transfer / E-Wallet
  - Voucher
  - Store Credit
- Real-time balance and change computation
- Handles overpayment and partial payment scenarios
- Card network and bank/wallet selection fields

### Returns & Exchanges
- Look up original transaction by receipt number
- Select specific line items to return
- Optionally exchange for a different item in the same transaction
- Inter-store return support
- Automatic refund amount calculation

### Negative Adjustments
- Record discrepancies (missing, damaged, etc.)
- Separate audit trail with its own receipt/documentation
- Distinct transaction type in the database

### Inventory Management
- Real-time inventory cache loaded on POS startup
- Tracks AVAILABLE / SOLD status per item
- Prevents duplicate sales of the same inventory item
- Pulled from a separate, read-only Google Sheets spreadsheet

### Dashboard & Analytics
- Summary KPI cards: Total Tendered, Vouchers, Discounts, Store Credits
- Transaction history table with multi-column filtering and sorting
- Date range presets: Today, This Week, This Month, Last 30 Days, All
- Configurable visible columns
- Pagination (50 rows per page)

### Charts (Chart.js)
- Daily Revenue — line chart
- Payment Method Breakdown — pie chart
- Sales by Source
- Platform breakdown
- Operator/Seller performance

### Receipt Printing
- ESC/POS commands for 58mm thermal printers via QZ Tray
- Dual printer support (primary receipt + secondary order slip)
- Base64 logo support
- Mobile fallback via Web Share API (text or image)

### Authentication
- Username/password login and registration
- Iterative salted password hashing
- Session tokens stored in Google CacheService (6-hour TTL)
- Token stored in `localStorage`; validated on every backend call
- Automatic session expiration with re-login prompt

---

## File Structure

\```
Sole-Avenue-POS/
├── code.gs          # Google Apps Script backend
├── Index.html       # Application shell, all UI views and layout
├── JavaScript.html  # All frontend logic (~150+ functions)
├── Printer.html     # QZ Tray integration and ESC/POS receipt generation
└── .gitattributes
\```

### `Index.html`
HTML structure for all views: Login, Dashboard, POS, Payment, Returns, Negative Adjustments, and Analytics. Uses Tailwind CSS utility classes with custom inline styles for complex responsive breakpoints.

### `JavaScript.html`
Contains all client-side application logic:
- State management (`CART`, `INVENTORY_CACHE`, `PAYMENT_BUCKET`, etc.)
- `google.script.run` calls to the backend
- Chart rendering and analytics aggregation
- Receipt formatting for mobile share
- UI orchestration (modals, toasts, mode switching)

### `code.gs`
Google Apps Script backend:
- User registration and authentication
- Session token issuance and validation via CacheService
- Read/write operations against Google Sheets
- Transaction saving with row-level validation
- Inventory status updates (marking items SOLD)
- Dashboard and analytics data aggregation

### `Printer.html`
- QZ Tray WebSocket connection management
- ESC/POS command builder for 58mm thermal paper
- Receipt layout: header, line items, totals, payment breakdown, footer
- Order slip layout
- Printer configuration (primary / secondary)

---

## Database Schema

### `Sales_Database` Sheet (27 columns)

| # | Column | Description |
|---|--------|-------------|
| 1 | DATE | Transaction date |
| 2 | TRANSACTION TYPE | `REGULAR`, `STAFF PURCHASE`, `RETURN`, `NEG_ADJ` |
| 3 | Receipt NO. | Auto-generated receipt identifier |
| 4 | SI NO. | Sales Invoice number |
| 5 | SOLD BY | Staff member name |
| 6 | REMARKS | Free-text notes |
| 7 | PLATFORM | Sales channel (e.g., walk-in, online) |
| 8 | INV NO. | Inventory item number |
| 9 | SA BAG | Sole Avenue bag number |
| 10 | TENDERED AMOUNT | Cash amount paid |
| 11 | TYPE OF PAYMENT | Cash, Bank Transfer, Voucher, Store Credit |
| 12 | MODE OF PAYMENT | Sub-mode detail |
| 13 | BANK/WALLET | Bank or e-wallet name |
| 14 | CARD NETWORK | Visa, Mastercard, etc. |
| 15 | ACCOUNTED TO | Accounting reference |
| 16 | DISCOUNTED AMOUNT | Total discount applied |
| 17 | STORE CREDIT | Store credit used |
| 18 | VOUCHER | Voucher amount applied |
| 19 | SOURCE | Return source (e.g., in-store, inter-store) |
| 20 | NAME | Customer name |
| 21 | ADDRESS | Customer address |
| 22 | CONTACT NO. | Customer contact number |
| 23 | SKU | Product SKU |
| 24 | DESCRIPTION | Product description |
| 25 | COLORWAY | Color variant |
| 26 | SIZE | Size |
| 27 | GENDER | Gender category |

Multi-item transactions create multiple rows sharing the same Receipt NO.

### Inventory Spreadsheet (external, read-only)

| Column | Field |
|--------|-------|
| A | INV# |
| B | PRODUCT CODE |
| C | BRAND |
| D | DESCRIPTION |
| E | COLORWAY |
| F | SIZE |
| G | GENDER |
| H | CATEGORY |
| J | SRP (selling price) |
| K | STATUS (`AVAILABLE` / `SOLD`) |

### `System_Users` Sheet

| Column | Field |
|--------|-------|
| 1 | Username |
| 2 | Password Hash |
| 3 | Salt |
| 4 | Full Name |

---

## Technologies

| Layer | Technology |
|-------|-----------|
| Frontend markup | HTML5 |
| Styling | Tailwind CSS v2+ (CDN) |
| Frontend logic | Vanilla JavaScript (ES6+) |
| Charts | Chart.js v4.4.0 |
| Icons | Font Awesome 6.5.1 |
| Fonts | Google Fonts — Pacifico, Poppins, Space Mono |
| Backend | Google Apps Script |
| Database | Google Sheets |
| Session store | Google CacheService |
| Printing | QZ Tray (thermal), Web Share API (mobile fallback) |

---

## Setup & Deployment

### Prerequisites
- A Google account with access to Google Drive
- A Google Sheet set up as the sales database (see schema above)
- A separate Google Sheet for inventory
- (Optional) QZ Tray installed on any PC that will print receipts

### Steps

1. **Create the Google Apps Script project**
   - Go to [script.google.com](https://script.google.com) and create a new project
   - Paste the contents of `code.gs` into the script editor
   - Create HTML files named `Index`, `JavaScript`, and `Printer` and paste the respective file contents

2. **Configure constants in `code.gs`**
   \```javascript
   const INVENTORY_SPREADSHEET_ID = "<your-inventory-sheet-id>";
   const USER_SHEET_NAME = "System_Users";
   const SESSION_TTL = 21600; // seconds (6 hours)
   \```

3. **Set up Google Sheets**
   - Create a spreadsheet and add a sheet named `Sales_Database` with the 27-column header row
   - Add a sheet named `System_Users` with columns: Username, Password Hash, Salt, Full Name
   - Copy the spreadsheet ID and update `SpreadsheetApp.openById(...)` calls in `code.gs`

4. **Deploy as Web App**
   - In the Apps Script editor: **Deploy → New deployment**
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: Set according to your requirements
   - Copy the web app URL

5. **Access the app**
   - Open the web app URL in a browser
   - Register the first user account
   - Log in and configure printer settings if using QZ Tray

---

## Application Flow

### Authentication
\```
Open app → Login screen → Submit credentials →
code.gs validates hash → Session token issued (CacheService) →
Token saved to localStorage → Dashboard loads
\```

### POS Transaction
\```
Dashboard → POS mode (green navbar) →
Inventory cache loads → Search and add items to cart →
Adjust quantities / apply discounts →
Review live receipt preview →
Proceed to Payment →
Enter payment amounts (cash, bank, voucher, credit) →
Balance reaches zero or overpaid →
Save transaction (code.gs writes rows to Sales_Database) →
Inventory items marked SOLD →
Print or share receipt → Confirmation
\```

### Return / Exchange
\```
Dashboard → Return mode (red navbar) →
Search receipt number →
Select original transaction →
Choose items to return →
Optionally select exchange item →
Confirm refund amount →
code.gs saves rows with type=RETURN →
Print return receipt
\```

### Analytics
\```
Dashboard → Analytics tab →
Select date range filter →
code.gs returns filtered transaction rows →
Frontend aggregates by receipt number →
Charts render (revenue, payment methods, sources, operators)
\```

---

## Configuration

Key configuration values are defined at the top of `code.gs`:

\```javascript
const USER_SHEET_NAME          = "System_Users";
const INVENTORY_SPREADSHEET_ID = "...";  // External inventory sheet ID
const SESSION_TTL              = 21600;  // Session lifetime in seconds
\```

Printer settings (port, printer names, paper width) are configurable through the UI and persisted in `localStorage`.

---

## Printing

### QZ Tray (Desktop)
- Requires QZ Tray to be installed and running on the workstation
- Communicates via WebSocket
- Sends raw ESC/POS commands to the configured printer name
- Supports dual printer setup: one for customer receipts, one for internal order slips
- Paper width: 58mm (~32 chars at normal font, ~42 chars at Font B)

### Mobile Fallback
- Uses the Web Share API to share receipt data as plain text or a canvas-rendered image
- Activated automatically when QZ Tray is unavailable

---

## Security

- **Password storage**: Iterative salted hashing — no plaintext passwords stored
- **Sessions**: Short-lived tokens (6 hours) stored server-side in Google CacheService; token refreshed on each authenticated request
- **Input sanitization**: Formula injection prevention before writing to Google Sheets
- **Contact requirement**: Enforced based on transaction source to maintain customer records
- **No secrets in frontend**: All sensitive operations (sheet access, session validation) run server-side in `code.gs`

---

## Key Frontend State Variables

| Variable | Purpose |
|----------|---------|
| `CART` | Array of items in the current transaction |
| `INVENTORY_CACHE` | All inventory items loaded at POS startup |
| `SOLD_INV_SET` | Set of INV# values already marked sold |
| `RETURN_CONTEXT` | Original transaction data for a return |
| `RETURN_SELECTED_ITEMS` | Items selected to be returned |
| `PAYMENT_BUCKET` | Array of payment entries for multi-tender transactions |
| `ANALYTICS_FILTER` | Active date range for charts/dashboard (`today`, `week`, `30d`, `all`) |

---

## Modes

The app operates in three mutually exclusive modes, indicated by the navbar color:

| Mode | Navbar Color | Purpose |
|------|-------------|---------|
| POS | Green | Standard sales transactions |
| RETURN / EXCHANGE | Red | Process returns and exchanges |
| NEGATIVE ADJUSTMENT | Black | Record inventory discrepancies |
