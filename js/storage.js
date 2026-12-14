const DB_KEY = "supermart-erp-db-v1";
let activeDBKey = DB_KEY;
const DB_ARRAYS = ["products", "stockMoves", "invoices", "quotations", "creditNotes", "customers", "expenses"];
const PRODUCT_LOCATIONS = ["Store", "Warehouse"];
const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "AED", "CAD", "AUD", "JPY", "CNY", "INR", "LBP", "SYP"];
function validReceiptAttachment(value) {
  if (typeof value !== "string" || value.length > 1398140) return false;
  const match = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const encoded = match[1];
  if (encoded.length % 4 !== 0) return false;
  const bytes = encoded.length / 4 * 3 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  return bytes > 0 && bytes <= 1024 * 1024;
}
let overviewMonthFilter = "";
const now = () => new Date().toISOString().slice(0, 10);
const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
function nextDocumentNumber(prefix, records) {
  const used = new Set(records.map((record) => record.number.trim().toLowerCase()));
  let sequence = 1001;
  while (used.has(`${prefix}-${sequence}`.toLowerCase())) sequence += 1;
  return `${prefix}-${sequence}`;
}

function sampleDB() {
  return {
    products: [
      { id: "P-SAMPLE-001", sku: "SKU-001", name: "Rice 5kg", category: "Groceries", cost: 18, price: 24, stock: 42, reorder: 10 },
      { id: "P-SAMPLE-002", sku: "SKU-002", name: "Cooking Oil 2L", category: "Groceries", cost: 7.5, price: 11, stock: 8, reorder: 12 },
      { id: "P-SAMPLE-003", sku: "SKU-003", name: "Soft Drinks 1.5L", category: "Beverages", cost: 1.2, price: 2.5, stock: 75, reorder: 20 }
    ],
    stockMoves: [],
    invoices: [
      { id: uid("INV"), number: "INV-1001", customer: "Green Market", date: now(), status: "Paid", items: [{ name: "Rice 5kg", qty: 4, price: 24 }], total: 96 }
    ],
    receipts: [],
    quotations: [],
    creditNotes: [],
    customers: [
      { id: uid("C"), name: "Green Market", email: "orders@greenmarket.example", phone: "555-0101" },
      { id: uid("C"), name: "City Corner", email: "hello@citycorner.example", phone: "555-0102" }
    ],
    expenses: [],
    transactions: [],
    dailyReports: [],
    annualArchives: [],
    nextCustomerIdNumber: 1001
  };
}

function emptyDB() {
  return {
    products: [], stockMoves: [], invoices: [], receipts: [], quotations: [], creditNotes: [],
    customers: [], expenses: [], transactions: [], dailyReports: [], annualArchives: [],
    nextCustomerIdNumber: 1001
  };
}

function staffDBKey(id) {
  if (!/^(?:staff|warehouse):[a-f0-9]{32}$/.test(id)) throw new Error("Invalid staff database identifier.");
  return `${DB_KEY}:${id}`;
}

function createStaffDatabase(id) {
  const key = staffDBKey(id);
  if (localStorage.getItem(key) !== null) throw new Error("Staff database already exists.");
  localStorage.setItem(key, JSON.stringify(validateDB(emptyDB())));
  return key;
}

function switchAccountDatabase(account) {
  const key = account.isolatedData ? staffDBKey(account.profileId || account.id) : DB_KEY;
  const saved = localStorage.getItem(key);
  if (account.isolatedData && saved === null) throw new Error("Staff database is missing.");
  const data = saved === null ? validateDB(sampleDB()) : validateDB(JSON.parse(saved));
  activeDBKey = key;
  DB = data;
  overviewMonthFilter = "";
}

