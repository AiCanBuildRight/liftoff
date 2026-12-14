// Liftoff: a vertical feed of public NASA videos that learns what you like. No account, no server.
"use strict";
const $ = s => document.querySelector(s);
const K = "lo-", load = (k, d) => { try { return JSON.parse(localStorage.getItem(K + k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(K + k, JSON.stringify(v));
const S = { liked: load("liked", []), saved: load("saved", []), comments: load("comments", {}), taste: load("taste", {}), seen: load("seen", {}), muted: load("muted", true), watched: load("watched", 0) };
const persist = () => { for (const k of Object.keys(S)) save(k, S[k]); };
let V = [], byId = {}, dead = new Set(), shown = [], active = null, enter = 0;
const feed = $("#feed");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const toast = (m, ms = 1800) => { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms); };
const hashtag = t => "#" + t.toLowerCase().replace(/\s+/g, "");
const startAt = v => v.len > 60 ? Math.round(v.len * 0.15) : 0;

// --- The "For You" pick: weight each video by how much you've liked its topic. ---
function weight(v) {
  const t = S.taste[v.tag] || 0, seen = S.seen[v.id] || 0;
  return Math.exp(t * 0.45) * (seen ? 0.25 / seen : 1);
}
function pick() {
  const recent = new Set(shown.slice(-12));
  const pool = V.filter(v => !dead.has(v.id) && !recent.has(v.id));
  const list = pool.length ? pool : V.filter(v => !dead.has(v.id));
  let r = Math.random() * list.reduce((a, v) => a + weight(v), 0);
  for (const v of list) { r -= weight(v); if (r <= 0) return v; }
  return list[0];
}
function nudge(tag, d) { S.taste[tag] = Math.max(-3, Math.min(8, +((S.taste[tag] || 0) + d).toFixed(2))); }
function why(v) {
  const t = S.taste[v.tag] || 0, top = Object.entries(S.taste).sort((a, b) => b[1] - a[1])[0];
  return t >= 1.5 && top && top[0] === v.tag ? `Because you watch ${v.tag}` : "";
}

// --- Feed ---
function clipHtml(v) {
  const liked = S.liked.includes(v.id), saved = S.saved.includes(v.id), nc = (S.comments[v.id] || []).length, w = why(v);
  return `<article class="clip" data-id="${esc(v.id)}">
    <video playsinline loop preload="none" ${S.muted ? "muted" : ""} poster="${esc(v.thumb)}"></video><div class="shade"></div>
    ${w ? `<div class="why">✨ ${esc(w)}</div>` : ""}
    <div class="info"><div class="by">@${esc(v.by)}</div><div class="ttl">${esc(v.title)}</div><div class="tags">${hashtag(v.tag)} #space</div>
      <a class="src" href="https://images.nasa.gov/details/${encodeURIComponent(v.id)}" target="_blank" rel="noopener">Source: NASA · public</a></div>
    <div class="rail"><div class="avatar">${esc(v.by.replace("nasa_", "")[0].toUpperCase())}</div>
      <button class="like ${liked ? "liked" : ""}" aria-label="Like"><b>♥</b>${liked ? "Liked" : "Like"}</button>
      <button class="cmt" aria-label="Comments"><b>💬</b>${nc || "Say"}</button>
      <button class="sav ${saved ? "saved" : ""}" aria-label="Save"><b>★</b>${saved ? "Saved" : "Save"}</button>
      <button class="shr" aria-label="Share"><b>↗</b>Share</button></div>
    <div class="bar"><i></i></div></article>`;
}
function append(v) {
  v = v || pick(); if (!v) return; shown.push(v.id);
  feed.insertAdjacentHTML("beforeend", clipHtml(v)); const el = feed.lastElementChild; wire(el); io.observe(el);
}
function fill() { while (feed.children.length - [...feed.children].indexOf(active) < 4) append(); }
function srcFor(el) { const v = byId[el.dataset.id]; return v.src; }
function warm(el, on) {
  const vid = el?.querySelector("video"); if (!vid) return;
  if (on && !vid.getAttribute("src")) { vid.src = srcFor(el); vid.preload = "auto"; vid.addEventListener("loadedmetadata", () => { vid.currentTime = Math.min(startAt(byId[el.dataset.id]), Math.max(0, vid.duration - 12)); }, { once: true }); }
  if (!on && vid.getAttribute("src")) { vid.pause(); vid.removeAttribute("src"); vid.load(); }
}
function leave(el) {
  if (!el) return; const v = byId[el.dataset.id], dwell = (performance.now() - enter) / 1000;
  el.querySelector("video").pause();
  if (dwell >= Math.min(8, v.len * 0.6)) { nudge(v.tag, 1); S.watched++; S.seen[v.id] = (S.seen[v.id] || 0) + 1; }
  else if (dwell < 2) nudge(v.tag, -0.4);
  else S.seen[v.id] = (S.seen[v.id] || 0) + 1;
  persist();
}
function activate(el) {
  if (active === el) return; leave(active); active = el; enter = performance.now();
  const kids = [...feed.children], i = kids.indexOf(el);
  kids.forEach((c, j) => warm(c, Math.abs(j - i) <= 1));
  const vid = el.querySelector("video"); vid.muted = S.muted; el.classList.remove("paused");
  vid.play().catch(() => {}); fill(); history.replaceState(null, "", "#v=" + encodeURIComponent(el.dataset.id));
}
const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && e.intersectionRatio > 0.6) activate(e.target); }, { root: feed, threshold: [0.6] });

