import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.0";
const STRASBOURG = [48.5839, 7.7455];
const DEMO = !firebaseConfig.apiKey;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const etoiles = (n) => "★".repeat(n) + "☆".repeat(5 - n);
const date = (ms) => (ms ? new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "");

// ---------- Carte ----------
const map = L.map("map").setView(STRASBOURG, 14);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const pinIcon = L.divIcon({ className: "pin", html: "💧", iconSize: [26, 26], iconAnchor: [13, 24], popupAnchor: [0, -22] });
const markers = new Map();

// ---------- Stockage (Firebase ou démo locale) ----------
let store;
let user = null;

if (DEMO) {
  const KEY = "spots-demo";
  const read = () => JSON.parse(localStorage.getItem(KEY) || "[]");
  let listener = () => {};
  const emit = () => listener(read());
  user = { uid: "demo", displayName: "Mode démo" };
  store = {
    watch(cb) { listener = cb; emit(); },
    async add(spot) { const all = read(); all.push({ ...spot, id: crypto.randomUUID(), creeLe: Date.now() }); localStorage.setItem(KEY, JSON.stringify(all)); emit(); },
    async remove(id) { localStorage.setItem(KEY, JSON.stringify(read().filter((s) => s.id !== id))); emit(); },
  };
  renderUser();
  store.watch(render);
} else {
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } = await import(`${SDK}/firebase-auth.js`);
  const { getFirestore, collection, addDoc, deleteDoc, doc, onSnapshot, serverTimestamp } = await import(`${SDK}/firebase-firestore.js`);

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const spotsCol = collection(db, "spots");
  let unsub = null;

  store = {
    watch(cb) {
      unsub = onSnapshot(spotsCol,
        (snap) => cb(snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, creeLe: v.creeLe?.toMillis?.() }; })),
        (err) => {
          if (err.code === "permission-denied") showLogin("Ce compte n'est pas sur la liste des potes. Demande à Jimmy de t'ajouter.");
          else console.error(err);
        });
    },
    add: (spot) => addDoc(spotsCol, { ...spot, creeLe: serverTimestamp() }),
    remove: (id) => deleteDoc(doc(db, "spots", id)),
    logout: () => signOut(auth),
  };

  $("#btn-login").onclick = () =>
    signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => ($("#login-error").textContent = "Connexion impossible : " + e.message));

  onAuthStateChanged(auth, (u) => {
    user = u;
    unsub?.(); unsub = null;
    renderUser();
    if (u) { $("#login").hidden = true; store.watch(render); }
    else { render([]); showLogin(); }
  });
}

function showLogin(msg = "") {
  $("#login").hidden = false;
  $("#login-error").textContent = msg;
}

function renderUser() {
  const box = $("#user");
  box.innerHTML = "";
  if (!user) return;
  box.append(document.createTextNode(user.displayName || user.email || ""));
  if (store?.logout) {
    const b = document.createElement("button");
    b.className = "secondary";
    b.textContent = "Déconnexion";
    b.onclick = () => store.logout();
    box.append(b);
  }
}

// ---------- Affichage ----------
function popupHtml(s) {
  const mine = user && s.auteurUid === user.uid;
  return `<div class="popup">
    <h3>${esc(s.nom)}</h3>
    <div class="note">${etoiles(s.note)}</div>
    ${s.commentaire ? `<p>${esc(s.commentaire)}</p>` : ""}
    <div class="meta">par ${esc(s.auteur)}${s.creeLe ? " · " + date(s.creeLe) : ""}</div>
    ${mine ? `<button class="del" data-id="${esc(s.id)}">Supprimer</button>` : ""}
  </div>`;
}

function render(spots) {
  for (const m of markers.values()) m.remove();
  markers.clear();
  spots.sort((a, b) => b.note - a.note || (b.creeLe || 0) - (a.creeLe || 0));

  const list = $("#list");
  list.innerHTML = "";
  $("#count").textContent = spots.length ? `(${spots.length})` : "";
  if (!spots.length) list.innerHTML = '<li class="empty">Aucun spot pour l\'instant. À toi de jouer !</li>';

  for (const s of spots) {
    const m = L.marker([s.lat, s.lng], { icon: pinIcon }).addTo(map).bindPopup(popupHtml(s));
    markers.set(s.id, m);

    const li = document.createElement("li");
    li.innerHTML = `<div class="titre"><span>${esc(s.nom)}</span><span class="note">${etoiles(s.note)}</span></div>
      ${s.commentaire ? `<p class="com">${esc(s.commentaire)}</p>` : ""}
      <div class="meta">par ${esc(s.auteur)}${s.creeLe ? " · " + date(s.creeLe) : ""}</div>`;
    li.onclick = () => { map.setView([s.lat, s.lng], 17); m.openPopup(); };
    list.append(li);
  }
}

map.on("popupopen", (e) => {
  const btn = e.popup.getElement().querySelector(".del");
  if (btn) btn.onclick = async () => {
    if (!confirm("Supprimer ce spot ?")) return;
    map.closePopup();
    await store.remove(btn.dataset.id);
  };
});

// ---------- Ajout d'un spot ----------
const dialog = $("#form-dialog");
const form = $("#spot-form");
let pending = null;
let note = 3;

function setNote(n) {
  note = n;
  document.querySelectorAll("#stars button").forEach((b) => b.classList.toggle("on", +b.dataset.v <= n));
}
document.querySelectorAll("#stars button").forEach((b) => (b.onclick = () => setNote(+b.dataset.v)));

map.on("click", (e) => {
  if (!user) return;
  pending = e.latlng;
  form.reset();
  setNote(3);
  dialog.showModal();
  form.nom.focus();
});

$("#btn-cancel").onclick = () => dialog.close();

form.onsubmit = async (e) => {
  e.preventDefault();
  if (!pending) return;
  const nom = form.nom.value.trim();
  if (!nom) return;
  const spot = {
    nom,
    note,
    commentaire: form.commentaire.value.trim(),
    lat: pending.lat,
    lng: pending.lng,
    auteur: user.displayName || user.email || "Anonyme",
    auteurUid: user.uid,
  };
  dialog.close();
  pending = null;
  try { await store.add(spot); }
  catch (err) { alert("Impossible d'ajouter le spot : " + err.message); }
};
