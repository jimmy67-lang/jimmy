import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.0";
const STRASBOURG = [48.5839, 7.7455];
const DEMO = !firebaseConfig.apiKey || new URLSearchParams(location.search).has("demo");

const CATEGORIES = [
  { id: "bar", label: "Bar / resto", emoji: "🍺" },
  { id: "nature", label: "Nature", emoji: "🌳" },
  { id: "toilettes", label: "Toilettes", emoji: "🚻" },
  { id: "ruelle", label: "Ruelle", emoji: "🧱" },
  { id: "impasse", label: "Impasse", emoji: "🚧" },
  { id: "rue", label: "Pleine rue", emoji: "🏙️" },
  { id: "urgence", label: "Urgence", emoji: "🚨" },
  { id: "autre", label: "Autre", emoji: "💧" },
];
const catOf = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const NOTES_MIN = [0, 3, 4, 5];
const INFOS = [
  { id: "eclaire", label: "Éclairé", emoji: "💡" },
  { id: "discret", label: "Discret", emoji: "🤫" },
  { id: "h24", label: "Accessible 24h/24", emoji: "🕐" },
  { id: "cameras", label: "Caméras", emoji: "📹", alerte: true },
];
const infoOf = (id) => INFOS.find((i) => i.id === id);
const MOTIFS = [
  { id: "ferme", label: "Fermé / inaccessible", emoji: "🔒" },
  { id: "travaux", label: "En travaux", emoji: "🚧" },
  { id: "grille", label: "Grillé (surveillé, police…)", emoji: "👮" },
  { id: "sale", label: "Trop sale", emoji: "🤢" },
  { id: "disparu", label: "N'existe plus", emoji: "❌" },
];
const motifOf = (id) => MOTIFS.find((m) => m.id === id) || MOTIFS[0];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const etoiles = (n) => { const r = Math.round(n); return "★".repeat(r) + "☆".repeat(5 - r); };
const date = (ms) => (ms ? new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "");
const noteTxt = (n) => n.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const distTxt = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`);
const marche = (m) => { const min = Math.max(1, Math.round(m / 80)); return `${min} min à pied`; };
const initiales = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const couleur = (n) => (n >= 4 ? "#ffd400" : n >= 2.5 ? "#ff9f1c" : "#e5484d");
const niveau = (n) => (n >= 4 ? "" : n >= 2.5 ? "mid" : "low");

// Lien d'itinéraire à pied : Plans sur iPhone, Google Maps (navigation directe) ailleurs.
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
function lienItineraire(s) {
  return IOS
    ? `https://maps.apple.com/?daddr=${s.lat},${s.lng}&dirflg=w`
    : `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=walking&dir_action=navigate`;
}

// Réduit une photo (max 1280 px, JPEG) pour qu'elle tienne dans Firestore (< 300 Ko).
async function compresser(file) {
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i); i.onerror = () => rej(new Error("Image illisible"));
    i.src = URL.createObjectURL(file);
  });
  let max = 1280, q = 0.72, data;
  for (let essai = 0; essai < 6; essai++) {
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    data = c.toDataURL("image/jpeg", q);
    if (data.length < 300000) break;
    max *= 0.8; q = Math.max(0.5, q - 0.06);
  }
  URL.revokeObjectURL(img.src);
  if (data.length >= 390000) throw new Error("Photo trop lourde");
  return data;
}

function distance(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- État ----------
let user = null;
// Pseudos : uid -> pseudo. On n'affiche jamais le vrai nom Google aux autres.
let profils = new Map();
let profilsCharges = false;
const monPseudo = () => (user && profils.get(user.uid)) || null;
const nomDe = (uid, stocke) => profils.get(uid) || (DEMO ? stocke : null) || "Un pote";
const PSEUDO_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ0-9_.\- ]{3,20}$/;
const clePseudo = (p) => p.trim().toLowerCase();
let spots = [];
let avis = [];
let likes = [];
let signalements = [];
let position = null;
let selId = null;
let urgenceId = null;
const prefs = (() => { try { return JSON.parse(localStorage.getItem("spots-prefs")) || {}; } catch { return {}; } })();
const filtres = { cats: new Set(prefs.cats || CATEGORIES.map((c) => c.id)), min: prefs.min || 0, aimes: !!prefs.aimes, wc: prefs.wc !== false };
const savePrefs = () => { try { localStorage.setItem("spots-prefs", JSON.stringify({ cats: [...filtres.cats], min: filtres.min, aimes: filtres.aimes, wc: filtres.wc, theme: prefs.theme || "auto" })); } catch {} };

// ---------- Carte ----------
const map = L.map("map", { zoomControl: false, attributionControl: true, maxZoom: 19 }).setView(STRASBOURG, 14);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  className: "tuiles",
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Toilettes : Eurométropole de Strasbourg, OSM',
}).addTo(map);
const markers = new Map();
let meMarker = null, meCircle = null;
const mkIcon = (s, sel) => L.divIcon({
  className: "mk" + (sel ? " sel" : "") + (s.signale ? " signale" : ""),
  html: `<div style="--c:${couleur(s.moyenne)}"><span>${catOf(s.categorie).emoji}</span></div>`,
  iconSize: [42, 42], iconAnchor: [21, 46],
});

// ---------- Stockage (Firebase ou démo locale) ----------
let store;
let isAdmin = false;
let invitations = [];
let membres = [];
const inviteCode = (() => {
  const q = new URLSearchParams(location.search).get("invite");
  if (q) { try { sessionStorage.setItem("invite", q); } catch {} return q; }
  try { return sessionStorage.getItem("invite"); } catch { return null; }
})();
function oublierInvitation() {
  try { sessionStorage.removeItem("invite"); } catch {}
  if (location.search.includes("invite=")) history.replaceState(null, "", location.pathname + (DEMO ? "?demo" : ""));
}