let DB = loadDB();
function loadDB() {
  try {
    const saved = localStorage.getItem(DB_KEY);
    return saved ? validateDB(JSON.parse(saved)) : validateDB(sampleDB());
  } catch (error) {
    console.error("Could not load saved ERP data; using sample data.", error);
    if (typeof document !== "undefined" && document.getElementById("toast")) {
      toast("Saved data could not be loaded. Sample data is shown; the saved copy was not changed.", "error");
    }
    return sampleDB();
  }
}
function validateDB(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Backup must contain a database object.");
  }
  for (const key of DB_ARRAYS) {
    if (!Array.isArray(value[key])) throw new Error(`Backup field "${key}" must be an array.`);
  }
  const text = (entry, field, required = true) => {
    if (entry[field] == null && !required) return "";
    if (typeof entry[field] !== "string" || (required && !entry[field].trim())) {
      throw new Error(`Invalid "${field}" value in ${entry.id || "backup record"}.`);
    }
    return entry[field];
  };
  const number = (entry, field, { required = true, minimum = 0, integer = false } = {}) => {
    const result = entry[field];
    if (result == null && !required) return 0;
    if (typeof result !== "number" || !Number.isFinite(result) || result < minimum ||
        (integer && !Number.isSafeInteger(result))) {
      throw new Error(`Invalid "${field}" value in ${entry.id || "backup record"}.`);
    }
    return result;
  };
  const records = (key, validate) => value[key].map((record) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new Error(`Invalid record in "${key}".`);
    }
    return validate(record);
  });
  if (value.transactions != null && !Array.isArray(value.transactions)) {
    throw new Error('Backup field "transactions" must be an array.');
  }
  if (value.receipts !== undefined && !Array.isArray(value.receipts)) {
    throw new Error('Backup field "receipts" must be an array.');
  }
  if (value.annualArchives !== undefined && !Array.isArray(value.annualArchives)) {
    throw new Error('Backup field "annualArchives" must be an array.');
  }
  if (value.dailyReports !== undefined && !Array.isArray(value.dailyReports)) {
    throw new Error('Backup field "dailyReports" must be an array.');
  }
  const TRANSACTION_TYPES = ["Return Sale", "Purchase", "Purchase Credit", "Return Purchase"];
  const normalized = {
    products: records("products", (p) => {
      const location = p.location === undefined ? "" : p.location;
      if (location !== "" && !PRODUCT_LOCATIONS.includes(location)) {
        throw new Error(`Invalid product location in ${p.id || "backup"}.`);
      }
      const stock = number(p, "stock", { integer: true });
      let stockByLocation;
      if (p.stockByLocation == null) {
        stockByLocation = { Store: 0, Warehouse: 0 };
        stockByLocation[location === "Warehouse" ? "Warehouse" : "Store"] = stock;
      } else {
        if (typeof p.stockByLocation !== "object" || Array.isArray(p.stockByLocation)) {
          throw new Error(`Invalid stock by location in ${p.id || "backup"}.`);
        }
        stockByLocation = Object.fromEntries(PRODUCT_LOCATIONS.map((place) => [
          place, number(p.stockByLocation, place, { required: false, integer: true })
        ]));
        if (Object.keys(p.stockByLocation).some((place) => !PRODUCT_LOCATIONS.includes(place))) {
          throw new Error(`Invalid stock location in ${p.id || "backup"}.`);
        }
        if (!Number.isSafeInteger(stockByLocation.Store + stockByLocation.Warehouse) ||
            stockByLocation.Store + stockByLocation.Warehouse !== stock) {
          throw new Error(`Stock total does not match location counts in ${p.id || "backup"}.`);
        }
      }
      return {
        id: text(p, "id"), sku: text(p, "sku", false), name: text(p, "name"), category: text(p, "category", false),
        location, cost: number(p, "cost"), price: number(p, "price"),
        stock, stockByLocation, reorder: p.reorder == null ? null : number(p, "reorder", { integer: true }),
        customerId: text(p, "customerId", false), supplier: text(p, "supplier", false)
      };
    }),
    stockMoves: records("stockMoves", (m) => {
      if (m.items !== undefined) {
        const type = text(m, "type");
        if (!["Stock in", "Stock out", "Transfer"].includes(type) || !Array.isArray(m.items) || !m.items.length) {
          throw new Error(`Invalid stock movement in ${m.id || "backup"}.`);
        }
        const movement = { id: text(m, "id"), date: text(m, "date"), type };
        if (type === "Transfer") {
          movement.fromLocation = text(m, "fromLocation");
          movement.toLocation = text(m, "toLocation");
          if (!PRODUCT_LOCATIONS.includes(movement.fromLocation) ||
              !PRODUCT_LOCATIONS.includes(movement.toLocation) || movement.fromLocation === movement.toLocation) {
            throw new Error(`Invalid stock transfer in ${m.id || "backup"}.`);
          }
        } else {
          movement.location = text(m, "location");
          if (!PRODUCT_LOCATIONS.includes(movement.location)) throw new Error(`Invalid movement location in ${m.id || "backup"}.`);
        }
        const ids = new Set();
        movement.items = m.items.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid stock movement item.");
          const productId = text(item, "productId");
          const qty = number(item, "qty", { minimum: -Number.MAX_VALUE, integer: true });
          if (ids.has(productId) || (type === "Stock out" ? qty >= 0 : qty <= 0)) {
            throw new Error("Invalid stock movement item.");
          }
          ids.add(productId);
          return { productId, product: text(item, "product"), qty };
        });
        return movement;
      }
      const movement = {
        id: text(m, "id"), date: text(m, "date"), product: text(m, "product"),
        type: text(m, "type"), qty: number(m, "qty", { minimum: -Number.MAX_VALUE, integer: true })
      };
      if (m.productId != null) movement.productId = text(m, "productId");
      if (m.type === "Transfer" && m.fromLocation == null && m.toLocation == null) {
        throw new Error(`Invalid stock transfer in ${m.id || "backup"}.`);
      }
      if (m.location != null) {
        movement.location = text(m, "location");
        if (!PRODUCT_LOCATIONS.includes(movement.location)) throw new Error(`Invalid movement location in ${m.id || "backup"}.`);
      }
      if (m.fromLocation != null || m.toLocation != null) {
        movement.fromLocation = text(m, "fromLocation");
        movement.toLocation = text(m, "toLocation");
        if (m.type !== "Transfer" || !PRODUCT_LOCATIONS.includes(movement.fromLocation) ||
            !PRODUCT_LOCATIONS.includes(movement.toLocation) || movement.fromLocation === movement.toLocation ||
            movement.qty < 1) throw new Error(`Invalid stock transfer in ${m.id || "backup"}.`);
      }
      return movement;
    }),
    invoices: records("invoices", (i) => {
      if (!Array.isArray(i.items)) throw new Error(`Invoice ${i.id || ""} must have an items array.`);
      if (!["Draft", "Sent", "Paid"].includes(i.status)) throw new Error(`Invalid invoice status in ${i.id || "backup"}.`);
      if (i.currency != null && !SUPPORTED_CURRENCIES.includes(i.currency)) throw new Error(`Unsupported invoice currency in ${i.id || "backup"}.`);
      if (i.priceType != null && i.priceType !== "Standard") throw new Error(`Unsupported invoice price type in ${i.id || "backup"}.`);
      if (i.taxRate > 100 || i.discountRate > 100) throw new Error(`Invalid invoice rate in ${i.id || "backup"}.`);
      return {
        id: text(i, "id"), number: text(i, "number"), customer: text(i, "customer"), date: text(i, "date"),
        customerEmail: text(i, "customerEmail", false), customerPhone: text(i, "customerPhone", false),
        currency: i.currency == null ? "USD" : text(i, "currency"),
        dueDate: text(i, "dueDate", false), priceType: i.priceType == null ? "Standard" : text(i, "priceType"),
        taxRate: number(i, "taxRate", { required: false }), discountRate: number(i, "discountRate", { required: false }),
        taxAmount: number(i, "taxAmount", { required: false }),
        status: i.status, total: number(i, "total"),
        items: i.items.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new Error(`Invalid line item in invoice ${i.id || ""}.`);
          }
          const result = {
            productId: text(item, "productId", false), name: text(item, "name"),
            qty: number(item, "qty", { minimum: Number.MIN_VALUE, integer: true }),
            price: number(item, "price"), cost: item.cost == null ? null : number(item, "cost")
          };
          if (item.location != null) {
            result.location = text(item, "location");
            if (!PRODUCT_LOCATIONS.includes(result.location)) throw new Error("Invalid invoice item location.");
          }
          return result;
        })
      };
    }),
    receipts: value.receipts === undefined ? [] : records("receipts", (r) => {
      const date = text(r, "date");
      const parsedDate = new Date(`${date}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) ||
          parsedDate.toISOString().slice(0, 10) !== date) {
        throw new Error(`Invalid receipt date in ${r.id || "backup"}.`);
      }
      const isSaleOrReturn = r.kind === "sale" || r.kind === "return";
      const methods = isSaleOrReturn ? ["Cash", "Visa", "Crypto", "Credit"] :
        ["invoicePayment", "manualPayment"].includes(r.kind) ? ["Cash", "Card", "Crypto", "Check", "Bank transfer", "Other"] :
        ["Cash", "Card", "Bank transfer", "Other"];
      if (!methods.includes(r.paymentMethod)) {
        throw new Error(`Invalid receipt payment method in ${r.id || "backup"}.`);
      }
      const amount = number(r, "amount", { minimum: 0.01 });
      if (!Number.isSafeInteger(Math.round(amount * 100)) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) {
        throw new Error(`Invalid receipt amount in ${r.id || "backup"}.`);
      }
      const receipt = {
        id: text(r, "id"), number: text(r, "number"), date, customer: text(r, "customer", !isSaleOrReturn || r.paymentMethod === "Credit"),
        amount, paymentMethod: r.paymentMethod, signature: text(r, "signature", !isSaleOrReturn)
      };
      if (isSaleOrReturn) {
        const timestamp = text(r, "timestamp");
        const parsed = new Date(timestamp);
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== timestamp || timestamp.slice(0, 10) !== date) {
          throw new Error(`Invalid receipt timestamp in ${r.id || "backup"}.`);
        }
        if (!Array.isArray(r.items) || !r.items.length) throw new Error(`Receipt ${r.id || ""} must have items.`);
        const items = r.items.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid receipt item.");
          const price = number(item, "price");
          if (!Number.isSafeInteger(Math.round(price * 100)) || Math.abs(price * 100 - Math.round(price * 100)) > 1e-7) throw new Error("Invalid receipt item price.");
          const result = { productId: text(item, "productId"), name: text(item, "name"), qty: number(item, "qty", { minimum: 1, integer: true }), price, cost: number(item, "cost") };
          if (item.location != null) {
            result.location = text(item, "location");
            if (!PRODUCT_LOCATIONS.includes(result.location)) throw new Error("Invalid receipt item location.");
          }
          return result;
        });
        const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
        if (!Number.isSafeInteger(cents) || cents !== Math.round(amount * 100)) throw new Error("Receipt total does not match its items.");
        Object.assign(receipt, { kind: r.kind, customerId: text(r, "customerId", r.paymentMethod === "Credit"), timestamp, items });
        const invoiceNumber = text(r, "invoiceNumber", false), referenceNumber = text(r, "referenceNumber", false), cardLast4 = text(r, "cardLast4", false),
          cryptoAddress = text(r, "cryptoAddress", false);
        if (invoiceNumber.length > 100 || referenceNumber.length > 100 || (cardLast4 && (r.paymentMethod !== "Visa" || !/^[0-9]{4}$/.test(cardLast4))) ||
            cryptoAddress.length > 200 || (cryptoAddress && r.paymentMethod !== "Crypto")) {
          throw new Error(`Invalid receipt payment details in ${r.id || "backup"}.`);
        }
        Object.assign(receipt, { invoiceNumber, cardLast4, cryptoAddress });
        if (r.referenceNumber != null) receipt.referenceNumber = referenceNumber;
      } else if (r.kind === "invoicePayment" || r.kind === "manualPayment") {
        if (r.kind === "invoicePayment") {
          const invoiceTotal = number(r, "invoiceTotal");
          const amountPayable = number(r, "amountPayable", { minimum: 0.01 });
          const balanceDue = number(r, "balanceDue");
          for (const value of [invoiceTotal, amountPayable, balanceDue]) {
            if (!Number.isSafeInteger(Math.round(value * 100)) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) {
              throw new Error("Invalid invoice payment amount.");
            }
          }
          if (Math.round(amountPayable * 100) > Math.round(invoiceTotal * 100) ||
              Math.round(amountPayable * 100) - Math.round(amount * 100) !== Math.round(balanceDue * 100)) {
            throw new Error("Invoice payment balance does not match.");
          }
          Object.assign(receipt, { invoiceId: text(r, "invoiceId"), invoiceDate: text(r, "invoiceDate"), invoiceTotal,
            amountPayable, balanceDue });
        }
        const invoiceNumber = text(r, "invoiceNumber");
        if (r.kind === "manualPayment" && invoiceNumber.length > 100) throw new Error("Invalid invoice payment number.");
        Object.assign(receipt, { kind: r.kind, invoiceNumber, bankName: text(r, "bankName", false),
          bankAccount: text(r, "bankAccount", false), bankReference: text(r, "bankReference", false) });
        for (const [field, limit] of [["customerId", Infinity], ["checkReference", 100], ["checkNumber", 100],
          ["cryptoAddress", 200], ["cryptoNetwork", 100], ["cardLast4", 4], ["notes", 2000],
          ["customerEmail", Infinity], ["customerPhone", Infinity]]) {
          if (r[field] != null) {
            receipt[field] = text(r, field, false);
            if (receipt[field].length > limit) throw new Error(`Invalid "${field}" in invoice payment.`);
          }
        }
        if (receipt.cardLast4 && (r.paymentMethod !== "Card" || !/^[0-9]{4}$/.test(receipt.cardLast4))) {
          throw new Error("Invalid invoice payment card details.");
        }
        if (receipt.checkReference && r.paymentMethod !== "Bank transfer") {
          throw new Error("Invalid invoice payment check details.");
        }
        if ((r.paymentMethod === "Crypto" && !receipt.cryptoAddress?.trim()) ||
            (receipt.cryptoAddress && r.paymentMethod !== "Crypto")) {
          throw new Error("Invalid invoice payment wallet ID.");
        }
        if (receipt.cryptoNetwork && (r.paymentMethod !== "Crypto" || !receipt.cryptoNetwork.trim())) {
          throw new Error("Invalid invoice payment crypto network.");
        }
        if (r.attachment != null && r.attachment !== "") {
          if (!["Check", "Bank transfer"].includes(r.paymentMethod) || !validReceiptAttachment(r.attachment)) {
            throw new Error("Invalid invoice payment attachment.");
          }
          receipt.attachment = r.attachment;
        }
        if ((r.paymentMethod === "Check" && (!receipt.bankName.trim() || !receipt.checkNumber?.trim())) ||
            (receipt.checkNumber && r.paymentMethod !== "Check")) {
          throw new Error("Invalid invoice payment check number or bank name.");
        }
        if (r.currency != null) {
          if (!SUPPORTED_CURRENCIES.includes(r.currency)) throw new Error("Unsupported invoice payment currency.");
          receipt.currency = r.currency;
        }
        if (r.invoiceTaxAmount != null) {
          receipt.invoiceTaxAmount = number(r, "invoiceTaxAmount");
          if (!Number.isSafeInteger(Math.round(receipt.invoiceTaxAmount * 100)) ||
              Math.abs(receipt.invoiceTaxAmount * 100 - Math.round(receipt.invoiceTaxAmount * 100)) > 1e-7) {
            throw new Error("Invalid invoice tax amount.");
          }
        }
      } else if (r.kind !== undefined) {
        throw new Error("Invalid receipt kind.");
      }
      return receipt;
    }),
    quotations: records("quotations", (q) => ({
      id: text(q, "id"), number: text(q, "number"), customer: text(q, "customer"),
      date: text(q, "date", false), expiry: text(q, "expiry", false), status: text(q, "status", false),
      total: number(q, "total"), notes: text(q, "notes", false)
    })),
    creditNotes: records("creditNotes", (c) => {
      const note = {
        id: text(c, "id"), number: text(c, "number"), customer: text(c, "customer"),
        date: text(c, "date"), amount: number(c, "amount"), reason: text(c, "reason", false)
      };
      if (c.status != null) {
        if (c.status !== "Draft") throw new Error("Invalid credit note status.");
        if (!Array.isArray(c.items)) throw new Error("Draft credit note must have items.");
        note.status = c.status;
      }
      if (c.currency != null) {
        if (!SUPPORTED_CURRENCIES.includes(c.currency)) throw new Error(`Unsupported credit note currency in ${c.id || "backup"}.`);
        note.currency = c.currency;
      }
      if (c.items !== undefined) {
        if (!Array.isArray(c.items) || !c.items.length) throw new Error("Credit note must have items.");
        const invoiceId = text(c, "invoiceId", false);
        const discountRate = number(c, "discountRate");
        const taxRate = number(c, "taxRate");
        if (discountRate > 100 || taxRate > 100) throw new Error("Invalid credit note rates.");
        const items = c.items.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid credit note item.");
          const price = number(item, "price");
          if (!Number.isSafeInteger(Math.round(price * 100)) || Math.abs(price * 100 - Math.round(price * 100)) > 1e-7) throw new Error("Invalid credit note item price.");
          const result = { productId: text(item, "productId", false), name: text(item, "name"),
            qty: number(item, "qty", { minimum: 1, integer: true }), price };
          if (invoiceId) result.invoiceLine = number(item, "invoiceLine", { integer: true });
          return result;
        });
        if (!Number.isSafeInteger(Math.round(note.amount * 100)) || Math.abs(note.amount * 100 - Math.round(note.amount * 100)) > 1e-7 || note.amount <= 0) throw new Error("Invalid credit note amount.");
        Object.assign(note, { invoiceId, discountRate, taxRate, items });
      } else if (c.invoiceId) {
        throw new Error("Linked credit note must have items.");
      }
      return note;
    }),
    customers: records("customers", (c) => {
      const customerType = c.customerType == null ? "" : c.customerType;
      if (!["", "Wholesale", "Retail"].includes(customerType)) throw new Error(`Invalid customer type in ${c.id || "backup"}.`);
      if (c.allowCredit != null && typeof c.allowCredit !== "boolean") throw new Error(`Invalid allow credit value in ${c.id || "backup"}.`);
      const creditLimit = c.creditLimit == null ? null : number(c, "creditLimit");
      if (creditLimit !== null && (!Number.isSafeInteger(Math.round(creditLimit * 100)) ||
          Math.abs(creditLimit * 100 - Math.round(creditLimit * 100)) > 1e-7)) throw new Error(`Invalid credit limit in ${c.id || "backup"}.`);
      const commercialBroadcast = text(c, "commercialBroadcast", false);
      const financialNumber = text(c, "financialNumber", false);
      if (commercialBroadcast.length > 200 || financialNumber.length > 200) throw new Error(`Invalid customer business details in ${c.id || "backup"}.`);
      return {
        id: text(c, "id"), name: text(c, "name"), email: text(c, "email", false), location: text(c, "location", false),
        phone: text(c, "phone", false), balance: number(c, "balance", { required: false }),
        customerType, creditLimit, commercialBroadcast, financialNumber,
        allowCredit: c.allowCredit == null ? null : c.allowCredit
      };
    }),
    transactions: (value.transactions || []).map((t) => {
      if (!t || typeof t !== "object" || Array.isArray(t)) throw new Error('Invalid record in "transactions".');
      if (!TRANSACTION_TYPES.includes(t.type)) throw new Error(`Invalid transaction type in ${t.id || "backup"}.`);
      const transaction = {
        id: text(t, "id"), date: text(t, "date"), type: t.type, amount: number(t, "amount"),
        note: text(t, "note", false), productId: text(t, "productId", false),
        quantity: t.quantity == null ? null : number(t, "quantity", { integer: true, minimum: 1 })
      };
      if (t.location != null) {
        transaction.location = text(t, "location");
        if (!PRODUCT_LOCATIONS.includes(transaction.location)) throw new Error("Invalid purchase location.");
      }
      if (t.items !== undefined) {
        if (t.type !== "Purchase" || !Array.isArray(t.items) || !t.items.length) {
          throw new Error(`Invalid purchase items in ${t.id || "backup"}.`);
        }
        transaction.invoiceNumber = text(t, "invoiceNumber");
        transaction.vendor = text(t, "vendor", false);
        if (transaction.vendor.length > 200) throw new Error("Invalid purchase vendor.");
        let totalCents = 0;
        transaction.items = t.items.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid purchase item.");
          const quantity = number(item, "quantity", { integer: true, minimum: 1 });
          const packSize = number(item, "packSize", { integer: true, minimum: 1 });
          const unitPrice = number(item, "unitPrice", { minimum: 0.01 });
          const priceCents = Math.round(unitPrice * 100);
          const lineCents = quantity * priceCents;
          if (!Number.isSafeInteger(quantity * packSize) || !Number.isSafeInteger(priceCents) ||
              Math.abs(unitPrice * 100 - priceCents) > 1e-7 || !Number.isSafeInteger(lineCents) ||
              !Number.isSafeInteger(totalCents + lineCents)) throw new Error("Invalid purchase item amount.");
          totalCents += lineCents;
          const result = { productId: text(item, "productId"), name: text(item, "name"), quantity, packSize, unitPrice };
          if (item.location != null) {
            result.location = text(item, "location");
            if (!PRODUCT_LOCATIONS.includes(result.location)) throw new Error("Invalid purchase item location.");
          }
          return result;
        });
        if (Math.abs(transaction.amount * 100 - totalCents) > 1e-7) throw new Error("Purchase total does not match its items.");
      }
      return transaction;
    }),
    expenses: records("expenses", (e) => ({
      id: text(e, "id"), description: text(e, "description"), date: text(e, "date"),
      category: text(e, "category"), amount: number(e, "amount")
    })),
    dailyReports: (value.dailyReports || []).map((report) => {
      if (!report || typeof report !== "object" || Array.isArray(report) ||
          typeof report.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(report.date) ||
          !Number.isFinite(Date.parse(report.date)) ||
          new Date(report.date).toISOString().slice(0, 10) !== report.date ||
          typeof report.savedAt !== "string" || !Number.isFinite(Date.parse(report.savedAt)) ||
          !Array.isArray(report.categories) || !report.categories.length) {
        throw new Error("Invalid daily report.");
      }
      const categories = report.categories.map((category) => {
        if (!category || typeof category !== "object" || Array.isArray(category) ||
            typeof category.key !== "string" || !category.key.trim() ||
            ![-1, 0, 1].includes(category.cash)) throw new Error("Invalid daily report category.");
        return { key: category.key, cash: category.cash,
          count: number(category, "count", { integer: true }), total: number(category, "total") };
      });
      if (new Set(categories.map((category) => category.key)).size !== categories.length) {
        throw new Error("Duplicate daily report category.");
      }
      const expectedCash = number(report, "expectedCash", { minimum: -Infinity });
      const calculated = categories.reduce((total, category) => total + category.cash * category.total, 0);
      if (Math.abs(expectedCash - calculated) > 1e-7 * Math.max(1, Math.abs(calculated))) {
        throw new Error("Daily report cash total does not match its categories.");
      }
      const countedCash = report.countedCash === null ? null : number(report, "countedCash");
      return { date: report.date, savedAt: report.savedAt, categories, expectedCash, countedCash };
    }),
    annualArchives: (value.annualArchives || []).map((archive) => {
      if (!archive || typeof archive !== "object" || Array.isArray(archive) ||
          !Number.isInteger(archive.year) || archive.year < 1 || archive.year > 9999 ||
          typeof archive.archivedAt !== "string" || !Number.isFinite(Date.parse(archive.archivedAt)) ||
          !Array.isArray(archive.months) || archive.months.length !== 12) {
        throw new Error("Invalid annual archive.");
      }
      return {
        year: archive.year, archivedAt: archive.archivedAt,
        months: archive.months.map((month, index) => {
          if (!month || typeof month !== "object" || Array.isArray(month) ||
              !Number.isFinite(month.sales) || !Number.isFinite(month.profit)) {
            throw new Error("Invalid annual archive month.");
          }
          const result = { sales: month.sales, profit: month.profit };
          if (month.days !== undefined) {
            if (!Array.isArray(month.days) || month.days.length !== daysInMonth(archive.year, index) ||
                month.days.some((day) => !day || typeof day !== "object" || Array.isArray(day) ||
                  !Number.isFinite(day.sales) || !Number.isFinite(day.profit))) {
              throw new Error("Invalid annual archive days.");
            }
            result.days = month.days.map((day) => ({ sales: day.sales, profit: day.profit }));
          }
          return result;
        })
      };
    })
  };
  if (value.nextCustomerIdNumber !== undefined &&
      (!Number.isSafeInteger(value.nextCustomerIdNumber) || value.nextCustomerIdNumber < 1001)) {
    throw new Error("Invalid next customer ID number.");
  }
  const customerIdNumbers = normalized.customers.map((customer) => {
    const match = /^CUS-(\d+)$/i.exec(customer.id.trim());
    if (!match) return 1000;
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number >= Number.MAX_SAFE_INTEGER) {
      throw new Error("Customer ID number exceeds the supported range.");
    }
    return number;
  });
  normalized.nextCustomerIdNumber = customerIdNumbers.reduce(
    (next, number) => Math.max(next, number + 1), value.nextCustomerIdNumber ?? 1001
  );
  if (new Set(normalized.annualArchives.map((archive) => archive.year)).size !== normalized.annualArchives.length) {
    throw new Error("Duplicate annual archive year.");
  }
  if (new Set(normalized.dailyReports.map((report) => report.date)).size !== normalized.dailyReports.length) {
    throw new Error("Duplicate daily report date.");
  }
  normalized.products.forEach((product, index) => {
    const p = value.products[index];
    if (p.priceTiers != null && !Array.isArray(p.priceTiers)) {
      throw new Error(`Invalid price tiers in ${p.id || "backup"}.`);
    }
    const names = new Set();
    const priceTiers = (p.priceTiers || []).map((tier) => {
      if (!tier || typeof tier !== "object" || Array.isArray(tier)) throw new Error(`Invalid price tier in ${p.id || "backup"}.`);
      const name = text(tier, "name").trim();
      const key = name.toLowerCase();
      if (names.has(key)) throw new Error(`Duplicate price tier in ${p.id || "backup"}.`);
      names.add(key);
      return { name, price: number(tier, "price") };
    });
    Object.assign(product, {
      barcode: text(p, "barcode", false), description: text(p, "description", false),
      packType: text(p, "packType", false),
      packSize: p.packSize == null ? null : number(p, "packSize", { minimum: 1, integer: true }),
      boxCost: p.boxCost == null ? null : number(p, "boxCost"), priceTiers,
      priceA: p.priceA == null ? null : number(p, "priceA"),
      priceB: p.priceB == null ? null : number(p, "priceB"),
      priceC: p.priceC == null ? null : number(p, "priceC"),
      retailPrice: p.retailPrice == null ? null : number(p, "retailPrice")
    });
  });
  normalized.invoices.forEach((invoice) => invoice.items.forEach((item) => {
    const product = normalized.products.find((candidate) =>
      (item.productId && candidate.id === item.productId) || candidate.name === item.name
    );
    if (!item.productId && product) item.productId = product.id;
    if (item.cost == null) item.cost = product?.cost ?? 0;
  }));
  const credited = new Map();
  for (const note of normalized.creditNotes.filter((entry) => entry.invoiceId)) {
    const invoice = normalized.invoices.find((entry) => entry.id === note.invoiceId && entry.status !== "Draft");
    if (!invoice || note.customer !== invoice.customer || note.discountRate !== invoice.discountRate || note.taxRate !== invoice.taxRate) {
      throw new Error("Credit note does not match an issued invoice.");
    }
    const totals = note.status === "Draft" ? { quantities: Array(invoice.items.length).fill(0), cents: 0 } :
      credited.get(invoice.id) || { quantities: Array(invoice.items.length).fill(0), cents: 0 };
    for (const item of note.items) {
      const source = invoice.items[item.invoiceLine];
      if (!source || item.name !== source.name || item.price !== source.price) {
        throw new Error("Credit note item does not match its invoice.");
      }
      totals.quantities[item.invoiceLine] += item.qty;
      if (!Number.isSafeInteger(totals.quantities[item.invoiceLine]) || totals.quantities[item.invoiceLine] > source.qty) {
        throw new Error("Credit note quantity exceeds its invoice.");
      }
    }
    totals.cents += Math.round(note.amount * 100);
    if (!Number.isSafeInteger(totals.cents) || totals.cents > Math.round(invoice.total * 100)) throw new Error("Credit note amount exceeds its invoice.");
    if (note.status !== "Draft") credited.set(invoice.id, totals);
  }
  const assertUnique = (items, key, label) => {
    const seen = new Set();
    items.forEach((item) => {
      const value = item[key].trim().toLowerCase();
      if (seen.has(value)) throw new Error(`Backup contains a duplicate ${label}: "${item[key]}".`);
      seen.add(value);
    });
  };
  for (const key of DB_ARRAYS) assertUnique(normalized[key], "id", `${key} ID`);
  assertUnique(normalized.receipts, "id", "receipts ID");
  assertUnique(normalized.receipts, "number", "receipt number");
  assertUnique(normalized.transactions, "id", "transactions ID");
  assertUnique(normalized.products.filter((product) => product.sku.trim()), "sku", "product SKU");
  assertUnique(normalized.invoices, "number", "invoice number");
  assertUnique(normalized.quotations, "number", "quotation number");
  assertUnique(normalized.creditNotes, "number", "credit note number");
  assertUnique(normalized.customers, "name", "customer name");
  if (normalized.products.some((product) => product.customerId && !normalized.customers.some((customer) => customer.id === product.customerId))) {
    throw new Error("Product references a customer that does not exist.");
  }
  if (normalized.receipts.some((receipt) => (receipt.kind === "sale" || receipt.kind === "return") &&
    !(receipt.paymentMethod !== "Credit" && receipt.customerId === "" && receipt.customer === "") &&
    !normalized.customers.some((customer) =>
      customer.id === receipt.customerId && customer.name.trim().toLowerCase() === receipt.customer.trim().toLowerCase()))) {
    throw new Error("Receipt references a customer that does not match its account.");
  }
  if (normalized.receipts.some((receipt) => receipt.kind === "manualPayment" &&
    !normalized.customers.some((customer) => customer.id === receipt.customerId &&
      customer.name.trim().toLowerCase() === receipt.customer.trim().toLowerCase()))) {
    throw new Error("Manual payment references a customer that does not match its account.");
  }
  const invoicePayments = new Map();
  for (const receipt of normalized.receipts.filter((entry) => entry.kind === "invoicePayment")) {
    const invoice = normalized.invoices.find((entry) => entry.id === receipt.invoiceId);
    if (!invoice || invoice.status === "Draft" || invoice.number !== receipt.invoiceNumber ||
        invoice.date !== receipt.invoiceDate || invoice.total !== receipt.invoiceTotal ||
        invoice.customer.trim().toLowerCase() !== receipt.customer.trim().toLowerCase() ||
        receipt.date < invoice.date || !normalized.customers.some((customer) =>
          (!receipt.customerId || customer.id === receipt.customerId) &&
          customer.name.trim().toLowerCase() === receipt.customer.trim().toLowerCase())) {
      throw new Error("Invoice payment does not match an issued invoice and customer.");
    }
    const cents = (invoicePayments.get(invoice.id) || 0) + Math.round(receipt.amount * 100);
    if (!Number.isSafeInteger(cents) || cents > Math.round(invoice.total * 100)) {
      throw new Error("Invoice payments exceed the invoice total.");
    }
    invoicePayments.set(invoice.id, cents);
  }
  for (const [invoiceId, cents] of invoicePayments) {
    const invoice = normalized.invoices.find((entry) => entry.id === invoiceId);
    const credits = normalized.creditNotes.filter((note) => note.invoiceId === invoiceId && note.status !== "Draft")
      .reduce((sum, note) => sum + Math.round(note.amount * 100), 0);
    if (invoice.status === "Paid" && cents + credits < Math.round(invoice.total * 100)) {
      throw new Error("Paid invoice has an outstanding balance.");
    }
  }
  return normalized;
}
function saveDB() {
  try {
    DB = validateDB(DB);
    localStorage.setItem(activeDBKey, JSON.stringify(DB));
  } catch (error) {
    console.error("Could not save ERP data.", error);
    toast(`Could not save data: ${error.message}`, "error");
    throw error;
  }
  if (typeof updateNotifications === "function") updateNotifications();
}
function resetDB() {
  DB = activeDBKey === DB_KEY ? sampleDB() : emptyDB();
  saveDB();
  return DB;
}
function productStockAt(product, location) {
  if (product?.stockByLocation) return product.stockByLocation[location] || 0;
  return (product?.location || "Store") === location ? product.stock : 0;
}
function recordStockMovement(product, type, quantity, date = now(), location = product?.location || "Store", destination = "") {
  const trackedProduct = product && DB.products.find((item) => item.id === product.id);
  if (!trackedProduct) {
    throw new Error("Choose a valid product.");
  }
  if (!PRODUCT_LOCATIONS.includes(location)) throw new Error("Choose a valid stock location.");
  if (!Number.isSafeInteger(quantity) || quantity < 0 ||
      (type !== "Adjustment" && quantity < 1)) {
    throw new Error("Quantity must be a valid whole number.");
  }
  if (!trackedProduct.stockByLocation) {
    trackedProduct.stockByLocation = { Store: 0, Warehouse: 0 };
    trackedProduct.stockByLocation[trackedProduct.location === "Warehouse" ? "Warehouse" : "Store"] = trackedProduct.stock;
  }
  if (type === "Transfer") {
    if (!PRODUCT_LOCATIONS.includes(destination) || destination === location) {
      throw new Error("Choose different source and destination locations.");
    }
    if (quantity > trackedProduct.stockByLocation[location]) {
      throw new Error("The transfer cannot exceed stock at the source location.");
    }
    const destinationStock = trackedProduct.stockByLocation[destination] + quantity;
    if (!Number.isSafeInteger(destinationStock) || destinationStock < 0) {
      throw new Error("The resulting stock level is outside the supported range.");
    }
    trackedProduct.stockByLocation[location] -= quantity;
    trackedProduct.stockByLocation[destination] = destinationStock;
    DB.stockMoves.push({ id: uid("SM"), date, productId: trackedProduct.id, product: trackedProduct.name,
      type, qty: quantity, fromLocation: location, toLocation: destination });
    return quantity;
  }
  let delta;
  if (type === "Stock in" || type === "Purchase") delta = quantity;
  else if (type === "Stock out" || type === "Invoice") delta = -quantity;
  else if (type === "Adjustment") delta = quantity - trackedProduct.stockByLocation[location];
  else throw new Error("Unknown stock movement type.");
  if ((type === "Stock out" || type === "Invoice") && quantity > trackedProduct.stockByLocation[location]) {
    throw new Error("The movement cannot exceed the available stock at this location.");
  }
  if (delta === 0) throw new Error("The movement does not change stock.");
  const nextLocationStock = trackedProduct.stockByLocation[location] + delta;
  const nextStock = trackedProduct.stock + delta;
  if (!Number.isSafeInteger(nextLocationStock) || nextLocationStock < 0 || !Number.isSafeInteger(nextStock) || nextStock < 0) {
    throw new Error("The resulting stock level is outside the supported range.");
  }
  trackedProduct.stockByLocation[location] = nextLocationStock;
  trackedProduct.stock = nextStock;
  DB.stockMoves.push({ id: uid("SM"), date, productId: trackedProduct.id, product: trackedProduct.name, type, qty: delta, location });
  return delta;
}
function recordStockMovementBatch(items, type, date = now(), location, destination = "") {
  if (!["Stock in", "Stock out", "Transfer"].includes(type)) throw new Error("Unknown stock movement type.");
  if (!Array.isArray(items) || !items.length) throw new Error("Add at least one product.");
  const ids = new Set();
  for (const item of items) {
    if (!item || typeof item.productId !== "string" || !item.productId || ids.has(item.productId)) {
      throw new Error("Choose a valid product only once.");
    }
    if (!Number.isSafeInteger(item.qty) || item.qty < 1) throw new Error("Quantity must be a valid whole number.");
    ids.add(item.productId);
  }
  const previous = DB;
  DB = JSON.parse(JSON.stringify(DB));
  try {
    const start = DB.stockMoves.length;
    for (const item of items) {
      recordStockMovement(DB.products.find((product) => product.id === item.productId), type, item.qty, date, location, destination);
    }
    const lines = DB.stockMoves.splice(start);
    const movement = { id: uid("SM"), date, type };
    if (type === "Transfer") {
      movement.fromLocation = location;
      movement.toLocation = destination;
    } else {
      movement.location = location;
    }
    movement.items = lines.map(({ productId, product, qty }) => ({ productId, product, qty }));
    DB.stockMoves.push(movement);
    return movement;
  } catch (error) {
    DB = previous;
    throw error;
  }
}
function money(value, currency = "USD") {
  const normalizedCurrency = SUPPORTED_CURRENCIES.includes(currency) ? currency : "USD";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: normalizedCurrency }).format(Number(value) || 0);
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}
function formatDate(value) {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US");
}
function invoiceBalanceCents(invoice, db = DB) {
  if (invoice.status === "Paid" && !db.receipts.some((receipt) => receipt.kind === "invoicePayment" && receipt.invoiceId === invoice.id)) return 0;
  const payments = db.receipts.filter((receipt) => receipt.kind === "invoicePayment" && receipt.invoiceId === invoice.id)
    .reduce((sum, receipt) => sum + Math.round(receipt.amount * 100), 0);
  const credits = db.creditNotes.filter((note) => note.invoiceId === invoice.id && note.status !== "Draft")
    .reduce((sum, note) => sum + Math.round(note.amount * 100), 0);
  return Math.max(0, Math.round(invoice.total * 100) - payments - credits);
}
function getCustomerLedger(name) {
  const customerName = String(name).trim().toLowerCase();
  const matches = (record) => Boolean(customerName) && record.customer.trim().toLowerCase() === customerName;
  const issued = DB.invoices.filter((invoice) => matches(invoice) && (invoice.status === "Sent" || invoice.status === "Paid"));
  const receipts = DB.receipts.filter(matches);
  const sales = receipts.filter((row) => row.kind === "sale");
  const returns = receipts.filter((row) => row.kind === "return");
  const payments = receipts.filter((row) => row.kind !== "sale" && row.kind !== "return");
  const credits = DB.creditNotes.filter((note) => note.status !== "Draft" && matches(note));
  const sum = (rows, field = "amount") => rows.reduce((total, row) => total + row[field], 0);
  const refunded = returns.filter((row) => row.paymentMethod !== "Credit");
  const debit = sum(issued, "total") + sum(sales) + sum(refunded);
  const implicitlyPaid = issued.filter((invoice) => invoice.status === "Paid" &&
    !DB.receipts.some((row) => row.kind === "invoicePayment" && row.invoiceId === invoice.id));
  const paidBeforeRefunds = sum(payments) + sum(sales.filter((row) => row.paymentMethod !== "Credit")) + sum(implicitlyPaid, "total");
  const amountPaid = paidBeforeRefunds - sum(refunded);
  const credit = paidBeforeRefunds + sum(credits) + sum(returns);
  const entries = [
    ...issued.map((row) => ({ date: row.date, type: "Invoice", number: row.number, debit: row.total, credit: 0 })),
    ...implicitlyPaid.map((row) => ({ date: row.date, type: "Paid invoice", number: row.number, debit: 0, credit: row.total })),
    ...sales.map((row) => ({ date: row.date, type: "Receipt", number: row.number, debit: row.amount, credit: 0 })),
    ...sales.filter((row) => row.paymentMethod !== "Credit").map((row) => ({ date: row.date, type: "Receipt", number: row.number, debit: 0, credit: row.amount })),
    ...returns.map((row) => ({ date: row.date, type: "Return Sale", number: row.number, debit: 0, credit: row.amount })),
    ...refunded.map((row) => ({ date: row.date, type: "Return Sale", number: row.number, debit: row.amount, credit: 0 })),
    ...payments.map((row) => ({ date: row.date, type: "Receipt", number: row.number, debit: 0, credit: row.amount })),
    ...credits.map((row) => ({ date: row.date, type: "Credit note", number: row.number, debit: 0, credit: row.amount }))
  ].sort((a, b) => a.date.localeCompare(b.date));
  return { debit, credit, amountPaid, remaining: Math.round((debit - credit) * 100) / 100, entries };
}
function getCustomerStatement(name) {
  const days = new Map();
  let running = 0;
  for (const entry of getCustomerLedger(name).entries) {
    const day = days.get(entry.date) || { date: entry.date, debit: 0, credit: 0 };
    day.debit += entry.debit;
    day.credit += entry.credit;
    days.set(entry.date, day);
  }
  return [...days.values()].map((day) => {
    running = Math.round((running + day.debit - day.credit) * 100) / 100;
    return { ...day, balance: running };
  });
}
function getCustomerBalance(name) {
  return getCustomerLedger(name).remaining;
}
function getFinancialSummary(matchesDate = () => true) {
  const paidInvoices = DB.invoices.filter((invoice) => invoice.status === "Paid" && matchesDate(invoice.date));
  const paidReceipts = DB.receipts.filter((receipt) => receipt.kind === "sale" && receipt.paymentMethod !== "Credit" && matchesDate(receipt.date));
  const paidReturns = DB.receipts.filter((receipt) => receipt.kind === "return" && receipt.paymentMethod !== "Credit" && matchesDate(receipt.date));
  const paidSales = paidInvoices.reduce((sum, invoice) => sum + invoice.total - (invoice.taxAmount || 0), 0) + paidReceipts.reduce((sum, receipt) => sum + receipt.amount, 0) - paidReturns.reduce((sum, receipt) => sum + receipt.amount, 0);
  const creditNotes = DB.creditNotes.filter((credit) => credit.status !== "Draft" && matchesDate(credit.date)).reduce((sum, credit) => sum + credit.amount, 0);
  const costOfGoods = paidInvoices.reduce((invoiceSum, invoice) => invoiceSum + invoice.items.reduce((itemSum, item) => {
    const product = DB.products.find((candidate) => candidate.id === item.productId || candidate.name === item.name);
    const unitCost = item.cost ?? product?.cost ?? 0;
    return itemSum + unitCost * item.qty;
  }, 0), 0) + paidReceipts.reduce((sum, receipt) => sum + receipt.items.reduce((total, item) => total + item.cost * item.qty, 0), 0) - paidReturns.reduce((sum, receipt) => sum + receipt.items.reduce((total, item) => total + item.cost * item.qty, 0), 0);
  const expenses = DB.expenses.filter((expense) => matchesDate(expense.date)).reduce((sum, expense) => sum + expense.amount, 0);
  return {
    sales: paidSales - creditNotes,
    creditNotes,
    costOfGoods,
    expenses,
    profit: paidSales - creditNotes - costOfGoods - expenses,
    outstanding: DB.invoices.filter((invoice) => invoice.status === "Sent" && matchesDate(invoice.date)).reduce((sum, invoice) => sum + invoiceBalanceCents(invoice) / 100, 0) + DB.receipts.filter((receipt) => (receipt.kind === "sale" || receipt.kind === "return") && receipt.paymentMethod === "Credit" && matchesDate(receipt.date)).reduce((sum, receipt) => sum + (receipt.kind === "return" ? -receipt.amount : receipt.amount), 0),
    drafts: DB.invoices.filter((invoice) => invoice.status === "Draft" && matchesDate(invoice.date)).reduce((sum, invoice) => sum + invoice.total, 0)
  };
}
function getMonthlyPerformance(year) {
  return Array.from({ length: 12 }, (_, index) => {
    const prefix = `${String(year).padStart(4, "0")}-${String(index + 1).padStart(2, "0")}-`;
    const summary = getFinancialSummary((date) => date.startsWith(prefix));
    return { sales: summary.sales, profit: summary.profit };
  });
}
function daysInMonth(year, index) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][index];
}
function getDailyPerformance(year, month) {
  const prefix = `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-`;
  return Array.from({ length: daysInMonth(year, month) }, (_, index) => {
    const date = `${prefix}${String(index + 1).padStart(2, "0")}`;
    const summary = getFinancialSummary((recordDate) => recordDate === date);
    return { sales: summary.sales, profit: summary.profit };
  });
}
function archiveYear(year) {
  if (!Number.isInteger(year) || year < 1 || year >= new Date().getFullYear()) {
    throw new Error("Only completed years can be archived.");
  }
  const previous = DB;
  DB = {
    ...DB,
    annualArchives: [
      ...DB.annualArchives.filter((archive) => archive.year !== year),
      { year, archivedAt: new Date().toISOString(), months: getMonthlyPerformance(year).map((month, index) => ({
        ...month, days: getDailyPerformance(year, index)
      })) }
    ]
  };
  try {
    saveDB();
  } catch (error) {
    DB = previous;
    throw error;
  }
}
function toast(message, type = "") {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.className = `toast ${type}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.add("hidden"), 2600);
}
function openModal(title, body, footer = "") {
  const printButton = document.getElementById("modalPrint");
  if (printButton) { printButton.hidden = true; printButton.onclick = null; }
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = body;
  document.getElementById("modalFooter").innerHTML = footer;
  document.getElementById("modalBackdrop").classList.remove("hidden");
}
function closeModal() {
  document.querySelectorAll('#modalBody input[type="password"]').forEach((input) => { input.value = ""; });
  document.getElementById("modalBackdrop").classList.add("hidden");
}
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("modalClose").addEventListener("click", closeModal);
  document.getElementById("modalFooter").addEventListener("click", (event) => {
    if (event.target.closest("[data-close-modal]")) closeModal();
  });
  document.getElementById("modalBackdrop").addEventListener("click", (event) => {
    if (event.target.id === "modalBackdrop") closeModal();
  });
});
