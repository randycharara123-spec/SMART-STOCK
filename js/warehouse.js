function renderWarehouse(container) {
  const warehouseOnly = typeof isWarehouseKeeper === "function" && isWarehouseKeeper();
  const low = DB.products.filter((p) => p.reorder !== null && p.stock <= p.reorder);
  container.innerHTML = `
    <div class="warehouse-actions"><button class="btn" id="stockMoveBtn" data-i18n="Record movement">Record movement</button></div>
    <div class="cards-grid">
      ${warehouseOnly ? "" : `<div class="card"><div class="card-label" data-i18n="Stock value">Stock value</div><div class="card-value">${money(DB.products.reduce((s,p)=>s+p.stock*p.cost,0))}</div></div>`}
      <div class="card"><div class="card-label" data-i18n="Units">Units</div><div class="card-value">${DB.products.reduce((s,p)=>s+p.stock,0)}</div></div>
      <div class="card"><div class="card-label" data-i18n="Low stock">Low stock</div><div class="card-value ${low.length ? "negative" : ""}">${low.length}</div></div>
    </div>
    <div class="two-col">
      <div class="panel"><div class="panel-header"><h2 data-i18n="Stock levels">Stock levels</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Product">Product</th><th class="text-right" data-i18n="Store">Store</th><th class="text-right" data-i18n="Warehouse">Warehouse</th><th class="text-right" data-i18n="Total stock">Total stock</th><th data-i18n="Status">Status</th></tr></thead><tbody>
      ${DB.products.map((p)=>{const status=p.reorder===null?"Reorder level not set":p.stock<=p.reorder?"Reorder":"In stock";return `<tr><td>${escapeHTML(p.name)}</td><td class="text-right">${p.stockByLocation.Store}</td><td class="text-right">${p.stockByLocation.Warehouse}</td><td class="text-right">${p.stock}</td><td><span class="badge ${status==="Reorder"?"badge-red":status==="In stock"?"badge-green":""}" data-i18n="${status}">${status}</span></td></tr>`;}).join("")}
      </tbody></table></div></div></div>
      <div class="panel"><div class="panel-header"><h2 data-i18n="Recent movements">Recent movements</h2></div><div class="panel-body"><div class="table-wrap"><table><thead><tr><th data-i18n="Date">Date</th><th data-i18n="Product">Product</th><th data-i18n="Type">Type</th><th class="text-right" data-i18n="Qty">Qty</th></tr></thead><tbody>
      ${DB.stockMoves.slice().reverse().slice(0,10).map((m)=>{
        const lines = m.items || [m];
        return `<tr><td>${formatDate(m.date)}</td><td>${lines.map((line)=>`<div>${escapeHTML(line.product)}</div>`).join("")}</td><td><span ${["Stock in", "Stock out", "Adjustment", "Invoice", "Purchase", "Transfer"].includes(m.type) ? `data-i18n="${escapeHTML(m.type)}"` : ""}>${escapeHTML(m.type)}</span>${m.fromLocation && m.toLocation ? ` (${escapeHTML(m.fromLocation)} → ${escapeHTML(m.toLocation)})` : m.location ? ` (${escapeHTML(m.location)})` : ""}</td><td class="text-right">${lines.map((line)=>`<div>${movementChange({type:m.type,qty:line.qty})}</div>`).join("")}</td></tr>`;
      }).join("") || `<tr><td colspan="4" class="empty" data-i18n="No movements yet">No movements yet</td></tr>`}
      </tbody></table></div></div></div>
    </div>`;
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
        <div class="pos-commandbar"><div class="search-field"><input id="productSearch" type="search" autocomplete="off" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode"></div>
          <button type="button" class="btn" id="addStockProduct" data-i18n="Add">Add</button>
          <button type="button" class="btn btn-secondary" id="scanSearchBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" data-i18n="Scan">Scan</button></div>
        <div id="stockProductResults" class="receipt-product-results" aria-label="Product search results" data-i18n-aria-label="Product search results"></div>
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
    </form>`, `<button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button><button class="btn" id="saveMoveBtn" data-i18n="Save">Save</button>`);
  const form = document.getElementById("stockForm");
  const typeInput = document.getElementById("stockType");
  const locationInput = document.getElementById("stockLocation");
  const destinationField = document.getElementById("stockDestinationField");
  const search = document.getElementById("productSearch");
  const results = document.getElementById("stockProductResults");
  const empty = document.getElementById("stockProductSearchEmpty");
  const rows = document.getElementById("stockItems");
  const renderItems = () => {
    rows.innerHTML = items.map((item, index) => {
      const available = productStockAt(DB.products.find((product) => product.id === item.productId), locationInput.value);
      return `<div class="stock-item"><div class="stock-item-name"><strong>${escapeHTML(item.name)}</strong><button type="button" class="btn btn-secondary btn-sm" data-remove-stock-item="${index}" aria-label="Remove" data-i18n-aria-label="Remove" data-i18n="Remove">Remove</button></div><div class="field stock-item-quantity"><label for="stockQty${index}" data-i18n="Quantity">Quantity</label><input id="stockQty${index}" type="number" min="1" step="1" required value="${escapeHTML(item.qty)}" data-stock-qty="${index}" aria-label="Quantity (pieces)" data-i18n-aria-label="Quantity (pieces)"><span class="muted" data-i18n="Available stock: {{count}}" data-i18n-param-count="${available}">Available stock: ${available}</span></div></div>`;
    }).join("") ||
      `<p class="stock-items-empty muted" data-i18n="No items yet">No items yet</p>`;
  };
  const matches = () => {
    const term = search.value.trim().toLowerCase();
    return term ? DB.products.filter((product) => [product.name, product.sku, product.category, product.barcode]
      .some((value) => (value || "").toLowerCase().includes(term))) : [];
  };
  const clearSearch = () => { search.value = ""; results.innerHTML = ""; empty.hidden = true; };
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
    const barcodes = DB.products.filter((product) => product.barcode && product.barcode.trim() === search.value.trim());
    if (barcodes.length) { addBarcode(search.value); return; }
    const found = matches();
    if (found.length === 1) addProduct(found[0]);
    else toast(found.length ? "Choose a product from the search results." : "No products found", "error");
  };
  search.addEventListener("input", () => {
    const found = matches();
    results.innerHTML = found.map((product) => `<button type="button" data-stock-product="${escapeHTML(product.id)}">${escapeHTML(product.name)}${product.sku ? ` (${escapeHTML(product.sku)})` : ""}</button>`).join("");
    empty.hidden = !search.value.trim() || found.length > 0;
  });
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    addSearch();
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