if (DEMO) {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  let cbS = () => {}, cbA = () => {};
  const photoCbs = new Set();
  let reactCb = () => {};
  const emit = () => { likes = read("likes-demo"); signalements = read("signal-demo"); cbS(read("spots-demo")); cbA(read("avis-demo")); invitations = read("invit-demo"); membres = read("membres-demo"); renderPotes(); };
  user = { uid: "demo", displayName: "Mode démo", email: "demo@exemple.fr" };
  isAdmin = true;
  store = {
    watch(s, a) { cbS = s; cbA = a; emit(); },
    async addSpot(spot) { const id = crypto.randomUUID(); write("spots-demo", [...read("spots-demo"), { ...spot, id, creeLe: Date.now() }]); emit(); return id; },
    async removeSpot(id) {
      write("spots-demo", read("spots-demo").filter((s) => s.id !== id));
      write("photos-demo", read("photos-demo").filter((x) => x.spotId !== id));
      emit(); photoCbs.forEach((cb) => cb());
    },
    watchPhotos(spotId, cb) {
      const f = () => cb(read("photos-demo").filter((x) => x.spotId === spotId));
      photoCbs.add(f); f();
      return () => photoCbs.delete(f);
    },
    async addPhoto(spotId, data) {
      write("photos-demo", [...read("photos-demo"), { id: crypto.randomUUID(), spotId, data, auteur: monPseudo() || "Anonyme", auteurUid: user.uid, creeLe: Date.now() }]);
      photoCbs.forEach((cb) => cb());
    },
    async removePhoto(id) { write("photos-demo", read("photos-demo").filter((x) => x.id !== id)); photoCbs.forEach((cb) => cb()); },
    async setAvis(spotId, data) {
      const id = `${spotId}_${user.uid}`;
      write("avis-demo", [...read("avis-demo").filter((x) => x.id !== id), { ...data, id, spotId, auteurUid: user.uid, creeLe: Date.now() }]);
      emit();
    },
    async removeAvis(spotId) { write("avis-demo", read("avis-demo").filter((x) => x.id !== `${spotId}_${user.uid}`)); emit(); },
    async like(spotId, oui) {
      const id = `${spotId}_${user.uid}`;
      const rest = read("likes-demo").filter((x) => x.id !== id);
      write("likes-demo", oui ? [...rest, { id, spotId, auteurUid: user.uid, creeLe: Date.now() }] : rest); emit();
    },
    async signaler(spotId, data) {
      const id = `${spotId}_${user.uid}`;
      write("signal-demo", [...read("signal-demo").filter((x) => x.id !== id), { ...data, id, spotId, auteurUid: user.uid, creeLe: Date.now() }]); emit();
    },
    async removeSignalements(ids) { write("signal-demo", read("signal-demo").filter((x) => !ids.includes(x.id))); emit(); },
    async createInvitation(code, expire) { write("invit-demo", [...read("invit-demo"), { id: code, expire, creeLe: Date.now() }]); emit(); },
    async removeInvitation(code) { write("invit-demo", read("invit-demo").filter((x) => x.id !== code)); emit(); },
    async removeMembre(uid) { write("membres-demo", read("membres-demo").filter((x) => x.id !== uid)); emit(); },
    watchReactions(cb) { reactCb = cb; cb(read("reactions-demo")); return () => {}; },
    async react(cle, emoji) {
      const id = `${cle}_${user.uid}`;
      const rest = read("reactions-demo").filter((x) => x.id !== id);
      write("reactions-demo", emoji ? [...rest, { id, cle, emoji, auteurUid: user.uid, creeLe: Date.now() }] : rest);
      reactCb(read("reactions-demo"));
    },
    watchPhotosRecentes(cb) {
      const f = () => cb(read("photos-demo").sort((a, b) => b.creeLe - a.creeLe).slice(0, 6));
      photoCbs.add(f); f();
      return () => photoCbs.delete(f);
    },
    watchProfils(cb) {
      const f = () => cb(read("profils-demo"));
      f(); return () => {};
    },
    async setPseudo(pseudo) {
      const cle = clePseudo(pseudo);
      const tous = read("profils-demo");
      if (tous.some((x) => x.cle === cle && x.id !== user.uid)) throw Object.assign(new Error("pris"), { code: "pris" });
      write("profils-demo", [...tous.filter((x) => x.id !== user.uid), { id: user.uid, pseudo: pseudo.trim(), cle }]);
      for (const k of ["spots-demo", "avis-demo", "signal-demo", "photos-demo"])
        write(k, read(k).map((x) => (x.auteurUid === user.uid ? { ...x, auteur: pseudo.trim() } : x)));
      onProfils(read("profils-demo")); emit();
    },
  };
  oublierInvitation();
  // Attendre que tout le script soit chargé avant le premier affichage.
  setTimeout(() => { renderUser(); store.watchProfils(onProfils); store.watch(onSpots, onAvis); store.watchReactions(onReactions); });
} else {
  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const { initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } = await import(`${SDK}/firebase-auth.js`);
  const { getFirestore, collection, addDoc, deleteDoc, setDoc, doc, onSnapshot, serverTimestamp, Timestamp, query, where, getDocs, getDoc, writeBatch, updateDoc, orderBy, limit } = await import(`${SDK}/firebase-firestore.js`);

  const app = initializeApp(firebaseConfig);
  // Rester connecté : la session est gardée sur le téléphone (localStorage d'abord, plus fiable sur iPhone,
  // puis IndexedDB en secours) jusqu'à la déconnexion.
  const auth = initializeAuth(app, {
    persistence: [browserLocalPersistence, indexedDBLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  const db = getFirestore(app);
  const unsubs = [];
  const ms = (v) => v?.toMillis?.() ?? v;
  const toList = (snap) => snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, creeLe: ms(v.creeLe), expire: ms(v.expire), rejointLe: ms(v.rejointLe) }; });
  const onErr = (err) => {
    if (err.code === "permission-denied") showLogin(
      inviteCode ? "Cette invitation n'est plus valable. Demande un nouveau lien à Jimmy."
                 : "Tu n'es pas encore dans la bande. Demande un lien d'invitation à Jimmy.");
    else console.error(err);
  };

  store = {
    watch(s, a) {
      unsubs.push(onSnapshot(collection(db, "spots"), (snap) => s(toList(snap)), onErr));
      unsubs.push(onSnapshot(collection(db, "avis"), (snap) => a(toList(snap)), () => {}));
      unsubs.push(onSnapshot(collection(db, "likes"), (snap) => { likes = toList(snap); render(); }, () => {}));
      unsubs.push(onSnapshot(collection(db, "signalements"), (snap) => { signalements = toList(snap); render(); }, () => {}));
      unsubs.push(onSnapshot(collection(db, "membres"), (snap) => { membres = toList(snap); renderPotes(); }, () => {}));
      // Seul l'admin a le droit de lire les invitations : si ça passe, on est admin.
      unsubs.push(onSnapshot(collection(db, "invitations"),
        (snap) => { isAdmin = true; invitations = toList(snap); renderUser(); renderPotes(); },
        () => { isAdmin = false; renderUser(); }));
    },
    addSpot: async (spot) => (await addDoc(collection(db, "spots"), { ...spot, creeLe: serverTimestamp() })).id,
    async removeSpot(id) {
      // Supprimer aussi les photos du spot (celles qu'on a le droit de supprimer).
      const ph = await getDocs(query(collection(db, "photos"), where("spotId", "==", id))).catch(() => null);
      await Promise.allSettled((ph?.docs || []).map((d) => deleteDoc(d.ref)));
      await deleteDoc(doc(db, "spots", id));
    },
    watchPhotos: (spotId, cb) => onSnapshot(query(collection(db, "photos"), where("spotId", "==", spotId)), (snap) => cb(toList(snap)), () => cb([])),
    addPhoto: (spotId, data) => addDoc(collection(db, "photos"), { spotId, data, auteur: monPseudo() || "Anonyme", auteurUid: user.uid, creeLe: serverTimestamp() }),
    removePhoto: (id) => deleteDoc(doc(db, "photos", id)),
    setAvis: (spotId, data) => setDoc(doc(db, "avis", `${spotId}_${user.uid}`), { ...data, spotId, auteurUid: user.uid, creeLe: serverTimestamp() }),
    removeAvis: (spotId) => deleteDoc(doc(db, "avis", `${spotId}_${user.uid}`)),
    like: (spotId, oui) => oui
      ? setDoc(doc(db, "likes", `${spotId}_${user.uid}`), { spotId, auteurUid: user.uid, creeLe: serverTimestamp() })
      : deleteDoc(doc(db, "likes", `${spotId}_${user.uid}`)),
    signaler: (spotId, data) => setDoc(doc(db, "signalements", `${spotId}_${user.uid}`), { ...data, spotId, auteurUid: user.uid, creeLe: serverTimestamp() }),
    removeSignalements: (ids) => Promise.all(ids.map((id) => deleteDoc(doc(db, "signalements", id)))),
    createInvitation: (code, expire) => setDoc(doc(db, "invitations", code), { creeLe: serverTimestamp(), expire: Timestamp.fromMillis(expire), creePar: user.uid }),
    removeInvitation: (code) => deleteDoc(doc(db, "invitations", code)),
    removeMembre: (uid) => deleteDoc(doc(db, "membres", uid)),
    // Fil d'activité : réactions emoji (une par pote et par activité) et dernières photos.
    watchReactions: (cb) => onSnapshot(collection(db, "reactions"), (snap) => cb(toList(snap)), (e) => console.warn("Réactions indisponibles", e.code)),
    react: (cle, emoji) => emoji
      ? setDoc(doc(db, "reactions", `${cle}_${user.uid}`), { cle, emoji, auteurUid: user.uid, creeLe: serverTimestamp() })
      : deleteDoc(doc(db, "reactions", `${cle}_${user.uid}`)),
    watchPhotosRecentes: (cb) => onSnapshot(query(collection(db, "photos"), orderBy("creeLe", "desc"), limit(6)), (snap) => cb(toList(snap)), () => cb([])),
    watchProfils: (cb) => onSnapshot(collection(db, "profils"), (snap) => cb(toList(snap)), (e) => console.warn("Pseudos indisponibles", e.code)),
    // Réserve le pseudo (unique), met à jour le profil, puis remplace le vrai nom dans tes anciens spots, avis, photos et signalements.
    async setPseudo(pseudo) {
      pseudo = pseudo.trim();
      const cle = clePseudo(pseudo);
      const pris = await getDoc(doc(db, "pseudos", cle));
      if (pris.exists() && pris.data().uid !== user.uid) throw Object.assign(new Error("pris"), { code: "pris" });
      const ancien = await getDoc(doc(db, "profils", user.uid));
      const b = writeBatch(db);
      if (!pris.exists()) b.set(doc(db, "pseudos", cle), { uid: user.uid });
      if (ancien.exists() && ancien.data().cle && ancien.data().cle !== cle) b.delete(doc(db, "pseudos", ancien.data().cle));
      b.set(doc(db, "profils", user.uid), { pseudo, cle, majLe: serverTimestamp() });
      await b.commit();
      for (const col of ["spots", "avis", "photos", "signalements"]) {
        try {
          const mes = await getDocs(query(collection(db, col), where("auteurUid", "==", user.uid)));
          await Promise.all(mes.docs.filter((d) => d.data().auteur !== pseudo).map((d) => updateDoc(d.ref, { auteur: pseudo })));
        } catch (e) { console.warn("Nettoyage", col, e); }
      }
    },
    logout: () => signOut(auth),
  };

  $("#btn-login").onclick = () =>
    signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => ($("#login-error").textContent = "Connexion impossible : " + e.message));

  onAuthStateChanged(auth, async (u) => {
    user = u;
    isAdmin = false;
    while (unsubs.length) unsubs.pop()();
    renderUser();
    if (!u) { spots = []; avis = []; render(); showLogin(); return; }
    if (inviteCode) {
      // Rejoindre la bande avec le lien d'invitation (refusé si le lien est expiré ou supprimé, ou si on est déjà membre).
      try {
        await setDoc(doc(db, "membres", u.uid), {
          nom: u.displayName || u.email, email: u.email, photo: null, invite: inviteCode, rejointLe: serverTimestamp(),
        });
        toast("Bienvenue dans la bande 🎉");
        setTimeout(() => guideInstall(true), 1500);
      } catch {}
      oublierInvitation();
    }
    $("#login").hidden = true;
    profilsCharges = false;
    unsubs.push(store.watchProfils(onProfils));
    store.watch(onSpots, onAvis);
    unsubs.push(store.watchReactions(onReactions));
    if (photosFilStop) { photosFilStop(); photosFilStop = null; }
  });
}
if (inviteCode && !DEMO) $("#login-invite").hidden = false;

// ---------- Pseudo ----------
const pseudoDialog = $("#pseudo-dialog");
const pseudoForm = $("#pseudo-form");
let pseudoObligatoire = false;
function onProfils(list) {
  profils = new Map(list.map((p) => [p.id, p.pseudo]));
  const premier = !profilsCharges;
  profilsCharges = true;
  renderUser(); render(); renderPotes();
  if (premier && user && !profils.has(user.uid)) ouvrirPseudo(true);
}
function ouvrirPseudo(obligatoire) {
  pseudoObligatoire = obligatoire;
  $("#pseudo-titre").textContent = obligatoire ? "Choisis ton pseudo" : "Changer de pseudo";
  $("#pseudo-sub").textContent = obligatoire
    ? "Ton prénom et ton nom ne seront plus affichés. Les potes verront seulement ton pseudo, sur tes spots, tes avis, tes photos et au classement."
    : "Il remplacera l'ancien partout, y compris sur ce que tu as déjà posté.";
  $("#pseudo-annuler").style.display = obligatoire ? "none" : "";
  pseudoForm.pseudo.value = monPseudo() || "";
  $("#pseudo-error").textContent = "";
  $("#me-menu").hidden = true;
  if (!pseudoDialog.open) pseudoDialog.showModal();
  setTimeout(() => pseudoForm.pseudo.focus(), 50);
}
pseudoDialog.addEventListener("cancel", (e) => { if (pseudoObligatoire) e.preventDefault(); });
$("#pseudo-annuler").onclick = () => pseudoDialog.close();
$("#btn-pseudo").onclick = () => ouvrirPseudo(false);
pseudoForm.onsubmit = async (e) => {
  e.preventDefault();
  const v = pseudoForm.pseudo.value.trim().replace(/\s+/g, " ");
  const err = $("#pseudo-error");
  if (!PSEUDO_RE.test(v)) { err.textContent = "Entre 3 et 20 caractères : lettres, chiffres, espace, point, tiret ou _."; return; }
  if (v === monPseudo()) { pseudoDialog.close(); return; }
  const btn = $("#pseudo-ok"); btn.disabled = true; err.textContent = "";
  try {
    await store.setPseudo(v);
    profils.set(user.uid, v);
    pseudoDialog.close();
    renderUser(); render();
    toast(`Salut @${v} 👋`);
  } catch (ex) {
    err.textContent = ex.code === "pris" ? "Ce pseudo est déjà pris, essaie autre chose." : "Impossible d'enregistrer, réessaie.";
  } finally { btn.disabled = false; }
};

let cadre = false;
function onSpots(list) {
  spots = list;
  render();
  // Au premier chargement, cadrer la carte sur les spots (au-dessus du panneau).
  if (!cadre && spots.length && !position) {
    cadre = true;
    const b = L.latLngBounds(spots.map((s) => [s.lat, s.lng]));
    const bas = innerWidth < 900 ? innerHeight * 0.46 : 40, gauche = innerWidth < 900 ? 30 : 440;
    map.fitBounds(b, { paddingTopLeft: [gauche, 90], paddingBottomRight: [30, bas], maxZoom: 16 });
  }
}
function onAvis(list) { avis = list; render(); }

function showLogin(msg = "") {
  $("#login").hidden = false;
  $("#login-error").textContent = msg;
}

