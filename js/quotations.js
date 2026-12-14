function renderQuotations(container) {
  document.getElementById("topbarActions").innerHTML = `<button class="btn" id="addQuoteBtn" data-i18n="New quotation">New quotation</button>`;
  document.getElementById("addQuoteBtn").addEventListener("click", () => {
    openModal("New quotation", `
      <form id="quoteForm" class="form-grid">
        <div class="field"><label data-i18n="Customer">Customer</label><input name="customer" required></div>
        <div class="field"><label data-i18n="Valid until">Valid until</label><input name="expiry" type="date" value="${now()}" required></div>
        <div class="field full"><label data-i18n="Amount">Amount</label><input name="total" type="number" min=".01" step=".01" required></div>
        <div class="field full"><label data-i18n="Notes">Notes</label><textarea name="notes"></textarea></div>
      </form>`, `<button class="btn" id="saveQuoteBtn" data-i18n="Save">Save</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
    document.getElementById("saveQuoteBtn").addEventListener("click", () => {
      const form=document.getElementById("quoteForm"); if(!form.reportValidity())return;
      const data=Object.fromEntries(new FormData(form));
      data.customer=data.customer.trim();data.notes=data.notes.trim();data.total=Number(data.total);
      if(!data.customer){toast("Customer name is required.","error");return;}
      DB.quotations.push({id:uid("Q"),number:nextDocumentNumber("QUO",DB.quotations),date:now(),status:"Draft",...data});
      saveDB();closeModal();navigate("quotations");toast("Quotation saved","success");
    });
  });
  container.innerHTML=`<div class="panel"><div class="panel-header"><h2 data-i18n="Quotations">Quotations</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Customer">Customer</th><th data-i18n="Valid until">Valid until</th><th data-i18n="Status">Status</th><th class="text-right" data-i18n="Amount">Amount</th></tr></thead><tbody>
  ${DB.quotations.slice().reverse().map((q)=>`<tr><td>${escapeHTML(q.number)}</td><td>${escapeHTML(q.customer)}</td><td>${formatDate(q.expiry)}</td><td><span class="badge badge-yellow" ${["Draft", "Sent", "Paid"].includes(q.status) ? `data-i18n="${escapeHTML(q.status)}"` : ""}>${escapeHTML(q.status)}</span></td><td class="text-right">${money(q.total)}</td></tr>`).join("")||`<tr><td colspan="5" class="empty" data-i18n="No quotations yet">No quotations yet</td></tr>`}</tbody></table></div></div></div>`;
}
