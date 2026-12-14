function renderUtilities(container, page = "expenses") {
  const addExpense = (values = {}) => {
    openModal("Add expense",`<form id="expenseForm" class="form-grid" data-explicit-save>
      <div class="field"><label data-i18n="Description">Description</label><input name="description" value="${escapeHTML(values.description || "")}" required></div><div class="field"><label data-i18n="Date">Date</label><input name="date" type="date" value="${escapeHTML(values.date || now())}" required></div>
      <div class="field"><label data-i18n="Category">Category</label><select name="category">${["Operations", "Utilities", "Payroll", "Marketing", "Other"].map((category) => `<option value="${category}" data-i18n="${category}" ${values.category === category ? "selected" : ""}>${category}</option>`).join("")}</select></div>
      <div class="field"><label data-i18n="Amount">Amount</label><input name="amount" type="number" min=".01" step=".01" value="${values.amount == null ? "" : escapeHTML(values.amount)}" required></div>
    </form>`,`<button class="btn" id="saveExpenseBtn" data-i18n="Save">Save</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
    document.getElementById("saveExpenseBtn").addEventListener("click",()=>{
      const form=document.getElementById("expenseForm");if(!form.reportValidity())return;
      const data=Object.fromEntries(new FormData(form));data.description=data.description.trim();data.amount=Number(data.amount);
      if(!data.description){toast("Description is required.","error");return;}
      DB.expenses.push({id:uid("EX"),...data});saveDB();closeModal();navigate("Expenses");toast("Expense saved","success");
    });
  };
  const addPurchase = () => {
    if (!DB.products.length) {
      toast("Add a product before recording a purchase.", "error");
      return;
    }
    const initialDate = now();
    const suppliers = [...new Map(DB.products.map((product) => (product.supplier || "").trim())
      .filter(Boolean).map((name) => [name.toLowerCase(), name])).values()].sort((a, b) => a.localeCompare(b));
    openModal("Record purchase", `<form id="purchaseForm" data-explicit-save>
      <input id="purchaseInvoiceImage" type="file" accept="image/*" capture="environment" class="hidden">
      <p id="purchaseScanStatus" class="muted" role="status" aria-live="polite" data-i18n-live></p>
      <div class="purchase-reference-row">
        <div class="field"><label for="purchaseInvoiceNumber" data-i18n="Invoice number">Invoice number</label>
          <div class="document-scan-input"><input id="purchaseInvoiceNumber" name="invoiceNumber" required>
          <button type="button" class="document-scan-button" id="scanPurchaseInvoiceBtn" aria-label="Scan invoice" data-i18n-aria-label="Scan invoice" title="Invoice OCR runs in your browser. The image stays on this device; the OCR engine and English model are downloaded on first use." data-i18n-title="Invoice OCR runs in your browser. The image stays on this device; the OCR engine and English model are downloaded on first use."><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg?v=document-scan-1#scan"></use></svg></button></div></div>
        <div class="field"><label for="purchaseVendor" data-i18n="Supplier">Supplier</label><input id="purchaseVendor" name="vendor" list="purchaseVendors" maxlength="200" autocomplete="off"><datalist id="purchaseVendors">${suppliers.map((name) => `<option value="${escapeHTML(name)}"></option>`).join("")}</datalist></div>
        <div class="field"><span id="purchaseLocationLabel" data-i18n="Receiving location">Receiving location</span>
          <input type="hidden" id="purchaseLocation" name="location" value="Store">
          <button type="button" class="btn btn-secondary btn-sm purchase-location-toggle" id="purchaseLocationToggle" role="switch" aria-labelledby="purchaseLocationLabel" aria-describedby="purchaseLocationValue" aria-checked="false"><span id="purchaseLocationValue" data-i18n="Store">Store</span><span aria-hidden="true"> ⇄</span></button></div>
      </div>
      <div class="table-wrap purchase-items"><table><thead><tr>
        <th data-i18n="Barcode">Barcode</th><th data-i18n="Product">Product</th><th data-i18n="Quantity (packs)">Quantity (packs)</th>
        <th data-i18n="Pack size (units)">Pack size (units)</th><th data-i18n="Unit price per pack">Unit price per pack</th>
        <th data-i18n="Total">Total</th><th></th>
      </tr></thead><tbody id="purchaseItems">${purchaseLineHTML()}</tbody></table></div>
      <input type="hidden" id="productBarcode"><button type="button" id="scanProductBarcode" hidden></button>
      <div class="search-scanner hidden" id="barcodeScanner"><video id="barcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video><p id="barcodeStatus" class="muted" role="status" data-i18n-live></p><button type="button" class="btn btn-secondary" id="stopBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
      <button type="button" class="btn btn-secondary btn-sm" id="addPurchaseItem" data-i18n="Add item">Add item</button>
      <p><strong data-i18n="Total">Total</strong>: <output id="purchaseTotal" aria-live="polite"></output></p>
      <div class="field purchase-date"><label for="purchaseDate" data-i18n="Date">Date</label><input id="purchaseDate" name="date" type="date" value="${initialDate}" required></div>
    </form>`, `<button class="btn" id="savePurchaseBtn" data-i18n="Save">Save</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
    const form = document.getElementById("purchaseForm");
    const invoiceNumber = document.getElementById("purchaseInvoiceNumber");
    const purchaseDate = document.getElementById("purchaseDate");
    const scanButton = document.getElementById("scanPurchaseInvoiceBtn");
    const scanFile = document.getElementById("purchaseInvoiceImage");
    const scanStatus = document.getElementById("purchaseScanStatus");
    const locationInput = document.getElementById("purchaseLocation");
    const locationButton = document.getElementById("purchaseLocationToggle");
    const locationValue = document.getElementById("purchaseLocationValue");
    locationButton.addEventListener("click", () => {
      locationInput.value = locationInput.value === "Warehouse" ? "Store" : "Warehouse";
      locationButton.setAttribute("aria-checked", String(locationInput.value === "Warehouse"));
      locationValue.setAttribute("data-i18n", locationInput.value);
      locationValue.textContent = uiTranslate(locationInput.value);
    });
    let dateEdited = false;
    purchaseDate.addEventListener("input", () => { dateEdited = true; });
    purchaseDate.addEventListener("change", () => { dateEdited = true; });
    const formIsOpen = () => document.getElementById("purchaseForm") === form &&
      !document.getElementById("modalBackdrop").classList.contains("hidden");
    scanButton.addEventListener("click", () => scanFile.click());
    scanFile.addEventListener("change", async () => {
      const file = scanFile.files[0];
      scanFile.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        scanStatus.textContent = uiTranslate("Choose an invoice image.");
        return;
      }
      scanButton.disabled = true;
      scanStatus.textContent = uiTranslate("Loading invoice OCR...");
      let worker;
      try {
        const engine = await loadInvoiceOCR();
        if (!formIsOpen()) return;
        worker = await engine.createWorker("eng");
        if (!formIsOpen()) return;
        const result = await worker.recognize(file);
        if (!formIsOpen()) return;
        const values = parsePurchaseInvoiceOCR(result.data.text);
        if (values.invoiceNumber && !invoiceNumber.value.trim()) invoiceNumber.value = values.invoiceNumber;
        if (values.date && !dateEdited && purchaseDate.value === initialDate) purchaseDate.value = values.date;
        scanStatus.textContent = uiTranslate(values.invoiceNumber || values.date
          ? "Review the scanned invoice number and date. Enter product items manually."
          : "No invoice number or date found. Enter the details manually.");
      } catch (error) {
        console.error("Could not scan purchase invoice.", error);
        if (formIsOpen()) scanStatus.textContent = uiTranslate("Could not scan invoice: {{error}}", { error: error.message });
      } finally {
        if (worker) {
          try { await worker.terminate(); }
          catch (error) {
            console.error("Could not stop invoice OCR.", error);
            if (formIsOpen()) toast("Could not stop invoice OCR.", "error");
          }
        }
        if (formIsOpen()) scanButton.disabled = false;
      }
    });
    const items = document.getElementById("purchaseItems");
    let scanRow, scannerReady = false;
    const totalOutput = document.getElementById("purchaseTotal");
    const updateTotal = () => {
      let totalCents = 0;
      let valid = true;
      items.querySelectorAll("tr").forEach((row) => {
        const quantity = Number(row.querySelector('[name="quantity"]').value);
        const price = Number(row.querySelector('[name="unitPrice"]').value);
        const cents = Math.round(price * 100) * quantity;
        const rowValid = Number.isSafeInteger(quantity) && quantity > 0 &&
          Number.isFinite(price) && price > 0 && Math.abs(price * 100 - Math.round(price * 100)) < 1e-7 &&
          Number.isSafeInteger(cents);
        row.querySelector("output").textContent = rowValid ? money(cents / 100) : "—";
        if (!rowValid || !Number.isSafeInteger(totalCents + cents)) valid = false;
        else totalCents += cents;
      });
      totalOutput.textContent = valid ? money(totalCents / 100) : "—";
    };
    const selectProduct = (row, product) => {
      const selected = row.querySelector('[name="productId"]');
      const barcode = row.querySelector('[name="barcode"]');
      if (selected.value !== product.id) {
        selected.value = product.id;
        row.querySelector('[name="packSize"]').value = String(product.packSize || 1);
        row.querySelector('[name="unitPrice"]').value = String(product.boxCost ?? product.cost * (product.packSize || 1));
      }
      barcode.value = product.barcode || "";
      barcode.setCustomValidity("");
    };
    const resolveBarcode = (row) => {
      const input = row.querySelector('[name="barcode"]');
      const barcode = input.value.trim();
      const selected = DB.products.find((product) => product.id === row.querySelector('[name="productId"]').value);
      if (!barcode) {
        input.value = selected?.barcode || "";
        input.setCustomValidity("");
        return true;
      }
      if (barcode === (selected?.barcode || "").trim()) {
        input.value = selected.barcode;
        input.setCustomValidity("");
        return true;
      }
      const matches = DB.products.filter((product) => product.barcode && product.barcode.trim() === barcode);
      if (matches.length !== 1) {
        input.setCustomValidity(uiTranslate(matches.length ? "Multiple products match this barcode." : "No product matches this barcode."));
        return false;
      }
      selectProduct(row, matches[0]);
      return true;
    };
    items.addEventListener("input", (event) => {
      if (event.target.name === "barcode") {
        const row = event.target.closest("tr");
        const selected = DB.products.find((product) => product.id === row.querySelector('[name="productId"]').value);
        event.target.setCustomValidity(event.target.value.trim() === (selected?.barcode || "").trim() ? "" : uiTranslate("Select a matching product barcode."));
      }
      updateTotal();
    });
    items.addEventListener("change", (event) => {
      if (event.target.name === "productId") {
        const product = DB.products.find((item) => item.id === event.target.value);
        const row = event.target.closest("tr");
        if (product) {
          row.querySelector('[name="barcode"]').value = product.barcode || "";
          row.querySelector('[name="barcode"]').setCustomValidity("");
          row.querySelector('[name="packSize"]').value = String(product.packSize || 1);
          row.querySelector('[name="unitPrice"]').value = String(product.boxCost ?? product.cost * (product.packSize || 1));
        }
      } else if (event.target.name === "barcode") {
        resolveBarcode(event.target.closest("tr"));
      }
      updateTotal();
    });
    items.addEventListener("click", (event) => {
      const scan = event.target.closest("[data-scan-purchase-barcode]");
      if (scan) {
        scanRow = scan.closest("tr");
        if (!scannerReady) {
          setupProductBarcodeScanner(form, false, (value) => {
            if (!scanRow || !scanRow.isConnected) return;
            const input = scanRow.querySelector('[name="barcode"]');
            input.value = value;
            resolveBarcode(scanRow);
            updateTotal();
            input.focus();
          });
          scannerReady = true;
        }
        form.querySelector("#scanProductBarcode").click();
        return;
      }
      const button = event.target.closest("[data-remove-purchase-item]");
      if (!button) return;
      if (items.querySelectorAll("tr").length === 1) {
        toast("A purchase needs at least one item.", "error");
        return;
      }
      const row = button.closest("tr");
      const nextRow = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      updateTotal();
      nextRow?.querySelector('[name="barcode"]')?.focus();
    });
    document.getElementById("addPurchaseItem").addEventListener("click", () => {
      items.insertAdjacentHTML("beforeend", purchaseLineHTML());
      updateTotal();
    });
    form.addEventListener("keydown", (event) => {
      const target = event.target;
      if (event.defaultPrevented || event.key !== "Enter" || event.isComposing || event.keyCode === 229 ||
          event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          !["INPUT", "SELECT"].includes(target.tagName) || target.type === "file" || target.readOnly || target.disabled) return;
      event.preventDefault();
      const row = target.closest("tr") || items.lastElementChild;
      if (!row) return;
      resolveBarcode(row);
      for (const field of row.querySelectorAll("input, select")) {
        if (!field.reportValidity()) return;
      }
      document.getElementById("addPurchaseItem").click();
      items.lastElementChild?.querySelector('[name="barcode"]')?.focus();
    });
    updateTotal();
    document.getElementById("savePurchaseBtn").addEventListener("click", () => {
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      const lines = [...items.querySelectorAll("tr")].map((row) => ({
        productId: row.querySelector('[name="productId"]').value,
        quantity: Number(row.querySelector('[name="quantity"]').value),
        packSize: Number(row.querySelector('[name="packSize"]').value),
        unitPrice: Number(row.querySelector('[name="unitPrice"]').value)
      }));
      const previous = JSON.parse(JSON.stringify(DB));
      try {
        recordPurchaseInvoice(data.invoiceNumber, data.date, lines, data.location, data.vendor);
        saveDB();
      } catch (error) {
        DB = previous;
        toast(error.message, "error");
        return;
      }
      closeModal(); navigate("purchases"); toast("Purchase recorded", "success");
    });
  };
  const total=DB.expenses.reduce((sum,e)=>sum+e.amount,0);
  const expenses = DB.expenses.map((expense) => ({ ...expense, recordType: "Expense" }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const purchases = (DB.transactions || [])
    .filter((transaction) => ["Purchase", "Purchase Credit", "Return Purchase"].includes(transaction.type))
    .map((transaction) => ({
        date: transaction.date,
        description: transaction.items
          ? `${transaction.invoiceNumber}${transaction.vendor ? ` — ${transaction.vendor}` : ""}: ${transaction.items.map((item) => item.name).join(", ")}`
          : transaction.productId
          ? DB.products.find((product) => product.id === transaction.productId)?.name || transaction.note
          : transaction.note || transaction.type,
        category: transaction.type,
        amount: transaction.amount,
        quantity: transaction.quantity,
        recordType: transaction.type
    })).sort((a, b) => b.date.localeCompare(a.date));
  const recordsTable = (records, emptyKey, formatRecordDate = formatDate) => `<div class="table-wrap"><table><thead><tr><th data-i18n="Date">Date</th><th data-i18n="Description">Description</th><th data-i18n="Category">Category</th><th class="text-right" data-i18n="Amount">Amount</th></tr></thead><tbody>
    ${records.map((record)=>`<tr><td>${formatRecordDate(record.date)}</td><td>${escapeHTML(record.description)}${record.quantity ? ` <span class="muted">(${record.quantity} pcs)</span>` : ""}</td><td>${record.recordType === "Expense" ? escapeHTML(record.category) : `<span class="badge ${record.recordType === "Purchase" ? "badge-green" : record.recordType === "Purchase Credit" ? "badge-yellow" : "badge-blue"}">${escapeHTML(record.recordType)}</span>`}</td><td class="text-right">${money(record.amount)}</td></tr>`).join("")||`<tr><td colspan="4" class="empty" data-i18n="${emptyKey}">${emptyKey}</td></tr>`}</tbody></table></div>`;
  if (page === "purchases") {
    container.innerHTML = `<div class="panel"><div class="panel-header section-header expense-header"><h2 data-i18n="Purchase records">Purchase records</h2><div class="expense-header-actions">
      <button class="btn compact-action" id="addPurchaseBtn" title="Record purchase" data-i18n-title="Record purchase"><span aria-hidden="true">+</span><span class="compact-action-label" data-i18n="Record purchase">Record purchase</span></button>
    </div></div><div class="panel-body">${recordsTable(purchases, "No purchases yet")}</div></div>`;
    document.getElementById("addPurchaseBtn").addEventListener("click", addPurchase);
    return;
  }
  const months = new Map();
  for (const expense of expenses) {
    const date = expense.date;
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
    const valid = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === date;
    const key = valid ? date.slice(0,7) : "";
    if (!months.has(key)) months.set(key, new Map());
    const days = months.get(key);
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(expense);
  }
  const expenseGroups = [...months.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([month,days]) => {
    const label = month
      ? new Intl.DateTimeFormat(document.documentElement?.lang || "en", { month:"long", year:"numeric", timeZone:"UTC" }).format(new Date(`${month}-01T00:00:00Z`))
      : "";
    const amount = [...days.values()].flat().reduce((sum,expense)=>sum+expense.amount,0);
    const daily = [...days.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([date,records]) => {
      const dailyTotal = records.reduce((sum,expense)=>sum+expense.amount,0);
      const displayDate = month ? formatDate(date) : escapeHTML(date);
      return `<details class="expense-day"><summary><span>${displayDate}</span><strong>${money(dailyTotal)}</strong></summary>${recordsTable(records, "No expenses yet", month ? formatDate : escapeHTML)}</details>`;
    }).join("");
    return `<details class="expense-month"><summary><span ${month ? "" : 'data-i18n="Other dates"'}>${month ? escapeHTML(label) : "Other dates"}</span><strong>${money(amount)}</strong></summary><div class="expense-days">${daily}</div></details>`;
  }).join("");
  container.innerHTML=`<div class="panel"><div class="panel-header section-header expense-header"><h2 data-i18n="Expense records">Expense records</h2><div class="expense-header-actions">
    <button class="btn compact-action" id="addExpenseBtn" title="Add expense" data-i18n-title="Add expense"><span aria-hidden="true">+</span><span class="compact-action-label" data-i18n="Add expense">Add expense</span></button>
    <input id="importDBFile" type="file" accept=".json,application/json" class="hidden">
    <button type="button" class="btn btn-secondary btn-icon" id="importDBBtn" aria-label="Import backup" data-i18n-aria-label="Import backup" title="Import backup" data-i18n-title="Import backup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"></path></svg></button>
    <button type="button" class="btn btn-secondary btn-icon" id="exportFullBackupBtn" aria-label="Export backup" data-i18n-aria-label="Export backup" title="Export backup" data-i18n-title="Export backup"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M4 17v3h16v-3"></path></svg></button>
  </div></div><div class="panel-body">
      <div class="expense-groups">${expenseGroups || '<p class="empty" data-i18n="No expenses yet">No expenses yet</p>'}</div>
      <div class="card"><div class="card-label" data-i18n="Total expenses">Total expenses</div><div class="card-value negative">${money(total)}</div></div>
  </div></div>`;
  document.getElementById("exportFullBackupBtn").addEventListener("click", exportDB);
  document.getElementById("importDBBtn").addEventListener("click", () => document.getElementById("importDBFile").click());
  document.getElementById("importDBFile").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file && confirm(uiTranslate("Restore the full backup? This replaces all current data."))) importDB(file);
  });
  document.getElementById("addExpenseBtn").addEventListener("click", () => addExpense());
}