function renderUser() {
  const b = $("#btn-me");
  if (!user) { b.hidden = true; return; }
  b.hidden = false;
  const nom = monPseudo() || (DEMO ? user.displayName : "") || "";
  b.style.backgroundImage = ""; b.textContent = initiales(nom || "?");
  $("#me-name").textContent = nom ? `@${nom}` : "Pas encore de pseudo";
  $("#tab-moi-ico").textContent = nom ? initiales(nom) : "👤";
  $("#tab-moi-ico").classList.toggle("ini", !!nom);
  $("#btn-logout").hidden = !store?.logout;
  $("#btn-potes").hidden = !isAdmin;
}
$("#btn-logout").onclick = () => store.logout?.();

let toastT;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600);
}

// ---------- Calculs ----------
// La note d'un spot = moyenne de la note de son auteur et des avis des autres potes.
function enrichir(s) {
  const signaux = signalements.filter((x) => x.spotId === s.id).map((x) => ({ ...x, auteur: nomDe(x.auteurUid, x.auteur) })).sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0));
  const autres = avis.filter((a) => a.spotId === s.id && a.auteurUid !== s.auteurUid).map((a) => ({ ...a, auteur: nomDe(a.auteurUid, a.auteur) }));
  const notes = [s.note, ...autres.map((a) => a.note)];
  return {
    ...s,
    auteur: nomDe(s.auteurUid, s.auteur),
    categorie: catOf(s.categorie).id,
    infos: (s.infos || []).filter(infoOf),
    avis: autres.sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0)),
    moyenne: notes.reduce((x, y) => x + y, 0) / notes.length,
    nbNotes: notes.length,
    nbLikes: likes.filter((l) => l.spotId === s.id).length,
    jaime: !!user && likes.some((l) => l.spotId === s.id && l.auteurUid === user.uid),
    signaux,
    signale: signaux.length > 0,
    dist: position ? distance(position, s) : null,
  };
}
function visibles(all) { return all.filter((s) => filtres.cats.has(s.categorie) && s.moyenne >= filtres.min && (!filtres.aimes || s.jaime)); }

// ---------- Panneau du bas ----------
const sheet = $("#sheet");
function setSheet(state) {
  sheet.classList.remove("peek", "full", "min");
  sheet.classList.add(state);
  document.body.classList.toggle("sheet-full", state === "full");
  document.body.classList.toggle("sheet-min", state === "min");
  if (typeof majTabbar === "function") majTabbar();
}
const etatSheet = () => (sheet.classList.contains("full") ? "full" : sheet.classList.contains("min") ? "min" : "peek");
const decalageSheet = () => new DOMMatrix(getComputedStyle(sheet).transform).m42;
function finGlisse(dy, v, depuisContenu) {
  sheet.classList.remove("dragging"); sheet.style.transform = "";
  const cur = etatSheet();
  if (depuisContenu) {
    // Glisser vers le bas depuis le haut du contenu : fermer la fiche, sinon descendre le panneau.
    if (dy > 90 || v > 0.6) { if (selId) fermerDetail(); else setSheet(cur === "full" ? "peek" : "min"); }
    else setSheet(cur);
    return;
  }
  if (dy < -40 || v < -0.5) setSheet(cur === "min" ? "peek" : "full");
  else if (dy > 40 || v > 0.5) setSheet(cur === "full" ? "peek" : "min");
  else setSheet(cur);
}
(() => {
  const grab = $("#grab");
  let y0 = null, t0 = 0, moved = false, base = 0;
  grab.addEventListener("pointerdown", (e) => {
    y0 = e.clientY; t0 = Date.now(); moved = false;
    base = decalageSheet();
    grab.setPointerCapture(e.pointerId);
  });
  grab.addEventListener("pointermove", (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    if (Math.abs(dy) > 4) moved = true;
    if (!moved) return;
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${Math.max(0, base + dy)}px)`;
  });
  const end = (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0, v = dy / Math.max(1, Date.now() - t0);
    y0 = null;
    if (!moved) { sheet.classList.remove("dragging"); sheet.style.transform = ""; return setSheet(etatSheet() === "full" ? "peek" : "full"); }
    finGlisse(dy, v, false);
  };
  grab.addEventListener("pointerup", end);
  grab.addEventListener("pointercancel", end);
})();
// Tirer le contenu vers le bas quand il est déjà en haut : le panneau suit le doigt.
for (const v of ["#view-list", "#view-detail"]) {
  const el = $(v);
  let y0 = null, t0 = 0, base = 0, tire = false, dy = 0;
  el.addEventListener("touchstart", (e) => {
    if (el.scrollTop > 0 || e.touches.length > 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; t0 = Date.now(); base = decalageSheet(); tire = false; dy = 0;
  }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (!tire && (dy < 8 || el.scrollTop > 0)) { if (dy < 0) y0 = null; return; }
    tire = true;
    e.preventDefault();
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${Math.max(0, base + dy)}px)`;
  }, { passive: false });
  el.addEventListener("touchend", () => {
    if (y0 == null) return;
    y0 = null;
    if (tire) finGlisse(dy, dy / Math.max(1, Date.now() - t0), true);
  });
}
for (const v of ["#view-list", "#view-detail"]) $(v).addEventListener("scroll", (e) => { if (e.target.scrollTop > 30 && !sheet.classList.contains("full")) setSheet("full"); }, { passive: true });
map.on("click", () => { if (selId) fermerDetail(); else if (!sheet.classList.contains("min")) setSheet("min"); });
map.on("dragstart", () => { if (sheet.classList.contains("full")) setSheet("peek"); });

// ---------- Affichage ----------
function render() {
  const all = spots.map(enrichir);
  const vis = visibles(all);

  // Marqueurs
  for (const m of markers.values()) m.remove();
  markers.clear();
  for (const s of vis) {
    const m = L.marker([s.lat, s.lng], { icon: mkIcon(s, s.id === selId), zIndexOffset: s.id === selId ? 1000 : 0 }).addTo(map);
    m.on("click", (e) => { L.DomEvent.stopPropagation(e); ouvrirDetail(s.id); });
    markers.set(s.id, m);
  }

  // Liste
  if (position) vis.sort((a, b) => a.dist - b.dist);
  else vis.sort((a, b) => b.moyenne - a.moyenne || (b.creeLe || 0) - (a.creeLe || 0));
  $("#count").textContent = all.length ? `· ${vis.length}` : "";
  $("#sort-label").textContent = vis.length > 1 ? (position ? "les plus proches" : "les mieux notés") : "";

  const list = $("#list");
  if (!all.length) list.innerHTML = '<li class="empty"><div>🗺️</div>Aucun spot pour l\'instant.<br>Ajoute le premier !</li>';
  else if (!vis.length) list.innerHTML = '<li class="empty"><div>🔍</div>Aucun spot avec ces filtres.</li>';
  else list.innerHTML = vis.map((s) => `
    <li class="card" data-id="${esc(s.id)}">
      <div class="ico">${catOf(s.categorie).emoji}</div>
      <div class="txt"><b>${esc(s.nom)}</b><div class="meta">${s.dist != null ? `${distTxt(s.dist)} · ` : ""}${esc(catOf(s.categorie).label)}${s.infos.length ? " · " + s.infos.map((i) => infoOf(i).emoji).join("") : ""} · ${esc(s.auteur)}</div></div>
      <div class="score"><span class="pill ${niveau(s.moyenne)}">★ ${noteTxt(s.moyenne)}</span><small>${s.signale ? '<span class="warn">⚠️ signalé</span>' : `${s.nbLikes ? `${s.jaime ? "❤️" : "🤍"} ${s.nbLikes} · ` : ""}${s.nbNotes} avis`}</small></div>
    </li>`).join("");
  list.querySelectorAll(".card").forEach((li) => (li.onclick = () => ouvrirDetail(li.dataset.id, true)));

  renderNearest(vis);
  renderDuMois(all);
  renderClassement(all);
  renderFil();
  if (selId) renderDetail();
}

// Spot du mois : le mieux noté parmi ceux ajoutés ou notés ce mois-ci (au moins 2 notes si possible).
function renderDuMois(all) {
  const box = $("#du-mois");
  const now = new Date();
  const debut = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const actifs = all.filter((s) => (s.creeLe || 0) >= debut || s.avis.some((a) => (a.creeLe || 0) >= debut));
  const pool = actifs.filter((s) => s.nbNotes >= 2).length ? actifs.filter((s) => s.nbNotes >= 2) : actifs;
  const top = pool.sort((a, b) => b.moyenne - a.moyenne || b.nbNotes - a.nbNotes)[0];
  if (!top || all.length < 3) { box.innerHTML = ""; return; }
  box.innerHTML = `<button class="mois" data-id="${esc(top.id)}">
      <span class="trophee">🏆</span>
      <span><small>Spot de ${MOIS[now.getMonth()]}</small><b>${esc(top.nom)}</b><span>${catOf(top.categorie).emoji} ${esc(catOf(top.categorie).label)} · ★ ${noteTxt(top.moyenne)} · ${top.nbNotes} avis</span></span>
    </button>`;
  box.querySelector("button").onclick = () => ouvrirDetail(top.id, true);
}

function renderNearest(vis) {
  const box = $("#nearest");
  if (!position || !vis.length) { box.innerHTML = ""; return; }
  const proche = vis.reduce((a, b) => (b.dist < a.dist ? b : a));
  const coin = vis.filter((s) => s.dist <= 500).sort((a, b) => b.moyenne - a.moyenne)[0];
  const carte = (titre, s, alt) => `<button class="near${alt ? " alt" : ""}" data-id="${esc(s.id)}">
      <span class="ico">${catOf(s.categorie).emoji}</span><small>${titre}</small><b>${esc(s.nom)}</b><span>${distTxt(s.dist)} · ★ ${noteTxt(s.moyenne)}</span>
    </button>`;
  box.innerHTML = carte("Le plus proche", proche) + (coin && coin.id !== proche.id ? carte("Le mieux noté à 500 m", coin, true) : "");
  box.querySelectorAll(".near").forEach((b) => (b.onclick = () => ouvrirDetail(b.dataset.id, true)));
}

// ---------- Fiche d'un spot ----------
function ouvrirDetail(id, centrer) {
  selId = id;
  $("#view-list").hidden = true;
  $("#view-detail").hidden = false;
  $("#view-detail").scrollTop = 0;
  setSheet(innerWidth < 900 ? "peek" : "full");
  render();
  const s = spots.find((x) => x.id === id);
  if (s) {
    // Centrer le spot dans la partie visible de la carte (au-dessus du panneau).
    const z = Math.max(map.getZoom(), centrer ? 17 : map.getZoom());
    const decal = innerWidth < 900 ? innerHeight * 0.2 : 0;
    const p = map.project([s.lat, s.lng], z).add([innerWidth >= 900 ? -210 : 0, decal]);
    map.flyTo(map.unproject(p, z), z, { duration: 0.5 });
  }
}
function fermerDetail() {
  selId = null;
  arreterPhotos();
  finUrgence();
  $("#view-detail").hidden = true;
  $("#view-list").hidden = false;
  render();
}

