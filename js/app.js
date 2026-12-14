const TAB_TITLES = {
  dashboard:"Overview", products:"Inventory Overview", purchases:"Purchases", warehouse:"Warehouse Overview", invoices:"Invoices", receipt:"Cash Sales", paymentreceipts:"Payment Receipt",
  quotations:"Quotations", creditnotes:"Credit Notes", accounts:"Accounts", Expenses:"Expenses Overview", profile:"Profile"
};
const PROFILE_KEY = "smart-stock-profile";
const PROFILE_CHAT_KEY = "smart-stock-profile-chat";
function profileChatStorageKey() {
  return activeDBKey === DB_KEY ? PROFILE_CHAT_KEY : `${PROFILE_CHAT_KEY}:${activeDBKey}`;
}
let currentTab = "";
let profileReturnTab = "dashboard";
let profileChatDraft = "";
const DASHBOARD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function overviewMonthKey(year, index) {
  return `${String(year).padStart(4,"0")}-${String(index+1).padStart(2,"0")}`;
}

function overviewSparkline(values) {
  if (values.length === 1) values = [values[0], values[0]];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const points = values.map((value, index) =>
    `${(index * 100 / (values.length - 1)).toFixed(2)},${range ? (28 - (value - min) / range * 24).toFixed(2) : "16"}`).join(" ");
  return `<svg class="overview-sparkline" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}"></polyline></svg>`;
}

function profileStorageKey(accountId) {
  const id = accountId || (typeof AUTH_PROFILE_ID === "string" && AUTH_PROFILE_ID) ||
    (typeof AUTH_ACCOUNT_ID === "string" && AUTH_ACCOUNT_ID) || "admin";
  return id === "admin" ? PROFILE_KEY : `${PROFILE_KEY}:${id}`;
}

function loadProfile(accountId) {
  try {
    const saved = localStorage.getItem(profileStorageKey(accountId));
    if (!saved) return {};
    const profile = JSON.parse(saved);
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) throw new Error("Saved profile data is invalid.");
    return profile;
  } catch (error) {
    console.error("Could not load profile.", error);
    toast(`Could not load profile: ${error.message}`, "error");
    return {};
  }
}

function isProfilePhotoData(photo) {
  return typeof photo === "string" && /^data:[a-z0-9.+/;=_-]*;base64,[a-z0-9+/]+={0,2}$/i.test(photo);
}

function updateOverviewProfile() {
  const photo = document.getElementById("overviewProfilePhoto");
  const initials = document.getElementById("overviewProfileInitials");
  const profile = loadProfile();
  const validPhoto = isProfilePhotoData(profile.photo);
  photo.onerror = () => { photo.hidden = true; initials.hidden = false; };
  if (validPhoto) photo.src = profile.photo;
  else photo.removeAttribute("src");
  photo.hidden = !validPhoto;
  initials.hidden = validPhoto;
  initials.textContent = typeof profile.initials === "string" && profile.initials ? profile.initials : "U";
}

function dashboardDetail(type) {
  const matchesDate = (date) => !overviewMonthFilter || date.startsWith(`${overviewMonthFilter}-`);
  const financials=getFinancialSummary(matchesDate);
  const paid=DB.invoices.filter((invoice)=>invoice.status==="Paid" && matchesDate(invoice.date));
  const details = {
    sales: { title: "Net Sales", rows: [
      ...paid.map((i)=>[i.date, i.number, i.total-(i.taxAmount||0)]),
      ...DB.receipts.filter((r)=>r.kind==="sale" && r.paymentMethod!=="Credit" && matchesDate(r.date)).map((r)=>[r.date, r.number, r.amount]),
      ...DB.receipts.filter((r)=>r.kind==="return" && r.paymentMethod!=="Credit" && matchesDate(r.date)).map((r)=>[r.date, r.number, -r.amount]),
      ...DB.creditNotes.filter((c)=>c.status!=="Draft" && matchesDate(c.date)).map((c)=>[c.date, c.number, -c.amount])
    ] },
    stock: { title: "Stock value", rows: DB.products.map((p)=>["", p.name, p.stock*p.cost]) },
    expenses: { title: "Expenses", rows: DB.expenses.filter((e)=>matchesDate(e.date)).map((e)=>[e.date, e.description, e.amount]) },
    cost: { title: "Cost of goods sold", rows: [...paid.flatMap((invoice)=>invoice.items.map((item)=>{
      const product=DB.products.find((p)=>p.id===item.productId||p.name===item.name);
      return [invoice.date, `${invoice.number} — ${item.name}`, (item.cost ?? product?.cost ?? 0)*item.qty];
    })), ...DB.receipts.filter((r)=>(r.kind==="sale" || r.kind==="return") && r.paymentMethod!=="Credit" && matchesDate(r.date)).flatMap((receipt)=>receipt.items.map((item)=>[receipt.date, `${receipt.number} — ${item.name}`, (receipt.kind==="return" ? -1 : 1)*item.cost*item.qty]))] },
    profit: { title: "Net profit (estimated)", rows: [
      ["", "Paid sales, net of credits", financials.sales],
      ["", "Cost of goods sold", -financials.costOfGoods],
      ["", "Expenses", -financials.expenses]
    ], translated: true }
  };
  const detail=details[type];
  if (!detail) return;
  const rows=detail.rows.map(([date, name, amount])=>`<tr><td>${date ? formatDate(date) : ""}</td><td ${detail.translated ? `data-i18n="${escapeHTML(name)}"` : ""}>${escapeHTML(name)}</td><td class="text-right">${money(amount)}</td></tr>`).join("");
  openModal(detail.title, `<div class="table-wrap"><table><thead><tr><th data-i18n="Date">Date</th><th data-i18n="Description">Description</th><th class="text-right" data-i18n="Amount">Amount</th></tr></thead><tbody>${rows || `<tr><td colspan="3" class="empty" data-i18n="No details yet">No details yet</td></tr>`}</tbody></table></div>`, `<button class="btn btn-secondary" data-close-modal data-i18n="Close">Close</button>`);
}