function wire(el) {
  const v = byId[el.dataset.id], vid = el.querySelector("video"), bar = el.querySelector(".bar i");
  vid.addEventListener("timeupdate", () => { if (vid.duration) bar.style.width = (100 * vid.currentTime / vid.duration) + "%"; });
  let stalls = 0;
  vid.addEventListener("error", () => { if (!vid.getAttribute("src")) return; dead.add(v.id); toast("Video unavailable, skipping"); if (active === el) next(el); });
  vid.addEventListener("waiting", () => { if (++stalls === 6 && active === el) toast("Slow connection…"); });
  let last = 0, tmr;
  el.addEventListener("click", e => {
    if (e.target.closest(".rail,.src")) return;
    const now = Date.now();
    if (now - last < 300) { clearTimeout(tmr); last = 0; burst(el, e); if (!S.liked.includes(v.id)) toggle("liked", el); return; }
    last = now; tmr = setTimeout(() => { if (vid.paused) { vid.play().catch(() => {}); el.classList.remove("paused"); } else { vid.pause(); el.classList.add("paused"); } }, 300);
  });
  el.querySelector(".like").onclick = () => toggle("liked", el);
  el.querySelector(".sav").onclick = () => toggle("saved", el);
  el.querySelector(".cmt").onclick = () => openComments(v.id);
  el.querySelector(".shr").onclick = () => share(v);
}
function next(el) { const n = el.nextElementSibling || (append(), el.nextElementSibling); n?.scrollIntoView({ behavior: "smooth" }); }
function burst(el, e) { const r = el.getBoundingClientRect(), b = document.createElement("div"); b.className = "burst"; b.textContent = "♥";
  b.style.left = (e.clientX - r.left) + "px"; b.style.top = (e.clientY - r.top) + "px"; el.append(b); setTimeout(() => b.remove(), 800); }
