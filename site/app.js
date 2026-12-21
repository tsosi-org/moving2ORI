const CONFIG = {
  contribUrl: "https://tsosi.getgrist.com/forms/wFJtqyUuCVEg2TjV6RCAsy/7",
  cartoKey: "cb1_2c3e_1_b8870261c80cbec10d6313ea",
};

const DATABASES = {
  WoS: { label: "Web of Science", color: "--series-1" },
  Scopus: { label: "Scopus", color: "--series-2" },
  "WoS+Scopus": { label: "Web of Science and Scopus", color: "--series-3" },
};

const $ = (id) => document.getElementById(id);

const today = new Date().toISOString().slice(0, 10);

const map = L.map("map", { worldCopyJump: true, zoomSnap: 0.5, minZoom: 1 }).setView([50, 5], 4);
new ResizeObserver(() => map.invalidateSize()).observe($("map"));

L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key={key}", {
  key: CONFIG.cartoKey,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: "abcd",
  maxZoom: 20,
}).addTo(map);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// The data has one item per institution, with its departures (one per database) in a list.
// The map shows one point per institution, coloured by database.
function prepareInstitutions(list) {
  for (const u of list) {
    u.departures.sort((a, b) => (a.access_end_date || "9999").localeCompare(b.access_end_date || "9999"));
    u.database = new Set(u.departures.map((d) => d.database)).size > 1 ? "WoS+Scopus" : u.departures[0].database;
  }
  return list;
}

function isUndated(d) {
  return !d.access_end_date;
}

function isDone(d) {
  return !isUndated(d) && d.access_end_date <= today;
}

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// « In January 2026 access to Web of Science and Scopus will stop in favor of OpenAlex, Crossref. »
// Departures with the same date and the same alternatives are grouped in a single sentence.
function departSentences(departures) {
  const groups = new Map();
  for (const d of departures) {
    const k = `${d.access_end_date}|${(d.replacement || []).join(",")}`;
    if (!groups.has(k)) groups.set(k, { d, labels: [] });
    groups.get(k).labels.push(DATABASES[d.database].label);
  }
  return [...groups.values()].map(({ d, labels }) => {
    const names = labels.map((b) => `<strong>${escapeHtml(b)}</strong>`).join(" and ");
    const alt = (d.replacement || []).length
      ? ` in favor of <strong>${d.replacement.map(escapeHtml).join(", ")}</strong>` : "";
    if (isUndated(d)) return `Subscription to ${names} will stop${alt} (date unknown).`;
    return `In ${monthFmt.format(new Date(d.access_end_date))} subscription to ${names} ${isDone(d) ? "stopped" : "will stop"}${alt}.`;
  });
}

function markerIcon(u, selected = false) {
  return L.divIcon({
    className: "",
    iconSize: [18, 18],
    html: `<span class="dot${selected ? " selected" : ""}" style="--c: var(${DATABASES[u.database].color})" role="img" aria-label="${escapeHtml(u.name)}"></span>`,
  });
}

function clusterIcon(cluster) {
  const children = cluster.getAllChildMarkers();
  // "both" institutions count half for each database
  const count = (db) => children.filter((m) => m.options.database === db).length;
  const both = count("WoS+Scopus");
  const wos = ((count("WoS") + both / 2) / children.length) * 360;
  const stops = [`var(--series-1) 0deg ${wos}deg`, `var(--series-2) ${wos}deg 360deg`];
  return L.divIcon({
    className: "",
    iconSize: [32, 32],
    html: `<span class="cluster" style="--ring: conic-gradient(${stops.join(", ")})" role="img" aria-label="${children.length} institutions"><span>${children.length}</span></span>`,
  });
}

function contribLink(values) {
  return `${CONFIG.contribUrl}?${new URLSearchParams(values)}`;
}

// One line per distinct value; the database is named if the value does not apply to every departure
function detailLines(departures, value, render) {
  const groups = new Map();
  for (const d of departures) {
    const v = value(d);
    if (v) groups.set(v, [...(groups.get(v) || []), DATABASES[d.database].label]);
  }
  return [...groups].map(([v, labels]) =>
    `<p>${render(v, labels.length < departures.length ? ` (${labels.join(", ")})` : "")}</p>`).join("");
}

