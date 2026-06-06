// History Cleaner — service worker
// Deletes browsing history for a configurable list of domains, both in
// real time (as visits happen) and via periodic + on-demand sweeps.

const DEFAULT_DOMAINS = ["instagram.com", "twitter.com", "x.com", "reddit.com"];
const SWEEP_ALARM = "history-cleaner-sweep";
const SWEEP_PERIOD_MINUTES = 30;

async function getSettings() {
  const { enabled = true, domains = DEFAULT_DOMAINS } =
    await chrome.storage.sync.get(["enabled", "domains"]);
  return { enabled, domains };
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

// A domain entry matches its exact host and every subdomain of it.
// e.g. "reddit.com" matches reddit.com, www.reddit.com, old.reddit.com, ...
function hostMatches(hostname, domains) {
  if (!hostname) return false;
  return domains.some((d) => hostname === d || hostname.endsWith("." + d));
}

async function bumpCount(n) {
  if (!n) return;
  const { cleanedCount = 0 } = await chrome.storage.local.get("cleanedCount");
  await chrome.storage.local.set({ cleanedCount: cleanedCount + n });
}

// Real-time deletion: nuke a matching visit the moment it lands in history.
chrome.history.onVisited.addListener(async (item) => {
  if (!item || !item.url) return;
  const { enabled, domains } = await getSettings();
  if (!enabled) return;
  if (hostMatches(hostnameOf(item.url), domains)) {
    await chrome.history.deleteUrl({ url: item.url });
    await bumpCount(1);
  }
});

// Scan all history and delete anything matching the given domain list.
async function sweepMatching(domains) {
  if (!domains || domains.length === 0) return 0;
  const results = await chrome.history.search({
    text: "",
    startTime: 0,
    maxResults: 1000000,
  });
  // Collect the matching URLs first (deduped), then delete them in parallel
  // batches. Sequential awaited deletes crawl on a large history; batching
  // turns a minutes-long sweep into a quick one.
  const seen = new Set();
  const urls = [];
  for (const r of results) {
    if (r.url && !seen.has(r.url) && hostMatches(hostnameOf(r.url), domains)) {
      seen.add(r.url);
      urls.push(r.url);
    }
  }

  let count = 0;
  const BATCH = 200;
  for (let i = 0; i < urls.length; i += BATCH) {
    const batch = urls.slice(i, i + BATCH);
    // allSettled so one bad URL can't abort the whole sweep.
    const outcomes = await Promise.allSettled(
      batch.map((url) => chrome.history.deleteUrl({ url }))
    );
    count += outcomes.filter((o) => o.status === "fulfilled").length;
  }

  await bumpCount(count);
  return count;
}

// Full sweep across the whole blocklist. Used on install/startup, on a timer,
// and via the "Clean now" buttons. Respects the master enable toggle.
async function sweep() {
  const { enabled, domains } = await getSettings();
  if (!enabled) return 0;
  return sweepMatching(domains);
}

function ensureAlarm() {
  chrome.alarms.create(SWEEP_ALARM, { periodInMinutes: SWEEP_PERIOD_MINUTES });
}

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await chrome.storage.sync.get(["enabled", "domains"]);
  const seed = {};
  if (cur.domains === undefined) seed.domains = DEFAULT_DOMAINS;
  if (cur.enabled === undefined) seed.enabled = true;
  if (Object.keys(seed).length) await chrome.storage.sync.set(seed);
  ensureAlarm();
  sweep();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  sweep();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SWEEP_ALARM) sweep();
});

// The popup and options page ask for immediate sweeps. Every path resolves
// with a response — success or failure — so the caller's button never hangs.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "sweep") {
    // Whole-list clean, triggered by a button — run it regardless of the
    // master toggle so the user always gets the action they asked for.
    getSettings()
      .then(({ domains }) => sweepMatching(domains))
      .then((removed) => sendResponse({ ok: true, removed }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true; // keep the channel open for the async response
  }
  if (msg.type === "sweepDomain" && msg.domain) {
    sweepMatching([msg.domain])
      .then((removed) => sendResponse({ ok: true, removed }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
