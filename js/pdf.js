function printDocument(type, id) {
  let documentData;
  if (type === "invoice") documentData = DB.invoices.find((item) => item.id === id);
  if (!documentData) return;
  const win = window.open("", "_blank");
  if (!win) {
    toast("The print window was blocked by the browser.", "error");
    return;
  }
  const totals = invoiceTotals(documentData.items, documentData.discountRate || 0, documentData.taxRate || 0);
  const label = (key) => escapeHTML(uiTranslate(key));
  win.document.write(`<!doctype html><html lang="${escapeHTML(document.documentElement.lang)}" dir="${escapeHTML(document.documentElement.dir)}"><head><title>${escapeHTML(documentData.number)}</title><style>body{font-family:Arial;color:#111;padding:40px}table{width:100%;border-collapse:collapse}th,td{padding:10px;border-bottom:1px solid #ddd;text-align:left}.right{text-align:right}h1{margin-bottom:4px}</style></head><body>
    <h1>Smart Stock</h1><p>${label("Invoice")} ${escapeHTML(documentData.number)}</p><p><strong>${label("Customer")}:</strong> ${escapeHTML(documentData.customer)}<br>${documentData.customerEmail ? `<strong>${label("Email")}:</strong> ${escapeHTML(documentData.customerEmail)}<br>` : ""}${documentData.customerPhone ? `<strong>${label("Phone")}:</strong> ${escapeHTML(documentData.customerPhone)}<br>` : ""}<strong>${label("Date")}:</strong> ${formatDate(documentData.date)}${documentData.dueDate ? `<br><strong>${label("Due date")}:</strong> ${formatDate(documentData.dueDate)}` : ""}<br><strong>${label("Currency")}:</strong> ${escapeHTML(documentData.currency || "USD")}</p>
    <table><thead><tr><th>${label("Item")}</th><th class="right">${label("Quantity")}</th><th class="right">${label("Price")}</th><th class="right">${label("Amount")}</th></tr></thead><tbody>
    ${documentData.items.map((item)=>`<tr><td>${escapeHTML(item.name)}</td><td class="right">${item.qty}</td><td class="right">${money(item.price, documentData.currency)}</td><td class="right">${money(item.qty*item.price, documentData.currency)}</td></tr>`).join("")}
    </tbody></table><p class="right">${label("Items Total")}: ${money(totals.itemsTotal, documentData.currency)}<br>${label("Discount")} (${documentData.discountRate || 0}%): − ${money(totals.discount, documentData.currency)}<br>${label("Tax")} (${documentData.taxRate || 0}%): + ${money(totals.tax, documentData.currency)}</p><h2 class="right">${label("Total")}: ${money(documentData.total, documentData.currency)}</h2></body></html>`);
  win.document.close();
  win.focus();
  win.print();
}
