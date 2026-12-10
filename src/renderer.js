const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
};

let contacts = store.get("contacts", []);
let templates = store.get("templates", []);
let history = store.get("history", []);
let activeCsvInput = $("#csv-input");
let toastTimer;

function toast(message, success = false) {
  const element = $("#toast");
  element.textContent = message;
  element.className = `toast show${success ? " success" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.className = "toast"; }, 3200);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function setPage(name) {
  $$(".page").forEach((page) => page.classList.toggle("active", page.id === `page-${name}`));
  $$(".nav-item[data-page]").forEach((item) => item.classList.toggle("active", item.dataset.page === name));
  const labels = { campaign: "New campaign", contacts: "Audience", templates: "Templates", activity: "Activity", settings: "Settings", about: "About Mailflow" };
  $("#crumb-current").textContent = labels[name];
  if (name === "contacts") renderContacts();
  if (name === "templates") renderTemplates();
  if (name === "activity") renderHistory();
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error("This CSV has an unclosed quote.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) throw new Error("The CSV must include a header row and at least one contact.");
  const headers = rows[0].map((header) => header.toLowerCase().replace(/^\uFEFF/, ""));
  if (!headers.includes("email")) throw new Error("A CSV column named 'email' is required.");
  const index = (name) => headers.indexOf(name);
  const imported = rows.slice(1).map((values) => {
    const email = (values[index("email")] || "").trim().toLowerCase();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const optedInValue = (values[index("opted_in")] || "").trim().toLowerCase();
    const unsubscribedValue = (values[index("unsubscribed")] || "").trim().toLowerCase();
    return {
      email,
      name: index("name") >= 0 ? (values[index("name")] || "").trim() : "",
      optedIn: ["true", "yes", "1", "subscribed"].includes(optedInValue),
      unsubscribed: ["true", "yes", "1"].includes(unsubscribedValue),
      valid
    };
  }).filter((contact) => contact.email);
  if (!imported.length) throw new Error("No contact rows were found.");
  const byEmail = new Map(contacts.map((contact) => [contact.email, contact]));
  imported.forEach((contact) => {
    if (contact.valid) {
      const previous = byEmail.get(contact.email);
      byEmail.set(contact.email, {
        ...contact,
        unsubscribed: contact.unsubscribed || Boolean(previous?.unsubscribed)
      });
    }
  });
  contacts = [...byEmail.values()];
  store.set("contacts", contacts);
  renderAudience();
  toast(`Imported ${imported.length} contacts. Only opted-in contacts can be sent to.`, true);
}

function eligibleContacts() {
  return contacts.filter((contact) => contact.valid && contact.optedIn && !contact.unsubscribed);
}

function renderAudience() {
  const eligible = eligibleContacts();
  const invalid = contacts.filter((contact) => !contact.valid).length;
  $("#audience-title").textContent = contacts.length ? `${eligible.length} eligible recipient${eligible.length === 1 ? "" : "s"}` : "No audience selected";
  $("#audience-detail").textContent = contacts.length
    ? `${contacts.length - eligible.length} excluded · ${invalid} invalid address${invalid === 1 ? "" : "es"}`
    : "Import a list to see eligible recipients";
  $("#clear-audience").hidden = !contacts.length;
  $("#contact-count").textContent = contacts.length;
}

function renderContacts() {
  $("#contact-count").textContent = contacts.length;
  const target = $("#contact-rows");
  if (!contacts.length) {
    target.innerHTML = '<tr><td colspan="3" class="empty-row">Import a CSV from the campaign page to see contacts here.</td></tr>';
    return;
  }
  target.innerHTML = contacts.map((contact) => `<tr><td><strong>${escapeHtml(contact.name || contact.email)}</strong>${contact.name ? `<span class="contact-email">${escapeHtml(contact.email)}</span>` : ""}</td><td><span class="status-pill ${contact.optedIn ? "" : "off"}">${contact.optedIn ? "Opted in" : "Not opted in"}</span></td><td><span class="status-pill ${contact.unsubscribed || !contact.valid ? "off" : ""}">${!contact.valid ? "Invalid address" : contact.unsubscribed ? "Unsubscribed" : "Subscribed"}</span></td></tr>`).join("");
}

function renderTemplates() {
  const defaults = [
    { name: "A warm welcome", subject: "So glad you're here, {{name}}", body: "Hi {{name}},\n\nThanks for joining us. We're glad you're here and can't wait to share what's ahead.\n\nWarmly,\nYour name", icon: "✳" },
    { name: "A little update", subject: "A quick update from us", body: "Hi {{name}},\n\nHere's what's new this month...\n\nThanks for being part of our community,\nYour name", icon: "↗" },
    { name: "A thoughtful thank you", subject: "Thank you, {{name}}", body: "Hi {{name}},\n\nJust a quick note to say thank you. Your support means a lot to us.\n\nWith gratitude,\nYour name", icon: "♡" }
  ];
  const all = [...defaults, ...templates];
  $("#template-grid").innerHTML = all.map((template, index) => `<article class="card template-card"><div class="template-icon">${escapeHtml(template.icon || "▤")}</div><h3>${escapeHtml(template.name)}</h3><p>${escapeHtml(template.subject)}</p><div class="template-actions"><button data-use-template="${index}">Use template →</button>${index >= defaults.length ? `<button data-delete-template="${index - defaults.length}">Delete</button>` : ""}</div></article>`).join("");
  $$("[data-use-template]").forEach((button) => button.addEventListener("click", () => {
    const template = all[Number(button.dataset.useTemplate)];
    $("#subject").value = template.subject;
    $("#body").value = template.body;
    updatePreview();
    setPage("campaign");
    toast(`“${template.name}” added to your campaign.`, true);
  }));
  $$("[data-delete-template]").forEach((button) => button.addEventListener("click", () => {
    templates.splice(Number(button.dataset.deleteTemplate), 1);
    store.set("templates", templates);
    renderTemplates();
  }));
}

function renderHistory() {
  const target = $("#activity-rows");
  target.innerHTML = history.length ? history.map((item) => `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${escapeHtml(new Date(item.date).toLocaleString())}</td><td>${item.sent}</td><td>${item.failed}</td></tr>`).join("") : '<tr><td colspan="4" class="empty-row">No campaigns sent yet.</td></tr>';
}

function updatePreview() {
  const subject = $("#subject").value.trim();
  $("#preview-subject").textContent = subject || "Your subject line goes here";
  const body = $("#body").value || "Hi Alex,\n\nYour message will show up here as you write. Make it personal, helpful, and unmistakably you.\n\nThanks,\nYour name";
  $("#preview-body").textContent = body.replace(/\{\{\s*name\s*\}\}/gi, "Alex");
  $("#char-count").textContent = `${$("#body").value.length} characters`;
}

function openModal({ title, message, body, confirmText = "Continue", onConfirm, closeText = "Cancel" }) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>${body || ""}<div class="modal-actions"><button class="button button-quiet" id="modal-cancel">${escapeHtml(closeText)}</button><button class="button button-primary" id="modal-confirm">${escapeHtml(confirmText)}</button></div></section></div>`;
  root.querySelector(".modal-backdrop").addEventListener("click", (event) => { if (event.target.classList.contains("modal-backdrop")) root.innerHTML = ""; });
  $("#modal-cancel").addEventListener("click", () => { root.innerHTML = ""; });
  $("#modal-confirm").addEventListener("click", async () => {
    $("#modal-confirm").disabled = true;
    try { await onConfirm(); } catch (error) { $("#modal-confirm").disabled = false; toast(error.message); }
  });
}

