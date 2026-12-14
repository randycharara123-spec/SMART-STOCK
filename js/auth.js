const AUTH_ACCOUNT_KEY = "smart-stock-auth-account-v1";
const WAREHOUSE_ACCOUNT_KEY = "smart-stock-auth-warehouse-v1";
const STAFF_ACCOUNTS_KEY = "smart-stock-auth-staff-v1";
const AUTH_SESSION_KEY = "smart-stock-auth-session-v1";
const AUTH_SESSION_PERSIST_KEY = "smart-stock-auth-session-persist-v1";
const AUTH_PASSWORD_ITERATIONS = 310000;

// The session also lives in localStorage so reloads, history swipes and new tabs stay signed in until Log Out.
function saveAuthSession(value) {
  sessionStorage.setItem(AUTH_SESSION_KEY, value);
  try { localStorage.setItem(AUTH_SESSION_PERSIST_KEY, value); }
  catch (error) { console.error("Could not persist the session across tabs.", error); }
}

function readAuthSession() {
  const session = sessionStorage.getItem(AUTH_SESSION_KEY);
  if (session !== null) return session;
  const persisted = localStorage.getItem(AUTH_SESSION_PERSIST_KEY);
  if (persisted !== null) {
    try { sessionStorage.setItem(AUTH_SESSION_KEY, persisted); } catch (error) { console.error("Could not restore the tab session.", error); }
  }
  return persisted;
}

function clearAuthSession() {
  sessionStorage.removeItem(AUTH_SESSION_KEY);
  localStorage.removeItem(AUTH_SESSION_PERSIST_KEY);
}
let AUTHENTICATED = false;
let AUTH_ROLE = null;
let AUTH_USERNAME = "";
let AUTH_ACCOUNT_ID = "";
let AUTH_PROFILE_ID = "";

function isWarehouseKeeper() {
  return AUTH_ROLE === "warehouse";
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("Invalid authentication data.");
  return Uint8Array.from(hex.match(/.{2}/g), (byte) => parseInt(byte, 16));
}

async function hashPassword(password, salt, iterations = AUTH_PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]
  );
  const result = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations,
    hash: "SHA-256"
  }, key, 256);
  return bytesToHex(new Uint8Array(result));
}

function validAuthAccount(account) {
  return Boolean(
    account && typeof account.username === "string" && account.username.trim() === account.username && account.username &&
    typeof account.salt === "string" && /^[0-9a-f]{32}$/i.test(account.salt) &&
    typeof account.passwordHash === "string" && /^[0-9a-f]{64}$/i.test(account.passwordHash) &&
    account.iterations === AUTH_PASSWORD_ITERATIONS
  );
}

function readAuthAccount(key = AUTH_ACCOUNT_KEY) {
  const saved = localStorage.getItem(key);
  if (saved === null) return null;
  const account = JSON.parse(saved);
  if (!validAuthAccount(account)) throw new Error("Invalid authentication data.");
  if (account.isolatedData != null && typeof account.isolatedData !== "boolean") throw new Error("Invalid authentication data.");
  if (key === WAREHOUSE_ACCOUNT_KEY && account.isolatedData && !/^warehouse:[a-f0-9]{32}$/.test(account.profileId || "")) {
    throw new Error("Invalid authentication data.");
  }
  if (key === WAREHOUSE_ACCOUNT_KEY && account.profileId !== undefined &&
      (typeof account.profileId !== "string" || !/^warehouse(?::[a-f0-9]{32})?$/.test(account.profileId))) {
    throw new Error("Invalid authentication data.");
  }
  return account;
}

function readStaffAccounts() {
  const saved = localStorage.getItem(STAFF_ACCOUNTS_KEY);
  if (saved === null) return [];
  const accounts = JSON.parse(saved);
  if (!Array.isArray(accounts) || accounts.some((account) =>
    !validAuthAccount(account) || !/^[a-f0-9]{32}$/.test(account.id) ||
    (account.isolatedData != null && typeof account.isolatedData !== "boolean") ||
    !["admin", "warehouse"].includes(account.role)) ||
    new Set(accounts.map((account) => account.id)).size !== accounts.length ||
    new Set(accounts.map((account) => account.username.toLowerCase())).size !== accounts.length) {
    throw new Error("Invalid staff account data.");
  }
  return accounts;
}

