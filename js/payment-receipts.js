function paymentReceiptFields(receipt) {
  const invoice = receipt.invoiceId ? DB.invoices.find((entry) => entry.id === receipt.invoiceId) : null;
  const currency = receipt.currency || invoice?.currency || "USD";
  return [
    ["Receipt number", receipt.number],
    ["Date", formatDate(receipt.date)],
    ["Customer", receipt.customer],
    ["Email", receipt.customerEmail],
    ["Phone", receipt.customerPhone],
    ...(receipt.kind === "manualPayment" ? [["Invoice number", receipt.invoiceNumber],
      ["Allocation", "Unlinked account payment"]] : []),
    ...(receipt.kind === "invoicePayment" ? [
      ["Invoice number", receipt.invoiceNumber],
      ["Invoice date", formatDate(receipt.invoiceDate)],
      ["Invoice total", money(receipt.invoiceTotal, currency)],
      ...(receipt.invoiceTaxAmount != null ? [["Invoice tax", money(receipt.invoiceTaxAmount, currency)]] : []),
      ["Amount payable", money(receipt.amountPayable, currency)]
    ] : []),
    ["Amount paid", money(receipt.amount, currency)],
    ...(receipt.kind === "invoicePayment" ? [["Balance due", money(receipt.balanceDue, currency)],
      ["Settlement status", receipt.balanceDue === 0 ? "Fully settled" : "Partial"]] : []),
    ["Payment method", receipt.paymentMethod],
    ["Bank name", receipt.bankName],
    ["Bank account", receipt.bankAccount],
    ["Payment reference", receipt.bankReference],
    ["Check reference", receipt.checkReference],
    ["Check number", receipt.checkNumber],
    ["Card last 4 digits", receipt.cardLast4],
    ["Wallet ID", receipt.cryptoAddress],
    ["Network", receipt.cryptoNetwork],
    ["Notes", receipt.notes],
    ["Authorized online signature", receipt.signature]
  ].filter(([, value]) => value != null && value !== "");
}

function formatPaymentReceipt(receipt) {
  return ["PAYMENT RECEIPT", "", ...paymentReceiptFields(receipt).map(([label, value]) => `${label}: ${value}`)].join("\n");
}

