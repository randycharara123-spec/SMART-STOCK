function paymentReceiptFields(receipt) {
  const invoice = receipt.invoiceId ? DB.invoices.find((entry) => entry.id === receipt.invoiceId) : null;
  const currency = receipt.currency || invoice?.currency || "USD";
  return [
    ["Receipt number", receipt.number],
    ["Date", formatDate(receipt.date)],
    ["Customer", receipt.customer],
    ["Email", receipt.customerEmail],
    ["Phone", receipt.customerPhone],
    ...(receipt.kind === "invoicePayment" ? [
      ["Invoice number", receipt.invoiceNumber],
      ["Invoice date", formatDate(receipt.invoiceDate)],
      ["Invoice total", money(receipt.invoiceTotal, currency)],
      ...(receipt.invoiceTaxAmount != null ? [["Invoice tax", money(receipt.invoiceTaxAmount, currency)]] : []),
      ["Amount payable", money(receipt.amountPayable, currency)]
    ] : []),
    ["Amount paid", money(receipt.amount, currency)],
    ...(receipt.kind === "invoicePayment" ? [["Balance due", money(receipt.balanceDue, currency)]] : []),
    ["Payment method", receipt.paymentMethod],
    ["Bank name", receipt.bankName],
    ["Bank account", receipt.bankAccount],
    ["Payment reference", receipt.bankReference],
    ["Check reference", receipt.checkReference],
    ["Check number", receipt.checkNumber],
    ["Card last 4 digits", receipt.cardLast4],
    ["Wallet ID", receipt.cryptoAddress],
    ["Notes", receipt.notes],
    ["Authorized online signature", receipt.signature]
  ].filter(([, value]) => value != null && value !== "");
}

function formatPaymentReceipt(receipt) {
  return ["PAYMENT RECEIPT", "", ...paymentReceiptFields(receipt).map(([label, value]) => `${label}: ${value}`)].join("\n");
}

