function formatReceipt(receipt) {
  if (receipt.kind === "invoicePayment") return formatPaymentReceipt(receipt);
  const lines = [
    `${receipt.kind === "return" ? "Return receipt" : "Receipt"}: ${receipt.number}`,
    `Date: ${receipt.timestamp ? receipt.timestamp : formatDate(receipt.date)}`,
    `Customer: ${receipt.customer || "Walk-in customer"}`,
    `Payment method: ${receipt.paymentMethod}`
  ];
  if (receipt.invoiceNumber) lines.push(`Invoice number (reference): ${receipt.invoiceNumber}`);
  if (receipt.referenceNumber) lines.push(`Reference invoice number: ${receipt.referenceNumber}`);
  if (receipt.cardLast4) lines.push(`Card ending: ${receipt.cardLast4}`);
  if (receipt.cryptoAddress) lines.push(`Crypto address: ${receipt.cryptoAddress}`);
  if (receipt.items) {
    lines.push("", "Items:");
    receipt.items.forEach((item) => lines.push(`${item.name} | ${item.qty} x ${money(item.price)} = ${money((receipt.kind === "return" ? -1 : 1) * item.qty * item.price)}`));
  }
  lines.push("", `Total: ${money((receipt.kind === "return" ? -1 : 1) * receipt.amount)}`);
  if (receipt.signature) lines.push(`Signature: ${receipt.signature}`);
  return lines.join("\n");
}

function printSaleReceipt(receipt) {
  document.getElementById("receiptPrintArea").textContent = formatReceipt(receipt);
  document.body.classList.add("printing-receipt");
  try { window.print(); } finally { document.body.classList.remove("printing-receipt"); }
}

function nextCashSaleNumber(referenceNumber = "") {
  const references = DB.receipts.flatMap((receipt) => [
    { number: receipt.invoiceNumber || "" }, { number: receipt.referenceNumber || "" }
  ]);
  return nextDocumentNumber("CS", [...DB.invoices, ...references, { number: referenceNumber }]);
}

