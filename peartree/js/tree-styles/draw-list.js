// Shared draw-list painting for tree styles.
//
// A tree style describes its branch layer as a list of "ops" in screen
// coordinates.  The same list is painted to a Canvas 2D context (live view,
// PNG export) or serialised to SVG markup (SVG export, print), so a style
// never has to implement its drawing twice.
//
// Op kinds:
//   { kind: 'lines',     colour, items: [{x1,y1,x2,y2}] }
//   { kind: 'arcs',      colour, items: [{moveX,moveY,x1,y1,x2,y2,r}] }
//   { kind: 'fadeLines', items: [{x0,x1,y,colour}] }
//        horizontal line at y, transparent at x0, opaque at x1
//   { kind: 'fadeShapes', trace(path, item), items: [{gx0,gx1,alpha0,alpha1,colour,...}] }
//        filled closed path; horizontal fill gradient alpha0 at gx0 → alpha1 at gx1
//
// `colour: null` means "use the default branch colour".

/**
 * Build a pseudo-canvas 2D path recorder that emits SVG path data.
 * Mirrors the subset of the canvas path API used by geometry helpers.
 * @param {function} fmt  Number-formatting function (e.g. n => n.toFixed(2))
 */
export function makeSvgPath(fmt) {
  const parts = [];
  let cx = 0, cy = 0;
  return {
    moveTo(x, y)  { parts.push(`M${fmt(x)},${fmt(y)}`); cx = x; cy = y; },
    lineTo(x, y)  { parts.push(`L${fmt(x)},${fmt(y)}`); cx = x; cy = y; },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      parts.push(`C${fmt(c1x)},${fmt(c1y)} ${fmt(c2x)},${fmt(c2y)} ${fmt(x)},${fmt(y)}`);
      cx = x; cy = y;
    },
    arcTo(x1, y1, x2, y2, r) {
      const dx0 = x1 - cx, dy0 = y1 - cy;
      const d0  = Math.hypot(dx0, dy0);
      const dx1 = x2 - x1, dy1 = y2 - y1;
      const d1  = Math.hypot(dx1, dy1);
      if (!d0 || !d1 || r <= 0) { parts.push(`L${fmt(x1)},${fmt(y1)}`); cx = x1; cy = y1; return; }
      const ux0 = dx0/d0, uy0 = dy0/d0, ux1 = dx1/d1, uy1 = dy1/d1;
      const t   = Math.min(r, d0, d1);
      const tx0 = x1 - ux0*t, ty0 = y1 - uy0*t;
      const tx1 = x1 + ux1*t, ty1 = y1 + uy1*t;
      const sweep = (ux0*uy1 - uy0*ux1) > 0 ? 1 : 0;
      parts.push(`L${fmt(tx0)},${fmt(ty0)} A${r},${r} 0 0 ${sweep} ${fmt(tx1)},${fmt(ty1)}`);
      cx = tx1; cy = ty1;
    },
    closePath() { parts.push('Z'); },
    get d() { return parts.join(' '); },
  };
}

/**
 * Split items into per-colour 'lines'/'arcs' ops, preserving first-seen order.
 * With no colourFor, returns a single default-coloured op.
 */
export function groupByColour(kind, items, colourFor) {
  if (!items.length) return [];
  if (!colourFor) return [{ kind, colour: null, items }];
  const groups = new Map();
  for (const item of items) {
    const c = colourFor(item.node) ?? null;
    let list = groups.get(c);
    if (!list) groups.set(c, list = []);
    list.push(item);
  }
  return [...groups].map(([colour, list]) => ({ kind, colour, items: list }));
}

// ── Colour → rgba with alpha (canvas gradients need explicit alpha stops) ──

const _rgbCache = new Map();
let _probeCtx;

function _rgb(colour) {
  let rgb = _rgbCache.get(colour);
  if (rgb) return rgb;
  let norm = colour;
  if (typeof document !== 'undefined') {
    _probeCtx ??= document.createElement('canvas').getContext('2d');
    _probeCtx.fillStyle = '#000';
    _probeCtx.fillStyle = colour;
    norm = _probeCtx.fillStyle;   // '#rrggbb' or 'rgba(r, g, b, a)'
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(norm) || /^#([0-9a-f]{3})$/i.exec(norm);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
    rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  } else {
    const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(norm);
    rgb = m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
  }
  _rgbCache.set(colour, rgb);
  return rgb;
}