function renderPurchases(container) {
  renderUtilities(container, "purchases");
}

function expenseCSV(records) {
  const cell = (value, text = true) => {
    let result = String(value);
    if (text && /^(?:\s*[=+\-@']|[\t\r])/.test(result)) result = `'${result}`;
    return `"${result.replace(/"/g, '""')}"`;
  };
  return [["id", "date", "description", "category", "amount"].join(","),
    ...records.map((expense) => [cell(expense.id), cell(expense.date), cell(expense.description),
      cell(expense.category), cell(expense.amount, false)].join(","))].join("\r\n") + "\r\n";
}

function parseExpenseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === "," || char === "\n" || char === "\r") {
      row.push(field); field = ""; closed = false;
      if (char !== ",") {
        rows.push(row); row = [];
        if (char === "\r" && input[i + 1] === "\n") i++;
      }
    } else {
      if (closed || char === '"') throw new Error("Invalid CSV quoting.");
      field += char;
    }
  }
  if (quoted) throw new Error("Unclosed CSV field.");
  if (field || row.length || closed) { row.push(field); rows.push(row); }
  if (!rows.length || rows.shift().join(",") !== "id,date,description,category,amount") {
    throw new Error("Expected expense CSV columns: id,date,description,category,amount.");
  }
  return rows.map((values) => {
    if (values.length !== 5 || !values[4].trim() || !Number.isFinite(Number(values[4]))) throw new Error("Invalid expense CSV row.");
    const decode = (value) => /^'(?:\s*[=+\-@']|[\t\r])/.test(value) ? value.slice(1) : value;
    return { id: decode(values[0]), date: decode(values[1]), description: decode(values[2]), category: decode(values[3]), amount: Number(values[4]) };
  });
}

