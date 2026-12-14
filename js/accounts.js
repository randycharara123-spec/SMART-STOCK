function closeCustomerContextMenu() {
  const menu = document.getElementById("customerContextMenu");
  if (menu) menu.hidden = true;
}

document.addEventListener("click", (event) => {
  if (!event.target.closest("#customerContextMenu, [data-customer-menu]")) closeCustomerContextMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = document.getElementById("customerContextMenu");
  if (!menu || menu.hidden) return;
  closeCustomerContextMenu();
  const button = [...document.querySelectorAll("[data-customer-menu]")].find((item) => item.dataset.customerMenu === menu.dataset.customerId);
  if (button) button.focus();
});
document.addEventListener("scroll", closeCustomerContextMenu, true);

function setupCustomerBusinessScan(form) {
  const status = document.getElementById("customerScanStatus");
  const fields = [
    ["customerCommercialBroadcast", "scanCommercialBroadcast", "commercialBroadcastImage"],
    ["customerFinancialNumber", "scanFinancialNumber", "financialNumberImage"]
  ].map(([fieldId, buttonId, imageId]) => ({
    field: document.getElementById(fieldId), button: document.getElementById(buttonId),
    image: document.getElementById(imageId), revision: 0
  }));
  const isOpen = () => document.getElementById("customerForm") === form &&
    !document.getElementById("modalBackdrop").classList.contains("hidden");
  fields.forEach((entry) => {
    entry.field.addEventListener("input", () => { entry.revision++; });
    entry.button.addEventListener("click", () => {
      if (entry.field.value.trim()) {
        status.textContent = uiTranslate("Clear the field before scanning to avoid replacing its value.");
        return;
      }
      entry.image.click();
    });
    entry.image.addEventListener("change", async () => {
      const file = entry.image.files[0];
      entry.image.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        status.textContent = uiTranslate("Choose an image.");
        return;
      }
      const revision = entry.revision;
      fields.forEach((item) => { item.button.disabled = true; });
      status.textContent = uiTranslate("Loading image OCR...");
      let worker;
      try {
        const engine = await loadInvoiceOCR();
        if (!isOpen()) return;
        worker = await engine.createWorker("eng");
        if (!isOpen()) return;
        const result = await worker.recognize(file);
        if (!isOpen()) return;
        const lines = String(result.data.text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (entry.field.value.trim() || entry.revision !== revision) {
          status.textContent = uiTranslate("The field changed during scanning. Your entry was kept.");
        } else if (lines.length !== 1 || lines[0].length > 200) {
          status.textContent = uiTranslate("Could not read one value. Photograph only the value or enter it manually.");
        } else {
          entry.field.value = lines[0];
          entry.field.dispatchEvent(new Event("input", { bubbles: true }));
          status.textContent = uiTranslate("Review the scanned value before saving.");
        }
      } catch (error) {
        console.error("Could not scan customer business details.", error);
        if (isOpen()) status.textContent = uiTranslate("Could not scan image: {{error}}", { error: error.message });
      } finally {
        if (worker) {
          try { await worker.terminate(); }
          catch (error) {
            console.error("Could not stop customer OCR.", error);
            if (isOpen()) toast("Could not stop image OCR.", "error");
          }
        }
        if (isOpen()) fields.forEach((item) => { item.button.disabled = false; });
      }
    });
  });
}