function _rgba(colour, alpha) {
  const [r, g, b] = _rgb(colour);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Paint a draw list onto a Canvas 2D context. Caller sets lineWidth / lineCap. */
export function paintCanvas(ctx, ops, defaultColour) {
  for (const op of ops) {
    if (!op.items?.length) continue;
    switch (op.kind) {
      case 'lines':
        ctx.strokeStyle = op.colour ?? defaultColour;
        ctx.beginPath();
        for (const l of op.items) { ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); }
        ctx.stroke();
        break;
      case 'arcs':
        ctx.strokeStyle = op.colour ?? defaultColour;
        ctx.beginPath();
        for (const a of op.items) { ctx.moveTo(a.moveX, a.moveY); ctx.arcTo(a.x1, a.y1, a.x2, a.y2, a.r); }
        ctx.stroke();
        break;
      case 'fadeLines':
        for (const l of op.items) {
          const c = l.colour ?? defaultColour;
          const g = ctx.createLinearGradient(l.x0, 0, l.x1, 0);
          g.addColorStop(0, _rgba(c, 0));
          g.addColorStop(1, _rgba(c, 1));
          ctx.strokeStyle = g;
          ctx.beginPath();
          ctx.moveTo(l.x0, l.y);
          ctx.lineTo(l.x1, l.y);
          ctx.stroke();
        }
        break;
      case 'fadeShapes':
        for (const s of op.items) {
          const c = s.colour ?? defaultColour;
          const g = ctx.createLinearGradient(s.gx0, 0, s.gx1, 0);
          g.addColorStop(0, _rgba(c, s.alpha0));
          g.addColorStop(1, _rgba(c, s.alpha1));
          ctx.fillStyle = g;
          ctx.beginPath();
          op.trace(ctx, s);
          ctx.fill();
        }
        break;
    }
  }
}

/**
 * Serialise a draw list to SVG markup.
 * @param {Array}  ops
 * @param {object} o
 * @param {function} o.f      number formatter
 * @param {function} o.esc    attribute escaper
 * @param {string[]} o.parts  receives element markup
 * @param {string[]} o.defs   receives gradient definitions
 * @param {string}   o.defaultColour
 * @param {string}  [o.idPrefix]  prefix for gradient ids
 */
export function paintSvg(ops, { f, esc, parts, defs, defaultColour, idPrefix = 'tsg' }) {
  const gradIds = new Map();
  const gradient = (x0, x1, colour, a0, a1) => {
    const key = `${f(x0)}|${f(x1)}|${colour}|${a0}|${a1}`;
    let id = gradIds.get(key);
    if (!id) {
      id = `${idPrefix}${gradIds.size}`;
      gradIds.set(key, id);
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="0" x2="${f(x1)}" y2="0">`
        + `<stop offset="0" stop-color="${esc(colour)}" stop-opacity="${a0}"/>`
        + `<stop offset="1" stop-color="${esc(colour)}" stop-opacity="${a1}"/></linearGradient>`);
    }
    return id;
  };
  const line = l => `<line x1="${f(l.x1)}" y1="${f(l.y1)}" x2="${f(l.x2)}" y2="${f(l.y2)}"/>`;

  for (const op of ops) {
    if (!op.items?.length) continue;
    switch (op.kind) {
      case 'lines':
        if (op.colour == null) for (const l of op.items) parts.push(line(l));
        else parts.push(`<g stroke="${esc(op.colour)}">${op.items.map(line).join('')}</g>`);
        break;
      case 'arcs': {
        const p = makeSvgPath(f);
        for (const a of op.items) { p.moveTo(a.moveX, a.moveY); p.arcTo(a.x1, a.y1, a.x2, a.y2, a.r); }
        parts.push(`<path d="${esc(p.d)}" fill="none"${op.colour == null ? '' : ` stroke="${esc(op.colour)}"`}/>`);
        break;
      }
      case 'fadeLines':
        for (const l of op.items) {
          const id = gradient(l.x0, l.x1, l.colour ?? defaultColour, 0, 1);
          parts.push(`<line x1="${f(l.x0)}" y1="${f(l.y)}" x2="${f(l.x1)}" y2="${f(l.y)}" stroke="url(#${id})"/>`);
        }
        break;
      case 'fadeShapes':
        for (const s of op.items) {
          const id = gradient(s.gx0, s.gx1, s.colour ?? defaultColour, s.alpha0, s.alpha1);
          const p = makeSvgPath(f);
          op.trace(p, s);
          parts.push(`<path d="${esc(p.d)}" fill="url(#${id})" stroke="none"/>`);
        }
        break;
    }
  }
}
