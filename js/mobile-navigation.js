function initMobileNavigation() {
  const sidebar = document.getElementById("mainSidebar");
  const toggle = document.getElementById("mobileMenuToggle");
  const backdrop = document.getElementById("mobileMenuBackdrop");
  const topbar = document.querySelector(".topbar");
  const mobile = window.matchMedia("(max-width: 760px)");
  let open = false;

  const syncHeaderHeight = () => {
    document.documentElement.style.setProperty("--mobile-header-height", `${topbar.offsetHeight}px`);
  };
  new ResizeObserver(syncHeaderHeight).observe(topbar);

  const close = (restoreFocus = false) => {
    if (!open) return;
    open = false;
    sidebar.classList.remove("mobile-open");
    document.documentElement.classList.remove("mobile-menu-open");
    backdrop.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (restoreFocus && mobile.matches) toggle.focus();
  };
  const syncViewport = () => {
    close();
    toggle.hidden = !mobile.matches;
  };

  toggle.addEventListener("click", () => {
    if (!mobile.matches) return;
    if (open) { close(true); return; }
    syncHeaderHeight();
    open = true;
    sidebar.classList.add("mobile-open");
    document.documentElement.classList.add("mobile-menu-open");
    backdrop.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
  });
  backdrop.addEventListener("click", () => close(true));
  sidebar.addEventListener("click", (event) => {
    if (event.target.closest(".nav-item[data-tab]")) close(true);
    else if (event.target.closest(".sidebar-footer button")) close();
  });
  document.addEventListener("keydown", (event) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      const focusable = [toggle, ...sidebar.querySelectorAll("a[href], button:not([disabled]), summary")]
        .filter((element) => element.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === toggle && focusable.length > 1) {
        event.preventDefault();
        focusable[1].focus();
      } else if (event.shiftKey && document.activeElement === focusable[1]) {
        event.preventDefault();
        toggle.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  mobile.addEventListener("change", syncViewport);
  syncViewport();
  document.documentElement.classList.add("mobile-nav-ready");
}

initMobileNavigation();
