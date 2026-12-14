const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8");

function setup(initial) {
  const saved = new Map(initial ? [["smart-stock-profile", JSON.stringify(initial)]] : []);
  const messages = [];
  const readers = [];
  const images = [];
  const elements = {};
  let failChatWrites = false;
  let failProfileWrites = false;
  const navigated = [];
  function element() {
    return {
      files: [], children: [], value: "",
      setAttribute(name, value) { this[name] = value; },
      addEventListener(type, handler) { this[type] = handler; },
      replaceChildren() { this.children = []; this.textContent = ""; },
      appendChild(child) { this.children.push(child); }
    };
  }
  const form = element();
  form.values = {
    name: " Jordan Lee ", email: " jordan@example.com ", phone: " 555-0101 ",
    jobTitle: " Manager ", staffId: " S-7 ", branch: " North ",
    workSchedule: " Mon-Fri ", shiftNotes: " Close register "
  };
  form.reportValidity = () => true;
  elements.profileForm = form;
  elements.profilePhoto = element();
  elements.profilePhoto.click = () => { elements.profilePhoto.clicked = true; };
  elements.profileAvatarPreview = element();
  elements.profileEdit = element();
  elements.profileEdit.hidden = true;
  elements.editProfileBtn = element();
  elements.overviewProfilePhoto = element();
  elements.overviewProfilePhoto.removeAttribute = function(name) { delete this[name]; };
  elements.overviewProfileInitials = element();
  for (const id of ["profileChatMessages", "profileChatForm", "profileChatInput", "profileChatSend",
    "staffAccountList", "adminAccountBtn", "warehouseAccountBtn", "addStaffAccount"]) {
    elements[id] = element();
  }
  class TestFormData {
    constructor(formElement) { this.entries = Object.entries(formElement.values); }
    [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
  }
  class TestFileReader {
    constructor() { readers.push(this); }
    readAsDataURL(file) { this.file = file; }
  }
  const context = vm.createContext({
    console: { error() {} }, FormData: TestFormData, FileReader: TestFileReader,
    activeDBKey: "shared", DB_KEY: "shared",
    localStorage: {
      getItem(key) { return saved.get(key) ?? null; },
      setItem(key, value) {
        if (key === "smart-stock-profile-chat" && failChatWrites) throw new Error("storage unavailable");
        if (key === "smart-stock-profile" && failProfileWrites) throw new Error("storage unavailable");
        saved.set(key, value);
      }
    },
    document: {
      addEventListener() {},
      querySelectorAll() { return []; },
      getElementById(id) { return elements[id]; },
      createElement(tag) {
        const node = element();
        if (tag === "img") images.push(node);
        return node;
      }
    },
    window: { addEventListener() {} }, location: { hash: "" },
    escapeHTML(value) {
      return String(value).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
      })[c]);
    },
    toast(message, type) { messages.push({ message, type }); }
  });
  vm.runInContext(source, context);
  context.navigate = (tab) => navigated.push(tab);
  const container = { innerHTML: "" };
  const render = () => context.renderProfile(container);
  const submit = () => form.submit({ preventDefault() {} });
  return { context, saved, messages, readers, images, elements, container, render, submit, form, navigated,
    failChatWrites() { failChatWrites = true; },
    failProfileWrites() { failProfileWrites = true; } };
}

