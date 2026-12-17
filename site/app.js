const CONFIG = {
  contribUrl: "https://tsosi.getgrist.com/forms/wFJtqyUuCVEg2TjV6RCAsy/7",
  cartoKey: "cb1_2c3e_1_b8870261c80cbec10d6313ea",
};

const BASES = {
  WoS: { label: "Web of Science", color: "--series-1" },
  Scopus: { label: "Scopus", color: "--series-2" },
  "WoS+Scopus": { label: "Web of Science and Scopus", color: "--series-3" },
};

const $ = (id) => document.getElementById(id);
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const today = new Date().toISOString().slice(0, 10);

const map = L.map("map", { worldCopyJump: true, zoomSnap: 0.5, minZoom: 4 }).setView([50, 5], 4);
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

// Les données ont une ligne par départ (établissement × base) ; la carte a un point par établissement
function groupByInstitution(rows) {
  const groups = new Map();
  for (const { base, fin_acces, source_url, remplacement, ...institution } of rows) {
    const key = institution.ror || institution.nom;
    if (!groups.has(key)) groups.set(key, { ...institution, departs: [] });
    groups.get(key).departs.push({ base, fin_acces, source_url, remplacement });
  }
  for (const u of groups.values()) {
    u.base = new Set(u.departs.map((d) => d.base)).size > 1 ? "WoS+Scopus" : u.departs[0].base;
    u.departs.sort((a, b) => (a.fin_acces || "9999").localeCompare(b.fin_acces || "9999"));
  }
  return [...groups.values()];
}

function isUndated(d) {
  return !d.fin_acces;
}

function isDone(d) {
  return !isUndated(d) && d.fin_acces <= today;
}

function departText(d) {
  const base = `<strong>${escapeHtml(BASES[d.base].label)}</strong>`;
  if (isUndated(d)) return `Leaving ${base} (date unknown)`;
  const day = dateFmt.format(new Date(d.fin_acces));
  return `${isDone(d) ? "Left" : "Will leave"} ${base} on ${day}`;
}

function markerIcon(u) {
  // Un seul accès terminé suffit pour un disque plein
  const status = u.departs.some(isDone) ? "full" : u.departs.every(isUndated) ? "pale" : "hollow";
  return L.divIcon({
    className: "",
    iconSize: [18, 18],
    html: `<span class="dot ${status}" style="--c: var(${BASES[u.base].color})" role="img" aria-label="${escapeHtml(u.nom)}"></span>`,
  });
}

function clusterIcon(cluster) {
  const children = cluster.getAllChildMarkers();
  let done = 0;
  const stops = [];
  for (const [base, { color }] of Object.entries(BASES)) {
    const n = children.filter((m) => m.options.base === base).length;
    if (!n) continue;
    stops.push(`var(${color}) ${(done / children.length) * 360}deg ${((done + n) / children.length) * 360}deg`);
    done += n;
  }
  return L.divIcon({
    className: "",
    iconSize: [32, 32],
    html: `<span class="cluster" style="--ring: conic-gradient(${stops.join(", ")})" role="img" aria-label="${children.length} institutions"><span>${children.length}</span></span>`,
  });
}

function contribLink(values) {
  return `${CONFIG.contribUrl}?${new URLSearchParams(values)}`;
}

// Une ligne par valeur différente ; la base est précisée si la valeur ne vaut pas pour tous les départs
function detailLines(departs, value, render) {
  const groups = new Map();
  for (const d of departs) {
    const v = value(d);
    if (v) groups.set(v, [...(groups.get(v) || []), BASES[d.base].label]);
  }
  return [...groups].map(([v, labels]) =>
    `<p>${render(v, labels.length < departs.length ? ` (${labels.join(", ")})` : "")}</p>`).join("");
}

function popupHtml(u) {
  return `<h2>${escapeHtml(u.nom)}</h2>
    ${u.departs.map((d) => `<p>${departText(d)}</p>`).join("")}
    ${detailLines(u.departs, (d) => (d.remplacement || []).join(", "),
      (v, suffix) => `Alternatives used${suffix}: ${escapeHtml(v)}`)}
    ${detailLines(u.departs, (d) => d.source_url,
      (v, suffix) => `<a href="${escapeHtml(v)}" target="_blank" rel="noopener">Source${suffix}</a>`)}
    ${CONFIG.contribUrl
      ? `<p><a href="${escapeHtml(contribLink([
        ["type", "Correction"], ["institution", u.nom], ["ror", u.ror],
        ...u.departs.map((d) => ["database", d.base]), // choix multiple : une clé par base
      ]))}" target="_blank" rel="noopener">Correct or add details</a></p>`
      : ""}`;
}

const clusters = L.markerClusterGroup({
  maxClusterRadius: 24,
  showCoverageOnHover: false,
  iconCreateFunction: clusterIcon,
  spiderLegPolylineOptions: { weight: 1, color: "#666666", opacity: 0.6 },
});

async function init() {
  if (CONFIG.contribUrl) {
    $("contrib").href = contribLink({ type: "Addition" });
    $("contrib-wrap").hidden = false;
  }

  const data = await (await fetch("etablissements.json")).json();
  const list = groupByInstitution(data.etablissements);
  const present = new Set(list.map((u) => u.base));
  document.querySelectorAll(".legend-row[data-base]").forEach((row) => (row.hidden = !present.has(row.dataset.base)));

  for (const u of list) {
    L.marker([u.lat, u.lon], { icon: markerIcon(u), base: u.base })
      .bindPopup(popupHtml(u))
      .bindTooltip(escapeHtml(u.nom), { direction: "top", offset: [0, -8] })
      .addTo(clusters);
  }

  map.addLayer(clusters);
  map.invalidateSize();
  map.fitBounds(L.latLngBounds(list.map((u) => [u.lat, u.lon])), { padding: [30, 30] });
}

init();