// Approximate country bounds (south, west, north, east), to frame a country with its neighbours
const COUNTRY_BOUNDS = {
  FR: [41.3, -5.2, 51.1, 9.6], DE: [47.3, 5.9, 55.1, 15.0], NL: [50.75, 3.3, 53.55, 7.2],
  BE: [49.5, 2.5, 51.5, 6.4], CH: [45.8, 5.95, 47.8, 10.5], FI: [59.8, 20.5, 70.1, 31.6],
  GB: [49.9, -8.2, 60.9, 1.8], CA: [42, -135, 60, -55], US: [24.5, -125, 49.5, -66.9],
};

const EMPTY_CARD = `<p class="card-empty">Select an institution<br>in the list above or on the map<br>to see the details.</p>`;

function cardHtml(u) {
  return `${u.logo ? `<img class="card-logo" src="${escapeHtml(u.logo)}" alt="">` : ""}
    <h2>${escapeHtml(u.name)}</h2>
    ${departSentences(u.departures).map((t) => `<p class="card-text">${t}</p>`).join("")}
    <div class="card-links">
      ${detailLines(u.departures, (d) => d.source_url,
        (v, suffix) => `<a href="${escapeHtml(v)}" target="_blank" rel="noopener">Source${suffix}</a>`)}
      ${CONFIG.contribUrl
        ? `<p><a href="${escapeHtml(contribLink([
          ["type", "Correction"], ["institution", u.name], ["ror", u.ror],
          ...u.departures.map((d) => ["database", d.database]), // multiple choice: one key per database
        ]))}" target="_blank" rel="noopener">Correct and add details</a></p>`
        : ""}
    </div>`;
}

const clusters = L.markerClusterGroup({
  maxClusterRadius: 24,
  showCoverageOnHover: false,
  iconCreateFunction: clusterIcon,
  spiderLegPolylineOptions: { weight: 1, color: "#666666", opacity: 0.6 },
});

// Short institution identifier: the ROR without its prefix (otherwise the name). Also used as the URL anchor.
const keyOf = (u) => (u.ror ? u.ror.replace(/\/+$/, "").split("/").pop() : u.name);

const markers = new Map(); // key (ROR or name) -> marker
const institutions = new Map(); // key -> institution
let selectedKey = null;

// Sentence above the list: the highlighted words slide (GSAP).
// All words of a chip share the same grid cell, so the chip (and the sentence) never changes size.
function setupSwaps() {
  document.querySelectorAll(".swap").forEach((slot, n) => {
    const words = [...slot.querySelectorAll(".swap-word")];
    let i = 0;
    const next = () => {
      if (document.hidden) return;
      const from = words[i];
      i = (i + 1) % words.length;
      const to = words[i];
      if (!window.gsap) { // GSAP blocked or not loaded (some privacy settings): same effect with the browser's own animations
        const opts = { duration: 600, easing: "ease-in-out", fill: "forwards" };
        const out = [{ transform: "translateY(0)" }, { transform: "translateY(100%)" }];
        const inn = [{ transform: "translateY(-100%)" }, { transform: "translateY(0)" }];
        from.getAnimations().forEach((a) => a.cancel());
        to.getAnimations().forEach((a) => a.cancel());
        to.style.visibility = "visible";
        from.classList.remove("active");
        from.style.visibility = "visible";
        from.animate(out, opts).finished.then(() => (from.style.visibility = "hidden")).catch(() => {});
        to.animate(inn, opts);
        return;
      }
      // GSAP: pure slide, no opacity change (avoids flicker): the old word leaves downwards while the next one comes from the top
      gsap.timeline({ defaults: { duration: 0.6, ease: "power2.inOut", force3D: true } })
        .to(from, { yPercent: 100 })
        .fromTo(to, { yPercent: -100, visibility: "visible" }, { yPercent: 0 }, "<")
        .set(from, { visibility: "hidden" });
    };
    setTimeout(() => setInterval(next, 3000), 1500 * n); // the two chips do not change at the same time
  });
}
setupSwaps();

// A single selection state: logo tile, info card and map point all follow the same key
function selectInstitution(key) {
  const previous = selectedKey;
  selectedKey = key;
  $("institution-select").value = key ?? ""; // the drop-down (small screens) follows the selection
  updateTimeline(key);
  const ul = $("logos"); // logo grid (large screens)
  ul.classList.toggle("has-selection", key !== null);
  ul.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("selected", b.dataset.key === key);
    b.setAttribute("aria-pressed", String(b.dataset.key === key));
  });
  $("card").innerHTML = key !== null ? cardHtml(institutions.get(key)) : EMPTY_CARD;
  // replaceState: the anchor is updated without scrolling or adding a history entry
  history.replaceState(null, "", key !== null ? `#${encodeURIComponent(key)}` : location.pathname + location.search);
  if (key !== null) $("card").scrollIntoView({ block: "nearest", behavior: "smooth" }); // on small screens the card can be out of view
  for (const k of [previous, key]) {
    const marker = markers.get(k);
    if (marker) {
      marker.setIcon(markerIcon(institutions.get(k), k === key));
      marker.setZIndexOffset(k === key ? 1000 : 0);
    }
  }
}

