const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("information links work before and after sign-in and lead back to the app", () => {
  const entryPoints = [
    fs.readFileSync(path.join(root, "js/auth.js"), "utf8"),
    fs.readFileSync(path.join(root, "index.html"), "utf8")
  ];
  const icons = fs.readFileSync(path.join(root, "resource-icons.svg"), "utf8");
  assert.match(entryPoints[1], /id="logoutBtn"[\s\S]*?<\/button>\s*<nav class="resource-links"/);
  assert.match(entryPoints[1], /<footer class="app-footer">[\s\S]*?<span>Trovox v\d+\.\d+\.\d+<\/span>\s*<\/footer>/);
  assert.match(entryPoints[1], /<details class="about-us">[\s\S]*?<summary data-i18n="About Us">About Us<\/summary>/);
  assert.match(entryPoints[1], /<\/details>\s*<span>Copyright 2026, Randy Charara\. All rights reserved<\/span>/);
  assert.match(entryPoints[1], /Trovox is an interconnected, comprehensive management system engineered to streamline operations and sales\./);
  assert.match(entryPoints[1], /Developed by Randy Charara!/);
  assert.doesNotMatch(entryPoints[1], /class="resource-label"/);
  for (const [file, label, icon] of [
    ["privacy.html", "Privacy Policy", "privacy"],
    ["terms.html", "Terms of Service", "terms"],
    ["support.html", "Support", "support"],
    ["white-paper.html", "White Paper", "white-paper"]
  ]) {
    for (const source of entryPoints) {
      assert.ok(source.includes(`href="docs/${file}" aria-label="${label}" title="${label}"`), `${label} link missing`);
      assert.ok(source.includes(`href="resource-icons.svg#${icon}"`), `${label} icon missing`);
    }
    assert.ok(entryPoints[0].includes(`<span class="resource-label" data-i18n="${label}">${label}</span>`), `${label} sign-in label missing`);
    assert.ok(icons.includes(`id="${icon}"`), `${label} icon not defined`);
    const page = fs.readFileSync(path.join(root, "docs", file), "utf8");
    assert.match(page, /<main class="document-page">/);
    assert.match(page, /href="\.\.\/index\.html"/);
    assert.match(page, /<h1>/);
  }
});
