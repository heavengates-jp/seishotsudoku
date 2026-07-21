import {
  buildPastReadings,
  filterPastReadings,
  formatJapaneseDate,
  getAnnouncementForDate,
  getReadingForDate,
  passageLabels,
  resolveDisplayDate,
} from "./app-core.js?v=26";

const config = window.__CONFIG__ ?? {};
const API_BASE = String(config.WORKER_ORIGIN ?? "").replace(/\/+$/, "") || location.origin;
const PUSH_API_BASE = String(config.PUSH_WORKER_ORIGIN ?? "").replace(/\/+$/, "");
const VAPID_PUBLIC_KEY = config.VAPID_PUBLIC_KEY ?? "";
const ENABLE_REMOTE_API = config.ENABLE_REMOTE_API === true;
const ENABLE_PUSH = config.ENABLE_PUSH === true && Boolean(PUSH_API_BASE) && Boolean(VAPID_PUBLIC_KEY);
const displayDate = resolveDisplayDate(location.search);
const readKey = `read:${displayDate.ymd}`;
const likeKey = `like:${displayDate.ymd}`;

const elements = {
  date: document.querySelector("#todayDate"),
  greeting: document.querySelector("#greeting"),
  title: document.querySelector("#todayTitle"),
  passage: document.querySelector("#todayPassage"),
  links: document.querySelector("#todayLinks"),
  announcement: document.querySelector("#todayAnnouncement"),
  announcementText: document.querySelector("#announcementText"),
  sourceStatus: document.querySelector("#sourceStatus"),
  readButton: document.querySelector("#btnTodayRead"),
  likeButton: document.querySelector("#btnLike"),
  likeCount: document.querySelector("#todayLikeCount"),
  installButton: document.querySelector("#btnInstall"),
  installHint: document.querySelector("#installHint"),
  pushButton: document.querySelector("#btnPush"),
  pushSettings: document.querySelector("#pushSettings"),
  pushName: document.querySelector("#pushName"),
  pushStatus: document.querySelector("#pushStatus"),
  commentStatus: document.querySelector("#commentStatus"),
  filterUnreadButton: document.querySelector("#btnFilterUnread"),
  filterAllButton: document.querySelector("#btnFilterAll"),
  historyStatus: document.querySelector("#historyStatus"),
  historyList: document.querySelector("#historyList"),
};

let installPrompt = null;
let localLikeCount = 0;
let pastReadings = [];
let historyFilter = "unread";
const workerLikeCounts = new Map();

document.addEventListener("DOMContentLoaded", init);

async function init() {
  renderShell();
  bindControls();
  updateLocalButtons();
  updateInstallUi();
  void refreshPushUi();
  registerServiceWorker().catch(() => {});

  try {
    const [planDocument, announcementsDocument] = await Promise.all([
      fetchStaticJson("./data/readings-plan.json"),
      fetchStaticJson("./data/announcements-2026.json"),
    ]);
    const reading = getReadingForDate(planDocument.plan, displayDate);
    if (!reading) throw new Error("この日付の読書箇所が見つかりません。");
    const announcement = getAnnouncementForDate(announcementsDocument.announcements, displayDate);
    renderVerifiedReading(reading, announcement);
    pastReadings = buildPastReadings(planDocument.plan, displayDate);
    renderHistory();
    if (ENABLE_REMOTE_API) void loadWorkerInBackground();
  } catch (error) {
    showStaticDataError(error);
    elements.historyStatus.textContent = `${error.message} 過去の読書計画を表示できませんでした。`;
    elements.historyStatus.dataset.state = "error";
  }
}

function renderShell() {
  elements.date.textContent = formatJapaneseDate(displayDate);
  elements.greeting.textContent = greetingForJapanTime();
  elements.title.textContent = "本日の聖書箇所";
  elements.passage.textContent = "読書計画を読み込んでいます…";
}

function renderVerifiedReading(reading, announcement) {
  elements.passage.textContent = reading.passage;
  elements.links.replaceChildren();
  const labels = passageLabels(reading.passage, reading.links.length);
  reading.links.forEach((link, index) => {
    const group = document.createElement("section");
    group.className = "reading-link-group";

    const heading = document.createElement("h3");
    heading.textContent = labels[index];

    const actions = document.createElement("div");
    actions.className = "reading-actions";
    actions.append(
      createExternalLink(link.bibleUrl, "聖書を読む", "bible-link"),
      createExternalLink(link.prsUrl, "聴くドラマ聖書", "prs-link"),
    );
    group.append(heading, actions);
    elements.links.append(group);
  });

  if (announcement) {
    elements.announcement.hidden = false;
    elements.announcementText.textContent = announcement.text;
  } else {
    elements.announcement.hidden = true;
    elements.announcementText.textContent = "";
  }
  elements.sourceStatus.textContent = "年間読書計画から表示しています。";
  elements.sourceStatus.dataset.state = "ready";
}

function createExternalLink(href, label, className) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.className = `reading-button ${className}`;
  anchor.textContent = label;
  return anchor;
}

