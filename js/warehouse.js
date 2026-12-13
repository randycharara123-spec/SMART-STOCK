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
      ${DB.stockMoves.slice().reverse().slice(0,10).map((m)=>`<tr><td>${formatDate(m.date)}</td><td>${escapeHTML(m.product)}</td><td ${["Stock in", "Stock out", "Adjustment", "Invoice", "Purchase", "Transfer"].includes(m.type) ? `data-i18n="${escapeHTML(m.type)}"` : ""}>${escapeHTML(m.type)}${m.fromLocation && m.toLocation ? ` (${escapeHTML(m.fromLocation)} → ${escapeHTML(m.toLocation)})` : m.location ? ` (${escapeHTML(m.location)})` : ""}</td><td class="text-right">${movementChange(m)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty" data-i18n="No movements yet">No movements yet</td></tr>`}
      </tbody></table></div></div></div>
    </div>`;
  document.getElementById("stockMoveBtn").addEventListener("click", showStockMove);
}
function showStockMove() {
  if (!DB.products.length) {
    toast("Add a product before recording stock.", "error");
    return;
  }
  openModal("Record stock movement", `
    <form id="stockForm" class="form-grid" data-explicit-save>
      <div class="field"><label for="stockProduct" data-i18n="Product">Product</label><select id="stockProduct" name="product">${DB.products.map((p, index)=>`<option value="${escapeHTML(p.id)}" ${index === 0 ? "selected" : ""}>${escapeHTML(p.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="stockType" data-i18n="Movement">Movement</label><select id="stockType" name="type"><option value="Stock in" data-i18n="Stock in">Stock in</option><option value="Stock out" data-i18n="Stock out">Stock out</option><option value="Adjustment" data-i18n="Adjustment">Adjustment</option><option value="Transfer" data-i18n="Transfer">Transfer</option></select></div>
      <div class="field"><label for="stockLocation" data-i18n="Location">Location</label><select id="stockLocation" name="location">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}" ${location === (DB.products[0].location || "Store") ? "selected" : ""}>${location}</option>`).join("")}</select></div>
      <div class="field hidden" id="stockDestinationField"><label for="stockDestination" data-i18n="Destination location">Destination location</label><select id="stockDestination" name="destination">${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" data-i18n="${location}">${location}</option>`).join("")}</select></div>
      <div class="field full"><label id="stockQtyLabel" for="stockQty" data-i18n-live>Quantity (pieces)</label><input id="stockQty" name="qty" type="number" min="1" step="1" value="1" required></div>
    </form>`, `<button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button><button class="btn" id="saveMoveBtn" data-i18n="Save">Save</button>`);
  const typeInput = document.getElementById("stockType");
  const qtyInput = document.getElementById("stockQty");
  const qtyLabel = document.getElementById("stockQtyLabel");
  const destinationField = document.getElementById("stockDestinationField");
  const productInput = document.getElementById("stockProduct");
  const locationInput = document.getElementById("stockLocation");
  productInput.addEventListener("change", () => {
    const product = DB.products.find((item) => item.id === productInput.value);
    if (product && PRODUCT_LOCATIONS.includes(product.location)) locationInput.value = product.location;
  });
  const updateMovementFields = () => {
    const adjustment = typeInput.value === "Adjustment";
    const transfer = typeInput.value === "Transfer";
    destinationField.classList.toggle("hidden", !transfer);
    qtyLabel.textContent = adjustment ? "Set stock to (pieces)" : "Quantity (pieces)";
    qtyInput.min = adjustment ? "0" : "1";
    qtyInput.value = adjustment ? "0" : "1";
  };
  typeInput.addEventListener("change", updateMovementFields);
  updateMovementFields();
  document.getElementById("saveMoveBtn").addEventListener("click", () => {
    const form = document.getElementById("stockForm");
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    const product = DB.products.find((p)=>p.id===data.product);
    const qty = Number(data.qty);
    const previous = JSON.parse(JSON.stringify(DB));
    try {
      recordStockMovement(product, data.type, qty, now(), data.location, data.destination);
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