// Timeline: starts two years before the earliest date of the data and ends in 2030.
// One point per date; the more institutions share this date, the bigger the point.
const TL = { start: Date.UTC(2018, 0, 1), end: Date.UTC(2031, 0, 1) };
const tlPercent = (iso) => ((Date.parse(iso) - TL.start) / (TL.end - TL.start)) * 100;

function setupTimeline(list) {
  const track = $("tl-track");
  const axis = $("tl-axis");
  const perDate = new Map(); // date -> Set of institution keys
  for (const u of list) {
    for (const d of u.departures) {
      if (!d.access_end_date) continue; // undated: no point
      if (!perDate.has(d.access_end_date)) perDate.set(d.access_end_date, new Set());
      perDate.get(d.access_end_date).add(keyOf(u));
    }
  }
  const firstYear = Math.min(...[...perDate.keys()].map((date) => Number(date.slice(0, 4))), 2030);
  const startYear = firstYear - 2;
  TL.start = Date.UTC(startYear, 0, 1);

  // Year labels below the line: every 3 years
  for (let year = startYear + 3; year <= 2030; year += 3) { // the first year is not labelled
    const label = document.createElement("span");
    label.className = "tl-year";
    label.style.left = `${tlPercent(`${year}-01-01`)}%`;
    label.textContent = year;
    axis.append(label);
    const mark = document.createElement("span"); // the year mark crosses the line
    mark.className = "tl-yeartick";
    mark.style.left = label.style.left;
    track.append(mark);
  }

  for (const [date, keys] of perDate) {
    if (!(Date.parse(date) >= TL.start && Date.parse(date) < TL.end)) continue;
    const dot = document.createElement("span");
    dot.className = "tl-dot";
    const size = Math.round(8 * Math.sqrt(keys.size)); // the area follows the number of institutions
    dot.style.setProperty("--d", `${size}px`);
    dot.style.left = `${tlPercent(date)}%`;
    dot.style.zIndex = String(100 - size); // small points stay reachable on top of big ones
    dot.dataset.date = date;
    dot.dataset.keys = [...keys].join(" ");
    dot.addEventListener("mouseenter", () => showTimelinePop(dot));
    dot.addEventListener("mouseleave", scheduleHidePop);
    dot.addEventListener("click", () => showTimelinePop(dot)); // touch screens
    track.append(dot);
  }
  drawTimelineArrows();
}

// Small white arrows in the menu bar, between the links (same random spirit as the timeline)
function drawNavArrows() {
  const nav = document.querySelector(".site-nav");
  if (!nav) return;
  nav.querySelectorAll(".nav-arrow").forEach((n) => n.remove());
  const width = nav.clientWidth;
  const navLeft = nav.getBoundingClientRect().left;
  const blocked = [...nav.querySelectorAll("a")].map((a) => {
    const r = a.getBoundingClientRect();
    return [r.left - navLeft - 6, r.right - navLeft + 6];
  });
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0, x = 18 + rand() * 20; x < width - 14; i++, x += 26 + rand() * 40) {
    if (blocked.some(([l, r]) => x > l && x < r)) continue;
    const a = document.createElement("span");
    a.className = "nav-arrow";
    a.style.left = `${x}px`;
    a.style.transform = `rotate(${[-34, 22, -12, 38, -26, 10][i % 6]}deg)`;
    nav.append(a);
  }
}

