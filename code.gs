// CONFIGURATION
const USER_SHEET_NAME = "System_Users";
const INVENTORY_SPREADSHEET_ID = "1PNBDeG-n-MQhjBSKVPktJ3CR1b1ViBs1g3V7XplXSxM";
const INVENTORY_SHEET_NAME = "Inventory";

// SESSION MANAGEMENT
const SESSION_TTL = 21600; // 6 hours in seconds (CacheService max)

function createSessionToken(username, fullName) {
  const token = Utilities.getUuid();
  const cache = CacheService.getScriptCache();
  const sessionData = JSON.stringify({
    username: username,
    name: fullName,
    createdAt: new Date().toISOString(),
  });
  cache.put("session_" + token, sessionData, SESSION_TTL);
  return token;
}

function validateSession(token) {
  if (!token) return null;
  const cache = CacheService.getScriptCache();
  const sessionData = cache.get("session_" + token);
  if (!sessionData) return null;
  try {
    const parsed = JSON.parse(sessionData);
    // Refresh TTL on each valid access (sliding expiration)
    cache.put("session_" + token, sessionData, SESSION_TTL);
    return parsed;
  } catch (e) {
    return null;
  }
}

function requireAuth(token) {
  const session = validateSession(token);
  if (!session) {
    throw new Error("AUTH_EXPIRED");
  }
  return session;
}

function invalidateSession(token) {
  if (!token) return;
  const cache = CacheService.getScriptCache();
  cache.remove("session_" + token);
}

function doGet() {
  return HtmlService.createTemplateFromFile("index")
    .evaluate()
    .setTitle("Sole Avenue POS")
    .addMetaTag("viewport", "width=device-width, initial-scale=0.8")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// UTILITY: Prevent formula injection in sheet cells
function sanitizeForSheet(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

// UTILITY: Validate a transaction row
function validateTransactionRow(row, index) {
  const errors = [];
  var label = "Row " + (index + 1) + ": ";

  // Required fields
  if (!row.date) errors.push(label + "Date is required");
  if (!row.type) errors.push(label + "Transaction type is required");
  if (!row.orNo) errors.push(label + "Receipt number is required");
  if (!row.soldBy) errors.push(label + "Sold by is required");
  if (!row.invNo) errors.push(label + "Inventory number is required");

  // Valid transaction types
  var validTypes = [
    "REGULAR",
    "RETURN",
    "EXCHANGE",
    "STAFF PURCHASE",
    "STAFF UNIFORM",
    "PRODUCT LOAN",
    "ADJUSTMENTS",
    "MISSING INVENTORY",
    "DEFECTIVE/DAMAGED",
    "INTER-STORE TRANSFER",
  ];
  if (row.type && validTypes.indexOf(row.type) === -1) {
    errors.push(label + "Invalid transaction type '" + row.type + "'");
  }

  // Numeric validations
  var numericFields = [
    "tenderedSplit",
    "discountSplit",
    "creditSplit",
    "voucherSplit",
  ];
  numericFields.forEach(function (field) {
    var val = row[field];
    if (val !== undefined && val !== "" && val !== "--" && val !== 0) {
      if (isNaN(parseFloat(val))) {
        errors.push(label + field + " must be a number");
      }
    }
  });

  // String length limits
  var maxLen = 500;
  var textFields = [
    "remarks",
    "custName",
    "custAddr",
    "contact",
    "desc",
    "color",
    "soldBy",
  ];
  textFields.forEach(function (field) {
    if (row[field] && String(row[field]).length > maxLen) {
      errors.push(
        label + field + " exceeds maximum length (" + maxLen + " chars)",
      );
    }
  });

  return errors;
}

/**
 * Fetches inventory data from the separate spreadsheet.
 * Uses getDisplayValues() to prevent errors with formatted currency or dates.
 */
function getInventoryData(token) {
  try {
    requireAuth(token);
    const ss = SpreadsheetApp.openById(INVENTORY_SPREADSHEET_ID);
    const sheet = ss.getSheetByName(INVENTORY_SHEET_NAME);

    if (!sheet) return { success: false, message: "Inventory Sheet not found" };

    const data = sheet.getDataRange().getDisplayValues();
    const rows = data.slice(1); // Skip header row

    const inventory = rows.map((row) => ({
      id: String(row[0]).trim(), // Col A: INV#
      sku: String(row[1]), // Col B: PRODUCT CODE
      brand: String(row[2]), // Col C: BRAND
      description: String(row[3]), // Col D: DESCRIPTION
      colorway: String(row[4]), // Col E: COLORWAY
      size: String(row[5]), // Col F: SIZE
      gender: String(row[6]), // Col G: GENDER
      category: String(row[7]), // Col H: CATEGORY
      price: row[9], // Col J: SRP
      status: String(row[10]).trim().toUpperCase(), // Col K: STATUS (SOLD/AVAILABLE)
    }));

    return { success: true, data: inventory };
  } catch (e) {
    if (e.message === "AUTH_EXPIRED") throw e;
    return { success: false, message: e.message };
  }
}

//  SECURITY & AUTHENTICATION

// Legacy hash function (kept for backward compatibility with unsalted passwords)
function hashPassword(password) {
  const rawHash = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    password,
  );
  let txtHash = "";
  for (let i = 0; i < rawHash.length; i++) {
    let hashVal = rawHash[i];
    if (hashVal < 0) hashVal += 256;
    if (hashVal.toString(16).length == 1) txtHash += "0";
    txtHash += hashVal.toString(16);
  }
  return txtHash;
}

// Generate a random 32-char hex salt (16 random bytes)
function generateSalt() {
  var bytes = [];
  for (var i = 0; i < 16; i++) {
    bytes.push(Math.floor(Math.random() * 256));
  }
  return bytes
    .map(function (b) {
      return (b < 16 ? "0" : "") + b.toString(16);
    })
    .join("");
}

// PBKDF2-style iterative SHA-256 hashing with salt
function hashPasswordWithSalt(password, salt, iterations) {
  iterations = iterations || 10000;
  var input = salt + password;
  for (var i = 0; i < iterations; i++) {
    var rawHash = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      input,
    );
    var txtHash = "";
    for (var j = 0; j < rawHash.length; j++) {
      var hashVal = rawHash[j];
      if (hashVal < 0) hashVal += 256;
      if (hashVal.toString(16).length == 1) txtHash += "0";
      txtHash += hashVal.toString(16);
    }
    input = txtHash;
  }
  return input;
}

