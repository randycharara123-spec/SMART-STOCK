function renderInvoices(container) {
  const invoices = overviewMonthFilter ? DB.invoices.filter((invoice) => invoice.date.startsWith(`${overviewMonthFilter}-`)) : DB.invoices;
  container.innerHTML = `
    <div class="panel"><div class="panel-header section-header document-header"><div class="section-header-actions"><button class="btn" id="addInvoiceBtn" data-i18n="Create Invoice">Create Invoice</button><h2 data-i18n="Invoices">Invoices</h2></div><span class="badge badge-blue" id="invoiceRecordCount" data-i18n="{{count}} records" data-i18n-param-count="${invoices.length}">${invoices.length} records</span></div>
      <div class="panel-body">
        ${overviewMonthFilter ? `<div class="overview-filter"><span data-i18n="Showing live records for {{month}}" data-i18n-param-month="${overviewMonthFilter}">Showing live records for ${overviewMonthFilter}</span><button type="button" class="btn btn-secondary btn-sm" id="clearInvoiceMonth" data-i18n="Clear month filter">Clear month filter</button></div>` : ""}
        <div class="document-tabs" role="tablist" aria-label="Invoice status" data-i18n-aria-label="Invoice status">
          ${["All", "Draft", "Sent", "Paid"].map((status) => `<button type="button" role="tab" class="document-tab ${status === "All" ? "active" : ""}" aria-selected="${status === "All"}" data-invoice-status="${status}" data-i18n="${status}">${status}</button>`).join("")}
        </div>
        <div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Customer">Customer</th><th data-i18n="Date">Date</th><th data-i18n="Status">Status</th><th data-i18n="Currency">Currency</th><th class="text-right" data-i18n="Total">Total</th><th></th></tr></thead>
      <tbody id="invoiceRowsList">${invoices.slice().reverse().map((invoice) => `
        <tr data-invoice-status="${escapeHTML(invoice.status)}"><td><strong>${escapeHTML(invoice.number)}</strong></td><td>${escapeHTML(invoice.customer)}</td><td>${formatDate(invoice.date)}</td>
        <td><span class="badge ${invoice.status === "Paid" ? "badge-green" : "badge-yellow"}" data-i18n="${escapeHTML(invoice.status)}">${escapeHTML(invoice.status)}</span></td>
        <td>${escapeHTML(invoice.currency || "USD")}</td>
        <td class="text-right">${money(invoice.total, invoice.currency)}</td><td><div class="document-row-actions">
        ${invoice.status === "Draft" ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-invoice="${escapeHTML(invoice.id)}" data-i18n="Edit">Edit</button>` : ""}
        <button type="button" class="btn btn-secondary btn-sm" data-view-invoice="${escapeHTML(invoice.id)}" data-i18n="View">View</button>
        <button type="button" class="btn btn-secondary btn-sm" data-print-invoice="${escapeHTML(invoice.id)}" data-i18n="Print">Print</button></div></td></tr>`).join("") ||
        `<tr><td colspan="7" class="empty" data-i18n="No invoices yet">No invoices yet</td></tr>`}</tbody></table></div></div>
    </div>`;
  document.getElementById("addInvoiceBtn").addEventListener("click", () => editInvoice());
  container.querySelectorAll("[data-edit-invoice]").forEach((button) => {
    button.addEventListener("click", () => editInvoice(button.dataset.editInvoice));
  });
  container.querySelector("#clearInvoiceMonth")?.addEventListener("click", () => {
    overviewMonthFilter = "";
    renderInvoices(container);
  });
  container.querySelectorAll("[data-print-invoice]").forEach((button) => {
    button.addEventListener("click", () => printDocument("invoice", button.dataset.printInvoice));
  });
  container.querySelectorAll("[data-view-invoice]").forEach((button) => {
    button.addEventListener("click", () => viewInvoice(button.dataset.viewInvoice));
  });
  container.querySelectorAll("[data-invoice-status].document-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      container.querySelectorAll("[data-invoice-status].document-tab").forEach((item) => {
        item.classList.toggle("active", item === tab);
        item.setAttribute("aria-selected", String(item === tab));
      });
      const status = tab.dataset.invoiceStatus;
      let count = 0;
      container.querySelectorAll("#invoiceRowsList tr[data-invoice-status]").forEach((row) => {
        const visible = status === "All" || row.dataset.invoiceStatus === status;
        row.hidden = !visible;
        if (visible) count += 1;
      });
      const countBadge = document.getElementById("invoiceRecordCount");
      countBadge.textContent = `${count} records`;
      countBadge.dataset.i18nParamCount = String(count);
    });
  });
}

function viewInvoice(id) {
  const invoice = DB.invoices.find((item) => item.id === id);
  if (!invoice) { toast("Invoice not found.", "error"); return; }
  const currency = invoice.currency || "USD";
  const totals = invoiceTotals(invoice.items, invoice.discountRate || 0, invoice.taxRate || 0);
  openModal(invoice.number, `<p><strong data-i18n="Customer">Customer</strong>: ${escapeHTML(invoice.customer)}<br>
    <strong data-i18n="Date">Date</strong>: ${formatDate(invoice.date)}<br>
    ${invoice.dueDate ? `<strong data-i18n="Due date">Due date</strong>: ${formatDate(invoice.dueDate)}<br>` : ""}
    <strong data-i18n="Status">Status</strong>: <span data-i18n="${escapeHTML(invoice.status)}">${escapeHTML(invoice.status)}</span><br>
    <strong data-i18n="Currency">Currency</strong>: ${escapeHTML(currency)}</p>
    <div class="table-wrap"><table><thead><tr><th data-i18n="Description">Description</th><th class="text-right" data-i18n="Quantity">Quantity</th><th class="text-right" data-i18n="Price">Price</th><th class="text-right" data-i18n="Total">Total</th></tr></thead><tbody>
    ${invoice.items.map((item) => `<tr><td>${escapeHTML(item.name)}</td><td class="text-right">${item.qty}</td><td class="text-right">${money(item.price, currency)}</td><td class="text-right">${money(item.qty * item.price, currency)}</td></tr>`).join("")}</tbody></table></div>
    <p><span data-i18n="Items Total">Items Total</span>: ${money(totals.itemsTotal, currency)}<br>
    <span data-i18n="Discount">Discount</span> (${invoice.discountRate || 0}%): ${money(totals.discount, currency)}<br>
    <span data-i18n="Tax">Tax</span> (${invoice.taxRate || 0}%): ${money(totals.tax, currency)}<br>
    <strong data-i18n="Total">Total</strong>: ${money(invoice.total, currency)}</p>`,
  `<button class="btn btn-secondary" data-close-modal data-i18n="Close">Close</button>`);
}

function invoiceTotals(items, discountRate, taxRate) {
  const itemsCents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
  const discountCents = Math.round(itemsCents * discountRate / 100);
  const taxCents = Math.round((itemsCents - discountCents) * taxRate / 100);
  return { itemsTotal: itemsCents / 100, discount: discountCents / 100,
    tax: taxCents / 100, total: (itemsCents - discountCents + taxCents) / 100 };
}

function invoiceStockQuantities(lines) {
  const quantities = new Map();
  lines.forEach(({ product, qty, location }) => {
    const stockLocation = location || product.location || "Store";
    if (!PRODUCT_LOCATIONS.includes(stockLocation)) throw new Error("Choose a valid stock location for each item.");
    if (!quantities.has(product.id)) quantities.set(product.id, new Map());
    const byLocation = quantities.get(product.id);
    byLocation.set(stockLocation, (byLocation.get(stockLocation) || 0) + qty);
  });
  for (const [id, byLocation] of quantities) {
    const product = lines.find((line) => line.product.id === id).product;
    for (const [location, qty] of byLocation) {
      if (!Number.isSafeInteger(qty) || qty > productStockAt(product, location)) {
        throw new Error(`The combined quantity for a product cannot exceed available stock at ${location}.`);
      }
    }
  }
  return quantities;
}

function invoiceCreditError(name, total, receipt = false) {
  const customer = DB.customers.find((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!customer || customer.allowCredit !== true) return receipt ? "Enable credit for this customer before saving a credit receipt." : "Enable credit for this customer before saving a sent invoice.";
  if (customer.creditLimit == null) return receipt ? "Set a credit limit for this customer before saving a credit receipt." : "Set a credit limit for this customer before saving a sent invoice.";
  const balance = Math.round(getCustomerLedger(customer.name).remaining * 100);
  const limit = Math.round(customer.creditLimit * 100);
  const amount = Math.round(total * 100);
  if (![balance, limit, amount, balance + amount].every(Number.isSafeInteger)) {
    return "Customer credit balance is outside the supported range.";
  }
  if (balance + amount > limit) return receipt ? "Receipt would exceed the customer's credit limit." : "Invoice would exceed the customer's credit limit.";
  return "";
}

function documentProductSearchMarkup() {
  return `<div class="document-product-search">
    <label class="sr-only" for="productSearch" data-i18n="Search products or barcode">Search products or barcode</label>
    <div class="pos-commandbar"><div class="search-field"><svg class="search-icon" aria-hidden="true" focusable="false"><use href="resource-icons.svg#search"></use></svg><input id="productSearch" type="search" autocomplete="off" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode">
      <button type="button" class="pos-scan-button" id="scanSearchBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M8 9v6m3-6v6m3-6v6m2-6v6"/></svg></button></div>
      <button type="button" class="btn" id="addDocumentProduct" data-i18n="Select">Select</button></div>
    <div id="documentProductResults" class="receipt-product-results" aria-label="Product search results" data-i18n-aria-label="Product search results"></div>
    <span id="documentProductSearchEmpty" class="muted" role="status" data-i18n="No products found" hidden>No products found</span>
    <div class="search-scanner hidden" id="searchBarcodeScanner"><video id="searchBarcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video><p id="searchBarcodeStatus" class="muted" role="status" data-i18n-live></p><button type="button" class="btn btn-secondary" id="stopSearchBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
  </div>`;
}

function documentItemsHeader() {
  return `<thead><tr><th data-i18n="Line">Line</th><th data-i18n="Barcode">Barcode</th><th data-i18n="Description">Description</th><th data-i18n="Pack">Pack</th><th data-i18n="Quantity">Quantity</th><th data-i18n="Price">Price</th><th data-i18n="Total Win">Total Win</th><th data-i18n="Location">Location</th><th data-i18n="Available">Available</th><th data-i18n="Total">Total</th><th data-i18n="Win Percentage">Win Percentage</th><th><span class="sr-only" data-i18n="Remove line">Remove line</span></th></tr></thead>`;
}

function activateDocumentRow(rows, row) {
  rows.querySelectorAll("tr").forEach((item) => item.classList.toggle("document-active-row", item === row));
  return row;
}

function setupDocumentProductSearch(form, addProduct) {
  const search = form.querySelector("#productSearch");
  const results = form.querySelector("#documentProductResults");
  const empty = form.querySelector("#documentProductSearchEmpty");
  let barcodeTimer;
  const matches = () => {
    const term = search.value.trim().toLowerCase();
    return term ? DB.products.filter((product) => [product.name, product.sku, product.category, product.barcode]
      .some((value) => (value || "").toLowerCase().includes(term))) : [];
  };
  const clear = () => { clearTimeout(barcodeTimer); search.value = ""; results.innerHTML = ""; empty.hidden = true; };
  const add = (product) => {
    if (!product) { toast("Choose a valid product.", "error"); return; }
    if (addProduct(product) !== false) { clear(); search.focus(); }
  };
  const addBarcode = (value) => {
    const found = DB.products.filter((product) => product.barcode && product.barcode.trim() === value.trim());
    if (found.length !== 1) { toast(found.length ? "Multiple products match this barcode." : "No product matches this barcode.", "error"); return; }
    add(found[0]);
  };
  search.addEventListener("input", (event) => {
    clearTimeout(barcodeTimer);
    const found = matches();
    results.innerHTML = found.map((product) => `<button type="button" data-document-product="${escapeHTML(product.id)}"><span aria-hidden="true">+</span> ${escapeHTML(product.name)}${product.sku ? ` (${escapeHTML(product.sku)})` : ""} — ${money(product.price)}</button>`).join("");
    empty.hidden = !search.value.trim() || found.length > 0;
    if (event?.isComposing) return;
    const value = search.value.trim();
    const barcodes = DB.products.filter((product) => product.barcode && product.barcode.trim() === value);
    const hasLongerBarcode = DB.products.some((product) => product.barcode &&
      product.barcode.trim().length > value.length && product.barcode.trim().startsWith(value));
    if (value && barcodes.length === 1 && !hasLongerBarcode) {
      barcodeTimer = setTimeout(() => {
        if (!search.disabled && search.value.trim() === value) addBarcode(value);
      }, 200);
    }
  });
  const addSearch = () => {
    const barcode = DB.products.filter((product) => product.barcode && product.barcode.trim() === search.value.trim());
    if (barcode.length) { addBarcode(search.value); return; }
    const found = matches();
    if (found.length === 1) add(found[0]);
    else toast(found.length ? "Choose a product from the search results." : "No products found", "error");
  };
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    addSearch();
  });
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-document-product]");
    if (button) add(DB.products.find((product) => product.id === button.dataset.documentProduct));
  });
  form.querySelector("#addDocumentProduct").addEventListener("click", addSearch);
  setupProductBarcodeScanner(form, true, addBarcode);
  return (enabled) => {
    if (!enabled) {
      clear();
      form.querySelector("#stopSearchBarcodeScanner").click();
    }
    search.disabled = !enabled;
    form.querySelector("#scanSearchBarcode").disabled = !enabled;
    form.querySelector("#addDocumentProduct").disabled = !enabled;
  };
}

function editInvoice(id = "") {
  const draft = id ? DB.invoices.find((invoice) => invoice.id === id && invoice.status === "Draft") : null;
  if (id && !draft) { toast("Draft invoice not found.", "error"); return; }
  if (!DB.products.length) {
    toast("Add a product before creating an invoice.", "error");
    return;
  }
  if (draft && draft.items.some((item) => !DB.products.some((product) => product.id === item.productId))) {
    toast("A product in this draft no longer exists.", "error");
    return;
  }
  openModal("New invoice", `
    <form id="invoiceForm" class="document-form" data-explicit-save>
      <section id="invoiceDetailsTab" class="invoice-section invoice-details" aria-labelledby="invoiceHeaderTitle">
        <h3 id="invoiceHeaderTitle" data-i18n="Invoice details">Invoice details</h3>
        <div class="form-grid form-grid-3">
          <div class="field"><label for="invoiceCustomer" data-i18n="Customer">Customer</label><input id="invoiceCustomer" name="customer" list="customerNames" required>
            <datalist id="customerNames">${DB.customers.map((customer) => `<option value="${escapeHTML(customer.name)}">`).join("")}</datalist></div>
          <div class="field"><label for="invoiceCustomerEmail" data-i18n="Customer email">Customer email</label><input id="invoiceCustomerEmail" name="customerEmail" type="email"></div>
          <div class="field"><label for="invoiceCustomerPhone" data-i18n="Customer phone">Customer phone</label><input id="invoiceCustomerPhone" name="customerPhone" type="tel"></div>
          <div class="field"><label for="invoiceNumber" data-i18n="Invoice number">Invoice number</label><input id="invoiceNumber" name="number" value="${nextDocumentNumber("INV", DB.invoices)}" required></div>
          <div class="field"><label for="invoiceCurrency" data-i18n="Currency">Currency</label><select id="invoiceCurrency" name="currency">${SUPPORTED_CURRENCIES.map((currency) => `<option value="${currency}" ${currency === "USD" ? "selected" : ""}>${currency}</option>`).join("")}</select></div>
          <div class="field"><label for="invoicePriceType" data-i18n="Price type">Price type</label><select id="invoicePriceType" name="priceType"><option value="Standard" data-i18n="Standard">Standard</option></select></div>
          <div class="field"><label for="invoiceDate" data-i18n="Date">Date</label><input id="invoiceDate" name="date" type="date" value="${now()}" required></div>
          <div class="field"><label for="invoiceDueDate" data-i18n="Due date">Due date</label><input id="invoiceDueDate" name="dueDate" type="date"></div>
          <div class="field"><label for="invoiceStatus" data-i18n="Status">Status</label><select id="invoiceStatus" name="status"><option value="Draft" data-i18n="Draft">Draft</option><option value="Sent" data-i18n="Sent">Sent</option><option value="Paid" data-i18n="Paid">Paid</option></select></div>
        </div>
        <p id="invoiceCreditStatus" class="muted" role="status" data-i18n-live></p>
      </section>
      <section id="invoiceItemsTab" class="invoice-section" aria-labelledby="invoiceItemsTitle">
        <h3 id="invoiceItemsTitle" data-i18n="Items">Items</h3>
        ${documentProductSearchMarkup()}
        <div class="table-wrap"><table class="invoice-items">${documentItemsHeader()}
          <tbody id="invoiceRows" data-enter-add="addInvoiceLine"></tbody></table></div>
        <button type="button" class="btn btn-secondary btn-sm" id="addInvoiceLine" data-i18n="Add item">Add item</button>
        <p class="muted" data-i18n="Choose a stock location for each invoice line.">Choose a stock location for each invoice line.</p>
        <p class="muted" data-i18n="Draft invoices do not affect stock. Sent and paid invoices deduct stock when saved.">Draft invoices do not affect stock. Sent and paid invoices deduct stock when saved.</p>
      </section>
      <section id="invoiceSummaryTab" class="invoice-section" aria-labelledby="invoiceSummaryTitle">
        <h3 id="invoiceSummaryTitle" data-i18n="Summary">Summary</h3>
        <div class="document-summary">
            <div class="field"><label data-i18n="Items Total">Items Total</label><strong id="invoiceItemsTotal"></strong></div>
            <div class="field"><label for="invoiceDiscount" data-i18n="Discount (%)">Discount (%)</label><input id="invoiceDiscount" name="discountRate" type="number" min="0" max="100" step=".01" value="0" required><span id="invoiceDiscountAmount"></span></div>
            <div class="field"><label for="invoiceTax" data-i18n="Tax (%)">Tax (%)</label><input id="invoiceTax" name="taxRate" type="number" min="0" max="100" step=".01" value="0" required><span id="invoiceTaxAmount"></span></div>
            <div class="field"><label data-i18n="Invoice total">Invoice total</label><strong id="invoiceTotal"></strong></div>
        </div>
        <p class="muted" data-i18n="Discount is applied first; tax is calculated on the discounted total.">Discount is applied first; tax is calculated on the discounted total.</p>
      </section>
    </form>`,
    `<button class="btn" id="saveInvoiceBtn" data-i18n="Save invoice">Save invoice</button><button type="button" class="btn btn-secondary btn-icon" id="printInvoiceBtn" aria-label="Print" data-i18n-aria-label="Print" title="Print" data-i18n-title="Print"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v7H6zM18 12h.01"></path></svg></button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);

  const form = document.getElementById("invoiceForm");
  const rows = document.getElementById("invoiceRows");
  let activeRow;
  const selectRowProduct = (row, product) => {
    row.querySelector(".invoice-product").value = product.id;
    row.querySelector(".invoice-barcode").textContent = product.barcode || "—";
    row.querySelector(".invoice-pack").textContent = product.packSize || "—";
    row.querySelector(".invoice-price").value = product.price;
    row.querySelector(".invoice-location").value = PRODUCT_LOCATIONS.includes(product.location) && productStockAt(product, product.location) > 0
      ? product.location : PRODUCT_LOCATIONS.find((place) => productStockAt(product, place) > 0) || product.location || "Store";
  };
  const updateCreditStatus = (total) => {
    const name = form.elements.customer.value.trim();
    const status = document.getElementById("invoiceCreditStatus");
    if (!name) { status.textContent = ""; return; }
    const customer = DB.customers.find((item) => item.name.trim().toLowerCase() === name.toLowerCase());
    if (!customer || customer.allowCredit !== true || customer.creditLimit == null) {
      status.textContent = invoiceCreditError(name, total);
      return;
    }
    const error = form.elements.status.value === "Sent" ? invoiceCreditError(name, total) : "";
    const currency = form.elements.currency?.value || "USD";
    status.textContent = error || `${uiTranslate("Credit Limit")}: ${money(customer.creditLimit, currency)}. ${uiTranslate("Remaining balance")}: ${money(getCustomerLedger(customer.name).remaining, currency)}.`;
  };
  const items = () => Array.from(rows.querySelectorAll("tr")).map((row) => {
    const product = DB.products.find((item) => item.id === row.querySelector(".invoice-product").value);
    return { product, qty: Number(row.querySelector(".invoice-qty").value), price: Number(row.querySelector(".invoice-price").value),
      location: row.querySelector(".invoice-location").value };
  });
  const update = () => {
    const currency = form.elements.currency?.value || "USD";
    const lines = items();
    rows.querySelectorAll("tr").forEach((row, index) => {
      const { product, qty, price, location } = lines[index];
      row.querySelector(".invoice-line-number").textContent = index + 1;
      const valid = product && Number.isSafeInteger(qty) && qty > 0 && Number.isFinite(price) && price >= 0;
      const total = valid ? Math.round(price * 100) * qty / 100 : 0;
      const win = valid ? Math.round((price - product.cost) * qty * 100) / 100 : 0;
      row.querySelector(".invoice-stock").textContent = product ? productStockAt(product, location) : "—";
      row.querySelector(".invoice-line-total").textContent = valid ? money(total, currency) : "—";
      row.querySelector(".invoice-win").textContent = valid ? money(win, currency) : "—";
      row.querySelector(".invoice-win-percent").textContent = valid && total ? `${(win / total * 100).toFixed(2)}%` : "—";
      row.querySelector(".invoice-remove").disabled = lines.length === 1;
    });
    const validLines = lines.filter(({ product, qty, price }) => product && Number.isSafeInteger(qty) && qty > 0 && Number.isFinite(price) && price >= 0);
    const discount = Number(form.elements.discountRate.value);
    const tax = Number(form.elements.taxRate.value);
    const totals = invoiceTotals(validLines, Number.isFinite(discount) && discount >= 0 && discount <= 100 ? discount : 0,
      Number.isFinite(tax) && tax >= 0 && tax <= 100 ? tax : 0);
    document.getElementById("invoiceItemsTotal").textContent = money(totals.itemsTotal, currency);
    document.getElementById("invoiceDiscountAmount").textContent = `− ${money(totals.discount, currency)}`;
    document.getElementById("invoiceTaxAmount").textContent = `+ ${money(totals.tax, currency)}`;
    document.getElementById("invoiceTotal").textContent = money(totals.total, currency);
    updateCreditStatus(totals.total);
  };
  const addLine = (selectedProduct = DB.products[0]) => {
    const row = document.createElement("tr");
    const firstProduct = selectedProduct;
    const defaultLocation = PRODUCT_LOCATIONS.includes(firstProduct.location) &&
      productStockAt(firstProduct, firstProduct.location) > 0
      ? firstProduct.location
      : PRODUCT_LOCATIONS.find((location) => productStockAt(firstProduct, location) > 0) || firstProduct.location || "Store";
    row.innerHTML = `<td class="invoice-line-number"></td><td class="invoice-barcode">${escapeHTML(firstProduct.barcode || "—")}</td>
      <td><select class="invoice-product" aria-label="Product" data-i18n-aria-label="Product" required>${DB.products.map((product) => `<option value="${escapeHTML(product.id)}" ${product.id === firstProduct.id ? "selected" : ""}>${escapeHTML(product.name)}</option>`).join("")}</select></td>
      <td class="invoice-pack">${escapeHTML(firstProduct.packSize || "—")}</td><td><input class="invoice-qty" aria-label="Quantity" data-i18n-aria-label="Quantity" type="number" min="1" step="1" value="1" required></td>
      <td><input class="invoice-price" aria-label="Price" data-i18n-aria-label="Price" type="number" min="0" step=".01" value="${firstProduct.price}" required></td>
      <td class="invoice-win"></td><td><select class="invoice-location" aria-label="Stock location" data-i18n-aria-label="Stock location">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}" ${location === defaultLocation ? "selected" : ""}>${location}</option>`).join("")}</select></td><td class="invoice-stock"></td>
      <td class="invoice-line-total"></td><td class="invoice-win-percent"></td>
      <td><button type="button" class="btn btn-secondary btn-sm invoice-remove" aria-label="Remove item" data-i18n-aria-label="Remove item" data-i18n="Remove">Remove</button></td>`;
    rows.appendChild(row);
    activeRow = activateDocumentRow(rows, row);
    update();
  };
  rows.addEventListener("focusin", (event) => {
    const row = event.target.closest("tr");
    if (row) activeRow = activateDocumentRow(rows, row);
  });
  rows.addEventListener("change", (event) => {
    if (event.target.matches(".invoice-product")) {
      const product = DB.products.find((item) => item.id === event.target.value);
      if (product) {
        const row = event.target.closest("tr");
        selectRowProduct(row, product);
      }
    }
    update();
  });
  rows.addEventListener("input", update);
  rows.addEventListener("click", (event) => {
    if (event.target.closest(".invoice-remove") && rows.children.length > 1) {
      const row = event.target.closest("tr");
      if (row === activeRow) activeRow = activateDocumentRow(rows, row.nextElementSibling || row.previousElementSibling);
      row.remove();
      update();
    }
  });
  document.getElementById("addInvoiceLine").addEventListener("click", () => addLine());
  form.elements.discountRate.addEventListener("input", update);
  form.elements.taxRate.addEventListener("input", update);
  form.elements.status.addEventListener("change", update);
  form.elements.currency?.addEventListener("change", update);
  form.elements.customer.addEventListener("input", update);
  form.elements.customer.addEventListener("change", () => {
    const customer = DB.customers.find((item) => item.name.trim().toLowerCase() === form.elements.customer.value.trim().toLowerCase());
    if (customer) {
      form.elements.customerEmail.value = customer.email;
      form.elements.customerPhone.value = customer.phone;
    } else {
      form.elements.customerEmail.value = "";
      form.elements.customerPhone.value = "";
    }
    update();
  });
  if (draft) {
    ["customer", "customerEmail", "customerPhone", "number", "currency", "priceType", "date", "dueDate", "status", "discountRate", "taxRate"].forEach((key) => {
      if (form.elements[key] && draft[key] != null) form.elements[key].value = draft[key];
    });
    draft.items.forEach((item) => {
      addLine(DB.products.find((product) => product.id === item.productId));
      const row = rows.lastElementChild;
      row.querySelector(".invoice-qty").value = item.qty;
      row.querySelector(".invoice-price").value = item.price;
      row.querySelector(".invoice-location").value = item.location || "Store";
    });
    if (!draft.items.length) addLine();
    update();
  } else addLine();
  setupDocumentProductSearch(form, (product) => {
    selectRowProduct(activeRow, product);
    update();
  });

  const prepareInvoice = () => {
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const number = data.number.trim();
    const customer = data.customer.trim();
    if (!number || !customer) {
      toast("Invoice number and customer are required.", "error");
      return;
    }
    if (data.dueDate && data.dueDate < data.date) {
      toast("Due date cannot be before the invoice date.", "error");
      return;
    }
    if (DB.invoices.some((invoice) => invoice.id !== id && invoice.number.trim().toLowerCase() === number.toLowerCase())) {
      toast("That invoice number is already in use.", "error");
      return;
    }
    const lines = items();
    if (lines.some(({ product, qty, price }) => !product || !Number.isSafeInteger(qty) || qty < 1 || !Number.isFinite(price) || price < 0)) {
      toast("Choose valid products, prices, and whole-number quantities.", "error");
      return;
    }
    const totals = invoiceTotals(lines, Number(data.discountRate), Number(data.taxRate));
    if (!Number.isSafeInteger(Math.round(totals.itemsTotal * 100)) || !Number.isSafeInteger(Math.round(totals.total * 100))) {
      toast("Invoice total is outside the supported range.", "error");
      return;
    }
    if (data.status === "Sent") {
      const error = invoiceCreditError(customer, totals.total);
      if (error) { toast(error, "error"); return; }
    }
    let quantities;
    if (data.status !== "Draft") {
      try {
        quantities = invoiceStockQuantities(lines);
      } catch (error) {
        toast(error.message, "error");
        return;
      }
    }
    const invoice = {
      id: draft?.id || uid("INV"), number, customer, customerEmail: data.customerEmail.trim(), customerPhone: data.customerPhone.trim(),
      currency: data.currency || "USD", priceType: data.priceType, date: data.date, dueDate: data.dueDate, status: data.status,
      discountRate: Number(data.discountRate), taxRate: Number(data.taxRate), taxAmount: totals.tax,
      items: lines.map(({ product, qty, price, location }) => ({ productId: product.id, name: product.name, qty, price, cost: product.cost, location })),
      total: totals.total
    };
    return { data, customer, invoice, totals, quantities };
  };
  document.getElementById("printInvoiceBtn").addEventListener("click", () => {
    const prepared = prepareInvoice();
    if (!prepared) return;
    try {
      printSalesDocument("Invoice", prepared.invoice, prepared.totals, prepared.invoice.total);
    } catch (error) {
      console.error("Could not print invoice.", error);
      toast("Could not print invoice.", "error");
    }
  });
  document.getElementById("saveInvoiceBtn").addEventListener("click", () => {
    const prepared = prepareInvoice();
    if (!prepared) return;
    const { data, customer, invoice, quantities } = prepared;
    const previous = JSON.parse(JSON.stringify(DB));
    try {
      if (data.status !== "Draft") quantities.forEach((byLocation, id) =>
        byLocation.forEach((qty, location) => recordStockMovement(DB.products.find((product) => product.id === id), "Invoice", qty, data.date, location)));
      if (!DB.customers.some((item) => item.name.trim().toLowerCase() === customer.toLowerCase())) {
        DB.customers.push({ id: uid("C"), name: customer, email: data.customerEmail.trim(), phone: data.customerPhone.trim() });
      }
      if (draft) {
        const index = DB.invoices.findIndex((entry) => entry.id === draft.id && entry.status === "Draft");
        if (index < 0) throw new Error("Draft invoice is no longer available.");
        DB.invoices[index] = invoice;
      } else DB.invoices.push(invoice);
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Invoice could not be saved: ${error.message}`, "error");
      return;
    }
    closeModal();
    navigate("invoices");
    toast("Invoice saved", "success");
  });
}