function showProgressModal(total) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Sending thoughtfully.</h2><p>Each email is being sent individually with a short pause in between.</p><div class="progress-track"><span id="progress-fill"></span></div><div class="modal-progress-label" id="progress-label">Preparing your first email…</div><div class="modal-actions"><button class="button button-quiet" id="cancel-send">Cancel remaining</button></div></section></div>`;
  $("#cancel-send").addEventListener("click", async () => {
    $("#cancel-send").disabled = true;
    $("#cancel-send").textContent = "Stopping…";
    await window.mailflow.cancelCampaign();
  });
  return (progress) => {
    $("#progress-fill").style.width = `${Math.round(progress.current / total * 100)}%`;
    $("#progress-label").textContent = `${progress.current} of ${total} · ${progress.status === "sent" ? "Sent" : "Could not send"} to ${progress.email}`;
  };
}

async function sendCampaign() {
  const recipients = eligibleContacts();
  if (!$("#subject").value.trim()) return toast("Add a subject line before sending.");
  if (!$("#body").value.trim()) return toast("Write a message before sending.");
  if (!recipients.length) return toast("Import at least one opted-in, subscribed contact.");
  if (!$("#consent").checked) return toast("Confirm recipient consent before sending.");
  if ($('input[name="send-mode"]:checked').value === "draft") {
    saveDraft();
    return toast("Draft saved on this device.", true);
  }
  openModal({
    title: "Ready to send?",
    message: `This will send “${$("#subject").value.trim()}” individually to ${recipients.length} opted-in, subscribed contact${recipients.length === 1 ? "" : "s"}.`,
    body: `<div class="summary-box"><strong>From:</strong> ${escapeHtml($("#preview-from").textContent)}<br><strong>Subject:</strong> ${escapeHtml($("#subject").value.trim())}<br><strong>Delivery:</strong> One email at a time · minimum 1 second between messages</div><p>Make sure your message includes a working unsubscribe option and your organization’s required contact details.</p>`,
    confirmText: "Send campaign",
    onConfirm: async () => {
      $("#modal-root").innerHTML = "";
      let totalSent = 0, totalFailed = 0;
      const update = showProgressModal(recipients.length);
      const unsubscribe = window.mailflow.onProgress(update);
      try {
        const result = await window.mailflow.sendCampaign({
          name: $("#campaign-name").value.trim() || $("#subject").value.trim(),
          subject: $("#subject").value.trim(),
          text: $("#body").value,
          html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${escapeHtml($("#body").value).replace(/\{\{\s*name\s*\}\}/gi, "Alex")}</div>`,
          recipients: recipients.map(({ email, name, optedIn, unsubscribed }) => ({ email, name, optedIn, unsubscribed })),
          consentConfirmed: $("#consent").checked,
          delayMs: 1000
        });
        totalSent = result.results.filter((item) => item.status === "sent").length;
        totalFailed = result.results.filter((item) => item.status === "failed").length;
        history.unshift({ name: $("#campaign-name").value.trim() || $("#subject").value.trim(), date: new Date().toISOString(), sent: totalSent, failed: totalFailed });
        store.set("history", history);
        $("#modal-root").innerHTML = "";
        toast(result.cancelled ? `Stopped. ${totalSent} sent, ${totalFailed} failed.` : `Campaign complete: ${totalSent} sent, ${totalFailed} failed.`, !totalFailed);
      } catch (error) {
        $("#modal-root").innerHTML = "";
        toast(error.message || "The campaign could not be sent.");
      } finally {
        unsubscribe();
      }
    }
  });
}