function renderDetail() {
  const raw = spots.find((x) => x.id === selId);
  if (!raw) return fermerDetail();
  const s = enrichir(raw);
  const cat = catOf(s.categorie);
  const mine = user && s.auteurUid === user.uid;
  const monAvis = user && s.avis.find((a) => a.auteurUid === user.uid);
  const tous = [{ auteur: s.auteur, note: s.note, commentaire: s.commentaire, creeLe: s.creeLe, createur: true }, ...s.avis];
  $("#view-detail").innerHTML = `
    <div class="detail-top">
      <button class="back" id="btn-back" aria-label="Retour"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>
      <span class="tag">${cat.emoji} ${esc(cat.label)}</span>
    </div>
    <div class="detail-hero">
      <div class="ico">${cat.emoji}</div>
      <button class="like${s.jaime ? " on" : ""}" id="btn-like" aria-label="J'aime" aria-pressed="${s.jaime}"><span>${s.jaime ? "❤️" : "🤍"}</span><b>${s.nbLikes}</b></button>
      <div><h2>${esc(s.nom)}</h2><div class="meta">${s.dist != null ? `${distTxt(s.dist)} · ${marche(s.dist)}` : `Ajouté par ${esc(s.auteur)}`}</div></div>
    </div>
    ${urgenceId === s.id ? `<div class="urgence-banner">
        <div>🚨 Spot le plus rapide : <b>${s.dist != null ? marche(s.dist) : "tout près"}</b></div>
        ${urgenceDecompte > 0 ? `<div class="decompte">Itinéraire lancé dans <b>${urgenceDecompte}</b>…</div>
          <div class="row"><button class="btn ghost" id="btn-urg-stop">Rester ici</button><button class="btn danger-fill" id="btn-urg-go">🧭 Y aller</button></div>` : ""}
      </div>` : ""}
    ${s.signale ? `<div class="signal-banner">
        <b>⚠️ Signalé par ${s.signaux.length} pote${s.signaux.length > 1 ? "s" : ""}</b>
        ${s.signaux.map((x) => `<div>${motifOf(x.motif).emoji} ${esc(motifOf(x.motif).label)} <small>· ${esc(x.auteur)}${x.creeLe ? ", " + date(x.creeLe) : ""}</small>${x.commentaire ? `<br><i>« ${esc(x.commentaire)} »</i>` : ""}</div>`).join("")}
        ${isAdmin || s.signaux.some((x) => user && x.auteurUid === user.uid) ? `<button class="btn ghost petit" id="btn-resolu">✅ ${isAdmin ? "C'est réglé, retirer les signalements" : "Retirer mon signalement"}</button>` : ""}
      </div>` : ""}
    ${s.infos.length ? `<div class="tags">${s.infos.map((i) => { const x = infoOf(i); return `<span class="tag-info${x.alerte ? " alerte" : ""}">${x.emoji} ${esc(x.label)}</span>`; }).join("")}</div>` : ""}
    <div class="big-score">
      <b>${noteTxt(s.moyenne)}</b>
      <div><div class="st">${etoiles(s.moyenne)}</div><small>${s.nbNotes} avis de potes</small></div>
    </div>
    <div class="detail-actions">
      <a class="btn dark" href="${lienItineraire(s)}" target="_blank" rel="noopener" style="text-decoration:none">🧭 Y aller</a>
      ${mine
        ? `<button class="btn ghost danger" id="btn-del">Supprimer</button>`
        : `<button class="btn primary" id="btn-rate">${monAvis ? "✏️ Mon avis" : "⭐ Noter"}</button>`}
      ${!mine && isAdmin ? `<button class="btn link danger full" id="btn-del">Supprimer ce spot (admin)</button>` : ""}
    </div>
    <div class="photos">
      <div class="photos-head"><h3>Photos</h3>
        <label class="btn ghost petit">📷 Ajouter<input type="file" accept="image/*" id="photo-input" hidden></label></div>
      <div class="galerie" id="galerie"><span class="vide">Chargement…</span></div>
    </div>
    <div class="avis-list">
      <div class="photos-head"><h3>Avis</h3><button class="btn link petit signal-lien" id="btn-signaler">⚠️ Signaler un problème</button></div>
      ${tous.map((a) => `<div class="avis-item">
          <div class="av">${esc(initiales(a.auteur))}</div>
          <div><div class="who">${esc(a.auteur)}<span>${etoiles(a.note)}</span></div>
          ${a.commentaire ? `<p>${esc(a.commentaire)}</p>` : ""}
          <small>${a.createur ? "A ajouté ce spot" : "Avis"}${a.creeLe ? " · " + date(a.creeLe) : ""}</small></div>
        </div>`).join("")}
    </div>`;
  $("#btn-back").onclick = fermerDetail;
  $("#btn-like").onclick = async () => {
    try { await store.like(s.id, !s.jaime); if (!s.jaime) toast("❤️ Ajouté à tes spots aimés"); }
    catch (err) { toast("Impossible : " + err.message); }
  };
  $("#btn-signaler").onclick = () => ouvrirSignalement(s);
  $("#btn-resolu")?.addEventListener("click", async () => {
    const ids = s.signaux.filter((x) => isAdmin || x.auteurUid === user.uid).map((x) => x.id);
    try { await store.removeSignalements(ids); toast("Signalement retiré"); } catch (err) { toast(err.message); }
  });
  suivrePhotos(s.id);
  $("#photo-input").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    toast("Envoi de la photo…");
    try { await store.addPhoto(s.id, await compresser(f)); toast("Photo ajoutée 📸"); }
    catch (err) { toast("Photo impossible : " + err.message); }
  };
  $("#btn-urg-stop")?.addEventListener("click", stopDecompte);
  $("#btn-urg-go")?.addEventListener("click", () => lancerItineraire(s));
  $("#btn-rate")?.addEventListener("click", () => ouvrirAvis(s.id));
  $("#btn-del")?.addEventListener("click", async () => {
    if (!(await confirmer("Supprimer ce spot ?", "Ses avis disparaîtront aussi de la carte."))) return;
    const id = s.id;
    fermerDetail();
    try { await store.removeSpot(id); toast("Spot supprimé"); }
    catch (err) { toast("Suppression impossible : " + err.message); }
  });
}

function confirmer(titre, sous, ok = "Supprimer") {
  const d = $("#confirm-dialog");
  $("#confirm-title").textContent = titre;
  $("#confirm-sub").textContent = sous;
  $("#confirm-ok").textContent = ok;
  d.returnValue = "";
  d.showModal();
  return new Promise((res) => d.addEventListener("close", () => res(d.returnValue === "oui"), { once: true }));
}

// ---------- Filtres ----------
function renderChips() {
  const c = $("#chips");
  const tout = filtres.cats.size === CATEGORIES.length;
  c.innerHTML =
    `<button class="chip wc${filtres.wc ? " on" : ""}" data-wc>🚻 Toilettes publiques</button>` +
    `<button class="chip note${filtres.aimes ? " on" : ""}" data-aimes>${filtres.aimes ? "❤️" : "🤍"} Aimés</button>` +
    `<button class="chip note${filtres.min ? " on" : ""}" data-note>★ ${filtres.min ? filtres.min + (filtres.min < 5 ? "+" : "") : "Toutes notes"}</button>` +
    CATEGORIES.map((x) => `<button class="chip${!tout && filtres.cats.has(x.id) ? " on" : ""}" data-cat="${x.id}">${x.emoji} ${esc(x.label)}</button>`).join("");
  if (typeof majBoutonFiltres === "function") majBoutonFiltres();
  c.querySelector("[data-wc]").onclick = () => { filtres.wc = !filtres.wc; savePrefs(); renderChips(); afficherToilettes(); };
  c.querySelector("[data-aimes]").onclick = () => { filtres.aimes = !filtres.aimes; savePrefs(); renderChips(); render(); };
  c.querySelector("[data-note]").onclick = () => {
    filtres.min = NOTES_MIN[(NOTES_MIN.indexOf(filtres.min) + 1) % NOTES_MIN.length];
    savePrefs(); renderChips(); render();
  };
  c.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => {
    const id = b.dataset.cat;
    if (filtres.cats.size === CATEGORIES.length) filtres.cats = new Set([id]);
    else if (filtres.cats.has(id)) { filtres.cats.delete(id); if (!filtres.cats.size) filtres.cats = new Set(CATEGORIES.map((x) => x.id)); }
    else filtres.cats.add(id);
    savePrefs(); renderChips(); render();
  }));
}
renderChips();
const filtresDialog = $("#filtres-dialog");
function majBoutonFiltres() {
  const n = (filtres.cats.size !== CATEGORIES.length ? 1 : 0) + (filtres.min ? 1 : 0) + (filtres.aimes ? 1 : 0) + (filtres.wc ? 0 : 1);
  $("#btn-filtres").textContent = n ? `⚙️ Filtres · ${n}` : "⚙️ Filtres";
  $("#btn-filtres").classList.toggle("on", n > 0);
}
$("#btn-filtres").onclick = () => filtresDialog.showModal();
$("#btn-filtres-reset").onclick = () => {
  filtres.cats = new Set(CATEGORIES.map((x) => x.id)); filtres.min = 0; filtres.aimes = false; filtres.wc = true;
  savePrefs(); renderChips(); render(); afficherToilettes();
};
majBoutonFiltres();

