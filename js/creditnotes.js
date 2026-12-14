function renderCreditNotes(container) {
  container.innerHTML = `<div class="panel"><div class="panel-header section-header document-header"><div class="section-header-actions"><button class="btn" id="addCreditBtn" data-i18n="Create Credit Note">Create Credit Note</button><h2 data-i18n="Credit notes">Credit notes</h2></div></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Customer">Customer</th><th data-i18n="Date">Date</th><th data-i18n="Reason">Reason</th><th class="text-right" data-i18n="Amount">Amount</th><th></th></tr></thead><tbody>
  ${DB.creditNotes.slice().reverse().map((c) => `<tr><td>${escapeHTML(c.number)} ${c.status === "Draft" ? '<span class="badge badge-yellow" data-i18n="Draft">Draft</span>' : ""}</td><td>${escapeHTML(c.customer)}</td><td>${formatDate(c.date)}</td><td>${escapeHTML(c.reason)}</td><td class="text-right">${money(c.amount, c.currency)}</td><td><div class="document-row-actions">${c.status === "Draft" && c.items ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-credit="${escapeHTML(c.id)}" data-i18n="Edit">Edit</button>` : ""}${c.items ? `<button type="button" class="btn btn-secondary btn-sm" data-credit-details="${escapeHTML(c.id)}" data-i18n="View">View</button>` : ""}<button type="button" class="btn btn-secondary btn-sm" data-print-credit="${escapeHTML(c.id)}" data-i18n="Print">Print</button></div></td></tr>`).join("") || `<tr><td colspan="6" class="empty" data-i18n="No credit notes yet">No credit notes yet</td></tr>`}</tbody></table></div></div></div>`;
  document.getElementById("addCreditBtn").addEventListener("click", () => editCreditNote());
  container.querySelectorAll("[data-edit-credit]").forEach((button) => {
    button.addEventListener("click", () => editCreditNote(button.dataset.editCredit));
  });
  container.querySelectorAll("[data-print-credit]").forEach((button) => {
    button.addEventListener("click", () => {
      const note = DB.creditNotes.find((item) => item.id === button.dataset.printCredit);
      if (!note) { toast("Credit note not found.", "error"); return; }
      printCreditDocument(note, savedCreditTotals(note));
    });
  });
  container.querySelectorAll("[data-credit-details]").forEach((button) => {
    button.addEventListener("click", () => {
      const note = DB.creditNotes.find((item) => item.id === button.dataset.creditDetails);
      if (!note || !note.items) { toast("Credit note not found.", "error"); return; }
      const invoice = note.invoiceId && DB.invoices.find((item) => item.id === note.invoiceId);
      openModal(note.number, `<p>${escapeHTML(note.customer)}${invoice ? ` — ${escapeHTML(invoice.number)}` : ""}</p>
        <div class="table-wrap"><table><thead><tr><th data-i18n="Description">Description</th><th data-i18n="Quantity">Quantity</th><th data-i18n="Price">Price</th><th data-i18n="Total">Total</th></tr></thead><tbody>
        ${note.items.map((item) => `<tr><td>${escapeHTML(item.name)}</td><td>${item.qty}</td><td>${money(item.price, note.currency || invoice?.currency)}</td><td>${money(item.qty * item.price, note.currency || invoice?.currency)}</td></tr>`).join("")}</tbody></table></div>
        <p><span data-i18n="Discount (%)">Discount (%)</span>: ${note.discountRate}% · <span data-i18n="Tax (%)">Tax (%)</span>: ${note.taxRate}%</p>
        <p><strong data-i18n="Total">Total</strong>: ${money(note.amount, note.currency || invoice?.currency)}</p>`,
      `<button class="btn btn-secondary" data-close-modal data-i18n="Close">Close</button>`);
    });
  });
}

function savedCreditTotals(note) {
  if (!note.items) return null;
  const totals = invoiceTotals(note.items, note.discountRate || 0, note.taxRate || 0);
  if (!note.invoiceId) return Math.round(totals.total * 100) === Math.round(note.amount * 100) ? totals : null;
  const invoice = DB.invoices.find((item) => item.id === note.invoiceId);
  if (!invoice) return null;
  const quantities = Array(invoice.items.length).fill(0);
  for (const previous of DB.creditNotes) {
    if (previous.id === note.id) break;
    if (previous.invoiceId === note.invoiceId && previous.status !== "Draft") {
      previous.items.forEach((item) => { quantities[item.invoiceLine] += item.qty; });
    }
  }
  const totalFor = (counts) => invoiceTotals(invoice.items.map((item, index) => ({ price: item.price, qty: counts[index] })), note.discountRate || 0, note.taxRate || 0);
  const before = totalFor(quantities);
  note.items.forEach((item) => { quantities[item.invoiceLine] += item.qty; });
  const after = totalFor(quantities);
  if (Math.round((after.total - before.total) * 100) !== Math.round(note.amount * 100)) return null;
  return { itemsTotal: totals.itemsTotal,
    discount: Math.round((after.discount - before.discount) * 100) / 100,
    tax: Math.round((after.tax - before.tax) * 100) / 100 };
}

function creditedInvoiceQuantities(invoiceId, count) {
  const quantities = Array(count).fill(0);
  for (const note of DB.creditNotes.filter((credit) => credit.invoiceId === invoiceId && credit.status !== "Draft")) {
    for (const item of note.items) {
      if (!Number.isSafeInteger(item.invoiceLine) || item.invoiceLine < 0 || item.invoiceLine >= count ||
          !Number.isSafeInteger(quantities[item.invoiceLine] + item.qty)) {
        throw new Error("Existing credit note has invalid invoice lines.");
      }
      quantities[item.invoiceLine] += item.qty;
    }
  }
  return quantities;
}

function buildCreditNote(data, items, invoiceId = "", editingId = "") {
  const customer = data.customer.trim();
  const number = data.number.trim();
  if (!customer || !number) throw new Error("Credit note number and customer are required.");
  if (!data.date) throw new Error("Date is required.");
  if (DB.creditNotes.some((note) => note.id !== editingId && note.number.trim().toLowerCase() === number.toLowerCase())) {
    throw new Error("That credit note number is already in use.");
  }
  if (!items.length || items.some((item) => !item.name.trim() || !Number.isSafeInteger(item.qty) || item.qty < 1 ||
      !Number.isFinite(item.price) || item.price < 0 ||
      !Number.isSafeInteger(Math.round(item.price * 100)) || Math.abs(item.price * 100 - Math.round(item.price * 100)) > 1e-7)) {
    throw new Error("Enter valid descriptions, prices, and whole-number quantities.");
  }
  let subtotalCents = 0;
  for (const item of items) {
    const lineCents = Math.round(item.price * 100) * item.qty;
    if (!Number.isSafeInteger(lineCents) || !Number.isSafeInteger(subtotalCents + lineCents)) {
      throw new Error("Credit amount is outside the supported range.");
    }
    subtotalCents += lineCents;
  }
  let discountRate = Number(data.discountRate);
  let taxRate = Number(data.taxRate);
  let amount;
  const invoice = invoiceId && DB.invoices.find((entry) => entry.id === invoiceId && entry.status !== "Draft");
  if (invoiceId && !invoice) throw new Error("Choose a valid issued invoice.");
  if (invoice) {
    if (customer !== invoice.customer) throw new Error("Customer must match the selected invoice.");
    discountRate = invoice.discountRate || 0;
    taxRate = invoice.taxRate || 0;
    const prior = creditedInvoiceQuantities(invoice.id, invoice.items.length);
    const next = prior.slice();
    for (const item of items) {
      const source = invoice.items[item.invoiceLine];
      if (!source || item.name !== source.name || item.price !== source.price || item.productId !== source.productId) {
        throw new Error("Credit items must match the selected invoice.");
      }
      next[item.invoiceLine] += item.qty;
      if (!Number.isSafeInteger(next[item.invoiceLine]) || next[item.invoiceLine] > source.qty) {
        throw new Error("Credit quantity exceeds the remaining invoiced quantity.");
      }
    }
    const totalsFor = (quantities) => {
      const entries = invoice.items.map((item, index) => ({ price: item.price, qty: quantities[index] }));
      let cents = 0;
      for (const item of entries) {
        const line = Math.round(item.price * 100) * item.qty;
        if (!Number.isSafeInteger(line) || !Number.isSafeInteger(cents + line)) throw new Error("Credit amount is outside the supported range.");
        cents += line;
      }
      return invoiceTotals(entries, discountRate, taxRate);
    };
    const before = totalsFor(prior);
    const after = totalsFor(next);
    amount = Math.round((after.total - before.total) * 100) / 100;
    const previousCents = DB.creditNotes.filter((note) => note.invoiceId === invoice.id && note.status !== "Draft")
      .reduce((sum, note) => sum + Math.round(note.amount * 100), 0);
    if (!Number.isSafeInteger(previousCents) || previousCents + Math.round(amount * 100) > Math.round(invoice.total * 100)) {
      throw new Error("Credit amount exceeds the remaining invoice total.");
    }
  } else {
    if (![discountRate, taxRate].every((rate) => Number.isFinite(rate) && rate >= 0 && rate <= 100)) {
      throw new Error("Discount and tax must be between 0 and 100.");
    }
    amount = invoiceTotals(items, discountRate, taxRate).total;
  }
  if (!Number.isSafeInteger(Math.round(amount * 100)) || amount <= 0) throw new Error("Credit amount must be greater than zero and within the supported range.");
  return {
    id: uid("CN"), number, customer, date: data.date, reason: data.reason.trim(), amount,
    currency: invoice?.currency || "USD",
    invoiceId, discountRate, taxRate,
    items: items.map((item) => ({ productId: item.productId || "", name: item.name.trim(), qty: item.qty, price: item.price,
      ...(invoice ? { invoiceLine: item.invoiceLine } : {}) }))
  };
}

function editCreditNote(id = "") {
  const draft = id ? DB.creditNotes.find((note) => note.id === id && note.status === "Draft" && note.items) : null;
  if (id && !draft) { toast("Draft credit note not found.", "error"); return; }
  const invoices = DB.invoices.filter((invoice) => invoice.status !== "Draft");
  openModal("New credit note", `<form id="creditForm" class="document-form" data-explicit-save>
    <section class="invoice-section invoice-details" aria-labelledby="creditHeaderTitle">
      <h3 id="creditHeaderTitle" data-i18n="Credit note details">Credit note details</h3>
      <div class="form-grid form-grid-3">
        <div class="field"><label for="creditNumber" data-i18n="Number">Number</label><input id="creditNumber" name="number" value="${escapeHTML(nextDocumentNumber("CN", DB.creditNotes))}" required></div>
        <div class="field"><label for="creditCustomer" data-i18n="Customer">Customer</label><input id="creditCustomer" name="customer" list="creditCustomerNames" required><datalist id="creditCustomerNames">${DB.customers.map((customer) => `<option value="${escapeHTML(customer.name)}"></option>`).join("")}</datalist></div>
        <div class="field"><label for="creditDate" data-i18n="Date">Date</label><input id="creditDate" name="date" type="date" value="${now()}" required></div>
        <div class="field"><label for="creditInvoice" data-i18n="Invoice">Invoice</label><select id="creditInvoice"><option value="" data-i18n="No invoice">No invoice</option>${invoices.map((invoice) => `<option value="${escapeHTML(invoice.id)}">${escapeHTML(invoice.number)} — ${escapeHTML(invoice.customer)}</option>`).join("")}</select></div>
        <div class="field"><label for="creditReason" data-i18n="Reason">Reason</label><input id="creditReason" name="reason"></div>
      </div>
      <p class="muted" data-i18n="Credit notes do not change stock. Linked credits cannot exceed the remaining invoice quantities or value.">Credit notes do not change stock. Linked credits cannot exceed the remaining invoice quantities or value.</p>
    </section>
    <section class="invoice-section" aria-labelledby="creditItemsTitle"><h3 id="creditItemsTitle" data-i18n="Items">Items</h3>
      ${documentProductSearchMarkup()}
      <datalist id="creditProducts">${DB.products.map((product) => `<option value="${escapeHTML(product.name)}"></option>`).join("")}</datalist>
      <div class="table-wrap"><table class="invoice-items">${documentItemsHeader()}<tbody id="creditRows" data-enter-add="addCreditLine"></tbody></table></div>
      <button type="button" class="btn btn-secondary btn-sm" id="addCreditLine" data-i18n="Add item">Add item</button>
    </section>
    <section class="invoice-section" aria-labelledby="creditSummaryTitle"><h3 id="creditSummaryTitle" data-i18n="Summary">Summary</h3><div class="document-summary">
        <div class="field"><label data-i18n="Items Total">Items Total</label><strong id="creditItemsTotal"></strong></div>
        <div class="field"><label for="creditDiscount" data-i18n="Discount (%)">Discount (%)</label><input id="creditDiscount" name="discountRate" type="number" min="0" max="100" step=".01" value="0" required><span id="creditDiscountAmount"></span></div>
        <div class="field"><label for="creditTax" data-i18n="Tax (%)">Tax (%)</label><input id="creditTax" name="taxRate" type="number" min="0" max="100" step=".01" value="0" required><span id="creditTaxAmount"></span></div>
        <div class="field"><label data-i18n="Total">Total</label><strong id="creditTotal"></strong></div>
    </div><p class="muted" data-i18n="Discount is applied first; tax is calculated on the discounted total.">Discount is applied first; tax is calculated on the discounted total.</p></section>
  </form>`, `<button class="btn" id="saveCreditBtn" data-i18n="Save">Save</button><button type="button" class="btn btn-secondary" id="saveCreditDraftBtn" data-i18n="Save draft">Save draft</button><button type="button" class="btn btn-secondary btn-icon" id="printCreditBtn" aria-label="Print" data-i18n-aria-label="Print" title="Print" data-i18n-title="Print"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v7H6zM18 12h.01"></path></svg></button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
  const form = document.getElementById("creditForm");
  const rows = document.getElementById("creditRows");
  let selectedInvoice = null;
  let activeRow;
  let previewTotals;
  const addLine = (item = {}) => {
    const row = document.createElement("tr");
    const product = DB.products.find((entry) => entry.id === item.productId);
    row.dataset.productId = item.productId || "";
    if (item.invoiceLine != null) row.dataset.invoiceLine = String(item.invoiceLine);
    row.innerHTML = `<td class="credit-line-number"></td><td class="credit-barcode">${escapeHTML(product?.barcode || "—")}</td><td><input class="credit-name" aria-label="Description" data-i18n-aria-label="Description" list="creditProducts" value="${escapeHTML(item.name || "")}" ${selectedInvoice ? "readonly" : ""} required></td><td class="credit-pack">${escapeHTML(product?.packSize || "—")}</td>
      <td><input class="credit-qty" aria-label="Quantity" data-i18n-aria-label="Quantity" type="number" min="0" step="1" value="${item.qty ?? 1}" ${selectedInvoice ? `max="${item.qty}"` : ""} required></td>
      <td><input class="credit-price" aria-label="Price" data-i18n-aria-label="Price" type="number" min="0" step=".01" value="${item.price ?? 0}" ${selectedInvoice ? "readonly" : ""} required></td>
      <td>—</td><td>—</td><td>—</td><td class="credit-line-total"></td><td>—</td><td><button type="button" class="btn btn-secondary btn-sm credit-remove" aria-label="Remove item" data-i18n-aria-label="Remove item" data-i18n="Remove">Remove</button></td>`;
    rows.appendChild(row);
    activeRow = activateDocumentRow(rows, row);
  };
  const readItems = () => [...rows.querySelectorAll("tr")].map((row) => ({
    productId: row.dataset.productId || "", invoiceLine: row.dataset.invoiceLine == null ? null : Number(row.dataset.invoiceLine),
    name: row.querySelector(".credit-name").value, qty: Number(row.querySelector(".credit-qty").value),
    price: Number(row.querySelector(".credit-price").value)
  }));
  const update = () => {
    const items = readItems();
    const currency = selectedInvoice?.currency || "USD";
    rows.querySelectorAll("tr").forEach((row, index) => {
      row.querySelector(".credit-line-number").textContent = index + 1;
      row.querySelector(".credit-line-total").textContent = money(items[index].qty * items[index].price, currency);
    });
    const totals = invoiceTotals(items.filter((item) => Number.isSafeInteger(item.qty) && item.qty >= 0 && Number.isFinite(item.price)), Number(form.elements.discountRate.value) || 0, Number(form.elements.taxRate.value) || 0);
    document.getElementById("creditItemsTotal").textContent = money(totals.itemsTotal, currency);
    let total = totals.total, discount = totals.discount, tax = totals.tax;
    if (selectedInvoice) {
      const previous = creditedInvoiceQuantities(selectedInvoice.id, selectedInvoice.items.length);
      const combined = previous.slice();
      items.forEach((item) => { if (Number.isSafeInteger(item.qty) && item.qty >= 0) combined[item.invoiceLine] += item.qty; });
      const totalFor = (quantities) => invoiceTotals(selectedInvoice.items.map((item, index) => ({ price: item.price, qty: quantities[index] })), selectedInvoice.discountRate || 0, selectedInvoice.taxRate || 0);
      const before = totalFor(previous), after = totalFor(combined);
      total = Math.round((after.total - before.total) * 100) / 100;
      discount = Math.round((after.discount - before.discount) * 100) / 100;
      tax = Math.round((after.tax - before.tax) * 100) / 100;
    }
    document.getElementById("creditDiscountAmount").textContent = `− ${money(discount, currency)}`;
    document.getElementById("creditTaxAmount").textContent = `+ ${money(tax, currency)}`;
    document.getElementById("creditTotal").textContent = money(total, currency);
    previewTotals = { itemsTotal: totals.itemsTotal, discount, tax, total };
  };
  addLine();
  const setProductSearchEnabled = setupDocumentProductSearch(form, (product) => {
    if (selectedInvoice) return false;
    activeRow.dataset.productId = product.id;
    activeRow.querySelector(".credit-name").value = product.name;
    activeRow.querySelector(".credit-price").value = product.price;
    activeRow.querySelector(".credit-barcode").textContent = product.barcode || "—";
    activeRow.querySelector(".credit-pack").textContent = product.packSize || "—";
    update();
  });
  rows.addEventListener("focusin", (event) => {
    const row = event.target.closest("tr");
    if (row) activeRow = activateDocumentRow(rows, row);
  });
  rows.addEventListener("input", (event) => {
    if (!selectedInvoice && event.target.matches(".credit-name")) {
      const row = event.target.closest("tr");
      row.dataset.productId = "";
      row.querySelector(".credit-barcode").textContent = "—";
      row.querySelector(".credit-pack").textContent = "—";
    }
    update();
  });
  rows.addEventListener("change", (event) => {
    if (!selectedInvoice && event.target.matches(".credit-name")) {
      const product = DB.products.find((item) => item.name === event.target.value);
      if (product) {
        const row = event.target.closest("tr");
        row.dataset.productId = product.id;
        row.querySelector(".credit-price").value = product.price;
        row.querySelector(".credit-barcode").textContent = product.barcode || "—";
        row.querySelector(".credit-pack").textContent = product.packSize || "—";
        update();
      }
    }
  });
  rows.addEventListener("click", (event) => {
    if (event.target.closest(".credit-remove") && rows.children.length > 1) {
      const row = event.target.closest("tr");
      if (row === activeRow) activeRow = activateDocumentRow(rows, row.nextElementSibling || row.previousElementSibling);
      row.remove();
      update();
    }
  });
  document.getElementById("addCreditLine").addEventListener("click", () => { addLine(); update(); });
  form.elements.discountRate.addEventListener("input", update);
  form.elements.taxRate.addEventListener("input", update);
  const invoiceSelect = document.getElementById("creditInvoice");
  invoiceSelect.addEventListener("change", () => {
    const invoice = invoices.find((entry) => entry.id === invoiceSelect.value);
    const restoreSelection = () => { invoiceSelect.value = selectedInvoice?.id || ""; };
    if (!invoiceSelect.value) {
      if (!selectedInvoice) return;
      if (!confirm(uiTranslate("Keep these items as a standalone credit note?"))) { restoreSelection(); return; }
      selectedInvoice = null;
      rows.querySelectorAll("tr").forEach((row) => {
        delete row.dataset.invoiceLine;
        row.querySelector(".credit-name").readOnly = false;
        row.querySelector(".credit-price").readOnly = false;
        row.querySelector(".credit-qty").removeAttribute("max");
      });
      form.elements.customer.readOnly = false;
      form.elements.discountRate.readOnly = false;
      form.elements.taxRate.readOnly = false;
      document.getElementById("addCreditLine").disabled = false;
      setProductSearchEnabled(true);
      update();
      return;
    }
    if (!invoice) { restoreSelection(); toast("Select an issued invoice.", "error"); return; }
    const previous = creditedInvoiceQuantities(invoice.id, invoice.items.length);
    const available = invoice.items.map((item, index) => ({ ...item, invoiceLine: index, qty: item.qty - previous[index] })).filter((item) => item.qty > 0);
    if (!available.length) { restoreSelection(); toast("This invoice has no remaining items to credit.", "error"); return; }
    if ((selectedInvoice || readItems().some((item) => item.name.trim() || item.price !== 0 || item.qty !== 1)) &&
        !confirm(uiTranslate("Replace the current credit note items?"))) { restoreSelection(); return; }
    selectedInvoice = invoice;
    rows.innerHTML = "";
    form.elements.customer.value = invoice.customer;
    form.elements.customer.readOnly = true;
    form.elements.discountRate.value = invoice.discountRate || 0;
    form.elements.taxRate.value = invoice.taxRate || 0;
    form.elements.discountRate.readOnly = true;
    form.elements.taxRate.readOnly = true;
    document.getElementById("addCreditLine").disabled = true;
    setProductSearchEnabled(false);
    available.forEach(addLine);
    update();
  });
  if (draft) {
    ["number", "customer", "date", "reason", "discountRate", "taxRate"].forEach((key) => { form.elements[key].value = draft[key] ?? ""; });
    rows.innerHTML = "";
    if (draft.invoiceId) {
      selectedInvoice = invoices.find((invoice) => invoice.id === draft.invoiceId);
      if (!selectedInvoice) { closeModal(); toast("The linked invoice is no longer available.", "error"); return; }
      invoiceSelect.value = selectedInvoice.id;
      form.elements.customer.readOnly = true;
      form.elements.discountRate.readOnly = true;
      form.elements.taxRate.readOnly = true;
      document.getElementById("addCreditLine").disabled = true;
      setProductSearchEnabled(false);
    }
    draft.items.forEach((item) => {
      addLine(item);
      if (selectedInvoice) {
        const prior = creditedInvoiceQuantities(selectedInvoice.id, selectedInvoice.items.length);
        const source = selectedInvoice.items[item.invoiceLine];
        if (!source) throw new Error("Draft credit note has an invalid invoice line.");
        rows.lastElementChild.querySelector(".credit-qty").max = Math.max(0, source.qty - prior[item.invoiceLine]);
      }
    });
  }
  update();
  document.getElementById("printCreditBtn").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    try {
      const data = Object.fromEntries(new FormData(form));
      const note = buildCreditNote(data, readItems().filter((item) => item.qty !== 0), selectedInvoice?.id || "", id);
      update();
      printCreditDocument(note, previewTotals);
    } catch (error) {
      toast(error.message, "error");
    }
  });
  const save = (asDraft) => {
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const items = readItems().filter((item) => item.qty !== 0);
    const previous = JSON.parse(JSON.stringify(DB));
    try {
      const note = buildCreditNote(data, items, selectedInvoice?.id || "", id);
      if (draft) {
        const index = DB.creditNotes.findIndex((entry) => entry.id === id && entry.status === "Draft");
        if (index < 0) throw new Error("Draft credit note is no longer available.");
        note.id = id;
        if (asDraft) note.status = "Draft";
        DB.creditNotes[index] = note;
      } else {
        if (asDraft) note.status = "Draft";
        DB.creditNotes.push(note);
      }
      const invoice = selectedInvoice && DB.invoices.find((entry) => entry.id === selectedInvoice.id);
      if (!asDraft && invoice && DB.receipts.some((receipt) => receipt.kind === "invoicePayment" && receipt.invoiceId === invoice.id) &&
          invoiceBalanceCents(invoice) === 0) invoice.status = "Paid";
      saveDB();
    } catch (error) {
      DB = previous;
      toast(error.message, "error");
      return;
    }
    closeModal(); navigate("creditnotes"); toast("Credit note saved", "success");
  };
  document.getElementById("saveCreditBtn").addEventListener("click", () => save(false));
  document.getElementById("saveCreditDraftBtn").addEventListener("click", () => save(true));
}