function saveNewStaffAccount(key, value, databaseId) {
  const databaseKey = createStaffDatabase(databaseId);
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    try { localStorage.removeItem(databaseKey); }
    catch (cleanupError) {
      console.error("Could not remove the unused staff database.", cleanupError);
      throw new Error(`Could not save staff account or remove its unused database: ${cleanupError.message}`);
    }
    throw error;
  }
}

function accountDirectory() {
  const admin = readAuthAccount();
  const warehouse = readAuthAccount(WAREHOUSE_ACCOUNT_KEY);
  const staff = readStaffAccounts();
  const accounts = [
    ...(admin ? [{ ...admin, id: "admin", role: "admin" }] : []),
    ...(warehouse ? [{ ...warehouse, id: "warehouse", role: "warehouse" }] : []),
    ...staff.map((account) => ({ ...account, id: `staff:${account.id}` }))
  ];
  if (new Set(accounts.map((account) => account.username.toLowerCase())).size !== accounts.length) {
    throw new Error("Duplicate staff usernames.");
  }
  return accounts;
}

function showAuthScreen(hasAccount, message = "", blocked = false) {
  const screen = document.createElement("div");
  screen.id = "authScreen";
  screen.className = "auth-screen";
  const title = hasAccount ? "Sign in to Trovox" : "Create your Trovox account";
  const submit = hasAccount ? "Sign In" : "Create Account";
  const passwordAutocomplete = hasAccount ? "current-password" : "new-password";
  const confirmField = hasAccount ? "" : `
      <label class="field">
        <span data-i18n="Confirm password">Confirm password</span>
        <input name="confirmPassword" type="password" autocomplete="new-password" required>
      </label>`;
  screen.innerHTML = `
    <div class="card auth-card">
      <h1 data-i18n="${title}">${title}</h1>
      <p data-i18n="Your account is stored only in this browser. This local sign-in is not server-backed security.">
        Your account is stored only in this browser. This local sign-in is not server-backed security.
      </p>
      <form id="authForm">
        <label class="field">
          <span data-i18n="Username">Username</span>
          <input name="username" type="text" autocomplete="username" required>
        </label>
        <label class="field">
          <span data-i18n="Password">Password</span>
          <input name="password" type="password" autocomplete="${passwordAutocomplete}" minlength="8" required>
        </label>
        ${confirmField}
        <p id="authMessage" role="alert" aria-live="polite"></p>
        <button class="btn" type="submit" data-i18n="${submit}">${submit}</button>
      </form>
      <nav class="resource-links" aria-label="Information and support" data-i18n-aria-label="Information and support">
        <a href="docs/privacy.html" aria-label="Privacy Policy" title="Privacy Policy" data-i18n-aria-label="Privacy Policy" data-i18n-title="Privacy Policy"><span class="resource-icon"><svg aria-hidden="true"><use href="resource-icons.svg#privacy"></use></svg></span><span class="resource-label" data-i18n="Privacy Policy">Privacy Policy</span></a>
        <a href="docs/terms.html" aria-label="Terms of Service" title="Terms of Service" data-i18n-aria-label="Terms of Service" data-i18n-title="Terms of Service"><span class="resource-icon"><svg aria-hidden="true"><use href="resource-icons.svg#terms"></use></svg></span><span class="resource-label" data-i18n="Terms of Service">Terms of Service</span></a>
        <a href="docs/support.html" aria-label="Support" title="Support" data-i18n-aria-label="Support" data-i18n-title="Support"><span class="resource-icon"><svg aria-hidden="true"><use href="resource-icons.svg#support"></use></svg></span><span class="resource-label" data-i18n="Support">Support</span></a>
        <a href="docs/white-paper.html" aria-label="White Paper" title="White Paper" data-i18n-aria-label="White Paper" data-i18n-title="White Paper"><span class="resource-icon"><svg aria-hidden="true"><use href="resource-icons.svg#white-paper"></use></svg></span><span class="resource-label" data-i18n="White Paper">White Paper</span></a>
      </nav>
    </div>`;
  document.body.appendChild(screen);
  const form = screen.querySelector("#authForm");
  const messageElement = screen.querySelector("#authMessage");
  const submitButton = form.querySelector('button[type="submit"]');
  messageElement.textContent = message;
  submitButton.disabled = blocked;
  form.querySelectorAll("input").forEach((input) => { input.disabled = blocked; });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    const confirmPassword = form.elements.confirmPassword?.value;
    messageElement.textContent = "";

    if (!username || !password) {
      messageElement.textContent = "Enter a username and password.";
      return;
    }
    if (password.length < 8) {
      messageElement.textContent = "Password must be at least 8 characters.";
      return;
    }
    if (!hasAccount && password !== confirmPassword) {
      messageElement.textContent = "Passwords do not match.";
      return;
    }

    submitButton.disabled = true;
    let accountCreated = false;
    try {
      let role = "admin";
      let signedInUsername = username;
      let accountId = "admin";
      let profileId = "admin";
      let selectedAccount = { id: "admin" };
      if (hasAccount) {
        const account = accountDirectory().find((entry) => entry.username.toLowerCase() === username.toLowerCase());
        if (!account) {
          messageElement.textContent = "Invalid username or password.";
          return;
        }
        const passwordHash = await hashPassword(password, hexToBytes(account.salt), account.iterations);
        if (passwordHash !== account.passwordHash) {
          messageElement.textContent = "Invalid username or password.";
          return;
        }
        signedInUsername = account.username;
        role = account.role;
        accountId = account.id;
        profileId = account.id === "warehouse" ? (account.profileId || account.id) : account.id;
        selectedAccount = { ...account, profileId };
      } else {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const account = {
          username,
          salt: bytesToHex(salt),
          passwordHash: await hashPassword(password, salt),
          iterations: AUTH_PASSWORD_ITERATIONS
        };
        localStorage.setItem(AUTH_ACCOUNT_KEY, JSON.stringify(account));
        accountCreated = true;
      }

      switchAccountDatabase(selectedAccount);
      saveAuthSession(accountId === "admin" ? "authenticated" : profileId);
      AUTHENTICATED = true;
      AUTH_ROLE = role;
      AUTH_USERNAME = signedInUsername;
      AUTH_ACCOUNT_ID = accountId;
      AUTH_PROFILE_ID = profileId;
      screen.remove();
      navigate(location.hash.slice(1) || "dashboard");
    } catch (error) {
      console.error("Could not complete authentication.", error);
      if (accountCreated) {
        screen.remove();
        showAuthScreen(true, "Account created, but sign-in could not be completed. Please sign in.");
      } else {
        messageElement.textContent = "Could not complete sign-in. Check browser storage and try again.";
      }
    } finally {
      submitButton.disabled = false;
    }
  });
}