// ---------- Toilettes publiques (données ouvertes, fichier statique) ----------
// Sources : Eurométropole de Strasbourg (accès gratuit) et OpenStreetMap. Mise à jour : outils/maj_toilettes.py
let toilettes = [];
// Regroupées en bulles quand on dézoome, pour ne pas noyer la carte.
const coucheWC = L.markerClusterGroup ? L.markerClusterGroup({
  maxClusterRadius: 80, disableClusteringAtZoom: 16, showCoverageOnHover: false, spiderfyOnMaxZoom: false,
  iconCreateFunction: (c) => L.divIcon({ className: "wc-cluster", html: `<div><span>WC</span><b>${c.getChildCount()}</b></div>`, iconSize: [34, 34] }),
}) : L.layerGroup();
const PRIX = {
  gratuit: { badge: "0€", cls: "gratuit", txt: "Gratuit", emoji: "✅" },
  payant: { badge: "€", cls: "payant", txt: "Payant", emoji: "💶" },
  inconnu: { badge: "?", cls: "inconnu", txt: "Prix non renseigné", emoji: "❔" },
};
const prixOf = (t) => (t.payant === true ? PRIX.payant : t.payant === false ? PRIX.gratuit : PRIX.inconnu);
const wcIcon = (t) => L.divIcon({
  className: "wc-mk",
  html: `<div class="wc-ico">WC</div><span class="wc-prix ${prixOf(t).cls}">${prixOf(t).badge}</span>`,
  iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14],
});
function popupWC(t) {
  const p = prixOf(t);
  const d = position ? distance(position, t) : null;
  const urg = urgenceWC === t.id ? `<div class="urgence-banner">
        <div>🚨 Toilettes les plus rapides : <b>${d != null ? marche(d) : "tout près"}</b></div>
        ${urgenceDecompte > 0 ? `<div class="decompte">Itinéraire lancé dans <b>${urgenceDecompte}</b>…</div>
          <div class="row"><button class="btn ghost petit" data-urg-stop>Rester ici</button><button class="btn danger-fill petit" data-urg-go>🧭 Y aller</button></div>` : ""}
      </div>` : "";
  return `<div class="wc-pop">${urg}
    <b>🚻 ${esc(t.nom)}</b>
    <div class="wc-tags"><span class="wc-prix-txt ${p.cls}">${p.emoji} ${p.txt}</span>${t.pmr ? '<span>♿ Accessible</span>' : ""}${t.horaires ? `<span>🕒 ${esc(t.horaires)}</span>` : ""}</div>
    ${t.adresse ? `<small>${esc(t.adresse)}</small>` : ""}
    ${d != null ? `<small>${distTxt(d)} · ${marche(d)}</small>` : ""}
    ${urgenceWC === t.id && urgenceDecompte > 0 ? "" : `<a class="btn dark petit" href="${esc(lienItineraire(t))}" target="_blank" rel="noopener">🧭 Y aller</a>`}
    <small class="wc-src">Toilettes publiques · ${t.source === "osm" ? "OpenStreetMap" : "Eurométropole de Strasbourg"}</small>
  </div>`;
}
const marqueursWC = new Map();
function afficherToilettes() {
  coucheWC.clearLayers(); marqueursWC.clear();
  if (!filtres.wc) { map.removeLayer(coucheWC); return; }
  for (const t of toilettes) marqueursWC.set(t.id, L.marker([t.lat, t.lng], { icon: wcIcon(t), zIndexOffset: -500, keyboard: false })
    .bindPopup(() => popupWC(t), { className: "wc-popup", maxWidth: 260, autoPanPaddingTopLeft: [12, 96], autoPanPaddingBottomRight: [12, 24] })
    .on("popupclose", () => { if (urgenceWC === t.id) finUrgence(); })
    .addTo(coucheWC));
  coucheWC.addTo(map);
}
fetch("toilettes.json").then((r) => r.json()).then((d) => { toilettes = d.toilettes || []; afficherToilettes(); }).catch(() => {});

// ---------- Géolocalisation ----------
let watchId = null, centrer = false;
const fabLoc = $("#btn-locate");
fabLoc.onclick = () => {
  if (!("geolocation" in navigator)) return toast("La localisation n'est pas disponible ici.");
  if (position) { map.flyTo([position.lat, position.lng], 17, { duration: 0.5 }); return; }
  centrer = true;
  fabLoc.classList.add("loading");
  watchId ??= navigator.geolocation.watchPosition(onPosition, (err) => {
    fabLoc.classList.remove("loading");
    navigator.geolocation.clearWatch(watchId); watchId = null;
    toast(err.code === 1 ? "Autorise la localisation dans ton navigateur." : "Position introuvable, réessaie dehors.");
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
};

function onPosition(p) {
  const first = !position;
  position = { lat: p.coords.latitude, lng: p.coords.longitude };
  const ll = [position.lat, position.lng];
  if (!meMarker) {
    meCircle = L.circle(ll, { radius: p.coords.accuracy, color: "#2f6bff", weight: 0, fillOpacity: 0.1, interactive: false }).addTo(map);
    meMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [18, 18] }), interactive: false, zIndexOffset: -100 }).addTo(map);
  } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(p.coords.accuracy); }
  fabLoc.classList.remove("loading");
  fabLoc.classList.add("on");
  if (first || centrer) { map.flyTo(ll, 16, { duration: 0.6 }); centrer = false; }
  render();
}

// ---------- Ajout d'un spot ----------
function makeStars(el) {
  el.innerHTML = [1, 2, 3, 4, 5].map((v) => `<button type="button" data-v="${v}" aria-label="${v} étoile${v > 1 ? "s" : ""}">★</button>`).join("");
  let val = 3;
  const set = (n) => { val = n; el.querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.v <= n)); };
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => set(+b.dataset.v)));
  set(3);
  return { get: () => val, set };
}

document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
document.querySelectorAll(".sheet-dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

const spotDialog = $("#form-dialog");
const spotForm = $("#spot-form");
const spotStars = makeStars(document.querySelector('.stars[data-for="spot"]'));
let categorie = "autre";
const catPick = $("#cat-pick");
catPick.innerHTML = CATEGORIES.map((c) => `<button type="button" data-cat="${c.id}">${c.emoji} ${esc(c.label)}</button>`).join("");
const setCat = (id) => { categorie = id; catPick.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.cat === id)); };
catPick.querySelectorAll("button").forEach((b) => (b.onclick = () => setCat(b.dataset.cat)));
const infosPick = $("#infos-pick");
infosPick.innerHTML = INFOS.map((i) => `<button type="button" data-info="${i.id}">${i.emoji} ${esc(i.label)}</button>`).join("");
const infosChoisies = new Set();
infosPick.querySelectorAll("button").forEach((b) => (b.onclick = () => {
  const id = b.dataset.info;
  infosChoisies.has(id) ? infosChoisies.delete(id) : infosChoisies.add(id);
  b.classList.toggle("on", infosChoisies.has(id));
}));
const resetInfos = () => { infosChoisies.clear(); infosPick.querySelectorAll("button").forEach((b) => b.classList.remove("on")); };
let photoAjout = null;
$("#spot-photo").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    photoAjout = await compresser(f);
    $("#spot-photo-apercu").src = photoAjout;
    $("#spot-photo-apercu").hidden = false;
    $("#spot-photo-label").textContent = "📷 Changer la photo";
  } catch (err) { toast(err.message); }
};
function resetPhotoAjout() {
  photoAjout = null; $("#spot-photo").value = "";
  $("#spot-photo-apercu").hidden = true; $("#spot-photo-label").textContent = "📷 Ajouter une photo";
}
let pending = null;

// Étape 1 : placer le spot avec le viseur au centre de la carte.
$("#btn-add").onclick = () => {
  if (!user) return;
  if (selId) fermerDetail();
  document.body.classList.add("placing");
  $("#crosshair").hidden = false;
  $("#place-bar").hidden = false;
  if (position) map.flyTo([position.lat, position.lng], 18, { duration: 0.5 });
  else if (map.getZoom() < 16) map.setZoom(16);
};
function finPlacement() {
  document.body.classList.remove("placing");
  $("#crosshair").hidden = true;
  $("#place-bar").hidden = true;
}
$("#btn-place-cancel").onclick = finPlacement;
$("#btn-place-ok").onclick = () => {
  pending = map.getCenter();
  finPlacement();
  spotForm.reset();
  spotStars.set(3);
  setCat("autre");
  resetInfos();
  resetPhotoAjout();
  spotDialog.showModal();
  setTimeout(() => spotForm.nom.focus(), 50);
};

spotForm.onsubmit = async (e) => {
  e.preventDefault();
  const nom = spotForm.nom.value.trim();
  if (!pending || !nom) return;
  const spot = {
    nom,
    categorie,
    infos: INFOS.map((i) => i.id).filter((id) => infosChoisies.has(id)),
    note: spotStars.get(),
    commentaire: spotForm.commentaire.value.trim(),
    lat: pending.lat,
    lng: pending.lng,
    auteur: monPseudo() || "Anonyme",
    auteurUid: user.uid,
  };
  spotDialog.close();
  pending = null;
  const photo = photoAjout;
  try {
    const id = await store.addSpot(spot);
    if (photo) { try { await store.addPhoto(id, photo); } catch { toast("Spot ajouté, mais la photo n'est pas passée"); return; } }
    toast("Spot ajouté 🎉");
  }
  catch (err) { toast("Impossible d'ajouter le spot : " + err.message); }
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
  const data = { note: avisStars.get(), commentaire: avisForm.commentaire.value.trim(), auteur: monPseudo() || "Anonyme" };
  const id = avisSpot;
  avisDialog.close();
  try { await store.setAvis(id, data); toast("Avis enregistré"); }
  catch (err) { toast("Impossible d'enregistrer ton avis : " + err.message); }
};

$("#btn-avis-del").onclick = async () => {
  const id = avisSpot;
  avisDialog.close();
  try { await store.removeAvis(id); toast("Avis retiré"); }
  catch (err) { toast("Impossible de retirer ton avis : " + err.message); }
};

// ---------- Fil d'activité ----------
const EMOJIS = ["🔥", "😂", "💦", "👏", "🤢"];
let reactions = [];
let photosFil = [];
let photosFilStop = null;
let segment = "fil";
const cleVu = () => `fil-vu-${user?.uid || "?"}`;
function dernierVu() {
  let v = Number(localStorage.getItem(cleVu()));
  if (!v) { v = Date.now() - 24 * 3600e3; try { localStorage.setItem(cleVu(), String(v)); } catch {} }
  return v;
}
function onReactions(list) { reactions = list; renderFil(); }
const ilya = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  const j = Math.floor(s / 86400);
  return j < 7 ? `il y a ${j} j` : new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};
