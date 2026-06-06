// Options page logic for History Cleaner.
// Paste-any-URL entry with a live preview, plus a table of domains with
// per-row actions — modeled on the sibling site-blocker extension.

const DEFAULT_DOMAINS = ["instagram.com", "twitter.com", "x.com", "reddit.com"];

const urlInput = document.getElementById("urlInput");
const urlPreview = document.getElementById("urlPreview");
const siteForm = document.getElementById("siteForm");
const domainListBody = document.getElementById("domainListBody");
const enabledGroup = document.getElementById("enabledGroup");
const cleanAllButton = document.getElementById("cleanAllButton");
const resetCounterButton = document.getElementById("resetCounterButton");
const counterEl = document.getElementById("counter");

// --- storage helpers -------------------------------------------------------

async function getDomains() {
  const { domains = DEFAULT_DOMAINS } = await chrome.storage.sync.get("domains");
  return domains;
}

async function setDomains(domains) {
  await chrome.storage.sync.set({ domains });
}

async function getEnabled() {
  const { enabled = true } = await chrome.storage.sync.get("enabled");
  return enabled;
}

async function getCount() {
  const { cleanedCount = 0 } = await chrome.storage.local.get("cleanedCount");
  return cleanedCount;
}

// --- parsing & validation --------------------------------------------------

// Reduce any pasted URL or domain to a bare root host. Strips scheme, path,
// query, port, and a leading "www." so a single entry covers the site and all
// of its subdomains.
function normalizeDomain(input) {
  let s = (input || "").trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^[a-z]+:\/\//, "");
  s = s.split("/")[0];
  s = s.split("?")[0];
  s = s.split("#")[0];
  s = s.split(":")[0];
  s = s.replace(/^www\./, "");
  return s;
}

function validateDomain(hostname) {
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) {
    return { valid: false, error: "IP addresses aren't supported. Use a domain name." };
  }
  if (hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".localhost")) {
    return { valid: false, error: "Local domains can't be cleaned." };
  }
  const domainRegex =
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  if (!domainRegex.test(hostname)) {
    return { valid: false, error: "Invalid domain. Try: example.com" };
  }
  return { valid: true };
}

function parseInput(input) {
  if (!input || !input.trim()) {
    return { success: false, error: "Please enter a URL or domain name." };
  }
  if (input.includes(" ")) {
    return { success: false, error: "URLs can't contain spaces. Check your input." };
  }
  const sanitized = input.replace(/[<>"']/g, "");
  const domain = normalizeDomain(sanitized);
  const validation = validateDomain(domain);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }
  return { success: true, domain };
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// --- live preview ----------------------------------------------------------

async function updatePreview() {
  const input = urlInput.value;
  if (!input.trim()) {
    urlPreview.innerHTML =
      '<span class="preview-placeholder">Enter a URL or domain to see what will be cleaned</span>';
    return;
  }
  const result = parseInput(input);
  if (!result.success) {
    urlPreview.innerHTML = `<span class="preview-error">${escapeHtml(result.error)}</span>`;
    return;
  }
  const domains = await getDomains();
  if (domains.includes(result.domain)) {
    urlPreview.innerHTML = `<span class="preview-warning">${escapeHtml(
      result.domain
    )} is already in your list</span>`;
  } else {
    urlPreview.innerHTML = `<span class="preview-success">Will clean: <strong>${escapeHtml(
      result.domain
    )}</strong> and all its subdomains</span>`;
  }
}

urlInput.addEventListener("input", updatePreview);

// --- add a site ------------------------------------------------------------

siteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = parseInput(urlInput.value);
  if (!result.success) {
    alert(result.error);
    return;
  }
  const domains = await getDomains();
  if (domains.includes(result.domain)) {
    alert(`${result.domain} is already in your list.`);
    return;
  }
  await setDomains([...domains, result.domain].sort());
  urlInput.value = "";
  await updatePreview();
  await renderDomainList();
});

// --- render table ----------------------------------------------------------

async function renderDomainList() {
  const domains = await getDomains();
  domainListBody.innerHTML = "";

  if (domains.length === 0) {
    const row = document.createElement("tr");
    row.className = "empty-row";
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.textContent = "No domains yet — add one above.";
    row.appendChild(cell);
    domainListBody.appendChild(row);
    return;
  }

  for (const domain of [...domains].sort()) {
    const row = document.createElement("tr");

    const domainCell = document.createElement("td");
    domainCell.textContent = domain;

    const coverageCell = document.createElement("td");
    coverageCell.className = "coverage";
    coverageCell.textContent = `${domain} + all subdomains`;

    const actionsCell = document.createElement("td");
    actionsCell.className = "actions-cell";
    const actionsButtons = document.createElement("div");
    actionsButtons.className = "actions-buttons";

    const cleanButton = document.createElement("button");
    cleanButton.className = "clean-button";
    cleanButton.dataset.domain = domain;
    cleanButton.textContent = "Clean now";

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-button";
    deleteButton.dataset.domain = domain;
    deleteButton.textContent = "Delete";

    actionsButtons.appendChild(cleanButton);
    actionsButtons.appendChild(deleteButton);
    actionsCell.appendChild(actionsButtons);

    row.appendChild(domainCell);
    row.appendChild(coverageCell);
    row.appendChild(actionsCell);
    domainListBody.appendChild(row);
  }
}

// Delegated row actions.
domainListBody.addEventListener("click", async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.classList.contains("delete-button")) {
    const domain = target.dataset.domain;
    const domains = await getDomains();
    await setDomains(domains.filter((d) => d !== domain));
    await renderDomainList();
    return;
  }

  if (target.classList.contains("clean-button")) {
    const domain = target.dataset.domain;
    const original = target.textContent;
    target.disabled = true;
    target.textContent = "Cleaning…";
    chrome.runtime.sendMessage({ type: "sweepDomain", domain }, async (resp) => {
      void chrome.runtime.lastError; // consume dropped-channel error, if any
      target.disabled = false;
      target.textContent = resp && resp.ok ? `Removed ${resp.removed}` : original;
      await refreshCounter();
      setTimeout(() => {
        target.textContent = original;
      }, 1800);
    });
  }
});

// --- global actions --------------------------------------------------------

enabledGroup.addEventListener("change", async () => {
  const on = document.getElementById("enabledOn").checked;
  await chrome.storage.sync.set({ enabled: on });
});

cleanAllButton.addEventListener("click", () => {
  cleanAllButton.disabled = true;
  const original = cleanAllButton.textContent;
  cleanAllButton.textContent = "Cleaning…";
  chrome.runtime.sendMessage({ type: "sweep" }, async (resp) => {
    void chrome.runtime.lastError; // consume dropped-channel error, if any
    cleanAllButton.disabled = false;
    cleanAllButton.textContent = resp && resp.ok ? `Removed ${resp.removed}` : original;
    await refreshCounter();
    setTimeout(() => {
      cleanAllButton.textContent = original;
    }, 1800);
  });
});

resetCounterButton.addEventListener("click", async () => {
  await chrome.storage.local.set({ cleanedCount: 0 });
  await refreshCounter();
});

async function refreshCounter() {
  const count = await getCount();
  counterEl.textContent = `${count} entr${count === 1 ? "y" : "ies"} removed so far`;
}

// --- init ------------------------------------------------------------------

async function init() {
  const enabled = await getEnabled();
  document.getElementById("enabledOn").checked = enabled;
  document.getElementById("enabledOff").checked = !enabled;
  await updatePreview();
  await renderDomainList();
  await refreshCounter();
}

init();