function logOut() {
  try {
    clearAuthSession();
  } catch (error) {
    console.error("Could not end the session.", error);
    toast(`Could not log out: ${error.message}`, "error");
    return;
  }
  AUTHENTICATED = false;
  AUTH_ROLE = null;
  AUTH_USERNAME = "";
  AUTH_ACCOUNT_ID = "";
  AUTH_PROFILE_ID = "";
  location.replace(location.href.split("#")[0]);
}

function initAuth() {
  try {
    const account = readAuthAccount();
    const session = readAuthSession();
    const accounts = accountDirectory();
    const current = accounts.find((entry) => {
      if (entry.id === "admin") return session === "authenticated";
      return session === (entry.id === "warehouse" ? (entry.profileId || entry.id) : entry.id);
    });
    if (account && current) {
      switchAccountDatabase(current);
      AUTHENTICATED = true;
      AUTH_ROLE = current.role;
      AUTH_USERNAME = current.username;
      AUTH_ACCOUNT_ID = current.id;
      AUTH_PROFILE_ID = current.id === "warehouse" ? (current.profileId || current.id) : current.id;
      return true;
    }
    AUTHENTICATED = false;
    AUTH_ROLE = null;
    AUTH_USERNAME = "";
    AUTH_ACCOUNT_ID = "";
    AUTH_PROFILE_ID = "";
    showAuthScreen(Boolean(account));
  } catch (error) {
    console.error("Could not read local authentication data.", error);
    AUTHENTICATED = false;
    AUTH_ROLE = null;
    AUTH_USERNAME = "";
    AUTH_ACCOUNT_ID = "";
    AUTH_PROFILE_ID = "";
    showAuthScreen(true, "Could not access authentication data. Check browser storage and reload.", true);
  }
  return false;
}