// Small white arrows spread along the line, never on a point or a year mark
function drawTimelineArrows() {
  const track = $("tl-track");
  track.querySelectorAll(".tl-arrow").forEach((n) => n.remove());
  const width = track.clientWidth;
  if (!width) return;
  const blocked = [...track.querySelectorAll(".tl-dot")].map((d) => [d.offsetLeft, parseFloat(d.style.getPropertyValue("--d")) / 2 + 9]);
  track.querySelectorAll(".tl-yeartick").forEach((t) => blocked.push([t.offsetLeft, 8]));
  let seed = 7; // fixed seed: the same random spacing at every redraw
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0, x = 16 + rand() * 40; x < width - 12; i++, x += 40 + rand() * 60) { // ~60% fewer arrows, uneven gaps
    if (blocked.some(([cx, r]) => Math.abs(x - cx) < r)) continue;
    const a = document.createElement("span");
    a.className = "tl-arrow";
    a.style.left = `${x}px`;
    a.style.transform = `rotate(${[-34, 22, -12, 38, -26, 10][i % 6]}deg)`;
    track.append(a);
  }
}

// Light window above a point: the institutions of this date; a click on a name selects it
let popTimer = null;
function hideTimelinePop() {
  clearTimeout(popTimer);
  $("tl-pop").hidden = true;
}
function scheduleHidePop() {
  clearTimeout(popTimer);
  popTimer = setTimeout(hideTimelinePop, 250);
}
function showTimelinePop(dot) {
  clearTimeout(popTimer);
  const pop = $("tl-pop");
  const keys = dot.dataset.keys.split(" ");
  const names = keys.map((k) => ({ key: k, name: institutions.get(k)?.name ?? k })).sort((a, b) => a.name.localeCompare(b.name));
  pop.replaceChildren();
  const box = document.createElement("div");
  box.className = "tl-pop-box";
  const head = document.createElement("p");
  head.textContent = `${dot.dataset.date.slice(0, 7)} \u00b7 ${keys.length} institution${keys.length > 1 ? "s" : ""}`;
  box.append(head);
  for (const { key, name } of names) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    if (key === selectedKey) button.classList.add("current");
    button.addEventListener("click", () => {
      hideTimelinePop();
      showOnMap(key);
    });
    box.append(button);
  }
  pop.append(box);
  pop.hidden = false;
  // above the point, kept inside the window
  const root = $("timeline").getBoundingClientRect();
  const rect = dot.getBoundingClientRect();
  const half = pop.offsetWidth / 2;
  const center = Math.min(Math.max(rect.left + rect.width / 2, half + 8), window.innerWidth - half - 8);
  pop.style.left = `${center - root.left}px`;
  pop.style.top = `${rect.top - root.top}px`;
}

