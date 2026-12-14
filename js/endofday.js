const EOD_CATEGORIES = [
  { key: "Sale", cash: 1 },
  { key: "Sale (non-cash)", cash: 0 },
  { key: "Sale Credit", cash: 0 },
  { key: "Invoice payment (cash)", cash: 1 },
  { key: "Invoice payment (non-cash)", cash: 0 },
  { key: "Account payment (cash)", cash: 1 },
  { key: "Account payment (non-cash)", cash: 0 },
  { key: "Return Sale", cash: -1 },
  { key: "Return Sale (non-cash)", cash: 0 },
  { key: "Return Sale Credit", cash: 0 },
  { key: "Purchase", cash: -1 },
  { key: "Purchase Credit", cash: 0 },
  { key: "Return Purchase", cash: 1 }
];

// Linked payments are counted on their payment date, not as cash on the invoice date.
function summarizeDay(db, date) {
  const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);
  const hasInvoicePayments = (invoice) => (db.receipts || []).some((receipt) =>
    receipt.kind === "invoicePayment" && receipt.invoiceId === invoice.id);
  const invoiceRows = (status) => db.invoices.filter((i) => i.date === date &&
    (status === "Paid" ? i.status === "Paid" && !hasInvoicePayments(i) :
      i.status === "Sent" || (i.status === "Paid" && hasInvoicePayments(i))))
    .map((i) => ({ amount: i.total }));
  const txRows = (type) => (db.transactions || []).filter((t) => t.date === date && t.type === type);
  const rows = {
    "Sale": [...invoiceRows("Paid"), ...(db.receipts || []).filter((r) => r.kind === "sale" && r.paymentMethod === "Cash" && r.date === date)],
    "Sale (non-cash)": (db.receipts || []).filter((r) => r.kind === "sale" && ["Visa", "Crypto"].includes(r.paymentMethod) && r.date === date),
    "Sale Credit": [...invoiceRows("Sent"), ...(db.receipts || []).filter((r) => r.kind === "sale" && r.paymentMethod === "Credit" && r.date === date)],
    "Invoice payment (cash)": (db.receipts || []).filter((r) => r.kind === "invoicePayment" && r.paymentMethod === "Cash" && r.date === date),
    "Invoice payment (non-cash)": (db.receipts || []).filter((r) => r.kind === "invoicePayment" && r.paymentMethod !== "Cash" && r.date === date),
    "Account payment (cash)": (db.receipts || []).filter((r) => r.kind === "manualPayment" && r.paymentMethod === "Cash" && r.date === date),
    "Account payment (non-cash)": (db.receipts || []).filter((r) => r.kind === "manualPayment" && r.paymentMethod !== "Cash" && r.date === date),
    "Return Sale": [...txRows("Return Sale"), ...(db.receipts || []).filter((r) => r.kind === "return" && r.paymentMethod === "Cash" && r.date === date)],
    "Return Sale (non-cash)": (db.receipts || []).filter((r) => r.kind === "return" && ["Visa", "Crypto"].includes(r.paymentMethod) && r.date === date),
    "Return Sale Credit": [...db.creditNotes.filter((c) => c.date === date), ...(db.receipts || []).filter((r) => r.kind === "return" && r.paymentMethod === "Credit" && r.date === date)],
    "Purchase": txRows("Purchase"),
    "Purchase Credit": txRows("Purchase Credit"),
    "Return Purchase": txRows("Return Purchase")
  };
  const categories = EOD_CATEGORIES.map(({ key, cash }) => ({
    key, cash, count: rows[key].length, total: sum(rows[key])
  }));
  const expectedCash = categories.reduce((total, c) => total + c.cash * c.total, 0);
  return { date, categories, expectedCash };
}

function eodDiscrepancy(counted, expected) {
  return Math.round((counted - expected) * 100) / 100;
}