function renderDashboard(container, selectedYear = overviewMonthFilter ? Number(overviewMonthFilter.slice(0,4)) : new Date().getFullYear(), view = "chart", archiveOpen = null) {
  const financials=getFinancialSummary((date)=>!overviewMonthFilter || date.startsWith(`${overviewMonthFilter}-`));
  const stockValue=DB.products.reduce((sum,p)=>sum+p.stock*p.cost,0);
  const currentYear=new Date().getFullYear();
  const trends = Array.from({length: new Date().getMonth() + 1}, (_, index) => {
    const prefix = `${currentYear}-${String(index + 1).padStart(2, "0")}-`;
    return getFinancialSummary((date) => date.startsWith(prefix));
  });
  const years=new Set([currentYear, currentYear-1, ...DB.annualArchives.map((archive)=>archive.year)]);
  for (const record of [...DB.invoices, ...DB.receipts, ...DB.expenses, ...DB.creditNotes]) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(record.date)) {
      const year=Number(record.date.slice(0,4));
      if (year>0 && year<=currentYear) years.add(year);
    }
  }
  const archive=DB.annualArchives.find((entry)=>entry.year===selectedYear);
  const months=archive ? archive.months : getMonthlyPerformance(selectedYear);
  const monthInvoices = (month) => `<div class="table-wrap month-invoice-table"><table><thead><tr><th data-i18n="Number">Number</th><th data-i18n="Customer">Customer</th><th data-i18n="Date">Date</th><th data-i18n="Status">Status</th><th class="text-right" data-i18n="Total">Total</th></tr></thead><tbody>${DB.invoices.filter((invoice)=>invoice.date.startsWith(`${month}-`)).slice().reverse().map((invoice)=>`<tr><td>${escapeHTML(invoice.number)}</td><td>${escapeHTML(invoice.customer)}</td><td>${formatDate(invoice.date)}</td><td data-i18n="${escapeHTML(invoice.status)}">${escapeHTML(invoice.status)}</td><td class="text-right">${money(invoice.total,invoice.currency)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty" data-i18n="No invoices yet">No invoices yet</td></tr>`}</tbody></table></div>`;
  const values=months.flatMap((month)=>[month.sales, month.profit]);
  const max=Math.max(0, ...values);
  const min=Math.min(0, ...values);
  const range=max-min || 1;
  const zero=(-min/range)*100;
  const annualRows=DB.annualArchives.slice().sort((a,b)=>b.year-a.year).map((entry)=>{
    const sales=entry.months.reduce((sum,month)=>sum+month.sales,0);
    const profit=entry.months.reduce((sum,month)=>sum+month.profit,0);
    const monthRows=entry.months.map((month,index)=>{
      const id=`archive-${entry.year}-month-${index+1}`;
      const days=month.days ? `<table><thead><tr><th data-i18n="Date">Date</th><th class="text-right" data-i18n="Sales">Sales</th><th class="text-right" data-i18n="Estimated profit">Estimated profit</th></tr></thead><tbody>${month.days.map((day,dayIndex)=>`<tr><td>${String(entry.year).padStart(4,"0")}-${String(index+1).padStart(2,"0")}-${String(dayIndex+1).padStart(2,"0")}</td><td class="text-right">${money(day.sales)}</td><td class="text-right">${money(day.profit)}</td></tr>`).join("")}</tbody></table>` :
        `<p class="muted" data-i18n="Daily figures are unavailable for this archive. Refresh it to capture current records.">Daily figures are unavailable for this archive. Refresh it to capture current records.</p>`;
      const open = archiveOpen?.year === entry.year && archiveOpen.month === index;
      return `<tr class="archive-toggle-row" data-archive-toggle data-archive-year="${entry.year}" data-archive-month="${index}"><td><button type="button" class="archive-toggle" aria-expanded="${open}" aria-controls="${id}"><span data-i18n="${DASHBOARD_MONTHS[index]}">${DASHBOARD_MONTHS[index]}</span></button></td><td class="text-right">${money(month.sales)}</td><td class="text-right">${money(month.profit)}</td></tr><tr id="${id}" ${open?"":"hidden"}><td colspan="3" class="archive-breakdown">${days}</td></tr>`;
    }).join("");
    const id=`archive-${entry.year}`;
    const open = archiveOpen?.year === entry.year;
    return `<tr class="archive-toggle-row" data-archive-toggle><td>${entry.year}</td><td class="text-right">${money(sales)}</td><td class="text-right">${money(profit)}</td><td>${escapeHTML(entry.archivedAt.slice(0,10))}</td><td class="text-right"><button type="button" class="archive-toggle archive-action" aria-expanded="${open}" aria-controls="${id}" title="View" data-i18n-title="View"><span class="sr-only"><span data-i18n="View">View</span> ${entry.year}</span></button></td></tr><tr id="${id}" ${open?"":"hidden"}><td colspan="5" class="archive-breakdown"><table><thead><tr><th data-i18n="Month">Month</th><th class="text-right" data-i18n="Sales">Sales</th><th class="text-right" data-i18n="Estimated profit">Estimated profit</th></tr></thead><tbody>${monthRows}</tbody></table></td></tr>`;
  }).join("");
  const profile = loadProfile();
  const username = (typeof profile.name === "string" && profile.name.trim()) ||
    (typeof AUTH_USERNAME === "string" ? AUTH_USERNAME.trim() : "");
  container.innerHTML=`
    <section class="welcome-banner" aria-label="Overview" data-i18n-aria-label="Overview">
      ${username ? `<h2 data-i18n="Welcome {{name}}" data-i18n-param-name="${escapeHTML(username)}">Welcome ${escapeHTML(username)}</h2>` : `<h2 data-i18n="Welcome">Welcome</h2>`}
    </section>
    <div class="cards-grid dashboard-metrics">
      <button type="button" class="card dashboard-card" data-dashboard-detail="sales"><span class="card-label" data-i18n="Net Sales">Net Sales</span><span class="card-value positive">${money(financials.sales)}</span>${overviewSparkline(trends.map((month)=>month.sales))}<span class="sparkline-caption" data-i18n="Current year trend">Current year trend</span></button>
      <button type="button" class="card dashboard-card" data-dashboard-detail="profit"><span class="card-label" data-i18n="Net profit (estimated)">Net profit (estimated)</span><span class="card-value ${financials.profit>=0?"positive":"negative"}">${money(financials.profit)}</span>${overviewSparkline(trends.map((month)=>month.profit))}<span class="sparkline-caption" data-i18n="Current year trend">Current year trend</span></button>
      <button type="button" class="card dashboard-card" data-dashboard-detail="cost"><span class="card-label" data-i18n="Cost of goods sold">Cost of goods sold</span><span class="card-value">${money(financials.costOfGoods)}</span>${overviewSparkline(trends.map((month)=>month.costOfGoods))}<span class="sparkline-caption" data-i18n="Current year trend">Current year trend</span></button>
      <button type="button" class="card dashboard-card" data-dashboard-detail="stock"><span class="card-label" data-i18n="Stock value">Stock value</span><span class="card-value">${money(stockValue)}</span><span class="sparkline-caption" data-i18n="Current stock value">Current stock value</span></button>
    </div>
    <div class="overview-stock"><button type="button" class="btn btn-secondary btn-sm" data-dashboard-detail="expenses"><span data-i18n="Expenses">Expenses</span>: ${money(financials.expenses)}</button></div>
    ${overviewMonthFilter ? `<div class="overview-filter"><span data-i18n="Showing live records for {{month}}" data-i18n-param-month="${overviewMonthFilter}">Showing live records for ${overviewMonthFilter}</span><button type="button" class="btn btn-secondary btn-sm" id="clearOverviewMonth" data-i18n="Clear month filter">Clear month filter</button><span class="muted" data-i18n="Stock value is current; archive charts remain snapshots.">Stock value is current; archive charts remain snapshots.</span></div>` : ""}
    <div class="panel monthly-performance"><div class="panel-header"><h2 data-i18n="Monthly sales and profit">Monthly sales and profit</h2></div><div class="panel-body">
      <div class="dashboard-toolbar"><div class="dashboard-controls"><label for="performanceYear" data-i18n="Year">Year</label>
      <select id="performanceYear">${[...years].sort((a,b)=>b-a).map((year)=>`<option value="${year}" ${year===selectedYear?"selected":""}>${year}</option>`).join("")}</select>
      ${selectedYear<currentYear ? `<button type="button" class="btn btn-secondary" id="archiveYear" data-i18n="${archive?"Refresh archive":"Archive year"}">${archive?"Refresh archive":"Archive year"}</button>` : ""}
      <span class="muted" data-i18n="${archive?"Archived snapshot":"Live data"}">${archive?"Archived snapshot":"Live data"}</span></div>
      <div class="dashboard-view-toggle" role="group" aria-label="View" data-i18n-aria-label="View"><button type="button" class="btn btn-secondary btn-sm" data-dashboard-view="chart" aria-pressed="${view==="chart"}" data-i18n="Chart">Chart</button><button type="button" class="btn btn-secondary btn-sm" data-dashboard-view="table" aria-pressed="${view==="table"}" data-i18n="Table">Table</button></div></div>
      <p class="muted overview-explanation" data-i18n="Sales exclude invoice tax and subtract credit notes. Profit also subtracts cost of goods sold and expenses.">Sales exclude invoice tax and subtract credit notes. Profit also subtracts cost of goods sold and expenses.</p>
      <div class="monthly-figures table-wrap" ${view==="table"?"":"hidden"}><table><thead><tr><th data-i18n="Month">Month</th><th class="text-right" data-i18n="Sales">Sales</th><th class="text-right" data-i18n="Estimated profit">Estimated profit</th></tr></thead><tbody>${months.map((month,index)=>{
        const key=overviewMonthKey(selectedYear,index);
        const open=overviewMonthFilter===key;
        const id=`month-invoices-${selectedYear}-${index+1}`;
        return `<tr data-select-month="${index}"><td><button type="button" class="month-select" aria-expanded="${open}" aria-controls="${id}"><span data-i18n="${DASHBOARD_MONTHS[index]}">${DASHBOARD_MONTHS[index]}</span></button></td><td class="text-right">${money(month.sales)}</td><td class="text-right">${money(month.profit)}</td></tr><tr id="${id}" ${open?"":"hidden"}><td colspan="3" class="month-invoice-breakdown"><div class="month-invoice-heading"><strong data-i18n="Invoices">Invoices</strong><button type="button" class="btn btn-secondary btn-sm" data-view-month-invoices data-i18n="View invoices">View invoices</button></div>${open ? monthInvoices(key) : ""}</td></tr>`;
      }).join("")}</tbody></table></div>
      <div class="monthly-visual" ${view==="chart"?"":"hidden"}>
      <div class="chart-legend"><span><i class="legend-swatch sales"></i><span data-i18n="Sales">Sales</span></span><span><i class="legend-swatch profit"></i><span data-i18n="Estimated profit">Estimated profit</span></span></div>
      <div class="chart-scroll"><div class="monthly-chart" style="--chart-zero:${zero}%" aria-hidden="true">${months.map((month,index)=>`<div class="chart-month"><div class="chart-bars">${["sales","profit"].map((key)=>`<div class="chart-track"><span class="chart-bar ${key} ${month[key]<0?"below":"above"}" style="height:${Math.abs(month[key])/range*100}%"></span></div>`).join("")}</div><span>${index+1}</span></div>`).join("")}</div></div>
      </div>
    </div></div>
    ${overviewMonthFilter && view==="chart" ? `<div class="panel"><div class="panel-header"><h2 data-i18n="Invoices">Invoices</h2><button type="button" class="btn btn-secondary btn-sm" data-view-month-invoices data-i18n="View invoices">View invoices</button></div><div class="panel-body">${monthInvoices(overviewMonthFilter)}</div></div>` : ""}
    <div class="panel"><div class="panel-header"><h2 data-i18n="Annual archives">Annual archives</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Year">Year</th><th class="text-right" data-i18n="Sales">Sales</th><th class="text-right" data-i18n="Estimated profit">Estimated profit</th><th data-i18n="Archived on">Archived on</th><th class="text-right" data-i18n="Actions">Actions</th></tr></thead><tbody>${annualRows||`<tr><td colspan="5" class="empty" data-i18n="No annual archives yet">No annual archives yet</td></tr>`}</tbody></table></div></div></div>`;
  container.querySelectorAll("[data-dashboard-detail]").forEach((button)=>{
    button.addEventListener("click",()=>dashboardDetail(button.dataset.dashboardDetail));
  });
  container.querySelectorAll("[data-archive-toggle]").forEach((row)=>{
    row.addEventListener("click",()=>{
      const button=row.querySelector("button");
      const detail=row.nextElementSibling;
      if (row.dataset?.archiveMonth != null) {
        const year = Number(row.dataset.archiveYear);
        const month = Number(row.dataset.archiveMonth);
        overviewMonthFilter = overviewMonthKey(year,month);
        renderDashboard(container,year,view,{year,month:detail.hidden ? month : null});
        container.querySelector(`[aria-controls="archive-${year}-month-${month+1}"]`)?.focus();
        return;
      }
      detail.hidden=!detail.hidden;
      button.setAttribute("aria-expanded",String(!detail.hidden));
    });
  });
  container.querySelectorAll("[data-select-month]").forEach((row)=>{
    row.addEventListener("click",()=>{
      const month = Number(row.dataset.selectMonth);
      const selected=overviewMonthKey(selectedYear,month);
      overviewMonthFilter = overviewMonthFilter === selected ? "" : selected;
      renderDashboard(container,selectedYear,view);
      container.querySelector(`[data-select-month="${month}"] button`)?.focus();
    });
  });
  container.querySelector("#clearOverviewMonth")?.addEventListener("click",()=>{
    overviewMonthFilter = "";
    renderDashboard(container,selectedYear,view);
  });
  container.querySelectorAll("[data-view-month-invoices]").forEach((button)=>button.addEventListener("click",()=>navigate("invoices")));
  container.querySelector("#performanceYear").addEventListener("change",(event)=>{
    overviewMonthFilter = "";
    renderDashboard(container,Number(event.target.value),view);
  });
  container.querySelectorAll("[data-dashboard-view]").forEach((button)=>{
    button.addEventListener("click",()=>{
      const selectedView = button.dataset.dashboardView;
      renderDashboard(container,selectedYear,selectedView);
      container.querySelector(`[data-dashboard-view="${selectedView}"]`)?.focus();
    });
  });
  const archiveButton=container.querySelector("#archiveYear");
  if (archiveButton) archiveButton.addEventListener("click",()=>{
    if (archive && !confirm(uiTranslate("Refresh this archive using current records?"))) return;
    try {
      archiveYear(selectedYear);
    } catch (error) {
      toast(`Could not save annual archive: ${error.message}`,"error");
      return;
    }
    renderDashboard(container,selectedYear,view);
    toast("Annual archive saved","success");
  });
}
function renderProfile(container) {
  const fields=["name","email","phone","jobTitle","shiftNotes","staffId","branch","workSchedule","photo","initials"];
  const savedProfile=loadProfile();
  const profile=Object.fromEntries(fields.map((field)=>[field,typeof savedProfile[field]==="string"?savedProfile[field]:""]));
  const isAdmin=typeof AUTH_ROLE !== "undefined" && AUTH_ROLE === "admin";
  const currentId=typeof AUTH_ACCOUNT_ID === "string" && AUTH_ACCOUNT_ID || "admin";
  const displayName=profile.name||(typeof AUTH_USERNAME === "string" && AUTH_USERNAME)||"";
  const roleLabel=typeof AUTH_ROLE !== "undefined" ? (AUTH_ROLE === "admin" ? "Administrator" : AUTH_ROLE === "warehouse" ? "Warehouse Keeper" : "") : "";
  container.innerHTML=`
    <div class="panel profile-panel"><div class="panel-body">
      <div class="profile-page-header">
        <button type="button" id="profileAvatarPreview" class="profile-page-avatar" aria-label="Change profile photo" data-i18n-aria-label="Change profile photo" aria-describedby="profilePhotoHelp"></button>
        <input id="profilePhoto" type="file" hidden>
        <div class="profile-heading"><h2 ${displayName ? "" : 'data-i18n="Your profile"'}>${escapeHTML(displayName||"Your profile")}</h2>${roleLabel ? `<span class="profile-role-badge" data-i18n="${roleLabel}">${roleLabel}</span>` : ""}<p>${escapeHTML(profile.jobTitle||profile.email)}</p></div>
        <button type="button" id="editProfileBtn" class="btn btn-secondary btn-sm" aria-expanded="false" aria-controls="profileEdit" data-i18n="Edit Profile">Edit Profile</button>
      </div>
      <div id="profileEdit" hidden>
      <small id="profilePhotoHelp" data-i18n="Click the avatar to choose an image supported by your browser. Save your profile to keep changes.">Click the avatar to choose an image supported by your browser. Save your profile to keep changes.</small>
      <form id="profileForm" class="form-grid">
        <div class="field"><label for="profileName" data-i18n="Name">Name</label><input id="profileName" name="name" value="${escapeHTML(profile.name)}" required></div>
        <div class="field"><label for="profileEmail" data-i18n="Email">Email</label><input id="profileEmail" name="email" type="email" value="${escapeHTML(profile.email)}"></div>
        <div class="field"><label for="profilePhone" data-i18n="Phone Number">Phone Number</label><input id="profilePhone" name="phone" type="tel" value="${escapeHTML(profile.phone)}"></div>
        <div class="field"><label for="profileJobTitle" data-i18n="Job Title">Job Title</label><input id="profileJobTitle" name="jobTitle" value="${escapeHTML(profile.jobTitle)}"></div>
        <div class="field"><label for="profileStaffId" data-i18n="Staff ID">Staff ID</label><input id="profileStaffId" name="staffId" value="${escapeHTML(profile.staffId)}"></div>
        <div class="field"><label for="profileBranch" data-i18n="Assigned branch or location">Assigned branch or location</label><input id="profileBranch" name="branch" value="${escapeHTML(profile.branch)}"></div>
        <div class="field full"><label for="profileSchedule" data-i18n="Work schedule">Work schedule</label><textarea class="profile-short-text" rows="2" id="profileSchedule" name="workSchedule">${escapeHTML(profile.workSchedule)}</textarea></div>
        <div class="field full"><label for="profileNotes" data-i18n="Shift Notes">Shift Notes</label><textarea class="profile-short-text" rows="2" id="profileNotes" name="shiftNotes">${escapeHTML(profile.shiftNotes)}</textarea></div>
        <div class="field full"><div><button class="btn btn-sm" type="submit" data-i18n="Save profile">Save profile</button></div></div>
      </form>
      ${isAdmin ? `<section class="profile-account-settings">
        <h3 data-i18n="Staff accounts and permissions">Staff accounts and permissions</h3>
        <p class="muted" data-i18n="Accounts are local to this browser and roles restrict the interface, not access to browser data.">Accounts are local to this browser and roles restrict the interface, not access to browser data.</p>
        <p class="muted" data-i18n="Changes do not sign out other open sessions.">Changes do not sign out other open sessions.</p>
        <div class="profile-account-actions" role="group" aria-label="Staff account management" data-i18n-aria-label="Staff account management">
          ${currentId === "admin" ? '<button type="button" class="btn btn-secondary btn-sm" id="adminAccountBtn" data-i18n="Change administrator login">Change administrator login</button>' : ""}
          <button type="button" class="btn btn-secondary btn-sm" id="warehouseAccountBtn" data-i18n="Set warehouse keeper login">Set warehouse keeper login</button>
          <button type="button" class="btn btn-sm" id="addStaffAccount" data-i18n="Add staff account">Add staff account</button>
        </div>
        <div id="staffAccountList" class="profile-account-list"></div>
      </section>` : ""}
      </div>
    </div></div>
    <section class="panel profile-chat" aria-labelledby="profileChatTitle">
      <div class="panel-header"><h2 id="profileChatTitle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H6l-3 2v-5a8.5 8.5 0 1 1 18-5.5Z"></path></svg><span class="sr-only" data-i18n="Internal chat">Internal chat</span></h2><small class="muted" data-i18n="Local demo; messages stay in this browser.">Local demo; messages stay in this browser.</small></div>
      <div class="panel-body">
        <div id="profileChatMessages" class="profile-chat-messages" aria-live="polite"></div>
        <form id="profileChatForm" class="profile-chat-form">
          <label class="sr-only" for="profileChatInput" data-i18n="Message">Message</label>
          <textarea id="profileChatInput" rows="1" placeholder="Message" data-i18n-placeholder="Message" required></textarea>
          <button id="profileChatSend" class="btn btn-sm btn-icon" type="submit" aria-label="Send message" data-i18n-aria-label="Send message" title="Send message" data-i18n-title="Send message"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"></path><path d="m22 2-7 20-4-9-9-4 20-7Z"></path></svg></button>
        </form>
      </div>
    </section>`;
  const form=document.getElementById("profileForm");
  const photoInput=document.getElementById("profilePhoto");
  const preview=document.getElementById("profileAvatarPreview");
  const edit=document.getElementById("profileEdit");
  const editButton=document.getElementById("editProfileBtn");
  editButton.addEventListener("click",()=>{
    edit.hidden=!edit.hidden;
    editButton.setAttribute("aria-expanded",String(!edit.hidden));
  });
  const renderAccounts=()=>{
    if (!isAdmin || typeof accountDirectory !== "function") return;
    let accounts;
    try { accounts=accountDirectory(); }
    catch(error) {
      console.error("Could not load staff accounts.",error);
      toast(`Could not load staff accounts: ${error.message}`,"error");
      return;
    }
    document.getElementById("staffAccountList").innerHTML=accounts.map((entry)=>{
      const staffId=entry.id.startsWith("staff:") ? entry.id.slice(6) : "";
      const nameId=`staff-name-${staffId || entry.id}`;
      const label=entry.role === "admin" ? "Administrator" : "Warehouse Keeper";
      const remove=entry.id !== "admin" && entry.id !== currentId
        ? `<button type="button" class="btn btn-secondary btn-sm btn-icon" ${staffId ? `data-remove-staff="${staffId}"` : 'data-remove-warehouse'} aria-label="Remove" data-i18n-aria-label="Remove" aria-describedby="${nameId}" title="Remove" data-i18n-title="Remove"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 10v6M14 10v6"></path></svg></button>` : "";
      return `<div class="profile-account-row"><span><strong id="${nameId}">${escapeHTML(entry.username)}</strong><span class="profile-role-badge ${entry.role === "admin" ? "profile-role-admin" : "profile-role-warehouse"}" data-i18n="${label}">${label}</span></span><span>${staffId ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-staff="${staffId}" data-i18n="Edit">Edit</button>` : ""}${remove}</span></div>`;
    }).join("");
  };
  if (isAdmin && typeof accountDirectory === "function") {
    document.getElementById("adminAccountBtn")?.addEventListener("click",()=>showAdminAccountForm(renderAccounts));
    document.getElementById("warehouseAccountBtn").addEventListener("click",()=>showWarehouseAccountForm(renderAccounts));
    document.getElementById("addStaffAccount").addEventListener("click",()=>showStaffAccountForm(null,renderAccounts));
    document.getElementById("staffAccountList").addEventListener("click",(event)=>{
      const editStaff=event.target.closest("[data-edit-staff]");
      const removeStaff=event.target.closest("[data-remove-staff]");
      const removeWarehouse=event.target.closest("[data-remove-warehouse]");
      if(editStaff) showStaffAccountForm(editStaff.dataset.editStaff,renderAccounts);
      if(removeStaff) removeStaffAccount(removeStaff.dataset.removeStaff,renderAccounts);
      if(removeWarehouse) removeWarehouseAccount(renderAccounts);
    });
  }
  renderAccounts();
  initProfileChat();
  let photo=profile.photo;
  let readVersion=0;
  let reading=false;
  const updatePreview=()=>{
    preview.replaceChildren();
    if(isProfilePhotoData(photo)){
      const image=document.createElement("img");
      image.onerror=()=>{
        if(image.parentNode===preview) preview.textContent=profile.initials||"U";
      };
      image.src=photo;
      image.alt="Profile photo";
      image.setAttribute("data-i18n-alt","Profile photo");
      preview.appendChild(image);
    } else {
      preview.textContent=profile.initials||"U";
    }
  };
  updatePreview();
  preview.addEventListener("click",()=>photoInput.click());
  photoInput.addEventListener("change",()=>{
    const version=++readVersion;
    const file=photoInput.files[0];
    photoInput.value="";
    reading=false;
    if(!file)return;
    reading=true;
    const reader=new FileReader();
    reader.onload=()=>{
      if(version!==readVersion)return;
      const result=reader.result;
      if(!isProfilePhotoData(result)){
        reading=false;
        toast("Could not read the selected photo.","error");
        return;
      }
      const image=document.createElement("img");
      image.onload=()=>{
        if(version!==readVersion)return;
        reading=false;
        photo=result;
        updatePreview();
      };
      image.onerror=()=>{
        if(version!==readVersion)return;
        reading=false;
        toast("Your browser could not display the selected image.","error");
      };
      image.src=result;
    };
    reader.onerror=()=>{
      if(version!==readVersion)return;
      reading=false;
      photoInput.value="";
      toast("Could not read the selected photo.","error");
    };
    reader.onabort=reader.onerror;
    reader.readAsDataURL(file);
  });
  form.addEventListener("submit",(event)=>{
    event.preventDefault();
    if(!form.reportValidity())return;
    if(reading){toast("Please wait for the photo to finish loading.","error");return;}
    const data=Object.fromEntries(new FormData(form));
    Object.keys(data).forEach((field)=>{data[field]=data[field].trim();});
    data.photo=photo;
    data.initials=profile.initials||data.name.split(/\s+/).map((part)=>part[0]).join("").slice(0,3).toUpperCase();
    try {
      localStorage.setItem(profileStorageKey(),JSON.stringify(data));
    } catch(error) {
      console.error("Could not save profile.",error);
      toast(`Could not save profile: ${error.message}`,"error");
      return;
    }
    updateOverviewProfile();
    toast("Profile saved","success");
    profileChatDraft=document.getElementById("profileChatInput").value;
    navigate(profileReturnTab);
  });
}
function initProfileChat() {
  const messagesElement=document.getElementById("profileChatMessages");
  const chatForm=document.getElementById("profileChatForm");
  const input=document.getElementById("profileChatInput");
  const send=document.getElementById("profileChatSend");
  input.value=profileChatDraft;
  input.addEventListener("input",()=>{profileChatDraft=input.value;});
  let messages;
  try {
    const saved=localStorage.getItem(profileChatStorageKey());
    messages=saved === null ? [] : JSON.parse(saved);
    if (!Array.isArray(messages) || messages.some((message)=>
      !message || typeof message.text!=="string" || !message.text.trim() ||
      typeof message.sentAt!=="string" || !Number.isFinite(Date.parse(message.sentAt)))) {
      throw new Error("Invalid chat data.");
    }
  } catch (error) {
    console.error("Could not load local chat.",error);
    messagesElement.textContent="Could not load local chat. Messages were not changed.";
    messagesElement.setAttribute("data-i18n", "Could not load local chat. Messages were not changed.");
    send.disabled=true;
    return;
  }
  const render=()=>{
    messagesElement.innerHTML=messages.map((message)=>`<article class="profile-chat-message"><time datetime="${escapeHTML(message.sentAt)}">${escapeHTML(new Date(message.sentAt).toLocaleString("en-US"))}</time><p>${escapeHTML(message.text)}</p></article>`).join("") ||
      `<p class="muted" data-i18n="No messages yet">No messages yet</p>`;
  };
  render();
  chatForm.addEventListener("submit",(event)=>{
    event.preventDefault();
    const text=input.value.trim();
    if (!text) {
      toast("Enter a message.","error");
      return;
    }
    const next=[...messages,{text,sentAt:new Date().toISOString()}];
    try {
      localStorage.setItem(profileChatStorageKey(),JSON.stringify(next));
    } catch (error) {
      console.error("Could not save local chat.",error);
      toast("Could not save the message in this browser.","error");
      return;
    }
    messages=next;
    input.value="";
    profileChatDraft="";
    render();
  });
}
function navigate(tab) {
  if (!AUTHENTICATED) return;
  const warehouseOnly=typeof isWarehouseKeeper === "function" && isWarehouseKeeper();
  const selected=warehouseOnly && !["warehouse","products","profile"].includes(tab) ? "warehouse" : TAB_TITLES[tab]?tab:"dashboard";
  if (selected === "profile" && currentTab && currentTab !== "profile") profileReturnTab = currentTab;
  currentTab = selected;
  if (warehouseOnly) {
    document.querySelectorAll(".nav-item").forEach((item)=>{item.hidden=!["products","warehouse"].includes(item.dataset.tab);});
    document.getElementById("salesMenu").hidden=true;
    document.getElementById("endOfDayBtn").hidden=true;
  }
  document.getElementById("dashboardLanguage").hidden=selected!=="dashboard";
  document.getElementById("headerProfile").hidden=false;
  document.getElementById("overviewProfile")?.setAttribute("aria-expanded", String(selected === "profile"));
  updateOverviewProfile();
  if (typeof ensureNotifications === "function") ensureNotifications();
  const salesMenu = document.getElementById("salesMenu");
  if(["invoices","receipt","creditnotes","paymentreceipts"].includes(selected)) {
    salesMenu.open=true;
  }
  if(["products","purchases","warehouse"].includes(selected)) {
    salesMenu.open=false;
  }
  document.querySelectorAll(".nav-item").forEach((item)=>item.classList.toggle("active",item.dataset.tab===selected));
  document.getElementById("pageTitle").textContent=TAB_TITLES[selected];
  document.getElementById("topbarActions").innerHTML="";
  if(location.hash!==`#${selected}`) location.hash=selected;
  const content=document.getElementById("content");
  const render={dashboard:renderDashboard,products:renderProducts,purchases:renderPurchases,warehouse:renderWarehouse,invoices:renderInvoices,receipt:renderReceipts,paymentreceipts:renderPaymentReceipts,quotations:renderQuotations,creditnotes:renderCreditNotes,accounts:renderAccounts,Expenses:renderUtilities,utilities:renderUtilities,profile:renderProfile};
  render[selected](content);
}
document.querySelectorAll(".nav-item").forEach((item)=>{
  item.addEventListener("click",(event)=>{
    event.preventDefault();
    if(item.getAttribute("aria-disabled")==="true")return;
    navigate(item.dataset.tab);
  });
});
window.addEventListener("hashchange",()=>{
  if (location.hash.slice(1) !== currentTab) navigate(location.hash.slice(1));
});
window.addEventListener("storage",(event)=>{
  if (event.storageArea === localStorage &&
      (event.key === AUTH_SESSION_PERSIST_KEY || event.key === null)) location.reload();
});
document.addEventListener("DOMContentLoaded",()=>{
  initTheme();
  document.getElementById("logoutBtn").addEventListener("click",logOut);
  document.getElementById("overviewProfile").addEventListener("click",()=>{
    navigate(currentTab === "profile" ? profileReturnTab : "profile");
  });
  if(!initAuth()) return;
  navigate(location.hash.slice(1)||"dashboard");
});