function evenements() {
  const parId = new Map(spots.map((s) => [s.id, s]));
  const ev = [];
  const t = (x) => x.creeLe || Date.now();
  for (const s of spots) ev.push({ cle: `s_${s.id}`, type: "spot", uid: s.auteurUid, nom: s.auteur, t: t(s), spot: s });
  for (const a of avis) {
    const s = parId.get(a.spotId);
    if (s && s.auteurUid !== a.auteurUid) ev.push({ cle: `a_${a.id}`, type: "avis", uid: a.auteurUid, nom: a.auteur, t: t(a), spot: s, note: a.note, com: a.commentaire });
  }
  for (const l of likes) {
    const s = parId.get(l.spotId);
    if (s) ev.push({ cle: `l_${l.id}`, type: "like", uid: l.auteurUid, t: t(l), spot: s });
  }
  for (const p of photosFil) {
    const s = parId.get(p.spotId);
    if (s) ev.push({ cle: `p_${p.id}`, type: "photo", uid: p.auteurUid, nom: p.auteur, t: t(p), spot: s, img: p.data });
  }
  return ev.sort((a, b) => b.t - a.t).slice(0, 40);
}
function nouveautes() {
  if (!user) return 0;
  const vu = dernierVu();
  const ev = evenements();
  const miens = new Set(ev.filter((e) => e.uid === user.uid).map((e) => e.cle));
  return ev.filter((e) => e.uid !== user.uid && e.t > vu).length
    + reactions.filter((r) => r.auteurUid !== user.uid && miens.has(r.cle) && (r.creeLe || 0) > vu).length;
}
const filVisible = () => paneCourant === "classement" && segment === "fil" && !sheet.classList.contains("min") && !selId;
function marquerVu() { try { localStorage.setItem(cleVu(), String(Date.now())); } catch {} majBadge(); }
function majBadge() {
  const n = nouveautes();
  const b = $("#tab-badge");
  b.hidden = !n;
  b.textContent = n > 9 ? "9+" : n;
}
let toastNouveautes = false;
function renderFil() {
  const ul = $("#fil");
  if (!ul || !user) return;
  const ev = evenements();
  const vu = dernierVu();
  const texte = (e) => {
    const a = e.uid === user.uid ? "as" : "a";
    const lien = `<a data-open="${esc(e.spot.id)}">${esc(e.spot.nom)}</a>`;
    if (e.type === "spot") return `${a} ajouté ${lien} ${catOf(e.spot.categorie).emoji}`;
    if (e.type === "avis") return `${a} noté ${lien} <span class="pill ${niveau(e.note)}">★ ${e.note}</span>${e.com ? `<q>${esc(e.com)}</q>` : ""}`;
    if (e.type === "like") return `${a} liké ${lien} ❤️`;
    return `${a} ajouté une photo de ${lien}<img src="${e.img}" alt="" loading="lazy">`;
  };
  ul.innerHTML = !ev.length
    ? '<li class="empty"><div>🔔</div>Rien pour l\'instant.<br>Les spots, avis, likes et photos des potes apparaîtront ici.</li>'
    : ev.map((e) => {
        const qui = e.uid === user.uid ? "Tu" : nomDe(e.uid, e.nom);
        const rs = reactions.filter((r) => r.cle === e.cle);
        const mien = rs.find((r) => r.auteurUid === user.uid)?.emoji;
        return `<li class="ev${e.uid !== user.uid && e.t > vu ? " neuf" : ""}">
          <span class="av">${esc(initiales(qui))}</span>
          <div class="ev-c">
            <p><b>${esc(qui)}</b> ${texte(e)}</p>
            <small>${ilya(e.t)}</small>
            <div class="reacts" data-cle="${esc(e.cle)}">${EMOJIS.map((em) => {
              const n = rs.filter((r) => r.emoji === em).length;
              return `<button class="${mien === em ? "on" : ""}${n ? "" : " vide"}" data-em="${em}">${em}${n ? `<span>${n}</span>` : ""}</button>`;
            }).join("")}</div>
          </div></li>`;
      }).join("");
  ul.querySelectorAll("[data-open]").forEach((a) => (a.onclick = () => ouvrirDetail(a.dataset.open, true)));
  ul.querySelectorAll(".reacts button").forEach((b) => (b.onclick = async () => {
    const cle = b.parentElement.dataset.cle;
    const mien = reactions.find((r) => r.cle === cle && r.auteurUid === user.uid)?.emoji;
    try { await store.react(cle, mien === b.dataset.em ? null : b.dataset.em); if (navigator.vibrate) navigator.vibrate(10); }
    catch { toast("Les réactions ne sont pas encore activées (règles Firebase à mettre à jour)."); }
  }));
  if (filVisible()) marquerVu(); else majBadge();
  // À l'ouverture de l'app : petit résumé des nouveautés.
  if (!toastNouveautes && spots.length) {
    toastNouveautes = true;
    setTimeout(() => { const n = nouveautes(); if (n && !filVisible()) toast(`${n} nouveauté${n > 1 ? "s" : ""} chez les potes 👀 (onglet Activité)`); }, 2500);
  }
}
function ouvrirFil() {
  if (!photosFilStop && store?.watchPhotosRecentes) photosFilStop = store.watchPhotosRecentes((l) => { photosFil = l; renderFil(); });
  renderFil();
}
function choisirSegment(nom) {
  segment = nom;
  $("#seg-fil").classList.toggle("on", nom === "fil");
  $("#seg-classement").classList.toggle("on", nom === "classement");
  $("#fil-box").hidden = nom !== "fil";
  $("#classement-box").hidden = nom !== "classement";
  if (nom === "fil") renderFil();
}
$("#seg-fil").onclick = () => choisirSegment("fil");
$("#seg-classement").onclick = () => choisirSegment("classement");
setInterval(() => { if (filVisible()) renderFil(); }, 60000);

// ---------- Barre d'onglets (en bas, à portée de pouce) ----------
let paneCourant = "spots";
function majTabbar() {
  const actif = sheet.classList.contains("min") ? "carte" : paneCourant;
  document.querySelectorAll("#tabbar [data-tab]").forEach((x) => x.classList.toggle("on", x.dataset.tab === actif));
}
function afficherPane(nom) {
  paneCourant = nom;
  for (const n of ["spots", "classement", "moi"]) $(`#pane-${n}`).hidden = n !== nom;
  $("#view-list").scrollTop = 0;
  if (nom === "classement") ouvrirFil();
}
document.querySelectorAll("#tabbar [data-tab]").forEach((b) => (b.onclick = () => {
  const tab = b.dataset.tab;
  if (selId) fermerDetail();
  if (tab === "carte") { setSheet("min"); return; }
  const deja = paneCourant === tab && !sheet.classList.contains("min");
  afficherPane(tab);
  setSheet(tab === "spots" ? (deja && !sheet.classList.contains("full") ? "full" : "peek") : "full");
}));
$("#fab-add").onclick = () => $("#btn-add").click();
majTabbar();
// Raccourci « Urgence » (appui long sur l'icône de l'app, Android) : ouvre directement le choix d'urgence.
if (new URLSearchParams(location.search).has("urgence")) {
  history.replaceState(null, "", location.pathname + (DEMO ? "?demo" : ""));
  setTimeout(() => $("#btn-urgence").click(), 1200);
}
if (new URLSearchParams(location.search).has("ajouter")) {
  history.replaceState(null, "", location.pathname + (DEMO ? "?demo" : ""));
  setTimeout(() => $("#btn-add").click(), 1200);
}

// ---------- Classement et badges ----------
const BADGES = [
  { id: "premier", emoji: "🐣", label: "Premier jet", test: (p) => p.spots.length >= 1 },
  { id: "explo", emoji: "🧭", label: "Explorateur (5 spots)", test: (p) => p.spots.length >= 5 },
  { id: "carto", emoji: "🗺️", label: "Cartographe (15 spots)", test: (p) => p.spots.length >= 15 },
  { id: "critique", emoji: "🗣️", label: "Critique (5 avis)", test: (p) => p.nbAvis >= 5 },
  { id: "nuit", emoji: "🦉", label: "Noctambule", test: (p) => p.spots.some((s) => { const h = new Date(s.creeLe || 0).getHours(); return s.creeLe && (h >= 22 || h < 5); }) },
  { id: "urgence", emoji: "🚑", label: "Urgentiste", test: (p) => p.spots.some((s) => s.categorie === "urgence") },
  { id: "ruelles", emoji: "🐀", label: "Rat des ruelles", test: (p) => p.spots.filter((s) => s.categorie === "ruelle" || s.categorie === "impasse").length >= 3 },
  { id: "populaire", emoji: "💖", label: "Populaire (10 ❤️ reçus)", test: (p) => p.nbLikes >= 10 },
  { id: "vigie", emoji: "🔦", label: "Vigie (a signalé un spot)", test: (p) => signalements.some((x) => x.auteurUid === p.uid) },
  { id: "gout", emoji: "👑", label: "Bon goût (un spot à 4,5+)", test: (p) => p.spots.some((s) => s.moyenne >= 4.5 && s.nbNotes >= 3) },
];

// ---------- Grades (selon les points du classement) ----------
const GRADES = [
  { min: 0, emoji: "💧", nom: "Goutte d'eau" },
  { min: 20, emoji: "🚰", nom: "Petit robinet" },
  { min: 50, emoji: "🌿", nom: "Arroseur de buissons" },
  { min: 100, emoji: "🧱", nom: "Tagueur de murs" },
  { min: 180, emoji: "🌊", nom: "Débit de fleuve" },
  { min: 300, emoji: "🚒", nom: "Lance à incendie" },
  { min: 450, emoji: "🗺️", nom: "Cartographe de la vessie" },
  { min: 700, emoji: "👑", nom: "Empereur de la Pisse" },
];
const gradeDe = (pts) => { let i = 0; while (i + 1 < GRADES.length && pts >= GRADES[i + 1].min) i++; return { ...GRADES[i], i, suivant: GRADES[i + 1] }; };
let gradeVu = null;
function renderMonGrade(pts) {
  const box = $("#mon-grade");
  if (!box || !user) return;
  const g = gradeDe(pts);
  const pct = g.suivant ? Math.round(((pts - g.min) / (g.suivant.min - g.min)) * 100) : 100;
  box.innerHTML = `<div class="grade-top"><span class="grade-emoji">${g.emoji}</span><div><small>Ton grade · ${pts} pts</small><b>${esc(g.nom)}</b></div></div>
    <div class="grade-barre"><span style="width:${pct}%"></span></div>
    <small>${g.suivant ? `Encore <b>${g.suivant.min - pts} pts</b> pour devenir ${g.suivant.emoji} ${esc(g.suivant.nom)}` : "Grade maximum atteint, respect 🫡"}</small>`;
  // Montée de grade : petite fête.
  const cle = `grade-${user.uid}`;
  const avant = Number(localStorage.getItem(cle));
  if (gradeVu === null) gradeVu = Number.isFinite(avant) && localStorage.getItem(cle) !== null ? avant : g.i;
  if (g.i > gradeVu) toast(`Nouveau grade : ${g.emoji} ${g.nom} !`);
  gradeVu = g.i;
  try { localStorage.setItem(cle, String(g.i)); } catch {}
}