function showAdminAccountForm(onChange = () => {}) {
  if (!AUTHENTICATED || AUTH_ROLE !== "admin" || AUTH_ACCOUNT_ID !== "admin") return;
  openModal("Change administrator login", `
    <p data-i18n="Changes apply only to this browser. Other open sessions are not signed out.">Changes apply only to this browser. Other open sessions are not signed out.</p>
    <form id="adminAccountForm" class="form-grid" data-explicit-save>
      <div class="field"><label for="adminCurrentPassword" data-i18n="Current password">Current password</label><input id="adminCurrentPassword" name="currentPassword" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="adminUsername" data-i18n="New username">New username</label><input id="adminUsername" name="username" autocomplete="username" required></div>
      <div class="field"><label for="adminPassword" data-i18n="New password">New password</label><input id="adminPassword" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="adminPasswordConfirm" data-i18n="Confirm new password">Confirm new password</label><input id="adminPasswordConfirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></div>
    </form>`, `<button class="btn" id="saveAdminAccount" data-i18n="Save login">Save login</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
  const form = document.getElementById("adminAccountForm");
  const button = document.getElementById("saveAdminAccount");
  button.addEventListener("click", async () => {
    if (!AUTHENTICATED || AUTH_ROLE !== "admin" || !form.reportValidity()) return;
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    if (!username) { toast("Enter a username.", "error"); return; }
    if (password.length < 8) { toast("Password must be at least 8 characters.", "error"); return; }
    if (password !== form.elements.confirmPassword.value) { toast("Passwords do not match.", "error"); return; }
    button.disabled = true;
    try {
      const saved = localStorage.getItem(AUTH_ACCOUNT_KEY);
      const account = readAuthAccount();
      if (!account) throw new Error("Administrator account not found.");
      const currentHash = await hashPassword(form.elements.currentPassword.value, hexToBytes(account.salt), account.iterations);
      if (currentHash !== account.passwordHash) { toast("Current password is incorrect.", "error"); return; }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const updated = { username, salt: bytesToHex(salt), passwordHash: await hashPassword(password, salt), iterations: AUTH_PASSWORD_ITERATIONS };
      if (!AUTHENTICATED || AUTH_ROLE !== "admin" ||
          document.getElementById("adminAccountForm") !== form ||
          document.getElementById("modalBackdrop").classList.contains("hidden")) return;
      if (localStorage.getItem(AUTH_ACCOUNT_KEY) !== saved) throw new Error("Administrator login changed in another tab. Please try again.");
      const warehouse = readAuthAccount(WAREHOUSE_ACCOUNT_KEY);
      if (warehouse && warehouse.username.toLowerCase() === username.toLowerCase()) {
        toast("Choose a different username from the warehouse keeper.", "error");
        return;
      }
      if (readStaffAccounts().some((entry) => entry.username.toLowerCase() === username.toLowerCase())) {
        toast("Choose a different username from existing staff.", "error");
        return;
      }
      localStorage.setItem(AUTH_ACCOUNT_KEY, JSON.stringify(updated));
      AUTH_USERNAME = username;
      form.reset();
      closeModal();
      toast("Administrator login saved", "success");
      onChange();
    } catch (error) {
      console.error("Could not save administrator login.", error);
      toast(`Could not save administrator login: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  });
}

