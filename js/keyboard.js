document.addEventListener("keydown", (event) => {
  const input = event.target;
  if (event.defaultPrevented || event.key !== "Enter" || event.isComposing || event.keyCode === 229 ||
      event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !(input instanceof HTMLInputElement) || input.disabled || input.readOnly) return;

  const row = input.closest("tr");
  const items = input.closest("[data-enter-add]");
  if (row && items && input.type === "number") {
    event.preventDefault();
    const form = input.form;
    const button = form && document.getElementById(items.dataset.enterAdd);
    if (!button || !form.contains(button) || button.disabled) return;
    for (const field of row.querySelectorAll("input, select")) {
      if (!field.reportValidity()) return;
    }
    button.click();
    const next = items.lastElementChild;
    if (next && next !== row) next.querySelector("input:not([readonly])")?.focus();
    return;
  }
  if (input.type === "search") {
    event.preventDefault();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (input.form?.hasAttribute("data-explicit-save")) event.preventDefault();
});