test("saves all profile fields and photo and reloads them", () => {
  const app = setup({ name: "Old name", email: "old@example.com", initials: "OL" });
  app.render();
  assert.match(app.container.innerHTML, /value="Old name"/);
  assert.doesNotMatch(app.container.innerHTML, /profileInitials/);
  assert.match(app.container.innerHTML, /<button[^>]+id="profileAvatarPreview"[^>]+aria-label="Change profile photo"/);
  assert.match(app.container.innerHTML, /<input id="profilePhoto"[^>]+hidden/);
  assert.doesNotMatch(app.container.innerHTML, /<input id="profilePhoto"[^>]*accept=/);
  assert.doesNotMatch(app.container.innerHTML, /removeProfilePhoto/);
  assert.match(app.container.innerHTML, /id="profileEdit" hidden/);
  assert.doesNotMatch(app.container.innerHTML, /profile-role-grid|profile-role-card/);
  assert.match(app.container.innerHTML, /id="profileChatTitle"><svg/);
  assert.match(app.container.innerHTML, /id="profileChatSend"[^>]*aria-label="Send message"[^>]*><svg/);
  app.elements.editProfileBtn.click();
  assert.equal(app.elements.profileEdit.hidden, false);
  assert.equal(app.elements.editProfileBtn["aria-expanded"], "true");
  app.elements.profileAvatarPreview.click();
  assert.equal(app.elements.profilePhoto.clicked, true);
  app.elements.profilePhoto.files = [{ type: "image/png", size: 12 }];
  app.elements.profilePhoto.change();
  app.submit();
  assert.equal(app.saved.get("smart-stock-profile").includes("Old name"), true);
  assert.match(app.messages.at(-1).message, /wait/);
  app.readers[0].result = "data:image/png;base64,YQ==";
  app.readers[0].onload();
  app.images.at(-1).onload();
  assert.equal(app.elements.profileAvatarPreview.children[0].src, app.readers[0].result);
  app.submit();
  assert.equal(app.elements.overviewProfilePhoto.src, app.readers[0].result);
  assert.deepEqual(JSON.parse(app.saved.get("smart-stock-profile")), {
    name: "Jordan Lee", email: "jordan@example.com", phone: "555-0101",
    jobTitle: "Manager", staffId: "S-7", branch: "North", workSchedule: "Mon-Fri",
    shiftNotes: "Close register", photo: "data:image/png;base64,YQ==", initials: "OL"
  });
  assert.deepEqual(app.navigated, ["dashboard"]);
  app.render();
  assert.match(app.container.innerHTML, /value="S-7"/);
  assert.match(app.container.innerHTML, />Close register<\/textarea>/);
  assert.equal(app.elements.profileAvatarPreview.children[0].src, app.readers[0].result);
  assert.equal(app.messages.at(-1).message, "Profile saved");
});

test("shows the signed-in role and offers removal only for eligible account rows", () => {
  const app = setup({ name: "Owner" });
  app.context.AUTH_ROLE = "admin";
  app.context.AUTH_ACCOUNT_ID = "staff:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  app.saved.set("smart-stock-profile:staff:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", JSON.stringify({ name: "Owner" }));
  app.context.accountDirectory = () => [
    { id: "admin", username: "Owner", role: "admin" },
    { id: "warehouse", username: "Keeper", role: "warehouse" },
    { id: "staff:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", username: "Me", role: "admin" },
    { id: "staff:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", username: "Colleague", role: "warehouse" }
  ];
  let removed = "";
  app.context.removeStaffAccount = (id) => { removed = id; };
  app.context.removeWarehouseAccount = () => { removed = "warehouse"; };
  app.render();
  assert.match(app.container.innerHTML, /<h2[^>]*>Owner<\/h2><span class="profile-role-badge"[^>]*>Administrator<\/span>/);
  const rows = app.elements.staffAccountList.innerHTML.split('<div class="profile-account-row">').slice(1);
  assert.equal(rows.length, 4);
  assert.doesNotMatch(rows[0], /data-remove/);
  assert.match(rows[1], /data-remove-warehouse/);
  assert.doesNotMatch(rows[2], /data-remove/);
  assert.match(rows[3], /data-remove-staff="b{32}"/);
  const click = (selector) => app.elements.staffAccountList.click({
    target: { closest(query) { return query === selector ? { dataset: { removeStaff: "b".repeat(32) } } : null; } }
  });
  click("[data-remove-warehouse]");
  assert.equal(removed, "warehouse");
  click("[data-remove-staff]");
  assert.equal(removed, "b".repeat(32));
});

test("profile storage is isolated by account while preserving the original administrator profile", () => {
  const app = setup({ name: "Original administrator" });
  vm.runInContext('var AUTH_ACCOUNT_ID = "staff:abc";', app.context);
  app.render();
  assert.doesNotMatch(app.container.innerHTML, /Original administrator/);
  app.submit();
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile:staff:abc")).name, "Jordan Lee");
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile")).name, "Original administrator");
  vm.runInContext('AUTH_ACCOUNT_ID = "admin";', app.context);
  app.render();
  assert.match(app.container.innerHTML, /Original administrator/);
});

test("profile save failure leaves the profile open", () => {
  const app = setup();
  app.render();
  app.failProfileWrites();
  app.submit();
  assert.deepEqual(app.navigated, []);
  assert.match(app.messages.at(-1).message, /Could not save profile/);
});

test("saving the profile preserves an unsent chat draft when reopened", () => {
  const app = setup();
  app.render();
  app.elements.profileChatInput.value = "unsent draft";
  app.submit();
  app.elements.profileChatInput.value = "";
  app.render();
  assert.equal(app.elements.profileChatInput.value, "unsent draft");
});

