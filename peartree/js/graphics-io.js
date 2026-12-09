// graphicsexport.js — PNG and SVG export logic for the composite tree view.
// Extracted from peartree.js to keep the app controller focused.
// ─────────────────────────────────────────────────────────────────────────────

import { AxisRenderer } from './axis-renderer.js';
import { Axis } from './axis.js';
import { dateToDecimalYear, isNumericType, TreeCalibration } from '@artic-network/pearcore/tree-graph.js';
import {
  traceRoundedRectPath,
  traceCladeTopPath,
  traceCladeBottomPath,
  traceCladeRightPath,
} from './clade-highlight-geometry.js';
import { buildNodeBarPrimitives } from './node-bars-geometry.js';
import { buildBranchPrimitives } from './branch-geometry.js';
import { getSequentialPalette,
         DEFAULT_CATEGORICAL_PALETTE, DEFAULT_SEQUENTIAL_PALETTE,
         MISSING_DATA_COLOUR, buildCategoricalColourMap } from '@artic-network/pearcore/palettes.js';
import { TYPEFACES } from '@artic-network/pearcore/typefaces.js';
import { formatDateLabelISO, htmlEsc as esc, overlapsZones } from '@artic-network/pearcore/utils.js';
import { isDiscreteAnnotationType, isContinuousAnnotationType } from '@artic-network/pearcore/annotation-utils.js';

/** @private SVG text-content escaper (no quot needed here). */
function svgTextEsc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * @private Build a pseudo-canvas 2D path recorder that emits SVG path data.
 * Mirrors the subset of canvas API used by the clade-outline path helpers.
 * @param {function} fmt  Number-formatting function (e.g. n => n.toFixed(2))
 */