async function fetchStaticJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`${url} の読込に失敗しました（${response.status}）。`);
  return response.json();
}

async function loadWorkerInBackground() {
  const results = await Promise.allSettled([
    fetchWorkerJson("/today"),
    fetchWorkerJson("/days?limit=365"),
  ]);
  const todayResult = results[0];
  if (todayResult.status === "fulfilled") {
    const workerDate = normalizeDate(todayResult.value?.date);
    if (workerDate === displayDate.ymd && Number.isFinite(Number(todayResult.value?.likeCount))) {
      localLikeCount = Number(todayResult.value.likeCount);
      renderLikeCount();
    }
  }
  const daysResult = results[1];
  if (daysResult.status === "fulfilled") {
    const days = Array.isArray(daysResult.value) ? daysResult.value : daysResult.value?.days;
    for (const day of days ?? []) {
      const ymd = normalizeDate(day?.ymd ?? day?.date);
      const count = Number(day?.likeCount);
      if (ymd && Number.isFinite(count)) workerLikeCounts.set(ymd, count);
    }
    renderHistory();
  }
  // Workerの聖書箇所・URLは検証済み静的データを上書きしない。
}

async function fetchWorkerJson(path) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(2_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

function bindControls() {
  elements.readButton.addEventListener("click", () => {
    setStoredBoolean(readKey, !getStoredBoolean(readKey));
    updateLocalButtons();
  });
  elements.likeButton.addEventListener("click", () => {
    const liked = !getStoredBoolean(likeKey);
    setStoredBoolean(likeKey, liked);
    updateLocalButtons();
    void syncLikeInBackground(displayDate.ymd, liked);
  });
  elements.pushButton.addEventListener("click", togglePush);
  elements.installButton.addEventListener("click", promptInstall);
  elements.filterUnreadButton.addEventListener("click", () => setHistoryFilter("unread"));
  elements.filterAllButton.addEventListener("click", () => setHistoryFilter("all"));
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    updateInstallUi();
  });
  window.addEventListener("appinstalled", updateInstallUi);
}

function setHistoryFilter(mode) {
  historyFilter = mode;
  elements.filterUnreadButton.setAttribute("aria-pressed", String(mode === "unread"));
  elements.filterAllButton.setAttribute("aria-pressed", String(mode === "all"));
  renderHistory();
}

function renderHistory() {
  const visible = filterPastReadings(pastReadings, historyFilter, (ymd) => getStoredBoolean(`read:${ymd}`));
  elements.historyList.replaceChildren(...visible.map(createHistoryItem));
  elements.historyStatus.textContent = visible.length
    ? `${historyFilter === "unread" ? "未読" : "すべて"} ${visible.length}件を表示しています。`
    : historyFilter === "unread" ? "未読の聖書箇所はありません。" : "過去の聖書箇所はありません。";
  elements.historyStatus.dataset.state = "ready";
}

function createHistoryItem(reading) {
  const item = document.createElement("li");
  item.className = "history-item";

  const date = document.createElement("p");
  date.className = "history-item-date";
  date.textContent = `${reading.ymd}（${reading.weekday}）`;
  const passage = document.createElement("p");
  passage.className = "history-item-passage";
  passage.textContent = reading.passage;

  const links = document.createElement("div");
  links.className = "history-links";
  const labels = passageLabels(reading.passage, reading.links.length);
  reading.links.forEach((link, index) => {
    const group = document.createElement("section");
    group.className = "history-link-group";
    const label = document.createElement("h3");
    label.textContent = labels[index];
    const actions = document.createElement("div");
    actions.className = "reading-actions";
    actions.append(
      createExternalLink(link.bibleUrl, "聖書を読む", "bible-link"),
      createExternalLink(link.prsUrl, "聴くドラマ聖書", "prs-link"),
    );
    group.append(label, actions);
    links.append(group);
  });

  const controls = document.createElement("div");
  controls.className = "history-controls";
  const readButton = document.createElement("button");
  readButton.type = "button";
  readButton.className = "state-button";
  const read = getStoredBoolean(`read:${reading.ymd}`);
  readButton.textContent = read ? "✓ 既読" : "未読";
  readButton.setAttribute("aria-pressed", String(read));
  readButton.addEventListener("click", () => {
    setStoredBoolean(`read:${reading.ymd}`, !getStoredBoolean(`read:${reading.ymd}`));
    renderHistory();
  });

  const likeButton = document.createElement("button");
  likeButton.type = "button";
  likeButton.className = "state-button";
  const liked = getStoredBoolean(`like:${reading.ymd}`);
  const count = workerLikeCounts.get(reading.ymd);
  likeButton.textContent = `${liked ? "♥ いいね済み" : "♡ いいね"}${Number.isFinite(count) ? `（${count}）` : ""}`;
  likeButton.setAttribute("aria-pressed", String(liked));
  likeButton.addEventListener("click", () => {
    const next = !getStoredBoolean(`like:${reading.ymd}`);
    setStoredBoolean(`like:${reading.ymd}`, next);
    renderHistory();
    void syncLikeInBackground(reading.ymd, next);
  });
  controls.append(readButton, likeButton);
  item.append(date, passage, links, controls);
  return item;
}