function renderEndOfDayBody(date, counted = "") {
  const summary = summarizeDay(DB, date);
  const rows = summary.categories.map((c) => `
    <tr><td data-i18n="${escapeHTML(c.key)}">${escapeHTML(c.key)}</td><td class="text-right">${c.count}</td>
    <td class="text-right">${c.cash ? (c.cash > 0 ? "+" : "−") : "—"}</td>
    <td class="text-right">${money(c.total)}</td></tr>`).join("");
  return `
    <p class="muted" data-i18n="A business-data backup is requested when End of Day opens. Export again after changes.">A business-data backup is requested when End of Day opens. Export again after changes.</p>
    <div class="form-grid">
      <div class="field"><label for="eodDate" data-i18n="Date">Date</label><input id="eodDate" type="date" value="${escapeHTML(date)}"></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th data-i18n="Category">Category</th><th class="text-right" data-i18n="Count">Count</th><th class="text-right" data-i18n="Cash">Cash</th><th class="text-right" data-i18n="Total">Total</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th colspan="3" data-i18n="Expected cash in drawer">Expected cash in drawer</th><th class="text-right" id="eodExpected">${money(summary.expectedCash)}</th></tr></tfoot></table></div>
    <div class="form-grid" style="margin-top:16px">
      <div class="field"><label for="eodCounted" data-i18n="Physical cash counted">Physical cash counted</label>
        <input id="eodCounted" type="number" min="0" step=".01" value="${escapeHTML(String(counted))}" placeholder="0.00"></div>
      <div class="field"><label data-i18n="Discrepancy">Discrepancy</label><strong id="eodDiscrepancy" data-i18n-live>—</strong></div>
    </div>
    <details style="margin-top:16px"><summary><strong data-i18n="Record purchase / return">Record purchase / return</strong></summary>
      <form id="eodTxForm" class="form-grid" data-explicit-save style="margin-top:8px">
        <div class="field"><label data-i18n="Type">Type</label><select name="type">
          ${["Return Sale", "Purchase", "Purchase Credit", "Return Purchase"].map((t) => `<option value="${t}" data-i18n="${t}">${t}</option>`).join("")}</select></div>
        <div class="field"><label data-i18n="Amount">Amount</label><input name="amount" type="number" min=".01" step=".01" required></div>
        <div class="field full"><label data-i18n="Note">Note</label><input name="note"></div>
        <div class="field full"><button class="btn btn-secondary" type="submit" data-i18n="Add to {{date}}" data-i18n-param-date="${escapeHTML(date)}">Add to ${escapeHTML(date)}</button></div>
      </form>
    </details>`;
}

function updateEodDiscrepancy(date) {
  const output = document.getElementById("eodDiscrepancy");
  const input = document.getElementById("eodCounted");
  if (input.value === "") {
    output.textContent = "—";
    output.className = "";
    return;
  }
  const diff = eodDiscrepancy(Number(input.value), summarizeDay(DB, date).expectedCash);
  output.textContent = diff === 0 ? "Balanced" : `${diff > 0 ? "Over" : "Short"} by ${money(Math.abs(diff))}`;
  output.className = diff === 0 ? "positive" : "negative";
}

function openEndOfDay(date = now(), counted = "") {
  openModal("End of Day", renderEndOfDayBody(date, counted),
    `<button class="btn btn-secondary" data-close-modal data-i18n="Close">Close</button><button class="btn" onclick="window.print()" data-i18n="Print">Print</button>`);
  const input = document.getElementById("eodCounted");
  input.addEventListener("input", () => updateEodDiscrepancy(date));
  document.getElementById("eodDate").addEventListener("change", (event) => {
    if (event.target.value) openEndOfDay(event.target.value, input.value);
  });
  document.getElementById("eodTxForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    DB.transactions.push({ id: uid("TX"), date, type: data.type, amount: Number(data.amount), note: data.note.trim() });
    saveDB();
    openEndOfDay(date, input.value);
    toast("Transaction recorded", "success");
  });
  updateEodDiscrepancy(date);
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("endOfDayBtn").addEventListener("click", () => {
    openEndOfDay();
    exportDB();
  });
});