function createInvoicePayment(data) {
  const invoiceNumber = (data.invoiceNumber || "").trim();
  if (!invoiceNumber || (!data.invoiceId && invoiceNumber.length > 100)) throw new Error("Enter a valid invoice number.");
  const invoice = data.invoiceId ? DB.invoices.find((entry) => entry.id === data.invoiceId) : null;
  if (data.invoiceId && (!invoice || invoice.status !== "Sent" ||
      invoice.number.trim().toLowerCase() !== invoiceNumber.toLowerCase())) throw new Error("Select an unpaid issued invoice.");
  if (!data.invoiceId && DB.invoices.some((entry) => entry.number.trim().toLowerCase() === invoiceNumber.toLowerCase())) {
    throw new Error("Select the matching invoice; existing invoices cannot be recorded manually.");
  }
  const customer = DB.customers.find((entry) => entry.id === data.customerId);
  if (!customer || (invoice && customer.name.trim().toLowerCase() !== invoice.customer.trim().toLowerCase())) {
    throw new Error("Select the account matching the invoice customer.");
  }
  const date = data.date;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date || (invoice && date < invoice.date)) {
    throw new Error("Payment date must be valid and not before the invoice date.");
  }
  if (!["Cash", "Card", "Crypto", "Check", "Bank transfer", "Other"].includes(data.paymentMethod)) throw new Error("Choose a valid payment method.");
  const amount = Number(data.amount), cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || Math.abs(amount * 100 - cents) > 1e-7) {
    throw new Error("Enter a valid payment amount.");
  }
  const payable = invoice ? invoiceBalanceCents(invoice) : null;
  if (invoice && (!Number.isSafeInteger(payable) || !Number.isSafeInteger(Math.round(invoice.total * 100)) ||
      Math.abs(invoice.total * 100 - Math.round(invoice.total * 100)) > 1e-7)) {
    throw new Error("Invoice balance is outside the supported range.");
  }
  if (invoice && cents > payable) throw new Error("Payment cannot exceed the invoice balance due.");
  const signature = data.signature.trim();
  if (!signature) throw new Error("Authorized signature is required.");
  const optionalText = (value, limit) => {
    const text = (value || "").trim();
    if (text.length > limit) throw new Error("Payment details are too long.");
    return text;
  };
  const bank = data.paymentMethod === "Bank transfer";
  const cardLast4 = data.paymentMethod === "Card" ? optionalText(data.cardLast4, 4) : "";
  if (cardLast4 && !/^[0-9]{4}$/.test(cardLast4)) throw new Error("Enter exactly four card digits.");
  const cryptoAddress = data.paymentMethod === "Crypto" ? optionalText(data.cryptoAddress, 200) : "";
  const cryptoNetwork = data.paymentMethod === "Crypto" ? optionalText(data.cryptoNetwork, 100) : "";
  const checkBankName = data.paymentMethod === "Check" ? optionalText(data.bankName, 100) : "";
  const checkNumber = data.paymentMethod === "Check" ? optionalText(data.checkNumber, 100) : "";
  if (data.paymentMethod === "Crypto" && !cryptoAddress) throw new Error("Wallet ID is required.");
  if (data.paymentMethod === "Crypto" && !cryptoNetwork) throw new Error("Crypto network is required.");
  if (data.paymentMethod === "Check" && (!checkBankName || !checkNumber)) throw new Error("Bank name and check number are required.");
  const attachment = ["Check", "Bank transfer"].includes(data.paymentMethod) ? data.attachment || "" : "";
  if (attachment && !validReceiptAttachment(attachment)) throw new Error("Invalid payment attachment.");
  return {
    id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), kind: invoice ? "invoicePayment" : "manualPayment",
    date, customer: customer.name, customerId: customer.id, invoiceNumber: invoice?.number || invoiceNumber,
    ...(invoice ? { invoiceId: invoice.id, invoiceDate: invoice.date, invoiceTotal: invoice.total,
      amountPayable: payable / 100, balanceDue: (payable - cents) / 100, invoiceTaxAmount: invoice.taxAmount || 0 } : {}),
    amount: cents / 100, paymentMethod: data.paymentMethod,
    currency: invoice?.currency || "USD",
    customerEmail: invoice?.customerEmail || customer.email || "", customerPhone: invoice?.customerPhone || customer.phone || "",
    bankName: bank ? optionalText(data.bankName, 100) : checkBankName, bankAccount: bank ? optionalText(data.bankAccount, 100) : "",
    bankReference: bank ? optionalText(data.bankReference, 100) : "",
    checkReference: bank ? optionalText(data.checkReference, 100) : "", cardLast4, cryptoAddress, cryptoNetwork, checkNumber,
    attachment, notes: optionalText(data.notes, 2000), signature
  };
}

function readPaymentAttachment(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 1024 * 1024) {
    return Promise.reject(new Error("Choose a JPEG, PNG or WebP image up to 1 MB."));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => validReceiptAttachment(reader.result) ? resolve(reader.result) : reject(new Error("Invalid payment attachment."));
    reader.onerror = () => reject(new Error("Could not read the payment attachment."));
    reader.onabort = () => reject(new Error("Payment attachment reading was interrupted."));
    reader.readAsDataURL(file);
  });
}

function printPaymentReceipt(receipt) {
  const fields = paymentReceiptFields(receipt).filter(([label]) => label !== "Authorized online signature" &&
    (receipt.kind !== "invoicePayment" || !["Amount payable", "Amount paid", "Balance due"].includes(label)));
  const currency = receipt.currency || DB.invoices.find((invoice) => invoice.id === receipt.invoiceId)?.currency || "USD";
  const totals = receipt.kind === "invoicePayment" ? `<table><thead><tr><th>Amount payable</th><th>Amount paid</th><th>Balance due</th></tr></thead><tbody><tr><td>${escapeHTML(money(receipt.amountPayable, currency))}</td><td>${escapeHTML(money(receipt.amount, currency))}</td><td>${escapeHTML(money(receipt.balanceDue, currency))}</td></tr></tbody></table>` : "";
  document.getElementById("paymentReceiptPrint").innerHTML = `<h1>Payment receipt</h1><dl>${fields.map(([label, value]) => `<dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd>`).join("")}</dl>${totals}<section><h2>Authorized Online Signature</h2><p>${escapeHTML(receipt.signature || "")}</p><small>Typed name; not independently verified.</small></section>`;
  document.body.classList.add("printing-payment-receipt");
  try { window.print(); } finally { document.body.classList.remove("printing-payment-receipt"); }
}

