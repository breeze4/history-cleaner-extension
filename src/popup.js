const enabledEl = document.getElementById("enabled");
const cleanNowEl = document.getElementById("cleanNow");
const manageEl = document.getElementById("manage");
const statusEl = document.getElementById("status");
const countEl = document.getElementById("count");

function flash(msg) {
  statusEl.textContent = msg;
  setTimeout(() => {
    if (statusEl.textContent === msg) statusEl.textContent = "";
  }, 2500);
}

async function refreshCount() {
  const { cleanedCount = 0 } = await chrome.storage.local.get("cleanedCount");
  countEl.textContent = `${cleanedCount} entr${
    cleanedCount === 1 ? "y" : "ies"
  } removed so far`;
}

enabledEl.addEventListener("change", async () => {
  await chrome.storage.sync.set({ enabled: enabledEl.checked });
  flash(enabledEl.checked ? "Cleaning on." : "Cleaning paused.");
});

cleanNowEl.addEventListener("click", () => {
  cleanNowEl.disabled = true;
  statusEl.textContent = "Cleaning…";
  chrome.runtime.sendMessage({ type: "sweep" }, (resp) => {
    void chrome.runtime.lastError; // consume dropped-channel error, if any
    cleanNowEl.disabled = false;
    if (resp && resp.ok) {
      flash(`Removed ${resp.removed}.`);
      refreshCount();
    } else {
      flash("Something went wrong.");
    }
  });
});

manageEl.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

async function init() {
  const { enabled = true } = await chrome.storage.sync.get("enabled");
  enabledEl.checked = enabled;
  refreshCount();
}

init();
