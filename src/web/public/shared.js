const REFRESH_MS = 30_000;
const shown = document.querySelector("[data-live]");

let latest = shown.innerHTML;
let timer = 0;
let isShared = true;
let isReading = false;

async function read() {
  const response = await fetch(location.href, { headers: { accept: "text/html" }, cache: "no-store" });
  const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
  const fresh = parsed.querySelector("[data-live]");
  if (!fresh) return;
  isShared = response.status !== 404;
  if (fresh.innerHTML === latest) return;
  latest = fresh.innerHTML;
  shown.replaceChildren(...document.adoptNode(fresh).childNodes);
}

function wait() {
  clearTimeout(timer);
  if (isShared && !document.hidden) timer = setTimeout(refresh, REFRESH_MS);
}

function refresh() {
  if (isReading) return;
  isReading = true;
  read()
    .catch(() => undefined)
    .finally(() => {
      isReading = false;
      wait();
    });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) clearTimeout(timer);
  else if (isShared) refresh();
});
wait();
