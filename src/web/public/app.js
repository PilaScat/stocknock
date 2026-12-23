const THEME_KEY = "stocknock-theme";
const DEVICE_KEY = "stocknock-device";
const SEARCH_WAIT_MS = 250;
const COPIED_MS = 2_000;
const TIP_GAP = 12;

const all = (selector, root = document) => [...root.querySelectorAll(selector)];

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || "system";
  } catch {
    return "system";
  }
}

function applyTheme(choice) {
  const isDark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", isDark);
  for (const button of all("[data-theme-choice]")) button.setAttribute("aria-pressed", String(button.dataset.themeChoice === choice));
}

function bindTheme() {
  let current = readTheme();
  for (const button of all("[data-theme-choice]")) {
    button.addEventListener("click", () => {
      current = button.dataset.themeChoice;
      try {
        localStorage.setItem(THEME_KEY, current);
      } finally {
        applyTheme(current);
      }
    });
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(current));
  applyTheme(current);
}

function bindConfirm() {
  const boxes = all("details:has([data-close])");
  for (const box of boxes) {
    box.querySelector("[data-close]").addEventListener("click", () => {
      box.open = false;
      box.querySelector("summary").focus();
    });
  }
  document.addEventListener("click", ({ target }) => {
    for (const box of boxes) if (box.open && !box.contains(target)) box.open = false;
  });
  document.addEventListener("keydown", ({ key }) => {
    if (key === "Escape") for (const box of boxes) box.open = false;
  });
}

function bindBusy() {
  document.addEventListener("submit", ({ submitter, defaultPrevented }) => {
    if (submitter && !defaultPrevented) submitter.dataset.busy = "true";
  });
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) for (const button of all("[data-busy]")) delete button.dataset.busy;
  });
}

function fieldProblem({ type, validity, min, max }) {
  const { fieldMissing, fieldRange, fieldWhole } = document.body.dataset;
  if (type !== "time" && (validity.badInput || validity.stepMismatch)) return fieldWhole;
  if (validity.valueMissing || validity.badInput) return fieldMissing;
  if (validity.rangeUnderflow || validity.rangeOverflow) return fieldRange.replace("{min}", min).replace("{max}", max);
  return "";
}

function bindFieldProblems() {
  const inCapture = true;
  document.addEventListener(
    "invalid",
    ({ target }) => {
      target.setCustomValidity("");
      target.setCustomValidity(fieldProblem(target));
    },
    inCapture,
  );
  document.addEventListener("input", ({ target }) => target.setCustomValidity?.(""), inCapture);
}

function bindStoreSelect() {
  const select = document.querySelector("[data-store-select]:not(:disabled)");
  if (!select) return;
  const show = () => {
    const countries = Number(select.selectedOptions[0].dataset.countries);
    for (const field of all("[data-needs-countries]")) field.hidden = countries < Number(field.dataset.needsCountries);
  };
  select.addEventListener("change", show);
  show();
}

function bindFile() {
  const input = document.querySelector("[data-file]");
  input?.addEventListener("change", () => {
    const [file] = input.files;
    if (file) input.parentElement.querySelector("[data-file-name]").textContent = file.name;
  });
}

async function fetchPart(url, selector, options = {}) {
  const response = await fetch(url, { headers: { accept: "text/html" }, ...options });
  const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
  const [part, target] = [parsed.querySelector(selector), document.querySelector(selector)];
  if (!part || !target) return location.reload();
  target.replaceWith(document.adoptNode(part));
}

function bindSearch() {
  const input = document.querySelector("[data-live-search]");
  if (!input) return;
  input.setSelectionRange(input.value.length, input.value.length);
  let timer = 0;
  let running = new AbortController();
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      running.abort();
      running = new AbortController();
      const url = `${input.form.getAttribute("action")}?${new URLSearchParams({ q: input.value })}`;
      try {
        await fetchPart(url, "#results", { signal: running.signal });
        history.replaceState(null, "", url);
      } catch (error) {
        if (error.name !== "AbortError") input.form.submit();
      }
    }, SEARCH_WAIT_MS);
  });
}

function bindShare() {
  const form = document.querySelector("[data-share-form]");
  if (!form) return;
  let latest = 0;
  const showShareButton = () => {
    for (const button of all("[data-share-text]", form)) button.hidden = typeof navigator.share !== "function";
  };
  const load = async () => {
    const turn = ++latest;
    form.dataset.busy = "true";
    try {
      const response = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { accept: "text/html" } });
      const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
      const part = parsed.querySelector("#shared");
      if (turn !== latest) return;
      if (!part) return location.reload();
      form.querySelector("#shared").replaceWith(document.adoptNode(part));
      showShareButton();
    } catch {
      form.submit();
    } finally {
      if (turn === latest) delete form.dataset.busy;
    }
  };
  form.addEventListener("change", ({ target }) => {
    if (target.name) void load();
  });
  if (form.querySelector("#shared").dataset.ready) showShareButton();
  else void load();
}

async function writeToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function copyText(field) {
  if (await writeToClipboard(field.value)) return;
  const area = document.createElement("textarea");
  area.value = field.value;
  area.className = "sr-only";
  document.body.append(area);
  area.select();
  const isDone = document.execCommand("copy");
  area.remove();
  if (!isDone) throw new Error("Copy refused");
}

function bindCopy() {
  document.addEventListener("click", async ({ target }) => {
    const button = target.closest("[data-copy], [data-share-text]");
    if (!button) return;
    const field = document.getElementById(button.dataset.copy ?? button.dataset.shareText);
    if (button.dataset.shareText) return navigator.share({ text: field.value }).catch(() => undefined);
    const label = button.querySelector("[data-label]");
    const idle = (button.dataset.idle ??= label.textContent);
    try {
      await copyText(field);
      label.textContent = button.dataset.done;
      setTimeout(() => (label.textContent = idle), COPIED_MS);
    } catch {
      if (field.type === "password") field.type = "text";
      field.focus();
      field.select();
    }
  });
}

