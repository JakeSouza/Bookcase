// ============================================================
// GOOGLE BOOKS — secondary source for descriptions and categories
// Docs: https://developers.google.com/books/docs/v1/using
//
// Unauthenticated requests share a global "anonymous" quota across every
// app on the internet that doesn't send a key — it gets exhausted by
// unrelated traffic and returns HTTP 429. A free API key from the SAME
// Google Cloud project as your Firebase project gives you your own
// dedicated quota instead. To get one:
//   1. console.cloud.google.com → select your Firebase project (top dropdown)
//   2. Search "Books API" in the search bar → click it → Enable
//   3. APIs & Services → Credentials → Create Credentials → API key
//   4. Click "Restrict key" → API restrictions → limit it to Books API
//      (safe to embed in client-side code once restricted this way —
//      the same principle as your public Firebase web config)
//   5. Paste the key into js/google-books-config.js, replacing the
//      placeholder there (kept in a separate file on purpose, so future
//      updates to this file never overwrite your key).
// ============================================================

import { GOOGLE_BOOKS_API_KEY } from "./google-books-config.js";

const VOLUMES_URL = "https://www.googleapis.com/books/v1/volumes";

/**
 * Best-effort single match, mirroring findBestMatch() in openlibrary.js.
 * Returns null only for a genuine "no match found" case. Request failures
 * (bad response, network/CORS errors) are thrown instead of swallowed, so
 * callers can tell the difference between "nothing to enrich" and
 * "something's actually broken."
 */
export async function searchGoogleBooks(title, author = "") {
  // Separate the operators with a space, not a "+": URLSearchParams
  // percent-encodes a literal "+" as %2B, which arrives at Google as a
  // plus character rather than the term separator the API's examples
  // rely on. A space encodes to the conventional "+"-as-space instead,
  // so both operators are actually applied.
  const q = `intitle:${title}${author ? ` inauthor:${author}` : ""}`;
  const params = new URLSearchParams({ q, maxResults: "1" });
  if (GOOGLE_BOOKS_API_KEY && GOOGLE_BOOKS_API_KEY !== "YOUR_GOOGLE_BOOKS_API_KEY") {
    params.set("key", GOOGLE_BOOKS_API_KEY);
  }

  const res = await fetch(`${VOLUMES_URL}?${params.toString()}`);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Books request failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const item = data.items && data.items[0];
  if (!item) return null; // genuinely no match — not an error

  const info = item.volumeInfo || {};
  return {
    description: info.description || null,
    categories: parseCategories(info.categories),
    coverUrl: extractCoverUrl(info.imageLinks),
    pageCount: info.pageCount ?? null,
    averageRating: info.averageRating ?? null,
    ratingsCount: info.ratingsCount ?? null
  };
}

// Google's imageLinks offers several sizes depending on the volume — take
// the largest available, and force https (Google sometimes serves these
// over http, which browsers block as mixed content on an https page).
function extractCoverUrl(imageLinks) {
  if (!imageLinks) return null;
  const link =
    imageLinks.extraLarge ||
    imageLinks.large ||
    imageLinks.medium ||
    imageLinks.small ||
    imageLinks.thumbnail ||
    imageLinks.smallThumbnail;
  return link ? link.replace(/^http:\/\//, "https://") : null;
}

/**
 * Fetches one specific Google Books volume by ID — for pinning to an
 * exact edition when a title/author search matches the wrong book.
 * Accepts a bare volume ID (e.g. "zyTCAlFPjgYC") or a books.google.com URL
 * containing one.
 */
export async function fetchGoogleBookById(rawId) {
  const volumeId = normalizeVolumeId(rawId);
  const params = new URLSearchParams();
  if (GOOGLE_BOOKS_API_KEY && GOOGLE_BOOKS_API_KEY !== "YOUR_GOOGLE_BOOKS_API_KEY") {
    params.set("key", GOOGLE_BOOKS_API_KEY);
  }
  const qs = params.toString();

  const res = await fetch(`${VOLUMES_URL}/${encodeURIComponent(volumeId)}${qs ? `?${qs}` : ""}`);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google Books request failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  const item = await res.json();
  const info = item.volumeInfo || {};
  return {
    title: info.title || null,
    author: (info.authors && info.authors[0]) || null,
    description: info.description || null,
    categories: parseCategories(info.categories),
    coverUrl: extractCoverUrl(info.imageLinks),
    pageCount: info.pageCount ?? null,
    averageRating: info.averageRating ?? null,
    ratingsCount: info.ratingsCount ?? null
  };
}

function normalizeVolumeId(raw) {
  const trimmed = raw.trim();
  const urlMatch =
    trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/\/books\/edition\/[^/]+\/([a-zA-Z0-9_-]+)/);
  return urlMatch ? urlMatch[1] : trimmed;
}

// Google's categories often arrive as a single "/"-delimited BISAC-style
// path, e.g. "Fiction / Fantasy / Epic" — split into individual tags so
// they merge cleanly with OpenLibrary's flat subject list.
function parseCategories(categories) {
  if (!categories || !categories.length) return [];
  const out = new Set();
  for (const c of categories) {
    c.split("/").forEach((part) => {
      const clean = part.trim();
      if (clean) out.add(clean);
    });
  }
  return [...out];
}