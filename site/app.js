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
  if (CONFIG.contribUrl) $("add-institution").href = contribLink({ type: "Addition" }); // opens the form on "Addition"

  const data = await (await fetch("institutions.json")).json();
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
  placeAddButton();
  SMALL_SCREEN.addEventListener("change", placeAddButton);
  countUp($("adoption-count"), list.length);
  $("card").innerHTML = EMPTY_CARD;
  map.on("click", () => selectInstitution(null)); // click on an empty area: deselect
  // A click anywhere else on the page (not on the list, a map point, the card or a link) also deselects
  document.addEventListener("click", (e) => {
    if (selectedKey === null) return;
    if (e.target.closest(".logos button, select, .leaflet-marker-icon, .leaflet-control, .card, a")) return;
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
