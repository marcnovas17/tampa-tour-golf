(() => {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const url = s => /^https:\/\//i.test(String(s || "")) ? String(s) : "";
const pad = n => String(n).padStart(2, "0");
// the league's calendar runs on Tampa time, whatever time zone the phone is set to
const etDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
let today = etDate();
const dt = s => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

const C = window.TT_CONFIG || {};
const sb = (C.supabaseUrl && C.supabaseAnonKey && window.supabase) ? window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey) : null;

let D = null, signups = [], scores = [], isAdmin = false, lbNet = true, lbOpen = new Set();
let profiles = new Map(), stSeason = null; // null = current season
const curSeason = () => +(D.league && D.league.season) || new Date().getFullYear();
// a practice event for trying the scorecard; scores stay on the phone. Set TEST to null to remove it.
const TEST_EVENT = { name: "TEST – Heritage Isles", course: "Heritage Isles Golf", groups: [
  { label: "Foursome 1", time: "8:03 am", players: ["Marc Novas", "Zach Brown", "Alex Pearson", "Oliver Hart"] },
  { label: "Foursome 2", time: "8:12 am", players: ["Jackson Baird", "Brendan Bonno", "Jared Frodel", "Chris Martini"] },
  { label: "Foursome 3", time: "8:21 am", players: ["Jarrett Prachel", "Reed Coughenour", "Killian McCray", "Mason Fanning"] }] };
const TEST = null; // test event removed (Dec 28); set to TEST_EVENT to bring it back
const fieldList = () => { const l = (D.event.inList || []).filter(Boolean); return l.length ? l : D.roster.map(x => x[0]); };
const myKey = () => `tt-spot-${D.event.date}`;
const mine = () => store.get(myKey());

async function loadData() {
  if (sb) {
    try {
      const { data, error } = await sb.from("site_data").select("data").eq("id", 1).maybeSingle();
      if (!error && data && data.data) { store.set("tt-cache-data", data.data); return data.data; }
    } catch (e) {}
    const cached = store.get("tt-cache-data"); // no signal: use what this phone saw last
    if (cached) return cached;
  }
  const r = await fetch("data.json", { cache: "no-store" });
  return r.json();
}
async function loadProfiles() {
  if (!sb) return;
  try { const { data, error } = await sb.from("profiles").select("*"); if (!error && data) profiles = new Map(data.map(p => [p.name, p])); } catch (e) {}
}
async function loadSignups() {
  if (!sb || !D) { signups = []; return; }
  let data = null, error = true;
  try { ({ data, error } = await sb.from("signups").select("id,group_idx,slot_idx,name").eq("event_id", D.event.date)); } catch (e) {}
  if (error) { const c = store.get(`tt-cache-signups-${D.event.date}`); if (c) signups = c; return; }
  store.set(`tt-cache-signups-${D.event.date}`, data || []);
  {
    signups = data || [];
    const m = mine();
    if (m && !signups.some(s => s.name === m.name)) store.del(myKey()); // removed by organizer
  }
}


/* ---------- add to calendar ---------- */
function teeStart(E) {
  const t = (E.groups || []).map(g => g.time).find(Boolean) || "";
  const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(t);
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0), ap = (m[3] || "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
  return h > 23 || mi > 59 ? null : [h, mi];
}
// tee times are Tampa time, whatever time zone the visitor's phone is in
function tampaToUTC(date, h, mi) {
  const [y, m, d] = date.split("-").map(Number);
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
    t += Date.UTC(y, m - 1, d, h, mi) - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return new Date(t);
}
const utcStamp = x => x.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
function icsHref(E) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(E.date || "")) return "";
  const d = E.date.replace(/-/g, ""), st = teeStart(E);
  const ics = s => String(s || "").replace(/[\\;,]/g, c => "\\" + c).replace(/\r?\n/g, " ");
  const when = st
    ? (() => { const s0 = tampaToUTC(E.date, st[0], st[1]), s1 = new Date(s0.getTime() + 5 * 36e5); return [`DTSTART:${utcStamp(s0)}`, `DTEND:${utcStamp(s1)}`]; })()
    : (() => { const n = dt(E.date); n.setDate(n.getDate() + 1); return [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${n.getFullYear()}${pad(n.getMonth() + 1)}${pad(n.getDate())}`]; })();
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tampa Tour//EN", "BEGIN:VEVENT", `UID:tampatour-${d}@tampatourgolf.com`, `DTSTAMP:${utcStamp(new Date())}`, ...when,
    `SUMMARY:${ics("Tampa Tour: " + (E.name || "Tournament"))}`, E.course ? `LOCATION:${ics(E.course)}` : "", `DESCRIPTION:${ics((E.teeNote ? "Tee times " + E.teeNote + ". " : "") + "Pick your tee time and see scores at https://tampatourgolf.com")}`, "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  return "https://zsdgfyuwvnmosbvpbnuv.supabase.co/functions/v1/ics?date=" + E.date;
}
/* Google Calendar link: same event, opens in the browser or the Google Calendar app */
function gcalHref(E) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(E.date || "")) return "";
  const d = E.date.replace(/-/g, ""), st = teeStart(E);
  let dates;
  if (st) { const s0 = tampaToUTC(E.date, st[0], st[1]), s1 = new Date(s0.getTime() + 5 * 36e5); dates = utcStamp(s0) + "/" + utcStamp(s1); }
  else { const n = dt(E.date); n.setDate(n.getDate() + 1); dates = d + "/" + n.getFullYear() + pad(n.getMonth() + 1) + pad(n.getDate()); }
  const q = new URLSearchParams({ action: "TEMPLATE", text: "Tampa Tour: " + (E.name || "Tournament"), dates, location: E.course || "", details: (E.teeNote ? "Tee times " + E.teeNote + ". " : "") + "Pick your tee time and see scores at https://tampatourgolf.com" });
  return "https://calendar.google.com/calendar/render?" + q.toString();
}

/* ---------- season stats, worked out from past results ---------- */
function seasonStats(R) {
  const P = new Map();
  R.filter(r => !r.teams).forEach(r => r.rows.forEach(x => {
    const name = String(x[1] || "").trim(), sc = String(x[2] || "").trim().toUpperCase();
    if (!name) return;
    const toPar = sc === "E" ? 0 : /^[+-]?\d+$/.test(sc) ? Number(sc) : null;
    const pos = parseInt(String(x[0]).replace(/^T/i, ""), 10);
    const p = P.get(name) || { name, n: 0, wins: 0, top3: 0, best: null, sum: 0, scored: 0, low: null };
    p.n++;
    if (pos === 1) p.wins++;
    if (pos >= 1 && pos <= 3) p.top3++;
    if (pos >= 1 && (p.best === null || pos < p.best.n)) p.best = { n: pos, label: String(x[0]).toUpperCase() };
    if (toPar !== null) { p.sum += toPar; p.scored++; if (p.low === null || toPar < p.low) p.low = toPar; }
    P.set(name, p);
  }));
  return [...P.values()].map(p => ({ ...p, avg: p.scored ? p.sum / p.scored : null }))
    .sort((a, b) => (a.avg ?? 999) - (b.avg ?? 999) || b.n - a.n || a.name.localeCompare(b.name));
}
const par = v => v === null || v === undefined ? "–" : v === 0 ? "E" : (v > 0 ? "+" : "") + (Number.isInteger(v) ? v : v.toFixed(1));

async function loadScores() {
  if (!sb || !D) { scores = []; return; }
  let data = null, error = true;
  try { ({ data, error } = await sb.from("scores").select("name,hole,strokes,tee").eq("event_id", D.event.date)); } catch (e) {}
  if (error) { const c = store.get(`tt-cache-scores-${D.event.date}`); if (c) scores = c; return; }
  scores = data || []; store.set(`tt-cache-scores-${D.event.date}`, scores);
}

/* ---------- leaderboard ---------- */
const PARS = E => Array.isArray(E.pars) && E.pars.length === 18 ? E.pars.map(Number) : Array(18).fill(4);
const SI = E => Array.isArray(E.si) && E.si.length === 18 ? E.si.map(Number) : Array.from({ length: 18 }, (_, i) => i + 1);
const TEES = E => (Array.isArray(E.tees) ? E.tees : []).filter(t => t && t.name);
const teeOf = (E, name) => TEES(E).find(t => t.name === name) || null;
// course handicap from the roster's handicap index: index × slope ÷ 113 + (rating − par) for the player's tees
const hcpOf = (name, tee) => {
  const r = (D.roster || []).find(x => x[0] === name), idx = r ? Number(r[1]) || 0 : 0, t = teeOf(D.event, tee);
  if (!t || !t.slope || !t.rating) return Math.round(idx);
  return Math.round(idx * Number(t.slope) / 113 + Number(t.rating) - PARS(D.event).reduce((a, b) => a + b, 0));
};
// classic scorecard marks: circle for birdie, two for eagle, box for bogey, two for double or worse
const mark = (v, p) => { if (!v) return ""; const d = v - p; return d <= -2 ? "e2" : d === -1 ? "e1" : d === 1 ? "b1" : d >= 2 ? "b2" : ""; };
const sym = (v, p) => v ? `<span class="sym ${mark(v, p)}">${v}</span>` : "·";
// strokes a player gets on a hole: their handicap spread over the holes by stroke index
const getsOn = (h, si) => h >= 0 ? Math.floor(h / 18) + (si <= h % 18 ? 1 : 0) : -(Math.floor(-h / 18) + (19 - si <= -h % 18 ? 1 : 0));
function board(E, list) {
  const P = PARS(E), S = SI(E), by = new Map();
  const teeBy = {};
  list.forEach(x => { if (!by.has(x.name)) by.set(x.name, {}); by.get(x.name)[x.hole] = x.strokes; if (x.tee) teeBy[x.name] = x.tee; });
  return [...by.entries()].map(([name, card]) => {
    const tee = teeBy[name] || "", h = hcpOf(name, tee); let gross = 0, par = 0, net = 0, thru = 0;
    for (let i = 1; i <= 18; i++) if (card[i]) { thru++; gross += card[i]; par += P[i - 1]; net += card[i] - getsOn(h, S[i - 1]); }
    return { name, card, tee, hcp: h, thru, gross, toPar: gross - par, netToPar: net - par };
  });
}
// season points: top four by NET (full course handicap) score 10, 7, 5, 3; ties split the points of the places they share
const PTS = [10, 7, 5, 3];
function eventPoints(E, list) {
  const rows = board(E, list).filter(x => x.thru === 18).sort((a, b) => a.netToPar - b.netToPar), out = {};
  for (let i = 0; i < rows.length;) {
    let j = i; while (j < rows.length && rows[j].netToPar === rows[i].netToPar) j++;
    const share = Math.round(PTS.slice(i, j).reduce((a, b) => a + b, 0) / (j - i) * 100) / 100;
    for (let k = i; k < j; k++) if (share) out[rows[k].name] = share;
    i = j;
  }
  return out;
}
// points from the current event once it's over, until they're added to the stored standings
const pendingPoints = () => (D.event.pointsDone || evDays() >= 0 || !scores.length) ? {} : eventPoints(D.event, scores);
const addPoints = (st, pts) => { const m = st.map(x => [...x]); Object.entries(pts).forEach(([n, v]) => { const r = m.find(x => x[0] === n); if (r) r[1] = Math.round((Number(r[1]) + v) * 100) / 100; else m.push([n, v]); }); return m; };
function ranked(rows, key) {
  const r = [...rows].sort((a, b) => a[key] - b[key] || b.thru - a.thru || a.name.localeCompare(b.name));
  return r.map(x => { const first = r.findIndex(y => y[key] === x[key]); return { ...x, pos: (r.filter(y => y[key] === x[key]).length > 1 ? "T" : "") + (first + 1) }; });
}
function renderBoard(days) {
  const E = D.event, key = lbNet ? "netToPar" : "toPar", rows = ranked(board(E, scores), key), P = PARS(E);
  $("lb-gross").setAttribute("aria-pressed", String(!lbNet)); $("lb-net").setAttribute("aria-pressed", String(lbNet));
  { const live = $("live"), ev = $("event"), on = rows.length > 0; live.classList.toggle("is-live", on); $("live-h").textContent = on ? `${E.name || "Event"}: live` : "Live scoring";
    if (on && live.nextElementSibling !== ev) ev.parentNode.insertBefore(live, ev);
    if (!on && ev.nextElementSibling !== live) ev.parentNode.insertBefore(live, ev.nextElementSibling); }
  if (!rows.length) {
    $("lb-body").innerHTML = `<p class="off">${days > 0 ? `Scores show up here live on tournament day, ${dt(E.date).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.` : days === 0 ? "No scores yet. They show up here as each foursome enters them." : "Scores for the next event show up here on the day."}</p>${days > 0 && sb ? `<button type="button" class="ghost sm" id="sc-try" style="background:transparent;color:#fff;border-color:#2b5a40">Try the scorecard (practice, nothing saves)</button>` : ""}`;
    return;
  }
  $("lb-body").innerHTML = `<ol class="lbl">${rows.map(x => {
    const open = lbOpen.has(x.name);
    const card = open ? `<div class="mini"><table><tr><th>Hole</th>${P.map((_, i) => `<th>${i + 1}</th>`).join("")}</tr><tr><th>Par</th>${P.map(p => `<td>${p}</td>`).join("")}</tr><tr><th>Score</th>${P.map((p, i) => `<td>${sym(x.card[i + 1], p)}</td>`).join("")}</tr></table><span>Gross ${x.gross}${x.tee ? ` · ${esc(x.tee)} tees` : ""} · Net ${x.gross - (x.toPar - x.netToPar)} · course handicap ${x.hcp}</span></div>` : "";
    return `<li><button type="button" class="lbr" data-who="${esc(x.name)}" aria-expanded="${open}"><span class="p">${esc(x.pos)}</span><span class="n">${esc(x.name)}</span><span class="t">${x.thru === 18 ? "F" : "Thru " + x.thru}</span><span class="s${x[key] < 0 ? " u" : ""}">${par(x[key])}<small>${lbNet ? "Gross " + par(x.toPar) : "Net " + par(x.netToPar)}</small></span></button>${card}</li>`;
  }).join("")}</ol><p class="off" style="font-size:13px;margin:6px 0 0">${lbNet ? "Winners go by net: gross score minus each player's full course handicap, from their roster index and tees. " : ""}Tap a name for their scorecard.</p>`;
}
$("lb-gross").addEventListener("click", () => { lbNet = false; renderBoard(evDays()); });
$("lb-net").addEventListener("click", () => { lbNet = true; renderBoard(evDays()); });
$("lb-body").addEventListener("click", e => { const b = e.target.closest(".lbr"); if (!b) return; const n = b.dataset.who; lbOpen.has(n) ? lbOpen.delete(n) : lbOpen.add(n); renderBoard(evDays()); });
const evDays = () => /^\d{4}-\d{2}-\d{2}$/.test(D.event.date || "") ? Math.round((dt(D.event.date) - dt(today)) / 864e5) : -1;

/* ---------- public page ---------- */
function render() {
  const E = D.event, ok = /^\d{4}-\d{2}-\d{2}$/.test(E.date || "");
  const longDate = ok ? dt(E.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Date to be announced";
  const days = ok ? Math.round((dt(E.date) - dt(today)) / 864e5) : -1;
  const course = E.course || "Course to be picked";
  const sl = (E.shortlist || []).filter(Boolean);
  const total = E.groups.length * 4, inList = (E.inList || []).filter(Boolean);
  const me = mine();
  const news = String(D.announcement || "").trim();
  $("news").hidden = !news; $("news-text").textContent = news;
  const cal = days >= 0 ? icsHref(E) : "";
  $("hero-sub").textContent = `Our golf group's tournaments around Tampa Bay. Pick your tee time, keep score live and see who's leading the ${D.league.format ? D.league.format.replace(/^Individual /, "") : "season"}.`;
  $("next").innerHTML = `<div class="hero-btns"><a href="#/events">Events and tee times</a><a href="#/standings" class="alt">Standings</a></div>`;
  $("ev-h").textContent = E.name || "Next event";
  $("ev-cal").innerHTML = cal ? `<a href="${cal}" target="_blank" rel="noopener">Add to my calendar</a> <span class="cal-or">·</span> <a href="${gcalHref(E)}" target="_blank" rel="noopener">Google Calendar</a>` : "";
  $("ev-lead").textContent = days >= 0 ? `${E.name} on ${longDate}. ${E.field || ""}` : "The next event will be posted here soon.";
  $("ev-facts").innerHTML = `<div class="fact"><span>Date</span><b>${longDate}</b></div>
<div class="fact"><span>Course</span><div><b>${esc(course)}</b>${!E.course && sl.length ? `<div class="short">${sl.map(c => `<span>${esc(c)}</span>`).join("")}</div>` : ""}</div></div>
<div class="fact"><span>Tee times</span><b>${esc(E.teeNote || "See the tee sheet")}</b></div>
<div class="fact"><span>Field</span><b>${E.groups.length} foursome${E.groups.length === 1 ? "" : "s"}, up to ${total} players</b></div>
${inList.length ? `<div class="fact"><span>Who's in</span><b>${inList.length} confirmed${signups.some(y => inList.includes(y.name)) ? "" : ", tee times not picked yet"}</b></div>` : ""}
<div class="fact"><span>Scoring</span><div><b>Live on this site</b><br>Open your foursome below and tap Start round.</div></div>`;
  const hcpIdx = n => { const r = (D.roster || []).find(x => x[0] === n); return r && r[1] !== "" && r[1] != null && !isNaN(Number(r[1])) ? Number(r[1]) : null; };
  const spotOf = n => { const x = signups.find(y => y.name === n); if (!x) return ""; const g = E.groups[x.group_idx]; return g ? (g.time || g.label) : ""; };
  const field = [...inList].sort((a, b) => a.split(" ").slice(-1)[0].localeCompare(b.split(" ").slice(-1)[0]) || a.localeCompare(b));
  $("ev-field").hidden = !field.length;
  $("ev-field").innerHTML = field.length ? `<h3 class="fgrid-h">The field <small>${field.length} players · handicap index</small></h3><ul class="fgrid" style="grid-template-rows:repeat(${Math.ceil(field.length / 2)},auto)">${field.map(n => { const h = hcpIdx(n), t = spotOf(n); return `<li><b>${esc(n)}</b><span>${h === null ? "–" : h.toFixed(1)}</span><small class="${t ? "" : "open"}">${t ? esc(t) : "No tee time yet"}</small></li>`; }).join("")}</ul>` : "";

  const canJoin = !!sb && days >= 0 && !me;
  $("groups").innerHTML = E.groups.map((g, gi) => {
    const n = signups.filter(s => s.group_idx === gi).length;
    const slots = [0, 1, 2, 3].map(si => {
      const s = signups.find(x => x.group_idx === gi && x.slot_idx === si);
      if (s) {
        const isMe = me && me.name === s.name;
        return `<div class="slot"><span class="ball on"></span><span class="n">${esc(s.name)}${isMe ? '<span class="you">You</span>' : ""}</span>${isMe ? `<button type="button" class="leave-btn" data-leave="1">Leave</button>` : ""}</div>`;
      }
      return `<div class="slot"><span class="ball"></span><span class="n open">Open</span>${canJoin ? `<button type="button" class="join-btn" data-g="${gi}" data-s="${si}">Join</button>` : ""}</div>`;
    }).join("");
    return `<div class="grp${g.maybe ? " maybe" : ""}"><a class="grp-link" href="#/event/g/${gi}"><h3>${esc(g.label)}<small>${n}/4${g.maybe ? " · if we fill it" : ""}</small></h3><div class="tt">${g.time ? esc(g.time) : "Tee time TBD"}<span>Open ›</span></div></a>${slots}</div>`;
  }).join("");
  $("tee-sub").textContent = !sb ? "Tee time picks open soon." : days < 0 ? "Tee times for the next event will show here." : me ? `You're in, ${me.name}. Tap Leave if you need to switch groups.` : "Tap Join on an open spot to pick your tee time, or open a foursome to keep score.";

  $("sc-open").hidden = !(sb && (days === 0 || (isAdmin && days < 0)));
  renderBoard(days);

  // standings (season picker: current season, or an archived one from D.seasons)
  const CUR = curSeason(), arch = stSeason && (D.seasons || []).find(x => x.year === stSeason);
  const yrs = [CUR, ...(D.seasons || []).map(x => x.year).filter(y => y !== CUR)].sort((a, b) => b - a);
  $("st-season").innerHTML = yrs.length > 1 ? `<div class="seg" role="group" aria-label="Season">${yrs.map(y => `<button type="button" data-season="${y}" aria-pressed="${(arch ? arch.year : CUR) === y}">${y}</button>`).join("")}</div>` : "";
  const lastChamp = (D.seasons || []).filter(x => x.champion).sort((a, b) => b.year - a.year)[0];
  const pend = arch ? {} : pendingPoints(), base = arch ? arch.standings : addPoints(D.standings, pend);
  const S = [...base, ...(arch ? [] : (D.roster || []).filter(r => !base.some(x => x[0] === r[0])).map(r => [r[0], 0]))].sort((a, b) => b[1] - a[1] || a[0].split(" ").slice(-1)[0].localeCompare(b[0].split(" ").slice(-1)[0]));
  const ranked = S.filter(x => x[1] > 0), zero = S.filter(x => !(x[1] > 0));
  const posOf = v => { const i = S.findIndex(y => y[1] === v); return (S.filter(y => y[1] === v).length > 1 ? "T" : "") + (i + 1); };
  const cup = D.league.format ? D.league.format.replace(/^Individual /, "") : "standings";
  $("st-h").textContent = arch ? (arch.champion ? `${arch.champion} won the ${arch.year} ${cup}` : `${arch.year} standings`) : ranked.length ? `${ranked[0][0]} leads the ${CUR} ${cup}` : `The ${CUR} ${cup}`;
  if (ranked.length > 1) {
    const top = ranked[0][1], tiedTop = ranked.filter(x => x[1] === top);
    if (tiedTop.length > 1) $("st-p").textContent = `${tiedTop.map(x => x[0]).join(" and ")} are tied on ${top} points.`;
    else { const sec = ranked.filter(x => x[1] === ranked[1][1]); $("st-p").textContent = `${top} points, ${top - ranked[1][1]} clear of ${sec.map(x => x[0]).join(" and ")}${sec.length > 1 ? `, tied for second on ${ranked[1][1]}` : ""}.`; }
  } else $("st-p").textContent = "";
  const max = ranked[0]?.[1] || 1;
  $("rows").innerHTML = S.map(x => `<div class="row"><span class="pos">${x[1] > 0 ? posOf(x[1]) : "–"}</span><span class="nm">${esc(x[0])}${arch && arch.champion === x[0] ? ` <span class="champ-tag">Champion</span>` : ""}</span><div class="bar"><i style="width:${Math.max(0, x[1]) / max * 100}%"></i></div><span class="pts">${esc(x[1])}</span></div>`).join("");
  $("st-zero").textContent = "";
  $("st-note").textContent = [Object.keys(pend).length ? `Includes points from ${D.event.name || "the last event"}, worked out automatically from net scores.` : "", D.league.note || ""].filter(Boolean).join(" ");

  const R = D.results, yearOf = r => +(parseLong(r.date) || "0").slice(0, 4), RS = R.filter(r => yearOf(r) === (arch ? arch.year : CUR));
  renderEvents(days, total);
  $("tile-events").textContent = days >= 0 ? `Next up: ${E.name}, ${dt(E.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}. Tee times and live scoring.` : "Upcoming tournaments, tee times and past results.";
  const curTop = arch ? null : ranked[0];
  $("tile-stand").textContent = curTop ? `${curTop[0]} leads ${CUR} with ${curTop[1]} points.` : lastChamp ? `${lastChamp.champion} won ${lastChamp.year}. ${CUR} starts at zero.` : "The season race and stats.";
  $("tile-roster").textContent = `${D.roster.length} players and their handicaps.`;
  const played = R.filter(r => yearOf(r) === CUR).length, lead = curTop;
  $("ticker").innerHTML = [`<span><b>${D.roster.length}</b> players</span>`, `<span><b>${played}</b> event${played === 1 ? "" : "s"} played in ${CUR}</span>`, lead ? `<span>Leader <b>${esc(lead[0])}</b> ${lead[1]} pts</span>` : "", lastChamp ? `<span>${lastChamp.year} champ <b>${esc(lastChamp.champion)}</b></span>` : "", D.league.format ? `<span>${esc(D.league.format)}</span>` : ""].filter(Boolean).join("");
  // roster
  const RO = [...D.roster].sort((a, b) => a[1] - b[1]);
  $("rost-lead").textContent = `All ${RO.length} players, by handicap index.`;
  $("rost").innerHTML = RO.map(x => `<a class="rp" href="#/player/${encodeURIComponent(x[0])}">${avatar(x[0], "sm")}<b>${esc(x[0])}</b><div class="hb"><i style="width:${Math.min(100, Math.max(0, x[1]) / 40 * 100)}%"></i></div><span>${Number(x[1]).toFixed(1)}</span></a>`).join("");
  // season stats
  const ST = seasonStats(RS), indiv = RS.filter(r => !r.teams).length;
  $("stats-h").textContent = `${arch ? arch.year : CUR} season stats`;
  $("stats-lead").textContent = ST.length ? `Every player's season across the ${words[indiv] ? words[indiv].toLowerCase() : indiv} stroke play event${indiv === 1 ? "" : "s"}, sorted by average score to par.` : "Stats show up here once results are posted.";
  $("stats-t").innerHTML = ST.length ? `<thead><tr><th scope="col">Player</th><th scope="col">Events</th><th scope="col">Avg</th><th scope="col">Low</th><th scope="col">Best finish</th><th scope="col">Wins</th><th scope="col">Top 3</th></tr></thead><tbody>${ST.map(p => `<tr><th scope="row">${esc(p.name)}</th><td>${p.n}</td><td>${par(p.avg)}</td><td>${par(p.low)}</td><td>${p.best ? esc(p.best.label) : "–"}</td><td>${p.wins || "–"}</td><td>${p.top3 || "–"}</td></tr>`).join("")}</tbody>` : "";
  $("stats-note").textContent = R.some(r => r.teams) ? "Team events count toward the standings but not these stats." : "";
  renderRoute();
}

/* ---------- pages ---------- */
const VIEWS = { test: "", home: "Tampa Tour", events: "Events", event: "", group: "", past: "", upcoming: "", standings: "Standings", roster: "Roster", player: "", profile: "Build your profile" };
const LEGACY = { "#event": "#/event", "#teesheet": "#/event", "#live": "#/event", "#results": "#/events", "#standings": "#/standings", "#stats": "#/standings", "#roster": "#/roster", "#join": "#/" };
function parseRoute() {
  const h = location.hash || "#/";
  if (LEGACY[h]) { history.replaceState(null, "", LEGACY[h]); return parseRoute(); }
  const p = h.split("?")[0].replace(/^#\/?/, "").split("/").filter(Boolean);
  if (!p.length) return { v: "home" };
  if (p[0] === "event" && p[1] === "g" && /^\d+$/.test(p[2] || "")) return { v: "group", g: +p[2] };
  if (p[0] === "event") return { v: "event" };
  if (p[0] === "test") return TEST ? { v: "test" } : { v: "events" };
  if (p[0] === "past" && /^\d+$/.test(p[1] || "")) return { v: "past", i: +p[1] };
  if (p[0] === "player" && p[1]) { let n = p[1]; try { n = decodeURIComponent(p[1]); } catch (e) {} return { v: "player", name: n }; }
  if (p[0] === "upcoming" && /^\d{4}-\d{2}(-\d{2})?$/.test(p[1] || "")) return { v: "upcoming", date: p[1] };
  return VIEWS[p[0]] !== undefined ? { v: p[0] } : { v: "home" };
}
let lastView = "";
function showView(r) {
  document.querySelectorAll("[data-view]").forEach(el => el.classList.toggle("offv", !el.dataset.view.split(" ").includes(r.v)));
  const tabOf = { home: "home", events: "events", event: "events", group: "events", past: "events", upcoming: "events", test: "events", standings: "standings", roster: "roster", player: "roster", profile: "roster" }[r.v];
  document.querySelectorAll("[data-nav]").forEach(a => a.dataset.nav === tabOf ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
}
function renderRoute() {
  const r = parseRoute();
  showView(r);
  if (!D) return;
  let title = VIEWS[r.v];
  if (r.v === "event") title = D.event.name || "Event";
  if (r.v === "group") title = renderGroup(r.g);
  if (r.v === "past") title = renderPast(r.i);
  if (r.v === "upcoming") title = renderUpcoming(r.date);
  if (r.v === "test") title = renderTest();
  if (r.v === "player") title = renderPlayer(r.name);
  if (r.v === "profile") title = renderProfileForm();
  document.title = title && title !== "Tampa Tour" ? `${title} · Tampa Tour` : "Tampa Tour";
  const key = location.hash;
  if (key !== lastView) { lastView = key; scrollTo({ top: 0, behavior: "instant" }); }
}
addEventListener("hashchange", renderRoute);
showView(parseRoute());

const mon = d => dt(d).toLocaleDateString("en-US", { month: "short" }).toUpperCase();
const dayN = d => dt(d).getDate();
const dateBadge = d => /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `<span class="dbadge"><small>${mon(d)}</small><b>${dayN(d)}</b></span>` : /^\d{4}-\d{2}$/.test(d || "") ? `<span class="dbadge"><small>${mon(d + "-01")}</small><b class="tbd">TBD</b></span>` : `<span class="dbadge"><small>TBD</small><b>–</b></span>`;
const parseLong = s => { const t = Date.parse(s); if (isNaN(t)) return ""; const x = new Date(t); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const SCHED_RE = /^\d{4}-\d{2}(-\d{2})?$/; // exact date, or just year-month while the day is TBD
function renderEvents(days, total) {
  const E = D.event, items = [];
  const live = days === 0;
  if (days >= 0) items.push(`<a class="ecard" href="#/event">${dateBadge(E.date)}<span class="ebody"><b>${esc(E.name)}</b><span>${esc(E.course || "Course to be picked")}${E.groups.length ? ` · ${signups.length}/${total} tee spots picked` : ""}</span></span><span class="epill${live ? " live" : ""}">${live ? "Live" : days === 1 ? "Tomorrow" : `In ${days} days`}</span><i aria-hidden="true">›</i></a>`);
  (D.schedule || []).filter(x => x && SCHED_RE.test(x.date) && x.date >= today.slice(0, x.date.length) && x.date !== E.date).sort((a, b) => a.date.localeCompare(b.date))
    .forEach(x => items.push(`<a class="ecard" href="#/upcoming/${esc(x.date)}">${dateBadge(x.date)}<span class="ebody"><b>${esc(x.name || "Name TBD")}</b><span>${esc(x.course || "Course TBD")}</span></span><span class="epill soft">${x.date.length === 7 ? "Date TBD" : "Scheduled"}</span><i aria-hidden="true">›</i></a>`));
  if (TEST && isAdmin) items.unshift(`<a class="ecard test" href="#/test"><span class="dbadge"><small>TEST</small><b>⛳</b></span><span class="ebody"><b>${esc(TEST.name)}</b><span>${esc(TEST.course)} · practice only, nothing counts</span></span><span class="epill live">Try it</span><i aria-hidden="true">›</i></a>`);
  $("ev-up").innerHTML = items.length ? items.join("") : `<p class="hint">The next event will be posted here soon.</p>`;
  const past = [];
  if (days < 0 && /^\d{4}-\d{2}-\d{2}$/.test(E.date || "") && scores.length && !D.results.some(r => r.t === E.name && parseLong(r.date) === E.date))
    past.push(`<a class="ecard" href="#/event">${dateBadge(E.date)}<span class="ebody"><b>${esc(E.name)}</b><span>${esc(E.course || "")} · Final scores</span></span><i aria-hidden="true">›</i></a>`);
  D.results.map((r, i) => ({ r, i, d: parseLong(r.date) })).sort((a, b) => (b.d || "").localeCompare(a.d || "") || b.i - a.i).forEach(({ r, i, d }) => {
    const first = r.rows.find(x => x[0]);
    const win = first ? (r.teams ? `Team ${first[1]}` : first[1]) : "";
    past.push(`<a class="ecard" href="#/past/${i}">${dateBadge(d)}<span class="ebody"><b>${esc(r.t)}</b><span>${esc([r.course, win ? "Winner: " + win : ""].filter(Boolean).join(" · "))}</span></span><i aria-hidden="true">›</i></a>`);
  });
  $("ev-past").innerHTML = past.length ? past.join("") : `<p class="hint">Results show up here after each event.</p>`;
}

// where each player gets strokes: course handicap spread by the course's hole handicap ratings
function strokeTable(names, teeName) {
  const E = D.event, S = SI(E), P = PARS(E);
  if (!names.length) return "";
  const H = [...Array(18)].map((_, i) => i + 1);
  return `<div class="stk-wrap"><h3>Where you get strokes</h3><p class="hint">Full course handicap from the ${esc(teeName || "default")} tees. A dot means a stroke on that hole.</p><div class="sc-cardwrap"><table class="stk-tab"><thead><tr><th>Hole</th>${H.map(i => `<th>${i}</th>`).join("")}</tr><tr class="si"><th>Hcp</th>${S.map(x => `<td>${x}</td>`).join("")}</tr><tr class="si"><th>Par</th>${P.map(x => `<td>${x}</td>`).join("")}</tr></thead><tbody>${names.map(n => { const h = hcpOf(n, teeName); return `<tr><th>${esc(n.split(" ")[0])} <small>CH ${h}</small></th>${H.map(i => { const k = getsOn(h, S[i - 1]); return `<td>${k > 0 ? "•".repeat(Math.min(k, 3)) : k < 0 ? "+" : ""}</td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div></div>`;
}
let testNet = true;
function renderTest() {
  const el = $("test-body"), E = D.event, P = PARS(E), tee = store.get("tt-test-tee") || (TEES(E)[0] || {}).name || "";
  const sc = store.get("tt-test-scores") || {};
  const list = Object.entries(sc).filter(([, v]) => v).map(([k, v]) => ({ name: k.slice(0, k.lastIndexOf("|")), hole: +k.slice(k.lastIndexOf("|") + 1), strokes: v, tee }));
  const key = testNet ? "netToPar" : "toPar", rows = ranked(board(E, list), key);
  const lb = rows.length ? `<div class="board test-board"><div class="board-top"><div><span class="dot"></span><b>Leaderboard</b></div><div class="seg" role="group" aria-label="Score type"><button type="button" data-tnet="0" aria-pressed="${!testNet}">Gross</button><button type="button" data-tnet="1" aria-pressed="${testNet}">Net</button></div></div>
    <ol class="lbl">${rows.map(x => `<li><div class="lbr"><span class="p">${esc(x.pos)}</span><span class="n">${esc(x.name)}</span><span class="t">${x.thru === 18 ? "F" : "Thru " + x.thru}</span><span class="s${x[key] < 0 ? " u" : ""}">${par(x[key])}<small>${testNet ? "Gross " + par(x.toPar) : "Net " + par(x.netToPar)}</small></span></div></li>`).join("")}</ol></div>` : "";
  el.innerHTML = `<a class="crumb" href="#/events">‹ Events</a>
  <div class="test-flag">Test event · practice only. Scores stay on your phone. Nothing goes to the real leaderboard, results or standings.</div>
  <h2>${esc(TEST.name)}</h2><p class="lead">Pretend it's tournament day at ${esc(TEST.course)}. Open a foursome, tap Start test round, and enter scores the way you would on the course.</p>
  ${lb}
  <div class="gfacts"><div><span>Course</span><b>${esc(TEST.course)}</b></div><div><span>Date</span><b>${new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</b></div><div><span>Par</span><b>${P.reduce((a, b) => a + b, 0)}</b></div></div>
  ${TEST.groups.map((g, gi) => `<div class="test-grp"><div class="ghead"><div><h3>${esc(g.label)}</h3><p class="lead">${esc(g.time)}</p></div></div>
    <div class="gplayers">${g.players.map(n => { const r = rows.find(x => x.name === n); return `<div class="gp"><span class="ball on"></span><span class="n">${esc(n)}<small>Course handicap ${hcpOf(n, tee)}</small></span>${r && r.thru ? `<span class="gs"><b${r.netToPar < 0 ? ' class="u"' : ""}>${par(r.netToPar)}</b><small>Net · ${r.thru === 18 ? "F" : "Thru " + r.thru}</small></span>` : ""}</div>`; }).join("")}</div>
    <button type="button" class="start" data-test="${gi}">${g.players.some(n => rows.find(x => x.name === n)) ? "Continue test round" : "Start test round"}</button></div>`).join("")}
  <button type="button" class="ghost" data-testreset="1">Clear test scores</button>`;
  return TEST.name;
}
$("test-body").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.test) openScorer(true, +b.dataset.test);
  if (b.dataset.tnet) { testNet = b.dataset.tnet === "1"; renderTest(); }
  if (b.dataset.testreset && confirm("Clear all test scores on this phone?")) { store.set("tt-test-scores", {}); renderTest(); }
});

function renderGroup(gi) {
  const E = D.event, g = E.groups[gi], el = $("grp-body"), days = evDays();
  if (!g) { el.innerHTML = `<a class="crumb" href="#/event">‹ ${esc(E.name || "Event")}</a><h2>Foursome not found</h2><p class="lead">This foursome isn't on the tee sheet any more.</p>`; return "Foursome"; }
  const me = mine(), canJoin = !!sb && days >= 0 && !me;
  const rows = board(E, scores), P = PARS(E);
  const hcpIdx = n => { const r = (D.roster || []).find(x => x[0] === n); return r && !isNaN(Number(r[1])) ? Number(r[1]).toFixed(1) : ""; };
  const players = [0, 1, 2, 3].map(si => {
    const s = signups.find(x => x.group_idx === gi && x.slot_idx === si);
    if (!s) return `<div class="gp open"><span class="ball"></span><span class="n">Open spot</span>${canJoin ? `<button type="button" class="join-btn" data-g="${gi}" data-s="${si}">Join</button>` : ""}</div>`;
    const r = rows.find(x => x.name === s.name), isMe = me && me.name === s.name;
    return `<div class="gp"><span class="ball on"></span><span class="n">${esc(s.name)}${isMe ? '<span class="you">You</span>' : ""}<small>Handicap ${esc(hcpIdx(s.name) || "–")}</small></span>${r && r.thru ? `<span class="gs"><b${r.toPar < 0 ? ' class="u"' : ""}>${par(r.toPar)}</b><small>${r.thru === 18 ? "F" : "Thru " + r.thru}</small></span>` : ""}${isMe ? `<button type="button" class="leave-btn" data-leave="1">Leave</button>` : ""}</div>`;
  }).join("");
  const n = signups.filter(x => x.group_idx === gi).length;
  const canScore = !!sb && (days === 0 || (isAdmin && days < 0));
  const start = !sb ? "" : canScore
    ? `<button type="button" class="start" data-start="${gi}">${rows.some(x => signups.some(s => s.group_idx === gi && s.name === x.name) && x.thru) ? "Continue round" : "Start round"}</button><p class="hint">One player in the foursome keeps score for everyone. You'll need the group code from the chat.</p>`
    : days > 0 ? `<button type="button" class="start" disabled>Start round opens on ${dt(E.date).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</button><button type="button" class="ghost practice" data-practice="${gi}">Try a practice round (nothing saves)</button>`
    : `<p class="hint">This round is over. Final scores are on the event page.</p>`;
  const t = teeOf(E, (TEES(E)[0] || {}).name);
  el.innerHTML = `<a class="crumb" href="#/event">‹ ${esc(E.name || "Event")}</a>
  <div class="ghead"><div><h2>${esc(g.label)}</h2><p class="lead">${g.time ? `Tees off at ${esc(g.time)}` : "Tee time to be set"}${/^\d{4}-\d{2}-\d{2}$/.test(E.date || "") ? ` on ${dt(E.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}` : ""}.</p></div><span class="gcount">${n}/4</span></div>
  <div class="gfacts"><div><span>Course</span><b>${esc(E.course || "To be picked")}</b></div><div><span>Date</span><b>${/^\d{4}-\d{2}-\d{2}$/.test(E.date || "") ? dt(E.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "TBD"}</b></div><div><span>Par</span><b>${P.reduce((a, b) => a + b, 0)}</b></div></div>
  <div class="gplayers">${players}</div>
  <p class="tee-status" id="grp-status" role="status"></p>
  <div class="gstart">${start}</div>`;
  return `${g.label} · ${E.name || "Event"}`;
}

function resultHTML(r) {
  const meta = [r.fmt, r.n ? r.n + " players" : "", r.course].filter(Boolean).map(esc).join(" · ");
  const first = r.rows.find(x => x[0]);
  const win = first ? (r.teams ? `Team ${esc(first[1])}, ${esc(first[2])}` : `${esc(first[1])}, ${esc(first[2])}`) : "Coming soon";
  const body = r.rows.map((x, i) => r.teams
    ? (x[0] ? `<li class="lb-team${i ? "" : " w"}"><span>${esc(x[0])}</span><span>Team ${esc(x[1])}</span><span>${esc(x[2])}</span></li>` : `<li class="lb-sub"><span></span><span>${esc(x[1])}</span><span>${esc(x[2])}</span></li>`)
    : `<li${i ? "" : ' class="w"'}><span>${esc(x[0])}</span><span>${esc(x[1])}</span><span>${esc(x[2])}</span></li>`).join("");
  return `<p class="lead">${esc(r.date || "Date to be added")}${meta ? ` · ${meta}` : ""}</p><p class="champ">Winner: ${win}</p>${body ? `<ol class="lb big">${body}</ol>` : ""}${r.more ? `<p class="note">${esc(r.more)}</p>` : ""}`;
}
function renderPast(i) {
  const r = D.results[i], el = $("past-body");
  if (!r) { el.innerHTML = `<a class="crumb" href="#/events">‹ Events</a><h2>Event not found</h2>`; return "Events"; }
  pastIdx = i;
  el.innerHTML = `<a class="crumb" href="#/events">‹ Events</a><h2>${esc(r.t)}</h2>${r.cards ? pastCardsHTML(r) : resultHTML(r)}`;
  return r.t;
}
/* past events with hole-by-hole cards (from Squabbit): gross / net toggle */
let pastIdx = -1, pastNet = true;
const pastOpen = new Set();
function pastCardsHTML(r) {
  const c = r.cards, P = c.par, pT = P.reduce((a, b) => a + b, 0), tot = a => a.reduce((x, y) => x + y, 0);
  const meta = [r.fmt, r.course, c.tee ? c.tee + " tees" : ""].filter(Boolean).map(esc).join(" · ");
  const rows = c.p.map(p => ({ name: p.n, ch: p.ch, g: p.g, nt: p.net, gross: tot(p.g), net: tot(p.net), toPar: tot(p.g) - pT, netToPar: tot(p.net) - pT, thru: 18 }));
  const key = pastNet ? "netToPar" : "toPar", R = ranked(rows, key);
  const head = `<tr><th>Hole</th>${P.map((_, i) => `<th>${i + 1}</th>`).join("")}<th>Tot</th></tr><tr><th>Par</th>${P.map(p => `<td>${p}</td>`).join("")}<td>${pT}</td></tr>`;
  const line = (lab, a, on) => `<tr class="${on ? "on" : "off"}"><th>${lab}</th>${a.map((v, i) => `<td>${sym(v, P[i])}</td>`).join("")}<td>${tot(a)}</td></tr>`;
  const seg = `<div class="seg" role="group" aria-label="Score type"><button type="button" data-pnet="0" aria-pressed="${!pastNet}">Gross</button><button type="button" data-pnet="1" aria-pressed="${pastNet}">Net</button></div>`;
  let teams = "";
  if (c.teams && c.teams.length) {
    const T = c.teams.map(t => ({ ...t, total: tot(t.bb), tp: tot(t.bb) - pT })).sort((a, b) => a.total - b.total);
    teams = `<div class="board past-board"><div class="board-top"><div><b>Teams · best ball net</b></div></div><ol class="lbl">${T.map((t, i) => { const open = pastOpen.has("team:" + t.n); return `<li><button type="button" class="lbr" data-pwho="team:${esc(t.n)}" aria-expanded="${open}"><span class="p">${i + 1}</span><span class="n">Team ${esc(t.n)}<small>${t.pl.map(esc).join(", ")}</small></span><span class="t">${t.total}</span><span class="s${t.tp < 0 ? " u" : ""}">${par(t.tp)}</span></button>${open ? `<div class="mini"><table>${head}${line("Best", t.bb, true)}</table></div>` : ""}</li>`; }).join("")}</ol></div>`;
  }
  const board = `<div class="board past-board"><div class="board-top"><div><b>${c.teams ? "Individual cards" : "Leaderboard"}</b></div>${seg}</div>
    <ol class="lbl">${R.map(x => { const open = pastOpen.has(x.name); return `<li><button type="button" class="lbr" data-pwho="${esc(x.name)}" aria-expanded="${open}"><span class="p">${esc(x.pos)}</span><span class="n">${esc(x.name)}<small>Course handicap ${x.ch}</small></span><span class="t">${pastNet ? x.net : x.gross}</span><span class="s${x[key] < 0 ? " u" : ""}">${par(x[key])}<small>${pastNet ? "Gross " + par(x.toPar) : "Net " + par(x.netToPar)}</small></span></button>${open ? `<div class="mini"><table>${head}${line("Gross", x.g, !pastNet)}${line("Net", x.nt, pastNet)}</table></div>` : ""}</li>`; }).join("")}</ol>
    <p class="hint">Tap a name for the hole-by-hole card. Scores from ${esc(c.src || "the scorecards")}${c.tee ? ", " + esc(c.tee) + " tees" : ""}.</p></div>`;
  return `<p class="lead">${esc(r.date || "Date to be added")}${meta ? ` · ${meta}` : ""}</p>${teams}${board}${r.more ? `<p class="note">${esc(r.more)}</p>` : ""}`;
}
$("st-season").addEventListener("click", e => {
  const b = e.target.closest("[data-season]"); if (!b) return;
  const y = +b.dataset.season; stSeason = y === curSeason() ? null : y; render();
});
$("past-body").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || pastIdx < 0) return;
  if (b.dataset.pnet) { pastNet = b.dataset.pnet === "1"; renderPast(pastIdx); return; }
  if (b.dataset.pwho) { const n = b.dataset.pwho; pastOpen.has(n) ? pastOpen.delete(n) : pastOpen.add(n); renderPast(pastIdx); }
});
function renderUpcoming(date) {
  const x = (D.schedule || []).find(y => y && y.date === date), el = $("up-body");
  if (!x) { el.innerHTML = `<a class="crumb" href="#/events">‹ Events</a><h2>Event not found</h2><p class="lead">It may have moved. Check the Events list.</p>`; return "Events"; }
  const exact = x.date.length === 10, cal = exact ? icsHref({ date: x.date, name: x.name, course: x.course, groups: [] }) : "";
  const when = exact ? dt(x.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : dt(x.date + "-01").toLocaleDateString("en-US", { month: "long", year: "numeric" }) + ", exact date TBD";
  el.innerHTML = `<a class="crumb" href="#/events">‹ Events</a><h2>${esc(x.name || "Name TBD")}</h2>
  <div class="gfacts"><div><span>Date</span><b>${esc(when)}</b></div><div><span>Course</span><b>${esc(x.course || "TBD")}</b></div></div>
  <p class="lead">Tee times and live scoring open here once this is the next event. Say you're in for it in the group chat.</p>${cal ? `<p><a class="btnlink" href="${cal}" target="_blank" rel="noopener">Add to my calendar</a> <a class="btnlink" href="${gcalHref({ date: x.date, name: x.name, course: x.course, groups: [] })}" target="_blank" rel="noopener">Google Calendar</a></p>` : ""}`;
  return x.name || "Name TBD";
}

/* ---------- player profiles ---------- */
const initials = n => String(n).split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
const avatar = (n, cls = "") => { const p = profiles.get(n); return p && p.photo_url ? `<img class="av ${cls}" src="${esc(p.photo_url)}" alt="" loading="lazy">` : `<span class="av ${cls}" aria-hidden="true">${esc(initials(n))}</span>`; };
const PFIELDS = [["hometown", "Hometown"], ["college", "College"], ["best_round", "Best round"], ["club", "Go-to club"], ["weakness", "Weakness"]];
function playerStats(n) {
  const R = D.results, played = R.filter(r => r.rows.some(x => String(x[1] || "").trim() === n));
  const st = seasonStats(R).find(p => p.name === n);
  const seasons = [...(D.seasons || []).map(s => ({ year: s.year, pts: (s.standings.find(x => x[0] === n) || [0, 0])[1], champ: s.champion === n })),
    { year: curSeason(), pts: (addPoints(D.standings, pendingPoints()).find(x => x[0] === n) || [0, 0])[1], champ: false }].sort((a, b) => b.year - a.year);
  return { events: played.length, wins: st ? st.wins : 0, best: st && st.best ? st.best.label : "–", avg: st ? st.avg : null, seasons };
}
function renderPlayer(n) {
  const el = $("player-body"), ro = (D.roster || []).find(x => x[0].toLowerCase() === String(n).toLowerCase());
  if (!ro) { el.innerHTML = `<a class="crumb" href="#/roster">‹ Roster</a><h2>Player not found</h2><p class="lead">Check the roster for the full list.</p>`; return "Roster"; }
  const name = ro[0], p = profiles.get(name) || {}, S = playerStats(name), champs = S.seasons.filter(s => s.champ);
  const facts = PFIELDS.filter(([k]) => p[k]).map(([k, l]) => `<div><dt>${l}</dt><dd>${esc(p[k])}</dd></div>`).join("");
  el.innerHTML = `<a class="crumb" href="#/roster">‹ Roster</a>
  <div class="ph">${avatar(name, "lg")}<div class="ph-t">${champs.map(s => `<span class="champ-tag">${s.year} Champion</span>`).join(" ")}<h2>${esc(name)}</h2><p>Handicap index <b>${Number(ro[1]).toFixed(1)}</b></p></div></div>
  <div class="pstats"><div><span>Events</span><b>${S.events}</b></div><div><span>Wins</span><b>${S.wins}</b></div><div><span>Best</span><b>${esc(S.best)}</b></div>${S.seasons.map(s => `<div><span>${s.year} pts</span><b>${s.pts}</b></div>`).join("")}</div>
  ${facts ? `<dl class="pfacts">${facts}</dl>` : ""}
  ${p.bio ? `<h3>Bio</h3><p class="pbio">${esc(p.bio)}</p>` : ""}
  ${!facts && !p.bio ? `<p class="lead">No profile yet. ${esc(name.split(" ")[0])} can add a photo and bio in a minute.</p>` : ""}
  <p><a class="btnlink" href="#/profile?n=${encodeURIComponent(name)}">${facts || p.bio ? "Update this profile" : "Build this profile"}</a></p>`;
  return name;
}
let pfPhoto = null, pfFile = null, pfCrop = null;
function renderProfileForm() {
  const el = $("pform-body"), q = new URLSearchParams((location.hash.split("?")[1]) || ""), names = (D.roster || []).map(x => x[0]).sort((a, b) => a.split(" ").slice(-1)[0].localeCompare(b.split(" ").slice(-1)[0]));
  const pre = q.get("n") && names.includes(q.get("n")) ? q.get("n") : (store.get("tt-name") && names.includes(store.get("tt-name")) ? store.get("tt-name") : "");
  pfPhoto = null; pfFile = null; pfCrop = null;
  el.innerHTML = `<a class="crumb" href="#/roster">‹ Roster</a><h2>Build your profile</h2>
  <p class="lead">Pick your name, add a photo and a few answers. Marc checks it before it shows on the roster.</p>
  <form id="pf" class="pform">
    <label class="f"><span>Your name</span><select id="pf-name" required><option value="">Choose your name</option>${names.map(n => `<option${n === pre ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <div class="pf-photo"><span class="av lg" id="pf-prev">?</span><div class="pf-btns"><label class="btnlink ghost">Choose photo<input type="file" id="pf-file" accept="image/*" hidden></label><button type="button" class="btnlink ghost" id="pf-recrop" hidden>Adjust crop</button></div></div>
    ${PFIELDS.map(([k, l]) => `<label class="f"><span>${l}</span><input id="pf-${k}" maxlength="${k === "weakness" ? 80 : 60}" placeholder="${{ hometown: "Tampa, FL", college: "USF", best_round: "78 at Heritage Isles", club: "56° wedge", weakness: "Three-putts" }[k]}"></label>`).join("")}
    <label class="f"><span>Short bio (a few sentences)</span><textarea id="pf-bio" rows="4" maxlength="600"></textarea></label>
    <button type="submit" class="save" id="pf-go">Send for approval</button>
    <p class="hint" id="pf-msg" role="status"></p>
  </form>`;
  const fill = () => { const n = $("pf-name").value, p = profiles.get(n) || {}; PFIELDS.forEach(([k]) => $(`pf-${k}`).value = p[k] || ""); $("pf-bio").value = p.bio || "";
    if (!pfPhoto) $("pf-prev").outerHTML = p.photo_url ? `<img class="av lg" id="pf-prev" src="${esc(p.photo_url)}" alt="">` : `<span class="av lg" id="pf-prev">${n ? esc(initials(n)) : "?"}</span>`; };
  fill(); $("pf-name").addEventListener("change", fill);
  $("pf-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return; $("pf-msg").textContent = "Getting your photo ready…";
    try { const out = await cropPhoto(f); e.target.value = ""; if (!out) { $("pf-msg").textContent = ""; return; } pfFile = f; pfCrop = out.state; pfPhoto = out.data; $("pf-recrop").hidden = false; $("pf-prev").outerHTML = `<img class="av lg" id="pf-prev" src="${pfPhoto}" alt="">`; $("pf-msg").textContent = ""; }
    catch (err) { pfPhoto = null; $("pf-msg").textContent = "That photo couldn't be read. Try a different one."; }
  });
  $("pf-recrop").addEventListener("click", async () => {
    if (!pfFile) return;
    const out = await cropPhoto(pfFile, pfCrop).catch(() => null); if (!out) return;
    pfCrop = out.state; pfPhoto = out.data; $("pf-prev").outerHTML = `<img class="av lg" id="pf-prev" src="${pfPhoto}" alt="">`;
  });
  $("pf").addEventListener("submit", async e => {
    e.preventDefault(); const n = $("pf-name").value; if (!n) { $("pf-msg").textContent = "Pick your name first."; return; }
    if (!sb) { $("pf-msg").textContent = "Can't reach the server right now. Try again in a minute."; return; }
    $("pf-go").disabled = true; $("pf-msg").textContent = "Sending…";
    const v = id => $(id).value.trim(), args = { p_name: n, p_bio: v("pf-bio"), p_quote: "", p_home_course: "", p_photo: pfPhoto || "" };
    PFIELDS.forEach(([k]) => args["p_" + k] = v(`pf-${k}`));
    const { error } = await sb.rpc("submit_profile", args);
    $("pf-go").disabled = false;
    if (error) { const m = error.message || ""; $("pf-msg").textContent = m.includes("not_on_roster") ? "That name isn't on the roster." : m.includes("bad_photo") ? "That photo is too big. Try another." : "Couldn't send it. Try again in a minute."; return; }
    store.set("tt-name", n);
    el.innerHTML = `<a class="crumb" href="#/roster">‹ Roster</a><h2>Got it, ${esc(n.split(" ")[0])}</h2><p class="lead">Your profile goes up as soon as Marc approves it.</p><p><a class="btnlink" href="#/roster">Back to the roster</a></p>`;
  });
  return "Build your profile";
}
/* crop step: drag and pinch (or the slider) to frame the face in a circle, then Use photo */
function cropPhoto(file, prev) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("bad image")); };
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight, ov = document.createElement("div");
      ov.className = "crop-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Crop your photo");
      ov.innerHTML = `<div class="crop-box"><h3>Frame your photo</h3><p class="hint">Drag to move. Pinch or use the slider to zoom.</p><div class="crop-vp"><img alt="" draggable="false"><span class="crop-ring"></span></div>
        <label class="crop-zoom"><span>Zoom</span><input type="range" min="1" max="4" step="0.01" value="1"></label>
        <div class="row-btns"><button type="button" class="ghost" data-c="cancel">Cancel</button><button type="button" class="save" data-c="use">Use photo</button></div></div>`;
      document.body.appendChild(ov); document.body.style.overflow = "hidden";
      const vp = ov.querySelector(".crop-vp"), im = ov.querySelector("img"), zr = ov.querySelector("input");
      im.src = url; im.style.width = w + "px"; im.style.height = h + "px";
      let V = vp.clientWidth, base = V / Math.min(w, h), z = prev ? prev.z : 1, ox = prev ? prev.x * V : 0, oy = prev ? prev.y * V : 0;
      const clamp = () => { const dw = w * base * z, dh = h * base * z; ox = Math.max(-(dw - V) / 2, Math.min((dw - V) / 2, ox)); oy = Math.max(-(dh - V) / 2, Math.min((dh - V) / 2, oy)); };
      const draw = () => { clamp(); im.style.transform = `translate(-50%,-50%) translate(${ox}px,${oy}px) scale(${base * z})`; zr.value = z; };
      const setZ = nz => { const k = Math.max(1, Math.min(4, nz)) / z; ox *= k; oy *= k; z *= k; draw(); };
      draw();
      const pts = new Map(); let last = null;
      const snap = () => { const a = [...pts.values()]; return a.length > 1 ? { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) } : a.length ? { x: a[0].x, y: a[0].y, d: 0 } : null; };
      vp.addEventListener("pointerdown", e => { vp.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = snap(); e.preventDefault(); });
      vp.addEventListener("pointermove", e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const n = snap();
        if (last && n) { ox += n.x - last.x; oy += n.y - last.y; if (n.d && last.d) setZ(z * n.d / last.d); else draw(); } last = n; });
      const up = e => { pts.delete(e.pointerId); last = snap(); };
      vp.addEventListener("pointerup", up); vp.addEventListener("pointercancel", up);
      vp.addEventListener("wheel", e => { e.preventDefault(); setZ(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
      zr.addEventListener("input", () => setZ(+zr.value));
      const done = out => { ov.remove(); document.body.style.overflow = ""; URL.revokeObjectURL(url); res(out); };
      ov.addEventListener("click", e => {
        const c = e.target.closest("[data-c]"); if (!c) return;
        if (c.dataset.c === "cancel") return done(null);
        const k = base * z, side = V / k, sx = w / 2 + (-V / 2 - ox) / k, sy = h / 2 + (-V / 2 - oy) / k, cv = document.createElement("canvas");
        cv.width = cv.height = Math.round(Math.min(640, side)); cv.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, cv.width, cv.height);
        done({ data: cv.toDataURL("image/jpeg", 0.82), state: { z, x: ox / V, y: oy / V } });
      });
    };
    img.src = url;
  });
}
function shrinkPhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const S = 640, w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h), c = document.createElement("canvas"); c.width = c.height = Math.min(S, side);
      c.getContext("2d").drawImage(img, (w - side) / 2, Math.max(0, (h - side) / 2.6), side, side, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("bad image")); };
    img.src = url;
  });
}

/* ---------- picking a spot ---------- */
let pickAt = null;
const teeMsg = m => { $("tee-status").textContent = m || ""; const g = $("grp-status"); if (g) g.textContent = m || ""; };
async function onSheetClick(e) {
  const b = e.target.closest("button"); if (!b || !sb) return;
  if (b.dataset.start || b.dataset.practice) { const gi = +(b.dataset.start || b.dataset.practice); const c = store.get(cardKey()) || { g: null, extra: [] }; if (c.g !== gi) c.extra = []; c.g = gi; store.set(cardKey(), c); openScorer(!!b.dataset.practice); return; }
  if (b.dataset.g) {
    pickAt = { g: +b.dataset.g, s: +b.dataset.s };
    const g = D.event.groups[pickAt.g];
    $("pick-where").textContent = `${g.label}${g.time ? `, ${g.time}` : ""}`;
    const taken = new Set(signups.map(x => x.name));
    const names = fieldList().filter(n => !taken.has(n)).sort((a, b) => a.localeCompare(b));
    const last = store.get("tt-name");
    $("pick-name").innerHTML = `<option value="">Choose your name</option>` + names.map(n => `<option${n === last ? " selected" : ""}>${esc(n)}</option>`).join("");
    $("pick-err").textContent = "";
    $("pick-go").disabled = false;
    $("pick").showModal();
  } else if (b.dataset.leave) {
    const m = mine(); if (!m) return;
    b.disabled = true; teeMsg("Leaving…");
    const { data, error } = await sb.rpc("drop_spot", { p_token: m.token });
    if (error) { b.disabled = false; teeMsg("Couldn't leave that spot. Try again, or ask in the group chat."); return; }
    store.del(myKey());
    teeMsg(data ? "You left your spot. Pick another any time." : "That spot was already cleared.");
    await loadSignups(); render();
  }
}
$("groups").addEventListener("click", onSheetClick);
$("grp-body").addEventListener("click", onSheetClick);
$("pick-cancel").addEventListener("click", () => $("pick").close());
$("pick-form").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("pick-name").value, code = "";
  if (!name) { $("pick-err").textContent = "Choose your name."; return; }
  $("pick-go").disabled = true; $("pick-err").textContent = "";
  const { data, error } = await sb.rpc("claim_spot", { p_code: code, p_event: D.event.date, p_group: pickAt.g, p_slot: pickAt.s, p_name: name });
  if (error) {
    $("pick-go").disabled = false;
    const m = String(error.message || "");
    $("pick-err").textContent =
      m.includes("wrong_code") ? "That group code isn't right. Check the group chat." :
      m.includes("taken") ? "Someone just took that spot. Close this and pick another." :
      m.includes("already_in") ? "You already have a spot for this event. Leave it first to switch." :
      m.includes("not_in_field") ? "You're not on the list for this event. Ask in the group chat." :
      m.includes("wrong_event") ? "The event just changed. Reload the page and try again." :
      "Couldn't save your pick. Check your connection and try again.";
    if (m.includes("taken")) { await loadSignups(); render(); }
    return;
  }
  store.set(myKey(), { token: data, name });
  store.set("tt-name", name);
  $("pick").close();
  teeMsg(`You're in, ${name}. See you on the tee.`);
  await loadSignups(); render();
});


/* ---------- scorer ---------- */
const cardKey = () => `tt-card-${D.event.date}`, qKey = () => `tt-q-${D.event.date}`;
let scHole = 1, sending = false, practice = false, prac = {}, testG = null;
const queue = () => store.get(qKey()) || {};
const myVal = (name, hole) => { if (practice) return prac[`${name}|${hole}`] ?? null; const q = queue(), k = `${name}|${hole}`; if (k in q) return q[k].v; const r = scores.find(x => x.name === name && x.hole === hole); return r ? r.strokes : null; };
function scCard() {
  const c = store.get(cardKey()) || { g: null, extra: [] };
  if (!c.tee || !teeOf(D.event, c.tee)) c.tee = (TEES(D.event)[0] || {}).name || "";
  if (practice && testG !== null) { const t = store.get("tt-test-tee"); return { g: null, extra: [], tee: t && teeOf(D.event, t) ? t : c.tee, names: TEST.groups[testG].players }; }
  const fromSheet = c.g === null ? [] : signups.filter(x => x.group_idx === c.g).sort((a, b) => a.slot_idx - b.slot_idx).map(x => x.name);
  return { ...c, names: [...new Set([...fromSheet, ...(c.extra || [])])].slice(0, 6) };
}
function syncBar() {
  const n = D ? Object.keys(queue()).length : 0, el = $("syncbar");
  el.hidden = !n || practice;
  if (n) el.innerHTML = `<b>${n} score${n === 1 ? "" : "s"} saved on this phone</b><span>${navigator.onLine === false ? "No signal. They'll send by themselves when you're back in range." : "Sending now…"}</span>`;
}
function scStatus() {
  syncBar();
  if (practice) { $("sc-status").textContent = testG !== null ? "Test round: scores stay on this phone only. Nothing goes to the real leaderboard or standings." : "Practice round: nothing is saved or sent, and the leaderboard doesn't change."; return; }
  const n = Object.keys(queue()).length;
  $("sc-status").textContent = n ? `${n} score${n === 1 ? "" : "s"} waiting to send. ${navigator.onLine === false ? "They'll send when you have signal." : "Sending…"}` : "All scores saved.";
}
let scMode = "card", scWho = null, scPick = null, scMore = false;
// short column names; first names unless two players in the card share one
function shortNames(names) {
  const first = n => n.split(" ")[0], m = {};
  names.forEach(n => { const f = first(n), dup = names.filter(x => first(x) === f).length > 1; m[n] = dup ? `${f} ${(n.split(" ").slice(-1)[0] || "")[0] || ""}.` : f; });
  return m;
}
const nextHoleOf = names => { for (let i = 1; i <= 18; i++) if (!names.every(n => myVal(n, i))) return i; return 0; };
const LABEL = d => d <= -3 ? "Albatross" : d === -2 ? "Eagle" : d === -1 ? "Birdie" : d === 0 ? "Par" : d === 1 ? "Bogey" : d === 2 ? "Double" : d === 3 ? "Triple" : `+${d}`;
function openHole(h, names) { scMode = "entry"; scHole = h; scWho = names.find(n => !myVal(n, h)) || names[0]; scPick = null; scMore = false; }
function drawScorer() {
  const E = D.event, P = PARS(E), c = scCard(), b = $("sc-body"), code = store.get("tt-code");
  $("sc-h").textContent = practice ? (testG !== null ? `Test · ${TEST.groups[testG].label}` : "Practice scorecard") : (c.g !== null && E.groups[c.g] ? E.groups[c.g].label : (E.name || "Scorecard"));
  const field = fieldList().filter(n => !c.names.includes(n)).sort((a, x) => a.localeCompare(x));
  const setup = `<div class="sc-setup">
    ${TEES(E).length ? `<div class="f"><span>Tees your group plays</span><div class="tees">${TEES(E).map(t => `<button type="button" data-tee="${esc(t.name)}" aria-pressed="${c.tee === t.name}" class="ghost">${esc(t.name)}<small>${t.yards ? t.yards.reduce((a, b) => a + b, 0) + " yds" : ""}</small></button>`).join("")}</div></div>` : ""}
    ${testG !== null ? "" : `<label class="f"><span>Your foursome</span><select id="sc-g"><option value="">Choose</option>${E.groups.map((g, gi) => `<option value="${gi}"${c.g === gi ? " selected" : ""}>${esc(g.label)}${g.time ? `, ${esc(g.time)}` : ""}</option>`).join("")}</select></label>
    <label class="f"><span>Add a player who isn't on the tee sheet</span><select id="sc-add"><option value="">Choose</option>${field.map(n => `<option>${esc(n)}</option>`).join("")}</select></label>`}
  </div>`;
  if (!c.names.length) { scMode = "card"; b.innerHTML = setup + `<p class="hint">${c.g === null ? "Pick your foursome to load its players from the tee sheet, or add players one by one." : "Nobody has picked a spot in this foursome yet. Add the players who are playing together."}</p>`; scStatus(); return; }
  const sn = shortNames(c.names), tee = teeOf(E, c.tee), S = SI(E);
  const CH = {}; c.names.forEach(n => { CH[n] = hcpOf(n, c.tee); });
  const gets = (n, i) => getsOn(CH[n], S[i - 1]);
  const dots = k => k > 0 ? `<i class="stk" aria-label="${k} stroke${k > 1 ? "s" : ""}">${"•".repeat(Math.min(k, 3))}</i>` : k < 0 ? `<i class="stk plus" aria-label="gives a stroke">+</i>` : "";
  if (scMode === "entry" && c.names.includes(scWho)) {
    const h = scHole, p = P[h - 1], v = myVal(scWho, h), pick = scPick ?? v;
    let nums = [p - 2, p - 1, p, p + 1, p + 2, p + 3].filter(x => x >= 1);
    if (scMore) nums = Array.from({ length: 15 }, (_, i) => i + 1);
    if (pick && !nums.includes(pick)) nums.push(pick);
    nums.sort((x, y) => x - y);
    const left = c.names.filter(n => n !== scWho && !myVal(n, h));
    b.innerHTML = `<div class="se-top"><button type="button" class="linkbtn dark" data-back="1">‹ Scorecard</button><div class="se-hole"><b>Hole ${h}</b><span>Par ${p}${tee && tee.yards ? ` · ${tee.yards[h - 1]} yds` : ""} · Hcp ${S[h - 1]}</span></div></div>
    <div class="se-who" role="tablist" aria-label="Players">${c.names.map(n => { const x = myVal(n, h); return `<button type="button" role="tab" data-pwho="${esc(n)}" aria-selected="${n === scWho}"><span>${esc(sn[n])}${dots(gets(n, h))}</span><b class="sym ${mark(x, p)}">${x || "–"}</b></button>`; }).join("")}</div>
    <h3 class="se-name">${esc(scWho)}</h3>
    <p class="se-stk">${(k => k > 0 ? `Gets ${k} stroke${k > 1 ? "s" : ""} here${pick ? `: a ${pick} is a net ${pick - k}` : ""}.` : k < 0 ? `Gives back a stroke here${pick ? `: a ${pick} is a net ${pick + 1}` : ""}.` : "No stroke on this hole.")(gets(scWho, h))} Course handicap ${CH[scWho]}.</p>
    <div class="se-nums${scMore ? " all" : ""}" role="group" aria-label="Score for ${esc(scWho)} on hole ${h}">${nums.map(o => `<button type="button" data-pick="${o}" aria-pressed="${o === pick}" class="${o === p ? "par" : ""}"><span class="sym ${mark(o, p)}">${o}</span>${scMore ? "" : `<small>${LABEL(o - p)}</small>`}</button>`).join("")}</div>
    <button type="button" class="linkbtn dark se-more" data-more="1">${scMore ? "Show fewer numbers" : "More numbers (higher scores)"}</button>
    <button type="button" class="se-ok" data-ok="1" ${pick ? "" : "disabled"}>${pick ? `Confirm ${pick} for ${esc(sn[scWho])}` : "Pick a score"}</button>
    <p class="hint">${left.length ? `Next up: ${esc(left.map(n => sn[n]).join(", "))}.` : "Last score for this hole. Confirming takes you back to the scorecard."}</p>
    <div class="se-alt"><button type="button" class="se-btn cancel" data-back="1">Cancel</button>${v ? `<button type="button" class="se-btn clear" data-clr="${esc(scWho)}">Clear ${esc(sn[scWho])}'s score</button>` : ""}</div>`;
    scStatus(); return;
  }
  scMode = "card";
  const nh = nextHoleOf(c.names);
  const cell = (n, i) => { const v = myVal(n, i); return `<td>${dots(gets(n, i))}${v ? `<span class="sym ${mark(v, P[i - 1])}">${v}</span>` : ""}</td>`; };
  const sum = (n, a, z) => { let t = 0; for (let i = a; i <= z; i++) t += myVal(n, i) || 0; return t || ""; };
  const row = i => `<tr data-hole="${i}" class="${c.names.every(n => myVal(n, i)) ? "done" : ""}${i === nh ? " nexthole" : ""}"><th><button type="button" data-hole="${i}" aria-label="Score hole ${i}">${i}</button></th><td class="par">${P[i - 1]}</td>${c.names.map(n => cell(n, i)).join("")}</tr>`;
  const tot = (label, a, z, cls) => `<tr class="${cls}"><th>${label}</th><td class="par">${P.slice(a - 1, z).reduce((x, y) => x + y, 0)}</td>${c.names.map(n => `<td>${sum(n, a, z)}</td>`).join("")}</tr>`;
  const toPar = (n, net) => { let t = 0, k = 0; for (let i = 1; i <= 18; i++) { const v = myVal(n, i); if (v) { t += v - P[i - 1] - (net ? gets(n, i) : 0); k++; } } return k ? par(t) : "–"; };
  const netTot = n => { let t = 0, k = 0; for (let i = 1; i <= 18; i++) { const v = myVal(n, i); if (v) { t += v - gets(n, i); k++; } } return k ? t : ""; };
  b.innerHTML = `${nh ? `<button type="button" class="se-go" data-hole="${nh}">Score hole ${nh} <span>›</span></button>` : `<p class="se-done">All 18 holes are in. Nice round.</p>`}
  <div class="sc-cardwrap"><table class="sc-card"><thead><tr><th>Hole</th><th class="par">Par</th>${c.names.map(n => `<th>${esc(sn[n])}<small>CH ${CH[n]}</small></th>`).join("")}</tr></thead>
  <tbody>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(row).join("")}${tot("Out", 1, 9, "sub")}${[10, 11, 12, 13, 14, 15, 16, 17, 18].map(row).join("")}${tot("In", 10, 18, "sub")}${tot("Total", 1, 18, "sub grand")}
  <tr class="topar"><th colspan="2">Gross to par</th>${c.names.map(n => `<td>${toPar(n)}</td>`).join("")}</tr>
  <tr class="sub net"><th colspan="2">Net</th>${c.names.map(n => `<td>${netTot(n)}</td>`).join("")}</tr>
  <tr class="topar net"><th colspan="2">Net to par</th>${c.names.map(n => `<td>${toPar(n, true)}</td>`).join("")}</tr></tbody></table></div>
  <p class="hint">Dots show the holes where a player gets a stroke (CH is course handicap, from the ${esc(c.tee || "")} tees). Tap any hole to enter or fix scores.${practice ? "" : " Every score saves as soon as you confirm it."}</p>
  <details class="sc-more"><summary>Foursome, tees and players</summary>${setup}${(c.extra || []).length ? `<div class="row-btns">${c.extra.map(n => `<button type="button" class="linkbtn dark" data-unadd="${esc(n)}">Remove ${esc(n)}</button>`).join("")}</div>` : ""}</details>`;
  scStatus();
}
function setScore(name, hole, val) {
  if (practice) { prac[`${name}|${hole}`] = val; if (testG !== null) store.set("tt-test-scores", prac); return; }
  const q = queue(); q[`${name}|${hole}`] = { v: val, t: scCard().tee || "" }; store.set(qKey(), q);
  flush();
}
async function flush() {
  if (sending || !sb) return; sending = true;
  try {
    let q = queue();
    for (const k of Object.keys(q)) {
      const [name, hole] = [k.slice(0, k.lastIndexOf("|")), +k.slice(k.lastIndexOf("|") + 1)];
      const ent = q[k] && typeof q[k] === "object" ? q[k] : { v: q[k], t: "" }, val = ent.v;
      const { error } = await sb.rpc("post_score", { p_code: "", p_event: D.event.date, p_name: name, p_hole: hole, p_strokes: val, p_tee: ent.t || null });
      if (error) {
        const m = String(error.message || "");
        if (m.includes("wrong_code")) { $("sc-status").textContent = "That group code isn't right, so scores aren't saving. Fix it under Foursome, code and players."; sending = false; return; }
        if (m.includes("wrong_event") || m.includes("not_in_field")) { q = queue(); delete q[k]; store.set(qKey(), q); $("sc-status").textContent = `Couldn't save ${name}'s score: they're not in this event's field.`; continue; }
        break; // probably offline: keep the rest for later
      }
      q = queue(); if (q[k] && q[k].v === val) { delete q[k]; store.set(qKey(), q); }
      const i = scores.findIndex(x => x.name === name && x.hole === hole);
      if (val === null) { if (i >= 0) scores.splice(i, 1); } else if (i >= 0) scores[i].strokes = val; else scores.push({ name, hole, strokes: val, tee: ent.t || null });
    }
  } finally { sending = false; }
  if (!$("sc").hidden) { drawScorer(); } renderBoard(evDays()); syncBar();
  if (Object.keys(queue()).length) setTimeout(flush, 8000);
}
addEventListener("online", flush);
setInterval(() => { const t = etDate(); if (t !== today) { today = t; if (D) { render(); renderRoute(); } } }, 20000);
// keep the box you're typing in above the phone's keyboard
document.addEventListener("focusin", e => { const t = e.target; if (t.matches && t.matches("input,select,textarea") && innerWidth < 761) setTimeout(() => t.scrollIntoView({ block: "center", behavior: "smooth" }), 300); });
addEventListener("offline", () => { if (D) { syncBar(); if (!$("sc").hidden) scStatus(); } });
function openScorer(p, tg = null) {
  practice = p; testG = tg; if (p) prac = tg !== null ? (store.get("tt-test-scores") || {}) : {};
  scMode = "card"; scWho = null; scPick = null; scMore = false;
  $("sc").hidden = false; document.body.style.overflow = "hidden"; drawScorer();
}
$("sc-open").addEventListener("click", () => openScorer(false));
$("lb-body").addEventListener("click", e => { if (e.target.closest("#sc-try")) openScorer(true); });
$("sc-close").addEventListener("click", () => { $("sc").hidden = true; document.body.style.overflow = ""; if (!practice) flush(); const wasTest = testG !== null; practice = false; testG = null; if (wasTest) renderRoute(); });
$("sc").addEventListener("change", e => {
  const c = store.get(cardKey()) || { g: null, extra: [] };
  if (e.target.id === "sc-g") { c.g = e.target.value === "" ? null : +e.target.value; store.set(cardKey(), c); drawScorer(); }
  if (e.target.id === "sc-add" && e.target.value) { c.extra = [...new Set([...(c.extra || []), e.target.value])]; store.set(cardKey(), c); drawScorer(); }
  if (e.target.id === "sc-code") { store.set("tt-code", e.target.value.trim()); flush(); }
});
$("sc").addEventListener("click", e => {
  const b = e.target.closest("button") || e.target.closest("tr[data-hole]"); if (!b) return;
  const c = scCard();
  if (b.dataset.hole) { openHole(+b.dataset.hole, c.names); drawScorer(); $("sc-body").scrollTop = 0; }
  else if (b.dataset.back) { scMode = "card"; drawScorer(); }
  else if (b.dataset.pwho) { scWho = b.dataset.pwho; scPick = null; scMore = false; drawScorer(); }
  else if (b.dataset.pick) { scPick = +b.dataset.pick; drawScorer(); }
  else if (b.dataset.more) { scMore = !scMore; drawScorer(); }
  else if (b.dataset.ok) {
    const val = scPick ?? myVal(scWho, scHole); if (!val) return;
    setScore(scWho, scHole, val);
    const i = c.names.indexOf(scWho), order = [...c.names.slice(i + 1), ...c.names.slice(0, i)];
    const nxt = order.find(n => !myVal(n, scHole));
    if (nxt) { scWho = nxt; scPick = null; scMore = false; } else scMode = "card";
    drawScorer(); $("sc-body").scrollTop = 0;
  }
  else if (b.dataset.clr) { setScore(b.dataset.clr, scHole, null); scPick = null; drawScorer(); }
  else if (b.dataset.tee) { if (testG !== null) store.set("tt-test-tee", b.dataset.tee); else { const k = store.get(cardKey()) || { g: null, extra: [] }; k.tee = b.dataset.tee; store.set(cardKey(), k); } drawScorer(); }
  else if (b.dataset.unadd) { const k = store.get(cardKey()) || { g: null, extra: [] }; k.extra = (k.extra || []).filter(x => x !== b.dataset.unadd); store.set(cardKey(), k); drawScorer(); }
});

/* ---------- organizer login ---------- */
$("loginlink").addEventListener("click", () => {
  if (!sb) { alertBox("The organizer login works once the site is connected to its database."); return; }
  if (isAdmin) { openAdmin(); return; }
  $("login-err").textContent = ""; $("login-go").disabled = false; $("login").showModal();
});
$("login-cancel").addEventListener("click", () => $("login").close());
$("login-form").addEventListener("submit", async e => {
  e.preventDefault();
  $("login-go").disabled = true; $("login-err").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("login-email").value.trim(), password: $("login-pass").value });
  if (error) { $("login-go").disabled = false; $("login-err").textContent = "That email and password didn't work."; return; }
  const { data: okAdmin } = await sb.rpc("claim_first_admin");
  if (!okAdmin) { await sb.auth.signOut(); $("login-go").disabled = false; $("login-err").textContent = "This account isn't an organizer for this site."; return; }
  $("login-pass").value = "";
  $("login").close();
  setAdmin(true); openAdmin();
});
function alertBox(m) { location.hash = "#/event"; teeMsg(m); }
function setAdmin(v) { isAdmin = v; $("loginlink").textContent = v ? "Open admin" : "Organizer login"; if (D) render(); }

/* ---------- admin ---------- */
let subs = null;
let draft = null, tab = "event", dirty = false, banned = null, bannedOrig = [], groupCode = null, codeOrig = null;
const TABS = [["event", "Next event"], ["tee", "Tee times"], ["scores", "Scores"], ["schedule", "Schedule"], ["standings", "Standings"], ["results", "Past events"], ["roster", "Roster"], ["banned", "Banned"], ["profiles", "Profiles"]];
const lines = s => String(s).split("\n").map(l => l.trim()).filter(Boolean);
const csv = l => l.split(",").map(x => x.trim());
const fld = (id, label, val, type = "text", extra = "") => `<label class="f"><span>${label}</span><input id="${id}" type="${type}" value="${esc(val)}" ${extra}></label>`;
const msg = m => { $("adm-msg").textContent = m; };

function readForm() {
  if (!draft) return; const E = draft.event; const v = id => $(id)?.value;
  if (tab === "event" && $("a-news")) draft.announcement = v("a-news").trim();
  if (tab === "event" && $("a-name")) { E.name = v("a-name").trim(); E.date = v("a-date"); E.course = v("a-course").trim(); E.shortlist = csv(v("a-short")).filter(Boolean); E.field = v("a-field").trim(); E.teeNote = v("a-teenote").trim(); E.inList = csv(v("a-in")).filter(Boolean); }
  if (tab === "tee" && $("a-g0-label")) E.groups.forEach((g, gi) => { g.label = v(`a-g${gi}-label`).trim() || `Foursome ${gi + 1}`; g.time = v(`a-g${gi}-time`).trim(); g.maybe = $(`a-g${gi}-maybe`).checked; });
  if (tab === "standings" && $("a-st")) { draft.standings = lines(v("a-st")).map(l => { const c = csv(l); const n = Number(c.at(-1)); return [c.slice(0, -1).join(", ") || c[0], isNaN(n) ? 0 : n]; }).filter(x => x[0]); draft.league.format = v("a-lfmt").trim(); draft.league.note = v("a-lnote").trim(); }
  if (tab === "results" && $("res-ed")) draft.results = draft.results.map((r, i) => {
    const teams = $(`a-r${i}-teams`).checked;
    const rows = lines(v(`a-r${i}-rows`)).map(l => { if (teams && /^-/.test(l)) { const c = csv(l.replace(/^-\s*/, "")); return ["", c.slice(0, -1).join(", ") || c[0], c.length > 1 ? c.at(-1) : ""]; } const c = csv(l); return c.length >= 3 ? [c[0], c.slice(1, -1).join(", "), c.at(-1)] : ["", c[0], c[1] || ""]; });
    return { ...r, t: v(`a-r${i}-t`).trim() || "Event", date: v(`a-r${i}-date`).trim(), fmt: v(`a-r${i}-fmt`).trim(), course: v(`a-r${i}-course`).trim(), n: Number(v(`a-r${i}-n`)) || 0, more: v(`a-r${i}-more`).trim(), teams, rows };
  });
  if (tab === "roster" && $("a-ro")) draft.roster = lines(v("a-ro")).map(l => { const c = csv(l); const n = Number(c.at(-1)); return [c.slice(0, -1).join(", ") || c[0], isNaN(n) ? 0 : n]; }).filter(x => x[0]);
  if (tab === "settings" && $("a-gc")) groupCode = v("a-gc").trim();
  if (tab === "scores" && $("a-pars")) { const nums = s => csv(s).map(Number).filter(n => n > 0); const pp = nums(v("a-pars")), ss = nums(v("a-si")); if (pp.length === 18) E.pars = pp; if (ss.length === 18) E.si = ss; }
  if (tab === "schedule" && $("a-sch")) draft.schedule = lines(v("a-sch")).map(l => { const c = csv(l); return { date: c[0] || "", name: c[1] || "", course: c.slice(2).join(", ") }; }).filter(x => SCHED_RE.test(x.date));
}
const rowsText = r => r.rows.map(x => r.teams && !x[0] ? `- ${x[1]}, ${x[2]}` : `${x[0]}, ${x[1]}, ${x[2]}`).join("\n");

function drawAdmin() {
  $("tabs").innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === tab}" data-tab="${k}">${l}</button>`).join("");
  const E = draft.event, b = $("adm-body");
  if (tab === "event") b.innerHTML = `<label class="f"><span>Announcement. Shows in a bar at the top of the site for everyone. Leave empty to hide it.</span><textarea id="a-news" rows="2">${esc(draft.announcement || "")}</textarea></label><p class="hint">Change the date when the next event is set; the tee sheet starts fresh for each new date. Leave Course empty to show the shortlist.</p><div class="fg">
 ${fld("a-name", "Event name", E.name)}${fld("a-date", "Date", E.date, "date")}${fld("a-course", "Course (once picked)", E.course)}${fld("a-short", "Shortlist, comma separated", (E.shortlist || []).join(", "))}
 ${fld("a-teenote", "Tee times line", E.teeNote)}${fld("a-field", "Field note", E.field)}</div>
 <label class="f"><span>Who's in, comma separated. Only these players can pick a tee time. Leave empty to let anyone on the roster pick.</span><textarea id="a-in" rows="3">${esc((E.inList || []).join(", "))}</textarea></label>`;
  if (tab === "tee") {
    const names = fieldList().filter(n => !signups.some(s => s.name === n)).sort((a, c) => a.localeCompare(c));
    b.innerHTML = `<p class="hint">Players pick their own spots on the site. Changes to players here happen right away; names and times are saved with the Save button.</p><div class="tg">${E.groups.map((g, gi) => {
      const rows = [0, 1, 2, 3].map(si => { const s = signups.find(x => x.group_idx === gi && x.slot_idx === si); return `<div class="slotrow">${s ? `<b>${esc(s.name)}</b><button type="button" class="ghost sm" data-rm="${s.id}">Remove</button>` : `<span class="open">Open</span>`}</div>`; }).join("");
      const full = signups.filter(s => s.group_idx === gi).length >= 4;
      return `<fieldset class="card"><legend>${esc(g.label)}</legend>${fld(`a-g${gi}-label`, "Name", g.label)}${fld(`a-g${gi}-time`, "Tee time", g.time, "text", 'placeholder="e.g. 8:10 am"')}
 <label class="chk"><input type="checkbox" id="a-g${gi}-maybe" ${g.maybe ? "checked" : ""}> Only if we fill it</label><div class="gs">${rows}</div>
 ${full ? "" : `<div class="fg"><label class="f"><span>Add a player</span><select id="a-add-${gi}"><option value="">Choose</option>${names.map(n => `<option>${esc(n)}</option>`).join("")}</select></label></div><button type="button" class="ghost sm" data-addp="${gi}">Add to ${esc(g.label)}</button>`}</fieldset>`;
    }).join("")}</div><div class="row-btns"><button type="button" class="ghost" id="a-addg">Add a foursome</button>${E.groups.length > 1 ? `<button type="button" class="ghost" id="a-delg">Remove the last foursome</button>` : ""}</div>`;
  }
  if (tab === "standings") b.innerHTML = `<div class="fg">${fld("a-lfmt", "Season format", draft.league.format)}${fld("a-lnote", "Note under the table", draft.league.note)}</div>
 <label class="f"><span>Points, one player per line: <i>Name, points</i>. Order doesn't matter; the site sorts it.</span><textarea id="a-st" rows="14">${esc(draft.standings.map(x => `${x[0]}, ${x[1]}`).join("\n"))}</textarea></label>
 ${(() => { const pp = pendingPoints(); const k = Object.keys(pp); return draft.event.pointsDone ? `<p class="hint">Points from ${esc(draft.event.name)} are already in the list above.</p>` : k.length ? `<div class="card"><p class="hint"><b>Points from ${esc(draft.event.name)} (net, worked out automatically):</b> ${k.map(n => `${esc(n)} ${pp[n]}`).join(" · ")}. The public standings already show them. They're added to the list above for good when you start the next event, or now:</p><button type="button" class="ghost" id="a-addpts">Add them to the list now</button></div>` : `<p class="hint">Season points: top four by net score get 10, 7, 5 and 3, ties split. The site works them out once an event is over; you can change any number here.</p>`; })()}`;
  if (tab === "results") b.innerHTML = `<p class="hint">One line per finisher: <i>Position, Name, Score</i>, like <i>T5, Marc Novas, +14</i>. For team events tick Team event, write each team as <i>1, South, -15</i> and its players under it starting with a dash: <i>- Alex Pearson, +2</i>.</p><button type="button" class="ghost" id="a-addr">Add an event</button><div id="res-ed">${draft.results.map((r, i) => `<fieldset class="card"><legend>${esc(r.t)}</legend><div class="fg">
 ${fld(`a-r${i}-t`, "Event name", r.t)}${fld(`a-r${i}-date`, "Date", r.date, "text", 'placeholder="e.g. August 29, 2026"')}${fld(`a-r${i}-fmt`, "Format", r.fmt)}${fld(`a-r${i}-course`, "Course", r.course)}${fld(`a-r${i}-n`, "Players (optional)", r.n || "", "number", 'inputmode="numeric" min="0"')}${fld(`a-r${i}-more`, "Note (optional)", r.more)}</div>
 <label class="chk"><input type="checkbox" id="a-r${i}-teams" ${r.teams ? "checked" : ""}> Team event</label>
 <label class="f"><span>Leaderboard</span><textarea id="a-r${i}-rows" rows="8">${esc(rowsText(r))}</textarea></label>
 <div class="row-btns"><button type="button" class="ghost sm" data-up="${i}" ${i ? "" : "disabled"}>Move earlier</button><button type="button" class="ghost sm" data-delr="${i}">Delete event</button></div></fieldset>`).join("")}</div>`;
  if (tab === "roster") b.innerHTML = `<label class="f"><span>One player per line: <i>Name, handicap</i>. The site sorts by handicap.</span><textarea id="a-ro" rows="22">${esc(draft.roster.map(x => `${x[0]}, ${Number(x[1]).toFixed(1)}`).join("\n"))}</textarea></label>`;
  if (tab === "profiles") {
    if (subs === null) { b.innerHTML = `<p class="hint">Loading profile submissions…</p>`; loadSubs(); return; }
    const pubs = [...profiles.values()].sort((a, c) => a.name.localeCompare(c.name));
    b.innerHTML = `<p class="hint">Players send these from the Build your profile page (tampatourgolf.com/#/profile). Nothing shows on the site until you approve it. Approving replaces that player's current profile.</p>
    <h3>Waiting for approval (${subs.length})</h3>${subs.length ? subs.map(x => `<div class="sub-card">${x.photo ? `<img class="av lg" src="${x.photo}" alt="">` : `<span class="av lg">${esc(initials(x.name))}</span>`}<div><b>${esc(x.name)}</b><dl>${[...PFIELDS, ["bio", "Bio"]].filter(([k]) => x[k]).map(([k, l]) => `<dt>${l}:</dt> <dd>${esc(x[k])}</dd>`).join("")}</dl>
      <div class="row-btns"><button type="button" class="save sm" data-subok="${x.id}">Approve</button><button type="button" class="ghost sm" data-subno="${x.id}">Reject</button></div></div></div>`).join("") : `<p class="hint">Nothing waiting.</p>`}
    <h3>On the site (${pubs.length})</h3>${pubs.length ? `<div class="blist">${pubs.map(p => `<div class="bi"><div><b>${esc(p.name)}</b><span>${p.photo_url ? "Photo" : "No photo"}${p.bio ? " · bio" : ""}</span></div><button type="button" class="ghost sm" data-pubrm="${esc(p.name)}">Remove</button></div>`).join("")}</div>` : `<p class="hint">No profiles yet.</p>`}`;
    return;
  }
  if (tab === "banned") {
    const opts = draft.roster.map(x => x[0]).sort((a, c) => a.localeCompare(c));
    b.innerHTML = `<p class="hint">Only organizers can see this list. Banning a player takes them off the roster, standings, Who's in and the tee sheet, and stops them picking a tee time.</p>` +
      (banned === null ? `<p class="hint">Loading the banned list…</p>` :
        `<fieldset class="card"><legend>Ban a player</legend><div class="fg"><label class="f"><span>Player</span><select id="a-bn">${opts.map(n => `<option>${esc(n)}</option>`).join("")}</select></label>${fld("a-br", "Reason (optional, organizers only)", "")}</div><button type="button" class="ghost" id="a-ban">Ban player</button></fieldset>
  <div class="blist">${banned.length ? banned.map((x, i) => `<div class="bi"><div><b>${esc(x.name)}</b><span>Banned ${esc(x.banned_on || "")}${x.reason ? ` · ${esc(x.reason)}` : ""}</span></div><button type="button" class="ghost sm" data-unban="${i}">Unban</button></div>`).join("") : `<p class="hint">Nobody is banned.</p>`}</div>`);
  }
  if (tab === "scores") {
    const rows = ranked(board(E, scores), "toPar"), done = rows.filter(x => x.thru === 18);
    b.innerHTML = `<p class="hint">The course's par and stroke index for each hole, 1 to 18. They set the to-par scores and how handicap strokes fall for Net.</p><div class="fg">
 ${fld("a-pars", "Par, holes 1 to 18", PARS(E).join(", "))}${fld("a-si", "Stroke index, holes 1 to 18", SI(E).join(", "))}</div>
 <fieldset class="card"><legend>This event's scores</legend><p class="hint">${rows.length ? `${rows.length} players have scores, ${done.length} with all 18 holes.` : "No scores entered yet."} You can enter or fix scores yourself with Enter scores on the site while you're logged in.</p>
 <div class="row-btns"><button type="button" class="ghost" id="a-post" ${done.length ? "" : "disabled"}>Add final scores to Past events</button><button type="button" class="ghost" id="a-clr" ${rows.length ? "" : "disabled"}>Clear all scores for this event</button></div></fieldset>`;
  }
  if (tab === "schedule") b.innerHTML = `<p class="hint">Later events for the season, one per line: <i>Date, Event name, Course</i>, like <i>2027-02-13, Valentine's Classic, Westchase</i>. The date is written year-month-day. If the day isn't set yet, write just year-month, like <i>2027-03</i>, and it shows as date TBD. Leave the course off to show Course TBD. They show under Upcoming on the Events page, and drop off after they pass.</p><label class="f"><span>Upcoming events</span><textarea id="a-sch" rows="10">${esc((draft.schedule || []).map(x => [x.date, x.name, x.course].filter((y, i) => y || i < 2).join(", ")).join("\n"))}</textarea></label>`;
  if (tab === "settings") b.innerHTML = `<p class="hint">Players type this code when they pick a tee time, so only your group can sign up. Post it in the group chat, not on the site. Leave it empty to let anyone with the link pick (not recommended).</p>${groupCode === null ? `<p class="hint">Loading…</p>` : fld("a-gc", "Group code", groupCode, "text", 'autocomplete="off" autocapitalize="off"')}`;
}

async function openAdmin() {
  draft = structuredClone(D); dirty = false; tab = "event"; subs = null;
  $("adm").hidden = false; document.body.style.overflow = "hidden"; drawAdmin(); msg("");
  const [{ data: bn }, { data: st }] = await Promise.all([sb.from("banned").select("*").order("name"), sb.from("settings").select("value").eq("key", "group_code").maybeSingle()]);
  banned = (bn || []).map(x => ({ ...x })); bannedOrig = banned.map(x => x.name);
  groupCode = st?.value || ""; codeOrig = groupCode;
  if (tab === "banned" || tab === "settings") drawAdmin();
}
let closeArmed = false;
function closeAdmin() {
  if (dirty && !closeArmed) { closeArmed = true; msg("You have unsaved edits. Tap Close again to discard them."); setTimeout(() => closeArmed = false, 4000); return; }
  $("adm").hidden = true; document.body.style.overflow = ""; draft = null; dirty = false;
}
$("adm").addEventListener("input", () => { dirty = true; });
async function loadSubs() {
  const { data, error } = await sb.from("profile_submissions").select("*").order("created_at");
  subs = error ? [] : data; if (error) msg("Couldn't load profile submissions."); if (tab === "profiles") drawAdmin();
}
async function approveSub(x) {
  let photo_url = (profiles.get(x.name) || {}).photo_url || null;
  if (x.photo) {
    const blob = await (await fetch(x.photo)).blob(), path = `${x.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}.jpg`;
    const up = await sb.storage.from("player-photos").upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
    if (up.error) throw new Error("Photo upload failed: " + (up.error.message || up.error));
    photo_url = sb.storage.from("player-photos").getPublicUrl(path).data.publicUrl;
  }
  const row = { name: x.name, photo_url, updated_at: new Date().toISOString(), bio: x.bio, quote: null, home_course: null };
  PFIELDS.forEach(([k]) => row[k] = x[k]);
  const { error } = await sb.from("profiles").upsert(row); if (error) throw new Error("Saving the profile failed: " + error.message);
  await sb.from("profile_submissions").delete().eq("id", x.id);
}
$("adm").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.subok || b.dataset.subno) {
    const id = +(b.dataset.subok || b.dataset.subno), x = (subs || []).find(y => y.id === id); if (!x) return; b.disabled = true;
    try { if (b.dataset.subok) await approveSub(x); else { const { error } = await sb.from("profile_submissions").delete().eq("id", id); if (error) throw error; } }
    catch (err) { msg(`Couldn't ${b.dataset.subok ? "approve" : "reject"} ${x.name}'s profile. ${err && err.message ? err.message : ""} Tell Claude if this keeps happening.`); b.disabled = false; return; }
    subs = subs.filter(y => y.id !== id); await loadProfiles(); render(); drawAdmin(); msg(b.dataset.subok ? `${x.name}'s profile is live.` : `${x.name}'s submission was rejected.`); return;
  }
  if (b.dataset.pubrm) {
    const n = b.dataset.pubrm; if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = "Tap again to remove"; return; }
    b.disabled = true; const { error } = await sb.from("profiles").delete().eq("name", n);
    if (error) { msg("Couldn't remove it."); b.disabled = false; return; }
    await loadProfiles(); render(); drawAdmin(); msg(`${n}'s profile was removed.`); return;
  }
  if (b.dataset.tab) { readForm(); tab = b.dataset.tab; drawAdmin(); $("adm-body").scrollTop = 0; return; }
  if (b.id === "a-addg") { readForm(); draft.event.groups.push({ label: `Foursome ${draft.event.groups.length + 1}`, time: "", maybe: false }); dirty = true; drawAdmin(); return; }
  if (b.id === "a-delg") { readForm(); const gi = draft.event.groups.length - 1; if (signups.some(s => s.group_idx === gi)) { msg("Remove the players from the last foursome first."); return; } draft.event.groups.pop(); dirty = true; drawAdmin(); return; }
  if (b.dataset.rm) { b.disabled = true; const { error } = await sb.from("signups").delete().eq("id", +b.dataset.rm); if (error) { msg("Couldn't remove that player."); b.disabled = false; return; } readForm(); await loadSignups(); render(); drawAdmin(); msg("Player removed."); return; }
  if (b.dataset.addp) {
    const gi = +b.dataset.addp, name = $(`a-add-${gi}`).value; if (!name) return;
    const si = [0, 1, 2, 3].find(i => !signups.some(s => s.group_idx === gi && s.slot_idx === i));
    readForm(); b.disabled = true;
    const { error } = await sb.from("signups").insert({ event_id: D.event.date, group_idx: gi, slot_idx: si, name });
    if (error) { msg("Couldn't add that player. They may already have a spot."); b.disabled = false; return; }
    await loadSignups(); render(); drawAdmin(); msg(`${name} added.`); return;
  }
  if (b.id === "a-post") {
    readForm(); const E = draft.event, rows = ranked(board(E, scores), "toPar").filter(x => x.thru === 18), left = board(E, scores).filter(x => x.thru < 18).map(x => x.name);
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(E.date || "");
    draft.results.push({ t: E.name || "Tournament", date: ok ? dt(E.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "", fmt: "Stroke play", course: E.course || "", n: rows.length + left.length, more: left.length ? `Didn't finish all 18: ${left.join(", ")}.` : "", teams: false, rows: rows.map(x => [x.pos, x.name, par(x.toPar)]) });
    dirty = true; tab = "results"; drawAdmin(); msg("Final scores added to Past events. Check them, then tap Save to put them on the site."); return;
  }
  if (b.id === "a-clr") {
    if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = "Tap again to clear every score"; return; }
    b.disabled = true; const { error } = await sb.from("scores").delete().eq("event_id", D.event.date);
    if (error) { msg("Couldn't clear the scores."); b.disabled = false; return; }
    store.del(qKey()); await loadScores(); render(); readForm(); drawAdmin(); msg("All scores for this event are cleared."); return;
  }
  if (b.id === "a-addpts") { readForm(); draft.standings = addPoints(draft.standings, pendingPoints()); draft.event.pointsDone = true; dirty = true; drawAdmin(); return; }
  if (b.id === "a-addr") { readForm(); draft.results.push({ t: "New event", date: "", fmt: "Stroke play", course: "", n: 0, more: "", teams: false, rows: [] }); dirty = true; drawAdmin(); $("res-ed").lastElementChild?.scrollIntoView({ block: "start" }); return; }
  if (b.dataset.delr) { readForm(); if (b.dataset.armed) { draft.results.splice(+b.dataset.delr, 1); dirty = true; drawAdmin(); } else { b.dataset.armed = 1; b.textContent = "Tap again to delete"; } return; }
  if (b.dataset.up) { readForm(); const i = +b.dataset.up; [draft.results[i - 1], draft.results[i]] = [draft.results[i], draft.results[i - 1]]; dirty = true; drawAdmin(); return; }
  if (b.id === "a-ban" && banned) {
    readForm(); const n = $("a-bn").value; if (!n) return;
    const ro = draft.roster.find(x => x[0] === n), st = draft.standings.find(x => x[0] === n);
    draft.roster = draft.roster.filter(x => x[0] !== n); draft.standings = draft.standings.filter(x => x[0] !== n);
    draft.event.inList = (draft.event.inList || []).filter(x => x !== n);
    banned.push({ name: n, hcp: ro ? ro[1] : null, pts: st ? st[1] : 0, reason: $("a-br").value.trim(), banned_on: today });
    dirty = true; drawAdmin(); msg(`${n} will be banned when you save.`); return;
  }
  if (b.dataset.unban && banned) { const x = banned.splice(+b.dataset.unban, 1)[0]; if (x) { if (x.hcp != null) draft.roster.push([x.name, Number(x.hcp)]); draft.standings.push([x.name, Number(x.pts) || 0]); msg(`${x.name} will be unbanned when you save.`); } dirty = true; drawAdmin(); return; }
});
$("adm-cancel").addEventListener("click", closeAdmin);
$("adm-logout").addEventListener("click", async () => { await sb.auth.signOut(); setAdmin(false); dirty = false; closeAdmin(); });
addEventListener("keydown", e => { if (e.key === "Escape" && !$("adm").hidden) closeAdmin(); });

