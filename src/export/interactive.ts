// The small script that makes an exported SVG interactive the way the diagram is on screen: hover for details;
// click a node to light it and the routes through it, click a route to light it and its two ends, click empty
// space or press Escape to clear. It is the same rule as `app/highlight.ts`, written as one self-contained function so it can
// travel inside the SVG file.
//
// It reads the data attributes the engine's painted elements carry (`data-sb`, `data-sb-id`) and a list of the
// routes' ends that is written next to it, and it changes nothing but each element's opacity.

export type Relation = [id: string, source: string, target: string];

const BODY = `(function () {
var R = __RELATIONS__;
var s = document.currentScript;
var root = (s && s.ownerSVGElement) || document.documentElement;
var sel = null;
var DIM = "0.18";
function owner(k) {
  try {
    var a = JSON.parse(k);
    if (a[0] === "node") { return { k: "node", id: String(a[1]) }; }
    if (a[0] === "band" || a[0] === "stripe") { return { k: "band", id: String(a[1]) }; }
  } catch (e) {}
  return null;
}
function scope() {
  if (!sel) { return null; }
  var b = {}, n = {}, i, r;
  if (sel.k === "node") {
    n[sel.id] = 1;
    for (i = 0; i < R.length; i++) {
      r = R[i];
      if (r[1] === sel.id || r[2] === sel.id) { b[r[0]] = 1; n[r[1]] = 1; n[r[2]] = 1; }
    }
  } else {
    b[sel.id] = 1;
    for (i = 0; i < R.length; i++) { if (R[i][0] === sel.id) { n[R[i][1]] = 1; n[R[i][2]] = 1; } }
  }
  return { b: b, n: n };
}
function apply() {
  var sc = scope(), els = root.querySelectorAll("[data-sb]"), i, e, k, id, lit, o;
  for (i = 0; i < els.length; i++) {
    e = els[i];
    k = e.getAttribute("data-sb");
    id = e.getAttribute("data-sb-id") || "";
    lit = true;
    if (sc) {
      if (k === "band") { lit = !!sc.b[id]; }
      else if (k === "node") { lit = !!sc.n[id]; }
      else if (k === "deco") { o = owner(id); lit = !o || (o.k === "node" ? !!sc.n[o.id] : !!sc.b[o.id]); }
    }
    e.style.opacity = lit ? "" : DIM;
  }
}
root.addEventListener("click", function (ev) {
  var t = ev.target, h = t && t.closest ? t.closest("[data-sb]") : null, k = h && h.getAttribute("data-sb"), p = null;
  if (h && (k === "node" || k === "band")) { p = { k: k, id: h.getAttribute("data-sb-id") }; }
  else if (h && k === "deco") { p = owner(h.getAttribute("data-sb-id")); }
  if (p && sel && p.k === sel.k && p.id === sel.id) { p = null; }
  sel = p;
  apply();
});
document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { sel = null; apply(); } });
// Hover details: the facts the file already carries as native titles, shown in a box that follows the pointer.
var NS = "http://www.w3.org/2000/svg", tipG = null, tipBox, tipText, down = false;
(function () {
  var els = root.querySelectorAll("[data-sb]"), i, e, c, j;
  for (i = 0; i < els.length; i++) {
    e = els[i];
    for (j = 0; j < e.childNodes.length; j++) {
      c = e.childNodes[j];
      if (String(c.nodeName).toLowerCase() === "title") { e.setAttribute("data-sb-tip", c.textContent); e.removeChild(c); break; }
    }
  }
})();
function ensureTip() {
  if (tipG) { return; }
  tipG = document.createElementNS(NS, "g");
  tipG.setAttribute("pointer-events", "none");
  tipG.style.display = "none";
  tipBox = document.createElementNS(NS, "rect");
  tipBox.setAttribute("fill", "#ffffff");
  tipBox.setAttribute("stroke", "#c9d4dd");
  tipBox.setAttribute("rx", "5");
  tipText = document.createElementNS(NS, "text");
  tipText.setAttribute("font-size", "12");
  tipText.setAttribute("fill", "#1b2733");
  tipText.setAttribute("font-family", "Inter, system-ui, sans-serif");
  tipG.appendChild(tipBox);
  tipG.appendChild(tipText);
  root.appendChild(tipG);
}
function hideTip() { if (tipG) { tipG.style.display = "none"; } }
function showTip(text, ev) {
  ensureTip();
  var lines = text.split("\\n"), i, t, line, first = true, w = 0, h, x = ev.clientX, y = ev.clientY, vb, p;
  while (tipText.firstChild) { tipText.removeChild(tipText.firstChild); }
  for (i = 0; i < lines.length; i++) {
    line = lines[i];
    if (line.replace(/\\s+/g, "") === "" || /^[\\u2500\\u2014-]{4,}$/.test(line.replace(/\\s+/g, ""))) { continue; }
    t = document.createElementNS(NS, "tspan");
    t.setAttribute("x", "9");
    t.setAttribute("dy", first ? "17" : "15");
    if (first) { t.setAttribute("font-weight", "600"); }
    t.textContent = line;
    tipText.appendChild(t);
    first = false;
    w = Math.max(w, line.length * 6.6 + (first ? 0 : 0));
  }
  tipG.style.display = "";
  try { var b = tipText.getBBox(); if (b && b.width) { w = b.width; } } catch (err) {}
  h = tipText.childNodes.length * 15 + 8;
  tipBox.setAttribute("width", String(w + 18));
  tipBox.setAttribute("height", String(h + 4));
  if (root.getScreenCTM && root.createSVGPoint) {
    p = root.createSVGPoint(); p.x = x; p.y = y;
    p = p.matrixTransform(root.getScreenCTM().inverse());
    x = p.x; y = p.y;
  }
  vb = root.viewBox && root.viewBox.baseVal && root.viewBox.baseVal.width ? root.viewBox.baseVal : null;
  var left = x + 12, top = y + 16;
  if (vb) {
    if (left + w + 18 > vb.x + vb.width - 4) { left = Math.max(vb.x + 4, x - w - 30); }
    if (top + h + 4 > vb.y + vb.height - 4) { top = Math.max(vb.y + 4, y - h - 14); }
  }
  tipG.setAttribute("transform", "translate(" + left + "," + top + ")");
  root.appendChild(tipG);
}
root.addEventListener("pointermove", function (ev) {
  if (down) { return; }
  var t = ev.target, h = t && t.closest ? t.closest("[data-sb-tip]") : null;
  if (!h) { hideTip(); return; }
  showTip(h.getAttribute("data-sb-tip"), ev);
});
root.addEventListener("pointerleave", hideTip);
root.addEventListener("pointerdown", function () { down = true; hideTip(); });
root.addEventListener("pointerup", function () { down = false; });
var clickable = root.querySelectorAll('[data-sb="node"],[data-sb="band"]'), j;
for (j = 0; j < clickable.length; j++) { clickable[j].style.cursor = "pointer"; }
})();`;

/** JSON that cannot end its own CDATA section or script, or break a line in older engines. */
const safe = (json: string): string =>
    json.replace(/]]>/g, "]]\\u003e").replace(/</g, "\\u003c").replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028").replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");

/** The script's source, with this diagram's routes written in. Plain JavaScript, no external references. */
export function interactiveScript(relations: Relation[]): string {
    return BODY.replace("__RELATIONS__", safe(JSON.stringify(relations)));
}

/** Puts the script just inside the closing tag of the root of a serialised SVG, as a CDATA section so any character is safe. */
export function withInteractivity(svgText: string, relations: Relation[]): string {
    const script = `<script type="application/ecmascript"><![CDATA[\n${interactiveScript(relations)}\n]]></script>\n`;
    const at = svgText.lastIndexOf("</svg>");
    return at < 0 ? svgText : svgText.slice(0, at) + script + svgText.slice(at);
}