function registerUser(username, password, fullname) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(USER_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(USER_SHEET_NAME);
    sheet.appendRow([
      "Timestamp",
      "Username",
      "Password Hash",
      "Full Name",
      "Salt",
    ]);
  }
  if (!username || !password || !fullname)
    return { success: false, message: "All fields are required." };
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);
  if (password.length < 6)
    return { success: false, message: "Password too short (min 6 chars)." };
  if (!hasSpecial)
    return { success: false, message: "Password must have a symbol (!@#$)." };

  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (
      data[i][1].toString().toLowerCase() === username.toString().toLowerCase()
    ) {
      return { success: false, message: "Username already taken." };
    }
  }
  var salt = generateSalt();
  var hash = hashPasswordWithSalt(password, salt);
  sheet.appendRow([new Date(), username, hash, fullname, salt]);
  return { success: true };
}

function attemptLogin(username, password) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(USER_SHEET_NAME);
  if (!sheet) {
    return {
      success: false,
      message: "System Error: User database not found. Contact administrator.",
    };
  }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (
      String(data[i][1]).toLowerCase() === username.toString().toLowerCase()
    ) {
      var storedHash = String(data[i][2]);
      var storedSalt = String(data[i][4] || "");
      var inputHash;
      var needsUpgrade = false;

      if (storedSalt) {
        // Modern path: salted iterative hash
        inputHash = hashPasswordWithSalt(password, storedSalt);
      } else {
        // Legacy path: unsalted SHA-256
        inputHash = hashPassword(password);
        needsUpgrade = true;
      }

      if (storedHash === inputHash) {
        // Upgrade legacy hash inline
        if (needsUpgrade) {
          var newSalt = generateSalt();
          var newHash = hashPasswordWithSalt(password, newSalt);
          var rowNum = i + 1; // 1-indexed sheet row
          sheet.getRange(rowNum, 3).setValue(newHash); // Column C: hash
          sheet.getRange(rowNum, 5).setValue(newSalt); // Column E: salt
        }
        var token = createSessionToken(String(data[i][1]), String(data[i][3]));
        return { success: true, name: String(data[i][3]), token: token };
      } else {
        return { success: false, message: "Incorrect password." };
      }
    }
  }
  return { success: false, message: "User not found." };
}