function saveDraft() {
  store.set("draft", { name: $("#campaign-name").value, subject: $("#subject").value, body: $("#body").value });
  $("#draft-status").textContent = `Saved locally · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function readCsvFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try { parseCsv(String(reader.result)); } catch (error) { toast(error.message); }
    activeCsvInput.value = "";
  };
  reader.onerror = () => toast("Could not read that CSV file.");
  reader.readAsText(file);
}

$$(".nav-item[data-page]").forEach((item) => item.addEventListener("click", () => setPage(item.dataset.page)));
$("#open-settings").addEventListener("click", () => setPage("settings"));
$("[data-about-settings]").addEventListener("click", () => setPage("settings"));
$("#browse-csv").addEventListener("click", () => activeCsvInput.click());
$("#contacts-import").addEventListener("click", () => { setPage("campaign"); activeCsvInput.click(); });
activeCsvInput.addEventListener("change", () => readCsvFile(activeCsvInput.files[0]));
$("#drop-zone").addEventListener("dragover", (event) => { event.preventDefault(); $("#drop-zone").classList.add("dragging"); });
$("#drop-zone").addEventListener("dragleave", () => $("#drop-zone").classList.remove("dragging"));
$("#drop-zone").addEventListener("drop", (event) => { event.preventDefault(); $("#drop-zone").classList.remove("dragging"); readCsvFile(event.dataTransfer.files[0]); });
$("#clear-audience").addEventListener("click", () => {
  contacts = [];
  store.set("contacts", contacts);
  $("#consent").checked = false;
  renderAudience();
  toast("Audience cleared.");
});
$("#subject").addEventListener("input", updatePreview);
$("#body").addEventListener("input", updatePreview);
$("#smtp-name").addEventListener("input", () => { $("#preview-from").textContent = $("#smtp-name").value || "Your name"; });
$$(".inline-token").forEach((button) => button.addEventListener("click", () => {
  const field = $("#body");
  const start = field.selectionStart;
  field.setRangeText(button.dataset.token, start, field.selectionEnd, "end");
  field.focus();
  updatePreview();
}));
$$(".radio-option").forEach((option) => option.addEventListener("click", () => {
  $$(".radio-option").forEach((item) => item.classList.remove("selected"));
  option.classList.add("selected");
  option.querySelector("input").checked = true;
}));
$("#send-button").addEventListener("click", sendCampaign);
$("#save-draft").addEventListener("click", () => { saveDraft(); toast("Draft saved on this device.", true); });
$("#new-template").addEventListener("click", () => {
  openModal({
    title: "Save a template",
    message: "Give this reusable email a name. The current subject and message will be saved.",
    body: '<label class="field-label" for="template-name">TEMPLATE NAME</label><input id="template-name" class="input" placeholder="e.g. Monthly newsletter" />',
    confirmText: "Save template",
    onConfirm: async () => {
      const name = $("#template-name").value.trim();
      if (!name) throw new Error("Add a name for your template.");
      templates.push({ name, subject: $("#subject").value, body: $("#body").value, icon: "▤" });
      store.set("templates", templates);
      $("#modal-root").innerHTML = "";
      renderTemplates();
      toast("Template saved.", true);
    }
  });
});

async function loadSettings() {
  try {
    const settings = await window.mailflow.getSettings();
    $("#smtp-host").value = settings.host;
    $("#smtp-port").value = settings.port;
    $("#smtp-user").value = settings.username;
    $("#smtp-name").value = settings.fromName;
    $("#smtp-address").value = settings.postalAddress;
    $("#smtp-secure").checked = settings.secure;
    if (settings.hasPassword) $("#smtp-password").placeholder = "Saved securely · enter to replace";
    if (settings.hasPassword) {
      $("#smtp-status").textContent = settings.username;
      $("#smtp-status").parentElement.classList.add("connected");
    }
  } catch (error) { toast(error.message); }
}

$("#save-smtp").addEventListener("click", async () => {
  const message = $("#settings-message");
  message.className = "settings-message";
  message.textContent = "";
  try {
    const settings = await window.mailflow.saveSettings({
      host: $("#smtp-host").value,
      port: $("#smtp-port").value,
      username: $("#smtp-user").value,
      fromName: $("#smtp-name").value,
      fromEmail: $("#smtp-user").value,
      postalAddress: $("#smtp-address").value,
      password: $("#smtp-password").value,
      secure: $("#smtp-secure").checked
    });
    $("#smtp-password").value = "";
    $("#smtp-password").placeholder = settings.hasPassword ? "Saved securely · enter to replace" : "Enter SMTP password";
    $("#smtp-status").textContent = settings.username;
    $("#smtp-status").parentElement.classList.add("connected");
    message.textContent = "Settings saved securely on this device.";
  } catch (error) {
    message.textContent = error.message;
    message.classList.add("error");
  }
});

$("#test-smtp").addEventListener("click", async () => {
  const message = $("#settings-message");
  message.className = "settings-message";
  message.textContent = "Testing SMTP connection…";
  try {
    await window.mailflow.testConnection();
    message.textContent = "Connection verified. You’re ready to send.";
  } catch (error) {
    message.textContent = error.message;
    message.classList.add("error");
  }
});

const draft = store.get("draft", null);
if (draft) {
  $("#campaign-name").value = draft.name || "";
  $("#subject").value = draft.subject || "";
  $("#body").value = draft.body || "";
}
renderAudience();
updatePreview();
loadSettings();