function renderClassement(all) {
  const potes = new Map();
  const get = (uid, nom) => {
    if (!potes.has(uid)) potes.set(uid, { uid, nom, spots: [], nbAvis: 0, nbLikes: 0 });
    const p = potes.get(uid);
    if (nom) p.nom = nom;
    return p;
  };
  for (const s of all) get(s.auteurUid, s.auteur).spots.push(s);
  for (const a of avis) if (spots.some((s) => s.id === a.spotId && s.auteurUid !== a.auteurUid)) get(a.auteurUid, nomDe(a.auteurUid, a.auteur)).nbAvis++;
  for (const p of potes.values()) p.nbLikes = p.spots.reduce((n, s) => n + s.nbLikes - (s.jaime && p.uid === user?.uid ? 1 : 0), 0);
  const liste = [...potes.values()].map((p) => {
    const badges = BADGES.filter((b) => b.test(p));
    return { ...p, badges, points: p.spots.length * 10 + p.nbAvis * 3 + p.nbLikes * 2 + badges.length * 5 };
  }).sort((a, b) => b.points - a.points);

  renderMonGrade(liste.find((p) => user && p.uid === user.uid)?.points || 0);
  const medaille = ["🥇", "🥈", "🥉"];
  $("#classement-list").innerHTML = !liste.length
    ? '<div class="empty"><div>🏆</div>Personne au classement pour l\'instant.<br>Ajoute un spot pour ouvrir le bal !</div>'
    : `<p class="bareme">10 pts par spot · 3 pts par avis · 2 pts par ❤️ reçu · 5 pts par badge</p>
      <ol class="classement">${liste.map((p, i) => `
        <li class="${user && p.uid === user.uid ? "moi" : ""}">
          <span class="rang">${medaille[i] || i + 1}</span>
          <span class="av">${esc(initiales(p.nom))}</span>
          <span class="qui"><b>${esc(p.nom)}${user && p.uid === user.uid ? " (toi)" : ""}</b>
            <span class="grade-tag">${gradeDe(p.points).emoji} ${esc(gradeDe(p.points).nom)}</span>
            <small>${p.spots.length} spot${p.spots.length > 1 ? "s" : ""} · ${p.nbAvis} avis · ${p.nbLikes} ❤️</small>
            <span class="badges">${p.badges.map((b) => `<span title="${esc(b.label)}">${b.emoji}</span>`).join("")}</span></span>
          <span class="pts">${p.points}<small>pts</small></span>
        </li>`).join("")}</ol>
      <h3 class="badges-titre">Les grades</h3>
      <ul class="badges-liste">${GRADES.map((g) => `<li><span>${g.emoji}</span>${esc(g.nom)} · ${g.min} pts</li>`).join("")}</ul>
      <h3 class="badges-titre">Les badges</h3>
      <ul class="badges-liste">${BADGES.map((b) => `<li><span>${b.emoji}</span>${esc(b.label)}</li>`).join("")}</ul>`;
}

// ---------- Photos ----------
let photosSpot = null, photosUnsub = null, photos = [];
function suivrePhotos(spotId) {
  if (photosSpot !== spotId) {
    photosUnsub?.(); photos = []; photosSpot = spotId;
    photosUnsub = store.watchPhotos(spotId, (list) => { photos = list.sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0)); renderGalerie(); });
  }
  renderGalerie();
}
function arreterPhotos() { photosUnsub?.(); photosUnsub = null; photosSpot = null; photos = []; }
function renderGalerie() {
  const g = document.getElementById("galerie");
  if (!g) return;
  g.innerHTML = photos.length
    ? photos.map((p, i) => `<button class="vignette" data-i="${i}"><img src="${esc(p.data)}" alt="Photo de ${esc(nomDe(p.auteurUid, p.auteur))}" loading="lazy"></button>`).join("")
    : '<span class="vide">Pas encore de photo. Sois le premier !</span>';
  g.querySelectorAll(".vignette").forEach((b) => (b.onclick = () => voirPhoto(+b.dataset.i)));
}
const visionneuse = $("#photo-dialog");
let photoIdx = 0;
function voirPhoto(i) {
  photoIdx = (i + photos.length) % photos.length;
  const p = photos[photoIdx];
  $("#photo-grande").src = p.data;
  $("#photo-legende").textContent = `${nomDe(p.auteurUid, p.auteur)}${p.creeLe ? " · " + date(p.creeLe) : ""}`;
  $("#btn-photo-del").hidden = !(user && (p.auteurUid === user.uid || isAdmin));
  $("#photo-prev").hidden = $("#photo-next").hidden = photos.length < 2;
  if (!visionneuse.open) visionneuse.showModal();
}
$("#photo-prev").onclick = () => voirPhoto(photoIdx - 1);
$("#photo-next").onclick = () => voirPhoto(photoIdx + 1);
$("#photo-close").onclick = () => visionneuse.close();
visionneuse.addEventListener("click", (e) => { if (e.target === visionneuse) visionneuse.close(); });
$("#btn-photo-del").onclick = async () => {
  const p = photos[photoIdx];
  visionneuse.close();
  if (!(await confirmer("Supprimer cette photo ?", "Elle disparaîtra pour tous les potes."))) return;
  try { await store.removePhoto(p.id); toast("Photo supprimée"); } catch (err) { toast(err.message); }
};

// ---------- Mode nuit ----------
// Auto : sombre de 17 h à 7 h à l'heure d'hiver, de 20 h à 7 h à l'heure d'été
// (on suit le changement d'heure du téléphone). Sinon clair ou sombre au choix.
function heureEte(d = new Date()) {
  const an = d.getFullYear();
  const hiver = Math.max(new Date(an, 0, 1).getTimezoneOffset(), new Date(an, 6, 1).getTimezoneOffset());
  return d.getTimezoneOffset() < hiver;
}
function debutNuit() { return heureEte() ? 20 : 17; }
const THEMES = { auto: () => `🌗 Thème : auto (nuit à ${debutNuit()} h)`, clair: "☀️ Thème : clair", sombre: "🌙 Thème : sombre" };
function appliquerTheme() {
  const t = prefs.theme || "auto";
  const h = new Date().getHours();
  const sombre = t === "sombre" || (t === "auto" && (h >= debutNuit() || h < 7));
  document.documentElement.dataset.theme = sombre ? "sombre" : "clair";
  document.querySelector('meta[name="theme-color"]').content = sombre ? "#14161f" : "#ffd400";
  $("#btn-theme").textContent = typeof THEMES[t] === "function" ? THEMES[t]() : THEMES[t];
}
$("#btn-theme").onclick = (e) => {
  e.stopPropagation();
  const ordre = ["auto", "sombre", "clair"];
  prefs.theme = ordre[(ordre.indexOf(prefs.theme || "auto") + 1) % ordre.length];
  savePrefs(); appliquerTheme();
};
appliquerTheme();
setInterval(appliquerTheme, 60000);

// ---------- Signalement ----------
const signalDialog = $("#signal-dialog");
let signalSpot = null, motifChoisi = "ferme";
$("#motif-pick").innerHTML = MOTIFS.map((m) => `<button type="button" data-motif="${m.id}">${m.emoji} ${esc(m.label)}</button>`).join("");
const setMotif = (id) => { motifChoisi = id; document.querySelectorAll("#motif-pick button").forEach((b) => b.classList.toggle("on", b.dataset.motif === id)); };
document.querySelectorAll("#motif-pick button").forEach((b) => (b.onclick = () => setMotif(b.dataset.motif)));
function ouvrirSignalement(s) {
  signalSpot = s.id;
  const mien = s.signaux.find((x) => user && x.auteurUid === user.uid);
  $("#signal-form").reset();
  setMotif(mien?.motif || "ferme");
  $("#signal-form").commentaire.value = mien?.commentaire || "";
  $("#signal-spot").textContent = s.nom;
  signalDialog.showModal();
}
$("#signal-form").onsubmit = async (e) => {
  e.preventDefault();
  const id = signalSpot;
  const data = { motif: motifChoisi, commentaire: $("#signal-form").commentaire.value.trim(), auteur: monPseudo() || "Anonyme" };
  signalDialog.close();
  try { await store.signaler(id, data); toast("Merci, les potes sont prévenus ⚠️"); }
  catch (err) { toast("Signalement impossible : " + err.message); }
};

// ---------- Mode urgence ----------
let urgenceLigne = null;
let urgenceDecompte = 0, urgenceTimer = null;
let urgenceWC = null;
function stopDecompte() {
  clearInterval(urgenceTimer); urgenceTimer = null; urgenceDecompte = 0;
  if (selId) renderDetail();
  majPopupUrgence();
}
// Rafraîchit le compte à rebours dans la bulle des toilettes choisies.
function majPopupUrgence() {
  const t = urgenceWC && toilettes.find((x) => x.id === urgenceWC);
  const m = t && marqueursWC.get(t.id);
  if (!m) return;
  m.setPopupContent(popupWC(t));
  const el = m.getPopup()?.getElement();
  el?.querySelector("[data-urg-stop]")?.addEventListener("click", stopDecompte);
  el?.querySelector("[data-urg-go]")?.addEventListener("click", () => lancerItineraire(t));
}
const PENALITE_PRIX = (t) => (t.payant === true ? 150 : t.payant == null ? 60 : 0); // on préfère le gratuit
function meilleurWC(pos) {
  const c = toilettes.map((t) => ({ t, d: distance(pos, t) })).filter((x) => x.d <= 1500);
  if (!c.length) return null;
  return c.reduce((a, b) => (b.d + PENALITE_PRIX(b.t) < a.d + PENALITE_PRIX(a.t) ? b : a));
}
function meilleurSpot() {
  // Tous les spots, sans filtres. Score = note moyenne, pénalisée par la distance (1 étoile par 200 m).
  const cands = spots.map(enrichir).filter((s) => s.dist <= 1500 && !s.signale);
  if (!cands.length) return null;
  return cands.reduce((a, b) => (b.moyenne - b.dist / 200 > a.moyenne - a.dist / 200 ? b : a));
}
function demarrerDecompte(cible, pos, rendu) {
  urgenceLigne?.remove();
  urgenceLigne = L.polyline([[pos.lat, pos.lng], [cible.lat, cible.lng]], { color: "#e5484d", weight: 5, dashArray: "2 10", lineCap: "round", interactive: false }).addTo(map);
  // Compte à rebours de 3 secondes puis lancement de l'itinéraire à pied.
  urgenceDecompte = 3;
  rendu();
  clearInterval(urgenceTimer);
  urgenceTimer = setInterval(() => {
    urgenceDecompte--;
    if (urgenceDecompte <= 0) { lancerItineraire(cible); return; }
    rendu();
  }, 1000);
}
function lancerItineraire(s) {
  stopDecompte();
  // Même onglet : pas bloqué par le navigateur, et le téléphone propose d'ouvrir l'app de cartes.
  location.href = lienItineraire(s);
}
function finUrgence() {
  clearInterval(urgenceTimer); urgenceTimer = null; urgenceDecompte = 0;
  urgenceId = null; urgenceWC = null;
  urgenceLigne?.remove(); urgenceLigne = null;
}
function attendrePosition() {
  if (position) return Promise.resolve(position);
  return new Promise((res, rej) => {
    if (!("geolocation" in navigator)) return rej(new Error("indispo"));
    navigator.geolocation.getCurrentPosition((p) => { onPosition(p); res(position); }, rej, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    if (watchId == null) watchId = navigator.geolocation.watchPosition(onPosition, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
  });
}
const urgDialog = $("#urgence-dialog");
$("#btn-urgence").onclick = async () => {
  const fab = $("#btn-urgence");
  fab.classList.add("loading");
  let pos;
  try { pos = await attendrePosition(); }
  catch { fab.classList.remove("loading"); return toast("Active la localisation pour le mode urgence."); }
  fab.classList.remove("loading");
  const wc = meilleurWC(pos), spot = meilleurSpot();
  $("#urg-wc-sub").textContent = wc ? `${prixOf(wc.t).txt} · ${distTxt(wc.d)} · ${marche(wc.d)}` : "Aucune à moins de 1,5 km";
  $("#urg-street-sub").textContent = spot ? `${spot.nom} · ★ ${noteTxt(spot.moyenne)} · ${marche(spot.dist)}` : "Aucun spot à moins de 1,5 km";
  urgDialog.querySelector('[value="wc"]').disabled = !wc;
  urgDialog.querySelector('[value="street"]').disabled = !spot;
  urgDialog.returnValue = "";
  urgDialog.onclose = () => {
    const choix = urgDialog.returnValue;
    if (choix === "wc" && wc) urgenceToilettes(wc.t, pos);
    else if (choix === "street" && spot) urgenceStreet(spot, pos);
  };
  urgDialog.showModal();
};
function urgenceStreet(best, pos) {
  ouvrirDetail(best.id);
  urgenceId = best.id;
  demarrerDecompte(best, pos, renderDetail);
  const b = L.latLngBounds([[pos.lat, pos.lng], [best.lat, best.lng]]);
  map.flyToBounds(b, { paddingTopLeft: [40, 100], paddingBottomRight: [40, innerWidth < 900 ? innerHeight * 0.48 : 40], maxZoom: 18, duration: 0.6 });
}
function urgenceToilettes(t, pos) {
  if (selId) fermerDetail();
  if (!filtres.wc) { filtres.wc = true; savePrefs(); renderChips(); afficherToilettes(); }
  setSheet("min");
  finUrgence();
  urgenceWC = t.id;
  const b = L.latLngBounds([[pos.lat, pos.lng], [t.lat, t.lng]]);
  map.flyToBounds(b, { paddingTopLeft: [40, 330], paddingBottomRight: [40, 120], maxZoom: 18, duration: 0.6 });
  map.once("moveend", () => {
    const m = marqueursWC.get(t.id);
    const go = () => { m?.openPopup(); demarrerDecompte(t, pos, majPopupUrgence); };
    if (m && coucheWC.zoomToShowLayer) coucheWC.zoomToShowLayer(m, go); else go();
  });
}

// ---------- Potes et invitations (admin) ----------
const potesDialog = $("#potes-dialog");
$("#btn-potes").onclick = () => { $("#me-menu").hidden = true; $("#new-invite").hidden = true; renderPotes(); potesDialog.showModal(); };
const lienInvitation = (code) => `${location.origin}${location.pathname}?invite=${encodeURIComponent(code)}`;
function nouveauCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint8Array(24));
  return [...r].map((x) => abc[x % abc.length]).join("");
}
$("#btn-new-invite").onclick = async () => {
  const code = nouveauCode();
  try { await store.createInvitation(code, Date.now() + 7 * 864e5); }
  catch (err) { return toast("Impossible de créer le lien : " + err.message); }
  $("#invite-link").value = lienInvitation(code);
  $("#new-invite").hidden = false;
};
$("#btn-copy-invite").onclick = async () => {
  try { await navigator.clipboard.writeText($("#invite-link").value); toast("Lien copié 👍"); }
  catch { $("#invite-link").select(); toast("Sélectionné, copie-le à la main"); }
};
$("#btn-share-invite").onclick = async () => {
  const url = $("#invite-link").value;
  if (navigator.share) { try { await navigator.share({ title: "Spots à pisse", text: "Rejoins la carte des spots 💧", url }); } catch {} }
  else $("#btn-copy-invite").click();
};