function createInvoicePayment(data) {
  const invoice = DB.invoices.find((entry) => entry.id === data.invoiceId);
  if (!invoice || invoice.status !== "Sent") throw new Error("Select an unpaid issued invoice.");
  const customer = DB.customers.find((entry) => entry.id === data.customerId &&
    entry.name.trim().toLowerCase() === invoice.customer.trim().toLowerCase());
  if (!customer) throw new Error("Select the account matching the invoice customer.");
  const date = data.date;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date || date < invoice.date) {
    throw new Error("Payment date must be valid and not before the invoice date.");
  }
  if (!["Cash", "Card", "Crypto", "Check", "Bank transfer", "Other"].includes(data.paymentMethod)) throw new Error("Choose a valid payment method.");
  const amount = Number(data.amount), cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || cents < 1 || Math.abs(amount * 100 - cents) > 1e-7) {
    throw new Error("Enter a valid payment amount.");
  }
  const payable = invoiceBalanceCents(invoice);
  if (!Number.isSafeInteger(payable) || !Number.isSafeInteger(Math.round(invoice.total * 100)) ||
      Math.abs(invoice.total * 100 - Math.round(invoice.total * 100)) > 1e-7) {
    throw new Error("Invoice balance is outside the supported range.");
  }
  if (cents > payable) throw new Error("Payment cannot exceed the invoice balance due.");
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
  const checkBankName = data.paymentMethod === "Check" ? optionalText(data.bankName, 100) : "";
  const checkNumber = data.paymentMethod === "Check" ? optionalText(data.checkNumber, 100) : "";
  if (data.paymentMethod === "Crypto" && !cryptoAddress) throw new Error("Wallet ID is required.");
  if (data.paymentMethod === "Check" && (!checkBankName || !checkNumber)) throw new Error("Bank name and check number are required.");
  return {
    id: uid("R"), number: nextDocumentNumber("RCT", DB.receipts), kind: "invoicePayment",
    date, customer: invoice.customer, customerId: customer.id, invoiceId: invoice.id, invoiceNumber: invoice.number,
    invoiceDate: invoice.date, invoiceTotal: invoice.total, amountPayable: payable / 100,
    amount: cents / 100, balanceDue: (payable - cents) / 100, paymentMethod: data.paymentMethod,
    currency: invoice.currency || "USD", invoiceTaxAmount: invoice.taxAmount || 0,
    customerEmail: invoice.customerEmail || customer.email || "", customerPhone: invoice.customerPhone || customer.phone || "",
    bankName: bank ? optionalText(data.bankName, 100) : checkBankName, bankAccount: bank ? optionalText(data.bankAccount, 100) : "",
    bankReference: bank ? optionalText(data.bankReference, 100) : "",
    checkReference: bank ? optionalText(data.checkReference, 100) : "", cardLast4, cryptoAddress, checkNumber,
    notes: optionalText(data.notes, 2000), signature
  };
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
      <p class="muted" data-i18n="Payments are allocated to the selected invoice. Unlinked account payments are not included in its balance.">Payments are allocated to the selected invoice. Unlinked account payments are not included in its balance.</p>
    </div>
    <form id="invoicePaymentForm" class="payment-receipt-form" data-explicit-save>
      <section class="panel payment-receipt-card" aria-labelledby="paymentInvoiceHeading">
        <div class="panel-header"><h3 id="paymentInvoiceHeading" data-i18n="Invoice details">Invoice details</h3></div>
        <div class="panel-body form-grid">
          <div class="field"><label for="paymentInvoiceSearch" data-i18n="Search invoices">Search invoices</label>
            <input id="paymentInvoiceSearch" type="search" autocomplete="off" placeholder="Search invoice number or customer" data-i18n-placeholder="Search invoice number or customer">
            <label for="paymentInvoice" data-i18n="Select an invoice">Select an invoice</label>
            <select id="paymentInvoice" name="invoiceId" required><option value="" data-i18n="Select an invoice">Select an invoice</option>${invoices.map((invoice) => `<option value="${escapeHTML(invoice.id)}">${escapeHTML(invoice.number)} — ${escapeHTML(invoice.customer)}</option>`).join("")}</select>
            <span id="paymentInvoiceSearchStatus" class="muted" role="status"></span></div>
          <div class="field"><label for="invoicePaymentDate" data-i18n="Date">Date</label><input id="invoicePaymentDate" name="date" type="date" value="${now()}" required></div>
        </div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentCustomerHeading">
        <div class="panel-header"><h3 id="paymentCustomerHeading" data-i18n="Customer details">Customer details</h3></div>
        <div class="panel-body">
          <div class="field"><label for="paymentCustomerSearch" data-i18n="Search customers">Search customers</label>
            <input id="paymentCustomerSearch" type="search" autocomplete="off" placeholder="Search customer name or ID" data-i18n-placeholder="Search customer name or ID">
            <label for="paymentCustomerAccount" data-i18n="Select customer">Select customer</label>
            <select id="paymentCustomerAccount" name="customerId" required><option value="" data-i18n="Select customer">Select customer</option>${DB.customers.map((customer) => `<option value="${escapeHTML(customer.id)}">${escapeHTML(customer.name)} — ${escapeHTML(customer.id)}</option>`).join("")}</select>
            <span id="paymentCustomerSearchStatus" class="muted" role="status"></span>
          </div>
          <div class="payment-summary">
          <div><span data-i18n="Customer">Customer</span><strong id="paymentInvoiceCustomer">—</strong></div>
          <div><span data-i18n="Email">Email</span><strong id="paymentInvoiceEmail">—</strong></div>
          <div><span data-i18n="Phone">Phone</span><strong id="paymentInvoicePhone">—</strong></div>
          <div><span data-i18n="Invoice date">Invoice date</span><strong id="paymentInvoiceDate">—</strong></div>
          <div><span data-i18n="Invoice total">Invoice total</span><strong id="paymentInvoiceTotal">—</strong></div>
          </div>
        </div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentDetailsHeading">
        <div class="panel-header"><h3 id="paymentDetailsHeading" data-i18n="Payment details">Payment details</h3></div>
        <div class="panel-body payment-details">
          <fieldset class="payment-method"><legend data-i18n="Payment method">Payment method</legend>
            <div class="pos-payment-options payment-method-options">
              ${["Cash", "Card", "Crypto", "Check", "Bank transfer", "Other"].map((method) => `<label><input type="radio" name="paymentMethod" value="${method}" ${method === "Cash" ? "checked" : ""} required><span data-i18n="${method}">${method}</span></label>`).join("")}
            </div>
          </fieldset>
          <div class="table-wrap payment-totals"><table>
            <thead><tr><th scope="col" data-i18n="Amount payable">Amount payable</th><th scope="col"><label for="invoicePaymentAmount"><span data-i18n="Amount paid">Amount paid</span> <span id="paymentAmountCurrency">(USD)</span></label></th><th scope="col" data-i18n="Balance due">Balance due</th></tr></thead>
            <tbody><tr><td><strong id="paymentInvoicePayable">—</strong></td><td><input id="invoicePaymentAmount" name="amount" type="number" min=".01" step=".01" required></td><td><strong id="paymentInvoiceBalance" aria-live="polite">—</strong></td></tr></tbody>
          </table></div>
          <fieldset id="paymentBankFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Bank transfer details">Bank transfer details</legend>
            <div class="field"><label for="paymentBankName" data-i18n="Bank name">Bank name</label><input id="paymentBankName" name="bankName" maxlength="100"></div>
            <div class="field"><label for="paymentBankAccount" data-i18n="Bank account">Bank account</label><input id="paymentBankAccount" name="bankAccount" maxlength="100"></div>
            <div class="field"><label for="paymentBankReference" data-i18n="Payment reference">Payment reference</label><input id="paymentBankReference" name="bankReference" maxlength="100"></div>
            <div class="field"><label for="paymentCheckReference" data-i18n="Check reference">Check reference</label><input id="paymentCheckReference" name="checkReference" maxlength="100"></div>
          </fieldset>
          <fieldset id="paymentCardFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Card details">Card details</legend>
            <div class="field"><label for="paymentCardLast4" data-i18n="Card last 4 digits (optional)">Card last 4 digits (optional)</label><input id="paymentCardLast4" name="cardLast4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off"></div>
            <p class="muted" data-i18n="Do not enter a full card number or security code.">Do not enter a full card number or security code.</p>
          </fieldset>
          <fieldset id="paymentCryptoFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Crypto details">Crypto details</legend>
            <div class="field"><label for="paymentCryptoAddress" data-i18n="Wallet ID">Wallet ID</label><input id="paymentCryptoAddress" name="cryptoAddress" maxlength="200" autocomplete="off" required></div>
            <p class="muted" data-i18n="Crypto payments must be completed separately.">Crypto payments must be completed separately.</p>
          </fieldset>
          <fieldset id="paymentCheckFields" class="payment-extra-fields form-grid" hidden disabled>
            <legend data-i18n="Check details">Check details</legend>
            <div class="field"><label for="paymentCheckBankName" data-i18n="Bank name">Bank name</label><input id="paymentCheckBankName" name="bankName" maxlength="100" required></div>
            <div class="field"><label for="paymentCheckNumber" data-i18n="Check number">Check number</label><input id="paymentCheckNumber" name="checkNumber" maxlength="100" required></div>
          </fieldset>
          <p class="muted payment-note" data-i18n="Entered payment details and notes are included when printing or sharing this receipt.">Entered payment details and notes are included when printing or sharing this receipt.</p>
        </div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentSignatureHeading">
        <div class="panel-header"><h3 id="paymentSignatureHeading" data-i18n="Authorized Online Signature">Authorized Online Signature</h3></div>
        <div class="panel-body"><div class="field"><label for="invoicePaymentSignature" data-i18n="Signature (typed name)">Signature (typed name)</label><input id="invoicePaymentSignature" name="signature" required><span class="muted" data-i18n="Typed name; not independently verified.">Typed name; not independently verified.</span></div></div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentTaxHeading">
        <div class="panel-header"><h3 id="paymentTaxHeading" data-i18n="Invoice tax">Invoice tax</h3></div>
        <div class="panel-body payment-summary"><div><span data-i18n="Tax rate">Tax rate</span><strong id="paymentInvoiceTaxRate">—</strong></div>
          <div><span data-i18n="Invoice tax">Invoice tax</span><strong id="paymentInvoiceTax">—</strong></div>
          <p class="muted" data-i18n="Tax is included in the invoice total; no additional tax is added.">Tax is included in the invoice total; no additional tax is added.</p></div>
      </section>
      <section class="panel payment-receipt-card" aria-labelledby="paymentNotesHeading">
        <div class="panel-header"><h3 id="paymentNotesHeading" data-i18n="Notes">Notes</h3></div>
        <div class="panel-body"><div class="field"><label for="paymentNotes" data-i18n="Notes">Notes</label><textarea id="paymentNotes" name="notes" maxlength="2000"></textarea></div></div>
      </section>
      <div class="payment-receipt-actions"><button class="btn btn-secondary" type="submit" value="save" data-i18n="Save receipt">Save receipt</button><button class="btn" type="submit" value="print" data-i18n="Save and print / PDF">Save and print / PDF</button></div>
    </form>
    <div class="panel"><div class="panel-header"><h2 data-i18n="Payment receipts">Payment receipts</h2></div><div class="panel-body">
      <div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Date">Date</th><th data-i18n="Invoice">Invoice</th><th data-i18n="Customer">Customer</th><th data-i18n="Amount paid">Amount paid</th><th data-i18n="Balance due">Balance due</th><th data-i18n="Actions">Actions</th></tr></thead><tbody>
      ${receipts.map((receipt) => {
        const text = formatPaymentReceipt(receipt);
        const customer = DB.customers.find((entry) => entry.name.trim().toLowerCase() === receipt.customer.trim().toLowerCase());
        const invoice = receipt.invoiceId ? DB.invoices.find((entry) => entry.id === receipt.invoiceId) : null;
        const email = invoice?.customerEmail || customer?.email || "";
        const currency = receipt.currency || invoice?.currency || "USD";
        return `<tr><td>${escapeHTML(receipt.number)}</td><td>${escapeHTML(formatDate(receipt.date))}</td><td>${escapeHTML(receipt.invoiceNumber || "—")}</td><td>${escapeHTML(receipt.customer)}</td><td>${money(receipt.amount, currency)}</td><td>${receipt.kind === "invoicePayment" ? money(receipt.balanceDue, currency) : "—"}</td><td><div class="receipt-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-print-payment="${escapeHTML(receipt.id)}" data-i18n="Print / Save as PDF">Print / Save as PDF</button>
          <a class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(text)}" data-i18n="WhatsApp">WhatsApp</a>
          <a class="btn btn-secondary btn-sm" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Receipt ${receipt.number}`)}&amp;body=${encodeURIComponent(text)}" data-i18n="Email">Email</a></div></td></tr>`;
      }).join("") || `<tr><td colspan="7" class="empty" data-i18n="No payment receipts yet">No payment receipts yet</td></tr>`}</tbody></table></div>
    </div></div><div id="paymentReceiptPrint" class="payment-receipt-print"></div>`;

  const form = document.getElementById("invoicePaymentForm");
  const select = document.getElementById("paymentInvoice");
  const search = document.getElementById("paymentInvoiceSearch");
  const customerSelect = document.getElementById("paymentCustomerAccount");
  const customerSearch = document.getElementById("paymentCustomerSearch");
  const amount = document.getElementById("invoicePaymentAmount");
  let customerFilter = "";
  const sameCustomer = (customer, invoice) => customer && invoice &&
    customer.name.trim().toLowerCase() === invoice.customer.trim().toLowerCase();
  const refreshCustomers = () => {
    const term = customerSearch.value.trim().toLowerCase();
    const matching = DB.customers.filter((customer) => [customer.name, customer.id].some((value) => value.toLowerCase().includes(term)));
    const selected = customerSelect.value;
    customerSelect.innerHTML = `<option value="">${escapeHTML(uiTranslate("Select customer"))}</option>${matching.map((customer) =>
      `<option value="${escapeHTML(customer.id)}">${escapeHTML(customer.name)} — ${escapeHTML(customer.id)}</option>`).join("")}`;
    customerSelect.value = matching.some((customer) => customer.id === selected) ? selected : "";
    document.getElementById("paymentCustomerSearchStatus").textContent = term && !matching.length ? uiTranslate("No customers found") : "";
  };
  const refreshInvoices = () => {
    const term = search.value.trim().toLowerCase();
    const customer = DB.customers.find((entry) => entry.id === customerFilter);
    const matching = invoices.filter((invoice) => (!customerFilter || sameCustomer(customer, invoice)) &&
      [invoice.number, invoice.customer].some((value) => value.toLowerCase().includes(term)));
    const selected = select.value;
    select.innerHTML = `<option value="">${escapeHTML(uiTranslate("Select an invoice"))}</option>${matching.map((invoice) =>
      `<option value="${escapeHTML(invoice.id)}">${escapeHTML(invoice.number)} — ${escapeHTML(invoice.customer)}</option>`).join("")}`;
    select.value = matching.some((invoice) => invoice.id === selected) ? selected : "";
    document.getElementById("paymentInvoiceSearchStatus").textContent = term && !matching.length ? uiTranslate("No invoices found") : "";
  };
  const update = () => {
    const invoice = DB.invoices.find((entry) => entry.id === select.value && entry.status === "Sent");
    const payable = invoice ? invoiceBalanceCents(invoice) : 0;
    const paid = Number(amount.value);
    const customer = DB.customers.find((entry) => entry.id === customerSelect.value);
    document.getElementById("paymentInvoiceCustomer").textContent = customer?.name || "—";
    document.getElementById("paymentInvoiceEmail").textContent = invoice?.customerEmail || customer?.email || "—";
    document.getElementById("paymentInvoicePhone").textContent = invoice?.customerPhone || customer?.phone || "—";
    document.getElementById("paymentInvoiceDate").textContent = invoice ? formatDate(invoice.date) : "—";
    document.getElementById("paymentInvoiceTotal").textContent = invoice ? money(invoice.total, invoice.currency) : "—";
    document.getElementById("paymentInvoiceTaxRate").textContent = invoice ? `${invoice.taxRate || 0}%` : "—";
    document.getElementById("paymentInvoiceTax").textContent = invoice ? money(invoice.taxAmount || 0, invoice.currency) : "—";
    document.getElementById("paymentInvoicePayable").textContent = invoice ? money(payable / 100, invoice?.currency) : "—";
    document.getElementById("paymentAmountCurrency").textContent = `(${invoice?.currency || "USD"})`;
    const paidCents = Math.round(paid * 100);
    const validPaid = Number.isFinite(paid) && paid >= 0 && Number.isSafeInteger(paidCents) &&
      Math.abs(paid * 100 - paidCents) <= 1e-7 && paidCents <= payable;
    document.getElementById("paymentInvoiceBalance").textContent = invoice && validPaid
      ? money((payable - Math.round(paid * 100)) / 100, invoice.currency) : "—";
    amount.max = invoice ? (payable / 100).toFixed(2) : "";
  };
  search.addEventListener("input", () => {
    refreshInvoices();
    if (!select.value && !customerFilter) customerSelect.value = "";
    update();
  });
  customerSearch.addEventListener("input", () => {
    refreshCustomers();
    if (customerFilter && customerFilter !== customerSelect.value) {
      customerFilter = "";
      select.value = "";
      refreshInvoices();
    }
    if (!customerSelect.value) select.value = "";
    update();
  });
  customerSelect.addEventListener("change", () => {
    customerFilter = customerSelect.value;
    search.value = "";
    refreshInvoices();
    update();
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
  select.addEventListener("change", () => {
    const invoice = invoices.find((entry) => entry.id === select.value);
    const customer = DB.customers.find((entry) => sameCustomer(entry, invoice));
    if (invoice) {
      customerSearch.value = "";
      refreshCustomers();
      customerSelect.value = customer?.id || "";
    } else if (!customerFilter) {
      customerSelect.value = "";
    }
    update();
  });
  amount.addEventListener("input", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const previous = JSON.parse(JSON.stringify(DB));
    let receipt;
    try {
      receipt = createInvoicePayment(Object.fromEntries(new FormData(form)));
      DB.receipts.push(receipt);
      if (receipt.balanceDue === 0) DB.invoices.find((invoice) => invoice.id === receipt.invoiceId).status = "Paid";
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Receipt could not be saved: ${error.message}`, "error");
      return;
    }
    if (event.submitter?.value === "print") {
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
  });
  container.querySelectorAll("[data-print-payment]").forEach((button) => button.addEventListener("click", () => {
    const receipt = DB.receipts.find((entry) => entry.kind !== "sale" && entry.kind !== "return" && entry.id === button.dataset.printPayment);
    if (!receipt) { toast("Receipt not found.", "error"); return; }
    try { printPaymentReceipt(receipt); }
    catch (error) { console.error("Could not print payment receipt.", error); toast("Could not print receipt.", "error"); }
  }));
}