function renderReceipts(container) {
  const items = [];
  let mode = "sale";
  container.innerHTML = `
    <div class="panel pos-panel">
      <div class="panel-header pos-header"><h2 data-i18n="Cash Sales">Cash Sales</h2>
        <div id="receiptMode" class="mode-toggle" role="radiogroup" aria-label="Transaction mode" data-i18n-aria-label="Transaction mode">
          <label><input type="radio" name="receiptMode" value="sale" checked><span data-i18n="New sale">New sale</span></label>
          <label><input type="radio" name="receiptMode" value="return"><span data-i18n="Return Sale">Return Sale</span></label>
        </div></div>
      <div class="panel-body">
        <form id="receiptForm" class="form-grid pos-form" data-explicit-save>
          <div class="field full pos-details">
            <div class="field"><label for="receiptInvoiceNumber" data-i18n="Invoice number">Invoice number</label><input id="receiptInvoiceNumber" name="invoiceNumber" value="${escapeHTML(nextCashSaleNumber())}" readonly></div>
            <div class="field"><label for="receiptDate" data-i18n="Date">Date</label><input id="receiptDate" type="date" value="${now()}" readonly></div>
            <div class="field"><label id="receiptCustomerLabel" for="receiptCustomer" data-i18n="Customer (optional)">Customer (optional)</label><select id="receiptCustomer" name="customer">
              <option value="" data-i18n="Walk-in customer">Walk-in customer</option>${DB.customers.map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("")}</select></div>
          </div>
          <div class="field full pos-command">
            <label class="sr-only" for="productSearch" data-i18n="Search products or barcode">Search products or barcode</label>
            <div class="pos-commandbar">
              <button type="button" class="btn" id="addReceiptBarcode"><span aria-hidden="true">+</span><span data-i18n="Add">Add</span></button>
              <div class="search-field"><svg class="search-icon" aria-hidden="true" focusable="false"><use href="resource-icons.svg#search"></use></svg><input id="productSearch" type="search" autocomplete="off" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode">
                <button type="button" class="pos-scan-button" id="scanSearchBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M8 9v6m3-6v6m3-6v6m2-6v6"/></svg></button></div>
            </div>
            <div id="receiptProductResults" class="receipt-product-results" aria-label="Product search results" data-i18n-aria-label="Product search results"></div>
            <span id="receiptProductSearchEmpty" class="muted" role="status" data-i18n="No products found" hidden>No products found</span></div>
          <div class="field full hidden" id="searchBarcodeScanner"><video id="searchBarcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video>
            <p id="searchBarcodeStatus" class="muted" role="status" data-i18n-live></p><button type="button" class="btn btn-secondary" id="stopSearchBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
          <div class="field full pos-cart"><div class="table-wrap"><table><thead><tr><th data-i18n="Product">Product</th><th data-i18n="Quantity">Quantity</th><th data-i18n="Location">Location</th><th data-i18n="Price">Price</th><th data-i18n="Total">Total</th><th></th></tr></thead><tbody id="receiptItems"></tbody></table></div>
            <strong class="pos-total"><span data-i18n="Total">Total</span> <span id="receiptTotal" aria-live="polite"></span></strong></div>
          <details class="field full pos-created"><summary data-i18n="Invoice number (reference)">Invoice number (reference)</summary>
            <label class="sr-only" for="receiptInvoiceReference" data-i18n="Invoice number (reference)">Invoice number (reference)</label><input id="receiptInvoiceReference" name="referenceNumber" maxlength="100" autocomplete="off"></details>
          <details class="field full pos-created"><summary data-i18n="Created at (UTC)">Created at (UTC)</summary>
            <label class="sr-only" for="receiptCreatedAt" data-i18n="Created at (UTC)">Created at (UTC)</label><input id="receiptCreatedAt" type="text" placeholder="Recorded on save" data-i18n-placeholder="Recorded on save" readonly></details>
          <div class="field full" id="receiptVisaDetails" hidden><label for="receiptCardLast4" data-i18n="Card last 4 digits (optional)">Card last 4 digits (optional)</label><input id="receiptCardLast4" name="cardLast4" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" disabled>
            <span class="muted" data-i18n="Do not enter a full card number or security code.">Do not enter a full card number or security code.</span></div>
          <div class="field full" id="receiptCryptoDetails" hidden><label for="receiptCryptoAddress" data-i18n="Crypto address (optional)">Crypto address (optional)</label><input id="receiptCryptoAddress" name="cryptoAddress" maxlength="200" autocomplete="off" disabled></div>
          <p id="saleNote" class="field full muted pos-note" data-i18n="Credit sales require an approved customer. Visa and Crypto payments must be completed separately.">Credit sales require an approved customer. Visa and Crypto payments must be completed separately.</p>
          <p id="returnNote" class="field full muted" data-i18n="Returns are unlinked; verify the refund price and payment method. Returned items are added to the selected location." hidden>Returns are unlinked; verify the refund price and payment method. Returned items are added to the selected location.</p>
          <div class="field full pos-footer">
            <fieldset class="pos-payment"><legend data-i18n="Payment method">Payment method</legend><div id="receiptPaymentMethods" class="pos-payment-options">
              ${["Cash", "Visa", "Crypto", "Credit"].map((method) => `<label><input type="radio" name="paymentMethod" value="${method}" ${method === "Cash" ? "checked" : ""} required><span data-i18n="${method}">${method}</span></label>`).join("")}
            </div></fieldset>
            <div class="pos-checkout"><button class="btn pos-save" type="submit" data-i18n="Save and Print">Save and Print</button>
              <label class="pos-skip-print"><input id="skipReceiptPrint" type="checkbox"><span data-i18n="Skip printing">Skip printing</span></label></div></div>
        </form>
        <details class="receipt-payment"><summary data-i18n="Record account payment">Record account payment</summary>
          <form id="accountPaymentForm" class="account-payment-receipt" data-explicit-save>
            <header class="account-payment-heading"><div><strong>Trovox</strong><h3 data-i18n="Payment Receipt">Payment Receipt</h3></div><span class="badge badge-blue" data-i18n="Unlinked account payment">Unlinked account payment</span></header>
            <p class="muted" data-i18n="Receipts credit the customer's account on the receipt date. They do not mark invoices as paid or change accounting totals.">Receipts credit the customer's account on the receipt date. They do not mark invoices as paid or change accounting totals.</p>
            <div class="account-payment-fields">
            <div class="field"><label for="paymentDate" data-i18n="Date">Date</label><input id="paymentDate" name="date" type="date" value="${now()}" required></div>
            <div class="field"><label for="paymentCustomer" data-i18n="Customer">Customer</label><select id="paymentCustomer" name="customer" required><option value="" data-i18n="Select customer">Select customer</option>${DB.customers.map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("")}</select></div>
            <div class="field"><label for="paymentAmount" data-i18n="Amount paid (USD)">Amount paid (USD)</label><input id="paymentAmount" name="amount" type="number" min=".01" step=".01" required></div>
            <div class="field"><label for="paymentMethod" data-i18n="Payment method">Payment method</label><select id="paymentMethod" name="paymentMethod" required><option value="Cash" data-i18n="Cash">Cash</option><option value="Card" data-i18n="Card">Card</option><option value="Bank transfer" data-i18n="Bank transfer">Bank transfer</option><option value="Other" data-i18n="Other">Other</option></select></div>
            <div class="field full"><label for="paymentSignature" data-i18n="Signature (typed name)">Signature (typed name)</label><input id="paymentSignature" name="signature" required></div>
            </div><div class="account-payment-actions"><button class="btn btn-secondary" type="submit" value="save" data-i18n="Save receipt">Save receipt</button><button class="btn" type="submit" value="print" data-i18n="Save and print / PDF">Save and print / PDF</button></div>
          </form>
        </details>
      </div>
    </div>
    <div class="panel"><div class="panel-header"><h2 data-i18n="Cash Sales log">Cash Sales log</h2></div>
      <div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Date">Date</th><th data-i18n="Customer">Customer</th><th data-i18n="Payment method">Payment method</th><th class="text-right" data-i18n="Amount">Amount</th><th data-i18n="Actions">Actions</th></tr></thead>
        <tbody>${DB.receipts.slice().reverse().map((r) => {
          const text = formatReceipt(r);
          const customer = DB.customers.find((c) => c.id === r.customerId || c.name === r.customer);
          const email = customer?.email || "";
          return `<tr><td>${escapeHTML(r.number)}${r.kind === "return" ? ' — <span data-i18n="Return Sale">Return Sale</span>' : ""}</td><td>${escapeHTML(r.timestamp || formatDate(r.date))}</td><td>${r.customer ? escapeHTML(r.customer) : '<span data-i18n="Walk-in customer">Walk-in customer</span>'}</td><td data-i18n="${escapeHTML(r.paymentMethod)}">${escapeHTML(r.paymentMethod)}</td><td class="text-right">${money((r.kind === "return" ? -1 : 1) * r.amount)}</td>
            <td><div class="receipt-actions"><button type="button" class="btn btn-secondary btn-sm" data-print-receipt="${escapeHTML(r.id)}" data-i18n="Print">Print</button>
            <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(text)}" data-i18n="WhatsApp">WhatsApp</a>
            <a class="btn btn-secondary btn-sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Receipt ${r.number}`)}&amp;body=${encodeURIComponent(text)}" data-i18n="Email">Email</a></div></td></tr>`;
        }).join("") || `<tr><td colspan="6" class="empty" data-i18n="No sales or payments yet">No sales or payments yet</td></tr>`}</tbody></table></div></div>
    </div><pre id="receiptPrintArea" class="receipt-print"></pre><div id="paymentReceiptPrint" class="payment-receipt-print"></div>`;

  const form = document.getElementById("receiptForm");
  const productSearch = document.getElementById("productSearch");
  const productResults = document.getElementById("receiptProductResults");
  const rows = document.getElementById("receiptItems");
  const total = document.getElementById("receiptTotal");
  const modeToggle = document.getElementById("receiptMode");
  const modeInputs = () => container.querySelectorAll('input[name="receiptMode"]');
  const invoiceNumberInput = document.getElementById("receiptInvoiceNumber");
  const invoiceReference = document.getElementById("receiptInvoiceReference");
  invoiceReference.addEventListener("input", () => { invoiceNumberInput.value = nextCashSaleNumber(invoiceReference.value.trim()); });
  const customerSelect = document.getElementById("receiptCustomer");
  const customerLabel = document.getElementById("receiptCustomerLabel");
  const cardLast4 = document.getElementById("receiptCardLast4");
  const cryptoAddress = document.getElementById("receiptCryptoAddress");
  const updatePaymentFields = (method) => {
    document.getElementById("receiptVisaDetails").hidden = method !== "Visa";
    document.getElementById("receiptCryptoDetails").hidden = method !== "Crypto";
    cardLast4.disabled = method !== "Visa";
    cryptoAddress.disabled = method !== "Crypto";
    customerSelect.required = method === "Credit";
    const label = method === "Credit" ? "Customer" : "Customer (optional)";
    customerLabel.textContent = uiTranslate(label);
    customerLabel.setAttribute("data-i18n", label);
  };
  document.getElementById("receiptPaymentMethods").addEventListener("change", (event) => {
    if (event.target.name === "paymentMethod") updatePaymentFields(event.target.value);
  });
  updatePaymentFields("Cash");
  form.addEventListener("focusin", () => { document.getElementById("receiptDate").value = now(); });
  const updateTotal = () => {
    const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
    total.textContent = money((mode === "return" && cents ? -cents : cents) / 100);
  };
  function renderItems() {
    rows.innerHTML = !items.length ? `<tr class="pos-empty"><td colspan="6" class="empty" data-i18n="No items yet">No items yet</td></tr>` : items.map((item, index) => `<tr><td>${escapeHTML(item.name)}</td><td><input class="receipt-qty" data-index="${index}" type="number" min="1" step="1" value="${item.qty}" aria-label="Quantity" data-i18n-aria-label="Quantity" required></td><td><select class="receipt-location" data-index="${index}" aria-label="Location" data-i18n-aria-label="Location">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}" ${location === item.location ? "selected" : ""}>${location} (${productStockAt(DB.products.find((product) => product.id === item.productId), location)})</option>`).join("")}</select></td><td>${mode === "return" ? `<input class="receipt-price" data-index="${index}" type="number" min="0" step=".01" value="${item.price}" aria-label="Price" data-i18n-aria-label="Price" required>` : money(item.price)}</td><td data-line-total="${index}">${money((mode === "return" ? -1 : 1) * item.price * item.qty)}</td><td><button type="button" class="btn btn-secondary btn-sm btn-icon btn-icon-delete" data-remove-item="${index}" aria-label="Remove" data-i18n-aria-label="Remove" title="Remove" data-i18n-title="Remove"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg#delete"></use></svg></button></td></tr>`).join("");
    updateTotal();
  }
  modeToggle.addEventListener("change", (event) => {
    const next = event.target.value;
    const restore = () => modeInputs().forEach((input) => { input.checked = input.value === mode; });
    if (!["sale", "return"].includes(next) || next === mode) { restore(); return; }
    if (items.length && !confirm(uiTranslate("Switching mode clears the current items. Continue?"))) { restore(); return; }
    items.length = 0;
    mode = next;
    form.setAttribute("data-mode", mode);
    document.getElementById("returnNote").hidden = mode !== "return";
    document.getElementById("saleNote").hidden = mode === "return";
    clearProductSearch();
    renderItems();
    productSearch.focus();
  });
  function addProduct(product) {
    product = DB.products.find((item) => item.id === product.id);
    if (!product) { toast("Choose a valid product.", "error"); return false; }
    const available = (place) => productStockAt(product, place) -
      items.filter((item) => item.productId === product.id && item.location === place).reduce((sum, item) => sum + item.qty, 0);
    const location = mode === "return" ? (PRODUCT_LOCATIONS.includes(product.location) ? product.location : PRODUCT_LOCATIONS[0]) :
      PRODUCT_LOCATIONS.includes(product.location) && available(product.location) > 0
      ? product.location : PRODUCT_LOCATIONS.find((place) => available(place) > 0);
    if (!location) { toast("No stock available for this product.", "error"); return false; }
    const existing = items.find((item) => item.productId === product.id && item.location === location);
    const priceCents = Math.round(product.price * 100);
    if (!Number.isSafeInteger(priceCents) || priceCents < 0) { toast("Product price is outside the supported range.", "error"); return false; }
    if (existing) existing.qty += 1;
    else items.push({ productId: product.id, name: product.name, qty: 1, price: priceCents / 100, cost: product.cost, location });
    renderItems();
    return true;
  }
  function addBarcode(value) {
    const matches = DB.products.filter((p) => p.barcode && p.barcode.trim() === value.trim());
    if (matches.length !== 1) {
      toast(matches.length ? "Multiple products match this barcode." : "No product matches this barcode.", "error");
      return;
    }
    if (addProduct(matches[0])) { clearProductSearch(); productSearch.focus(); }
  }
  const matchingProducts = () => {
    const term = productSearch.value.trim().toLowerCase();
    return term ? DB.products.filter((product) =>
      [product.name, product.sku, product.category, product.barcode].some((value) => (value || "").toLowerCase().includes(term))) : [];
  };
  const clearProductSearch = () => {
    productSearch.value = "";
    productResults.innerHTML = "";
    document.getElementById("receiptProductSearchEmpty").hidden = true;
  };
  productSearch.addEventListener("input", () => {
    const matches = matchingProducts();
    productResults.innerHTML = matches.map((product) =>
      `<button type="button" data-receipt-product="${escapeHTML(product.id)}"><span aria-hidden="true">+</span> ${escapeHTML(product.name)}${product.sku ? ` (${escapeHTML(product.sku)})` : ""} — ${money(product.price)}</button>`).join("");
    document.getElementById("receiptProductSearchEmpty").hidden = !productSearch.value.trim() || matches.length > 0;
  });
  const addSearch = () => {
    const exactBarcodes = DB.products.filter((product) => product.barcode && product.barcode.trim() === productSearch.value.trim());
    if (exactBarcodes.length) { addBarcode(productSearch.value); return; }
    const matches = matchingProducts();
    if (matches.length === 1) {
      if (addProduct(matches[0])) clearProductSearch();
    } else {
      toast(matches.length ? "Choose a product from the search results." : "No products found", "error");
    }
  };
  productSearch.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    addSearch();
  });
  productResults.addEventListener("click", (event) => {
    const button = event.target.closest("[data-receipt-product]");
    if (!button) return;
    const product = DB.products.find((item) => item.id === button.dataset.receiptProduct);
    if (!product) { toast("Choose a valid product.", "error"); return; }
    if (addProduct(product)) { clearProductSearch(); productSearch.focus(); }
  });
  document.getElementById("addReceiptBarcode").addEventListener("click", addSearch);
  setupProductBarcodeScanner(form, true, addBarcode);
  const validCartChange = (index, changes) => {
    const lines = items.map((item, current) => ({
      ...item, ...(current === index ? changes : {}),
      product: DB.products.find((product) => product.id === item.productId)
    }));
    if (lines.some((line) => !line.product || !PRODUCT_LOCATIONS.includes(line.location))) return false;
    if (mode === "return") return true;
    try { invoiceStockQuantities(lines); return true; } catch (error) { return false; }
  };
  rows.addEventListener("input", (event) => {
    if (event.target.matches(".receipt-price")) {
      const price = Number(event.target.value), index = Number(event.target.dataset.index);
      if (event.target.value === "" || !Number.isSafeInteger(Math.round(price * 100)) || price < 0 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-7) {
        event.target.setCustomValidity(uiTranslate("Enter a valid price."));
        return;
      }
      event.target.setCustomValidity("");
      items[index].price = price;
      rows.querySelector(`[data-line-total="${index}"]`).textContent = money(-price * items[index].qty);
      updateTotal();
      return;
    }
    if (!event.target.matches(".receipt-qty")) return;
    const qty = Number(event.target.value);
    const index = Number(event.target.dataset.index);
    if (!Number.isSafeInteger(qty) || qty < 1) {
      event.target.setCustomValidity("");
      return;
    }
    if (!validCartChange(index, { qty })) {
      event.target.setCustomValidity(uiTranslate("The combined quantity for a product cannot exceed available stock."));
      return;
    }
    event.target.setCustomValidity("");
    items[index].qty = qty;
    rows.querySelector(`[data-line-total="${index}"]`).textContent = money((mode === "return" ? -1 : 1) * items[index].price * qty);
    updateTotal();
  });
  rows.addEventListener("change", (event) => {
    if (event.target.matches(".receipt-price")) {
      if (!event.target.validity.valid) { toast("Enter a valid price.", "error"); renderItems(); }
      return;
    } else if (event.target.matches(".receipt-qty")) {
      const qty = Number(event.target.value);
      const index = Number(event.target.dataset.index);
      if (!Number.isSafeInteger(qty) || qty < 1) { toast("Quantity must be a valid whole number.", "error"); renderItems(); return; }
      if (!validCartChange(index, { qty })) { toast("The combined quantity for a product cannot exceed available stock.", "error"); renderItems(); return; }
      items[index].qty = qty;
    } else if (event.target.matches(".receipt-location")) {
      const index = Number(event.target.dataset.index);
      if (!validCartChange(index, { location: event.target.value })) { toast("The combined quantity for a product cannot exceed available stock.", "error"); renderItems(); return; }
      items[index].location = event.target.value;
    } else return;
    renderItems();
  });
  rows.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-item]");
    if (button) { items.splice(Number(button.dataset.removeItem), 1); renderItems(); }
  });
  renderItems();
  productSearch.focus();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const customer = DB.customers.find((c) => c.id === data.customer);
    if (!["Cash", "Visa", "Crypto", "Credit"].includes(data.paymentMethod) || (data.customer && !customer)) { toast("Choose a valid customer and payment method.", "error"); return; }
    if (data.paymentMethod === "Credit" && !customer) { toast(mode === "return" ? "Choose a customer for a credit return." : "Choose a customer for a credit sale.", "error"); return; }
    const referenceNumber = (data.referenceNumber || "").trim();
    const invoiceNumber = nextCashSaleNumber(referenceNumber);
    const last4 = data.paymentMethod === "Visa" ? (data.cardLast4 || "").trim() : "";
    const address = data.paymentMethod === "Crypto" ? (data.cryptoAddress || "").trim() : "";
    if (referenceNumber.length > 100 || (last4 && !/^[0-9]{4}$/.test(last4)) || address.length > 200) {
      toast("Check the invoice number and payment details.", "error"); return;
    }
    if (!items.length) { toast("Add at least one product.", "error"); return; }
    const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
    if (!Number.isSafeInteger(cents) || cents < 1) { toast("Receipt total must be a valid positive amount.", "error"); return; }
    const lines = items.map((item) => ({ ...item, product: DB.products.find((p) => p.id === item.productId) }));
    if (lines.some((line) => !line.product || !Number.isSafeInteger(line.qty) || line.qty < 1)) { toast("Choose valid products and quantities.", "error"); return; }
    if (data.paymentMethod === "Credit" && mode === "sale") {
      const error = invoiceCreditError(customer.name, cents / 100, true);
      if (error) { toast(error, "error"); return; }
    }
    let quantities;
    if (lines.some((line) => !PRODUCT_LOCATIONS.includes(line.location) || !Number.isSafeInteger(Math.round(line.price * 100)) || line.price < 0 || Math.abs(line.price * 100 - Math.round(line.price * 100)) > 1e-7)) { toast("Choose valid products and quantities.", "error"); return; }
    if (mode === "sale") {
      try { quantities = invoiceStockQuantities(lines); } catch (error) { toast(error.message, "error"); return; }
    }
    const timestamp = new Date().toISOString(), date = timestamp.slice(0, 10);
    const receipt = { id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), date, timestamp, kind: mode, customerId: customer?.id || "", customer: customer?.name || "", paymentMethod: data.paymentMethod, invoiceNumber, referenceNumber, cardLast4: last4, cryptoAddress: address, amount: cents / 100, signature: "", items };
    const previous = JSON.parse(JSON.stringify(DB));
    try {
      if (mode === "return") lines.forEach((line) => recordStockMovement(line.product, "Stock in", line.qty, date, line.location));
      else quantities.forEach((byLocation, id) =>
        byLocation.forEach((qty, location) => recordStockMovement(DB.products.find((p) => p.id === id), "Stock out", qty, date, location)));
      DB.receipts.push(receipt);
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Receipt could not be saved: ${error.message}`, "error");
      return;
    }
    document.getElementById("receiptDate").value = date;
    document.getElementById("receiptCreatedAt").value = timestamp;
    const skipPrint = document.getElementById("skipReceiptPrint").checked;
    navigate("receipt");
    toast("Receipt saved", "success");
    if (!skipPrint) {
      try { printSaleReceipt(receipt); }
      catch (error) {
        console.error("Could not print receipt.", error);
        toast("Receipt saved, but printing failed. Use Print in the sales log.", "error");
      }
    }
  });
  document.getElementById("accountPaymentForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const payment = event.currentTarget;
    if (!payment.reportValidity()) return;
    const data = Object.fromEntries(new FormData(payment)), customer = DB.customers.find((c) => c.id === data.customer);
    const signature = data.signature.trim();
    if (!customer || !signature) { toast("Customer and signature are required.", "error"); return; }
    const receipt = { id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), date: data.date, customer: customer.name, amount: Number(data.amount), paymentMethod: data.paymentMethod, signature };
    const previous = DB;
    DB = { ...DB, receipts: [...DB.receipts, receipt] };
    try { saveDB(); } catch (error) { DB = previous; return; }
    navigate("receipt"); toast("Receipt saved", "success");
    if (event.submitter?.value === "print") {
      try { printPaymentReceipt({ ...receipt, kind: "manualPayment" }); }
      catch (error) {
        console.error("Could not print receipt.", error);
        toast("Receipt saved, but printing failed. Use Print in the sales log.", "error");
      }
    }
  });
  container.querySelectorAll("[data-print-receipt]").forEach((button) => button.addEventListener("click", () => {
    const receipt = DB.receipts.find((r) => r.id === button.dataset.printReceipt);
    if (!receipt) { toast("Receipt not found.", "error"); return; }
    printSaleReceipt(receipt);
  }));
}