const postJson = (url, body) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => {
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return response.json();
  });

function showProblem(control, text) {
  const problem = document.getElementById(control.dataset.problem);
  problem.textContent = text;
  problem.hidden = text === "";
}

async function tryAction(control, action) {
  showProblem(control, "");
  control.dataset.busy = "true";
  try {
    await action();
  } catch (error) {
    if (error.name !== "NotAllowedError") showProblem(control, control.dataset.failure);
  } finally {
    delete control.dataset.busy;
  }
}

function bindPasskeys() {
  const isSupported = window.isSecureContext && typeof window.PublicKeyCredential?.parseCreationOptionsFromJSON === "function";
  for (const area of all("[data-passkey-area]")) area.hidden = !isSupported;
  for (const line of all("[data-passkey-blocked]")) line.hidden = isSupported;
  if (!isSupported) return;

  const button = document.querySelector("[data-passkey-login]");
  button?.addEventListener("click", () =>
    tryAction(button, async () => {
      const options = await postJson("/login/passkey/options", {});
      const credential = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
      await postJson("/login/passkey", credential.toJSON());
      location.assign("/");
    }),
  );

  const form = document.querySelector("[data-passkey-form]");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void tryAction(form, async () => {
      const options = await postJson("/settings/passkeys/options", {});
      const credential = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) });
      await postJson("/settings/passkeys", { name: form.elements.name.value, response: credential.toJSON() });
      location.reload();
    });
  });
}

async function subscribe(applicationServerKey) {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey };
  try {
    return await pushManager.subscribe(options);
  } catch (error) {
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

const canReceiveAlerts = window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.pushManager.getSubscription();
}

async function renewDevice(endpoint, key) {
  if (Notification.permission !== "granted") return false;
  try {
    const current = await currentSubscription();
    if (current?.endpoint === endpoint) await current.unsubscribe();
    const subscription = await subscribe(key);
    await postJson("/settings/destinations/device/renew", { endpoint, subscription });
    localStorage.setItem(DEVICE_KEY, subscription.endpoint);
    return true;
  } catch {
    return false;
  }
}

async function repairDevice(endpoint, { state, key }) {
  const isRenewed = await renewDevice(endpoint, key);
  if (isRenewed && state === "gone") await fetchPart(location.href, "[data-delivery]");
  if (!isRenewed && state === "listening") document.querySelector("[data-device-lost]").hidden = false;
}

async function keepDevice() {
  const current = (await currentSubscription())?.endpoint;
  const endpoints = [current, localStorage.getItem(DEVICE_KEY)].filter(Boolean);
  for (const endpoint of endpoints) {
    const answer = await postJson("/settings/destinations/device/state", { endpoint });
    if (answer.state === "listening" && endpoint === current) return localStorage.setItem(DEVICE_KEY, endpoint);
    if (answer.state !== "unknown") return repairDevice(endpoint, answer);
  }
  localStorage.removeItem(DEVICE_KEY);
}

function bindKeepDevice() {
  if (!canReceiveAlerts || !document.querySelector("[data-delivery]")) return;
  navigator.locks.request(DEVICE_KEY, keepDevice).catch(() => undefined);
}

function bindDevice() {
  const form = document.querySelector("[data-device-form]");
  if (!form) return;
  form.hidden = !canReceiveAlerts;
  document.querySelector("[data-device-blocked]").hidden = canReceiveAlerts;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void tryAction(form, async () => {
      if ((await Notification.requestPermission()) !== "granted") return showProblem(form, form.dataset.denied);
      form.elements.subscription.value = JSON.stringify(await subscribe(form.dataset.key));
      form.elements.previous.value = localStorage.getItem(DEVICE_KEY) ?? "";
      form.submit();
    });
  });
}

function bindTips() {
  const tip = document.getElementById("tip");
  const hide = () => (tip.hidden = true);
  const show = (mark, x, y) => {
    tip.textContent = mark.dataset.tip;
    tip.hidden = false;
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.min(Math.max(x - width / 2, TIP_GAP), innerWidth - width - TIP_GAP);
    const top = y - height - TIP_GAP < 0 ? y + TIP_GAP * 2 : y - height - TIP_GAP;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  document.addEventListener("pointermove", ({ target, clientX, clientY }) => {
    const mark = target instanceof Element ? target.closest("[data-tip]") : null;
    if (mark) show(mark, clientX, clientY);
    else hide();
  });
  document.addEventListener("focusin", ({ target }) => {
    if (!target.matches("[data-tip]:focus-visible")) return hide();
    const { left, width, top } = target.getBoundingClientRect();
    show(target, left + width / 2, top);
  });
  document.addEventListener("pointerleave", hide);
  document.addEventListener("scroll", hide, { passive: true });
}

function bindReload() {
  const { reloadAfter } = document.body.dataset;
  if (reloadAfter === undefined) return;
  const isIdle = () => !document.hidden && !document.querySelector("details[open]");
  const reload = () => {
    if (isIdle()) location.reload();
    else setTimeout(reload, 1_000);
  };
  setTimeout(reload, Number(reloadAfter));
}

bindTheme();
bindConfirm();
bindBusy();
bindFieldProblems();
bindStoreSelect();
bindFile();
bindSearch();
bindShare();
bindCopy();
bindPasskeys();
bindDevice();
bindKeepDevice();
bindTips();
bindReload();