function makeSvgPath(fmt) {
  const parts = [];
  let cx = 0, cy = 0;
  return {
    moveTo(x, y)  { parts.push(`M${fmt(x)},${fmt(y)}`); cx = x; cy = y; },
    lineTo(x, y)  { parts.push(`L${fmt(x)},${fmt(y)}`); cx = x; cy = y; },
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

/** @private Resolve SVG font attributes from renderer typeface settings. */
function resolveSvgTypeface(renderer, key = null, style = null) {
  const k = key ?? renderer._typefaceKey ?? null;
  const fallbackFamily = renderer.fontFamily ?? renderer._fontFamily ?? 'monospace';
  if (!k) {
    return {
      family: fallbackFamily,
      weight: 400,
      fontStyle: 'normal',
      face: null,
      styleKey: style ?? 'Regular',
    };
  }
  const s = style ?? (key ? (TYPEFACES[k]?.defaultStyle ?? 'Regular') : (renderer._typefaceStyle ?? 'Regular'));
  const face = TYPEFACES[k];
  if (!face) {
    return {
      family: fallbackFamily || k,
      weight: 400,
      fontStyle: 'normal',
      face: null,
      styleKey: s,
    };
  }
  const desc = face.styles[s] ?? face.styles[face.defaultStyle] ?? { weight: 400, fontStyle: 'normal' };
  return {
    family: face.family,
    weight: desc.weight ?? 400,
    fontStyle: desc.fontStyle ?? 'normal',
    face,
    styleKey: s,
  };
}

/** @private Apply selectedLabelStyle to a resolved typeface, mirroring TreeRenderer._selectedFont. */
function resolveSelectedSvgTypeface(renderer, baseTypeface) {
  const sel = renderer.selectedLabelStyle || 'bold';
  if (sel === 'normal') return baseTypeface;

  const wantBold = sel === 'bold' || sel === 'bold italic';
  const wantItalic = sel === 'italic' || sel === 'bold italic';

  if (!baseTypeface.face) {
    return {
      ...baseTypeface,
      weight: wantBold ? Math.min((baseTypeface.weight ?? 400) + 300, 900) : (baseTypeface.weight ?? 400),
      fontStyle: wantItalic ? 'italic' : 'normal',
    };
  }

  const baseWeight = baseTypeface.face.styles?.[baseTypeface.styleKey]?.weight ?? 400;
  const targetWeight = wantBold ? Math.min(baseWeight + 300, 900) : baseWeight;
  const targetFontStyle = wantItalic ? 'italic' : 'normal';

  let best = null;
  let bestScore = Infinity;
  for (const desc of Object.values(baseTypeface.face.styles ?? {})) {
    const wDiff = Math.abs((desc.weight ?? 400) - targetWeight);
    const fMatch = (desc.fontStyle ?? 'normal') === targetFontStyle ? 0 : 1;
    const score = wDiff + fMatch * 200;
    if (score < bestScore) {
      bestScore = score;
      best = desc;
    }
  }

  return {
    ...baseTypeface,
    weight: best?.weight ?? baseTypeface.weight,
    fontStyle: best?.fontStyle ?? baseTypeface.fontStyle,
  };
}

/** @private Build an SVG <text> element string with consistent escaping. */
function svgTextEl({
  x,
  y,
  text,
  baseline = 'central',
  anchor = null,
  family = 'monospace',
  sizePx = 10,
  style = 'normal',
  weight = 400,
  fill = '#000',
  fillOpacity = null,
}) {
  const anchorAttr = anchor ? ` text-anchor="${anchor}"` : '';
  const fillOpacityAttr = fillOpacity == null ? '' : ` fill-opacity="${fillOpacity}"`;
  return `<text x="${x}" y="${y}" dominant-baseline="${baseline}"${anchorAttr} font-family="${esc(family)}" font-size="${sizePx}px" font-style="${style}" font-weight="${weight}" fill="${esc(fill)}"${fillOpacityAttr}>${svgTextEsc(text)}</text>`;
}

/**
 * Return CSS-pixel dimensions of the full composite viewport.
 *
 * @param {Object} ctx
 * @param {HTMLCanvasElement} ctx.canvas
 * @param {HTMLCanvasElement} ctx.axisCanvas
 * @param {HTMLCanvasElement} ctx.legendRightCanvas
 * @param {HTMLCanvasElement} [ctx.legend2RightCanvas]
 * @param {HTMLCanvasElement} [ctx.legend3RightCanvas]
 * @param {HTMLCanvasElement} [ctx.legend4RightCanvas]
 */
export function viewportDims({ canvas, axisCanvas, legendRightCanvas, legend2RightCanvas, legend3RightCanvas, legend4RightCanvas }) {
  const lrVisible = legendRightCanvas.style.display !== 'none';
  const lr2Visible = legend2RightCanvas?.style.display !== 'none';
  const lr3Visible = legend3RightCanvas?.style.display !== 'none';
  const lr4Visible = legend4RightCanvas?.style.display !== 'none';
  const axVisible = axisCanvas.style.display        !== 'none';
  const lrW = lrVisible ? legendRightCanvas.clientWidth : 0;
  const lr2W = lr2Visible ? (legend2RightCanvas?.clientWidth ?? 0) : 0;
  const lr3W = lr3Visible ? (legend3RightCanvas?.clientWidth ?? 0) : 0;
  const lr4W = lr4Visible ? (legend4RightCanvas?.clientWidth ?? 0) : 0;
  const ttW = canvas.clientWidth;
  const ttH = canvas.clientHeight;
  const axH = axVisible ? axisCanvas.clientHeight : 0;
  return { totalW: ttW + lrW + lr2W + lr3W + lr4W, totalH: ttH + axH,
           llW: 0, lrW, lr2W, lr3W, lr4W, ttW, ttH, axH, llVisible: false, lrVisible, lr2Visible, lr3Visible, lr4Visible, axVisible };
}

/**
 * Composite all visible canvases onto an OffscreenCanvas at the given pixel size.
 *
 * @param {Object} ctx  – { renderer, canvas, axisCanvas, legendRightCanvas, axisRenderer }
 * @param {number} targetW
 * @param {number} targetH
 * @param {boolean} [fullTree=false]
 * @param {boolean} [transparent=false]
 * @returns {OffscreenCanvas}
 */
export function compositeViewPng(ctx, targetW, targetH, fullTree = false, transparent = false) {
  const { renderer, canvas, axisCanvas, legendRightCanvas, legend2RightCanvas, legend3RightCanvas, legend4RightCanvas } = ctx;
  const { totalW, lrW, lr2W, lr3W, lr4W, ttW, ttH, axH, lrVisible, lr2Visible, lr3Visible, lr4Visible, axVisible } = viewportDims(ctx);
  const scaleY = Number.isFinite(renderer.scaleY) ? renderer.scaleY : 1;
  const maxY = Number.isFinite(renderer.maxY) ? renderer.maxY : 0;
  const topPad = Number.isFinite(renderer.treePaddingTop) ? renderer.treePaddingTop : 0;
  const bottomPad = Number.isFinite(renderer.treePaddingBottom) ? renderer.treePaddingBottom : 0;
  // Full tree: panel height is determined by current scaleY over all tips.
  const ttH_eff    = fullTree
    ? (topPad + bottomPad + Math.max(1, maxY - 1) * scaleY)
    : ttH;
  const totalH_eff = ttH_eff + (axVisible ? axH : 0);
  const sx = targetW / totalW;
  const sy = targetH / totalH_eff;
  const oc  = new OffscreenCanvas(targetW, targetH);
  const oCtx = oc.getContext('2d');

  if (!transparent) {
    oCtx.fillStyle = renderer.bgColor;
    oCtx.fillRect(0, 0, targetW, targetH);
  }

  if (fullTree) {
    // Re-render tree panel at current scaleY with full unclipped height.
    const treeW = Math.round(ttW * sx);
    const treeH = Math.round(ttH_eff * sy);
    const toc = new OffscreenCanvas(treeW, treeH);
    renderer.renderFull(toc, treeW, treeH, transparent);
    oCtx.drawImage(toc, 0, 0);
  } else if (transparent) {
    // Re-render current viewport at screen dimensions without background,
    // then let drawImage scale it to the export target (same as the normal
    // path does with the live canvas, but without the pre-painted background).
    const toc = new OffscreenCanvas(Math.round(ttW), Math.round(ttH_eff));
    renderer.renderViewToOffscreen(toc, true);
    oCtx.drawImage(toc,
      0, 0,
      Math.round(ttW * sx), Math.round(ttH_eff * sy));
  } else {
    oCtx.drawImage(canvas,
      0, 0,
      Math.round(ttW * sx), Math.round(ttH_eff * sy));
  }
  if (axVisible) {
    oCtx.drawImage(axisCanvas,
      0, Math.round(ttH_eff * sy),
      Math.round(ttW * sx), Math.round(axH * sy));
  }
  // Transparent export: repaint the legend canvases without their background
  // for the copy, then restore them once all have been composited.
  const _legendR = transparent ? renderer._legendRenderer : null;
  _legendR?.setBgColor(renderer.bgColor, true);
  if (lrVisible) {
    oCtx.drawImage(legendRightCanvas,
      Math.round(ttW * sx), 0,
      Math.round(lrW * sx), Math.round(ttH_eff * sy));
  }
  if (lr2Visible && legend2RightCanvas) {
    oCtx.drawImage(legend2RightCanvas,
      Math.round((ttW + lrW) * sx), 0,
      Math.round(lr2W * sx), Math.round(ttH_eff * sy));
  }
  if (lr3Visible && legend3RightCanvas) {
    oCtx.drawImage(legend3RightCanvas,
      Math.round((ttW + lrW + lr2W) * sx), 0,
      Math.round(lr3W * sx), Math.round(ttH_eff * sy));
  }
  if (lr4Visible && legend4RightCanvas) {
    oCtx.drawImage(legend4RightCanvas,
      Math.round((ttW + lrW + lr2W + lr3W) * sx), 0,
      Math.round(lr4W * sx), Math.round(ttH_eff * sy));
  }
  _legendR?.setBgColor(renderer.bgColor, false);
  return oc;
}

/**
 * Build a fully-vector composite SVG: tree with optional legend (right) and axis below.
 *
 * No raster embeds — axis ticks and legend entries are SVG elements.
 *
 * @param {Object} ctx  – { renderer, canvas, axisCanvas, legendRightCanvas, axisRenderer }
 * @param {boolean} [fullTree=false]
 * @param {boolean} [transparent=false]
 * @returns {string|null}
 */
export function buildGraphicSVG(ctx, fullTree = false, transparent = false) {
  const { renderer, legendRenderer, axisRenderer,
          legend2RightCanvas, legend3RightCanvas, legend4RightCanvas } = ctx;
  const nm = renderer.nodeMap;
  if (!nm || !nm.size) return null;

  const { llW, lrW, lr2W, lr3W, lr4W, ttW, ttH, axH, llVisible, lrVisible, axVisible } = viewportDims(ctx);
  const totalW = ttW + lrW + lr2W + lr3W + lr4W;

  const scaleY = Number.isFinite(renderer.scaleY) ? renderer.scaleY : 1;
  const maxY = Number.isFinite(renderer.maxY) ? renderer.maxY : 0;
  let topPad = Number.isFinite(renderer.treePaddingTop) ? renderer.treePaddingTop : 0;
  let bottomPad = Number.isFinite(renderer.treePaddingBottom) ? renderer.treePaddingBottom : 0;

  let sx  = renderer.scaleX;
  let ox  = renderer.offsetX;
  let sy  = scaleY;
  let oy  = renderer.offsetY;
  let treePaddingRightForSvg = renderer.treePaddingRight ?? 10;

  // Effective tree-panel height and total SVG height.
  let ttH_eff = fullTree
    ? Math.round(topPad + bottomPad + Math.max(1, maxY - 1) * scaleY)
    : ttH;

  // Match canvas full-export layout logic: solve decoration padding at export size,
  // then derive scale/offset from the solved padding.
  if (fullTree && typeof renderer._solveDecorationPadding === 'function' && typeof renderer._computeHorizontalLayoutForPadding === 'function') {
    const tipRowSpan = typeof renderer._tipRowSpan === 'function'
      ? renderer._tipRowSpan()
      : Math.max(1, maxY - 1);
    const targetW = ttW;
    const targetH = Math.round(topPad + bottomPad + tipRowSpan * scaleY);

    const s_canvas = renderer.canvas;
    const s_dpr = renderer.dpr;
    try {
      renderer.canvas = { clientWidth: targetW, clientHeight: targetH, width: targetW, height: targetH };
      renderer.dpr = 1;

      let sySolved = Math.max(0, (targetH - (renderer.treePaddingTop + renderer.treePaddingBottom)) / tipRowSpan);
      let pad = renderer._layoutDecorationPad || { left: 0, right: 0, top: 0, bottom: 0 };
      for (let i = 0; i < 3; i++) {
        pad = renderer._solveDecorationPadding(sySolved);
        const top = Math.max(0, pad.top | 0);
        const bottom = Math.max(0, pad.bottom | 0);
        const plotH = Math.max(1, targetH - top - bottom);
        sySolved = plotH / tipRowSpan;
      }

      const view = renderer._computeHorizontalLayoutForPadding(pad, sySolved);
      sx = view.targetScaleX;
      ox = view.targetOffsetX;
      sy = sySolved;
      topPad = Math.max(0, pad.top | 0);
      bottomPad = Math.max(0, pad.bottom | 0);
      treePaddingRightForSvg = view.treePaddingRight ?? treePaddingRightForSvg;
      oy = topPad - sy;
      ttH_eff = targetH;
    } finally {
      renderer.canvas = s_canvas;
      renderer.dpr = s_dpr;
    }
  }

  if (fullTree && !(typeof renderer._solveDecorationPadding === 'function' && typeof renderer._computeHorizontalLayoutForPadding === 'function')) {
    oy = topPad + scaleY * 0.5;
  }
  const totalH_eff = ttH_eff + (axVisible ? axH : 0);
  const _svgValue = (node, key) => renderer._annotationValue ? renderer._annotationValue(node, key) : null;
  const bg  = renderer.bgColor;
  const bc  = renderer.branchColor;
  const bw  = Math.max(0.5, renderer.branchWidth);
  const lc  = renderer.labelColor;
  const fs  = renderer.fontSize;
  const tr  = renderer.tipRadius;
  const nr  = renderer.nodeRadius;

  const toSX = wx => wx * sx + ox + llW;
  const toSY = wy => wy * sy + oy;
  const f    = n  => n.toFixed(2);
  // When drawing full tree all nodes are in range; use Infinity to skip y-culling.
  const MARGIN = fullTree ? Infinity : 20;

  // ── defs: gradients ──────────────────────────────────────────────────
  const defs = [];

  // ── Background panels ─────────────────────────────────────────────────
  const bgParts = [];
  if (!transparent) {
    bgParts.push(`<rect width="${totalW}" height="${totalH_eff}" fill="${esc(bg)}"/>`);
  }

  // ── Legend panels (vector) ────────────────────────────────────────────
  // The legend state lives on the LegendRenderer instance, not on TreeRenderer.
  // For full-tree exports the legend is capped to the *window* height (ttH) so
  // it doesn't stretch to the full tree; it stays at its natural on-screen size.
  const legendParts = [];
  const lr = legendRenderer;  // may be undefined for callers that omit it
  const legendPos    = lr?._position;
  const legendKey    = lr?._annotation;
  const legendSchema = lr?._schema;
  const _legendSlug = (s) => {
    const slug = String(s || 'legend')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'legend';
  };

  // Helper: appends one legend block's SVG elements into `out`.
  // lx = left edge in SVG coords; legendH = usable height; yOffset = top offset.
  // gradId = unique linearGradient id prefix (must differ across both legends).
  const _appendLegendBlock = (out, key, lx, legendH, yOffset = 0, gradId = 'lgrd', legendW = lrW) => {
    if (!key || !legendSchema) return;
    const def = legendSchema.get(key);
    if (!def) return;
    const lfs   = lr.fontSize ?? fs;
    const ltc   = lr.textColor ?? '#F7EECA';
    const lfont = lr._fontFamily ?? 'monospace';
    const ltype = resolveSvgTypeface(lr, lr._typefaceKey || null, lr._typefaceStyle || null);
    const L = lr._paddingLeft ?? 0;
    const R = lr._paddingRight ?? 0;
    const T = lr._paddingTop ?? 0;
    const B = lr._paddingBottom ?? 0;
    const TITLE_TOP_GAP = 6;
    const TITLE_CONTENT_GAP = 4;
    const PAD = Math.max(12, L);
    let ly = yOffset + T + TITLE_TOP_GAP;
    const maxY = yOffset + legendH - B;
    const approxW = (txt, sizePx) => String(txt).length * sizePx * 0.57;
    const truncateForWidth = (txt, sizePx, maxWidthPx) => {
      const s = String(txt ?? '');
      if (maxWidthPx <= 0) return '';
      if (approxW(s, sizePx) <= maxWidthPx) return s;
      let outTxt = s;
      while (outTxt.length > 1 && approxW(`${outTxt}…`, sizePx) > maxWidthPx) {
        outTxt = outTxt.slice(0, -1);
      }
      return `${outTxt}…`;
    };
    const titleText = truncateForWidth(def.label ?? key, lfs, Math.max(0, legendW - L - R));

    out.push(svgTextEl({
      x: lx + L,
      y: ly,
      text: titleText,
      baseline: 'top',
      family: lfont,
      sizePx: lfs,
      style: 'normal',
      weight: 700,
      fill: ltc,
    }));
    ly += lfs + TITLE_CONTENT_GAP;

    if (isDiscreteAnnotationType(def)) {
      const paletteName = lr._paletteOverrides?.get(key);
      // Mutation annotations take their rows and colours from the legend
      // renderer, so the export matches the on-screen legend.
      const mutScale    = lr._mutationScale?.(key, def) ?? null;
      const colourMap   = mutScale
        ? new Map(mutScale.entries.map(e => [e.label, e.colour]))
        : buildCategoricalColourMap(def.values || [], paletteName);
      const SWATCH = Math.max(8, lfs);
      const ROW_H  = Math.max(SWATCH + 4, lfs + 4);
      (mutScale ? mutScale.entries.map(e => e.label) : (def.values || [])).forEach((val) => {
        if (ly + SWATCH > maxY) return;
        const colour = colourMap.get(val) ?? MISSING_DATA_COLOUR;
        out.push(`<rect x="${lx + L}" y="${ly}" width="${SWATCH}" height="${SWATCH}" fill="${esc(colour)}"/>`);
        const labelAvail = Math.max(0, legendW - L - R - SWATCH - 6);
        out.push(svgTextEl({
          x: lx + L + SWATCH + 6,
          y: ly + SWATCH / 2,
          text: truncateForWidth(String(val), lfs, labelAvail),
          baseline: 'central',
          family: ltype.family,
          sizePx: lfs,
          style: ltype.fontStyle,
          weight: ltype.weight,
          fill: ltc,
        }));
        ly += ROW_H;
      });
    } else if (def.dataType === 'date' || isContinuousAnnotationType(def)) {
      // Vertical gradient bar (top = max, bottom = min) — matches canvas rendering.
      const BAR_W    = 14;
      const BAR_X    = lx + L;
      const BAR_H    = Math.max(40, maxY - ly);
      const gid      = gradId;
      const baseStops = getSequentialPalette(lr._paletteOverrides?.get(key));
      const stops = !!lr._paletteReverseOverrides?.get(key) ? [...baseStops].reverse() : baseStops;
      const ns       = stops.length;
      // Vertical gradient: stop 0 = top = max colour (last stop), stop 1 = bottom = min colour.
      const stopMarkup = stops.map((c, i) =>
        `<stop offset="${(ns === 1 ? 0 : i / (ns - 1) * 100).toFixed(1)}%" stop-color="${esc(stops[ns - 1 - i])}"/>`
      ).join('');
      defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">${stopMarkup}</linearGradient>`);
      out.push(`<rect x="${BAR_X}" y="${ly}" width="${BAR_W}" height="${BAR_H}" fill="url(#${gid})"/>`);

      // Tick labels spread evenly from top (max) to bottom (min).
      const LABEL_X  = BAR_X + BAR_W + 6;
      const tickCount = Math.max(2, Math.min(6, Math.floor(BAR_H / (lfs + 6))));
      let min = def.min ?? 0;
      let max = def.max ?? 1;
      if (isContinuousAnnotationType(def) && def.dataType !== 'date') {
        const mode = lr._scaleModeOverrides?.get(key) ?? '';
        const live = lr._liveRanges?.get(key);
        let effMin = live?.min ?? def.min ?? 0;
        let effMax = live?.max ?? def.max ?? 1;
        if (mode === 'symmetric-zero') {
          const maxAbs = Math.max(Math.abs(effMin), Math.abs(effMax));
          effMin = -maxAbs;
          effMax = +maxAbs;
        } else if (mode === 'zero-positive') {
          effMin = 0;
        } else if (mode === 'zero-one') {
          effMin = Math.min(effMin, 0);
          effMax = Math.max(effMax, 1);
        }
        min = effMin;
        max = effMax;
      }
      const range = def.dataType === 'date'
        ? ((dateToDecimalYear(max) - dateToDecimalYear(min)) || 1)
        : ((max - min) || 1);
      const fmt = def.fmt ?? (v => String(v));
      for (let i = 0; i < tickCount; i++) {
        const t     = i / (tickCount - 1);
        const tickY = ly + t * BAR_H;
        const val   = def.dataType === 'date' ? null : (max - t * range);
        const label = (def.dataType === 'date')
          ? (() => {
              const maxDec = dateToDecimalYear(max);
              const targetDec = maxDec - t * range;
              let best = (def.values || [])[0] ?? String(maxDec);
              let bestDist = Infinity;
              for (const v of (def.values || [])) {
                const d = Math.abs(dateToDecimalYear(v) - targetDec);
                if (d < bestDist) { bestDist = d; best = v; }
              }
              return formatDateLabelISO(best);
            })()
          : fmt(val);
        // Tick mark
        out.push(`<rect x="${BAR_X + BAR_W}" y="${f(tickY - 0.5)}" width="4" height="1" fill="${esc(ltc)}"/>`);
        const baseline = i === 0 ? 'hanging' : (i === tickCount - 1 ? 'auto' : 'central');
        const labelAvail = Math.max(0, legendW - (L + BAR_W + 6) - R);
        out.push(svgTextEl({
          x: LABEL_X,
          y: f(tickY),
          text: truncateForWidth(String(label), lfs, labelAvail),
          baseline,
          family: ltype.family,
          sizePx: lfs,
          style: ltype.fontStyle,
          weight: ltype.weight,
          fill: ltc,
        }));
      }
    }
  };

  if (legendPos && legendKey && legendSchema) {
    const colWidths = [lrW, lr2W, lr3W, lr4W];
    const colX = [
      llW + ttW,
      llW + ttW + lrW,
      llW + ttW + lrW + lr2W,
      llW + ttW + lrW + lr2W + lr3W,
    ];

    // Same column assignment as LegendRenderer._resolveColumns().
    const col2 = lr._position2 === 'right' ? 1 : 0;
    const col3 = lr._position3 === 'right' ? Math.min(col2 + 1, 3) : col2;
    const col4 = lr._position4 === 'right' ? Math.min(col3 + 1, 3) : col3;

    const legendSpecs = [
      { col: 0, key: legendKey, pct: lr._heightPct ?? 100, legendN: 1 },
      { col: col2, key: lr._annotation2 ?? null, pct: lr._heightPct2 ?? 50, legendN: 2 },
      { col: col3, key: lr._annotation3 ?? null, pct: lr._heightPct3 ?? 50, legendN: 3 },
      { col: col4, key: lr._annotation4 ?? null, pct: lr._heightPct4 ?? 50, legendN: 4 },
    ];

    const gapPx = Math.max(0, lr._layoutSpacing || 0);
    const computeHeights = (entries) => {
      const pcts = entries.map(e => Math.max(1, e.pct));
      const active = pcts.filter(p => p > 0).length;
      const totalGap = Math.max(0, active - 1) * gapPx;
      const usableH = Math.max(0, ttH - totalGap);
      const sumPct = pcts.reduce((a, b) => a + b, 0);
      if (sumPct === 0) return entries.map(() => 0);
      let heights;
      if (sumPct < 100) {
        heights = pcts.map(p => Math.round(usableH * p / 100));
      } else {
        heights = pcts.map(p => Math.round(usableH * p / sumPct));
        const sumH = heights.reduce((a, b) => a + b, 0);
        if (sumH !== usableH) {
          for (let i = heights.length - 1; i >= 0; i--) {
            if (heights[i] > 0) { heights[i] += usableH - sumH; break; }
          }
        }
      }
      return heights;
    };

    for (let c = 0; c <= 3; c++) {
      const specs = legendSpecs.filter(s => s.col === c && !!s.key);
      const wCol = colWidths[c] ?? 0;
      if (specs.length === 0 || wCol <= 0) continue;
      const heights = computeHeights(specs);
      let offsetY = 0;
      for (let i = 0; i < specs.length; i++) {
        const h = heights[i];
        if (h <= 0) continue;
        const spec = specs[i];
        const legendBlockParts = [];
        _appendLegendBlock(legendBlockParts, spec.key, colX[c], h, offsetY, `lgrd${spec.legendN}`, wCol);
        if (legendBlockParts.length) {
          const legendId = `Legend-${_legendSlug(spec.key)}-${spec.legendN}`;
          legendParts.push(`<g id="${legendId}" data-annotation="${esc(spec.key)}">\n      ${legendBlockParts.join('\n      ')}\n    </g>`);
        }
        offsetY += h;
        if (i < specs.length - 1) offsetY += gapPx;
      }
    }
  }

  // ── Clade highlights (vector, drawn before branches) ─────────────────
  const cladeHighlightParts = [];
  if (renderer._cladeHighlights?.size && renderer.nodes && nm) {
    const chPad     = renderer.cladeHighlightPadding;
    const chR       = renderer.cladeHighlightRadius;
    const leftModeRaw  = renderer.cladeHighlightLeftEdge;
    const rightModeRaw = renderer.cladeHighlightRightEdge;
    const leftMode = leftModeRaw === 'outline' ? 'outlineNodes' : leftModeRaw;
    const rightMode = rightModeRaw === 'hardTips' ? 'atTips'
      : rightModeRaw === 'hardAlign' ? 'atLabels'
      : rightModeRaw === 'hardLabels' ? 'atLabelsRight'
      : rightModeRaw;
    const fillOp    = renderer.cladeHighlightFillOpacity;
    const strokeOp  = renderer.cladeHighlightStrokeOpacity;
    const strokeW   = renderer.cladeHighlightStrokeWidth;
    const chTipR    = Math.max(renderer.tipRadius ?? 3.5, 0);
    const chOutR    = chTipR + (renderer.tipHaloSize ?? 1);
    const chLblSp   = renderer.tipLabelSpacing ?? 3;
    const chShpW    = renderer._tipLabelShapesWidth();

    const _chRightX = (tipXmax, tipNodes) => {
      const tipSX = toSX(tipXmax);
      switch (rightMode) {
        case 'atTips':   return tipSX + chOutR + chPad;
        case 'atLabels': return renderer._cladeLabelEdges(tipNodes, toSX).left;
        case 'atLabelsRight': return renderer._cladeLabelEdges(tipNodes, toSX).right;
        default:
          return toSX(renderer.maxX) + renderer._collapsedShapeOverhangPx(toSX(1) - toSX(0)) + chOutR + chLblSp + chShpW + chPad;
      }
    };

    for (const [nodeId, hlData] of renderer._cladeHighlights) {
      const rootN = nm.get(nodeId);
      if (!rootN) continue;
      const allTipIds = renderer._getDescendantTipIds(nodeId);
      if (rootN.isTip && !allTipIds.includes(nodeId)) allTipIds.push(nodeId);
      if (!allTipIds.length) continue;

      const colour   = hlData.colour ?? renderer.cladeHighlightColour;
      const tipNodes = allTipIds.map(id => nm.get(id)).filter(Boolean);
      tipNodes.sort((a, b) => a.y - b.y);

      const _halfNY = (n) => (n.isCollapsed && n.collapsedTipCount) ? n.collapsedTipCount / 2 : 0;
      const _tipTopY = (n) => n.y - _halfNY(n);
      const _tipBotY = (n) => n.y + _halfNY(n);

      const minTipY = Math.min(...tipNodes.map(_tipTopY));
      const maxTipY = Math.max(...tipNodes.map(_tipBotY));
      const maxTipX = Math.max(...tipNodes.map(n => renderer._tipRightWX(n, sx)));

      const halfRowPx = sy / 2;
      let topSY = toSY(minTipY) - halfRowPx;
      let botSY = toSY(maxTipY) + halfRowPx;
      let prevY = -Infinity;
      let nextY = Infinity;
      const allTipIdSet = new Set(allTipIds);
      for (const n of renderer.nodes) {
        if (!n?.isTip) continue;
        if (allTipIdSet.has(n.id)) continue;
        const nBot = _tipBotY(n);
        const nTop = _tipTopY(n);
        if (nBot < minTipY && nBot > prevY) prevY = nBot;
        if (nTop > maxTipY && nTop < nextY) nextY = nTop;
      }
      const gapAbovePx = prevY === -Infinity ? halfRowPx : (minTipY - prevY) * sy * 0.5;
      const gapBelowPx = nextY === Infinity ? halfRowPx : (nextY - maxTipY) * sy * 0.5;
      topSY = toSY(minTipY) - gapAbovePx;
      botSY = toSY(maxTipY) + gapBelowPx;

      const topTipSY = toSY(minTipY);
      const botTipSY = toSY(maxTipY);
      const topPadY_ = topTipSY - Math.min(chPad, topTipSY - topSY);
      const botPadY_ = botTipSY + Math.min(chPad, botSY - botTipSY);

      const rootSX = toSX(rootN.x);
      const parentN = rootN.parent != null ? nm.get(rootN.parent) : null;
      const gapLeft = parentN ? (rootSX - toSX(parentN.x)) * 0.5 : chPad;
      const leftPad = Math.min(chPad, gapLeft);

      const p = makeSvgPath(f);
      if (leftMode === 'outlineNodes' && tipNodes.length > 1) {
        const topChild = (n) => n.isTip || !n.children?.length ? null
          : n.children.map(id => nm.get(id)).filter(Boolean).reduce((b, c) => c.y < b.y ? c : b);
        traceCladeTopPath(p, {
          rootNode: rootN,
          pad: chPad,
          radius: chR,
          leftPad,
          topPadY: topPadY_,
          getTopChild: topChild,
          toX: toSX,
          toY: toSY,
        });
        const rightX_ = _chRightX(maxTipX, tipNodes);
        if (rightMode === 'outlineTips') {
          traceCladeRightPath(p, {
            tipNodes,
            startY: topPadY_,
            endY: botPadY_,
            pad: chPad,
            radius: chR,
            toX: toSX,
            toY: toSY,
            getTipX: t => renderer._tipRightWX(t, sx),
            getHalfY: _halfNY,
          });
        } else {
          const cr = chR;
          p.lineTo(rightX_ - cr, topPadY_);
          p.arcTo(rightX_, topPadY_, rightX_, topPadY_ + cr, cr);
          p.lineTo(rightX_, botPadY_ - cr);
          p.arcTo(rightX_, botPadY_, rightX_ - cr, botPadY_, cr);
        }
        const botChild = (n) => n.isTip || !n.children?.length ? null
          : n.children.map(id => nm.get(id)).filter(Boolean).reduce((b, c) => c.y > b.y ? c : b);
        traceCladeBottomPath(p, {
          rootNode: rootN,
          pad: chPad,
          radius: chR,
          leftPad,
          botPadY: botPadY_,
          getBottomChild: botChild,
          toX: toSX,
          toY: toSY,
        });
        p.closePath();
      } else {
        const leftX_ = rootSX - leftPad;
        const cr = Math.min(chR, (botPadY_ - topPadY_) / 2);
        if (rightMode === 'outlineTips' && tipNodes.length > 1) {
          p.moveTo(leftX_ + cr, topPadY_);
          traceCladeRightPath(p, {
            tipNodes,
            startY: topPadY_,
            endY: botPadY_,
            pad: chPad,
            radius: chR,
            toX: toSX,
            toY: toSY,
            getTipX: t => renderer._tipRightWX(t, sx),
            getHalfY: _halfNY,
          });
          p.lineTo(leftX_ + cr, botPadY_);
          p.arcTo(leftX_, botPadY_, leftX_, botPadY_ - cr, cr);
          p.lineTo(leftX_, topPadY_ + cr);
          p.arcTo(leftX_, topPadY_, leftX_ + cr, topPadY_, cr);
          p.closePath();
        } else {
          traceRoundedRectPath(p, leftX_, topPadY_, _chRightX(maxTipX, tipNodes) - leftX_, botPadY_ - topPadY_, cr);
        }
      }

      const d = p.d;
      if (fillOp > 0)
        cladeHighlightParts.push(`<path d="${esc(d)}" fill="${esc(colour)}" fill-opacity="${fillOp}" stroke="none"/>`);
      if (strokeW > 0 && strokeOp > 0)
        cladeHighlightParts.push(`<path d="${esc(d)}" fill="none" stroke="${esc(colour)}" stroke-width="${strokeW}" stroke-opacity="${strokeOp}"/>`);
    }
  }

  // ── Node bars (HPD intervals, drawn behind branches) ──────────────────
  const nodeBarParts = [];
  if (renderer.nodeBarsEnabled) {
    const schema    = renderer._annotationSchema;
    const heightDef = schema?.get('height');
    if (heightDef?.group?.hpd) {
      const configs = (typeof renderer._nodeBarConfigs === 'function')
        ? renderer._nodeBarConfigs(heightDef)
        : [];
      if (!configs.length) {
        // nothing to draw
      } else {
      const medianKey = heightDef.group.median;
      const rangeKey  = heightDef.group.range;
      const maxX      = renderer._rootHeightRef ? renderer._rootHeightRef() : renderer.maxX;

      const layers = buildNodeBarPrimitives({
        nodes: [...nm.values()],
        configs,
        maxX,
        medianKey,
        rangeKey,
        lineMode: renderer.nodeBarsLine,
        includeRange: renderer.nodeBarsRange,
        toX: toSX,
        toY: toSY,
        isVisible: node => {
          const ny = toSY(node.y);
          return ny >= -MARGIN && ny <= ttH_eff + MARGIN;
        },
        passFilter: node => (renderer._passesFilter ? renderer._passesFilter(renderer._nodeBarsFilterId, node) : true),
      });

      for (const layer of layers) {
        const cfg = layer.config;
        const col = cfg.color;
        for (const r of layer.rects) {
          nodeBarParts.push(`<rect x="${f(r.xLeft)}" y="${f(r.cy - r.halfW)}" width="${f(r.xRight - r.xLeft)}" height="${f(r.halfW * 2)}" fill="${esc(col)}" opacity="${f(cfg.fillOpacity)}"/>`);
          nodeBarParts.push(`<rect x="${f(r.xLeft)}" y="${f(r.cy - r.halfW)}" width="${f(r.xRight - r.xLeft)}" height="${f(r.halfW * 2)}" fill="none" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
        }
        for (const c of layer.curves) {
          if (!c?.points?.length) continue;
          const p = makeSvgPath(f);
          p.moveTo(c.points[0].x, c.points[0].y);
          for (let i = 1; i < c.points.length; i++) {
            p.lineTo(c.points[i].x, c.points[i].y);
          }
          p.closePath();
          nodeBarParts.push(`<path d="${esc(p.d)}" fill="${esc(col)}" fill-opacity="${f(cfg.fillOpacity)}" stroke="none"/>`);
          nodeBarParts.push(`<path d="${esc(p.d)}" fill="none" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
        }
        for (const l of layer.lines) {
          nodeBarParts.push(`<line x1="${f(l.xLine)}" y1="${f(l.cy - l.halfW)}" x2="${f(l.xLine)}" y2="${f(l.cy + l.halfW)}" stroke="${esc(col)}" stroke-width="2" opacity="${f(cfg.strokeOpacity)}"/>`);
        }
        for (const w of layer.whiskers) {
          nodeBarParts.push(`<line x1="${f(w.xHpdL)}" y1="${f(w.cy)}" x2="${f(w.xRangeL)}" y2="${f(w.cy)}" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
          nodeBarParts.push(`<line x1="${f(w.xRangeL)}" y1="${f(w.cy - w.capH)}" x2="${f(w.xRangeL)}" y2="${f(w.cy + w.capH)}" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
          nodeBarParts.push(`<line x1="${f(w.xHpdR)}" y1="${f(w.cy)}" x2="${f(w.xRangeR)}" y2="${f(w.cy)}" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
          nodeBarParts.push(`<line x1="${f(w.xRangeR)}" y1="${f(w.cy - w.capH)}" x2="${f(w.xRangeR)}" y2="${f(w.cy + w.capH)}" stroke="${esc(col)}" stroke-width="1" opacity="${f(cfg.strokeOpacity)}"/>`);
        }
      }
      }
    }
  }

  // ── Branch shapes (drawn above branches, below collapsed clades) ──────
  const branchShapeParts = [];
  if (renderer._branchShape && renderer._branchShape !== 'off' && renderer.nodes && nm) {
    const baseShape = renderer._branchShape;
    const shapeSets = [{
      shape: baseShape,
      color: renderer._branchShapeColor,
      colourBy: renderer._branchShapeColourBy,
      colourFn: (node, value) => renderer._branchShapeColourForValue(
        value !== undefined ? value : renderer._statValue(node, renderer._branchShapeColourBy),
      ),
      countBy: renderer._branchShapeCountBy,
    }];
    for (let i = 0; i < 3; i++) {
      shapeSets.push({
        shape: renderer._branchShapesExtra?.[i],
        color: renderer._branchShapesExtraColors?.[i] ?? renderer._branchShapeColor,
        colourBy: renderer._branchShapesExtraColourBys?.[i],
        colourFn: (node, value) => renderer._branchShapeExtraColourForValue(
          i,
          value !== undefined ? value : renderer._statValue(node, renderer._branchShapesExtraColourBys?.[i]),
        ),
        countBy: renderer._branchShapesExtraCountBys?.[i],
      });
    }

    const activeSets = [];
    for (const set of shapeSets) {
      if (set.shape === 'off') break;
      activeSets.push(set);
    }

    if (activeSets.length > 0) {
      const shapeH = typeof renderer._branchShapeHeightPx === 'function'
        ? renderer._branchShapeHeightPx()
        : Math.max(1, Math.round((renderer.scaleY ?? 1) * ((renderer._branchShapeHeightPct ?? 50) / 100)));
      const widthFactor = Math.max(0.05, Math.min(5, renderer._branchShapeWidth ?? 1));
      const shapeW = Math.max(1, Math.round(shapeH * widthFactor));
      const spacing = Math.max(0, renderer._branchShapeSpacing ?? 0);
      const halo = Math.max(0, renderer._branchShapeHalo ?? 0);
      const noGapMode = spacing === 0 && halo === 0;

      for (const node of renderer.nodes) {
        if (!node.parentId) continue;
        if (renderer._passesFilter && !renderer._passesFilter(renderer._branchShapesFilterId, node)) continue;

        const ny = toSY(node.y);
        if (!fullTree && (ny < -MARGIN || ny > ttH_eff + MARGIN)) continue;

        const parent = nm.get(node.parentId);
        if (!parent) continue;

        const x1 = toSX(parent.x);
        const x2 = toSX(node.x);
        const branchMinX = Math.min(x1, x2);
        const branchMaxX = Math.max(x1, x2);
        const branchLen = branchMaxX - branchMinX;
        if (branchLen <= 0) continue;

        const laidOutSets = [];
        let totalCount = 0;
        for (const set of activeSets) {
          const count = typeof renderer._branchShapeCount === 'function'
            ? renderer._branchShapeCount(node, set.countBy)
            : 1;
          if (count <= 0) continue;
          laidOutSets.push({ ...set, count });
          totalCount += count;
        }
        if (totalCount <= 0) continue;

        const totalSpan = totalCount * shapeW + Math.max(0, totalCount - 1) * spacing;
        let cursorX;
        if (renderer._branchShapeAlign === 'left') {
          cursorX = branchMinX + spacing;
        } else if (renderer._branchShapeAlign === 'right') {
          cursorX = branchMaxX - spacing - totalSpan;
        } else {
          cursorX = branchMinX + (branchLen - totalSpan) / 2;
        }
        if (noGapMode) cursorX = Math.round(cursorX);

        let drawnCount = 0;
        for (const set of laidOutSets) {
          const countRaw = set.countBy ? renderer._statValue(node, set.countBy) : null;
          const countValues = Array.isArray(countRaw) ? countRaw
            : (renderer._annotationSchema?.get(set.countBy)?.dataType === 'mutation' ? [countRaw] : null);
          const top = ny - shapeH / 2;

          for (let i = 0; i < set.count; i++) {
            const x = cursorX + drawnCount * (shapeW + spacing);
            const elementValue = countValues?.[i] ?? null;
            const colourValue = set.colourBy && set.countBy === set.colourBy
              ? elementValue
              : (set.colourBy ? renderer._statValue(node, set.colourBy) : null);
            let fillColor = set.color || renderer._branchShapeColor;
            if (set.colourBy) {
              if (set.countBy === set.colourBy) {
                fillColor = set.colourFn(node, colourValue) ?? fillColor;
              } else {
                fillColor = set.colourFn(node) ?? fillColor;
              }
            }
            // A mutation focus overrides the colour, as on screen.
            fillColor = renderer._branchShapeFocusColour?.(set, node, elementValue) ?? fillColor;
            const title = countValues
              ? `<title>${esc(String(elementValue))}</title>`
              : '';
            if (set.shape === 'ellipse') {
              const cx = x + shapeW / 2;
              const rx = shapeW / 2;
              const ry = shapeH / 2;
              if (halo > 0) {
                branchShapeParts.push(`<ellipse cx="${f(cx)}" cy="${f(ny)}" rx="${f(rx)}" ry="${f(ry)}" fill="${esc(fillColor)}" stroke="${esc(renderer._branchShapeHaloColor)}" stroke-width="${f(halo * 2)}">${title}</ellipse>`);
              } else {
                branchShapeParts.push(`<ellipse cx="${f(cx)}" cy="${f(ny)}" rx="${f(rx)}" ry="${f(ry)}" fill="${esc(fillColor)}">${title}</ellipse>`);
              }
            } else {
              if (halo > 0) {
                branchShapeParts.push(`<rect x="${f(x)}" y="${f(top)}" width="${f(shapeW)}" height="${f(shapeH)}" fill="${esc(fillColor)}" stroke="${esc(renderer._branchShapeHaloColor)}" stroke-width="${f(halo * 2)}">${title}</rect>`);
              } else {
                branchShapeParts.push(`<rect x="${f(x)}" y="${f(top)}" width="${f(shapeW)}" height="${f(shapeH)}" fill="${esc(fillColor)}">${title}</rect>`);
              }
            }
            drawnCount++;
          }
        }
      }
    }
  }

  // ── Tree branches ─────────────────────────────────────────────────────
  const branchParts = [];
  let branchGroupStroke = esc(bc);
  const bgNodeParts = [];  // background halo circles for node shapes
  const bgTipParts  = [];  // background halo circles for tip shapes
  const fgNodeParts = [];  // foreground fill circles for node shapes
  const fgTipParts  = [];  // foreground fill circles for tip shapes
  const tipLabelParts       = [];
  const nodeLabelParts      = [];
  const branchLabelParts    = [];
  const collapsedLabelParts = [];
  const connectorParts  = [];   // alignment connector lines
  const shapeParts      = [];   // tip-label shape swatches
  // Stroke width for the bg halo: uses renderer.tipHaloSize directly
  const tipHaloSW  = renderer.tipHaloSize * 2;
  const nodeHaloSW = renderer.nodeHaloSize * 2;
  const tipBgColor  = renderer.tipShapeBgColor || bg;
  const nodeBgColor = renderer.nodeShapeBgColor || bg;

  const rootNode = [...nm.values()].find(n => n.parentId === null);
  const rootStubLength = rootNode
    ? ((renderer._viewSubtreeRootId === null)
        ? (renderer.rootStemPct ?? 0) / 100 * renderer.maxX * sx
        : renderer.rootStubLength)
    : 0;
  const branchGeom = buildBranchPrimitives({
    horizontalNodes: [...nm.values()].filter(n => {
      const ny = toSY(n.y);
      return ny > -MARGIN && ny < ttH + MARGIN;
    }),
    verticalNodes: [...nm.values()],
    nodeMap: nm,
    toX: toSX,
    toY: toSY,
    elbowRadius: renderer.elbowRadius ?? 0,
    yWorldMin: fullTree ? -Infinity : ((-MARGIN - oy) / sy),
    yWorldMax: fullTree ? Infinity : ((ttH + MARGIN - oy) / sy),
    rootNode,
    rootStubLength,
  });
  const hasBranchColourBy = !!(renderer._branchColourBy && renderer._branchColourScale);
  if (!hasBranchColourBy) {
    for (const h of branchGeom.horizontals) {
      branchParts.push(`<line x1="${f(h.x1)}" y1="${f(h.y1)}" x2="${f(h.x2)}" y2="${f(h.y2)}"/>`);
    }
    if ((renderer.elbowRadius ?? 0) > 0 && branchGeom.elbows.length) {
      const bp = makeSvgPath(f);
      for (const a of branchGeom.elbows) {
        bp.moveTo(a.moveX, a.moveY);
        bp.arcTo(a.x1, a.y1, a.x2, a.y2, a.r);
      }
      branchParts.push(`<path d="${esc(bp.d)}" fill="none"/>`);
    }
    if (branchGeom.rootStub) {
      branchParts.push(`<line x1="${f(branchGeom.rootStub.x1)}" y1="${f(branchGeom.rootStub.y1)}" x2="${f(branchGeom.rootStub.x2)}" y2="${f(branchGeom.rootStub.y2)}"/>`);
    }
    for (const v of branchGeom.verticals) {
      branchParts.push(`<line x1="${f(v.x1)}" y1="${f(v.y1)}" x2="${f(v.x2)}" y2="${f(v.y2)}"/>`);
    }
  } else {
    branchGroupStroke = null;
    const key = renderer._branchColourBy;
    const colourForNode = (node) => {
      if (!node || !key) return bc;
      const def = renderer._annotationSchema?.get(key);
      const tipOnly = def && !def.onNodes && def.onTips && key !== 'user_colour';
      const value = tipOnly
        ? renderer._aggregateTipValue(node, key)
        : renderer._statValue(node, key);
      return renderer._branchColourForValue(value) ?? bc;
    };

    const pushLineGroups = (items) => {
      const groups = new Map();
      for (const item of items) {
        const color = colourForNode(item.node) || bc;
        if (!groups.has(color)) groups.set(color, []);
        groups.get(color).push(item);
      }
      for (const [color, list] of groups) {
        const lines = list.map(item => `<line x1="${f(item.x1)}" y1="${f(item.y1)}" x2="${f(item.x2)}" y2="${f(item.y2)}"/>`).join('');
        branchParts.push(`<g stroke="${esc(color)}">${lines}</g>`);
      }
    };

    pushLineGroups(branchGeom.horizontals);

    if ((renderer.elbowRadius ?? 0) > 0 && branchGeom.elbows.length) {
      const elbowGroups = new Map();
      for (const a of branchGeom.elbows) {
        const color = colourForNode(a.node) || bc;
        if (!elbowGroups.has(color)) elbowGroups.set(color, []);
        elbowGroups.get(color).push(a);
      }
      for (const [color, list] of elbowGroups) {
        const bp = makeSvgPath(f);
        for (const a of list) {
          bp.moveTo(a.moveX, a.moveY);
          bp.arcTo(a.x1, a.y1, a.x2, a.y2, a.r);
        }
        branchParts.push(`<path d="${esc(bp.d)}" fill="none" stroke="${esc(color)}"/>`);
      }
    }

    if (branchGeom.rootStub) {
      const rootColor = colourForNode(rootNode);
      branchParts.push(`<line x1="${f(branchGeom.rootStub.x1)}" y1="${f(branchGeom.rootStub.y1)}" x2="${f(branchGeom.rootStub.x2)}" y2="${f(branchGeom.rootStub.y2)}" stroke="${esc(rootColor)}"/>`);
    }

    pushLineGroups(branchGeom.verticals);
  }

  // ── Tip-label alignment and shape pre-computation ─────────────────────
  const outlineR     = Math.max(tr + renderer.tipHaloSize, 5);
  const _align       = renderer.tipLabelAlign;
  const alignLabelX  = (_align && _align !== 'off')
    ? toSX(renderer.maxX) + outlineR + renderer._collapsedShapeOverhangPx(toSX(1) - toSX(0))
    : null;

  // Shape 1 — size computed the same way as _shapeSize() in treerenderer.js.
  // block = absolute px width; square/circle = % of scaleY.
  const _svgShape   = renderer._tipLabelShape;
  const _svgShSz    = _svgShape !== 'off'
    ? (typeof renderer._shapeSize === 'function'
        ? renderer._shapeSize(renderer._tipLabelShapeSize, _svgShape)
        : (_svgShape === 'block'
          ? Math.max(1, renderer._tipLabelShapeSize)
          : Math.max(2, Math.round(sy * renderer._tipLabelShapeSize / 100))))
    : 0;
  const _svgShML      = _svgShape !== 'off' ? renderer._tipLabelShapeMarginLeft  : 0;
  const _svgShSpacing = _svgShape !== 'off' ? (renderer._tipLabelShapeSpacing ?? 3) : 0;
  // Extra shapes (2–N): each uses shape 1's size/spacing, own colour scale.
  const _svgExtraShapes = _svgShape !== 'off' ? renderer._tipLabelShapesExtra : [];
  // Precompute per-extra-shape pixel sizes (same formula as shape 1).
  const _svgExtraShSzs = _svgExtraShapes.map(s => {
    if (s === 'off') return 0;
    return typeof renderer._shapeSize === 'function'
      ? renderer._shapeSize(renderer._tipLabelShapeSize, s)
      : (s === 'block'
        ? Math.max(1, renderer._tipLabelShapeSize)
        : Math.max(2, Math.round(sy * renderer._tipLabelShapeSize / 100)));
  });
  // Collect active extra shape indices (break at first 'off').
  const _svgActiveExtras = [];
  for (let _i = 0; _i < _svgExtraShapes.length; _i++) {
    if (_svgExtraShapes[_i] === 'off') break;
    _svgActiveExtras.push(_i);
  }
  // _svgShOff: offset past shape 1; the text gap is controlled by renderer.tipLabelSpacing.
  const _svgShOff = _svgShML + _svgShSz + (_svgActiveExtras.length > 0 ? _svgShSpacing : 0);
  // Total width of all active extra shapes with inter-shape gaps.
  let _svgExtraTotalOff = 0;
  for (let _i = 0; _i < _svgActiveExtras.length; _i++) {
    const _idx = _svgActiveExtras[_i];
    _svgExtraTotalOff += _svgExtraShSzs[_idx]
      + (_i < _svgActiveExtras.length - 1 ? _svgShSpacing : 0);
  }
  const _svgLblSp = renderer.tipLabelSpacing ?? 3;
  const _svgTxOff = _svgShOff + _svgExtraTotalOff + _svgLblSp;  // total x offset from baseX to text
  const _svgShowLabels = sy >= fs * 0.5 || renderer._hypFocusScreenY !== null;
  const _svgPassesFilter = (filterId, node) =>
    (renderer._passesFilter ? renderer._passesFilter(filterId, node) : true);
  const _svgShowLabelAt = (worldY) =>
    (renderer._showLabelAt ? renderer._showLabelAt(worldY) : true);
  const _svgHasSelection = (renderer._selectedTipIds?.size ?? 0) > 0;
  const _svgIsSelectedTip = (node) => !!renderer._selectedTipIds?.has?.(node.id);
  const _svgIsSelectedClade = (node) => renderer._mrcaNodeId === node.id;
  const _svgTipTypeface = resolveSvgTypeface(renderer, renderer._tipLabelTypefaceKey || null, renderer._tipLabelTypefaceStyle || null);
  const _svgNodeLabelTypeface = resolveSvgTypeface(renderer, renderer._nodeLabelTypefaceKey || null, renderer._nodeLabelTypefaceStyle || null);
  const _svgBranchLabelTypeface = resolveSvgTypeface(renderer, renderer._branchLabelTypefaceKey || null, renderer._branchLabelTypefaceStyle || null);
  const _svgCollapsedCladeTypeface = resolveSvgTypeface(renderer, renderer._collapsedCladeTypefaceKey || null, renderer._collapsedCladeTypefaceStyle || null);
  const _svgTipLabelPartData = renderer._tipLabelPartData;
  const _svgTipLabelSegmentMax = renderer._tipLabelSegmentMax;
  const _svgPdFor = (node) => _svgTipLabelPartData?.get?.(node.id) ?? renderer._tipLabelParts?.(node) ?? { parts: [] };
  const _svgDrawTipLabelParts = (node, baseX, y, fill, typeface) => {
    const pd = _svgPdFor(node);
    if (!pd?.parts?.length) return;
    let x = baseX + _svgTxOff;
    tipLabelParts.push(svgTextEl({
      x: f(x),
      y: f(y),
      text: pd.parts[0],
      baseline: 'central',
      family: typeface.family,
      sizePx: fs,
      style: typeface.fontStyle,
      weight: typeface.weight,
      fill,
    }));
    for (let i = 1; i < pd.parts.length; i++) {
      const mode = pd.modes?.[i - 1] ?? 'append';
      const prevW = mode === 'align'
        ? (_svgTipLabelSegmentMax?.[i - 1] ?? pd.widths?.[i - 1] ?? 0)
        : (pd.widths?.[i - 1] ?? 0);
      x += prevW + _svgLblSp;
      tipLabelParts.push(svgTextEl({
        x: f(x),
        y: f(y),
        text: pd.parts[i],
        baseline: 'central',
        family: typeface.family,
        sizePx: fs,
        style: typeface.fontStyle,
        weight: typeface.weight,
        fill,
      }));
    }
  };

  for (const [, node] of nm) {
    const nx = toSX(node.x), ny = toSY(node.y);

    if (ny > -MARGIN && ny < ttH + MARGIN) {
      if (node.isTip && tr > 0 && !node.isCollapsed) {
        if (_svgPassesFilter(renderer._tipShapesFilterId, node)) {
          const fill = renderer._tipShapeColourForNode ? renderer._tipShapeColourForNode(node) : ((renderer._tipColourBy && renderer._tipColourScale)
            ? (renderer._tipColourForValue(_svgValue(node, renderer._tipColourBy)) ?? renderer.tipShapeColor)
            : renderer.tipShapeColor);
          if (tipHaloSW > 0)
            bgTipParts.push(`<circle cx="${f(nx)}" cy="${f(ny)}" r="${tr}" fill="${esc(tipBgColor)}" stroke="${esc(tipBgColor)}" stroke-width="${tipHaloSW}"/>`);
          fgTipParts.push(`<circle cx="${f(nx)}" cy="${f(ny)}" r="${tr}" fill="${esc(fill)}"/>`);
        }
      } else if (!node.isTip && nr > 0) {
        if (_svgPassesFilter(renderer._nodeShapesFilterId, node)) {
          const fill = renderer._nodeShapeColourForNode ? renderer._nodeShapeColourForNode(node) : ((renderer._nodeColourBy && renderer._nodeColourScale)
            ? (renderer._nodeColourForValue(_svgValue(node, renderer._nodeColourBy)) ?? renderer.nodeShapeColor)
            : renderer.nodeShapeColor);
          if (nodeHaloSW > 0)
            bgNodeParts.push(`<circle cx="${f(nx)}" cy="${f(ny)}" r="${nr}" fill="${esc(nodeBgColor)}" stroke="${esc(nodeBgColor)}" stroke-width="${nodeHaloSW}"/>`);
          fgNodeParts.push(`<circle cx="${f(nx)}" cy="${f(ny)}" r="${nr}" fill="${esc(fill)}"/>`);
        }
      }
      if (node.isTip && !node.isCollapsed) {
        const _tipPassesLabelFilter = _svgPassesFilter(renderer._tipLabelsFilterId, node);
        const _tipLabelVisible = _svgShowLabels && _svgShowLabelAt(node.y);
        const _tipPd = _svgPdFor(node);
        const _hasTipLabel = !!(_tipPd?.parts?.length);
        const baseX  = alignLabelX ?? (nx + outlineR);
        // Connector line (dashed / dots / solid aligned modes only — only when labels are shown).
        if (_tipPassesLabelFilter && _tipLabelVisible && _hasTipLabel && alignLabelX !== null && _align !== 'aligned') {
          const tipEdgeX = nx + outlineR;
          const lineEndX = alignLabelX + (_svgShOff > 0 ? _svgShML : 0);
          if (lineEndX - tipEdgeX >= 8) {
            let dashAttr = '';
            if (_align === 'dashed') dashAttr = ` stroke-dasharray="3 4"`;
            else if (_align === 'dots') dashAttr = ` stroke-dasharray="1 4"`;
            connectorParts.push(`<line x1="${f(tipEdgeX)}" y1="${f(ny)}" x2="${f(lineEndX)}" y2="${f(ny)}" stroke="${esc(renderer.dimLabelColor)}" stroke-width="0.35"${dashAttr}/>`);
          }
        }
        // Shape 1 — rendered independently of label text visibility (mirrors canvas pass 3-shapes).
        if (_svgShape !== 'off' && _svgPassesFilter(renderer._tipShapesFilterId, node)) {
          const shapeX  = baseX + _svgShML;
          const halfSz  = _svgShSz / 2;
          const sFill   = renderer._tipLabelShapeColourForNode ? renderer._tipLabelShapeColourForNode(node) : ((renderer._tipLabelShapeColourBy && renderer._tipLabelShapeColourScale)
            ? (renderer._tipLabelShapeColourForValue(_svgValue(node, renderer._tipLabelShapeColourBy)) ?? renderer._tipLabelShapeColor)
            : renderer._tipLabelShapeColor);
          if (_svgShape === 'circle') {
            shapeParts.push(`<circle cx="${f(shapeX + halfSz)}" cy="${f(ny)}" r="${f(halfSz)}" fill="${esc(sFill)}"/>`);
          } else if (_svgShape === 'block') {
            const bTop = Math.floor(ny - sy / 2);
            const bH   = Math.ceil(ny + sy / 2) - bTop;
            shapeParts.push(`<rect x="${f(shapeX)}" y="${f(bTop)}" width="${f(_svgShSz)}" height="${f(bH)}" fill="${esc(sFill)}"/>`);
          } else {
            shapeParts.push(`<rect x="${f(shapeX)}" y="${f(ny - halfSz)}" width="${f(_svgShSz)}" height="${f(_svgShSz)}" fill="${esc(sFill)}"/>`);
          }
        }
        // Extra shapes 2..N — rendered independently of label text visibility.
        if (_tipPassesLabelFilter) {
          let _xOff = _svgShOff;
          for (let _i = 0; _i < _svgActiveExtras.length; _i++) {
            const _idx  = _svgActiveExtras[_i];
            const _sType = _svgExtraShapes[_idx];
            const _sSz    = _svgExtraShSzs[_idx];
            const _halfSz = _sSz / 2;
            const _xKey   = renderer._tipLabelShapeExtraColourBys[_idx];
            const _xScl   = renderer._tipLabelShapeExtraColourScales[_idx];
            const _xFill  = renderer._tipLabelShapeExtraColourForNode
              ? renderer._tipLabelShapeExtraColourForNode(node, _idx)
              : ((_xKey && _xScl)
                ? (renderer._tipLabelShapeExtraColourForValue(_idx, _svgValue(node, _xKey)) ?? renderer._tipLabelShapeColor)
                : renderer._tipLabelShapeColor);
            const _shapeXX = baseX + _xOff;
            if (_sType === 'circle') {
              shapeParts.push(`<circle cx="${f(_shapeXX + _halfSz)}" cy="${f(ny)}" r="${f(_halfSz)}" fill="${esc(_xFill)}"/>`);
            } else if (_sType === 'block') {
              const bTop = Math.floor(ny - sy / 2);
              const bH   = Math.ceil(ny + sy / 2) - bTop;
              shapeParts.push(`<rect x="${f(_shapeXX)}" y="${f(bTop)}" width="${f(_sSz)}" height="${f(bH)}" fill="${esc(_xFill)}"/>`);
            } else {
              shapeParts.push(`<rect x="${f(_shapeXX)}" y="${f(ny - _halfSz)}" width="${f(_sSz)}" height="${f(_sSz)}" fill="${esc(_xFill)}"/>`);
            }
            _xOff += _sSz + (_i < _svgActiveExtras.length - 1 ? _svgShSpacing : 0);
          }
        }
        // Label text.
        if (_tipPassesLabelFilter && _tipLabelVisible && _hasTipLabel) {
          let labelFill = lc;
          let labelTypeface = _svgTipTypeface;
          if (_svgHasSelection) {
            if (_svgIsSelectedTip(node)) {
              labelFill = renderer.selectedLabelColor;
              labelTypeface = resolveSelectedSvgTypeface(renderer, _svgTipTypeface);
            } else {
              labelFill = renderer.dimLabelColor;
            }
          } else if (renderer._labelColourBy && renderer._labelColourScale) {
            labelFill = renderer._labelColourForNode ? renderer._labelColourForNode(node) : (renderer._labelColourForValue(_svgValue(node, renderer._labelColourBy)) ?? lc);
          }
          _svgDrawTipLabelParts(node, baseX, ny, labelFill, labelTypeface);
        }
      } else if (!node.isTip) {
        if (!_svgPassesFilter(renderer._nodeLabelsFilterId, node)) continue;
        const nodeLabel = renderer._nodeLabelText ? renderer._nodeLabelText(node) : null;
        if (nodeLabel) {
          const nlfs    = renderer.nodeLabelFontSize ?? Math.round(fs * 0.85);
          const nlc     = renderer.nodeLabelColor ?? lc;
          const spacing = renderer.nodeLabelSpacing ?? 4;
          const pos     = renderer.nodeLabelPosition ?? 'right';
          let tx, ty, baseline, anchor;
          if (pos === 'right') {
            tx = nx + nr + spacing;  ty = ny;
            baseline = 'central';   anchor = 'start';
          } else if (pos === 'below-left') {
            tx = nx - nr - spacing;  ty = ny + spacing;
            baseline = 'hanging';   anchor = 'end';
          } else { // 'above-left'
            tx = nx - nr - spacing;  ty = ny - spacing;
            baseline = 'auto';      anchor = 'end';
          }
          nodeLabelParts.push(svgTextEl({
            x: f(tx),
            y: f(ty),
            text: nodeLabel,
            baseline,
            anchor,
            family: _svgNodeLabelTypeface.family,
            sizePx: nlfs,
            style: _svgNodeLabelTypeface.fontStyle,
            weight: _svgNodeLabelTypeface.weight,
            fill: nlc,
          }));
        }
      }
    }
  }

  // ── Branch labels ────────────────────────────────────────────────────
  if (renderer.branchLabelAnnotation && renderer.nodes && renderer.nodeMap) {
    const blfs    = renderer.branchLabelFontSize ?? Math.round(fs * 0.85);
    const blc     = renderer.branchLabelColor ?? lc;
    const spacing = renderer.branchLabelSpacing ?? 4;
    const above   = renderer.branchLabelPosition !== 'below';
    const baseline  = above ? 'auto'    : 'hanging';
    const anchor    = 'middle';
    for (const node of renderer.nodes) {
      if (!node.parentId) continue;
      if (!_svgPassesFilter(renderer._branchLabelsFilterId, node)) continue;
      const parent = renderer.nodeMap.get(node.parentId);
      if (!parent) continue;
      const branchLabel = renderer._branchLabelText ? renderer._branchLabelText(node) : null;
      if (!branchLabel) continue;
      const nx = toSX(node.x);
      const ny = toSY(node.y);
      if (!fullTree && (ny < -MARGIN || ny > ttH_eff + MARGIN)) continue;
      const mx  = (toSX(parent.x) + nx) / 2;
      const ty  = above ? ny - spacing : ny + spacing;
      branchLabelParts.push(svgTextEl({
        x: f(mx),
        y: f(ty),
        text: branchLabel,
        baseline,
        anchor,
        family: _svgBranchLabelTypeface.family,
        sizePx: blfs,
        style: _svgBranchLabelTypeface.fontStyle,
        weight: _svgBranchLabelTypeface.weight,
        fill: blc,
      }));
    }
  }

  // ── Collapsed clade triangles and labels ──────────────────────────────
  const collapsedCladeParts = [];
  const collapsedCladeLineParts = [];   // branch lines to shapes, emitted beneath every shape
  if (renderer.nodes) {
    const ccOpacity  = renderer._collapsedCladeOpacity ?? 0.25;
    const ccLblSp    = renderer.tipLabelSpacing ?? 3;
    const ccFontSize = renderer._collapsedCladeFontSize ?? fs;
    for (const node of renderer.nodes) {
      if (!node.isCollapsed) continue;
      const halfN  = node.collapsedTipCount / 2;
      const apexSX = toSX(node.x);
      const apexSY = toSY(node.y);
      const baseSX = toSX(renderer._collapsedShapeWX(node));
      const tSY    = toSY(node.y - halfN);
      const bSY    = toSY(node.y + halfN);
      // Circle / square shapes: half-size in px (0 for triangles), centred at baseSX.
      const ccHalf = renderer._collapsedShapeHalf(node);
      const ccHalfH = renderer._collapsedShapeHalfHeight(ccHalf);
      if (!fullTree && (Math.max(bSY, apexSY + ccHalfH) < -MARGIN || Math.min(tSY, apexSY - ccHalfH) > ttH_eff + MARGIN)) continue;

      const colour = node.collapsedColour ?? renderer.tipShapeColor;
      const ccStrokeW = renderer._collapsedCladeStrokeWidth ?? 1;
      const ccStrokeOp = renderer._collapsedCladeStrokeOpacity ?? 1;
      const ccPaint = `fill="${esc(colour)}" fill-opacity="${ccOpacity}" stroke="${esc(colour)}" stroke-width="${ccStrokeW}" stroke-opacity="${ccStrokeOp}"`;
      // Background halo: a bg-coloured band behind the shape's outline.
      const ccHalo = renderer._collapsedCladeHaloSize ?? renderer.tipHaloSize ?? 0;
      const ccHaloCol = renderer._collapsedCladeBgColor || tipBgColor;
      const ccHaloPaint = ccHalo > 0
        ? `fill="${esc(ccHaloCol)}" stroke="${esc(ccHaloCol)}" stroke-width="${ccHalo * 2}" stroke-linejoin="round"`
        : null;
      if (ccHalf > 0) {
        // Branch-style line from the clade's root node to the shape.
        if (baseSX - ccHalf > apexSX) {
          collapsedCladeLineParts.push(`<line x1="${f(apexSX)}" y1="${f(apexSY)}" x2="${f(baseSX - ccHalf)}" y2="${f(apexSY)}" stroke="${esc(bc)}" stroke-width="${bw}"/>`);
        }
        const ccShapeEl = (paint) => {
          if (renderer._collapsedCladeShape === 'circle') {
            return `<circle cx="${f(baseSX)}" cy="${f(apexSY)}" r="${f(ccHalf)}" ${paint}/>`;
          }
          if (renderer._collapsedCladeShape === 'equilateral') {
            // Equilateral triangle, apex to the left.
            const hh = renderer._collapsedShapeHalfHeight(ccHalf);
            return `<polygon points="${f(baseSX - ccHalf)},${f(apexSY)} ${f(baseSX + ccHalf)},${f(apexSY - hh)} ${f(baseSX + ccHalf)},${f(apexSY + hh)}" ${paint}/>`;
          }
          return `<rect x="${f(baseSX - ccHalf)}" y="${f(apexSY - ccHalf)}" width="${f(ccHalf * 2)}" height="${f(ccHalf * 2)}" ${paint}/>`;
        };
        // Opaque backing in the canvas background (with the halo as its stroke) so
        // branches underneath do not show through the translucent fill.
        collapsedCladeParts.push(ccShapeEl(ccHalo > 0
          ? `fill="${esc(bg)}" stroke="${esc(ccHaloCol)}" stroke-width="${ccHalo * 2}" stroke-linejoin="round"`
          : `fill="${esc(bg)}" stroke="none"`));
        collapsedCladeParts.push(ccShapeEl(ccPaint));
      } else {
        const pts = `${f(apexSX)},${f(apexSY)} ${f(baseSX)},${f(tSY)} ${f(baseSX)},${f(bSY)}`;
        if (ccHaloPaint) collapsedCladeParts.push(`<polygon points="${pts}" ${ccHaloPaint}/>`);
        collapsedCladeParts.push(`<polygon points="${pts}" ${ccPaint}/>`);
      }

      // Labels — skip if the shape is too small to show text.
      const pixH = Math.max(node.collapsedTipCount * sy, ccHalfH * 2);
      if (pixH < ccFontSize) continue;
      const _nodeName = node.annotations?.['Name'];
      const _hasName  = _nodeName?.trim();
      const _selClade = _svgIsSelectedClade(node);
      const _dimClade = _svgHasSelection && !_selClade;
      const bX = alignLabelX ?? (baseSX + ccHalf + ccLblSp);
      const labelTX = bX + _svgTxOff;

      if (renderer._collapsedShowsTipLabels(node)) {
        // Full-height: render individual tip names.
        const N      = node.collapsedRealTips;
        const topWY  = node.y - (N - 1) / 2;
        for (let i = 0; i < node.collapsedTipNames.length; i++) {
          const tip = node.collapsedTipNames[i];
          if (!tip.name) continue;
          const tipWY = topWY + i;
          const tipSY = toSY(tipWY);
          if (!fullTree && (tipSY < -MARGIN || tipSY > ttH_eff + MARGIN)) continue;
          // Connector line (same dash style as regular tips)
          if (alignLabelX !== null && _align !== 'aligned') {
            const lineEndX = alignLabelX + (_svgShOff > 0 ? _svgShML : 0) - 2;
            if (lineEndX - (baseSX + ccHalf) >= 8) {
              let dashAttr = '';
              if (_align === 'dashed') dashAttr = ` stroke-dasharray="3 4"`;
              else if (_align === 'dots')   dashAttr = ` stroke-dasharray="1 4"`;
              connectorParts.push(`<line x1="${f(baseSX)}" y1="${f(tipSY)}" x2="${f(lineEndX)}" y2="${f(tipSY)}" stroke="${esc(renderer.dimLabelColor)}" stroke-width="0.35"${dashAttr}/>`);
            }
          }
          let tipFill = lc;
          let tipTypeface = _svgTipTypeface;
          if (_dimClade) {
            tipFill = renderer.dimLabelColor;
          } else if (_selClade) {
            tipFill = renderer.selectedLabelColor;
            tipTypeface = resolveSelectedSvgTypeface(renderer, _svgTipTypeface);
          } else if (renderer._labelColourBy && renderer._labelColourScale) {
            tipFill = renderer._labelColourForNode ? renderer._labelColourForNode(tip) : (renderer._labelColourForValue(_svgValue(tip, renderer._labelColourBy)) ?? lc);
          }
          collapsedLabelParts.push(svgTextEl({
            x: f(labelTX),
            y: f(tipSY),
            text: tip.name,
            baseline: 'central',
            family: tipTypeface.family,
            sizePx: fs,
            style: tipTypeface.fontStyle,
            weight: tipTypeface.weight,
            fill: tipFill,
          }));
        }
      } else {
        // Name or count label.
        const label  = _hasName ? _nodeName.trim() : `${node.collapsedRealTips} tips`;
        const labelY = Math.max(node.y - halfN, Math.min(node.y + halfN, node.y));
        const labelSY = toSY(labelY);
        // Connector line for the single clade label.
        if (alignLabelX !== null && _align !== 'aligned') {
          const lineEndX = alignLabelX + (_svgShOff > 0 ? _svgShML : 0) - ccLblSp;
          if (lineEndX - (baseSX + ccHalf) >= 8) {
            let dashAttr = '';
            if (_align === 'dashed') dashAttr = ` stroke-dasharray="3 4"`;
            else if (_align === 'dots')   dashAttr = ` stroke-dasharray="1 4"`;
            connectorParts.push(`<line x1="${f(baseSX + ccHalf)}" y1="${f(labelSY)}" x2="${f(lineEndX)}" y2="${f(labelSY)}" stroke="${esc(renderer.dimLabelColor)}" stroke-width="0.35"${dashAttr}/>`);
          }
        }
        let cladeFill = lc;
        let cladeTypeface = _svgCollapsedCladeTypeface;
        if (_dimClade) {
          cladeFill = renderer.dimLabelColor;
        } else if (_selClade) {
          cladeFill = renderer.selectedLabelColor;
          cladeTypeface = resolveSelectedSvgTypeface(renderer, _svgCollapsedCladeTypeface);
        }
        collapsedLabelParts.push(svgTextEl({
          x: f(labelTX),
          y: f(labelSY),
          text: label,
          baseline: 'central',
          family: cladeTypeface.family,
          sizePx: ccFontSize,
          style: cladeTypeface.fontStyle,
          weight: cladeTypeface.weight,
          fill: cladeFill,
        }));
      }
    }
  }

  // ── Axis (vector) ────────────────────────────────────────────────────
  const axisParts = [];
  if (axVisible && axisRenderer._visible && axisRenderer._scaleX && axisRenderer._maxX !== 0) {
    const ar        = axisRenderer;
    const axisW = ar._W ?? ttW;
    const plotLeft  = ar._spacingLeft ?? 0;
    const plotRight = axisW - (ar._spacingRight ?? 0);
    const AX        = llW;   // SVG x-offset for the axis canvas origin
    const AY        = ttH_eff;      // SVG y-offset for the axis canvas origin
    const Y_BASE    = ar._spacingTop ?? 3;
    const MAJOR_H   = 9;
    const MINOR_H   = 5;
    const axC       = ar._axisColor;
    const AXIS_LINE_COLOR = axC || '#ffffff';
    const TEXT_COLOR = axC || '#f2f1e6';
    const TICK_OPACITY = 0.55;
    const MINOR_TICK_OPACITY = 0.30;
    const TEXT_OPACITY = 1.0;
    const TEXT_DIM_OPACITY = 0.50;
    const lw        = ar._axisLineWidth ?? 1;
    const afs       = ar._fontSize;
    const afsMinor  = Math.max(6, afs - 2);
    const axisTypeface = resolveSvgTypeface(ar, ar._typefaceKey || null, ar._typefaceStyle || null);
    // Approximate label width for overlap guard.
    const approxW   = (label, fsize) => label.length * fsize * 0.57;

    const { leftVal, rightVal } = ar._valueDomain();
    const minVal = Math.min(leftVal, rightVal);
    const maxVal = Math.max(leftVal, rightVal);
    const targetMajor = Math.max(2, Math.round((plotRight - plotLeft) / 90));

    let majorTicks, minorTicks;
    if (ar._dateMode) {
      const majI = ar._majorInterval, minI = ar._minorInterval;
      majorTicks = majI === 'auto'
        ? TreeCalibration.niceCalendarTicks(minVal, maxVal, targetMajor)
        : TreeCalibration.calendarTicksForInterval(minVal, maxVal, majI);
      if (minI === 'off') {
        minorTicks = [];
      } else {
        const ms = new Set(majorTicks.map(t => t.toFixed(8)));
        let all;
        if (minI === 'auto') {
          const derivedInt = TreeCalibration.derivedMinorInterval(majorTicks);
          all = derivedInt
            ? TreeCalibration.calendarTicksForInterval(minVal, maxVal, derivedInt)
            : [];
        } else {
          all = TreeCalibration.calendarTicksForInterval(minVal, maxVal, minI);
        }
        minorTicks = all.filter(t => !ms.has(t.toFixed(8)));
      }
    } else {
      majorTicks = Axis.niceTicks(leftVal, rightVal, targetMajor);
      const minorAll = majorTicks.length > 1
        ? Axis.niceTicks(leftVal, rightVal, targetMajor * 5) : [];
      const ms = new Set(majorTicks.map(t => t.toPrecision(10)));
      minorTicks = minorAll.filter(t => !ms.has(t.toPrecision(10)));
    }

    // Baseline
    axisParts.push(`<line x1="${f(plotLeft + AX)}" y1="${f(AY + Y_BASE + 0.5)}" x2="${f(plotRight + AX)}" y2="${f(AY + Y_BASE + 0.5)}" stroke="${AXIS_LINE_COLOR}" stroke-opacity="${TICK_OPACITY}" stroke-width="${f(lw)}"/>`);

    const minorLabelFmt  = ar._dateMode ? ar._minorLabelFormat : 'off';
    const showMinorLabel = minorLabelFmt !== 'off';
    const majorLabelFmt  = ar._dateMode ? ar._majorLabelFormat : 'auto';
    const showMajorLabel = majorLabelFmt !== 'off';
    const _majorStep = majorTicks.length >= 2 ? Math.abs(majorTicks[1] - majorTicks[0]) : 0;
    const effMajorFmt = majorLabelFmt === 'auto' ? 'partial' : majorLabelFmt;
    const effMajorInterval = (ar._dateMode && ar._majorInterval === 'auto')
      ? TreeCalibration.inferMajorInterval(majorTicks)
      : ar._majorInterval;
    const majorLabelZones = [];
    if (showMinorLabel && showMajorLabel) {
      for (const val of majorTicks) {
        const sx = ar._valToScreenX(val) + AX;
        if (sx < plotLeft + AX - 1 || sx > plotRight + AX + 1) continue;
        const label = ar._dateMode
          ? ar._calibration?.decYearToString(val, effMajorFmt, ar._dateFormat, effMajorInterval)
          : Axis.formatValue(val, _majorStep);
        if (!label) continue;
        const tw = approxW(label, afs);
        majorLabelZones.push([sx - tw / 2 - 4, sx + tw / 2 + 4]);
      }
    }

    let minorLabelRight  = -Infinity;
    // Infer effective minor interval from tick spacing when 'auto'.
    const effMinorInterval = (ar._dateMode && ar._minorInterval === 'auto')
      ? TreeCalibration.inferMajorInterval(minorTicks)
      : ar._minorInterval;

    for (const val of minorTicks) {
      const sx = ar._valToScreenX(val) + AX;
      if (sx < plotLeft + AX - 1 || sx > plotRight + AX + 1) continue;
      const sxA = sx + 0.5;
      axisParts.push(`<line x1="${f(sxA)}" y1="${f(AY + Y_BASE + 1)}" x2="${f(sxA)}" y2="${f(AY + Y_BASE + 1 + MINOR_H)}" stroke="${AXIS_LINE_COLOR}" stroke-opacity="${MINOR_TICK_OPACITY}" stroke-width="${f(lw)}"/>`);
      if (showMinorLabel) {
        const label = ar._calibration.decYearToString(val, minorLabelFmt, ar._dateFormat, effMinorInterval);
        const tw    = approxW(label, afsMinor);
        const lx2   = Math.max(plotLeft + AX + tw / 2 + 1, Math.min(plotRight + AX - tw / 2 - 1, sx));
        if (lx2 - tw / 2 > minorLabelRight + 2 && !overlapsZones(lx2 - tw / 2, lx2 + tw / 2, majorLabelZones)) {
          axisParts.push(svgTextEl({
            x: f(lx2),
            y: f(AY + Y_BASE + 1 + MINOR_H + 2),
            text: label,
            baseline: 'hanging',
            anchor: 'middle',
            family: axisTypeface.family,
            sizePx: afsMinor,
            style: axisTypeface.fontStyle,
            weight: axisTypeface.weight,
            fill: TEXT_COLOR,
            fillOpacity: TEXT_DIM_OPACITY,
          }));
          minorLabelRight = lx2 + tw / 2;
        }
      }
    }

    let majorLabelRight  = -Infinity;

    for (const val of majorTicks) {
      const sx = ar._valToScreenX(val) + AX;
      if (sx < plotLeft + AX - 1 || sx > plotRight + AX + 1) continue;
      const sxA = sx + 0.5;
      axisParts.push(`<line x1="${f(sxA)}" y1="${f(AY + Y_BASE + 1)}" x2="${f(sxA)}" y2="${f(AY + Y_BASE + 1 + MAJOR_H)}" stroke="${AXIS_LINE_COLOR}" stroke-opacity="${TICK_OPACITY}" stroke-width="${f(lw)}"/>`);
      if (showMajorLabel) {
        let label;
        if (ar._dateMode) {
          label = ar._calibration.decYearToString(val, effMajorFmt, ar._dateFormat, effMajorInterval);
        } else {
          label = Axis.formatValue(val, _majorStep);
        }
        const tw  = approxW(label, afs);
        const lx2 = sx;
        if (lx2 - tw / 2 > majorLabelRight + 2) {
          axisParts.push(svgTextEl({
            x: f(lx2),
            y: f(AY + Y_BASE + 1 + MAJOR_H + 2),
            text: label,
            baseline: 'hanging',
            anchor: 'middle',
            family: axisTypeface.family,
            sizePx: afs,
            style: axisTypeface.fontStyle,
            weight: axisTypeface.weight,
            fill: TEXT_COLOR,
            fillOpacity: TEXT_OPACITY,
          }));
          majorLabelRight = lx2 + tw / 2;
        }
      }
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     version="1.1" baseProfile="full"
     width="${totalW}" height="${totalH_eff}" viewBox="0 0 ${totalW} ${totalH_eff}">
  <defs>
    ${defs.join('\n    ')}
  </defs>
  <g id="Layer-Background">
    ${bgParts.join('\n    ')}
  </g>
  <g id="Layer-Legends">
    ${legendParts.join('\n    ')}
  </g>
  <g id="Layer-Tree">
    <g id="Tree-CladeHighlights">
      ${cladeHighlightParts.join('\n      ')}
    </g>
    <g id="Tree-NodeBars">
      ${nodeBarParts.join('\n      ')}
    </g>
    <g id="Tree-Branches"${branchGroupStroke ? ` stroke="${branchGroupStroke}"` : ''} stroke-width="${bw}" fill="none" stroke-linecap="round">
      ${branchParts.join('\n      ')}
    </g>
    <g id="Tree-BranchShapes">
      ${branchShapeParts.join('\n      ')}
    </g>
    <g id="Tree-CollapsedClades">
      ${collapsedCladeLineParts.join('\n      ')}
      ${collapsedCladeParts.join('\n      ')}
    </g>
    <g id="Tree-NodeBg">
      ${bgNodeParts.join('\n      ')}
    </g>
    <g id="Tree-TipBg">
      ${bgTipParts.join('\n      ')}
    </g>
    <g id="Tree-NodeFg">
      ${fgNodeParts.join('\n      ')}
    </g>
    <g id="Tree-TipFg">
      ${fgTipParts.join('\n      ')}
    </g>
    <g id="Tree-Connectors">
      ${connectorParts.join('\n      ')}
    </g>
    <g id="Tree-Shapes">
      ${shapeParts.join('\n      ')}
    </g>
    <g id="Tree-Labels">
      <g id="Labels-Tips">
        ${tipLabelParts.join('\n        ')}
      </g>
      <g id="Labels-Nodes">
        ${nodeLabelParts.join('\n        ')}
      </g>
      <g id="Labels-Branches">
        ${branchLabelParts.join('\n        ')}
      </g>
      <g id="Labels-CollapsedClades">
        ${collapsedLabelParts.join('\n        ')}
      </g>
    </g>
  </g>
  <g id="Layer-Axis">
    ${axisParts.join('\n    ')}
  </g>
</svg>`;
}