function renderAccounts(container) {
  const saveCustomer=(form, customer=null, customerId=null)=>{
    if(!form.reportValidity())return;
    const data=Object.fromEntries(new FormData(form));
    data.name=data.name.trim();data.phone=data.phone.trim();
    data.location=data.location.trim();
    data.email=data.email.trim();
    data.commercialBroadcast=data.commercialBroadcast.trim();
    data.financialNumber=data.financialNumber.trim();
    data.allowCredit=form.elements.allowCredit.checked;
    data.creditLimit=data.creditLimit === "" ? null : Number(data.creditLimit);
    if(!data.name){toast("Customer name is required.","error");return;}
    if(!data.phone){toast("Customer phone is required.","error");return;}
    if(data.commercialBroadcast.length>200 || data.financialNumber.length>200){toast("Customer business details are too long.","error");return;}
    if(!["","Wholesale","Retail"].includes(data.customerType)){toast("Choose a valid customer type.","error");return;}
    if(data.creditLimit !== null && (!Number.isFinite(data.creditLimit) || data.creditLimit < 0 ||
      !Number.isSafeInteger(Math.round(data.creditLimit * 100)) || Math.abs(data.creditLimit * 100 - Math.round(data.creditLimit * 100)) > 1e-7)){
      toast("Credit limit must be a non-negative amount.","error");return;
    }
    if(DB.customers.some((item)=>item.id!==customer?.id&&item.name.trim().toLowerCase()===data.name.toLowerCase())){
      toast("That customer already exists.","error");return;
    }
    if(customer){
      const previous=JSON.parse(JSON.stringify(DB));
      const oldName=customer.name.trim().toLowerCase();
      if(oldName!==data.name.toLowerCase()){
        ["invoices","quotations","creditNotes","receipts"].forEach((collection)=>{
          DB[collection].forEach((record)=>{
            if(record.customer.trim().toLowerCase()===oldName)record.customer=data.name;
          });
        });
      }
      Object.assign(customer,data);
      try { saveDB(); } catch(error) { DB=previous; return; }
      closeModal();navigate("accounts");toast("Customer updated","success");
      return;
    }
    if(customerId!==`CUS-${DB.nextCustomerIdNumber}` ||
      DB.customers.some((item)=>item.id.trim().toLowerCase()===customerId.toLowerCase())){
      toast("Customer ID already exists. Please reopen the form.","error");return;
    }
    const previous=DB;
    DB={...DB,customers:[...DB.customers,{id:customerId,...data}],nextCustomerIdNumber:DB.nextCustomerIdNumber+1};
    try { saveDB(); } catch(error) { DB=previous; return; }
    closeModal();navigate("accounts");toast("Customer saved","success");
  };
  const customerForm=(customer=null, customerId=customer?.id)=>`<form id="customerForm" class="customer-form" data-explicit-save>
    <section class="customer-form-section" aria-labelledby="customerDetailsHeading">
      <h3 id="customerDetailsHeading" data-i18n="Customer details">Customer details</h3><div class="form-grid">
      <div class="field"><label for="customerId" data-i18n="Customer ID">Customer ID</label><input id="customerId" value="${escapeHTML(customerId)}" readonly></div>
      <div class="field"><label for="customerName" data-i18n="Customer Name">Customer Name</label><input id="customerName" name="name" type="search" autocomplete="off" value="${escapeHTML(customer?.name || "")}" aria-controls="customerNameResults" placeholder="Search or enter a customer name" data-i18n-placeholder="Search or enter a customer name" required>
        <div id="customerNameResults" class="receipt-product-results" aria-label="Matching customers" data-i18n-aria-label="Matching customers" hidden></div></div>
      <div class="field"><label for="customerPhone" data-i18n="Phone Number">Phone Number</label><input id="customerPhone" name="phone" type="tel" value="${escapeHTML(customer?.phone || "")}" required></div>
      <div class="field"><label for="customerLocation" data-i18n="Location">Location</label><input id="customerLocation" name="location" value="${escapeHTML(customer?.location || "")}"></div>
      <div class="field"><label for="customerEmail" data-i18n="Email">Email</label><input id="customerEmail" name="email" type="email" value="${escapeHTML(customer?.email || "")}"></div>
      <div class="field"><label for="customerType" data-i18n="Customer Type">Customer Type</label><select id="customerType" name="customerType">
        <option value="" data-i18n="Select customer type">Select customer type</option>
        <option value="Wholesale" ${customer?.customerType==="Wholesale"?"selected":""} data-i18n="Wholesale">Wholesale</option>
        <option value="Retail" ${customer?.customerType==="Retail"?"selected":""} data-i18n="Retail">Retail</option>
      </select></div>
      </div>
    </section>
    <section class="customer-form-section" aria-labelledby="customerCreditHeading">
      <h3 id="customerCreditHeading" data-i18n="Credit">Credit</h3><div class="form-grid">
      <div class="field"><label for="customerCreditLimit" data-i18n="Credit Limit">Credit Limit</label><input id="customerCreditLimit" name="creditLimit" type="number" min="0" step=".01" value="${escapeHTML(customer?.creditLimit ?? "")}"></div>
      <label class="customer-credit-toggle"><input name="allowCredit" type="checkbox" role="switch" ${customer?.allowCredit===true?"checked":""}><span data-i18n="Allow Credit">Allow Credit</span></label>
      <p class="muted field full" data-i18n="Sent invoices require credit to be enabled and a credit limit to be set.">Sent invoices require credit to be enabled and a credit limit to be set.</p>
      </div>
    </section>
    <section class="customer-form-section" aria-labelledby="customerBusinessHeading">
      <h3 id="customerBusinessHeading" data-i18n="Business details">Business details</h3><div class="form-grid">
      <div class="field"><label for="customerCommercialBroadcast"><span data-i18n="Commercial Broadcast">Commercial Broadcast</span> <span data-i18n="(optional)">(optional)</span></label>
        <div class="document-scan-input"><input id="customerCommercialBroadcast" name="commercialBroadcast" maxlength="200" value="${escapeHTML(customer?.commercialBroadcast || "")}">
        <button type="button" class="document-scan-button" id="scanCommercialBroadcast" aria-label="Scan Commercial Broadcast" data-i18n-aria-label="Scan Commercial Broadcast" title="Scan Commercial Broadcast" data-i18n-title="Scan Commercial Broadcast"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg?v=document-scan-1#scan"></use></svg></button></div><input id="commercialBroadcastImage" type="file" accept="image/*" capture="environment" class="hidden"></div>
      <div class="field"><label for="customerFinancialNumber"><span data-i18n="Financial Number">Financial Number</span> <span data-i18n="(optional)">(optional)</span></label>
        <div class="document-scan-input"><input id="customerFinancialNumber" name="financialNumber" maxlength="200" value="${escapeHTML(customer?.financialNumber || "")}">
        <button type="button" class="document-scan-button" id="scanFinancialNumber" aria-label="Scan Financial Number" data-i18n-aria-label="Scan Financial Number" title="Scan Financial Number" data-i18n-title="Scan Financial Number"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg?v=document-scan-1#scan"></use></svg></button></div><input id="financialNumberImage" type="file" accept="image/*" capture="environment" class="hidden"></div>
      <p class="muted field full" data-i18n="Photograph only the value to scan. OCR runs on this device; the OCR engine and English model are downloaded on first use. Review the result before saving.">Photograph only the value to scan. OCR runs on this device; the OCR engine and English model are downloaded on first use. Review the result before saving.</p>
      <p id="customerScanStatus" class="muted field full" role="status" aria-live="polite" data-i18n-live></p>
      </div>
    </section>
    </form>`;
  const openCustomerForm=(customer=null)=>{
    if(!customer && DB.nextCustomerIdNumber>=Number.MAX_SAFE_INTEGER){
      toast("Customer ID number exceeds the supported range.","error");return;
    }
    const customerId=customer?.id || `CUS-${DB.nextCustomerIdNumber}`;
    openModal(customer ? "Edit customer" : "Add customer",customerForm(customer,customerId),`<button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button><button class="btn" id="saveCustomerBtn" data-i18n="Save">Save</button>`);
    const form=document.getElementById("customerForm");
    setupCustomerBusinessScan(form);
    const name=document.getElementById("customerName");
    const results=document.getElementById("customerNameResults");
    const showMatches=()=>{
      const term=name.value.trim().toLowerCase();
      const matches=DB.customers.filter((entry)=>entry.id!==customer?.id && entry.name.toLowerCase().includes(term));
      results.innerHTML=matches.map((entry)=>`<button type="button" data-customer-match="${escapeHTML(entry.id)}">${escapeHTML(entry.name)} — ${escapeHTML(entry.id)}</button>`).join("");
      results.hidden=!matches.length;
    };
    name.addEventListener("focus",showMatches);
    name.addEventListener("input",showMatches);
    name.addEventListener("keydown",(event)=>{
      if(event.key==="Escape" && !results.hidden){results.hidden=true;event.preventDefault();event.stopPropagation();}
      if(event.key==="ArrowDown" && !results.hidden){results.querySelector("button")?.focus();event.preventDefault();}
      if(event.key==="Enter" && !results.hidden)event.preventDefault();
    });
    results.addEventListener("click",(event)=>{
      const button=event.target.closest("[data-customer-match]");
      if(!button)return;
      const match=DB.customers.find((entry)=>entry.id===button.dataset.customerMatch);
      if(!match){toast("Customer not found.","error");return;}
      if(confirm(uiTranslate("Discard current customer form and open the existing customer?")))openCustomerForm(match);
    });
    const save=()=>{
      const current=customer ? DB.customers.find((entry)=>entry.id===customerId) : null;
      if(customer && !current){toast("Customer not found.","error");return;}
      saveCustomer(form,current,customerId);
    };
    form.addEventListener("submit",(event)=>{event.preventDefault();save();});
    document.getElementById("saveCustomerBtn").addEventListener("click",save);
  };
  container.innerHTML=`<div class="panel"><div class="panel-header"><h2 data-i18n="Customer accounts">Customer accounts</h2></div><div class="panel-body"><p class="muted" data-i18n="Issued (sent or paid) invoices debit the account on the invoice date. Receipts, paid invoices, and credit notes credit it. Drafts are excluded.">Issued (sent or paid) invoices debit the account on the invoice date. Receipts, paid invoices, and credit notes credit it. Drafts are excluded.</p><div class="search-toolbar"><button class="btn compact-action" id="addCustomerBtn" title="Add customer" data-i18n-title="Add customer"><span aria-hidden="true">+</span><span class="compact-action-label" data-i18n="Add customer">Add customer</span></button><div class="search-row"><div class="search-field"><svg class="search-icon" aria-hidden="true" focusable="false"><use href="resource-icons.svg#search"></use></svg><input id="customerSearch" type="search" placeholder="Search customer name" data-i18n-placeholder="Search customer name" aria-label="Search customer name" data-i18n-aria-label="Search customer name"></div></div></div><div class="table-wrap"><table class="customer-table"><thead><tr><th data-i18n="Customer ID">Customer ID</th><th data-i18n="Name">Name</th><th data-i18n="Email">Email</th><th data-i18n="Phone">Phone</th><th data-i18n="Location">Location</th><th class="text-right" data-i18n="Debit">Debit</th><th class="text-right" data-i18n="Credit">Credit</th><th class="text-right" data-i18n="Amount paid">Amount paid</th><th class="text-right" data-i18n="Remaining balance">Remaining balance</th><th></th></tr></thead><tbody>
  ${DB.customers.map((c)=>{const l=getCustomerLedger(c.name);return `<tr data-customer-id="${escapeHTML(c.id)}" data-customer-name="${escapeHTML(c.name)}"><td>${escapeHTML(c.id)}</td><td><strong>${escapeHTML(c.name)}</strong></td><td>${escapeHTML(c.email)}</td><td>${escapeHTML(c.phone)}</td><td>${escapeHTML(c.location)}</td><td class="text-right">${money(l.debit)}</td><td class="text-right">${money(l.credit)}</td><td class="text-right">${money(l.amountPaid)}</td><td class="text-right">${money(l.remaining)}</td><td class="text-right"><div class="customer-actions"><button type="button" class="btn btn-secondary btn-sm btn-icon" data-edit-customer="${escapeHTML(c.id)}" aria-label="Edit" data-i18n-aria-label="Edit" title="Edit" data-i18n-title="Edit"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg#edit"></use></svg></button><button class="btn btn-secondary btn-sm" type="button" data-customer-menu="${escapeHTML(c.id)}" aria-haspopup="menu" data-i18n="Actions">Actions</button><button type="button" class="btn btn-secondary btn-sm btn-icon btn-icon-delete" data-delete-customer="${escapeHTML(c.id)}" aria-label="Delete" data-i18n-aria-label="Delete" title="Delete" data-i18n-title="Delete"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg#delete"></use></svg></button></div></td></tr>`;}).join("")}
  <tr id="customerSearchEmpty" ${DB.customers.length ? "hidden" : ""}><td colspan="10" class="empty" data-i18n="No customers found">No customers found</td></tr></tbody></table></div></div></div>
  <div id="customerContextMenu" class="customer-context-menu" role="menu" aria-label="Customer actions" data-i18n-aria-label="Customer actions" hidden>
    <button type="button" role="menuitem" data-customer-action="statement" data-i18n="Statement">Statement</button>
    <button type="button" role="menuitem" data-customer-action="invoice" data-i18n="New Invoice">New Invoice</button>
    <button type="button" role="menuitem" data-customer-action="return" data-i18n="New Return Sales">New Return Sales</button>
    <button type="button" role="menuitem" data-customer-action="receipt" data-i18n="Receipt">Receipt</button>
  </div>`;
  const menu = document.getElementById("customerContextMenu");
  const showMenu = (id, x, y) => {
    menu.dataset.customerId = id;
    menu.hidden = false;
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - menu.offsetHeight))}px`;
    menu.querySelector('[role="menuitem"]').focus();
  };
  container.querySelectorAll("[data-customer-id]").forEach((row) => row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const rect = row.getBoundingClientRect();
    showMenu(row.dataset.customerId, event.clientX || rect.left, event.clientY || rect.bottom);
  }));
  container.querySelectorAll("[data-customer-menu]").forEach((button) => button.addEventListener("click", () => {
    const rect = button.getBoundingClientRect();
    showMenu(button.dataset.customerMenu, rect.left, rect.bottom);
  }));
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Tab") { closeCustomerContextMenu(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...menu.querySelectorAll('[role="menuitem"]')];
    const index = buttons.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  });
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-customer-action]");
    if (!button) return;
    const customer = DB.customers.find((item) => item.id === menu.dataset.customerId);
    closeCustomerContextMenu();
    if (!customer) { toast("Customer not found.", "error"); return; }
    if (button.dataset.customerAction === "statement") {
      const rows=getCustomerStatement(customer.name).map((d)=>`<tr><td>${formatDate(d.date)}</td><td class="text-right">${money(d.debit)}</td><td class="text-right">${money(d.credit)}</td><td class="text-right">${money(d.balance)}</td></tr>`).join("")||`<tr><td colspan="4" class="empty" data-i18n="No activity yet">No activity yet</td></tr>`;
      openModal("Daily statement",`<p><strong>${escapeHTML(customer.name)}</strong></p><div class="table-wrap"><table><thead><tr><th data-i18n="Date">Date</th><th class="text-right" data-i18n="Debit">Debit</th><th class="text-right" data-i18n="Credit">Credit</th><th class="text-right" data-i18n="Remaining balance">Remaining balance</th></tr></thead><tbody>${rows}</tbody></table></div>`,`<button class="btn btn-secondary" data-close-modal data-i18n="Close">Close</button>`);
      const print = document.getElementById("modalPrint");
      print.hidden = false;
      print.onclick = () => {
        document.body.classList.add("printing-daily-statement");
        try { window.print(); }
        catch (error) { console.error("Could not print daily statement.", error); toast("Could not print daily statement.", "error"); }
        finally { document.body.classList.remove("printing-daily-statement"); }
      };
    } else if (button.dataset.customerAction === "invoice") {
      navigate("invoices");
      editInvoice();
      if (!DB.products.length) return;
      const field = document.getElementById("invoiceCustomer");
      if (field) { field.value = customer.name; field.dispatchEvent(new Event("change", { bubbles: true })); }
    } else if (button.dataset.customerAction === "return") {
      navigate("creditnotes");
      editCreditNote();
      document.getElementById("creditCustomer").value = customer.name;
    } else if (button.dataset.customerAction === "receipt") {
      navigate("paymentreceipts");
    }

  });
  document.getElementById("addCustomerBtn").addEventListener("click",()=>openCustomerForm());
  container.querySelector("#customerSearch").addEventListener("input", (event)=>{
    closeCustomerContextMenu();
    const term=event.target.value.trim().toLowerCase();
    let visible=0;
    container.querySelectorAll("[data-customer-name]").forEach((row)=>{
      row.hidden=!row.dataset.customerName.toLowerCase().includes(term);
      if (!row.hidden) visible++;
    });
    container.querySelector("#customerSearchEmpty").hidden=visible>0;
  });
  container.querySelectorAll("[data-edit-customer]").forEach((button)=>{
    button.addEventListener("click",()=>{
      const customer=DB.customers.find((item)=>item.id===button.dataset.editCustomer);
      if(!customer){toast("Customer not found.","error");return;}
      openCustomerForm(customer);
    });
  });
  container.querySelectorAll("[data-delete-customer]").forEach((button)=>{
    button.addEventListener("click",()=>{
      const customer=DB.customers.find((item)=>item.id===button.dataset.deleteCustomer);
      if(!customer){toast("Customer not found.","error");return;}
      const name=customer.name.trim().toLowerCase();
      if(DB.products.some((product)=>product.customerId===customer.id) ||
        ["invoices","quotations","creditNotes","receipts"].some((collection)=>
        DB[collection].some((record)=>record.customer.trim().toLowerCase()===name))){
        toast("Cannot delete a customer with linked records.","error");return;
      }
      if(!confirm(uiTranslate("Delete {{name}}?",{name:customer.name})))return;
      const previous=DB;
      DB={...DB,customers:DB.customers.filter((item)=>item.id!==customer.id)};
      try { saveDB(); } catch(error) { DB=previous; return; }
      navigate("accounts");toast("Customer deleted","success");
    });
  });
}
