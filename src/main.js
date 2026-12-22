import { authClient, authConfigured } from "./auth.js";

const $ = id => document.getElementById(id);
const apiBase = import.meta.env.VITE_FLEX45_API_URL?.trim();
const ids = [...document.querySelectorAll("input[id],textarea[id],select[id]")].map(el => el.id);
const ratingNames = ["Discipline", "Communication", "Follow-up", "Learning", "Leadership"];
const legacyKey = "flex45-tracker-v1-days";
let currentUser = null;
let signUpMode = false;
let verificationEmail = "";
let resetEmail = "";
let deferredInstallPrompt = null;

function toast(message) {
  const element = $("toast");
  element.textContent = message;
  element.classList.add("show");
  setTimeout(() => element.classList.remove("show"), 2600);
}

function showAuthMessage(message, isError = true) {
  const element = $("authMessage");
  element.textContent = message;
  element.style.color = isError ? "var(--orange)" : "var(--green2)";
}

function setAuthMode(createAccount) {
  signUpMode = createAccount;
  $("authForm").hidden = false;
  $("verifyForm").hidden = true;
  $("resetRequestForm").hidden = true;
  $("resetForm").hidden = true;
  $("authMode").hidden = false;
  $("forgotPasswordBtn").hidden = createAccount;
  $("authTitle").textContent = createAccount ? "Create your FLEX45 account" : "Sign in to FLEX45";
  $("authDescription").textContent = createAccount
    ? "Your tracker data will be private to your account."
    : "Sign in to securely access your personal tracker.";
  $("authName").hidden = !createAccount;
  $("authName").required = createAccount;
  $("authNameLabel").hidden = !createAccount;
  $("authPassword").minLength = createAccount ? 10 : 1;
  $("authPassword").autocomplete = createAccount ? "new-password" : "current-password";
  $("authSubmit").textContent = createAccount ? "Create account" : "Sign in";
  $("authMode").textContent = createAccount ? "Already have an account? Sign in" : "Create an account";
  showAuthMessage("");
}

function cacheKeys(userId) {
  return {
    days: `flex45-cloud-v2-${userId}-days`,
    pending: `flex45-cloud-v2-${userId}-pending`,
  };
}

function readStoredJson(key, fallback) {
  const value = localStorage.getItem(key);
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch (error) {
    console.error(`Could not read local FLEX45 data (${key}).`, error);
    throw new Error("A local FLEX45 cache is damaged. Cloud data remains unchanged.");
  }
}

function storeLocalRecord(record) {
  const keys = cacheKeys(currentUser.id);
  const days = readStoredJson(keys.days, {});
  days[record.entryDate] = record;
  localStorage.setItem(keys.days, JSON.stringify(days));
}

function readPending() {
  return readStoredJson(cacheKeys(currentUser.id).pending, {});
}

function writePending(pending) {
  localStorage.setItem(cacheKeys(currentUser.id).pending, JSON.stringify(pending));
}

async function getAccessToken() {
  if (!authClient) throw new Error("Authentication is not configured.");
  const tokenResult = await authClient.token();
  if (tokenResult.error) throw tokenResult.error;
  if (tokenResult.data?.token) return tokenResult.data.token;
  throw new Error("Your session token is unavailable. Sign in again.");
}