// Selected institution: its points are circled and its date (YYYY-MM) appears below the line
function updateTimeline(key) {
  const root = $("timeline");
  const axis = $("tl-axis");
  root.classList.toggle("has-selection", key !== null);
  const dates = new Set();
  root.querySelectorAll(".tl-dot").forEach((dot) => {
    const on = key !== null && dot.dataset.keys.split(" ").includes(key);
    dot.classList.toggle("selected", on);
    if (on) dates.add(dot.dataset.date);
  });
  axis.querySelectorAll(".tl-date").forEach((el) => el.remove());
  const width = axis.clientWidth;
  const xs = [];
  let previous = -Infinity;
  let stacked = false;
  for (const date of [...dates].sort()) {
    const px = (tlPercent(date) / 100) * width;
    const label = document.createElement("span");
    label.className = "tl-date";
    if (px - previous < 70) { // two labels would overlap: the second goes on a lower row
      label.classList.add("row2");
      stacked = true;
    } else previous = px;
    label.style.left = `${tlPercent(date)}%`;
    label.textContent = date.slice(0, 7);
    axis.append(label);
    xs.push(px);
  }
  axis.classList.toggle("two-rows", stacked);
  // hide the year labels that would collide with a date label
  axis.querySelectorAll(".tl-year").forEach((el) => {
    const px = (parseFloat(el.style.left) / 100) * width;
    el.classList.toggle("is-hidden", xs.some((d) => Math.abs(d - px) < 38));
  });
}
// Text of the sections: loaded from textual_content.md (edited by hand) and turned into HTML.
// Supported: "## Title {#anchor}" (section), "### Title", paragraphs, [link](url), **bold**, *italic*.
function markdownInline(text) {
  return escapeHtml(text)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) =>
      `<a href="${url}"${/^https?:/.test(url) ? ' target="_blank" rel="noopener"' : ""}>${label}</a>`)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
}
function markdownToHtml(md) {
  let html = "";
  let open = false;
  for (const block of md.replace(/<!--[\s\S]*?-->/g, "").split(/\n\s*\n/)) {
    const text = block.trim().replace(/\s*\n\s*/g, " ");
    if (!text) continue;
    const h2 = text.match(/^##\s+(.+?)(?:\s*\{#([\w-]+)\})?$/);
    const h3 = text.match(/^###\s+(.+)$/);
    if (h2 && !h3) {
      if (open) html += "</section>";
      html += `<section${h2[2] ? ` id="${h2[2]}"` : ""}><h2>${markdownInline(h2[1])}</h2>`;
      open = true;
    } else if (h3) html += `<h3>${markdownInline(h3[1])}</h3>`;
    else html += `<p>${markdownInline(text)}</p>`;
  }
  return open ? html + "</section>" : html;
}
fetch("textual_content.md", { cache: "no-cache" }) // no-cache: always ask the server whether the file changed
  .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
  .then((md) => {
    $("prose").innerHTML = markdownToHtml(md);
    // Direct link to a section (/#faq): the section did not exist yet when the page loaded
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target && target.closest("#prose")) target.scrollIntoView();
  })
  .catch((err) => console.error("textual_content.md could not be loaded", err));

// Menu (and the "add" box): animated scroll to the section. Done by hand (requestAnimationFrame) because the browser's own
// smooth scrolling is turned off by some systems (e.g. Windows "Animation effects" off) and then jumps.
let menuScrollFrame = null;
function animateScrollTo(targetY, duration = 700) {
  if (menuScrollFrame) cancelAnimationFrame(menuScrollFrame);
  const startY = window.scrollY;
  const distance = targetY - startY;
  const start = performance.now();
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // easeInOutCubic
  const step = (now) => {
    const t = Math.min((now - start) / duration, 1);
    window.scrollTo({ top: startY + distance * ease(t), behavior: "instant" }); // "instant": bypass the CSS scroll-behavior
    menuScrollFrame = t < 1 ? requestAnimationFrame(step) : null;
  };
  menuScrollFrame = requestAnimationFrame(step);
}
// Same for the "Is your institution missing?" box, which leads to the "How to add your institution" section
document.querySelectorAll('.site-nav a[href^="#"], #add-institution').forEach((a) => {
  a.addEventListener("click", (e) => {
    const target = document.getElementById(a.getAttribute("href").slice(1));
    if (!target) return;
    e.preventDefault();
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    const maxY = document.documentElement.scrollHeight - window.innerHeight;
    const y = Math.min(target.getBoundingClientRect().top + window.scrollY - margin, maxY);
    animateScrollTo(y);
    history.pushState(null, "", a.getAttribute("href"));
  });
});

drawNavArrows();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawNavArrows);
window.addEventListener("resize", () => { drawNavArrows(); drawTimelineArrows(); updateTimeline(selectedKey); });

// Random order (Fisher-Yates)
function shuffled(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Large screens: one fixed-size tile per institution; the logo is contained without distortion (object-fit)
function setupLogos(list) {
  const ul = $("logos");
  for (const u of shuffled(list)) { // random order at each visit
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = u.name;
    btn.setAttribute("aria-label", `${u.name}: show details`);
    if (u.logo) {
      const img = document.createElement("img");
      img.src = u.logo;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => btn.replaceChildren(textLabel(u.name)), { once: true });
      btn.append(img);
    } else {
      btn.append(textLabel(u.name)); // no known logo: show the name
    }
    btn.dataset.key = keyOf(u);
    btn.addEventListener("click", () => showOnMap(btn.dataset.key));
    li.append(btn);
    ul.append(li);
  }
  ul.hidden = false;
}

function textLabel(name) {
  const span = document.createElement("span");
  span.textContent = name;
  return span;
}

// The "add" button is the last tile of the grid on large screens, and sits next to the drop-down on small ones
const SMALL_SCREEN = window.matchMedia("(max-width: 800px)");
function placeAddButton() {
  const button = $("add-institution");
  if (SMALL_SCREEN.matches) {
    document.querySelector(".picker").append(button);
  } else {
    let li = document.getElementById("add-item");
    if (!li) {
      li = document.createElement("li");
      li.id = "add-item";
      $("logos").append(li);
    }
    li.append(button);
  }
}

// Small screens: drop-down list of the institutions, sorted by name
function setupPicker(list) {
  const select = $("institution-select");
  for (const u of [...list].sort((a, b) => a.name.localeCompare(b.name))) {
    const option = document.createElement("option");
    option.value = keyOf(u);
    option.textContent = u.name;
    select.append(option);
  }
  select.addEventListener("change", () => (select.value ? showOnMap(select.value) : selectInstitution(null)));
}

