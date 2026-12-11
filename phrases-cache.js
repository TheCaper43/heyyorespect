// Chargement des phrases des visiteurs avec un cache dans le navigateur,
// pour éviter de relire toute la base Firebase à chaque visite.
//
// - Visite récente (moins de 10 minutes)  : 0 lecture, tout vient du cache.
// - Visite normale                        : lit seulement les phrases ajoutées depuis la dernière fois.
// - Tous les 3 jours                      : relit tout, pour retirer les phrases que tu as supprimées.
//
// Pour forcer TOUT LE MONDE à tout relire (par exemple après avoir supprimé une phrase
// problématique), augmente le chiffre de VERSION d'une unité.

import {
  collection, getDocs, query, where, orderBy, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const VERSION = 1;
const CLE_CACHE = "heyyorespect_cache_phrases";
const VERIF_MS = 10 * 60 * 1000;               // 10 minutes
const RELECTURE_COMPLETE_MS = 3 * 24 * 3600 * 1000; // 3 jours

function lireCache() {
  try {
    const o = JSON.parse(localStorage.getItem(CLE_CACHE));
    if (o && o.v === VERSION && Array.isArray(o.p) && typeof o.complet === "number") return o;
  } catch (e) { /* cache absent ou abîmé */ }
  return null;
}

function ecrireCache(o) {
  try { localStorage.setItem(CLE_CACHE, JSON.stringify(o)); } catch (e) { /* stockage plein ou bloqué */ }
}

// Ajoute les documents reçus au cache, sans doublons
function fusionner(cache, snap) {
  const connues = new Set(cache.p.map((x) => x.t));
  snap.forEach((d) => {
    const data = d.data();
    if (!data || typeof data.texte !== "string") return;
    const t = data.texte.trim();
    if (!t || connues.has(t)) return;
    connues.add(t);
    const c = data.creeLe && typeof data.creeLe.toMillis === "function" ? data.creeLe.toMillis() : 0;
    cache.p.push({ t, c });
  });
}

export async function chargerPhrasesVisiteurs(db) {
  const ref = collection(db, "phrases");
  const maintenant = Date.now();
  let cache = lireCache();

  try {
    // 1) Cache tout frais : aucune lecture
    if (cache && maintenant - cache.complet < RELECTURE_COMPLETE_MS && maintenant - cache.verifie < VERIF_MS) {
      return cache.p.map((x) => x.t);
    }

    // 2) Cache assez récent : on ne lit que les nouvelles phrases
    if (cache && maintenant - cache.complet < RELECTURE_COMPLETE_MS) {
      const dernier = cache.p.reduce((m, x) => Math.max(m, x.c), 0);
      const snap = await getDocs(
        query(ref, where("creeLe", ">", Timestamp.fromMillis(dernier)), orderBy("creeLe"))
      );
      fusionner(cache, snap);
      cache.verifie = maintenant;
      ecrireCache(cache);
      return cache.p.map((x) => x.t);
    }

    // 3) Premier passage, ou cache trop vieux : lecture complète
    const neuf = { v: VERSION, complet: maintenant, verifie: maintenant, p: [] };
    fusionner(neuf, await getDocs(ref));
    ecrireCache(neuf);
    return neuf.p.map((x) => x.t);
  } catch (err) {
    // Hors-ligne ou quota atteint : on se rabat sur le cache, même vieux
    return cache ? cache.p.map((x) => x.t) : [];
  }
}