test("accepts browser-supported formats without a size or MIME allowlist", () => {
  const app = setup();
  app.render();
  app.elements.profilePhoto.files = [{ type: "image/svg+xml", size: 1024 * 1024 + 1 }];
  app.elements.profilePhoto.change();
  app.readers[0].result = "data:image/svg+xml;base64,PHN2Zy8+";
  app.readers[0].onload();
  app.images.at(-1).onload();
  app.submit();
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile")).photo, "data:image/svg+xml;base64,PHN2Zy8+");
  assert.equal(app.elements.overviewProfilePhoto.src, "data:image/svg+xml;base64,PHN2Zy8+");
  app.render();
  assert.equal(app.elements.profileAvatarPreview.children[0].src, "data:image/svg+xml;base64,PHN2Zy8+");
});

test("reports unreadable images and ignores stale file and image reads", () => {
  const app = setup({ name: "Jordan", photo: "data:image/jpeg;base64,Yg==" });
  app.render();
  app.elements.profilePhoto.files = [{ type: "image/png", size: 1 }];
  app.elements.profilePhoto.change();
  app.readers[0].onerror();
  assert.match(app.messages.at(-1).message, /Could not read/);
  app.elements.profilePhoto.change();
  app.elements.profilePhoto.change();
  app.readers[1].result = "data:image/png;base64,YQ==";
  app.readers[1].onload();
  app.readers[2].result = "data:image/png;base64,Yw==";
  app.readers[2].onload();
  app.submit();
  assert.match(app.messages.at(-1).message, /wait/);
  app.images.at(-1).onload();
  app.submit();
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile")).photo, "data:image/png;base64,Yw==");
  assert.equal(app.elements.profileAvatarPreview.children[0].src, "data:image/png;base64,Yw==");
  app.elements.profilePhoto.files = [{ type: "", size: 5 }];
  app.elements.profilePhoto.change();
  app.readers[3].result = "data:application/octet-stream;base64,YQ==";
  app.readers[3].onload();
  const older = app.images.at(-1);
  app.elements.profilePhoto.change();
  app.readers[4].result = "data:image/gif;base64,Yg==";
  app.readers[4].onload();
  const newer = app.images.at(-1);
  older.onload();
  newer.onerror();
  assert.match(app.messages.at(-1).message, /could not display/);
  app.submit();
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile")).photo, "data:image/png;base64,Yw==");
  app.elements.profilePhoto.change();
  app.readers[5].result = "data:application/octet-stream;base64,YQ==";
  app.readers[5].onload();
  app.images.at(-1).onload();
  const messageCount = app.messages.length;
  older.onerror();
  assert.equal(app.messages.length, messageCount);
  app.submit();
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile")).photo, "data:application/octet-stream;base64,YQ==");
});

test("local chat saves and reloads safely without changing profile data", () => {
  const app = setup();
  app.render();
  const send = () => app.elements.profileChatForm.submit({ preventDefault() {} });
  app.elements.profileChatInput.value = "  <script>hello</script>  ";
  send();
  assert.equal(app.elements.profileChatInput.value, "");
  const messages = JSON.parse(app.saved.get("smart-stock-profile-chat"));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, "<script>hello</script>");
  assert.match(app.elements.profileChatMessages.innerHTML, /&lt;script&gt;hello&lt;\/script&gt;/);
  assert.equal(app.saved.has("smart-stock-profile"), false);
  app.render();
  assert.match(app.elements.profileChatMessages.innerHTML, /&lt;script&gt;hello/);
  app.elements.profileChatInput.value = "  ";
  send();
  assert.match(app.messages.at(-1).message, /Enter a message/);
  assert.equal(JSON.parse(app.saved.get("smart-stock-profile-chat")).length, 1);
});

test("invalid saved chat is preserved and sending is disabled", () => {
  const app = setup();
  app.saved.set("smart-stock-profile-chat", "{broken");
  app.render();
  assert.equal(app.elements.profileChatSend.disabled, true);
  assert.match(app.elements.profileChatMessages.textContent, /Could not load/);
  assert.equal(app.saved.get("smart-stock-profile-chat"), "{broken");
});

test("chat save failure keeps the draft and reports the error", () => {
  const app = setup();
  app.render();
  app.failChatWrites();
  app.elements.profileChatInput.value = "draft";
  app.elements.profileChatForm.submit({ preventDefault() {} });
  assert.equal(app.elements.profileChatInput.value, "draft");
  assert.equal(app.saved.has("smart-stock-profile-chat"), false);
  assert.match(app.messages.at(-1).message, /Could not save/);
});
