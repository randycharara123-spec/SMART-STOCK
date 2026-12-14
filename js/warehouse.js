function renderWarehouse(container) {
  const warehouseOnly = typeof isWarehouseKeeper === "function" && isWarehouseKeeper();
  const low = DB.products.filter((p) => p.reorder !== null && p.stock <= p.reorder);
  container.innerHTML = `
    <div class="cards-grid warehouse-metrics">
      ${warehouseOnly ? "" : `<div class="card"><div class="card-label" data-i18n="Stock value">Stock value</div><div class="card-value">${money(DB.products.reduce((s,p)=>s+p.stock*p.cost,0))}</div></div>`}
      <div class="card"><div class="card-label" data-i18n="Total units">Total units</div><div class="card-value">${DB.products.reduce((s,p)=>s+p.stock,0)}</div></div>
      <div class="card"><div class="card-label" data-i18n="Low stock items">Low stock items</div><div class="card-value ${low.length ? "negative" : ""}">${low.length}</div></div>
    </div>
    <div class="warehouse-actions"><button class="btn" id="stockMoveBtn" data-i18n="Record movement">Record movement</button></div>
      <div class="panel"><div class="panel-header"><h2 data-i18n="Stock levels">Stock levels</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Barcode">Barcode</th><th data-i18n="Product name">Product name</th><th class="text-right" data-i18n="Store">Store</th><th class="text-right" data-i18n="Warehouse">Warehouse</th><th class="text-right" data-i18n="Stock qty">Stock qty</th><th data-i18n="Status">Status</th></tr></thead><tbody>
      ${DB.products.map((p)=>{const status=p.reorder===null?"Reorder level not set":p.stock<=p.reorder?"Reorder":"In stock";return `<tr><td>${escapeHTML(p.barcode || "—")}</td><td>${escapeHTML(p.name)}</td><td class="text-right">${p.stockByLocation.Store}</td><td class="text-right">${p.stockByLocation.Warehouse}</td><td class="text-right">${p.stock}</td><td><span class="badge ${status==="Reorder"?"badge-red":status==="In stock"?"badge-green":""}" data-i18n="${status}">${status}</span></td></tr>`;}).join("") || `<tr><td colspan="6" class="empty" data-i18n="No products found">No products found</td></tr>`}
      </tbody></table></div></div></div>
      <div class="panel"><div class="panel-header"><h2 data-i18n="Recent movements">Recent movements</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Date">Date</th><th data-i18n="Product">Product</th><th data-i18n="Type">Type</th><th class="text-right" data-i18n="Qty">Qty</th></tr></thead><tbody>
      ${DB.stockMoves.slice().reverse().slice(0,10).map((m)=>{
        const lines = m.items || [m];
        return `<tr><td>${formatDate(m.date)}</td><td>${lines.map((line)=>`<div>${escapeHTML(line.product)}</div>`).join("")}</td><td><span ${["Stock in", "Stock out", "Adjustment", "Invoice", "Purchase", "Transfer"].includes(m.type) ? `data-i18n="${escapeHTML(m.type)}"` : ""}>${escapeHTML(m.type)}</span>${m.fromLocation && m.toLocation ? ` (${escapeHTML(m.fromLocation)} → ${escapeHTML(m.toLocation)})` : m.location ? ` (${escapeHTML(m.location)})` : ""}</td><td class="text-right">${lines.map((line)=>`<div>${movementChange({type:m.type,qty:line.qty})}</div>`).join("")}</td></tr>`;
      }).join("") || `<tr><td colspan="4" class="empty" data-i18n="No movements yet">No movements yet</td></tr>`}
      </tbody></table></div></div></div>
    `;
  document.getElementById("stockMoveBtn").addEventListener("click", showStockMove);
}
function showStockMove() {
  if (!DB.products.length) {
    toast("Add a product before recording stock.", "error");
    return;
  }
  const items = [];
  openModal("Record stock movement", `
    <form id="stockForm" class="stock-form" data-explicit-save>
      <div class="field"><label for="productSearch" data-i18n="Search products or barcode">Search products or barcode</label>
        <div class="pos-commandbar"><div class="search-field"><svg class="search-icon" aria-hidden="true" focusable="false"><use href="resource-icons.svg#search"></use></svg><input id="productSearch" type="search" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="stockProductResults" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode">
          <button type="button" class="pos-scan-button" id="scanSearchBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M8 9v6m3-6v6m3-6v6m2-6v6"/></svg></button></div>
          <button type="button" class="btn" id="addStockProduct" data-i18n="Add">Add</button></div>
        <div id="stockProductResults" class="receipt-product-results" role="listbox" aria-label="Product search results" data-i18n-aria-label="Product search results" hidden></div>
        <span id="stockProductSearchEmpty" class="muted" role="status" data-i18n="No products found" hidden>No products found</span></div>
      <div class="field hidden" id="searchBarcodeScanner"><video id="searchBarcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video>
        <p id="searchBarcodeStatus" class="muted" role="status" data-i18n-live></p><button type="button" class="btn btn-secondary" id="stopSearchBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
      <div class="stock-movement-details">
        <div id="stockItems"></div>
        <div class="field stock-date"><label for="stockDate" data-i18n="Date">Date</label><input id="stockDate" name="date" type="date" value="${now()}" required></div>
      </div>
      <div class="field hidden" id="stockDestinationField"><label for="stockDestination" data-i18n="Destination location">Destination location</label><select id="stockDestination" name="destination">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}" ${location === "Warehouse" ? "selected" : ""}>${location}</option>`).join("")}</select></div>
      <div class="stock-movement-controls">
        <div class="field"><label for="stockType" data-i18n="Movement">Movement</label><select id="stockType" name="type"><option value="Stock in" data-i18n="Stock in">Stock in</option><option value="Stock out" data-i18n="Stock out">Stock out</option><option value="Transfer" data-i18n="Transfer">Transfer</option></select></div>
        <div class="field"><label for="stockLocation" data-i18n="Location">Location</label><select id="stockLocation" name="location">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}">${location}</option>`).join("")}</select></div>
      </div>
    </form>`, `<button class="btn" id="saveMoveBtn" data-i18n="Save">Save</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
  const form = document.getElementById("stockForm");
  const typeInput = document.getElementById("stockType");
  const locationInput = document.getElementById("stockLocation");
  const destinationField = document.getElementById("stockDestinationField");
  const search = document.getElementById("productSearch");
  const results = document.getElementById("stockProductResults");
  const empty = document.getElementById("stockProductSearchEmpty");
  const rows = document.getElementById("stockItems");
  let activeProductIndex = -1;
  const renderItems = () => {
    rows.innerHTML = items.map((item, index) => {
      const available = productStockAt(DB.products.find((product) => product.id === item.productId), locationInput.value);
      return `<div class="stock-item"><div class="stock-item-name"><strong>${escapeHTML(item.name)}</strong><button type="button" class="btn btn-secondary btn-sm" data-remove-stock-item="${index}" aria-label="Remove" data-i18n-aria-label="Remove" data-i18n="Remove">Remove</button></div><div class="field stock-item-quantity"><label for="stockQty${index}" data-i18n="Quantity">Quantity</label><input id="stockQty${index}" type="number" min="1" step="1" required value="${escapeHTML(item.qty)}" data-stock-qty="${index}" aria-label="Quantity (pieces)" data-i18n-aria-label="Quantity (pieces)"><span class="muted" data-i18n="Available stock: {{count}}" data-i18n-param-count="${available}">Available stock: ${available}</span></div></div>`;
    }).join("") ||
      `<p class="stock-items-empty muted" data-i18n="No items yet">No items yet</p>`;
  };
  const matches = () => {
    const term = search.value.trim().toLowerCase();
    return DB.products.filter((product) => [product.name, product.sku, product.category, product.barcode]
      .some((value) => (value || "").toLowerCase().includes(term)));
  };
  const closeSearch = () => {
    results.hidden = true;
    empty.hidden = true;
    activeProductIndex = -1;
    search.setAttribute("aria-expanded", "false");
    search.removeAttribute("aria-activedescendant");
  };
  const showResults = () => {
    if (!search.value.trim()) { results.innerHTML = ""; closeSearch(); return; }
    const found = matches();
    activeProductIndex = -1;
    search.removeAttribute("aria-activedescendant");
    results.innerHTML = found.map((product, index) => `<button type="button" role="option" id="stockProductOption${index}" aria-selected="false" tabindex="-1" data-stock-product="${escapeHTML(product.id)}">${escapeHTML(product.name)}${product.sku ? ` (${escapeHTML(product.sku)})` : ""}</button>`).join("");
    results.hidden = false;
    search.setAttribute("aria-expanded", "true");
    empty.hidden = found.length > 0;
  };
  const clearSearch = () => { search.value = ""; results.innerHTML = ""; closeSearch(); };
  const addProduct = (product) => {
    const existing = items.find((item) => item.productId === product.id);
    if (existing) {
      const quantity = Number(existing.qty);
      if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(quantity + 1)) {
        toast("Quantity must be a valid whole number.", "error");
        return;
      }
      existing.qty = quantity + 1;
    } else {
      items.push({ productId: product.id, name: product.name, qty: 1 });
    }
    renderItems();
    clearSearch();
    search.focus();
    closeSearch();
  };
  const addBarcode = (value) => {
    const found = DB.products.filter((product) => product.barcode && product.barcode.trim() === value.trim());
    if (found.length !== 1) {
      toast(found.length ? "Multiple products match this barcode." : "No product matches this barcode.", "error");
      return;
    }
    addProduct(found[0]);
  };
  const addSearch = () => {
    if (!search.value.trim()) { closeSearch(); return; }
    const barcodes = DB.products.filter((product) => product.barcode && product.barcode.trim() === search.value.trim());
    if (barcodes.length) { addBarcode(search.value); return; }
    const found = matches();
    if (found.length === 1) addProduct(found[0]);
    else toast(found.length ? "Choose a product from the search results." : "No products found", "error");
  };
  search.addEventListener("focus", () => { if (search.value.trim()) showResults(); });
  search.addEventListener("input", showResults);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !results.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!search.value.trim()) return;
      event.preventDefault();
      if (results.hidden) showResults();
      const options = results.querySelectorAll('[role="option"]');
      if (!options.length) return;
      activeProductIndex = event.key === "ArrowDown"
        ? (activeProductIndex + 1) % options.length
        : (activeProductIndex <= 0 ? options.length - 1 : activeProductIndex - 1);
      options.forEach((option, index) => option.setAttribute("aria-selected", String(index === activeProductIndex)));
      const active = options[activeProductIndex];
      search.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
      return;
    }
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (!results.hidden && activeProductIndex >= 0) {
      const product = matches()[activeProductIndex];
      if (product) addProduct(product);
      return;
    }
    addSearch();
  });
  results.addEventListener("mousedown", (event) => event.preventDefault());
  form.addEventListener("focusout", (event) => {
    if (!event.relatedTarget) {
      setTimeout(() => {
        if (document.activeElement !== search && !results.contains(document.activeElement)) closeSearch();
      }, 350);
    } else if (event.relatedTarget !== search && !results.contains(event.relatedTarget)) closeSearch();
  });
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-stock-product]");
    if (!button) return;
    const product = DB.products.find((item) => item.id === button.dataset.stockProduct);
    if (product) addProduct(product);
    else toast("Choose a valid product.", "error");
  });
  rows.addEventListener("input", (event) => {
    if (event.target.matches("[data-stock-qty]")) items[Number(event.target.dataset.stockQty)].qty = event.target.value;
  });
  rows.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-stock-item]");
    if (!button) return;
    items.splice(Number(button.dataset.removeStockItem), 1);
    renderItems();
  });
  document.getElementById("addStockProduct").addEventListener("click", addSearch);
  typeInput.addEventListener("change", () => destinationField.classList.toggle("hidden", typeInput.value !== "Transfer"));
  locationInput.addEventListener("change", renderItems);
  setupProductBarcodeScanner(form, true, addBarcode);
  renderItems();
  document.getElementById("saveMoveBtn").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const previous = DB;
    try {
      recordStockMovementBatch(items.map((item) => ({ productId: item.productId, qty: Number(item.qty) })),
        data.type, data.date, data.location, data.destination);
      saveDB();
    } catch (error) {
      DB = previous;
      toast(error.message, "error");
      return;
    }
    closeModal(); navigate("warehouse"); toast("Stock movement saved", "success");
  });
}
function movementChange(movement) {
  if (movement.type === "Transfer") return String(movement.qty);
  const qty = movement.type === "Stock out" && movement.qty > 0 ? -movement.qty : movement.qty;
  return `${qty > 0 ? "+" : ""}${qty}`;
}
