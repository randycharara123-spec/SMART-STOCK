function enhanceSearchInput(input) {
  if (!input.isConnected || !input.parentElement || input.parentElement.classList.contains("search-input-wrap")) return;
  const wrapper = document.createElement("span");
  wrapper.className = "search-input-wrap";
  input.before(wrapper);
  wrapper.appendChild(input);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "search-clear";
  button.setAttribute("aria-label", uiTranslate("Clear search"));
  button.setAttribute("data-i18n-aria-label", "Clear search");
  button.textContent = "×";
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });
  wrapper.appendChild(button);
}

document.addEventListener("DOMContentLoaded", () => {
  const enhance = (root) => {
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches('input[type="search"]')) enhanceSearchInput(root);
    root.querySelectorAll('input[type="search"]').forEach(enhanceSearchInput);
  };
  enhance(document.body);
  new MutationObserver((changes) => {
    for (const change of changes) change.addedNodes.forEach(enhance);
  }).observe(document.body, { childList: true, subtree: true });
});