// Counts from 0 to n when the page opens
function countUp(el, n) {
  el.style.minWidth = `${String(n).length}ch`; // the sentence does not move while the number grows
  $("adoption-count-sr").textContent = n;
  const start = performance.now();
  const duration = 1600;
  const tick = (now) => {
    const t = Math.min((now - start) / duration, 1);
    el.textContent = Math.round(n * (1 - Math.pow(1 - t, 3))); // ease-out
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Frames the institution's country (with some of its neighbours), without zooming on the point, and selects it
function showOnMap(key) {
  const marker = markers.get(key);
  const u = institutions.get(key);
  if (!marker) return;
  selectInstitution(key);
  const box = COUNTRY_BOUNDS[u.country];
  if (box) map.fitBounds(L.latLngBounds([box[0], box[1]], [box[2], box[3]]).pad(0.3), { animate: false, maxZoom: 6 });
  else map.setView(marker.getLatLng(), 5, { animate: false });
  // If the point is grouped in a cluster at this scale, spread it out without zooming further.
  // The plugin ignores spiderfy() until its zoom animation is over: wait for it (500 ms max).
  const reveal = (attempts) => {
    if (clusters._inZoomAnimation && attempts > 0) return setTimeout(() => reveal(attempts - 1), 50);
    const parent = clusters.getVisibleParent(marker);
    if (parent && parent !== marker) parent.spiderfy();
  };
  setTimeout(() => reveal(10), 0);
  $(SMALL_SCREEN.matches ? "card" : "map").scrollIntoView({ behavior: "smooth", block: SMALL_SCREEN.matches ? "start" : "nearest" });
}

async function init() {

  const data = await (await fetch("institutions.json", { cache: "no-cache" })).json(); // no-cache: a data update shows at once, not after the 10 min cache of GitHub Pages
  const list = prepareInstitutions(data.institutions);
  const present = new Set(list.flatMap((u) => (u.database === "WoS+Scopus" ? ["WoS", "Scopus"] : [u.database])));
  document.querySelectorAll(".legend-row[data-database]").forEach((row) => (row.hidden = !present.has(row.dataset.database)));

  for (const u of list) {
    const key = keyOf(u);
    const marker = L.marker([u.lat, u.lon], { icon: markerIcon(u), database: u.database })
      .bindTooltip(escapeHtml(u.name), { direction: "top", offset: [0, -8] })
      .on("click", () => selectInstitution(key))
      .addTo(clusters);
    markers.set(key, marker);
    institutions.set(key, u);
  }
  setupLogos(list);
  setupPicker(list);
  setupTimeline(list);
  $("tl-pop").addEventListener("mouseenter", () => clearTimeout(popTimer));
  $("tl-pop").addEventListener("mouseleave", scheduleHidePop);
  placeAddButton();
  SMALL_SCREEN.addEventListener("change", placeAddButton);
  countUp($("adoption-count"), list.length);
  $("card").innerHTML = EMPTY_CARD;
  map.on("click", () => selectInstitution(null)); // click on an empty area: deselect
  // A click anywhere else on the page (not on the list, a map point, the card or a link) also deselects
  const popPart = ".tl-dot, .tl-pop";
  document.addEventListener("click", (e) => {
    if (!$("tl-pop").hidden && !e.composedPath().some((n) => n.nodeType === 1 && n.matches(popPart))) hideTimelinePop();
    if (selectedKey === null) return;
    // composedPath: the clicked element may already be replaced (a marker redraws its icon when selected)
    if (e.composedPath().some((n) => n.nodeType === 1 && n.matches(".tl-dot, .tl-pop, .logos button, select, .leaflet-marker-icon, .leaflet-control, .card, a"))) return;
    selectInstitution(null);
  });

  // Direct link: /#02en5vm52 opens the institution's card (on load, or when the anchor changes)
  const openFromHash = () => {
    const key = decodeURIComponent(location.hash.slice(1));
    if (institutions.has(key) && key !== selectedKey) showOnMap(key);
  };
  window.addEventListener("hashchange", openFromHash);

  map.addLayer(clusters);
  map.invalidateSize();
  map.fitBounds(L.latLngBounds(list.map((u) => [u.lat, u.lon])), { padding: [30, 30], animate: false });
  openFromHash();
}

init();