function toggle(list, el) {
  const id = el.dataset.id, v = byId[id], on = !S[list].includes(id);
  S[list] = on ? [id, ...S[list]] : S[list].filter(x => x !== id);
  nudge(v.tag, (on ? 1 : -1) * (list === "liked" ? 2 : 1.5)); persist();
  const b = el.querySelector(list === "liked" ? ".like" : ".sav"), word = list === "liked" ? ["Like", "Liked"] : ["Save", "Saved"];
  b.classList.toggle(list === "liked" ? "liked" : "saved", on); b.lastChild.textContent = word[+on];
  if (list === "saved") toast(on ? "Saved to your collection" : "Removed from saved");
}
async function share(v) {
  const url = location.href.split("#")[0] + "#v=" + encodeURIComponent(v.id);
  try { if (navigator.share) await navigator.share({ title: v.title, url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } }
  catch (e) { if (e.name !== "AbortError") toast("Couldn't share"); }
}

// --- Comments (stored on this device only; there's no server) ---
let cid = null;
function openComments(id) {
  cid = id; const list = S.comments[id] || [];
  $("#sheetTitle").textContent = `Your notes on this video (${list.length})`;
  $("#comments").innerHTML = list.length ? list.map(c => `<li><b>You · ${new Date(c.at).toLocaleDateString()}</b>${esc(c.t)}</li>`).join("") : `<li class="muted">No notes yet. Write one: only you can see it.</li>`;
  $("#sheet").hidden = false; setTimeout(() => $("#cinput").focus(), 50);
}
$("#sheet").addEventListener("click", e => { if (e.target.id === "sheet") $("#sheet").hidden = true; });
$("#cform").addEventListener("submit", e => {
  e.preventDefault(); const t = $("#cinput").value.trim(); if (!t) return;
  (S.comments[cid] ||= []).push({ t, at: Date.now() }); nudge(byId[cid].tag, 1); persist(); $("#cinput").value = "";
  openComments(cid); const el = feed.querySelector(`[data-id="${CSS.escape(cid)}"] .cmt`); if (el) el.lastChild.textContent = S.comments[cid].length;
});

// --- Pages ---
const TAGS = () => [...new Set(V.map(v => v.tag))];
let exTag = null;
function grid(list) { return `<div class="grid">${list.map(v => `<button data-open="${esc(v.id)}" style="background-image:url('${esc(v.thumb)}')"><span>${esc(v.title.slice(0, 28))}</span></button>`).join("")}</div>`; }
function renderExplore() {
  const tags = TAGS(), list = V.filter(v => !exTag || v.tag === exTag);
  $("#explore").innerHTML = `<h2>Explore</h2><div class="chips"><button class="chip ${exTag ? "" : "on"}" data-tag="">All</button>${tags.map(t => `<button class="chip ${t === exTag ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</div><h4>${list.length} videos</h4>${grid(list)}`;
}
function renderMe() {
  const tags = TAGS().map(t => [t, S.taste[t] || 0]).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...tags.map(t => t[1]));
  const liked = S.liked.map(id => byId[id]).filter(Boolean), saved = S.saved.map(id => byId[id]).filter(Boolean);
  $("#me").innerHTML = `<div class="prof"><div class="avatar">☺</div><div><h2 style="margin:0">You</h2><div class="stats"><span><b>${S.watched}</b>watched</span><span><b>${liked.length}</b>liked</span><span><b>${saved.length}</b>saved</span></div></div></div>
    <h4>What your feed learned</h4><div class="taste">${tags.map(([t, s]) => `<div><span>${esc(t)}</span><span class="t"><i style="width:${Math.max(3, 100 * Math.max(0, s) / max)}%"></i></span><span>${s > 0 ? "+" + s.toFixed(1) : s.toFixed(1)}</span></div>`).join("")}</div>
    <p class="muted" style="margin-top:8px">Watch a video to the end and its topic goes up. Swipe away fast and it goes down. It all stays on this phone.</p>
    <h4>Liked (${liked.length})</h4>${liked.length ? grid(liked) : `<p class="muted">Double-tap a video to like it.</p>`}
    <h4>Saved (${saved.length})</h4>${saved.length ? grid(saved) : `<p class="muted">Tap ★ to save a video.</p>`}
    <button class="btn" id="reset">Reset my feed</button>
    <h4>About</h4><p class="muted">Every video is from NASA's public library at <a href="https://images.nasa.gov" target="_blank" rel="noopener">images.nasa.gov</a>. NASA does not endorse this app. Not affiliated with TikTok. Free, no account, no ads.</p>`;
}
function openVideo(id) {
  const v = byId[id]; if (!v) return; show("feed");
  const kids = [...feed.children], i = kids.indexOf(active), el = document.createElement("div");
  el.innerHTML = clipHtml(v); const c = el.firstElementChild; (active ? active.after(c) : feed.append(c)); wire(c); io.observe(c); shown.push(id);
  c.scrollIntoView(); activate(c);
}
document.addEventListener("click", e => {
  const o = e.target.closest("[data-open]"); if (o) return openVideo(o.dataset.open);
  const t = e.target.closest("[data-tag]"); if (t) { exTag = t.dataset.tag || null; return renderExplore(); }
  if (e.target.id === "reset" && confirm("Reset what your feed learned? Likes and saves stay.")) { S.taste = {}; S.seen = {}; persist(); renderMe(); toast("Feed reset"); }
});
function show(tab) {
  for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.t === tab);
  for (const b of document.querySelectorAll(".feeds button")) b.classList.toggle("on", (b.dataset.f === "explore") === (tab === "explore"));
  $("#explore").hidden = tab !== "explore"; $("#me").hidden = tab !== "me";
  if (tab === "explore") renderExplore(); if (tab === "me") renderMe();
  const vid = active?.querySelector("video"); if (vid) { if (tab === "feed") { enter = performance.now(); vid.play().catch(() => {}); } else vid.pause(); }
}
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => show(b.dataset.t);
for (const b of document.querySelectorAll(".feeds button")) b.onclick = () => show(b.dataset.f === "explore" ? "explore" : "feed");
$("#mute").onclick = () => { S.muted = !S.muted; persist(); $("#mute").textContent = S.muted ? "🔇" : "🔊"; for (const v of feed.querySelectorAll("video")) v.muted = S.muted; };
addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" || !active) return;
  if (e.key === "ArrowDown") { e.preventDefault(); next(active); } if (e.key === "ArrowUp") { e.preventDefault(); active.previousElementSibling?.scrollIntoView({ behavior: "smooth" }); }
  if (e.key === " ") { e.preventDefault(); active.click(); }
});
addEventListener("hashchange", () => { const id = decodeURIComponent((location.hash.match(/v=([^&]+)/) || [])[1] || ""); if (id && id !== active?.dataset.id) openVideo(id); });
addEventListener("pagehide", () => { leave(active); enter = performance.now(); });

(async function boot() {
  try { V = await (await fetch("catalog.json")).json(); } catch { feed.innerHTML = `<p class="muted" style="padding:90px 20px">Couldn't load videos. Check your connection and reload.</p>`; return; }
  for (const v of V) byId[v.id] = v;
  $("#mute").textContent = S.muted ? "🔇" : "🔊";
  const deep = decodeURIComponent((location.hash.match(/v=([^&]+)/) || [])[1] || "");
  append(byId[deep]); fill();
  if (S.muted) toast("Tap 🔇 for sound", 2600);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