function updateLocalButtons() {
  const isRead = getStoredBoolean(readKey);
  const isLiked = getStoredBoolean(likeKey);
  elements.readButton.textContent = isRead ? "✓ 読みました" : "読んだ";
  elements.readButton.setAttribute("aria-pressed", String(isRead));
  elements.likeButton.textContent = isLiked ? "♥ いいね済み" : "♡ いいね";
  elements.likeButton.setAttribute("aria-pressed", String(isLiked));
  renderLikeCount();
}

function renderLikeCount() {
  elements.likeCount.textContent = ENABLE_REMOTE_API ? `共有いいね ${localLikeCount}件` : "いいねはこの端末に保存されます";
}

async function syncLikeInBackground(ymd, liked) {
  if (!ENABLE_REMOTE_API) return;
  try {
    const response = await fetch(`${API_BASE}/like`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: ymd, delta: liked ? 1 : -1 }),
    });
    if (!response.ok) return;
    const result = await response.json();
    if (Number.isFinite(Number(result.likeCount))) {
      if (ymd === displayDate.ymd) {
        localLikeCount = Number(result.likeCount);
        renderLikeCount();
      } else {
        workerLikeCounts.set(ymd, Number(result.likeCount));
        renderHistory();
      }
    }
  } catch {
    // ローカル状態は保持し、Worker障害で表示を巻き戻さない。
  }
}

function getStoredBoolean(key) {
  return localStorage.getItem(key) === "1";
}

function setStoredBoolean(key, value) {
  localStorage.setItem(key, value ? "1" : "0");
}

function showStaticDataError(error) {
  elements.passage.textContent = "読書計画を表示できませんでした。";
  elements.sourceStatus.textContent = `${error.message} 再読み込みしてください。`;
  elements.sourceStatus.dataset.state = "error";
}

function greetingForJapanTime() {
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(new Date()));
  if (hour < 11) return "おはようございます。今日もみことばを開きましょう。";
  if (hour < 17) return "こんにちは。今日のみことばを確認しましょう。";
  return "こんばんは。今日のみことばを振り返りましょう。";
}

function normalizeDate(value) {
  const match = String(value ?? "").match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/);
  if (!match) return "";
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function isIOS() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function updateInstallUi() {
  if (!ENABLE_PUSH) {
    elements.pushButton.disabled = true;
    elements.pushSettings.hidden = true;
    elements.pushStatus.textContent = "再構築版Push基盤の接続設定後に利用できます（準備中）。";
    elements.commentStatus.hidden = false;
    elements.commentStatus.textContent = "共有コメントは準備中です。";
  }
  if (isStandalone()) {
    elements.installButton.hidden = true;
    elements.installHint.textContent = "ホーム画面アプリとして起動しています。";
    return;
  }
  const ios = isIOS();
  elements.installButton.hidden = ios;
  elements.installHint.textContent = ios
    ? "iPhone／iPadではSafariで開き、共有メニューから「ホーム画面に追加」を選んでください。通知はホーム画面から起動後に設定できます。"
    : installPrompt ? "この端末へアプリをインストールできます。" : "ブラウザのメニューからアプリをインストールできます。";
}

async function promptInstall() {
  if (!installPrompt) {
    window.location.href = "./install.html";
    return;
  }
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  updateInstallUi();
}

async function refreshPushUi() {
  if (!ENABLE_PUSH) {
    return;
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    elements.pushButton.disabled = true;
    elements.pushSettings.hidden = true;
    elements.pushStatus.textContent = "この環境は通知に対応していません。";
    return;
  }
  elements.pushButton.disabled = false;
  if (Notification.permission === "denied") {
    elements.pushButton.disabled = true;
    elements.pushStatus.textContent = "通知が拒否されています。再許可はブラウザのサイト設定から行ってください。";
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  elements.pushButton.textContent = subscription ? "通知をOFFにする" : "通知を受け取る";
  elements.pushStatus.textContent = subscription ? "通知はONです。" : "通知はOFFです。ボタンを押した時だけ許可を確認します。";
}

async function togglePush() {
  if (!ENABLE_PUSH) return;
  if (Notification.permission === "denied") {
    await refreshPushUi();
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      await fetch(`${PUSH_API_BASE}/unsubscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: existing.endpoint }),
      });
      await existing.unsubscribe();
      await refreshPushUi();
      return;
    }
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      await refreshPushUi();
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    const response = await fetch(`${PUSH_API_BASE}/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...subscription.toJSON(), name: elements.pushName.value.trim() || undefined }),
    });
    if (!response.ok) {
      await subscription.unsubscribe();
      throw new Error(`API ${response.status}`);
    }
    await refreshPushUi();
  } catch (error) {
    elements.pushStatus.textContent = `通知設定に失敗しました: ${error.message}`;
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register("./sw.js", { type: "module" });
}

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const bytes = atob(base64);
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}