function showWarehouseAccountForm(onChange = () => {}) {
  if (!AUTHENTICATED || AUTH_ROLE !== "admin") return;
  openModal("Warehouse keeper login", `
    <p data-i18n="This login is stored only in this browser. It restricts the interface, not access to browser data.">This login is stored only in this browser. It restricts the interface, not access to browser data.</p>
    <form id="warehouseAccountForm" class="form-grid" data-explicit-save>
      <div class="field"><label for="warehouseUsername" data-i18n="Username">Username</label><input id="warehouseUsername" name="username" autocomplete="off" required></div>
      <div class="field"><label for="warehousePassword" data-i18n="Password">Password</label><input id="warehousePassword" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="warehousePasswordConfirm" data-i18n="Confirm password">Confirm password</label><input id="warehousePasswordConfirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></div>
    </form>`, `<button class="btn" id="saveWarehouseAccount" data-i18n="Save login">Save login</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
  const form = document.getElementById("warehouseAccountForm");
  const button = document.getElementById("saveWarehouseAccount");
  button.addEventListener("click", async () => {
    if (!AUTHENTICATED || AUTH_ROLE !== "admin" || !form.reportValidity()) return;
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    if (!username) { toast("Enter a username.", "error"); return; }
    if (password !== form.elements.confirmPassword.value) { toast("Passwords do not match.", "error"); return; }
    button.disabled = true;
    try {
      const admin = readAuthAccount();
      if (!admin) throw new Error("Administrator account not found.");
      if (admin.username.toLowerCase() === username.toLowerCase()) throw new Error("Choose a different username from the administrator.");
      if (readStaffAccounts().some((entry) => entry.username.toLowerCase() === username.toLowerCase())) throw new Error("Choose a different username from existing staff.");
      const previous = localStorage.getItem(WAREHOUSE_ACCOUNT_KEY);
      const existing = readAuthAccount(WAREHOUSE_ACCOUNT_KEY);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const profileId = existing ? (existing.profileId || "warehouse") : `warehouse:${bytesToHex(crypto.getRandomValues(new Uint8Array(16)))}`;
      const account = { username, salt: bytesToHex(salt), passwordHash: await hashPassword(password, salt), iterations: AUTH_PASSWORD_ITERATIONS, profileId,
        ...(!existing || existing.isolatedData ? { isolatedData: true } : {}) };
      if (!AUTHENTICATED || AUTH_ROLE !== "admin") return;
      if (localStorage.getItem(WAREHOUSE_ACCOUNT_KEY) !== previous) throw new Error("Warehouse login changed in another tab. Please try again.");
      const currentAdmin = readAuthAccount();
      if (!currentAdmin) throw new Error("Administrator account not found.");
      if (currentAdmin.username.toLowerCase() === username.toLowerCase() ||
          readStaffAccounts().some((entry) => entry.username.toLowerCase() === username.toLowerCase())) {
        throw new Error("Choose a different username from existing staff.");
      }
      if (existing) localStorage.setItem(WAREHOUSE_ACCOUNT_KEY, JSON.stringify(account));
      else saveNewStaffAccount(WAREHOUSE_ACCOUNT_KEY, JSON.stringify(account), profileId);
      closeModal();
      toast("Warehouse keeper login saved", "success");
      onChange();
    } catch (error) {
      console.error("Could not save warehouse keeper login.", error);
      toast(`Could not save warehouse keeper login: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  });
}

function removeWarehouseAccount(onChange) {
  if (!AUTHENTICATED || AUTH_ROLE !== "admin" || AUTH_ACCOUNT_ID === "warehouse") return;
  try {
    const previous = localStorage.getItem(WAREHOUSE_ACCOUNT_KEY);
    const account = readAuthAccount(WAREHOUSE_ACCOUNT_KEY);
    if (!account) throw new Error("Staff account not found.");
    if (!window.confirm(`Remove staff account "${account.username}"?`)) return;
    if (localStorage.getItem(WAREHOUSE_ACCOUNT_KEY) !== previous) throw new Error("Warehouse login changed in another tab. Please try again.");
    localStorage.removeItem(WAREHOUSE_ACCOUNT_KEY);
    toast("Staff account removed", "success");
    onChange();
  } catch (error) {
    console.error("Could not remove staff account.", error);
    toast(`Could not remove staff account: ${error.message}`, "error");
  }
}