function saveFlatTransaction(token, rows) {
  try {
    var session = requireAuth(token);

    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, message: "No data to save." };
    }

    // --- Input validation (Task 8) ---
    var allErrors = [];
    rows.forEach(function (row, i) {
      allErrors = allErrors.concat(validateTransactionRow(row, i));
    });
    if (allErrors.length > 0) {
      return {
        success: false,
        message: "Validation failed: " + allErrors.join("; "),
      };
    }

    // --- Payment amount validation (Task 12) ---
    var isNegAdj = rows.every(function (r) {
      return (
        [
          "MISSING INVENTORY",
          "DEFECTIVE/DAMAGED",
          "INTER-STORE TRANSFER",
        ].indexOf(r.type) !== -1
      );
    });
    if (!isNegAdj) {
      var totalTendered = 0,
        totalCredit = 0,
        totalVoucher = 0,
        totalDiscount = 0;
      rows.forEach(function (r) {
        totalTendered += parseFloat(r.tenderedSplit) || 0;
        totalCredit += parseFloat(r.creditSplit) || 0;
        totalVoucher += parseFloat(r.voucherSplit) || 0;
        totalDiscount += parseFloat(r.discountSplit) || 0;
      });
      var hasReturns = rows.some(function (r) {
        return r.type === "RETURN";
      });
      if (!hasReturns) {
        var totalPayment = totalTendered + totalCredit + totalVoucher;
        if (totalPayment < -0.01) {
          return {
            success: false,
            message: "Payment total cannot be negative for a sale transaction.",
          };
        }
        if (totalDiscount < -0.01) {
          return { success: false, message: "Discount cannot be negative." };
        }
      }
    }

    // --- Acquire lock for data integrity (Tasks 5, 6) ---
    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(15000);
    } catch (e) {
      return {
        success: false,
        message: "System busy. Please try again in a moment.",
      };
    }

    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      let sheet = ss.getSheetByName("Sales_Database");

      if (!sheet) {
        sheet = ss.insertSheet("Sales_Database");
        const headers = [
          "DATE",
          "TRANSACTION TYPE",
          "Receipt NO.",
          "SI NO.",
          "SOLD BY",
          "REMARKS",
          "PLATFORM",
          "INV NO.",
          "SA BAG",
          "TENDERED AMOUNT",
          "TYPE OF PAYMENT",
          "MODE OF PAYMENT",
          "BANK/WALLET",
          "CARD NETWORK",
          "ACCOUNTED TO",
          "DISCOUNTED AMOUNT",
          "STORE CREDIT",
          "VOUCHER",
          "SOURCE",
          "NAME",
          "ADDRESS",
          "CONTACT NO.",
          "SKU",
          "DESCRIPTION",
          "COLORWAY",
          "SIZE",
          "GENDER",
        ];

        sheet.appendRow(headers);
        sheet
          .getRange(1, 1, 1, headers.length)
          .setFontWeight("bold")
          .setBackground("#e0e0e0");
        sheet.setFrozenRows(1);
      }

      // --- Generate or validate receipt number (Task 6) ---
      var receiptNo = String(rows[0].orNo || "").replace(/[^0-9]/g, "");

      // If receipt number is missing, empty, or "0", generate a new one
      if (!receiptNo || receiptNo === "0" || parseInt(receiptNo) === 0) {
        // Generate next receipt number
        var maxNum = 0;
        if (sheet.getLastRow() >= 2) {
          var existingReceipts = sheet
            .getRange(2, 3, sheet.getLastRow() - 1, 1)
            .getValues();
          existingReceipts.forEach(function (row) {
            var val = String(row[0]).replace(/[^0-9]/g, "");
            var num = parseInt(val);
            if (!isNaN(num) && num > maxNum) maxNum = num;
          });
        }
        receiptNo = (maxNum + 1).toString().padStart(6, "0");

        // Update all rows with the generated receipt number
        rows.forEach(function (r) {
          r.orNo = receiptNo;
        });
      } else if (sheet.getLastRow() >= 2) {
        // Check for duplicate receipt number
        var existingReceipts = sheet
          .getRange(2, 3, sheet.getLastRow() - 1, 1)
          .getValues();
        for (var ri = 0; ri < existingReceipts.length; ri++) {
          var existing = String(existingReceipts[ri][0] || "").replace(
            /[^0-9]/g,
            "",
          );
          if (existing === receiptNo) {
            return {
              success: false,
              message:
                "Duplicate receipt number. Please refresh and try again.",
            };
          }
        }
      }

      // --- Inventory availability check (Task 5) ---
      var invNos = rows
        .filter(function (r) {
          return r.type === "REGULAR" || r.type === "STAFF PURCHASE";
        })
        .map(function (r) {
          return String(r.invNo).trim();
        })
        .filter(function (inv) {
          return inv && inv !== "--";
        });

      if (invNos.length > 0 && sheet.getLastRow() >= 2) {
        var salesData = sheet
          .getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn())
          .getValues();
        var soldCount = {};
        salesData.forEach(function (srow) {
          var inv = String(srow[7]).trim(); // Column H: INV NO.
          var stype = String(srow[1]).trim(); // Column B: TRANSACTION TYPE
          if (stype === "RETURN") {
            soldCount[inv] = (soldCount[inv] || 0) - 1;
          } else if (stype === "REGULAR" || stype === "STAFF PURCHASE") {
            soldCount[inv] = (soldCount[inv] || 0) + 1;
          }
        });

        var alreadySold = invNos.filter(function (inv) {
          return (soldCount[inv] || 0) > 0;
        });
        if (alreadySold.length > 0) {
          return {
            success: false,
            message:
              "Items already sold: " +
              alreadySold.join(", ") +
              ". Please refresh inventory.",
          };
        }
      }

      // Map the rows with formula injection prevention (Task 9)
      const values = rows.map((r) => [
        r.date,
        sanitizeForSheet(r.type),
        r.orNo,
        sanitizeForSheet(r.siNo),
        sanitizeForSheet(r.soldBy),
        sanitizeForSheet(r.remarks),
        sanitizeForSheet(r.platform),
        sanitizeForSheet(r.invNo),
        sanitizeForSheet(r.saBag),
        r.tenderedSplit,
        sanitizeForSheet(r.payType),
        sanitizeForSheet(r.payMode),
        sanitizeForSheet(r.bank),
        sanitizeForSheet(r.network),
        sanitizeForSheet(r.accountedTo),
        r.discountSplit,
        r.creditSplit,
        r.voucherSplit,
        sanitizeForSheet(r.source),
        sanitizeForSheet(r.custName),
        sanitizeForSheet(r.custAddr),
        sanitizeForSheet(r.contact),
        sanitizeForSheet(r.sku),
        sanitizeForSheet(r.desc),
        sanitizeForSheet(r.color),
        sanitizeForSheet(r.size),
        sanitizeForSheet(r.gender),
      ]);

      // Write data atomically (Task 7)
      const startRow = sheet.getLastRow() + 1;
      var numRows = values.length;
      var numCols = values[0].length;
      sheet.getRange(startRow, 1, numRows, numCols).setValues(values);

      // Apply formatting with rollback on failure (Task 7)
      try {
        for (let i = 0; i < values.length; i++) {
          const tenderedValue = parseFloat(values[i][9]);
          const cell = sheet.getRange(startRow + i, 10);
          if (!isNaN(tenderedValue) && tenderedValue < 0) {
            cell.setFontColor("#FF0000");
          } else {
            cell.setFontColor("#000000");
          }
        }
      } catch (formatError) {
        // Roll back the written rows
        try {
          sheet.deleteRows(startRow, numRows);
        } catch (deleteError) {
          Logger.log(
            "CRITICAL: Failed to roll back rows " +
              startRow +
              "-" +
              (startRow + numRows - 1) +
              ": " +
              deleteError.message,
          );
        }
        return {
          success: false,
          message:
            "Transaction failed during formatting. No data was saved. Please try again.",
        };
      }

      return { success: true, receipt: receiptNo };
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    if (e.message === "AUTH_EXPIRED") throw e;
    return { success: false, message: e.toString() };
  }
}

