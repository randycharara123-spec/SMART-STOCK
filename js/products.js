function renderProducts(container) {
  const warehouseOnly = typeof isWarehouseKeeper === "function" && isWarehouseKeeper();
  container.innerHTML = `
    <div class="panel">
      <div class="panel-header"><h2 data-i18n="Inventory">Inventory</h2><span class="badge badge-blue" data-i18n="{{count}} products" data-i18n-param-count="${DB.products.length}">${DB.products.length} products</span></div>
      <div class="panel-body">
        <div class="search-toolbar">${warehouseOnly ? "" : `<button class="btn compact-action" id="addProductBtn" title="Add product" data-i18n-title="Add product"><span aria-hidden="true">+</span><span class="compact-action-label" data-i18n="Add product">Add product</span></button>`}<div class="search-row"><div class="search-field"><svg class="search-icon" aria-hidden="true" focusable="false"><use href="resource-icons.svg#search"></use></svg><input id="productSearch" type="search" placeholder="Search products or barcode" data-i18n-placeholder="Search products or barcode" aria-label="Search products or barcode" data-i18n-aria-label="Search products or barcode"></div>
          <button type="button" class="btn btn-secondary" id="scanSearchBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M2 4h2v16H2zm3 0h1v16H5zm3 0h3v16H8zm4 0h1v16h-1zm3 0h2v16h-2zm3 0h1v16h-1zm2 0h2v16h-2z"/></svg>
          </button>
        </div></div>
        <div class="hidden search-scanner" id="searchBarcodeScanner">
          <video id="searchBarcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video>
          <p id="searchBarcodeStatus" class="muted" role="status" data-i18n-live></p>
          <button type="button" class="btn btn-secondary btn-sm" id="stopSearchBarcodeScanner" data-i18n="Close scanner">Close scanner</button>
        </div>
        <div class="table-wrap"><table><thead><tr><th data-i18n="Name">Name</th><th data-i18n="Barcode">Barcode</th><th data-i18n="Category">Category</th><th data-i18n="Default location">Default location</th>${warehouseOnly ? "" : `<th class="text-right" data-i18n="Cost">Cost</th><th class="text-right" data-i18n="Price">Price</th>`}<th class="text-right" data-i18n="Store stock">Store stock</th><th class="text-right" data-i18n="Warehouse stock">Warehouse stock</th><th class="text-right" data-i18n="Total stock">Total stock</th>${warehouseOnly ? "" : "<th></th>"}</tr></thead>
        <tbody id="productRows">${productRows()}</tbody></table></div>
      </div>
    </div>`;
  if (!warehouseOnly) document.getElementById("addProductBtn").addEventListener("click", () => editProduct());
  document.getElementById("productSearch").addEventListener("input", (event) => {
    document.getElementById("productRows").innerHTML = productRows(event.target.value);
  });
  setupProductBarcodeScanner(container.querySelector(".panel"), true);
}
function productRows(query = "") {
  const warehouseOnly = typeof isWarehouseKeeper === "function" && isWarehouseKeeper();
  const term = query.trim().toLowerCase();
  const items = DB.products.filter((p) => [p.name, p.sku, p.category, p.barcode || ""].some((value) => value.toLowerCase().includes(term)));
  return items.map((p) => `
    <tr><td><strong>${escapeHTML(p.name)}</strong></td><td>${escapeHTML(p.barcode || "")}</td><td>${escapeHTML(p.category)}</td><td data-i18n="${escapeHTML(p.location || "Unassigned")}">${escapeHTML(p.location || "Unassigned")}</td>
    ${warehouseOnly ? "" : `<td class="text-right">${money(p.cost)}</td><td class="text-right">${money(p.price)}</td>`}
    <td class="text-right">${p.stockByLocation?.Store ?? p.stock}</td><td class="text-right">${p.stockByLocation?.Warehouse ?? 0}</td><td class="text-right">${p.stock}</td>${warehouseOnly ? "" : `<td class="text-right">
      <button type="button" class="btn btn-secondary btn-sm btn-icon" data-edit-product="${escapeHTML(p.id)}" aria-label="Edit" data-i18n-aria-label="Edit" title="Edit" data-i18n-title="Edit"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg#edit"></use></svg></button>
      <button type="button" class="btn btn-secondary btn-sm btn-icon btn-icon-delete" data-delete-product="${escapeHTML(p.id)}" aria-label="Delete" data-i18n-aria-label="Delete" title="Delete" data-i18n-title="Delete"><svg aria-hidden="true" focusable="false"><use href="resource-icons.svg#delete"></use></svg></button>
    </td>`}</tr>`).join("") || `<tr><td colspan="${warehouseOnly ? 7 : 10}" class="empty" data-i18n="No products found">No products found</td></tr>`;
}
document.addEventListener("click", (event) => {
  if (typeof isWarehouseKeeper === "function" && isWarehouseKeeper()) return;
  const edit = event.target.closest("[data-edit-product]");
  const remove = event.target.closest("[data-delete-product]");
  if (edit) editProduct(DB.products.find((p) => p.id === edit.dataset.editProduct));
  if (remove) {
    const product = DB.products.find((p) => p.id === remove.dataset.deleteProduct);
    if (confirm(typeof uiTranslate === "function" ? uiTranslate("Delete {{name}}?", { name: product.name }) : `Delete ${product.name}?`)) {
      DB.products = DB.products.filter((p) => p.id !== product.id);
      saveDB(); navigate("products"); toast("Product deleted", "success");
    }
  }
});
function editProduct(product) {
  if (typeof isWarehouseKeeper === "function" && isWarehouseKeeper()) return;
  const p = product || { name: "", cost: 0, price: 0, stock: 0, stockByLocation: { Store: 0, Warehouse: 0 }, reorder: null };
  openModal(product ? "Edit product" : "Add product", `
    <form id="productForm" class="form-grid product-form">
      <div class="field"><label data-i18n="Name">Name</label><input name="name" required value="${escapeHTML(p.name)}"></div>
      <div class="field"><label for="productBarcode" data-i18n="Barcode">Barcode</label><div class="barcode-input">
        <input id="productBarcode" name="barcode" value="${escapeHTML(p.barcode || "")}">
        <button type="button" class="btn btn-secondary" id="scanProductBarcode" aria-label="Scan barcode with camera" data-i18n-aria-label="Scan barcode with camera" title="Scan barcode with camera" data-i18n-title="Scan barcode with camera">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M2 4h2v16H2zm3 0h1v16H5zm3 0h3v16H8zm4 0h1v16h-1zm3 0h2v16h-2zm3 0h1v16h-1zm2 0h2v16h-2z"/></svg>
        </button>
      </div></div>
      <div class="field full" id="productBarcodeMatches" aria-live="polite"></div>
      <div class="field full hidden" id="barcodeScanner">
        <video id="barcodeVideo" playsinline muted aria-label="Camera barcode preview" data-i18n-aria-label="Camera barcode preview"></video>
        <p id="barcodeStatus" class="muted" role="status" data-i18n-live></p>
        <div><button type="button" class="btn btn-secondary btn-sm" id="stopBarcodeScanner" data-i18n="Close scanner">Close scanner</button></div>
      </div>
      <div class="field"><label for="productSupplier" data-i18n="Supplier">Supplier</label><input id="productSupplier" name="supplier" list="productSuppliers" value="${escapeHTML(p.supplier || DB.customers.find((customer) => customer.id === p.customerId)?.name || "")}"><datalist id="productSuppliers">${DB.customers.map((customer) => `<option value="${escapeHTML(customer.name)}"></option>`).join("")}</datalist></div>
      <div class="field"><label for="productLocation" data-i18n="Default location">Default location</label><select id="productLocation" name="location" ${product && !p.location ? "" : "required"}>
        <option value="" ${p.location ? "disabled" : "selected"} data-i18n="${product && !p.location ? "Unassigned" : "Select location"}">${product && !p.location ? "Unassigned" : "Select location"}</option>
        ${PRODUCT_LOCATIONS.map((location) => `<option value="${location}" ${p.location === location ? "selected" : ""} data-i18n="${location}">${location}</option>`).join("")}
      </select></div>
      <p class="muted field full" data-i18n="Changing a product default location does not move stock.">Changing a product default location does not move stock.</p>
      <div class="product-cost-row field full">
        <div class="field"><label for="productPackSize" data-i18n="Pack size (units)">Pack size (units)</label><input id="productPackSize" name="packSize" type="number" min="1" step="1" value="${p.packSize ?? ""}"></div>
        <div class="field"><label for="productBoxCost" data-i18n="Cost per carton">Cost per carton</label><input id="productBoxCost" name="boxCost" type="number" min="0" step=".01" value="${p.boxCost ?? ""}"></div>
        <div class="field"><label for="productCost" data-i18n="Cost per piece">Cost per piece</label><input id="productCost" name="cost" type="number" min="0" step=".01" value="${p.cost}" required></div>
      </div>
      <p class="product-pricing-hint muted field full" data-i18n="Scroll horizontally to see all prices.">Scroll horizontally to see all prices.</p>
      <div class="product-pricing-scroll field full" role="region" aria-label="Price" data-i18n-aria-label="Price" tabindex="0">
        <div class="product-pricing-row">
          <div class="field"><label for="productRetailPrice" data-i18n="Retail price per piece">Retail price per piece</label><input id="productRetailPrice" name="retailPrice" type="number" min="0" step=".01" value="${p.retailPrice ?? p.price}" required></div>
          <div class="field"><label for="productPieceMargin" data-i18n="Piece profit margin">Piece profit margin</label><output id="productPieceMargin" aria-live="polite"></output></div>
          <div class="field"><label for="productPriceA" data-i18n="Price A">Price A</label><input id="productPriceA" name="priceA" type="number" min="0" step=".01" value="${p.priceA ?? ""}"></div>
          <div class="field"><label for="productPriceB" data-i18n="Price B">Price B</label><input id="productPriceB" name="priceB" type="number" min="0" step=".01" value="${p.priceB ?? ""}"></div>
          <div class="field"><label for="productPriceC" data-i18n="Price C">Price C</label><input id="productPriceC" name="priceC" type="number" min="0" step=".01" value="${p.priceC ?? ""}"></div>
        </div>
      </div>
      <div class="field"><label for="productPiecePrice" data-i18n="Price per piece">Price per piece</label><output id="productPiecePrice" aria-live="polite"></output></div>
      <div class="field"><label for="productCartonPrice" data-i18n="Price per carton">Price per carton</label><output id="productCartonPrice" aria-live="polite"></output></div>
      <div class="field"><label for="productCartonMargin" data-i18n="Carton profit margin">Carton profit margin</label><output id="productCartonMargin" aria-live="polite"></output></div>
      <p class="muted field full" data-i18n="Carton price is the retail price per piece multiplied by the number of pieces in the carton.">Carton price is the retail price per piece multiplied by the number of pieces in the carton.</p>
      <p class="muted field full" data-i18n="Profit margin is (selling price minus cost) divided by selling price. Stock quantities are recorded in pieces.">Profit margin is (selling price minus cost) divided by selling price. Stock quantities are recorded in pieces.</p>
      <div class="field"><label data-i18n="Reorder level">Reorder level</label><input name="reorder" type="number" min="0" step="1" value="${p.reorder ?? ""}"></div>
    </form>`,
    `<button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button><button class="btn" id="saveProductBtn" data-i18n="Save">Save</button>`);
  const form = document.getElementById("productForm");
  const barcode = document.getElementById("productBarcode");
  const matches = document.getElementById("productBarcodeMatches");
  const retailPrice = document.getElementById("productRetailPrice");
  const pieceCost = document.getElementById("productCost");
  const cartonCost = document.getElementById("productBoxCost");
  const packSize = document.getElementById("productPackSize");
  const piecePrice = document.getElementById("productPiecePrice");
  const cartonPrice = document.getElementById("productCartonPrice");
  const pieceMargin = document.getElementById("productPieceMargin");
  const cartonMargin = document.getElementById("productCartonMargin");
  let calculatedCost = false;
  const updateUnitPrices = (recalculateCost = false) => {
    const price = Number(retailPrice.value);
    const size = Number(packSize.value);
    const box = Number(cartonCost.value);
    const validPrice = retailPrice.value.trim() !== "" && Number.isFinite(price) && price >= 0;
    const validPack = Number.isSafeInteger(size) && size > 0;
    const boxCents = Math.round(box * 100);
    const validBox = cartonCost.value.trim() !== "" && Number.isFinite(box) && box >= 0 &&
      Number.isSafeInteger(boxCents) && Math.abs(box * 100 - boxCents) < 1e-7;
    if (recalculateCost) {
      if (validPack && validBox) {
        pieceCost.value = (Math.round(boxCents / size) / 100).toFixed(2);
        calculatedCost = true;
      } else if (calculatedCost) {
        pieceCost.value = "";
        calculatedCost = false;
      }
    }
    const total = price * size;
    const margin = (sale, input) => {
      const cost = Number(input.value);
      if (!(sale > 0) || input.value.trim() === "" || !Number.isFinite(cost) || cost < 0) return "—";
      const result = (sale - cost) / sale * 100;
      return Number.isFinite(result) ? `${result.toFixed(2)}%` : "—";
    };
    piecePrice.textContent = validPrice ? money(price) : "—";
    cartonPrice.textContent = validPrice && validPack && Number.isFinite(total) ? money(total) : "—";
    pieceMargin.textContent = validPrice ? margin(price, pieceCost) : "—";
    cartonMargin.textContent = validPrice && validPack && Number.isFinite(total) ? margin(total, cartonCost) : "—";
  };
  [cartonCost, packSize].forEach((input) => input.addEventListener("input", () => updateUnitPrices(true)));
  retailPrice.addEventListener("input", () => updateUnitPrices());
  pieceCost.addEventListener("input", () => { calculatedCost = false; updateUnitPrices(); });
  updateUnitPrices();
  barcode.addEventListener("input", () => {
    const value = barcode.value.trim();
    const found = value ? DB.products.filter((item) => item.id !== product?.id && item.barcode?.trim() === value) : [];
    matches.innerHTML = found.map((item) => `<button type="button" class="btn btn-secondary btn-sm" data-barcode-product="${escapeHTML(item.id)}"><span data-i18n="Open existing product">Open existing product</span>: ${escapeHTML(item.name)}</button>`).join("");
  });
  barcode.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  matches.addEventListener("click", (event) => {
    const button = event.target.closest("[data-barcode-product]");
    if (!button) return;
    const match = DB.products.find((item) => item.id === button.dataset.barcodeProduct);
    if (!match) { toast("Product not found.", "error"); return; }
    if (confirm(uiTranslate("Discard current product form and open the existing product?"))) editProduct(match);
  });
  setupProductBarcodeScanner(form);
  document.getElementById("saveProductBtn").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    data.cost = Number(data.cost); data.retailPrice = Number(data.retailPrice);
    data.price = data.retailPrice; data.reorder = data.reorder === "" ? null : Number(data.reorder);
    if (product) delete data.stock;
    else data.stock = 0;
    for (const field of ["priceA", "priceB", "priceC"]) {
      data[field] = data[field] === "" ? null : Number(data[field]);
    }
    data.packSize = data.packSize === "" ? null : Number(data.packSize);
    data.boxCost = data.boxCost === "" ? null : Number(data.boxCost);
    data.barcode = data.barcode.trim(); data.supplier = data.supplier.trim();
    data.name = data.name.trim();
    if (!data.name) {
      toast("Product name is required.", "error");
      return;
    }
    data.customerId = "";
    const previous = DB;
    DB = { ...DB, products: product
      ? DB.products.map((item) => item.id === product.id ? { ...item, ...data } : item)
      : [...DB.products, { id: uid("P"), ...data, stock: 0, stockByLocation: { Store: 0, Warehouse: 0 } }] };
    try {
      saveDB();
    } catch (error) {
      DB = previous;
      return;
    }
    closeModal(); navigate("products"); toast("Product saved", "success");
  });
}
