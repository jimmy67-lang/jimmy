import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.0";
const STRASBOURG = [48.5839, 7.7455];
const DEMO = !firebaseConfig.apiKey || new URLSearchParams(location.search).has("demo");

export const CATEGORIES = [
  { id: "bar", label: "Bar / resto", emoji: "🍺" },
  { id: "nature", label: "Nature", emoji: "🌳" },
  { id: "toilettes", label: "Toilettes publiques", emoji: "🚻" },
  { id: "urgence", label: "Urgence", emoji: "🚨" },
  { id: "autre", label: "Autre", emoji: "💧" },
];
const catOf = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const etoiles = (n) => { const r = Math.round(n); return "★".repeat(r) + "☆".repeat(5 - r); };
const date = (ms) => (ms ? new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "");
const noteTxt = (n) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const distTxt = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`);

function distance(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- État ----------
let user = null;
let spots = [];
let avis = [];
let position = null;
let openId = null;
const prefs = (() => { try { return JSON.parse(localStorage.getItem("spots-prefs")) || {}; } catch { return {}; } })();
const filtres = { cats: new Set(prefs.cats || CATEGORIES.map((c) => c.id)), min: prefs.min || 0 };
const savePrefs = () => { try { localStorage.setItem("spots-prefs", JSON.stringify({ cats: [...filtres.cats], min: filtres.min })); } catch {} };

// ---------- Carte ----------
const map = L.map("map").setView(STRASBOURG, 14);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const icons = Object.fromEntries(CATEGORIES.map((c) => [c.id, L.divIcon({ className: "pin", html: c.emoji, iconSize: [28, 28], iconAnchor: [14, 26], popupAnchor: [0, -24] })]));
const markers = new Map();
let meMarker = null, meCircle = null;

// ---------- Stockage (Firebase ou démo locale) ----------
let store;

if (DEMO) {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  let cbS = () => {}, cbA = () => {};
  const emit = () => { cbS(read("spots-demo")); cbA(read("avis-demo")); };
  user = { uid: "demo", displayName: "Mode démo" };
  store = {
    watch(s, a) { cbS = s; cbA = a; emit(); },
    async addSpot(spot) { write("spots-demo", [...read("spots-demo"), { ...spot, id: crypto.randomUUID(), creeLe: Date.now() }]); emit(); },
    async removeSpot(id) { write("spots-demo", read("spots-demo").filter((s) => s.id !== id)); emit(); },
    async setAvis(spotId, data) {
      const id = `${spotId}_${user.uid}`;
      write("avis-demo", [...read("avis-demo").filter((x) => x.id !== id), { ...data, id, spotId, auteurUid: user.uid, creeLe: Date.now() }]);
      emit();
    },
    async removeAvis(spotId) { write("avis-demo", read("avis-demo").filter((x) => x.id !== `${spotId}_${user.uid}`)); emit(); },
  };
  renderUser();
  store.watch(onSpots, onAvis);
} else {
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } = await import(`${SDK}/firebase-auth.js`);
  const { getFirestore, collection, addDoc, deleteDoc, setDoc, doc, onSnapshot, serverTimestamp } = await import(`${SDK}/firebase-firestore.js`);

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const unsubs = [];
  const toList = (snap) => snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, creeLe: v.creeLe?.toMillis?.() }; });
  const onErr = (err) => {
    if (err.code === "permission-denied") showLogin("Ce compte n'est pas sur la liste des potes. Demande à Jimmy de t'ajouter.");
    else console.error(err);
  };

  store = {
    watch(s, a) {
      unsubs.push(onSnapshot(collection(db, "spots"), (snap) => s(toList(snap)), onErr));
      unsubs.push(onSnapshot(collection(db, "avis"), (snap) => a(toList(snap)), (e) => console.error(e)));
    },
    addSpot: (spot) => addDoc(collection(db, "spots"), { ...spot, creeLe: serverTimestamp() }),
    removeSpot: (id) => deleteDoc(doc(db, "spots", id)),
    setAvis: (spotId, data) => setDoc(doc(db, "avis", `${spotId}_${user.uid}`), { ...data, spotId, auteurUid: user.uid, creeLe: serverTimestamp() }),
    removeAvis: (spotId) => deleteDoc(doc(db, "avis", `${spotId}_${user.uid}`)),
    logout: () => signOut(auth),
  };

  $("#btn-login").onclick = () =>
    signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => ($("#login-error").textContent = "Connexion impossible : " + e.message));

  onAuthStateChanged(auth, (u) => {
    user = u;
    while (unsubs.length) unsubs.pop()();
    renderUser();
    if (u) { $("#login").hidden = true; store.watch(onSpots, onAvis); }
    else { spots = []; avis = []; render(); showLogin(); }
  });
}

function onSpots(list) { spots = list; render(); }
function onAvis(list) { avis = list; render(); }

function showLogin(msg = "") {
  $("#login").hidden = false;
  $("#login-error").textContent = msg;
}

function renderUser() {
  const box = $("#user");
  box.innerHTML = "";
  if (!user) return;
  const name = document.createElement("span");
  name.textContent = user.displayName || user.email || "";
  box.append(name);
  if (store?.logout) {
    const b = document.createElement("button");
    b.className = "secondary";
    b.textContent = "Déconnexion";
    b.onclick = () => store.logout();
    box.append(b);
  }
}

// ---------- Calculs ----------
// La note d'un spot = moyenne de la note de son auteur et des avis des autres potes.
function enrichir(s) {
  const autres = avis.filter((a) => a.spotId === s.id && a.auteurUid !== s.auteurUid);
  const notes = [s.note, ...autres.map((a) => a.note)];
  const moyenne = notes.reduce((x, y) => x + y, 0) / notes.length;
  return {
    ...s,
    categorie: catOf(s.categorie).id,
    avis: autres.sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0)),
    moyenne,
    nbNotes: notes.length,
    dist: position ? distance(position, s) : null,
  };
}

function visibles(all) {
  return all.filter((s) => filtres.cats.has(s.categorie) && s.moyenne >= filtres.min);
}

// ---------- Affichage ----------
function popupHtml(s) {
  const mine = user && s.auteurUid === user.uid;
  const monAvis = user && s.avis.find((a) => a.auteurUid === user.uid);
  const cat = catOf(s.categorie);
  return `<div class="popup">
    <div class="cat">${cat.emoji} ${esc(cat.label)}</div>
    <h3>${esc(s.nom)}</h3>
    <div class="note">${etoiles(s.moyenne)} <b>${noteTxt(s.moyenne)}</b> <small>(${s.nbNotes} note${s.nbNotes > 1 ? "s" : ""})</small></div>
    ${s.dist != null ? `<div class="meta">à ${distTxt(s.dist)} de toi</div>` : ""}
    <div class="avis">
      <p><b>${esc(s.auteur)}</b> <span class="note">${etoiles(s.note)}</span>${s.commentaire ? `<br>${esc(s.commentaire)}` : ""}</p>
      ${s.avis.map((a) => `<p><b>${esc(a.auteur)}</b> <span class="note">${etoiles(a.note)}</span>${a.commentaire ? `<br>${esc(a.commentaire)}` : ""}</p>`).join("")}
    </div>
    <div class="meta">ajouté${s.creeLe ? " le " + date(s.creeLe) : ""}</div>
    <div class="popup-actions">
      ${mine ? `<button class="del" data-del="${esc(s.id)}">Supprimer</button>`
             : `<button class="rate" data-avis="${esc(s.id)}">${monAvis ? "Modifier mon avis" : "Donner mon avis"}</button>`}
      <a class="go" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${s.lat},${s.lng}" target="_blank" rel="noopener">Y aller</a>
    </div>
  </div>`;
}

map.on("popupopen", (e) => {
  openId = [...markers].find(([, m]) => m.getPopup() === e.popup)?.[0] ?? null;
  const el = e.popup.getElement();
  const del = el.querySelector("[data-del]");
  if (del) del.onclick = async () => {
    if (!confirm("Supprimer ce spot ?")) return;
    map.closePopup();
    await store.removeSpot(del.dataset.del);
  };
  const rate = el.querySelector("[data-avis]");
  if (rate) rate.onclick = () => ouvrirAvis(rate.dataset.avis);
});
map.on("popupclose", () => (openId = null));

function render() {
  const all = spots.map(enrichir);
  const vis = visibles(all);

  // Carte
  const reopen = openId;
  for (const m of markers.values()) m.remove();
  markers.clear();
  for (const s of vis) {
    const m = L.marker([s.lat, s.lng], { icon: icons[s.categorie] }).addTo(map).bindPopup(popupHtml(s), { maxWidth: 280 });
    markers.set(s.id, m);
  }
  if (reopen && markers.has(reopen)) markers.get(reopen).openPopup();

  // Liste
  if (position) vis.sort((a, b) => a.dist - b.dist);
  else vis.sort((a, b) => b.moyenne - a.moyenne || (b.creeLe || 0) - (a.creeLe || 0));

  const list = $("#list");
  list.innerHTML = "";
  $("#count").textContent = all.length ? `(${vis.length}${vis.length !== all.length ? " sur " + all.length : ""})` : "";
  if (!all.length) list.innerHTML = '<li class="empty">Aucun spot pour l\'instant. À toi de jouer !</li>';
  else if (!vis.length) list.innerHTML = '<li class="empty">Aucun spot ne correspond aux filtres.</li>';

  for (const s of vis) {
    const cat = catOf(s.categorie);
    const li = document.createElement("li");
    li.innerHTML = `<div class="titre"><span>${cat.emoji} ${esc(s.nom)}</span><span class="note">${etoiles(s.moyenne)}</span></div>
      ${s.commentaire ? `<p class="com">${esc(s.commentaire)}</p>` : ""}
      <div class="meta">${s.dist != null ? `<b>${distTxt(s.dist)}</b> · ` : ""}${noteTxt(s.moyenne)}/5 · ${s.nbNotes} note${s.nbNotes > 1 ? "s" : ""} · par ${esc(s.auteur)}</div>`;
    li.onclick = () => { map.setView([s.lat, s.lng], 17); markers.get(s.id)?.openPopup(); };
    list.append(li);
  }

  renderNearest(vis);
}

function renderNearest(vis) {
  const box = $("#nearest");
  if (!position || !vis.length) { box.hidden = true; return; }
  const proche = vis.reduce((a, b) => (b.dist < a.dist ? b : a));
  const coin = vis.filter((s) => s.dist <= 500).sort((a, b) => b.moyenne - a.moyenne)[0];
  const ligne = (titre, s) => `<button data-go="${esc(s.id)}"><small>${titre}</small><span>${catOf(s.categorie).emoji} ${esc(s.nom)}</span><small>${distTxt(s.dist)} · ${noteTxt(s.moyenne)}/5</small></button>`;
  box.innerHTML = ligne("Le plus proche", proche) + (coin && coin.id !== proche.id ? ligne("Le mieux noté à moins de 500 m", coin) : "");
  box.hidden = false;
  box.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => {
    const s = vis.find((x) => x.id === b.dataset.go);
    map.setView([s.lat, s.lng], 17);
    markers.get(s.id)?.openPopup();
  }));
}

// ---------- Filtres ----------
const chips = $("#chips");
chips.innerHTML = CATEGORIES.map((c) => `<button type="button" class="chip" data-cat="${c.id}">${c.emoji} ${esc(c.label)}</button>`).join("");
const syncChips = () => chips.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", filtres.cats.has(b.dataset.cat)));
chips.querySelectorAll(".chip").forEach((b) => (b.onclick = () => {
  const c = b.dataset.cat;
  // Premier clic quand tout est coché : n'afficher que cette catégorie.
  if (filtres.cats.size === CATEGORIES.length) filtres.cats = new Set([c]);
  else if (filtres.cats.has(c)) { filtres.cats.delete(c); if (!filtres.cats.size) filtres.cats = new Set(CATEGORIES.map((x) => x.id)); }
  else filtres.cats.add(c);
  syncChips(); savePrefs(); render();
}));
syncChips();
$("#min-note").value = String(filtres.min);
$("#min-note").onchange = (e) => { filtres.min = +e.target.value; savePrefs(); render(); };

// ---------- Géolocalisation ----------
let watchId = null, centrer = false;
$("#btn-locate").onclick = () => {
  if (!("geolocation" in navigator)) return alert("La géolocalisation n'est pas disponible sur cet appareil.");
  centrer = true;
  if (position) { map.setView(position, 16); return; }
  $("#btn-locate").textContent = "📍 Recherche…";
  watchId ??= navigator.geolocation.watchPosition(onPosition, (err) => {
    $("#btn-locate").textContent = "📍 Me localiser";
    navigator.geolocation.clearWatch(watchId); watchId = null;
    alert(err.code === 1 ? "Autorise la localisation pour ce site dans ton navigateur." : "Position introuvable, réessaie dehors.");
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
};

function onPosition(p) {
  const first = !position;
  position = { lat: p.coords.latitude, lng: p.coords.longitude };
  const ll = [position.lat, position.lng];
  if (!meMarker) {
    meCircle = L.circle(ll, { radius: p.coords.accuracy, color: "#1a73e8", weight: 1, fillOpacity: 0.1 }).addTo(map);
    meMarker = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1 }).addTo(map).bindTooltip("Toi");
  } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(p.coords.accuracy); }
  $("#btn-locate").textContent = "📍 Me recentrer";
  $("#btn-here").hidden = false;
  if (first || centrer) { map.setView(ll, 16); centrer = false; }
  // Ne pas reconstruire la carte à chaque petit mouvement si un popup est ouvert.
  if (first || !openId) render();
}

// ---------- Ajout d'un spot ----------
function makeStars(el, onChange) {
  el.innerHTML = [1, 2, 3, 4, 5].map((v) => `<button type="button" data-v="${v}" aria-label="${v} étoile${v > 1 ? "s" : ""}">★</button>`).join("");
  let val = 3;
  const set = (n) => { val = n; el.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.v <= n)); onChange?.(n); };
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => set(+b.dataset.v)));
  set(3);
  return { get: () => val, set };
}

document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));

const spotDialog = $("#form-dialog");
const spotForm = $("#spot-form");
const spotStars = makeStars(document.querySelector('.stars[data-for="spot"]'));
$("#cat-select").innerHTML = CATEGORIES.map((c) => `<option value="${c.id}">${c.emoji} ${esc(c.label)}</option>`).join("");
let pending = null;

function ouvrirAjout(latlng) {
  if (!user) return;
  pending = latlng;
  spotForm.reset();
  spotStars.set(3);
  spotDialog.showModal();
  spotForm.nom.focus();
}

map.on("click", (e) => ouvrirAjout(e.latlng));
$("#btn-here").onclick = () => position && ouvrirAjout(position);

spotForm.onsubmit = async (e) => {
  e.preventDefault();
  const nom = spotForm.nom.value.trim();
  if (!pending || !nom) return;
  const spot = {
    nom,
    categorie: spotForm.categorie.value,
    note: spotStars.get(),
    commentaire: spotForm.commentaire.value.trim(),
    lat: pending.lat,
    lng: pending.lng,
    auteur: user.displayName || user.email || "Anonyme",
    auteurUid: user.uid,
  };
  spotDialog.close();
  pending = null;
  try { await store.addSpot(spot); }
  catch (err) { alert("Impossible d'ajouter le spot : " + err.message); }
};

// ---------- Avis ----------
const avisDialog = $("#avis-dialog");
const avisForm = $("#avis-form");
const avisStars = makeStars(document.querySelector('.stars[data-for="avis"]'));
let avisSpot = null;

function ouvrirAvis(spotId) {
  const s = spots.find((x) => x.id === spotId);
  if (!s || !user) return;
  avisSpot = spotId;
  const mien = avis.find((a) => a.spotId === spotId && a.auteurUid === user.uid);
  avisForm.reset();
  avisStars.set(mien?.note ?? 3);
  avisForm.commentaire.value = mien?.commentaire ?? "";
  $("#avis-spot").textContent = s.nom;
  $("#btn-avis-del").hidden = !mien;
  avisDialog.showModal();
}

avisForm.onsubmit = async (e) => {
  e.preventDefault();
  if (!avisSpot) return;
  const data = { note: avisStars.get(), commentaire: avisForm.commentaire.value.trim(), auteur: user.displayName || user.email || "Anonyme" };
  const id = avisSpot;
  avisDialog.close();
  try { await store.setAvis(id, data); }
  catch (err) { alert("Impossible d'enregistrer ton avis : " + err.message); }
};

$("#btn-avis-del").onclick = async () => {
  const id = avisSpot;
  avisDialog.close();
  try { await store.removeAvis(id); }
  catch (err) { alert("Impossible de retirer ton avis : " + err.message); }
};

// ---------- App installable ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

let installEvt = null;
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  $("#install").hidden = false;
});
$("#btn-install").onclick = async () => {
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("#install").hidden = true; }
};
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  $("#install").hidden = false;
  $("#install").innerHTML = "<span>Pour installer l'app : bouton Partager ⬆️ puis « Sur l'écran d'accueil ».</span>";
}

render();