function getRecentTransactions(token) {
  requireAuth(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Sales_Database");

  // Return empty if no data exists yet
  if (!sheet || sheet.getLastRow() < 2) return [];

  // Get all data (excluding header)
  const data = sheet
    .getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn())
    .getValues();

  // We need to reverse the array to process latest entries first
  // Limiting to last 100 rows for performance optimization
  const recentRows = data.reverse().slice(0, 100);

  const transactionMap = new Map();

  // Group rows by Receipt Number (Column Index 2)
  recentRows.forEach((row) => {
    const receiptNo = row[2];

    if (!receiptNo) return;

    if (!transactionMap.has(receiptNo)) {
      transactionMap.set(receiptNo, {
        receipt: receiptNo,
        date: formatDateCell(row[0]),
        si: row[3], // SI NO.
        soldBy: row[4], // SOLD BY
        itemCount: 0,
        total: 0,
      });
    }

    const txn = transactionMap.get(receiptNo);
    txn.itemCount += 1; // Count rows as items

    // Sum the Split Tendered Amount (Index 9)
    txn.total += Number(row[9] || 0);
  });

  // Convert map to array and take top 5
  return Array.from(transactionMap.values()).slice(0, 5);
}

function getDashboardTotals(token, searchQuery, activeFilters) {
  requireAuth(token);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Sales_Database");

  const result = {
    tendered: 0,
    voucher: 0,
    discount: 0,
    credit: 0,
    siCount: 0,
    receiptCount: 0,
  };

  if (!sheet || sheet.getLastRow() < 2) return result;

  const data = sheet
    .getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn())
    .getValues();

  // Determine if any filters are active
  var hasSearch = searchQuery && String(searchQuery).trim().length > 0;
  var hasColumnFilters = false;
  if (activeFilters && typeof activeFilters === "object") {
    for (var k in activeFilters) {
      if (activeFilters[k] && activeFilters[k].length > 0) {
        hasColumnFilters = true;
        break;
      }
    }
  }

  if (!hasSearch && !hasColumnFilters) {
    // Fast path: no filters, sum directly from rows
    const uniqueReceipts = new Set();
    const uniqueSIs = new Set();

    data.forEach((row) => {
      result.tendered += Number(row[9] || 0);
      result.discount += Number(row[15] || 0);
      result.credit += Number(row[16] || 0);
      result.voucher += Number(row[17] || 0);

      const receipt = row[2];
      const si = row[3];

      if (receipt && receipt !== "--") uniqueReceipts.add(receipt);
      if (si && si !== "--") uniqueSIs.add(si);
    });

    result.receiptCount = uniqueReceipts.size;
    result.siCount = uniqueSIs.size;
    return result;
  }

  // Filtered path: group into transactions, apply filters, then sum
  var historyMap = new Map();
  data.forEach(function (row) {
    var receiptNo = String(row[2] || "").replace(/^#/, "");
    if (!receiptNo) return;

    if (!historyMap.has(receiptNo)) {
      historyMap.set(receiptNo, {
        type: row[1],
        receipt: receiptNo,
        si: row[3],
        soldBy: row[4],
        remarks: row[5],
        platform: row[6],
        tendered: 0,
        payType: row[10],
        payMode: row[11],
        bank: row[12] || "--",
        network: row[13] || "--",
        accounted: row[14] || "--",
        discount: 0,
        credit: 0,
        voucher: 0,
        source: row[18] || "--",
        custName: row[19] || "--",
        contact: row[21] || "--",
        items: [],
      });
    } else if (
      row[1] === "REGULAR" &&
      historyMap.get(receiptNo).type !== "REGULAR"
    ) {
      var txn = historyMap.get(receiptNo);
      txn.type = row[1];
      txn.si = row[3];
      txn.soldBy = row[4];
      txn.platform = row[6];
      txn.payType = row[10];
      txn.payMode = row[11];
      txn.bank = row[12] || "--";
      txn.network = row[13] || "--";
      txn.accounted = row[14] || "--";
      txn.source = row[18] || "--";
      txn.custName = row[19] || "--";
      txn.contact = row[21] || "--";
    }

    var txn = historyMap.get(receiptNo);
    txn.items.push({ rowType: row[1] || "REGULAR" });
    txn.tendered += Number(row[9] || 0);
    txn.discount += Number(row[15] || 0);
    txn.credit += Number(row[16] || 0);
    txn.voucher += Number(row[17] || 0);
  });

  // Apply filters and sum matching transactions
  var q = hasSearch ? String(searchQuery).trim().toLowerCase() : "";
  var filters = activeFilters || {};

  historyMap.forEach(function (txn) {
    // Search query filter
    if (q) {
      var matches =
        String(txn.receipt || "")
          .toLowerCase()
          .indexOf(q) !== -1 ||
        String(txn.custName || "")
          .toLowerCase()
          .indexOf(q) !== -1 ||
        String(txn.soldBy || "")
          .toLowerCase()
          .indexOf(q) !== -1;
      if (!matches) return;
    }

    // Active column filters
    for (var filterKey in filters) {
      var filterValues = filters[filterKey];
      if (!filterValues || filterValues.length === 0) continue;

      var txnValue = txn[filterKey];
      var hasMatch = false;

      if (filterKey === "items") {
        var itemCount = (
          txn.items && txn.items.length ? txn.items.length : 0
        ).toString();
        hasMatch = filterValues.indexOf(itemCount) !== -1;
      } else if (filterKey === "type") {
        var itemTypes = [];
        (txn.items || []).forEach(function (i) {
          var t = i.rowType || "REGULAR";
          if (itemTypes.indexOf(t) === -1) itemTypes.push(t);
        });
        hasMatch = filterValues.some(function (fv) {
          return itemTypes.indexOf(fv) !== -1;
        });
      } else if (typeof txnValue === "object") {
        hasMatch = false;
      } else {
        var valStr = txnValue ? txnValue.toString() : "";
        hasMatch = filterValues.some(function (fv) {
          return (
            valStr
              .split(",")
              .map(function (v) {
                return v.trim();
              })
              .indexOf(fv) !== -1
          );
        });
      }

      if (!hasMatch) return;
    }

    // Passed all filters
    result.tendered += txn.tendered;
    result.discount += txn.discount;
    result.credit += txn.credit;
    result.voucher += txn.voucher;
    if (txn.receipt && txn.receipt !== "--") result.receiptCount++;
    if (txn.si && txn.si !== "--") result.siCount++;
  });

  return result;
}