$("adm-save").addEventListener("click", async () => {
  readForm();
  // starting a new event: keep the finished event's automatic points
  if (draft.event.date !== D.event.date) { if (!D.event.pointsDone) { const pp = pendingPoints(); if (Object.keys(pp).length) draft.standings = addPoints(draft.standings, pp); } delete draft.event.pointsDone; }
  const b = $("adm-save"); b.disabled = true; msg("Saving…");
  try {
    if (banned) {
      const names = banned.map(x => x.name);
      const gone = bannedOrig.filter(n => !names.includes(n));
      if (gone.length) { const { error } = await sb.from("banned").delete().in("name", gone); if (error) throw error; }
      if (banned.length) { const { error } = await sb.from("banned").upsert(banned.map(x => ({ name: x.name, hcp: x.hcp, pts: x.pts, reason: x.reason || "", banned_on: x.banned_on || today }))); if (error) throw error; }
      bannedOrig = names;
    }
    if (groupCode !== null && groupCode !== codeOrig) { const { error } = await sb.from("settings").upsert({ key: "group_code", value: groupCode }); if (error) throw error; codeOrig = groupCode; }
    const { error } = await sb.from("site_data").update({ data: draft, updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) throw error;
    D = structuredClone(draft); dirty = false;
    // clear tee spots of anyone no longer allowed in this event
    const allowed = new Set(fieldList()), bannedSet = new Set((banned || []).map(x => x.name));
    const drop = signups.filter(s => !allowed.has(s.name) || bannedSet.has(s.name)).map(s => s.id);
    if (drop.length) await sb.from("signups").delete().in("id", drop);
    await loadSignups(); render();
    msg("Saved. The site is updated for everyone.");
  } catch (err) {
    msg("Couldn't save. Check your connection and try again. If it keeps failing, log out and back in.");
  }
  b.disabled = false;
});

/* ---------- start ---------- */
(async () => {
  try { D = await loadData(); } catch (e) { $("hero-sub").textContent = "The site couldn't load. Refresh to try again."; return; }
  await Promise.all([loadSignups(), loadScores(), loadProfiles()]); render(); syncBar(); flush();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  if (!sb) return;
  sb.channel("tt-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "signups" }, async () => { await loadSignups(); render(); if (!$("adm").hidden && tab === "tee") { readForm(); drawAdmin(); } })
    .on("postgres_changes", { event: "*", schema: "public", table: "scores" }, async () => { await loadScores(); renderBoard(evDays()); if (!$("sc").hidden) drawScorer(); if (!$("adm").hidden && tab === "scores") { readForm(); drawAdmin(); } })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "site_data" }, async () => { if (!$("adm").hidden) return; D = await loadData(); await Promise.all([loadSignups(), loadScores()]); render(); })
    .subscribe();
  document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && $("adm").hidden) { D = await loadData(); await Promise.all([loadSignups(), loadScores()]); render(); flush(); } });
  const { data: { session } } = await sb.auth.getSession();
  if (session) { const { data: ok } = await sb.rpc("is_admin"); setAdmin(!!ok); }
})();
// pull down to refresh, for when the site runs from the home screen (no browser bar to reload with)
(() => {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!standalone) return;
  const bar = document.createElement("div"); bar.id = "ptr"; bar.setAttribute("aria-hidden", "true"); bar.innerHTML = "<span>↓</span><b>Pull to refresh</b>"; document.body.appendChild(bar);
  let y0 = null, d = 0;
  const blocked = () => !$("sc").hidden || !!document.querySelector("dialog[open]") || ($("adm") && !$("adm").hidden);
  addEventListener("touchstart", e => { y0 = scrollY <= 0 && !blocked() && e.touches.length === 1 ? e.touches[0].clientY : null; d = 0; }, { passive: true });
  addEventListener("touchmove", e => {
    if (y0 === null) return;
    d = Math.max(0, e.touches[0].clientY - y0);
    if (scrollY > 0) { y0 = null; d = 0; }
    const k = Math.min(d, 120);
    bar.style.transform = `translateY(${k * 0.8 - 60}px)`; bar.classList.toggle("go", d > 80);
    bar.querySelector("b").textContent = d > 80 ? "Let go to refresh" : "Pull to refresh";
  }, { passive: true });
  addEventListener("touchend", () => {
    if (y0 !== null && d > 80) { bar.classList.add("busy"); bar.querySelector("b").textContent = "Refreshing…"; bar.style.transform = "translateY(10px)"; try { flush(); } catch (e) {} setTimeout(() => location.reload(), 350); }
    else bar.style.transform = "";
    y0 = null; d = 0;
  });
})();
})();

