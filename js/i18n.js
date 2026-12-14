const UI_LANGUAGES = "en zh hi es fr ar bn pt ru ur id de ja mr sw tr ta vi ko fa ha jv it gu th pl uk ml kn my or pa ps su ro uz ig yo nl ms am ne si km so hu az el cs he".split(" ");
const UI_LANGUAGE_KEY = "smart-stock-language";
const UI_RTL_LANGUAGES = new Set(["ar", "fa", "ur", "ps", "he"]);
const uiLiveText = new WeakMap();
const uiTranslator = i18next.createInstance();
uiTranslator.init({
  lng: "en", fallbackLng: "en", resources: { en: { translation: {} } },
  keySeparator: false, nsSeparator: false, interpolation: { escapeValue: false },
  initImmediate: false
});

function uiTranslate(key, values = {}) {
  return uiTranslator.t(key, { ...values, defaultValue: key });
}

function translateLiveMessage(text) {
  const discrepancy = /^(Over|Short) by (.+)$/.exec(text);
  if (discrepancy) return uiTranslate(`${discrepancy[1]} by {{amount}}`, { amount: discrepancy[2] });
  const prefixes = [
    "Could not load profile", "Could not save profile", "Could not save data", "Could not log out",
    "Invoice could not be saved", "Backup was not imported", "Could not scan invoice", "Could not export backup"
  ];
  for (const prefix of prefixes) {
    if (text.startsWith(`${prefix}: `)) {
      return uiTranslate(`${prefix}: {{error}}`, { error: text.slice(prefix.length + 2) });
    }
  }
  return uiTranslate(text);
}

function translateElement(element) {
  if (element.hasAttribute("data-i18n")) {
    const values = {};
    for (const attr of element.attributes) {
      if (attr.name.startsWith("data-i18n-param-")) values[attr.name.slice(16)] = attr.value;
    }
    const translated = uiTranslate(element.getAttribute("data-i18n"), values);
    if (element.textContent !== translated) element.textContent = translated;
  }
  if (element.hasAttribute("data-i18n-live")) {
    const previous = uiLiveText.get(element);
    const current = element.textContent;
    const source = previous && current === previous.translated ? previous.source : current;
    const translated = translateLiveMessage(source);
    uiLiveText.set(element, { source, translated });
    if (current !== translated) element.textContent = translated;
  }
  for (const attribute of ["placeholder", "aria-label", "title", "alt"]) {
    const key = element.getAttribute(`data-i18n-${attribute}`);
    if (key !== null) element.setAttribute(attribute, uiTranslate(key));
  }
}

function translateTree(root) {
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateElement(root);
  root.querySelectorAll("[data-i18n], [data-i18n-live], [data-i18n-placeholder], [data-i18n-aria-label], [data-i18n-title], [data-i18n-alt]")
    .forEach(translateElement);
}

async function setUILanguage(language) {
  if (!UI_LANGUAGES.includes(language)) throw new Error("Unsupported language.");
  if (!uiTranslator.hasResourceBundle(language, "translation")) {
    const response = await fetch(`locales/${language}.json`);
    if (!response.ok) throw new Error(`Could not load language ${language}: ${response.status}`);
    const resource = await response.json();
    if (!resource || typeof resource !== "object" || Array.isArray(resource)) throw new Error("Invalid language dictionary.");
    uiTranslator.addResourceBundle(language, "translation", resource);
  }
  await uiTranslator.changeLanguage(language);
  document.documentElement.lang = language;
  document.documentElement.dir = UI_RTL_LANGUAGES.has(language) ? "rtl" : "ltr";
  translateTree(document.body);
}

document.addEventListener("DOMContentLoaded", () => {
  const select = document.getElementById("languageSelect");
  const languageToggle = document.getElementById("languageToggle");
  const languageControl = languageToggle.closest(".language-control");
  const status = document.getElementById("languageStatus");
  for (const code of UI_LANGUAGES) {
    const names = new Intl.DisplayNames([code], { type: "language", fallback: "code" });
    const option = document.createElement("option");
    option.value = code;
    option.textContent = `${names.of(code)} (${code})`;
    select.appendChild(option);
  }
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "childList") {
        if (change.target.nodeType === Node.ELEMENT_NODE && change.target.hasAttribute("data-i18n-live")) {
          translateElement(change.target);
        }
        change.addedNodes.forEach(translateTree);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  translateTree(document.body);
  let selected = "en";
  let request = 0;
  const choose = async (language) => {
    const id = ++request;
    select.disabled = true;
    try {
      await setUILanguage(language);
      if (id !== request) return;
      selected = language;
      select.value = language;
      status.textContent = "";
      select.hidden = true;
      languageToggle.setAttribute("aria-expanded", "false");
      languageToggle.focus();
      try {
        localStorage.setItem(UI_LANGUAGE_KEY, language);
      } catch (error) {
        console.error("Could not save the language preference.", error);
        status.textContent = uiTranslate("Could not save the language preference: {{error}}", { error: error.message });
        toast(status.textContent, "error");
      }
    } catch (error) {
      console.error("Could not change language.", error);
      if (id !== request) return;
      select.value = selected;
      status.textContent = uiTranslate("Could not change language: {{error}}", { error: error.message });
      toast(status.textContent, "error");
      select.hidden = true;
      languageToggle.setAttribute("aria-expanded", "false");
      languageToggle.focus();
    } finally {
      if (id === request) select.disabled = false;
    }
  };
  languageToggle.addEventListener("click", () => {
    select.hidden = !select.hidden;
    languageToggle.setAttribute("aria-expanded", String(!select.hidden));
    if (!select.hidden) select.focus();
  });
  document.addEventListener("click", (event) => {
    if (!languageControl.contains(event.target) && !select.hidden) {
      select.hidden = true;
      languageToggle.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !select.hidden) {
      select.hidden = true;
      languageToggle.setAttribute("aria-expanded", "false");
      languageToggle.focus();
    }
  });
  select.addEventListener("change", () => choose(select.value));
  try {
    const saved = localStorage.getItem(UI_LANGUAGE_KEY);
    if (saved && UI_LANGUAGES.includes(saved) && saved !== "en") choose(saved);
  } catch (error) {
    console.error("Could not read the language preference.", error);
    toast(uiTranslate("Could not read the language preference: {{error}}", { error: error.message }), "error");
  }
});