function showStaffAccountForm(id, onChange) {
  if (!AUTHENTICATED || AUTH_ROLE !== "admin") return;
  let account;
  try {
    account = id ? readStaffAccounts().find((entry) => entry.id === id) : null;
    if (id && !account) throw new Error("Staff account not found.");
  } catch (error) {
    toast(`Could not load staff account: ${error.message}`, "error");
    return;
  }
  const isCurrent = id && AUTH_ACCOUNT_ID === `staff:${id}`;
  openModal(account ? "Edit staff account" : "Add staff account", `
    <p data-i18n="This login is stored only in this browser. It restricts the interface, not access to browser data.">This login is stored only in this browser. It restricts the interface, not access to browser data.</p>
    <form id="staffAccountForm" class="form-grid" data-explicit-save>
      <div class="field"><label for="staffUsername" data-i18n="Username">Username</label><input id="staffUsername" name="username" value="${escapeHTML(account?.username || "")}" autocomplete="off" required></div>
      <div class="field"><label for="staffRole" data-i18n="Role">Role</label><select id="staffRole" name="role" ${isCurrent ? "disabled" : ""}><option value="warehouse" data-i18n="Warehouse Keeper" ${account?.role === "warehouse" ? "selected" : ""}>Warehouse Keeper</option><option value="admin" data-i18n="Administrator" ${account?.role === "admin" ? "selected" : ""}>Administrator</option></select></div>
      <div class="field"><label for="staffPassword" data-i18n="Password">Password</label><input id="staffPassword" name="password" type="password" autocomplete="new-password" minlength="8" ${account ? "" : "required"}></div>
      <div class="field"><label for="staffPasswordConfirm" data-i18n="Confirm password">Confirm password</label><input id="staffPasswordConfirm" name="confirmPassword" type="password" autocomplete="new-password" ${account ? "" : "required"}></div>
      ${account ? '<p class="muted" data-i18n="Leave the password blank to keep it unchanged.">Leave the password blank to keep it unchanged.</p>' : ""}
    </form>`, `<button class="btn" id="saveStaffAccount" data-i18n="Save">Save</button><button class="btn btn-secondary" data-close-modal data-i18n="Cancel">Cancel</button>`);
  const form = document.getElementById("staffAccountForm");
  const button = document.getElementById("saveStaffAccount");
  button.addEventListener("click", async () => {
    if (!AUTHENTICATED || AUTH_ROLE !== "admin" || !form.reportValidity()) return;
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    const role = isCurrent ? account.role : form.elements.role.value;
    if (!username) { toast("Enter a username.", "error"); return; }
    if (!["admin", "warehouse"].includes(role)) { toast("Choose a valid role.", "error"); return; }
    if ((!account || password) && password.length < 8) { toast("Password must be at least 8 characters.", "error"); return; }
    if (password !== form.elements.confirmPassword.value) { toast("Passwords do not match.", "error"); return; }
    button.disabled = true;
    try {
      const previous = localStorage.getItem(STAFF_ACCOUNTS_KEY);
      const accounts = readStaffAccounts();
      const existing = id ? accounts.find((entry) => entry.id === id) : null;
      if (id && !existing) throw new Error("Staff account not found.");
      if (accountDirectory().some((entry) => entry.id !== `staff:${id}` && entry.username.toLowerCase() === username.toLowerCase())) {
        throw new Error("Choose a different username from existing staff.");
      }
      let updated = existing ? { ...existing, username, role } : { id: bytesToHex(crypto.getRandomValues(new Uint8Array(16))), username, role, isolatedData: true };
      if (password) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        updated = { ...updated, salt: bytesToHex(salt), passwordHash: await hashPassword(password, salt), iterations: AUTH_PASSWORD_ITERATIONS };
      }
      if (!AUTHENTICATED || AUTH_ROLE !== "admin" || document.getElementById("staffAccountForm") !== form ||
          document.getElementById("modalBackdrop").classList.contains("hidden")) return;
      if (localStorage.getItem(STAFF_ACCOUNTS_KEY) !== previous) throw new Error("Staff accounts changed in another tab. Please try again.");
      if (accountDirectory().some((entry) => entry.id !== `staff:${id}` && entry.username.toLowerCase() === username.toLowerCase())) {
        throw new Error("Choose a different username from existing staff.");
      }
      const next = id ? accounts.map((entry) => entry.id === id ? updated : entry) : [...accounts, updated];
      if (existing) localStorage.setItem(STAFF_ACCOUNTS_KEY, JSON.stringify(next));
      else saveNewStaffAccount(STAFF_ACCOUNTS_KEY, JSON.stringify(next), `staff:${updated.id}`);
      if (isCurrent) AUTH_USERNAME = username;
      closeModal();
      toast("Staff account saved", "success");
      onChange();
    } catch (error) {
      console.error("Could not save staff account.", error);
      toast(`Could not save staff account: ${error.message}`, "error");
    } finally {
      button.disabled = false;
    }
  });
}

function removeStaffAccount(id, onChange) {
  if (!AUTHENTICATED || AUTH_ROLE !== "admin" || AUTH_ACCOUNT_ID === `staff:${id}`) return;
  try {
    const previous = localStorage.getItem(STAFF_ACCOUNTS_KEY);
    const accounts = readStaffAccounts();
    const account = accounts.find((entry) => entry.id === id);
    if (!account) throw new Error("Staff account not found.");
    if (!window.confirm(`Remove staff account "${account.username}"?`)) return;
    if (localStorage.getItem(STAFF_ACCOUNTS_KEY) !== previous) {
      throw new Error("Staff accounts changed in another tab. Please try again.");
    }
    localStorage.setItem(STAFF_ACCOUNTS_KEY, JSON.stringify(accounts.filter((entry) => entry.id !== id)));
    toast("Staff account removed", "success");
    onChange();
  } catch (error) {
    console.error("Could not remove staff account.", error);
    toast(`Could not remove staff account: ${error.message}`, "error");
  }
}
