const { app, BrowserWindow, ipcMain, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const nodemailer = require("nodemailer");

let mainWindow;
let campaignCancelled = false;
let campaignRunning = false;

const settingsPath = () => path.join(app.getPath("userData"), "settings.json");

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function writeSettings(settings) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 });
}

function ensureSecureCredentialStorage() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Secure credential storage is unavailable on this device.");
  }
  if (process.platform === "linux") {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === "basic_text" || backend === "unknown") {
      throw new Error("Set up GNOME Keyring/Libsecret or KDE Wallet to securely store your SMTP password.");
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: "#f7f8fc",
    title: "Mailflow",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("settings:get", () => {
  const settings = readSettings();
  return {
    host: settings.host || "",
    port: settings.port || 587,
    secure: Boolean(settings.secure),
    username: settings.username || "",
    fromName: settings.fromName || "",
    fromEmail: settings.fromEmail || "",
    postalAddress: settings.postalAddress || "",
    hasPassword: Boolean(settings.password)
  };
});

ipcMain.handle("settings:save", (_event, input) => {
  if (!input || typeof input !== "object") throw new Error("Invalid SMTP settings.");
  const settings = readSettings();
  const host = String(input.host || "").trim();
  const username = String(input.username || "").trim();
  const fromEmail = String(input.fromEmail || "").trim();
  const postalAddress = String(input.postalAddress || "").trim();
  const port = Number(input.port);
  if (!host || !username || !fromEmail || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Enter a valid server, port, account, and sender address.");
  }
  if (fromEmail.toLowerCase() !== username.toLowerCase()) {
    throw new Error("The sender address must match the authenticated SMTP account.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    throw new Error("Enter a valid sender email address.");
  }
  if (!postalAddress) throw new Error("Add a postal address for the campaign footer.");
  settings.host = host;
  settings.port = port;
  settings.secure = Boolean(input.secure);
  settings.username = username;
  settings.fromName = String(input.fromName || "").trim();
  settings.fromEmail = fromEmail;
  settings.postalAddress = postalAddress;
  if (typeof input.password === "string" && input.password.length > 0) {
    ensureSecureCredentialStorage();
    settings.password = safeStorage.encryptString(input.password).toString("base64");
  }
  writeSettings(settings);
  return { ...input, password: undefined, hasPassword: Boolean(settings.password) };
});

ipcMain.handle("settings:test", async () => {
  const settings = readSettings();
  if (!settings.password) throw new Error("Save your SMTP password before testing the connection.");
  ensureSecureCredentialStorage();
  const password = safeStorage.decryptString(Buffer.from(settings.password, "base64"));
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: { user: settings.username, pass: password },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
  try {
    await transporter.verify();
    return { ok: true };
  } finally {
    transporter.close();
  }
});

ipcMain.handle("campaign:send", async (event, campaign) => {
  if (campaignRunning) throw new Error("A campaign is already running.");
  if (!campaign || !Array.isArray(campaign.recipients) || campaign.recipients.length === 0) {
    throw new Error("There are no eligible opted-in recipients to send to.");
  }
  if (!campaign.consentConfirmed) throw new Error("Confirm that every recipient opted in before sending.");
  if (campaign.recipients.length > 500) {
    throw new Error("Campaigns are limited to 500 recipients per send. Split the list into smaller, permission-based campaigns.");
  }
  if (!String(campaign.subject || "").trim() || !String(campaign.text || "").trim()) {
    throw new Error("A subject line and message are required.");
  }
  if (campaign.recipients.some((recipient) =>
    !recipient || recipient.optedIn !== true || recipient.unsubscribed === true ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(recipient.email || ""))
  )) {
    throw new Error("The recipient list contains an invalid, unsubscribed, or non-opted-in contact.");
  }
  const settings = readSettings();
  if (!settings.password || !settings.postalAddress) throw new Error("Configure your SMTP account and postal address first.");
  ensureSecureCredentialStorage();
  const password = safeStorage.decryptString(Buffer.from(settings.password, "base64"));
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: { user: settings.username, pass: password },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 30000
  });
  const waitMs = Math.max(1000, Math.min(Number(campaign.delayMs) || 1000, 60000));
  campaignRunning = true;
  campaignCancelled = false;
  const results = [];
  try {
    for (let index = 0; index < campaign.recipients.length; index += 1) {
      if (campaignCancelled) break;
      const recipient = campaign.recipients[index];
      const unsubscribeLink = `mailto:${settings.fromEmail}?subject=Unsubscribe&body=${encodeURIComponent(`Please unsubscribe ${recipient.email} from future emails.`)}`;
      const escapedAddress = settings.postalAddress.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
      const safeName = String(recipient.name || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
      const textBody = `${String(campaign.text).replace(/\{\{\s*name\s*\}\}/gi, recipient.name || "")}\n\n---\n${settings.postalAddress}\nTo unsubscribe, email ${settings.fromEmail} with the subject “Unsubscribe”: ${unsubscribeLink}`;
      const htmlBody = `${String(campaign.html || "").replace(/\{\{\s*name\s*\}\}/gi, safeName)}<hr><p style="font:12px Arial,sans-serif;color:#666">${escapedAddress}<br><a href="${unsubscribeLink}">Unsubscribe</a></p>`;
      try {
        await transporter.sendMail({
          from: { name: settings.fromName || settings.username, address: settings.fromEmail },
          to: recipient.email,
          replyTo: settings.fromEmail,
          subject: String(campaign.subject || "").replace(/\{\{\s*name\s*\}\}/gi, recipient.name || ""),
          text: textBody,
          html: htmlBody,
          headers: { "List-Unsubscribe": `<${unsubscribeLink}>` }
        });
        results.push({ email: recipient.email, status: "sent" });
      } catch (error) {
        results.push({ email: recipient.email, status: "failed", error: error.message });
      }
      if (!mainWindow.isDestroyed()) {
        event.sender.send("campaign:progress", {
          current: index + 1,
          total: campaign.recipients.length,
          email: recipient.email,
          status: results.at(-1).status
        });
      }
      if (index < campaign.recipients.length - 1 && !campaignCancelled) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
    return { results, cancelled: campaignCancelled };
  } finally {
    campaignRunning = false;
    transporter.close();
  }
});

ipcMain.handle("campaign:cancel", () => {
  if (campaignRunning) campaignCancelled = true;
  return { cancelled: campaignRunning };
});