function formatDateCell(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(
      val,
      Session.getScriptTimeZone(),
      "M/d/yyyy h:mm:ss a",
    );
  }
  return String(val);
}

function getFullTransactionHistory(token, limit, page, pageSize) {
  try {
    requireAuth(token);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Sales_Database");

    if (!sheet) return { success: true, data: [] };

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();

    if (lastRow < 2 || lastCol < 1) {
      return { success: true, data: [] };
    }

    // Task 10: Read only the last N rows when limit is specified
    var totalRows = lastRow - 1;
    var rowsToRead = totalRows;
    var startReadRow = 2;

    if (limit && limit > 0 && limit < totalRows) {
      rowsToRead = limit;
      startReadRow = lastRow - limit + 1;
    }

    const data = sheet
      .getRange(startReadRow, 1, rowsToRead, lastCol)
      .getValues();
    const rows = data.reverse();
    const historyMap = new Map();

    rows.forEach((row) => {
      const receiptNo = String(row[2] || "").replace(/^#/, "");
      if (!receiptNo) return;

      if (!historyMap.has(receiptNo)) {
        historyMap.set(receiptNo, {
          date: formatDateCell(row[0]),
          type: row[1],
          receipt: String(row[2] || "").replace(/^#/, ""),
          si: row[3],
          soldBy: row[4],
          remarks: row[5],
          platform: row[6],
          tendered: 0,
          payType: row[10],
          payMode: row[11],
          bank: row[12] || "--",
          network: row[13] || "--",
          accounted: row[14] || "--",
          discount: 0,
          credit: 0,
          voucher: 0,
          source: row[18] || "--",
          custName: row[19] || "--",
          custAddr: row[20] || "--",
          contact: row[21] || "--",
          items: [],
          events: [],
        });
      } else if (
        row[1] === "REGULAR" &&
        historyMap.get(receiptNo).type !== "REGULAR"
      ) {
        const txn = historyMap.get(receiptNo);
        txn.date = formatDateCell(row[0]);
        txn.type = row[1];
        txn.si = row[3];
        txn.soldBy = row[4];
        txn.remarks = row[5];
        txn.platform = row[6];
        txn.payType = row[10];
        txn.payMode = row[11];
        txn.bank = row[12] || "--";
        txn.network = row[13] || "--";
        txn.accounted = row[14] || "--";
        txn.source = row[18] || "--";
        txn.custName = row[19] || "--";
        txn.custAddr = row[20] || "--";
        txn.contact = row[21] || "--";
      }

      const txn = historyMap.get(receiptNo);

      txn.items.push({
        inv: row[7] || "--",
        sku: row[22] || "--",
        desc: row[23] || "--",
        color: row[24] || "--",
        size: row[25] || "--",
        gender: row[26] || "--",
        price:
          Number(row[9] || 0) + Number(row[16] || 0) + Number(row[17] || 0),
        rowType: row[1] || "REGULAR",
      });

      if (row[1] === "RETURN" || row[1] === "EXCHANGE") {
        txn.events.push({
          date: formatDateCell(row[0]),
          type: row[1],
          inv: row[7] || "--",
          desc: row[23] || "--",
          payType: row[10] || "--",
          payMode: row[11] || "--",
          remarks: row[5] || "--",
          amount: Number(row[9] || 0),
        });
      }

      txn.tendered += Number(row[9] || 0);
      txn.discount += Number(row[15] || 0);
      txn.credit += Number(row[16] || 0);
      txn.voucher += Number(row[17] || 0);
    });

    const allTransactions = Array.from(historyMap.values());

    // Task 11: Pagination support
    if (
      page !== undefined &&
      page !== null &&
      pageSize !== undefined &&
      pageSize !== null &&
      pageSize > 0
    ) {
      var start = (page - 1) * pageSize;
      var batch = allTransactions.slice(start, start + pageSize);
      return {
        success: true,
        data: batch,
        total: allTransactions.length,
        page: page,
        pageSize: pageSize,
        hasMore: start + pageSize < allTransactions.length,
      };
    }

    Logger.log(
      "getFullTransactionHistory: Returning " +
        allTransactions.length +
        " transactions",
    );
    return { success: true, data: allTransactions };
  } catch (error) {
    if (error.message === "AUTH_EXPIRED") throw error;
    Logger.log("Error in getFullTransactionHistory: " + error.message);
    return { success: false, message: error.message, data: [] };
  }
}

/**
 * Server-side search for transactions by receipt number (or partial).
 * Returns the same transaction shape as getFullTransactionHistory,
 * but only for receipts that contain the query string.
 */
function searchTransactionsByReceipt(token, query) {
  try {
    requireAuth(token);
    const q = String(query || "").trim();
    if (!q) {
      return { success: true, data: [] };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Sales_Database");

    if (!sheet) {
      return { success: true, data: [] };
    }

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) {
      return { success: true, data: [] };
    }

    const data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const rows = data.reverse();
    const historyMap = new Map();

    rows.forEach((row) => {
      const receiptNoRaw = String(row[2] || "").replace(/^#/, "");
      if (!receiptNoRaw) return;
      if (receiptNoRaw.indexOf(q) === -1) return;

      if (!historyMap.has(receiptNoRaw)) {
        historyMap.set(receiptNoRaw, {
          date: formatDateCell(row[0]),
          type: row[1],
          receipt: receiptNoRaw,
          si: row[3],
          soldBy: row[4],
          remarks: row[5],
          platform: row[6],
          tendered: 0,
          payType: row[10],
          payMode: row[11],
          bank: row[12] || "--",
          network: row[13] || "--",
          accounted: row[14] || "--",
          discount: 0,
          credit: 0,
          voucher: 0,
          source: row[18] || "--",
          custName: row[19] || "--",
          custAddr: row[20] || "--",
          contact: row[21] || "--",
          items: [],
          events: [],
        });
      } else if (
        row[1] === "REGULAR" &&
        historyMap.get(receiptNoRaw).type !== "REGULAR"
      ) {
        const txn = historyMap.get(receiptNoRaw);
        txn.date = formatDateCell(row[0]);
        txn.type = row[1];
        txn.si = row[3];
        txn.soldBy = row[4];
        txn.remarks = row[5];
        txn.platform = row[6];
        txn.payType = row[10];
        txn.payMode = row[11];
        txn.bank = row[12] || "--";
        txn.network = row[13] || "--";
        txn.accounted = row[14] || "--";
        txn.source = row[18] || "--";
        txn.custName = row[19] || "--";
        txn.custAddr = row[20] || "--";
        txn.contact = row[21] || "--";
      }

      const txn = historyMap.get(receiptNoRaw);

      txn.items.push({
        inv: row[7] || "--",
        sku: row[22] || "--",
        desc: row[23] || "--",
        color: row[24] || "--",
        size: row[25] || "--",
        gender: row[26] || "--",
        price:
          Number(row[9] || 0) + Number(row[16] || 0) + Number(row[17] || 0),
        rowType: row[1] || "REGULAR",
      });

      if (row[1] === "RETURN" || row[1] === "EXCHANGE") {
        txn.events.push({
          date: formatDateCell(row[0]),
          type: row[1],
          inv: row[7] || "--",
          desc: row[23] || "--",
          payType: row[10] || "--",
          payMode: row[11] || "--",
          remarks: row[5] || "--",
          amount: Number(row[9] || 0),
        });
      }

      txn.tendered += Number(row[9] || 0);
      txn.discount += Number(row[15] || 0);
      txn.credit += Number(row[16] || 0);
      txn.voucher += Number(row[17] || 0);
    });

    const result = Array.from(historyMap.values());
    return { success: true, data: result };
  } catch (error) {
    if (error.message === "AUTH_EXPIRED") throw error;
    Logger.log("Error in searchTransactionsByReceipt: " + error.message);
    return { success: false, message: error.message, data: [] };
  }
}

function getTransactionBatch(token, startIndex) {
  try {
    requireAuth(token);
    startIndex = startIndex || 0;
    const BATCH_SIZE = 30;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Sales_Database");

    if (!sheet || sheet.getLastRow() < 2) return { data: [], hasMore: false };

    const data = sheet
      .getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn())
      .getValues();
    const rows = data.reverse();
    const historyMap = new Map();

    rows.forEach((row) => {
      const receiptNo = String(row[2] || "").replace(/^#/, "");
      if (!receiptNo) return;

      if (!historyMap.has(receiptNo)) {
        historyMap.set(receiptNo, {
          date: formatDateCell(row[0]),
          type: row[1],
          receipt: row[2],
          si: row[3],
          soldBy: row[4],
          remarks: row[5],
          platform: row[6],
          tendered: 0,
          payType: row[10],
          payMode: row[11],
          bank: row[12] || "--",
          network: row[13] || "--",
          accounted: row[14] || "--",
          discount: 0,
          credit: 0,
          voucher: 0,
          source: row[18] || "--",
          custName: row[19] || "--",
          custAddr: row[20] || "--",
          contact: row[21] || "--",
          items: [],
          events: [],
        });
      } else if (
        row[1] === "REGULAR" &&
        historyMap.get(receiptNo).type !== "REGULAR"
      ) {
        const txn = historyMap.get(receiptNo);
        txn.date = formatDateCell(row[0]);
        txn.type = row[1];
        txn.si = row[3];
        txn.soldBy = row[4];
        txn.remarks = row[5];
        txn.platform = row[6];
        txn.payType = row[10];
        txn.payMode = row[11];
        txn.bank = row[12] || "--";
        txn.network = row[13] || "--";
        txn.accounted = row[14] || "--";
        txn.source = row[18] || "--";
        txn.custName = row[19] || "--";
        txn.custAddr = row[20] || "--";
        txn.contact = row[21] || "--";
      }

      const txn = historyMap.get(receiptNo);

      txn.items.push({
        inv: row[7] || "--",
        sku: row[22] || "--",
        desc: row[23] || "--",
        color: row[24] || "--",
        size: row[25] || "--",
        gender: row[26] || "--",
        price:
          Number(row[9] || 0) + Number(row[16] || 0) + Number(row[17] || 0),
        rowType: row[1] || "REGULAR",
      });

      if (row[1] === "RETURN" || row[1] === "EXCHANGE") {
        txn.events.push({
          date: formatDateCell(row[0]),
          type: row[1],
          inv: row[7] || "--",
          desc: row[23] || "--",
          payType: row[10] || "--",
          payMode: row[11] || "--",
          remarks: row[5] || "--",
          amount: Number(row[9] || 0),
        });
      }

      txn.tendered += Number(row[9] || 0);
      txn.discount += Number(row[15] || 0);
      txn.credit += Number(row[16] || 0);
      txn.voucher += Number(row[17] || 0);
    });

    const allTransactions = Array.from(historyMap.values());
    const batch = allTransactions.slice(startIndex, startIndex + BATCH_SIZE);

    return {
      data: batch,
      hasMore: startIndex + BATCH_SIZE < allTransactions.length,
    };
  } catch (error) {
    if (error.message === "AUTH_EXPIRED") throw error;
    Logger.log("Error in getTransactionBatch: " + error.toString());
    return { data: [], hasMore: false, error: error.toString() };
  }
}

function getNextReceiptNumber(token) {
  requireAuth(token);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    throw new Error("System busy. Please try again.");
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Sales_Database");

    if (!sheet) return "000001";

    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return "000001";

    // Get all values from Column C (Receipt NO.)
    const data = sheet.getRange(2, 3, lastRow - 1, 1).getValues();

    let maxNum = 0;
    data.forEach((row) => {
      const val = String(row[0]).replace(/[^0-9]/g, ""); // Remove "#" or text
      const num = parseInt(val);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    });

    const nextNum = maxNum + 1;
    return nextNum.toString().padStart(6, "0");
  } finally {
    lock.releaseLock();
  }
}