async function apiRequest(path, options = {}) {
  if (!apiBase) throw new Error("The FLEX45 cloud API has not been configured.");
  const token = await getAccessToken();
  const base = apiBase.endsWith("/") ? apiBase : `${apiBase}/`;
  const response = await fetch(new URL(path.replace(/^\//, ""), base), {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = await response.text();
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("The cloud service returned an invalid response.");
  }
  if (!response.ok) {
    const error = new Error(payload.error || `Cloud request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function enterApp(user) {
  currentUser = user;
  $("accountLabel").textContent = user.email || user.name || "Signed in";
  updateLegacyImportButton();
  $("authGate").hidden = true;
  $("trackerApp").hidden = false;
  $("adminPanel").hidden = true;
  $("trackerContent").hidden = false;
  $("adminBtn").hidden = true;
  $("mobileNav").hidden = false;

  try {
    const account = await apiRequest("/api/me");
    $("adminBtn").hidden = !account.isAdmin;
    $("syncStatus").textContent = "Your saved entries are private to your account.";
    $("syncDot").classList.add("ok");
  } catch (error) {
    $("syncStatus").textContent = `Cloud service unavailable: ${error.message}`;
    $("syncDot").classList.remove("ok");
  }
}

function updateLegacyImportButton() {
  try {
    const days = readStoredJson(legacyKey, {});
    $("importLocalBtn").hidden = !days || typeof days !== "object" || !Object.keys(days).length;
  } catch (error) {
    $("importLocalBtn").hidden = true;
    $("syncStatus").textContent = error.message;
  }
}

function validLegacyDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function showSignedOut() {
  currentUser = null;
  $("trackerApp").hidden = true;
  $("adminPanel").hidden = true;
  $("authGate").hidden = false;
  $("mobileNav").hidden = true;
  $("authPassword").value = "";
  $("verificationCode").value = "";
  $("resetCode").value = "";
  $("newPassword").value = "";
  setAuthMode(false);
  showAuthMessage("");
}

async function refreshSession() {
  if (!authConfigured || !authClient) {
    showAuthMessage("Authentication is not configured. Set VITE_NEON_AUTH_URL and rebuild.");
    return;
  }
  try {
    const result = await authClient.getSession();
    if (result.error) throw result.error;
    const user = result.data?.user || result.data?.session?.user;
    if (result.data?.session && user) {
      await enterApp(user);
    } else {
      showSignedOut();
    }
  } catch (error) {
    showSignedOut();
    showAuthMessage(error.message || "Could not restore your sign-in session.");
  }
}

function getRadio(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value || "";
}

function setRadio(name, value) {
  document.querySelectorAll(`input[name="${name}"]`).forEach(element => {
    element.checked = element.value === value;
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function addRow(tbodyId, values = ["", "", ""]) {
  const body = $(tbodyId);
  const row = document.createElement("tr");
  if (tbodyId === "prospectsBody") {
    row.innerHTML = `<td>${body.children.length + 1}</td>${values.map(value => `<td><input type="text" value="${escapeHtml(value)}"></td>`).join("")}`;
  } else {
    row.innerHTML = values.map(value => `<td><input type="text" value="${escapeHtml(value)}"></td>`).join("");
  }
  body.appendChild(row);
  updateStats();
}

function tableData(id) {
  return [...$(id).querySelectorAll("tr")].map(row => [...row.querySelectorAll("input")].map(input => input.value));
}

function setTable(id, rows, minimum) {
  $(id).innerHTML = "";
  (rows || []).forEach(row => addRow(id, row));
  while ($(id).children.length < minimum) addRow(id);
}

function collect() {
  const data = {};
  ids.forEach(id => {
    const element = $(id);
    if (!element) return;
    data[id] = element.type === "checkbox" ? element.checked : element.value;
  });
  data.taught = getRadio("taught");
  data.teamCompleted = getRadio("teamCompleted");
  data.prospects = tableData("prospectsBody");
  data.followups = tableData("followupsBody");
  data.ratings = ratingNames.map((_, index) =>
    document.querySelectorAll(".rating")[index]?.dataset.value || "0");
  data.updatedAt = new Date().toISOString();
  return data;
}

function apply(data) {
  if (!data) return;
  ids.forEach(id => {
    const element = $(id);
    if (!element || !(id in data)) return;
    if (element.type === "checkbox") element.checked = Boolean(data[id]);
    else element.value = data[id] ?? "";
  });
  setRadio("taught", data.taught);
  setRadio("teamCompleted", data.teamCompleted);
  setTable("prospectsBody", data.prospects, 5);
  setTable("followupsBody", data.followups, 5);
  document.querySelectorAll(".rating").forEach((element, index) => {
    setRating(index, Number(data.ratings?.[index] || 0));
  });
  updateStats();
}

async function save() {
  if (!currentUser) return;
  const record = collect();
  const date = record.entryDate || new Date().toISOString().slice(0, 10);
  record.entryDate = date;
  let pending = null;
  let localError = null;
  try {
    storeLocalRecord(record);
    pending = readPending();
    pending[date] = record;
    writePending(pending);
  } catch (error) {
    localError = error;
  }

  $("syncStatus").textContent = localError
    ? "Saving to your private cloud account; the local cache is unavailable…"
    : "Saving your entry to your private cloud account…";
  $("syncDot").classList.remove("ok");
  try {
    await apiRequest(`/api/entries/${encodeURIComponent(date)}`, {
      method: "PUT",
      body: JSON.stringify({ record }),
    });
    if (pending) {
      delete pending[date];
      try {
        writePending(pending);
      } catch (error) {
        localError = error;
      }
    }
    $("syncStatus").textContent = localError
      ? `Cloud-saved for ${date}; local cache failed: ${localError.message}`
      : `Cloud-saved for ${date}.`;
    $("syncDot").classList.add("ok");
    toast("Day saved to your account.");
  } catch (error) {
    $("syncStatus").textContent = localError
      ? `Cloud save failed and local cache is unavailable: ${error.message}`
      : `Cloud save failed; this device has a pending copy. ${error.message}`;
    toast(localError ? "Could not save this entry." : "Saved locally; cloud sync is pending.");
  }
  return record;
}

async function load() {
  if (!currentUser) return;
  const date = $("entryDate").value;
  try {
    const result = await apiRequest(`/api/entries?date=${encodeURIComponent(date)}`);
    const data = result.entry?.data;
    if (!data) throw new Error("The cloud response did not contain an entry.");
    apply(data);
    try {
      storeLocalRecord(data);
    } catch (error) {
      $("syncStatus").textContent = `Cloud entry loaded; local cache failed: ${error.message}`;
    }
    toast("Cloud entry loaded.");
  } catch (error) {
    try {
      const local = readStoredJson(cacheKeys(currentUser.id).days, {});
      if (local[date]) {
        apply(local[date]);
        toast(error.status === 404 ? "Local copy loaded; save to upload it." : "Offline copy loaded.");
      } else if (error.status === 404) {
        toast("No saved entry found for this date.");
      } else {
        $("syncStatus").textContent = `Could not load cloud entry: ${error.message}`;
        toast("Unable to load the saved entry.");
      }
    } catch (localError) {
      $("syncStatus").textContent = localError.message;
      toast("Unable to load the local copy.");
    }
  }
}

async function syncPending() {
  if (!currentUser) return;
  const pending = readPending();
  const dates = Object.keys(pending);
  if (!dates.length) {
    toast("There are no pending changes to sync.");
    return;
  }
  $("syncStatus").textContent = `Syncing ${dates.length} pending ${dates.length === 1 ? "entry" : "entries"}…`;
  $("syncDot").classList.remove("ok");
  let synced = 0;
  for (const date of dates) {
    await apiRequest(`/api/entries/${encodeURIComponent(date)}`, {
      method: "PUT",
      body: JSON.stringify({ record: pending[date] }),
    }).then(() => {
      delete pending[date];
      synced += 1;
    }).catch(error => {
      console.error(`Could not sync FLEX45 entry for ${date}.`, error);
    });
  }
  writePending(pending);
  if (Object.keys(pending).length) {
    $("syncStatus").textContent = `${synced} synced; ${Object.keys(pending).length} remain pending.`;
    toast("Some entries could not be synced.");
  } else {
    $("syncStatus").textContent = `${synced} pending ${synced === 1 ? "entry" : "entries"} synced to your account.`;
    $("syncDot").classList.add("ok");
    toast("All pending entries synced.");
  }
}

async function importLegacyEntries() {
  if (!currentUser) return;
  let legacyDays;
  try {
    legacyDays = readStoredJson(legacyKey, {});
  } catch (error) {
    $("syncStatus").textContent = error.message;
    return;
  }
  const entries = Object.entries(legacyDays || {}).filter(([date, record]) =>
    validLegacyDate(date) && record && typeof record === "object" && !Array.isArray(record));
  if (!entries.length) {
    toast("No dated legacy entries were found on this device.");
    return;
  }
  if (entries.length > 1000) {
    toast("Import is limited to 1,000 entries at a time.");
    return;
  }
  if (!window.confirm(
    `Import ${entries.length} old device entries into ${currentUser.email || "this account"}? ` +
    "Matching dates in your cloud account will be replaced. The old local copy will remain on this device."
  )) return;

  const button = $("importLocalBtn");
  button.disabled = true;
  let imported = 0;
  try {
    const pending = readPending();
    for (const [date, oldRecord] of entries) {
      const record = { ...oldRecord, entryDate: date };
      storeLocalRecord(record);
      pending[date] = record;
      writePending(pending);
      try {
        await apiRequest(`/api/entries/${encodeURIComponent(date)}`, {
          method: "PUT",
          body: JSON.stringify({ record }),
        });
        delete pending[date];
        imported += 1;
      } catch (error) {
        console.error(`Could not import legacy FLEX45 entry for ${date}.`, error);
      }
      writePending(pending);
    }
    const waiting = Object.keys(pending).length;
    $("syncStatus").textContent = `${imported} imported; ${waiting} pending cloud sync.`;
    toast(waiting ? "Some entries remain pending; use Sync pending changes." : "Old device entries imported.");
    if (!waiting) button.hidden = true;
  } catch (error) {
    $("syncStatus").textContent = `Import stopped: ${error.message}`;
    toast("Import stopped; existing cloud entries are unchanged for remaining dates.");
  } finally {
    button.disabled = false;
  }
}

function updateStats() {
  const conversations = [...$("prospectsBody").querySelectorAll("tr")]
    .filter(row => [...row.querySelectorAll("input")].some(input => input.value.trim())).length;
  const followups = [...$("followupsBody").querySelectorAll("tr")]
    .filter(row => [...row.querySelectorAll("input")].some(input => input.value.trim())).length;
  $("conversationCount").textContent = conversations;
  $("kpiConversations").textContent = conversations;
  $("kpiFollowups").textContent = followups;
  $("kpiProduct").textContent = $("productProspect").value.trim() ? 1 : 0;
  $("kpiBusiness").textContent = $("businessProspect").value.trim() ? 1 : 0;
  $("kpiCustomers").textContent = $("productInterested").checked ? 1 : 0;
  $("kpiProspects").textContent = Number(Boolean($("productProspect").value.trim())) +
    Number(Boolean($("businessProspect").value.trim()));
  $("kpiSocial").textContent = Number([
    "typeStory", "typeReel", "typePost", "typeEducation", "typeJourney", "typeCommunity", "typeBusiness",
  ].some(id => $(id).checked));
  const scoreIds = [
    "scoreProduct", "scoreDevelopment", "scoreExercise", "scoreConversations",
    "scoreProductShare", "scoreBusiness", "scoreSocial",
  ];
  const score = scoreIds.filter(id => $(id).checked).length;
  $("dailyScore").textContent = `${score} / 7`;
  $("kpiScore").textContent = `${score} / 7`;
  $("scoreMessage").textContent = score === 7 ? "FLEX45 COMPLETE!" :
    score >= 5 ? "GREAT MOMENTUM" : score >= 3 ? "GOOD PROGRESS" : "KEEP GOING";
  const total = [...document.querySelectorAll(".rating")]
    .reduce((sum, element) => sum + Number(element.dataset.value || 0), 0);
  $("leadershipTotal").textContent = `${total} / 25`;
}

function setRating(index, value) {
  const element = document.querySelectorAll(".rating")[index];
  if (!element) return;
  element.dataset.value = value;
  element.querySelectorAll("button").forEach((button, buttonIndex) => {
    button.classList.toggle("active", buttonIndex < value);
    button.setAttribute("aria-pressed", buttonIndex < value ? "true" : "false");
  });
  updateStats();
}

const exportHeaders = [
  "Date", "Day", "Weekday", "Main goal", "Product routine done", "Product experience",
  "Development done", "Learning", "Apply learning", "Exercise done", "Activity", "Duration min",
  "20 min exercise", "Product prospect", "Product need", "Product discussion", "Product info shared",
  "Product follow-up", "Product interested", "Product not interested", "Product needs info",
  "Product next follow-up", "Business prospect", "Business interest", "Opportunity shared",
  "Business follow-up", "Business interested", "Business not interested", "Business wants info",
  "Business next follow-up", "Social topic", "Social responses", "Potential prospects",
  "FLEX45 hashtag posted", "Person helped", "Help provided", "Taught someone",
  "Team member completed", "Encouragement tomorrow", "Score product", "Score development",
  "Score exercise", "Score conversations", "Score product share", "Score business", "Score social",
  "Biggest win", "Learning reflection", "What went poorly", "Improvement tomorrow",
  "Value created for", "Tomorrow priority", "Prospects JSON", "Follow-ups JSON",
  "Leadership ratings JSON", "Updated at",
];
const exportOrder = [
  "entryDate", "dayNumber", "dayOfWeek", "mainGoal", "productRoutine", "productExperience",
  "development", "learned", "applyLearning", "exercise", "activity", "duration", "exercise20",
  "productProspect", "productNeed", "productDiscussed", "productInfo", "productFollowup",
  "productInterested", "productNotInterested", "productMoreInfo", "productNext", "businessProspect",
  "businessInterest", "businessShared", "businessFollowup", "businessInterested",
  "businessNotInterested", "businessMore", "businessNext", "socialTopic", "socialResponses",
  "socialProspects", "hashtagPosted", "helpedName", "helpedWith", "taught", "teamCompleted",
  "encourage", "scoreProduct", "scoreDevelopment", "scoreExercise", "scoreConversations",
  "scoreProductShare", "scoreBusiness", "scoreSocial", "reflectionWin", "reflectionLearn",
  "reflectionMiss", "reflectionImprove", "reflectionValue", "reflectionPriority",
];

function exportCsv() {
  const data = collect();
  const values = [
    ...exportOrder.map(key => data[key] ?? ""),
    JSON.stringify(data.prospects),
    JSON.stringify(data.followups),
    JSON.stringify(data.ratings),
    data.updatedAt,
  ];
  const csv = [exportHeaders, values].map(row =>
    row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `FLEX45-${data.entryDate || "daily"}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function appendAdminStat(container, label, value) {
  const card = document.createElement("div");
  card.className = "admin-stat";
  const strong = document.createElement("strong");
  strong.textContent = String(value ?? 0);
  const caption = document.createElement("span");
  caption.textContent = label;
  card.append(strong, caption);
  container.appendChild(card);
}

function renderAccounts(accounts) {
  const body = $("adminAccounts");
  body.replaceChildren();
  for (const account of accounts) {
    const row = document.createElement("tr");
    const email = document.createElement("td");
    email.textContent = account.email;
    const joined = document.createElement("td");
    joined.textContent = new Date(account.created_at).toLocaleDateString();
    const entries = document.createElement("td");
    entries.textContent = String(account.entry_count);
    const access = document.createElement("td");
    access.textContent = account.disabled ? "Disabled" : "Active";
    const action = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.textContent = account.disabled ? "Enable" : "Disable";
    button.dataset.userId = account.id;
    button.dataset.disabled = String(!account.disabled);
    if (account.id === currentUser.id || String(account.role || "").split(",").includes("admin")) {
      button.disabled = true;
      button.title = "Admin accounts cannot be disabled here.";
    }
    action.appendChild(button);
    row.append(email, joined, entries, access, action);
    body.appendChild(row);
  }
}

async function openAdminDashboard() {
  $("adminStatus").textContent = "Loading account and usage overview…";
  $("adminPanel").hidden = false;
  $("trackerContent").hidden = true;
  $("mobileNav").hidden = true;
  try {
    const result = await apiRequest("/api/admin/overview");
    const stats = result.stats;
    const container = $("adminStats");
    container.replaceChildren();
    appendAdminStat(container, "Accounts", stats.total_users);
    appendAdminStat(container, "Saved entries", stats.total_entries);
    appendAdminStat(container, "Entries · 30 days", stats.entries_last_30_days);
    appendAdminStat(container, "Active users · 30 days", stats.active_users_last_30_days);
    renderAccounts(result.accounts);
    $("adminStatus").textContent = "Aggregate usage and account access only. Private tracker content is not shown.";
  } catch (error) {
    $("adminStatus").textContent = `Could not load admin data: ${error.message}`;
  }
}

function init() {
  const today = new Date();
  $("entryDate").value = today.toISOString().slice(0, 10);
  $("dayOfWeek").value = today.toLocaleDateString(undefined, { weekday: "long" });
  for (let index = 0; index < 5; index += 1) addRow("prospectsBody");
  for (let index = 0; index < 5; index += 1) addRow("followupsBody");
  $("leadershipRatings").innerHTML = ratingNames.map(name =>
    `<div style="display:flex;justify-content:space-between;align-items:center;margin:8px 0;font-size:12px;font-weight:700"><span>${name}</span><div class="stars rating" data-value="0" aria-label="${name} rating">${[1, 2, 3, 4, 5].map(value => `<button type="button" aria-label="${value} stars" aria-pressed="false">★</button>`).join("")}</div></div>`
  ).join("");

  document.querySelectorAll(".rating").forEach((element, index) => {
    element.querySelectorAll("button").forEach((button, buttonIndex) => {
      button.addEventListener("click", () => setRating(index, buttonIndex + 1));
    });
  });
  $("entryDate").addEventListener("change", () => {
    $("dayOfWeek").value = new Date(`${$("entryDate").value}T12:00:00`)
      .toLocaleDateString(undefined, { weekday: "long" });
  });
  document.querySelectorAll("input,textarea,select").forEach(element => {
    element.addEventListener("input", updateStats);
  });
  document.querySelectorAll('input[type="checkbox"]').forEach(element => {
    element.addEventListener("change", updateStats);
  });
  document.querySelectorAll("[data-add-row]").forEach(button => {
    button.addEventListener("click", () => addRow(button.dataset.addRow));
  });
  $("saveBtn").addEventListener("click", () => void save());
  $("loadBtn").addEventListener("click", () => void load());
  $("syncBtn").addEventListener("click", () => void syncPending());
  $("importLocalBtn").addEventListener("click", () => void importLegacyEntries());
  $("csvBtn").addEventListener("click", exportCsv);
  $("printBtn").addEventListener("click", () => window.print());
  $("adminBtn").addEventListener("click", () => void openAdminDashboard());
  $("adminBackBtn").addEventListener("click", () => {
    $("adminPanel").hidden = true;
    $("trackerContent").hidden = false;
    $("mobileNav").hidden = false;
  });
  $("adminAccounts").addEventListener("click", async event => {
    const button = event.target.closest("button[data-user-id]");
    if (!button) return;
    button.disabled = true;
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(button.dataset.userId)}`, {
        method: "PATCH",
        body: JSON.stringify({ disabled: button.dataset.disabled === "true" }),
      });
      await openAdminDashboard();
    } catch (error) {
      $("adminStatus").textContent = `Account update failed: ${error.message}`;
      button.disabled = false;
    }
  });
  updateStats();
}

async function submitAuth(event) {
  event.preventDefault();
  if (!authClient) {
    showAuthMessage("Authentication is not configured. Set VITE_NEON_AUTH_URL and rebuild.");
    return;
  }
  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  $("authSubmit").disabled = true;
  showAuthMessage(signUpMode ? "Creating your account…" : "Signing in…", false);
  try {
    const result = signUpMode
      ? await authClient.signUp.email({
        name: $("authName").value.trim(),
        email,
        password,
      })
      : await authClient.signIn.email({ email, password });
    if (result.error) throw result.error;
    if (signUpMode && result.data?.user?.emailVerified === false && !result.data?.session) {
      verificationEmail = email;
      $("authForm").hidden = true;
      $("verifyForm").hidden = false;
      $("authMode").hidden = true;
      $("forgotPasswordBtn").hidden = true;
      $("authTitle").textContent = "Verify your email";
      $("authDescription").textContent = `Enter the code sent to ${email}.`;
      showAuthMessage("A verification code has been sent to your email.", false);
      return;
    }
    const session = await authClient.getSession();
    if (session.error) throw session.error;
    const user = session.data?.user || session.data?.session?.user || result.data?.user;
    if (!session.data?.session || !user) throw new Error("Sign-in completed but no session was returned.");
    await enterApp(user);
    showAuthMessage("");
  } catch (error) {
    showAuthMessage(error.message || "Authentication failed.");
  } finally {
    $("authSubmit").disabled = false;
  }
}

async function submitVerification(event) {
  event.preventDefault();
  if (!authClient || !verificationEmail) return;
  const button = $("verifyForm").querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await authClient.emailOtp.verifyEmail({
      email: verificationEmail,
      otp: $("verificationCode").value.trim(),
    });
    if (result.error) throw result.error;
    const user = result.data?.user || result.data?.session?.user;
    if (result.data?.session && user) {
      await enterApp(user);
      showAuthMessage("");
      return;
    }
    $("authEmail").value = verificationEmail;
    verificationEmail = "";
    setAuthMode(false);
    showAuthMessage("Email verified. Sign in to continue.", false);
  } catch (error) {
    showAuthMessage(error.message || "Email verification failed.");
  } finally {
    button.disabled = false;
  }
}

async function resendVerificationCode() {
  if (!authClient || !verificationEmail) return;
  try {
    const result = await authClient.emailOtp.sendVerificationOtp({
      email: verificationEmail,
      type: "email-verification",
    });
    if (result.error) throw result.error;
    showAuthMessage("A new verification code has been sent.", false);
  } catch (error) {
    showAuthMessage(error.message || "Could not resend the verification code.");
  }
}

async function requestPasswordReset(event) {
  event.preventDefault();
  if (!authClient) return;
  resetEmail = $("resetEmail").value.trim();
  try {
    const result = await authClient.forgetPassword.emailOtp({ email: resetEmail });
    if (result.error) throw result.error;
    $("resetRequestForm").hidden = true;
    $("resetForm").hidden = false;
    $("authMode").hidden = true;
    $("forgotPasswordBtn").hidden = true;
    $("authTitle").textContent = "Reset your password";
    $("authDescription").textContent = `Enter the reset code sent to ${resetEmail}.`;
    showAuthMessage("If this email has an account, a reset code has been sent.", false);
  } catch (error) {
    showAuthMessage(error.message || "Could not request a password reset.");
  }
}

async function resetPassword(event) {
  event.preventDefault();
  if (!authClient || !resetEmail) return;
  const button = $("resetForm").querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await authClient.emailOtp.resetPassword({
      email: resetEmail,
      otp: $("resetCode").value.trim(),
      password: $("newPassword").value,
    });
    if (result.error) throw result.error;
    const email = resetEmail;
    resetEmail = "";
    $("authEmail").value = email;
    setAuthMode(false);
    showAuthMessage("Password reset. Sign in with your new password.", false);
  } catch (error) {
    showAuthMessage(error.message || "Password reset failed.");
  } finally {
    button.disabled = false;
  }
}

$("authForm").addEventListener("submit", event => void submitAuth(event));
$("verifyForm").addEventListener("submit", event => void submitVerification(event));
$("resetRequestForm").addEventListener("submit", event => void requestPasswordReset(event));
$("resetForm").addEventListener("submit", event => void resetPassword(event));
$("authMode").addEventListener("click", () => setAuthMode(!signUpMode));
$("forgotPasswordBtn").addEventListener("click", () => {
  $("resetEmail").value = $("authEmail").value.trim();
  $("authForm").hidden = true;
  $("resetRequestForm").hidden = false;
  $("authMode").hidden = true;
  $("forgotPasswordBtn").hidden = true;
  $("authTitle").textContent = "Reset your password";
  $("authDescription").textContent = "We’ll send a one-time reset code to your account email.";
  showAuthMessage("");
});
$("resendVerificationBtn").addEventListener("click", () => void resendVerificationCode());
$("backToAuthBtn").addEventListener("click", () => setAuthMode(false));
$("cancelResetBtn").addEventListener("click", () => setAuthMode(false));
$("cancelResetFormBtn").addEventListener("click", () => setAuthMode(false));
$("signOutBtn").addEventListener("click", async () => {
  try {
    const result = await authClient.signOut();
    if (result.error) throw result.error;
    showSignedOut();
  } catch (error) {
    toast(`Sign out failed: ${error.message}`);
  }
});

init();
setAuthMode(false);
void refreshSession();

const installButton = $("installBtn");
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  if (installButton) installButton.style.display = "inline-flex";
});
if (installButton) {
  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      toast("Use your browser menu and choose Install app or Add to Home Screen.");
      return;
    }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButton.style.display = "none";
  });
}
window.addEventListener("appinstalled", () => toast("FLEX45 installed successfully."));
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.warn("Offline support could not be enabled on this host.", error)));
}