function exportExpenses() {
  let url;
  try {
    url = URL.createObjectURL(new Blob([expenseCSV(DB.expenses)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `expenses-${now()}.csv`;
    link.click();
  } catch (error) {
    console.error("Could not export expenses.", error);
    toast(`Could not export expenses: ${error.message}`, "error");
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function importExpenses(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let imported;
    try { imported = validateDB({ ...DB, expenses: parseExpenseCSV(reader.result) }).expenses; }
    catch (error) { toast(`Expenses were not imported: ${error.message}`, "error"); return; }
    if (!confirm(uiTranslate("Replace all current expenses with the selected file?"))) return;
    const previous = DB;
    DB = { ...DB, expenses: imported };
    try { saveDB(); }
    catch (error) { DB = previous; toast(`Expenses were not imported: ${error.message}`, "error"); return; }
    navigate("Expenses");
    toast("Expenses imported", "success");
  };
  reader.onerror = () => toast("Could not read the selected expense file.", "error");
  reader.readAsText(file);
}

function purchaseLineHTML() {
  const product = DB.products[0];
  const packSize = product.packSize || 1;
  const unitPrice = product.boxCost ?? product.cost * packSize;
  return `<tr>
    <td><div class="document-scan-input"><input name="barcode" aria-label="Barcode" data-i18n-aria-label="Barcode" autocomplete="off" value="${escapeHTML(product.barcode || "")}"><button type="button" class="document-scan-button" data-scan-purchase-barcode aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M8 9v6m3-6v6m3-6v6m2-6v6"/></svg></button></div></td>
    <td><select name="productId" aria-label="Product" data-i18n-aria-label="Product" required>${DB.products.map((item) => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)}</option>`).join("")}</select></td>
    <td><input name="quantity" aria-label="Quantity (packs)" data-i18n-aria-label="Quantity (packs)" type="number" min="1" step="1" value="1" required></td>
    <td><input name="packSize" aria-label="Pack size (units)" data-i18n-aria-label="Pack size (units)" type="number" min="1" step="1" value="${packSize}" required></td>
    <td><input name="unitPrice" aria-label="Unit price per pack" data-i18n-aria-label="Unit price per pack" type="number" min=".01" step=".01" value="${unitPrice}" required></td>
    <td><output></output></td>
    <td><button type="button" class="btn btn-danger btn-sm purchase-remove" data-remove-purchase-item aria-label="Remove" data-i18n-aria-label="Remove" title="Remove" data-i18n-title="Remove">&times;</button></td>
  </tr>`;
}

function recordPurchaseInvoice(invoiceNumber, date, lines, location = "Store", vendor = "") {
  if (!invoiceNumber || !invoiceNumber.trim()) throw new Error("Invoice number is required.");
  if (!date) throw new Error("Date is required.");
  if (!PRODUCT_LOCATIONS.includes(location)) throw new Error("Choose a valid receiving location.");
  if (typeof vendor !== "string" || vendor.length > 200) throw new Error("Enter a valid vendor name.");
  if (!Array.isArray(lines) || !lines.length) throw new Error("A purchase needs at least one item.");
  let totalCents = 0;
  const stockByProduct = new Map();
  const items = lines.map((line) => {
    const product = DB.products.find((item) => item.id === line.productId);
    if (!product) throw new Error("Choose a valid product.");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 ||
        !Number.isSafeInteger(line.packSize) || line.packSize < 1) throw new Error("Quantity and pack size must be positive whole numbers.");
    if (!Number.isFinite(line.unitPrice) || line.unitPrice <= 0 ||
        !Number.isSafeInteger(Math.round(line.unitPrice * 100)) ||
        Math.abs(line.unitPrice * 100 - Math.round(line.unitPrice * 100)) > 1e-7) throw new Error("Unit price must be a valid amount greater than zero.");
    const pieces = line.quantity * line.packSize;
    const lineCents = line.quantity * Math.round(line.unitPrice * 100);
    if (!Number.isSafeInteger(pieces) || !Number.isSafeInteger(lineCents) ||
        !Number.isSafeInteger(totalCents + lineCents)) throw new Error("The purchase is outside the supported range.");
    totalCents += lineCents;
    const stock = (stockByProduct.get(product.id) || 0) + pieces;
    if (!Number.isSafeInteger(stock) || !Number.isSafeInteger(product.stock + stock) ||
        !Number.isSafeInteger(product.stockByLocation[location] + stock)) throw new Error("The resulting stock level is outside the supported range.");
    stockByProduct.set(product.id, stock);
    return { productId: product.id, name: product.name, quantity: line.quantity, packSize: line.packSize, unitPrice: line.unitPrice, location };
  });
  for (const [productId, quantity] of stockByProduct) {
    recordStockMovement(DB.products.find((product) => product.id === productId), "Purchase", quantity, date, location);
  }
  DB.transactions.push({ id: uid("TX"), date, type: "Purchase", amount: totalCents / 100,
    note: "", invoiceNumber: invoiceNumber.trim(), vendor: vendor.trim(), location, items });
}

let invoiceOCRPromise;
function loadInvoiceOCR() {
  if (typeof Tesseract !== "undefined") return Promise.resolve(Tesseract);
  if (!invoiceOCRPromise) {
    invoiceOCRPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      script.onload = () => typeof Tesseract === "undefined"
        ? reject(new Error("OCR engine did not initialize."))
        : resolve(Tesseract);
      script.onerror = () => {
        invoiceOCRPromise = null;
        reject(new Error("Could not load the OCR engine. Check your internet connection and try again."));
      };
      document.head.appendChild(script);
    });
  }
  return invoiceOCRPromise;
}

function parseInvoiceOCR(text) {
  const lines = String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const normalized = lines.join("\n");
  const date = parseInvoiceDate(normalized) || now();
  const descriptionLine = lines.find((line) => /^description\s*[:#-]\s*\S/i.test(line)) ||
    lines.find((line) => /^(?:vendor|supplier|merchant)\s*[:#-]\s*\S/i.test(line));
  const description = (descriptionLine
    ? descriptionLine.replace(/^(?:description|vendor|supplier|merchant)\s*[:#-]\s*/i, "")
    : lines.find((line) => !/^(?:invoice|receipt|tax invoice|date|tel|phone|email|www\.|https?:)/i.test(line) &&
      !/(?:invoice|receipt)\s*(?:no|number|#)\s*[:#-]?\s*\w+/i.test(line) && line.length > 2)) || "";
  const category = inferExpenseCategory(normalized);
  const amount = parseInvoiceAmount(lines);
  return { date, description, category, amount: amount ?? "" };
}

function parsePurchaseInvoiceOCR(text) {
  const lines = String(text).split(/\r?\n/);
  const numberLine = lines.find((line) => /\b(?:invoice|inv)\s*(?:number\b|no\b\.?|#)\s*[:#-]?\s*[a-z0-9]/i.test(line));
  const number = numberLine?.match(/\b(?:invoice|inv)\s*(?:number\b|no\b\.?|#)\s*[:#-]?\s*([a-z0-9][a-z0-9/_-]*)/i);
  const dateLine = lines.find((line) => /\binvoice\s+date\b/i.test(line) && parseInvoiceDate(line)) ||
    lines.find((line) => /^\s*date\b/i.test(line) && parseInvoiceDate(line));
  return { invoiceNumber: number?.[1] || "", date: dateLine ? parseInvoiceDate(dateLine) : "" };
}

function parseInvoiceDate(text) {
  const iso = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (iso) return validInvoiceDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = /\b(\d{1,2})[/. -](\d{1,2})[/. -](20\d{2})\b/.exec(text);
  if (numeric) return validInvoiceDate(Number(numeric[3]), Number(numeric[1]), Number(numeric[2]));
  const named = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/i.exec(text);
  if (named) {
    const month = new Date(`${named[1]} 1, ${named[3]}`).getMonth() + 1;
    return validInvoiceDate(Number(named[3]), month, Number(named[2]));
  }
  return "";
}

function validInvoiceDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseInvoiceAmount(lines) {
  const amountPattern = /(?:[$€£]\s*)?\(?-?\d[\d,]*(?:\.\d{2})\)?/g;
  const preferred = lines.filter((line) => /\b(?:grand\s+total|invoice\s+total|amount\s+due|balance\s+due|total\s+due|total)\b/i.test(line));
  for (const line of [...preferred].reverse()) {
    const matches = [...line.matchAll(amountPattern)];
    if (matches.length) {
      const value = Number(matches.at(-1)[0].replace(/[$€£,\s()]/g, ""));
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  const values = lines.filter((line) => !/\b(?:date|invoice|receipt|phone|tel|fax|tax\s+id)\b/i.test(line))
    .flatMap((line) => [...line.matchAll(amountPattern)].map((match) =>
    Number(match[0].replace(/[$€£,\s()]/g, ""))))
    .filter((value) => Number.isFinite(value) && value > 0);
  return values.length ? Math.max(...values) : null;
}

function inferExpenseCategory(text) {
  const explicit = /\bcategory\s*[:=-]\s*(operations|utilities|payroll|marketing|other)\b/i.exec(text);
  if (explicit) return explicit[1][0].toUpperCase() + explicit[1].slice(1).toLowerCase();
  const lower = text.toLowerCase();
  if (/\b(?:electricity|water bill|internet|utility|utilities|gas bill)\b/.test(lower)) return "Utilities";
  if (/\b(?:salary|payroll|wages)\b/.test(lower)) return "Payroll";
  if (/\b(?:advertising|marketing|promotion)\b/.test(lower)) return "Marketing";
  if (/\b(?:office|supplies|maintenance|rent|operations)\b/.test(lower)) return "Operations";
  return "Other";
}

function recordPurchase(product, quantity, unitCost, date = now(), location = "Store") {
  if (!product || !DB.products.some((item) => item.id === product.id)) throw new Error("Choose a valid product.");
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("Quantity must be a valid whole number.");
  if (!Number.isFinite(unitCost) || unitCost <= 0 ||
      !Number.isSafeInteger(Math.round(unitCost * 100)) ||
      Math.abs(unitCost * 100 - Math.round(unitCost * 100)) > 1e-7) {
    throw new Error("Cost per piece must be a valid amount greater than zero.");
  }
  const totalCents = Math.round(unitCost * 100) * quantity;
  if (!Number.isSafeInteger(totalCents)) throw new Error("The purchase total is outside the supported range.");
  recordStockMovement(product, "Purchase", quantity, date, location);
  DB.transactions.push({
    id: uid("TX"), date, type: "Purchase", amount: totalCents / 100,
    note: product.name, productId: product.id, quantity, location
  });
}
