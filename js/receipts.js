function formatReceipt(receipt) {
  if (receipt.kind === "invoicePayment") return formatPaymentReceipt(receipt);
  const lines = [
    `Receipt: ${receipt.number}`,
    `Date: ${receipt.timestamp ? new Date(receipt.timestamp).toLocaleString() : formatDate(receipt.date)}`,
    `Customer: ${receipt.customer || "Walk-in customer"}`,
    `Payment method: ${receipt.paymentMethod}`
  ];
  if (receipt.items) {
    lines.push("", "Items:");
    receipt.items.forEach((item) => lines.push(`${item.name} | ${item.qty} x ${money(item.price)} = ${money(item.qty * item.price)}`));
  }
  lines.push("", `Total: ${money(receipt.amount)}`);
  if (receipt.signature) lines.push(`Signature: ${receipt.signature}`);
  return lines.join("\n");
}

function printSaleReceipt(receipt) {
  document.getElementById("receiptPrintArea").textContent = formatReceipt(receipt);
  document.body.classList.add("printing-receipt");
  try { window.print(); } finally { document.body.classList.remove("printing-receipt"); }
}

function renderReceipts(container) {
  const items = [];
  container.innerHTML = `
    <div class="panel pos-panel">
      <div class="panel-header"><h2 data-i18n="New sale">New sale</h2></div>
      <div class="panel-body">
        <form id="receiptForm" class="form-grid pos-form">
          <div class="field full"><label for="receiptProductSearch" data-i18n="Search products or barcode">Search products or barcode</label>
            <input id="receiptProductSearch" type="search" autocomplete="off" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode">
            <label for="receiptProduct" data-i18n="Select product">Select product</label><div class="barcode-input">
            <select id="receiptProduct"><option value="" data-i18n="Select product">Select product</option>${DB.products.map((p) => `<option value="${escapeHTML(p.id)}">${escapeHTML(p.name)}${p.sku ? ` (${escapeHTML(p.sku)})` : ""}</option>`).join("")}</select>
            <button type="button" class="btn btn-secondary" id="addReceiptProduct" data-i18n="Add product">Add product</button></div>
            <span id="receiptProductSearchEmpty" class="muted" role="status" data-i18n="No products found" ${DB.products.length ? "hidden" : ""}>No products found</span></div>
          <div class="field full"><label for="productSearch" data-i18n="Barcode">Barcode</label><div class="barcode-input">
            <input id="productSearch" autocomplete="off"><button type="button" class="btn btn-secondary" id="addReceiptBarcode" data-i18n="Add">Add</button>
            <button type="button" class="btn btn-secondary" id="scanSearchBarcode" data-i18n="Scan barcode with camera">Scan barcode with camera</button></div></div>
          <div class="field full hidden" id="searchBarcodeScanner"><video id="searchBarcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video>
            <p id="searchBarcodeStatus" class="muted" role="status" data-i18n-live></p><button type="button" class="btn btn-secondary" id="stopSearchBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
          <div class="field full pos-cart"><div class="table-wrap"><table><thead><tr><th data-i18n="Product">Product</th><th data-i18n="Quantity">Quantity</th><th data-i18n="Source location">Source location</th><th data-i18n="Price">Price</th><th data-i18n="Total">Total</th><th></th></tr></thead><tbody id="receiptItems"></tbody></table></div>
            <strong class="pos-total"><span data-i18n="Total">Total</span> <span id="receiptTotal" aria-live="polite"></span></strong></div>
          <div class="field"><label for="receiptCustomer" data-i18n="Customer (optional)">Customer (optional)</label><select id="receiptCustomer" name="customer">
            <option value="" data-i18n="Walk-in customer">Walk-in customer</option>${DB.customers.map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="receiptPaymentMethod" data-i18n="Payment method">Payment method</label><select id="receiptPaymentMethod" name="paymentMethod" required>
            <option value="Cash" data-i18n="Cash">Cash</option><option value="Visa" data-i18n="Visa">Visa</option><option value="Crypto" data-i18n="Crypto">Crypto</option><option value="Credit" data-i18n="Credit">Credit</option></select></div>
          <p class="field full muted pos-note" data-i18n="Credit sales require an approved customer. Visa and Crypto payments must be completed separately.">Credit sales require an approved customer. Visa and Crypto payments must be completed separately.</p>
          <div class="field full pos-checkout"><label class="pos-skip-print"><input id="skipReceiptPrint" type="checkbox"><span data-i18n="Skip printing">Skip printing</span></label>
            <button class="btn pos-save" type="submit" data-i18n="Save and Print">Save and Print</button></div>
        </form>
        <details class="receipt-payment"><summary data-i18n="Record account payment">Record account payment</summary>
          <p class="muted" data-i18n="Receipts credit the customer's account on the receipt date. They do not mark invoices as paid or change accounting totals.">Receipts credit the customer's account on the receipt date. They do not mark invoices as paid or change accounting totals.</p>
          <form id="accountPaymentForm" class="form-grid">
            <div class="field"><label for="paymentDate" data-i18n="Date">Date</label><input id="paymentDate" name="date" type="date" value="${now()}" required></div>
            <div class="field"><label for="paymentCustomer" data-i18n="Customer">Customer</label><select id="paymentCustomer" name="customer" required><option value="" data-i18n="Select customer">Select customer</option>${DB.customers.map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("")}</select></div>
            <div class="field"><label for="paymentAmount" data-i18n="Amount paid (USD)">Amount paid (USD)</label><input id="paymentAmount" name="amount" type="number" min=".01" step=".01" required></div>
            <div class="field"><label for="paymentMethod" data-i18n="Payment method">Payment method</label><select id="paymentMethod" name="paymentMethod" required><option value="Cash" data-i18n="Cash">Cash</option><option value="Card" data-i18n="Card">Card</option><option value="Bank transfer" data-i18n="Bank transfer">Bank transfer</option><option value="Other" data-i18n="Other">Other</option></select></div>
            <div class="field full"><label for="paymentSignature" data-i18n="Signature (typed name)">Signature (typed name)</label><input id="paymentSignature" name="signature" required></div>
            <div class="field full"><div><button class="btn" type="submit" data-i18n="Save receipt">Save receipt</button></div></div>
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
          return `<tr><td>${escapeHTML(r.number)}</td><td>${escapeHTML(r.timestamp ? new Date(r.timestamp).toLocaleString() : formatDate(r.date))}</td><td>${r.customer ? escapeHTML(r.customer) : '<span data-i18n="Walk-in customer">Walk-in customer</span>'}</td><td data-i18n="${escapeHTML(r.paymentMethod)}">${escapeHTML(r.paymentMethod)}</td><td class="text-right">${money(r.amount)}</td>
            <td><div class="receipt-actions"><button type="button" class="btn btn-secondary btn-sm" data-print-receipt="${escapeHTML(r.id)}" data-i18n="Print">Print</button>
            <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(text)}" data-i18n="WhatsApp">WhatsApp</a>
            <a class="btn btn-secondary btn-sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Receipt ${r.number}`)}&amp;body=${encodeURIComponent(text)}" data-i18n="Email">Email</a></div></td></tr>`;
        }).join("") || `<tr><td colspan="6" class="empty" data-i18n="No sales or payments yet">No sales or payments yet</td></tr>`}</tbody></table></div></div>
    </div><pre id="receiptPrintArea" class="receipt-print"></pre>`;

  const form = document.getElementById("receiptForm");
  const barcode = document.getElementById("productSearch");
  const productSearch = document.getElementById("receiptProductSearch");
  const productSelect = document.getElementById("receiptProduct");
  const rows = document.getElementById("receiptItems");
  const total = document.getElementById("receiptTotal");
  function renderItems() {
    rows.innerHTML = items.map((item, index) => `<tr><td>${escapeHTML(item.name)}</td><td><input class="receipt-qty" data-index="${index}" type="number" min="1" step="1" value="${item.qty}" aria-label="Quantity" data-i18n-aria-label="Quantity" required></td><td><select class="receipt-location" data-index="${index}" aria-label="Source location" data-i18n-aria-label="Source location">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}" ${location === item.location ? "selected" : ""}>${location} (${productStockAt(DB.products.find((product) => product.id === item.productId), location)})</option>`).join("")}</select></td><td>${money(item.price)}</td><td data-line-total="${index}">${money(item.price * item.qty)}</td><td><button type="button" class="btn btn-danger btn-sm" data-remove-item="${index}" data-i18n="Remove">Remove</button></td></tr>`).join("");
    total.textContent = money(items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0) / 100);
  }
  function addProduct(product) {
    const location = PRODUCT_LOCATIONS.includes(product.location) && productStockAt(product, product.location) > 0
      ? product.location : PRODUCT_LOCATIONS.find((place) => productStockAt(product, place) > 0) || product.location || "Store";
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
    if (addProduct(matches[0])) { barcode.value = ""; barcode.focus(); }
  }
  setupProductBarcodeScanner(form, true, addBarcode);
  productSearch.addEventListener("input", () => {
    const term = productSearch.value.trim().toLowerCase();
    const previous = productSelect.value;
    const matches = DB.products.filter((product) =>
      [product.name, product.sku, product.category, product.barcode].some((value) => (value || "").toLowerCase().includes(term)));
    productSelect.innerHTML = `<option value="" data-i18n="Select product">Select product</option>${matches.map((product) =>
      `<option value="${escapeHTML(product.id)}">${escapeHTML(product.name)}${product.sku ? ` (${escapeHTML(product.sku)})` : ""}</option>`).join("")}`;
    productSelect.value = matches.some((product) => product.id === previous) ? previous : term && matches.length === 1 ? matches[0].id : "";
    document.getElementById("receiptProductSearchEmpty").hidden = matches.length > 0;
  });
  productSearch.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  document.getElementById("addReceiptBarcode").addEventListener("click", () => addBarcode(barcode.value));
  document.getElementById("addReceiptProduct").addEventListener("click", () => {
    const product = DB.products.find((p) => p.id === productSelect.value);
    if (!product) { toast("Choose a valid product.", "error"); return; }
    if (addProduct(product)) barcode.focus();
  });
  barcode.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); addBarcode(barcode.value); }
  });
  rows.addEventListener("input", (event) => {
    if (!event.target.matches(".receipt-qty")) return;
    const qty = Number(event.target.value);
    if (!Number.isSafeInteger(qty) || qty < 1) return;
    const index = Number(event.target.dataset.index);
    items[index].qty = qty;
    rows.querySelector(`[data-line-total="${index}"]`).textContent = money(items[index].price * qty);
    total.textContent = money(items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0) / 100);
  });
  rows.addEventListener("change", (event) => {
    if (event.target.matches(".receipt-qty")) {
      const qty = Number(event.target.value);
      if (!Number.isSafeInteger(qty) || qty < 1) { toast("Quantity must be a valid whole number.", "error"); renderItems(); return; }
      items[Number(event.target.dataset.index)].qty = qty;
    } else if (event.target.matches(".receipt-location")) {
      items[Number(event.target.dataset.index)].location = event.target.value;
    } else return;
    renderItems();
  });
  rows.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-item]");
    if (button) { items.splice(Number(button.dataset.removeItem), 1); renderItems(); }
  });
  renderItems();
  barcode.focus();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const customer = DB.customers.find((c) => c.id === data.customer);
    if (!["Cash", "Visa", "Crypto", "Credit"].includes(data.paymentMethod) || (data.customer && !customer)) { toast("Choose a valid customer and payment method.", "error"); return; }
    if (data.paymentMethod === "Credit" && !customer) { toast("Choose a customer for a credit sale.", "error"); return; }
    if (!items.length) { toast("Add at least one product.", "error"); return; }
    const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
    if (!Number.isSafeInteger(cents) || cents < 1) { toast("Receipt total must be a valid positive amount.", "error"); return; }
    const lines = items.map((item) => ({ ...item, product: DB.products.find((p) => p.id === item.productId) }));
    if (lines.some((line) => !line.product || !Number.isSafeInteger(line.qty) || line.qty < 1)) { toast("Choose valid products and quantities.", "error"); return; }
    if (data.paymentMethod === "Credit") {
      const error = invoiceCreditError(customer.name, cents / 100, true);
      if (error) { toast(error, "error"); return; }
    }
    let quantities;
    try { quantities = invoiceStockQuantities(lines); } catch (error) { toast(error.message, "error"); return; }
    const timestamp = new Date().toISOString(), date = timestamp.slice(0, 10);
    const receipt = { id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), date, timestamp, kind: "sale", customerId: customer?.id || "", customer: customer?.name || "", paymentMethod: data.paymentMethod, amount: cents / 100, signature: "", items };
    const previous = JSON.parse(JSON.stringify(DB));
    try {
      quantities.forEach((byLocation, id) =>
        byLocation.forEach((qty, location) => recordStockMovement(DB.products.find((p) => p.id === id), "Stock out", qty, date, location)));
      DB.receipts.push(receipt);
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Receipt could not be saved: ${error.message}`, "error");
      return;
    }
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
    const previous = DB;
    DB = { ...DB, receipts: [...DB.receipts, { id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), date: data.date, customer: customer.name, amount: Number(data.amount), paymentMethod: data.paymentMethod, signature }] };
    try { saveDB(); } catch (error) { DB = previous; return; }
    navigate("receipt"); toast("Receipt saved", "success");
  });
  container.querySelectorAll("[data-print-receipt]").forEach((button) => button.addEventListener("click", () => {
    const receipt = DB.receipts.find((r) => r.id === button.dataset.printReceipt);
    if (!receipt) { toast("Receipt not found.", "error"); return; }
    printSaleReceipt(receipt);
  }));
}