function renderPaymentReceipts(container) {
  const invoices = DB.invoices.filter((invoice) => invoice.status === "Sent" && invoiceBalanceCents(invoice) > 0);
  const receipts = DB.receipts.filter((receipt) => receipt.kind !== "sale" && receipt.kind !== "return").slice().reverse();
  container.innerHTML = `
    <div class="payment-receipt-intro">
      <h2 data-i18n="Payment Receipt">Payment Receipt</h2>
      <p class="muted" data-i18n="Choose an invoice to allocate payment, or enter a new number for an unlinked account payment.">Choose an invoice to allocate payment, or enter a new number for an unlinked account payment.</p>
    </div>
    <form id="invoicePaymentForm" class="payment-receipt-form" data-explicit-save>
      <section class="panel payment-receipt-card" aria-labelledby="paymentInvoiceHeading">
        <div class="panel-header payment-invoice-header"><h3 id="paymentInvoiceHeading" data-i18n="Invoice details">Invoice details</h3>
          <div class="field"><label for="invoicePaymentDate" data-i18n="Date">Date</label><input id="invoicePaymentDate" name="date" type="date" value="${now()}" required></div>
        </div>
        <div class="panel-body">
          <div class="payment-reference-row">
            <div class="field"><label for="paymentReceiptNumber" data-i18n="Receipt number">Receipt number</label>
              <input id="paymentReceiptNumber" name="receiptNumber" value="${escapeHTML(nextDocumentNumber("RCT", DB.receipts))}" readonly></div>
            <div class="field"><label for="paymentInvoiceSearch" data-i18n="Invoice number">Invoice number</label>
              <input id="paymentInvoiceSearch" name="invoiceNumber" type="search" required autocomplete="off" placeholder="Search invoice number or customer" data-i18n-placeholder="Search invoice number or customer" aria-describedby="paymentInvoiceSearchStatus paymentAllocationStatus"></div>
          </div>
          <div class="field payment-invoice-feedback">
            <input id="paymentInvoice" name="invoiceId" type="hidden">
            <div id="paymentInvoiceResults" class="receipt-product-results" aria-label="Matching invoices" data-i18n-aria-label="Matching invoices" hidden></div>
            <label id="paymentManualChoice" class="payment-manual-choice" hidden><input id="paymentUseManual" type="checkbox"> <span data-i18n="Use this number for an unlinked account payment">Use this number for an unlinked account payment</span></label>
            <span id="paymentInvoiceSearchStatus" class="muted" role="status"></span>
            <span id="paymentAllocationStatus" class="muted" data-i18n="Without a selected invoice, this payment credits the customer account only.">Without a selected invoice, this payment credits the customer account only.</span>
            <div id="paymentFoundInvoice" class="payment-balance" hidden><span data-i18n="Invoice found">Invoice found</span><strong id="paymentFoundInvoiceDetails"></strong></div>
          </div>
          <div class="payment-account-fields">
            <div class="field"><label for="paymentCustomerSearch" data-i18n="Search customer">Search customer</label>
              <input id="paymentCustomerAccount" name="customerId" type="hidden">
              <input id="paymentCustomerSearch" type="search" autocomplete="off" placeholder="Search customer name or ID" data-i18n-placeholder="Search customer name or ID" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="paymentCustomerResults" aria-describedby="paymentCustomerSearchStatus" required>
              <div id="paymentCustomerResults" class="receipt-product-results" role="listbox" aria-label="Search customers" data-i18n-aria-label="Search customers" hidden></div>
              <span id="paymentCustomerSearchStatus" class="muted" role="status"></span>
            </div>
          </div>
        </div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentDetailsHeading">
        <div class="panel-header"><h3 id="paymentDetailsHeading" data-i18n="Payment details">Payment details</h3></div>
        <div class="panel-body payment-details">
          <fieldset class="payment-method"><legend data-i18n="Payment method">Payment method</legend>
            <div class="pos-payment-options payment-method-options">
              ${["Cash", "Card", "Check", "Bank transfer", "Crypto"].map((method) => `<label><input type="radio" name="paymentMethod" value="${method}" ${method === "Cash" ? "checked" : ""} required><span data-i18n="${method}">${method}</span></label>`).join("")}
            </div>
          </fieldset>
          <fieldset id="paymentBankFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Bank transfer details">Bank transfer details</legend>
            <div class="field full"><label for="paymentBankAttachment" data-i18n="Transfer slip (optional)">Transfer slip (optional)</label><input id="paymentBankAttachment" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></div>
            <p class="muted payment-note field full" data-i18n="Images are stored locally and included in backups (JPEG, PNG or WebP, up to 1 MB).">Images are stored locally and included in backups (JPEG, PNG or WebP, up to 1 MB).</p>
            <details class="field full"><summary data-i18n="Additional bank details">Additional bank details</summary>
            <div class="form-grid">
            <div class="field"><label for="paymentBankName" data-i18n="Bank name">Bank name</label><input id="paymentBankName" name="bankName" maxlength="100"></div>
            <div class="field"><label for="paymentBankAccount" data-i18n="Bank account">Bank account</label><input id="paymentBankAccount" name="bankAccount" maxlength="100"></div>
            <div class="field"><label for="paymentBankReference" data-i18n="Payment reference">Payment reference</label><input id="paymentBankReference" name="bankReference" maxlength="100"></div>
            <div class="field"><label for="paymentCheckReference" data-i18n="Check reference">Check reference</label><input id="paymentCheckReference" name="checkReference" maxlength="100"></div>
            </div></details>
          </fieldset>
          <fieldset id="paymentCardFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Card details">Card details</legend>
            <div class="field"><label for="paymentCardLast4" data-i18n="Card last 4 digits (optional)">Card last 4 digits (optional)</label><input id="paymentCardLast4" name="cardLast4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off"></div>
            <p class="muted" data-i18n="Do not enter a full card number or security code.">Do not enter a full card number or security code.</p>
          </fieldset>
          <fieldset id="paymentCryptoFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Crypto details">Crypto details</legend>
            <div class="field"><label for="paymentCryptoAddress" data-i18n="Wallet ID">Wallet ID</label><input id="paymentCryptoAddress" name="cryptoAddress" maxlength="200" autocomplete="off" required></div>
            <div class="field"><label for="paymentCryptoNetwork" data-i18n="Network">Network</label><input id="paymentCryptoNetwork" name="cryptoNetwork" maxlength="100" required></div>
            <p class="muted" data-i18n="Crypto payments must be completed separately.">Crypto payments must be completed separately.</p>
          </fieldset>
          <fieldset id="paymentCheckFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Check details">Check details</legend>
            <div class="field"><label for="paymentCheckBankName" data-i18n="Bank name">Bank name</label><input id="paymentCheckBankName" name="bankName" maxlength="100" required></div>
            <div class="field"><label for="paymentCheckNumber" data-i18n="Check number">Check number</label><input id="paymentCheckNumber" name="checkNumber" maxlength="100" required></div>
            <div class="field full"><label for="paymentCheckAttachment" data-i18n="Check image (optional)">Check image (optional)</label><input id="paymentCheckAttachment" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></div>
            <p class="muted payment-note field full" data-i18n="Images are stored locally and included in backups (JPEG, PNG or WebP, up to 1 MB).">Images are stored locally and included in backups (JPEG, PNG or WebP, up to 1 MB).</p>
          </fieldset>
          <div class="payment-amounts">
            <div class="field"><label for="paymentInvoicePayable" data-i18n="Amount payable">Amount payable</label><output id="paymentInvoicePayable" class="payment-value">—</output></div>
            <div class="field"><label for="invoicePaymentAmount"><span data-i18n="Amount paid">Amount paid</span> <span id="paymentAmountCurrency">(USD)</span></label><input id="invoicePaymentAmount" name="amount" type="number" min=".01" step=".01" required></div>
            <div class="field"><label for="paymentInvoiceBalance" data-i18n="Balance due">Balance due</label><output id="paymentInvoiceBalance" class="payment-value" aria-live="polite">—</output>
              <span class="muted payment-note"><span data-i18n="Settlement status">Settlement status</span>: <strong id="paymentSettlementStatus" aria-live="polite">—</strong></span></div>
          </div>
          <div class="payment-notes-signature">
            <div class="field"><label for="paymentNotes" data-i18n="Notes">Notes</label><textarea id="paymentNotes" name="notes" rows="2" maxlength="2000"></textarea></div>
            <div class="field"><label for="invoicePaymentSignature" data-i18n="Authorized Online Signature">Authorized Online Signature</label><input id="invoicePaymentSignature" name="signature" type="text" autocomplete="name" placeholder="Type your full name" data-i18n-placeholder="Type your full name" aria-describedby="paymentSignatureHelp" required><span id="paymentSignatureHelp" class="muted" data-i18n="Typed name; not independently verified.">Typed name; not independently verified.</span></div>
          </div>
          <p class="muted payment-note" data-i18n="Entered payment details and notes are included when printing or sharing this receipt.">Entered payment details and notes are included when printing or sharing this receipt.</p>
        </div>
      </section>
      <div class="payment-receipt-actions"><button class="btn btn-secondary" type="submit" value="save" data-i18n="Save receipt">Save receipt</button><button class="btn" type="submit" value="print" data-i18n="Save and print / PDF">Save and print / PDF</button></div>
    </form>
    <div class="panel payment-receipt-history"><div class="panel-header"><h2 data-i18n="Payment Receipt History">Payment Receipt History</h2></div><div class="panel-body">
      <div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Date">Date</th><th data-i18n="Invoice">Invoice</th><th data-i18n="Customer">Customer</th><th data-i18n="Amount paid">Amount paid</th><th data-i18n="Balance due">Balance due</th><th data-i18n="Actions">Actions</th></tr></thead><tbody>
      ${receipts.map((receipt) => {
        const text = formatPaymentReceipt(receipt);
        const customer = DB.customers.find((entry) => entry.name.trim().toLowerCase() === receipt.customer.trim().toLowerCase());
        const invoice = receipt.invoiceId ? DB.invoices.find((entry) => entry.id === receipt.invoiceId) : null;
        const email = invoice?.customerEmail || customer?.email || "";
        const currency = receipt.currency || invoice?.currency || "USD";
        return `<tr><td>${escapeHTML(receipt.number)}</td><td>${escapeHTML(formatDate(receipt.date))}</td><td>${escapeHTML(receipt.invoiceNumber || "—")}</td><td>${escapeHTML(receipt.customer)}</td><td>${money(receipt.amount, currency)}</td><td>${receipt.kind === "invoicePayment" ? money(receipt.balanceDue, currency) : "—"}</td><td><div class="receipt-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-print-payment="${escapeHTML(receipt.id)}" data-i18n="Print / Save as PDF">Print / Save as PDF</button>
          ${receipt.attachment && validReceiptAttachment(receipt.attachment) ? `<a class="btn btn-secondary btn-sm" href="${escapeHTML(receipt.attachment)}" download="receipt-attachment" data-i18n="Download attachment">Download attachment</a>` : ""}
          <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(text)}" data-i18n="WhatsApp">WhatsApp</a>
          <a class="btn btn-secondary btn-sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Receipt ${receipt.number}`)}&amp;body=${encodeURIComponent(text)}" data-i18n="Email">Email</a></div></td></tr>`;
      }).join("") || `<tr><td colspan="7" class="empty" data-i18n="No payment receipts yet">No payment receipts yet</td></tr>`}</tbody></table></div>
    </div></div><div id="paymentReceiptPrint" class="payment-receipt-print"></div>`;

  const form = document.getElementById("invoicePaymentForm");
  const select = document.getElementById("paymentInvoice");
  const search = document.getElementById("paymentInvoiceSearch");
  const results = document.getElementById("paymentInvoiceResults");
  const manualChoice = document.getElementById("paymentManualChoice");
  const useManual = document.getElementById("paymentUseManual");
  const customerSelect = document.getElementById("paymentCustomerAccount");
  const customerSearch = document.getElementById("paymentCustomerSearch");
  const customerResults = document.getElementById("paymentCustomerResults");
  const amount = document.getElementById("invoicePaymentAmount");
  let activeCustomerIndex = -1;
  let displayedCustomers = [];
  let restoringCustomerFocus = false;
  const sameCustomer = (customer, invoice) => customer && invoice &&
    customer.name.trim().toLowerCase() === invoice.customer.trim().toLowerCase();
  const matchingCustomers = () => {
    const term = customerSearch.value.trim().toLowerCase();
    return DB.customers.filter((customer) => [customer.name, customer.id].some((value) => value.toLowerCase().includes(term)));
  };
  const closeCustomerResults = () => {
    customerResults.hidden = true;
    customerSearch.setAttribute("aria-expanded", "false");
    customerSearch.removeAttribute("aria-activedescendant");
    activeCustomerIndex = -1;
  };
  const refreshCustomers = (showAll = false) => {
    const matching = showAll ? DB.customers : matchingCustomers();
    displayedCustomers = matching;
    customerResults.innerHTML = matching.map((customer, index) =>
      `<button type="button" role="option" id="paymentCustomerOption${index}" aria-selected="false" tabindex="-1" data-customer-result="${escapeHTML(customer.id)}">${escapeHTML(customer.name)} — ${escapeHTML(customer.id)}</button>`).join("");
    customerResults.hidden = !matching.length;
    customerSearch.setAttribute("aria-expanded", String(!customerResults.hidden));
    customerSearch.removeAttribute("aria-activedescendant");
    activeCustomerIndex = -1;
    document.getElementById("paymentCustomerSearchStatus").textContent = !matching.length ? uiTranslate("No customers found") : "";
  };
  const setCustomer = (customer) => {
    customerSelect.value = customer?.id || "";
    customerSearch.value = customer ? `${customer.name} — ${customer.id}` : "";
    customerSearch.setCustomValidity(customer ? "" : uiTranslate("Select customer"));
    document.getElementById("paymentCustomerSearchStatus").textContent = "";
    closeCustomerResults();
  };
  const refreshInvoices = () => {
    const term = search.value.trim().toLowerCase();
    const matching = term ? invoices.filter((invoice) =>
      [invoice.number, invoice.customer].some((value) => value.toLowerCase().includes(term))) : [];
    const exact = matching.find((invoice) => invoice.number.trim().toLowerCase() === term);
    if (exact) { chooseInvoice(exact); return; }
    select.value = "";
    useManual.checked = false;
    manualChoice.hidden = !matching.length;
    results.innerHTML = matching.map((invoice) =>
      `<button type="button" data-invoice-result="${escapeHTML(invoice.id)}">${escapeHTML(invoice.number)} — ${escapeHTML(invoice.customer)}</button>`).join("");
    results.hidden = !matching.length;
    const unavailable = term && DB.invoices.some((invoice) => invoice.number.trim().toLowerCase() === term);
    document.getElementById("paymentInvoiceSearchStatus").textContent = unavailable
      ? uiTranslate("Invoice is not available for payment.") : term && !matching.length ? uiTranslate("Not found") : "";
    update();
  };
  const update = () => {
    const invoice = DB.invoices.find((entry) => entry.id === select.value && entry.status === "Sent");
    const payable = invoice ? invoiceBalanceCents(invoice) : 0;
    const paid = Number(amount.value);
    const found = document.getElementById("paymentFoundInvoice");
    found.hidden = !invoice;
    document.getElementById("paymentFoundInvoiceDetails").textContent = invoice
      ? `${invoice.number} — ${invoice.customer} — ${formatDate(invoice.date)} — ${money(invoice.total, invoice.currency)}` : "";
    const knownInvoice = DB.invoices.some((entry) => entry.number.trim().toLowerCase() === search.value.trim().toLowerCase());
    document.getElementById("paymentAllocationStatus").textContent = uiTranslate(invoice
      ? "Payment will be allocated to this invoice."
      : knownInvoice ? "Select a matching unpaid invoice and its customer before saving."
        : "Without a selected invoice, this payment credits the customer account only.");
    document.getElementById("paymentInvoicePayable").textContent = invoice ? money(payable / 100, invoice?.currency) : "—";
    document.getElementById("paymentAmountCurrency").textContent = `(${invoice?.currency || "USD"})`;
    const paidCents = Math.round(paid * 100);
    const validPaid = Number.isFinite(paid) && paid >= 0 && Number.isSafeInteger(paidCents) &&
      Math.abs(paid * 100 - paidCents) <= 1e-7 && paidCents <= payable;
    document.getElementById("paymentInvoiceBalance").textContent = invoice && validPaid
      ? money((payable - Math.round(paid * 100)) / 100, invoice.currency) : "—";
    document.getElementById("paymentSettlementStatus").textContent = invoice && validPaid && paidCents > 0
      ? uiTranslate(paidCents === payable ? "Fully settled" : "Partial") : "—";
    amount.max = invoice ? (payable / 100).toFixed(2) : "";
  };
  const chooseInvoice = (invoice) => {
    search.value = invoice.number;
    select.value = invoice.id;
    results.hidden = true;
    results.innerHTML = "";
    manualChoice.hidden = true;
    useManual.checked = false;
    document.getElementById("paymentInvoiceSearchStatus").textContent = uiTranslate("Invoice found");
    setCustomer(DB.customers.find((entry) => sameCustomer(entry, invoice)));
    update();
  };
  search.addEventListener("input", () => {
    refreshInvoices();
  });
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-invoice-result]");
    const invoice = button && invoices.find((entry) => entry.id === button.dataset.invoiceResult);
    if (invoice) { chooseInvoice(invoice); search.focus(); }
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !results.hidden) { results.hidden = true; event.preventDefault(); }
    if (event.key === "ArrowDown" && !results.hidden) { results.querySelector("button")?.focus(); event.preventDefault(); }
    if (event.key === "Enter" && !results.hidden) event.preventDefault();
  });
  customerSearch.addEventListener("input", () => {
    customerSelect.value = "";
    customerSearch.setCustomValidity(uiTranslate("Select customer"));
    refreshCustomers();
    const invoice = invoices.find((entry) => entry.id === select.value);
    if (invoice && !sameCustomer(DB.customers.find((entry) => entry.id === customerSelect.value), invoice)) select.value = "";
    update();
  });
  const chooseCustomer = (customer) => {
    setCustomer(customer);
    const invoice = invoices.find((entry) => entry.id === select.value);
    if (invoice && !sameCustomer(customer, invoice)) select.value = "";
    const exact = invoices.find((entry) => entry.number.trim().toLowerCase() === search.value.trim().toLowerCase());
    if (exact && sameCustomer(customer, exact)) chooseInvoice(exact);
    else update();
  };
  customerSearch.addEventListener("focus", () => {
    if (restoringCustomerFocus) return;
    if (customerSelect.value) customerSearch.select();
    refreshCustomers(Boolean(customerSelect.value));
  });
  customerSearch.addEventListener("click", () => {
    if (customerResults.hidden) refreshCustomers(Boolean(customerSelect.value));
  });
  customerSearch.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !customerResults.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeCustomerResults();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (customerResults.hidden) refreshCustomers(Boolean(customerSelect.value));
      const options = customerResults.querySelectorAll('[role="option"]');
      if (!options.length) return;
      activeCustomerIndex = event.key === "ArrowDown"
        ? (activeCustomerIndex + 1) % options.length
        : (activeCustomerIndex <= 0 ? options.length - 1 : activeCustomerIndex - 1);
      options.forEach((option, index) => option.setAttribute("aria-selected", String(index === activeCustomerIndex)));
      const active = options[activeCustomerIndex];
      customerSearch.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229 && !event.repeat &&
      !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      const customer = customerResults.hidden ? null :
        displayedCustomers[activeCustomerIndex >= 0 ? activeCustomerIndex : displayedCustomers.length === 1 ? 0 : -1];
      if (customer) chooseCustomer(customer);
    }
  });
  customerResults.addEventListener("mousedown", (event) => event.preventDefault());
  customerResults.addEventListener("click", (event) => {
    const button = event.target.closest("[data-customer-result]");
    const customer = button && DB.customers.find((entry) => entry.id === button.dataset.customerResult);
    if (customer) {
      chooseCustomer(customer);
      restoringCustomerFocus = true;
      customerSearch.focus();
      restoringCustomerFocus = false;
    }
  });
  customerSearch.addEventListener("blur", () => {
    closeCustomerResults();
  });
  form.addEventListener("change", (event) => {
    if (event.target.name !== "paymentMethod") return;
    for (const [id, method] of [["paymentBankFields", "Bank transfer"], ["paymentCardFields", "Card"],
      ["paymentCryptoFields", "Crypto"], ["paymentCheckFields", "Check"]]) {
      const fieldset = document.getElementById(id);
      fieldset.hidden = event.target.value !== method;
      fieldset.disabled = event.target.value !== method;
    }
  });
  amount.addEventListener("input", update);
  let saving = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (saving || !form.reportValidity()) return;
    if (!select.value && !manualChoice.hidden && !useManual.checked) {
      toast("Choose a matching invoice or confirm an unlinked account payment.", "error");
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    const fileInput = data.paymentMethod === "Check" ? document.getElementById("paymentCheckAttachment") :
      data.paymentMethod === "Bank transfer" ? document.getElementById("paymentBankAttachment") : null;
    const file = fileInput?.files?.[0];
    const shouldPrint = event.submitter?.value === "print";
    saving = true;
    if (file) {
      form.inert = true;
      readPaymentAttachment(file).then((attachment) => savePayment({ ...data, attachment }, shouldPrint))
        .catch((error) => toast(`Receipt could not be saved: ${error.message}`, "error"))
        .finally(() => { saving = false; form.inert = false; });
    } else {
      try { savePayment(data, shouldPrint); } finally { saving = false; }
    }
  });
  function savePayment(data, shouldPrint) {
    const nextNumber = nextDocumentNumber("RCT", DB.receipts);
    if (data.receiptNumber !== nextNumber) {
      document.getElementById("paymentReceiptNumber").value = nextNumber;
      toast("Receipt number changed. Review it and save again.", "error");
      return;
    }
    const previous = JSON.parse(JSON.stringify(DB));
    let receipt;
    try {
      receipt = createInvoicePayment(data);
      DB.receipts.push(receipt);
      if (receipt.balanceDue === 0) DB.invoices.find((invoice) => invoice.id === receipt.invoiceId).status = "Paid";
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Receipt could not be saved: ${error.message}`, "error");
      return;
    }
    if (shouldPrint) {
      try { printPaymentReceipt(receipt); }
      catch (error) {
        console.error("Could not print payment receipt.", error);
        toast("Receipt saved, but printing failed.", "error");
        navigate("paymentreceipts");
        return;
      }
    }
    navigate("paymentreceipts");
    toast("Receipt saved", "success");
  }
  container.querySelectorAll("[data-print-payment]").forEach((button) => button.addEventListener("click", () => {
    const receipt = DB.receipts.find((entry) => entry.kind !== "sale" && entry.kind !== "return" && entry.id === button.dataset.printPayment);
    if (!receipt) { toast("Receipt not found.", "error"); return; }
    try { printPaymentReceipt(receipt); }
    catch (error) { console.error("Could not print payment receipt.", error); toast("Could not print receipt.", "error"); }
  }));
}