function renderPotes() {
  const box = document.getElementById("potes-list");
  if (!box) return;
  const actives = invitations.filter((i) => (i.expire || 0) > Date.now()).sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0));
  const jour = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  box.innerHTML = `
    <h3>Dans la bande · ${membres.length + 1}</h3>
    <div class="pote"><span class="av">👑</span><span><b>Toi (admin)</b></span></div>
    ${membres.map((m) => `<div class="pote"><span class="av">${esc(initiales(profils.get(m.id) || m.nom))}</span>
        <span><b>${esc(profils.get(m.id) ? "@" + profils.get(m.id) : "Pas encore de pseudo")}</b><small>${esc(m.nom || "")} · ${esc(m.email || "")}${m.rejointLe ? " · depuis le " + jour(m.rejointLe) : ""}</small></span>
        <button class="btn link danger" data-retirer="${esc(m.id)}">Retirer</button></div>`).join("")}
    ${actives.length ? `<h3>Liens actifs · ${actives.length}</h3>` + actives.map((i) => `<div class="pote"><span class="av">🎟️</span>
        <span><b>…${esc(i.id.slice(-6))}</b><small>expire le ${jour(i.expire)}</small></span>
        <button class="btn link danger" data-annuler="${esc(i.id)}">Annuler</button></div>`).join("") : ""}`;
  box.querySelectorAll("[data-retirer]").forEach((b) => (b.onclick = async () => {
    if (!(await confirmer("Retirer ce pote ?", "Il ne verra plus la carte. Ses spots restent.", "Retirer"))) return;
    try { await store.removeMembre(b.dataset.retirer); toast("Pote retiré"); } catch (err) { toast(err.message); }
  }));
  box.querySelectorAll("[data-annuler]").forEach((b) => (b.onclick = async () => {
    try { await store.removeInvitation(b.dataset.annuler); toast("Lien annulé"); } catch (err) { toast(err.message); }
  }));
}

// ---------- App installable ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

let installEvt = null;
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const banner = $("#install");
const ua = navigator.userAgent;
const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
if (standalone) $("#btn-install-menu").hidden = true;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  if (standalone) return;
  banner.innerHTML = '<span>📲 Installe l\'app sur ton écran d\'accueil</span><button class="btn dark" id="btn-install">Installer</button>';
  banner.hidden = false;
  $("#btn-install").onclick = installer;
});
window.addEventListener("appinstalled", () => {
  installEvt = null; banner.hidden = true; $("#btn-install-menu").hidden = true;
  toast("App installée 🎉");
});

// Étapes à suivre quand le navigateur ne propose pas l'installation en un clic.
function etapesInstall() {
  if (ios && /crios|fxios|edgios/i.test(ua)) return {
    intro: "Sur iPhone, tu peux installer l'app depuis ce navigateur :",
    etapes: ["Touche le bouton Partager (le carré avec une flèche, en haut à droite à côté de l'adresse).", "Choisis « Sur l'écran d'accueil » (fais défiler la liste si besoin).", "Touche « Ajouter ». Si tu ne vois pas l'option, ouvre le site dans Safari et refais ces étapes."],
  };
  if (ios) return {
    intro: "Sur iPhone, l'installation se fait depuis Safari :",
    etapes: ["Touche le bouton Partager (le carré avec une flèche vers le haut). Si tu ne le vois pas, touche d'abord « ⋯ » en bas à droite.", "Fais défiler et choisis « Sur l'écran d'accueil ».", "Touche « Ajouter » en haut à droite. L'icône Spots apparaît sur ton écran d'accueil."],
  };
  if (/samsungbrowser/i.test(ua)) return {
    intro: "Sur Samsung Internet :",
    etapes: ["Touche le menu ☰ en bas à droite.", "Choisis « Ajouter page à » puis « Écran d'accueil »."],
  };
  if (/firefox/i.test(ua) && /android/i.test(ua)) return {
    intro: "Sur Firefox pour Android :",
    etapes: ["Touche le menu ⋮.", "Choisis « Installer » ou « Ajouter à l'écran d'accueil »."],
  };
  if (/android/i.test(ua)) return {
    intro: "Sur Android, avec Chrome :",
    etapes: ["Touche le menu ⋮ en haut à droite.", "Choisis « Installer l'application » ou « Ajouter à l'écran d'accueil ».", "Si rien n'apparaît, recharge la page une fois puis réessaie."],
  };
  return {
    intro: "Sur ordinateur, avec Chrome ou Edge :",
    etapes: ["Clique sur l'icône d'installation à droite de la barre d'adresse (un écran avec une flèche).", "Ou passe par le menu ⋮, puis « Caster, enregistrer et partager », puis « Installer la page en tant qu'application »."],
  };
}
function aideInstall() {
  const { intro, etapes } = etapesInstall();
  $("#install-intro").textContent = intro;
  $("#install-steps").innerHTML = etapes.map((e) => `<li>${esc(e)}</li>`).join("");
  $("#me-menu").hidden = true;
  $("#install-dialog").showModal();
}
async function installer() {
  if (installEvt) {
    const evt = installEvt; installEvt = null;
    try {
      evt.prompt();
      const { outcome } = await evt.userChoice;
      if (outcome === "accepted") { banner.hidden = true; $("#btn-install-menu").hidden = true; }
      return;
    } catch { /* on montre les étapes à la place */ }
  }
  aideInstall();
}
$("#btn-install-menu").onclick = installer;

// Guide d'installation : sur iPhone (Safari), une carte en bas avec une flèche vers la barre de Safari ;
// sur Android, un bouton qui installe en un clic. Revient au bout de 3 jours si on a cliqué « Plus tard ».
const guide = $("#guide-install");
function guideInstall(apresInvitation) {
  if (standalone || DEMO && !new URLSearchParams(location.search).has("guide")) return;
  const plusTard = Number(localStorage.getItem("guide-plus-tard")) || 0;
  if (!apresInvitation && Date.now() - plusTard < 3 * 86400e3) return;
  // Avec un lien d'invitation, on rejoint d'abord la bande (dans le navigateur), puis on installe.
  if (!apresInvitation && inviteCode && !DEMO) return;
  const safari = ios && !/crios|fxios|edgios/i.test(ua);
  if (!ios && !installEvt) return;
  // Pas par-dessus l'écran de connexion : on attend que le pote soit connecté.
  if (!$("#login").hidden) { setTimeout(() => guideInstall(apresInvitation), 3000); return; }
  $("#guide-titre").textContent = apresInvitation ? "📲 Dernière étape : installe l'app" : "📲 Installe l'app en 3 touches";
  const fin = apresInvitation ? ["Ouvre l'app depuis ton écran d'accueil et reconnecte-toi une fois."] : [];
  $("#guide-etapes").innerHTML = (ios ? [
    safari ? "Touche <b>⋯</b> ou <b>Partager</b> <span class=\"ico-partage\">⬆︎</span> dans la barre de Safari, en bas." : "Touche <b>Partager</b> <span class=\"ico-partage\">⬆︎</span> à côté de l'adresse.",
    "Choisis <b>« Sur l'écran d'accueil »</b> (fais défiler si besoin).",
    "Touche <b>« Ajouter »</b>. C'est tout !",
  ] : ["Touche le bouton ci-dessous, puis « Installer »."]).concat(fin).map((e) => `<li>${e}</li>`).join("");
  $("#guide-go").style.display = ios ? "none" : "";
  $("#guide-fleche").style.display = safari ? "" : "none";
  guide.hidden = false;
}
$("#guide-x").onclick = () => { guide.hidden = true; try { localStorage.setItem("guide-plus-tard", String(Date.now())); } catch {} };
$("#guide-go").onclick = () => { guide.hidden = true; installer(); };
window.addEventListener("appinstalled", () => (guide.hidden = true));
window.addEventListener("beforeinstallprompt", () => setTimeout(() => guideInstall(false), 1200));
if (ios) setTimeout(() => guideInstall(false), 1500);

render();
