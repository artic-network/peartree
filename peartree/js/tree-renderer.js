// ─────────────────────────────────────────────────────────────────────────────
// Canvas renderer
// ─────────────────────────────────────────────────────────────────────────────

import { computeLayoutFromGraph } from './tree-utils.js';
import { dateToDecimalYear, isNumericType, TreeCalibration } from '@artic-network/pearcore/tree-graph.js';
import { getSequentialPalette, getCategoricalPalette, lerpSequential,
         DEFAULT_CATEGORICAL_PALETTE, DEFAULT_SEQUENTIAL_PALETTE,
         MISSING_DATA_COLOUR, buildMutationColourScale, mutationPartLabel } from '@artic-network/pearcore/palettes.js';
import { formatNumericAnnotationValue } from '@artic-network/pearcore/utils.js';
import { isDiscreteAnnotationType, isContinuousAnnotationType, getEffectiveAnnotationType } from '@artic-network/pearcore/annotation-utils.js';
import { buildFont, TYPEFACES } from '@artic-network/pearcore/typefaces.js';

/**
 * The Branch Shape setting can be 'mutation-rectangle' / 'mutation-ellipse':
 * a UI mode that ties the shape count and colour to a mutation annotation.
 * The renderer only needs the underlying shape.
 */
/**
 * A Set that reports every change.  The tip selection is held in one so that
 * anything derived from it can tell when it has gone stale.
 */
class _TrackedSet extends Set {
  constructor(values, onChange) {
    super();
    if (values) for (const v of values) super.add(v);
    this._onChange = onChange;
  }
  add(v)    { this._onChange?.(); return super.add(v); }
  delete(v) { this._onChange?.(); return super.delete(v); }
  clear()   { this._onChange?.(); super.clear(); }
}

const _NO_IDS = new Set();

function _baseBranchShape(shape) {
  return typeof shape === 'string' ? shape.replace(/^mutation-/, '') : shape;
}
import { CircleShapeRenderer }  from './shape-renderer.js';
import { AnnotationLabelRenderer } from './label-renderer.js';
import {
  traceRoundedRectPath,
  traceCladeTopPath,
  traceCladeBottomPath,
  traceCladeRightPath,
} from './clade-highlight-geometry.js';
import { buildNodeBarPrimitives } from './node-bars-geometry.js';
import { buildBranchPrimitives } from './branch-geometry.js';

// Sentinel annotation keys for calendar-date synthetic node/tip labels.
// peartree.js imports these to populate the label dropdowns.
export const CAL_DATE_KEY          = '__cal_date__';
export const CAL_DATE_HPD_KEY      = '__cal_date_hpd__';
export const CAL_DATE_HPD_ONLY_KEY = '__cal_date_hpd_only__';

// ─────────────────────────────────────────────────────────────────────────────
// Filter evaluation helpers (used by TreeRenderer._passesFilter)
// ─────────────────────────────────────────────────────────────────────────────

function _isRootNode(node) {
  if (!node) return false;
  return node.parent == null && node.parentId == null;
}

function _evalFilterCondition(cond, annotations, node = null) {
  if (cond.field === '__node__') {
    const isTip = !!node?.isTip;
    const isRoot = _isRootNode(node);
    if (cond.operator === 'is root') return isRoot;
    if (cond.operator === 'is not root') return !isRoot;
    if (cond.operator === 'is tip') return isTip;
    if (cond.operator === 'is internal') return !isTip;
    return true;
  }

  const raw = annotations?.[cond.field];
  const op  = cond.operator;
  const DATE_OPS = ['before','after','on or before','on or after','in year','not in year','month is','month is not'];
  const isDateOp = DATE_OPS.includes(op) || ((op === '=' || op === '!=') && _looksLikeDateField(cond, annotations));
  if (raw === undefined || raw === null) {
    return op === '!=' || op === 'not in' || op === 'not contains' ||
           op === 'not starts with' || op === 'not ends with' || op === 'not regex' ||
           op === 'not in year' || op === 'month is not';
  }
  if (op === '>=' || op === '<=' || op === '>' || op === '<') {
    const v = parseFloat(raw), t = parseFloat(cond.value);
    if (!isFinite(v) || !isFinite(t)) return false;
    if (op === '>=') return v >= t;
    if (op === '<=') return v <= t;
    if (op === '>')  return v >  t;
    if (op === '<')  return v <  t;
  }
  if (op === 'in' || op === 'not in') {
    const hit = (cond.values ?? []).some(v => String(v) === String(raw));
    return op === 'in' ? hit : !hit;
  }
  // Date operators
  if (DATE_OPS.includes(op)) {
    const rawDec = dateToDecimalYear(String(raw));
    if (!isFinite(rawDec)) return op === 'not in year' || op === 'month is not';
    if (op === 'in year' || op === 'not in year') {
      const hit = isFinite(parseInt(cond.value)) && Math.floor(rawDec) === parseInt(cond.value);
      return op === 'in year' ? hit : !hit;
    }
    if (op === 'month is' || op === 'month is not') {
      const { month } = TreeCalibration.decYearToDate(rawDec);
      const hit = month === parseInt(cond.value);
      return op === 'month is' ? hit : !hit;
    }
    const valDec = dateToDecimalYear(String(cond.value ?? ''));
    if (!isFinite(valDec)) return false;
    const EPS = 1 / (365 * 48);
    if (op === 'before')       return rawDec < valDec - EPS;
    if (op === 'after')        return rawDec > valDec + EPS;
    if (op === 'on or before') return rawDec <= valDec + EPS;
    if (op === 'on or after')  return rawDec >= valDec - EPS;
  }
  if (op === '=')      return String(raw) === String(cond.value);
  if (op === '!=')     return String(raw) !== String(cond.value);
  // String operators
  const cs   = cond.caseSensitive === true;
  const sRaw = cs ? String(raw) : String(raw).toLowerCase();
  const sVal = cs ? String(cond.value ?? '') : String(cond.value ?? '').toLowerCase();
  if (op === 'contains')         return sRaw.includes(sVal);
  if (op === 'not contains')     return !sRaw.includes(sVal);
  if (op === 'starts with')      return sRaw.startsWith(sVal);
  if (op === 'not starts with')  return !sRaw.startsWith(sVal);
  if (op === 'ends with')        return sRaw.endsWith(sVal);
  if (op === 'not ends with')    return !sRaw.endsWith(sVal);
  if (op === 'regex') {
    try { return new RegExp(String(cond.value ?? ''), cs ? '' : 'i').test(String(raw)); } catch { return false; }
  }
  if (op === 'not regex') {
    try { return !new RegExp(String(cond.value ?? ''), cs ? '' : 'i').test(String(raw)); } catch { return true; }
  }
  return true;
}

function _looksLikeDateField(cond, annotations) {
  // Cheap heuristic: used only for = / != when stored operator came from a date field.
  return false;
}

function _evalFilterGroup(group, annotations, node = null) {
  const isAnd = group.logic !== 'OR';
  for (const item of group.items) {
    const result = item.logic !== undefined
      ? _evalFilterGroup(item, annotations, node)
      : _evalFilterCondition(item, annotations, node);
    if (isAnd && !result) return false;
    if (!isAnd && result) return true;
  }
  return isAnd ? true : false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canvas renderer
// ─────────────────────────────────────────────────────────────────────────────

export class TreeRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} settings  Complete settings object — see setSettings() for all recognised keys.
   *                           peartree.js is responsible for supplying every key; the renderer
   *                           has no built-in defaults of its own.
   */
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = window.devicePixelRatio || 1;

    // layout data
    this.nodes = null;
    this.nodeMap = null;
    this.maxX = 1;
    this.maxY = 1;

    // labelRightPad is measured after font is known
    this.labelRightPad   = 200;
    this._labelCacheKey  = null;  // invalidated when data or font/radius settings change
    this._maxLabelWidth  = 0;     // cached result of the measureText scan

    // Sub-renderers for tip/node circles and node/branch labels.
    // These are updated in setSettings() and in colour-by setters.
    this._tipCircleRenderer   = new CircleShapeRenderer();
    this._nodeCircleRenderer  = new CircleShapeRenderer();
    this._nodeLabelRenderer   = new AnnotationLabelRenderer();
    this._branchLabelRenderer = new AnnotationLabelRenderer();

    // Apply all rendering settings supplied by the caller (no built-in defaults).
    this.setSettings(settings, /*redraw*/ false);

    // X scale: always fills the viewport width – recomputed on resize / font change.
    this.scaleX = 1;
    this.offsetX = this.treePaddingLeft;      // animated x origin (normally = treePaddingLeft)
    this._targetOffsetX = this.treePaddingLeft;

    // Y scale: user-adjustable vertical zoom.
    //   minScaleY = fit-to-window (never allowed to go below this).
    //   offsetY   = screen-y for world-y = 0  (the scrolling state).
    this.scaleY = 1;
    this.minScaleY = 1;
    this.offsetY = 0;

    // interaction state
    this._dragging        = false;
    this._spaceDown       = false;
    this._lastY           = 0;
    this._dragStartOffsetY = 0;
    this._snapTimer       = null;
    // drag-select state
    this._dragSel         = null;    // {x0,y0,x1,y1,additive} or null while active
    this._dragSelActive   = false;   // true once pointer has moved > threshold
    this._dragSelStartX   = null;
    this._dragSelStartY   = null;
    this._suppressNextClick = false;
    this._hoveredNodeId   = null;
    this._hoveredShapeIdx = null;    // index of hovered label shape (0=main, 1-8=extras) or null
    this._hoveredBranchShapeValue = null;
    this._hoveredBranchShapeKey = null;
    this._hoveredBranchShapeSetIndex = null;
    this._hoveredBranchShapeSetIndex = null;
    this._hoveredBranchShapeSetIndex = null;
    this._branchShapeHitRegions = [];
    this._selectedTipIds  = new Set();
    this._mrcaNodeId      = null;
    this._fitLabelsMode   = false;
    this._labelsWereVisible = null;  // tracks label visibility for horizontal-scale recalc
    this._shiftHeld       = false;   // true while Shift key is held
    this._mutationFocus = null;       // { key, labels:Set } — see toggleMutationFocus()
    this._onMutationFocusChange = null;
    this._altHeld         = false;   // true while Alt/Option key is held (tooltip trigger)
    this._hypFocusScreenY = null;    // screen-Y focus for hyperbolic-stretch mode (persistent)
    this._hypStrength     = 0;       // 0..1 blend factor (animated)
    this._hypTarget       = 0;       // animation target: 0 = off, 1 = full
    this._hypMagMult      = 10;      // flat-zone half-width in rows (0 = pure hyperbolic)
    this._onStatsChange   = null;  // callback(stats|null) fired when selection/data changes
    this._onHoverChange   = null;  // callback(id|null) fired when hovered node changes
    this.onHypActivate    = null;  // callback() fired when hyperbolic lens first becomes active
    this.onHypDeactivate  = null;  // callback() fired when hyperbolic lens is dismissed
    this.onLabelsHiddenByZoom = null;  // callback(hidden:boolean) fired when labels hide/show due to zoom

    this._mode             = 'nodes';  // 'nodes' | 'branches'
    this._branchHoverNode  = null;     // node whose horizontal branch is hovered
    this._branchHoverX     = null;     // world-x of hover point
    this._branchSelectNode = null;     // fixed branch-selection node
    this._branchSelectX    = null;     // fixed branch-selection world-x

    // Subtree navigation
    this.graph            = null;   // PhyloGraph reference (set by peartree.js after load)
    this._viewSubtreeRootId = null; // null = showing full tree; otherwise origId of subtree root
    this._navStack    = [];     // [{subtreeRootId, scaleY, offsetY, selectedTipIds, mrcaNodeId}, …] – back history
    this._fwdStack    = [];     // forward history
    this.hiddenNodeIds         = new Set(); // kept in sync with graph.hiddenNodeIds by peartree.js
    this._onNavChange          = null;   // callback(canBack, canFwd)
    this._onBranchSelectChange = null;   // callback(hasSelection)
    this._onNodeSelectChange   = null;   // callback(hasSelection)
    this._onViewChange         = null;   // callback(scaleX, offsetX, treePaddingLeft, treePaddingRight, labelRightPad, bgColor, fontSize, dpr)
    this._axisDecorationOverflowProvider = null; // callback(view)->{left,right,top,bottom}
    this._axisDecorationDebugProvider = null; // callback()->axis debug stats
    this._axisDecorationDebugStats = null;
    this._onLayoutChange       = null;   // callback(maxX, viewSubtreeRootId) – fired on navigate into/out of subtree
    this._globalHeightMap      = new Map(); // id → (fullMaxX - node.x) from most recent full-tree layout
    this._rttResidualsMap      = null;       // id → residual (from regression or mean) — set by peartree.js
    this._rttZScoresMap        = null;       // id → raw z-score
    this._rttOutliersMap       = null;       // id → outlier z-score (0 if |z|<=2)
    this._lastViewHash         = '';

    // animation targets (lerp toward these each frame)
    this._targetOffsetY = 0;
    this._targetScaleY  = 1;
    this._targetScaleX  = 1;   // animated horizontal scale
    this._animating     = false;

    // Axis range override: world-X coords of axis range endpoints (null = no override).
    // Set by setAxisRangeOverride() when the user specifies an explicit axis range.
    this._axisWorldLeft  = null;
    this._axisWorldRight = null;
    this._axisScaleFactor = 1;
    this._reorderFromY          = null;   // Map<id, oldY> during reorder animation
    this._reorderToY            = null;   // Map<id, newY>
    this._reorderFromCollapsedN = null;   // Map<id, oldCollapsedTipCount>
    this._reorderToCollapsedN   = null;   // Map<id, newCollapsedTipCount>
    this._reorderFromScaleY     = null;   // viewport scaleY at animation start (fitViewport mode)
    this._reorderToScaleY       = null;   // viewport scaleY target
    this._reorderFromOffsetY    = null;   // viewport offsetY at animation start
    this._reorderToOffsetY      = null;   // viewport offsetY target
    this._reorderAlpha          = 1;      // 0→1; 1 = not animating

    // Intro animation (played once per tree load)
    this._introPhase          = null;   // null | 1 | 2
    this._introAlpha          = 0;      // 0→1 within current phase
    this._introStyle          = null;   // style name active during current animation
    this._introAnimationStyle = 'y-then-x';  // configured style (from settings)
    this._disableAnimations   = false;
    this._animationTipThreshold = 5000;
    this._introFinalX         = null;   // Map<id, finalX>
    this._introFinalY         = null;   // Map<id, finalY>
    this._introRootY          = 0;

    // Root-shift animation (when effective visual root moves deeper/shallower after hide/show)
    this._rootShiftAlpha  = 1;    // 0→1; 1 = not animating
    this._rootShiftFromX  = 0;    // starting offsetX
    this._rootShiftToX    = 0;    // target offsetX (treePaddingLeft)

    // Cross-fade animation (used on midpoint-root and similar wholesale tree changes)
    this._crossfadeSnapshot = null;   // OffscreenCanvas capturing old frame

    // Annotation colouring
    this._annotationSchema          = null;   // Map<name, AnnotationDef> from buildAnnotationSchema
    this._annotationPaletteOverrides = new Map(); // annotKey → paletteName string
    this._annotationPaletteReverses = new Map(); // annotKey → boolean
    this._annotationScaleModes        = new Map(); // annotKey → 'symmetric-zero'|'zero-positive'|'zero-one'|''
    this._tipColourBy      = null;   // annotation key or null
    this._tipColourScale   = null;   // Map<value, CSS colour> | null
    this._nodeColourBy     = null;   // annotation key for internal nodes, or null
    this._nodeColourScale  = null;   // Map<value, CSS colour> | null
    this._branchColourBy   = null;   // annotation key for branch colouring, or null
    this._branchColourScale = null;  // Map<value, CSS colour> | null
    this._labelColourBy    = null;   // annotation key for tip labels, or null
    this._labelColourScale = null;   // Map<value, CSS colour> | null
    this._nodeLabelColourBy    = null;   // annotation key for node label colouring, or null
    this._nodeLabelColourScale = null;   // Map<value, CSS colour> | null
    this._branchLabelColourBy    = null;   // annotation key for branch label colouring, or null
    this._branchLabelColourScale = null;   // Map<value, CSS colour> | null
    this._tipLabelShapeColourBy    = null;   // annotation key for tip-label shapes, or null
    this._tipLabelShapeColourScale = null;   // Map<value, CSS colour> | null
    this._tipLabelShape            = 'off';  // 'off' | 'square' | 'circle' | 'block'
    this._tipLabelShapeColor       = '#aaaaaa';
    this._tipLabelShapeSize        = 50;     // 1–100: % of scaleY (square/circle) or absolute px width (block)
    this._tipLabelShapeMarginLeft  = 2;      // px gap before shape
    this._tipLabelShapeSpacing     = 3;      // px gap between consecutive shapes
    // Extra tip-label shapes 2–10 (share shape 1's colour/size; progressive disclosure)
    this._tipLabelShapesExtra         = Array(9).fill('off');  // shape type per extra slot
    this._tipLabelShapeExtraColourBys = Array(9).fill(null);   // annotation key per extra slot
    this._tipLabelShapeExtraColourScales = Array(9).fill(null); // colour scale per extra slot
    // Branch shapes (shape 1 + extra shape sets 2-4)
    this._branchShape            = 'off';   // 'off' | 'rectangle' | 'ellipse'
    this._branchShapeHeightPct   = 50;      // % of tip spacing (scaleY)
    this._branchShapeWidth       = 1;       // width as a multiple of shape height
    this._branchShapeAlign       = 'center'; // 'center' | 'left' | 'right'
    this._branchShapeSpacing     = 3;       // px between shapes and at edges
    this._branchShapeColor       = '#aaaaaa';
    this._branchShapeColourBy    = null;
    this._branchShapeColourScale = null;
    this._branchShapeCountBy     = null;    // integer annotation key controlling count (0-99)
    this._branchShapeHalo        = 0;       // px
    this._branchShapeHaloColor   = '#02292e';
    this._branchShapesExtra            = Array(3).fill('off');
    this._branchShapesExtraColors      = Array(3).fill('#aaaaaa');
    this._branchShapesExtraColourBys   = Array(3).fill(null);
    this._branchShapesExtraColourScales= Array(3).fill(null);
    this._branchShapesExtraCountBys    = Array(3).fill(null);
    this._crossfadeAlpha    = 0;      // 1→0; 0 = not animating

    // Legend (drawing delegated to LegendRenderer; registered via setLegendRenderer)
    this._legendRenderer = null;

    // Clade highlights: Map<nodeId, { colour }>.  Per-highlight colour
    // overrides the shared cladeHighlightColour style property.
    this._cladeHighlights = new Map();

    this._rafId = null;
    this._dirty = true;

    // Shared decoration overhang measured during layout passes.
    // left/right are shared by tree + axis; top/bottom are tree-canvas only.
    this._decorationOverhang = { left: 0, right: 0, top: 0, bottom: 0 };

    // Extra pixel paddings requested by decoration overhang measurement.
    this._layoutDecorationPad = { left: 0, right: 0, top: 0, bottom: 0 };
    this._layoutSolverEnabled = true;
    this._layoutSolverMaxIter = 8;
    this._layoutSolverDebug = false;
    this._layoutSolvedScaleY = null;
    this._layoutSolverLastLogKey = '';

    this._setupEvents();
    this._loop();
  }

  /**
   * Apply a Theme instance, overwriting all rendering-option properties.
   * Pass redraw=false during construction to skip the draw call.
   */
  /**
   * Apply a complete set of visual and layout settings to the renderer.
   * All property values must be correctly typed (numbers as numbers, not strings).
   * Called by the constructor (redraw=false) and may be called externally at any time.
   *
   * @param {object}  s        Settings object — see property assignments below for all keys.
   * @param {boolean} redraw   When true (default) and data is loaded, triggers a repaint.
   */
  setSettings(s, redraw = true) {
    // ── Visual appearance ───────────────────────────────────────────────────
    this.bgColor           = s.bgColor;
    this.branchColor       = s.branchColor;
    this.branchWidth       = s.branchWidth;
    this.fontSize          = s.tipLabelFontSize;
    this._typefaceKey      = s.typefaceKey      ?? 'Monospace';
    this.fontFamily        = TYPEFACES[this._typefaceKey]?.family ?? this._typefaceKey ?? 'monospace';
    this._typefaceStyle    = s.typefaceStyle    ?? (TYPEFACES[this._typefaceKey]?.defaultStyle ?? 'Regular');
    this._tipLabelTypefaceKey   = s.tipLabelTypefaceKey   ?? null;  // null = follow main typeface
    this._tipLabelTypefaceStyle = s.tipLabelTypefaceStyle ?? null;

    // ── Tip shape ───────────────────────────────────────────────────────────
    this.tipRadius         = s.tipRadius;
    this.tipHaloSize       = s.tipShapeHaloSize;
    this.tipShapeColor     = s.tipShapeColor;
    this.tipShapeBgColor   = s.tipShapeBgColor;

    // ── Node shape ──────────────────────────────────────────────────────────
    this.nodeRadius        = s.nodeRadius;
    this.nodeHaloSize      = s.nodeShapeHaloSize;
    this.nodeShapeColor    = s.nodeShapeColor;
    this.nodeShapeBgColor  = s.nodeShapeBgColor;

    // ── Labels ──────────────────────────────────────────────────────────────
    // dimLabelColor and selectedLabelColor are derived from tipLabelColor when
    // not explicitly supplied, matching the logic in setLabelColor().
    const { dim: _dim, selected: _sel } = TreeRenderer._deriveLabelColors(s.tipLabelColor);
    this.labelColor         = s.tipLabelColor;
    this.dimLabelColor      = s.dimLabelColor      ?? _dim;
    this.selectedLabelColor = s.selectedLabelColor ?? _sel;
    this.selectedLabelStyle = s.selectedLabelStyle ?? 'bold';
    this.tipLabelAnnotation         = (s.tipLabelAnnotation === 'name' || s.tipLabelAnnotation === 'names') ? null : (s.tipLabelAnnotation ?? null);
    this._tipLabelsOff               = s.tipLabelsOff ?? false;
    this._tipLabelDecimalPlaces      = s.tipLabelDecimalPlaces  ?? null;  // null = auto (schema formatter)
    // ── Extra tip labels 2–4 (shown to the right of label 1) ────────────────
    this._tipLabelsExtra = Array(3).fill('off');
    if (Array.isArray(s.tipLabelsExtra)) {
      s.tipLabelsExtra.forEach((v, i) => { if (i < 3) this._tipLabelsExtra[i] = (v === 'names' ? 'name' : (v ?? 'off')); });
    }
    this._tipLabelsExtraLayouts = Array(3).fill('append');
    if (Array.isArray(s.tipLabelsExtraLayouts)) {
      s.tipLabelsExtraLayouts.forEach((v, i) => { if (i < 3) this._tipLabelsExtraLayouts[i] = v ?? 'append'; });
    }

    // ── Tip-label shapes ─────────────────────────────────────────────────────
    this._tipLabelShape            = s.tipLabelShape            ?? 'off';
    this._tipLabelShapeColor       = s.tipLabelShapeColor       ?? '#aaaaaa';
    this._tipLabelShapeSize        = +(s.tipLabelShapeSize        ?? 50);
    this._tipLabelShapeMarginLeft  = +(s.tipLabelShapeMarginLeft  ?? 2);
    this._tipLabelShapeSpacing     = +(s.tipLabelShapeSpacing     ?? 3);
    // ── Extra tip-label shapes 2–10 (share shape 1's colour/size) ────
    // Always reinitialise the shapes array (setSettings fully resets visual state).
    // ColourBy/Scale arrays are lazily created here on first call, then preserved
    // across subsequent setSettings calls (they are maintained by setTipLabelShapeExtraColourBy).
    this._tipLabelShapesExtra = Array(9).fill('off');
    if (!this._tipLabelShapeExtraColourBys) {
      this._tipLabelShapeExtraColourBys    = Array(9).fill(null);
      this._tipLabelShapeExtraColourScales = Array(9).fill(null);
    }
    if (Array.isArray(s.tipLabelShapesExtra)) {
      s.tipLabelShapesExtra.forEach((v, i) => { if (i < 9) this._tipLabelShapesExtra[i] = v ?? 'off'; });
    } else if (s.tipLabelShape2) {
      // Backward compat: old single shape-2 setting
      this._tipLabelShapesExtra[0] = s.tipLabelShape2;
    }

    // ── Branch shapes ───────────────────────────────────────────────────────
    this._branchShape          = _baseBranchShape(s.branchShape ?? 'off');
    this._branchShapeHeightPct = +(s.branchShapeHeightPct ?? 50);
    this._branchShapeWidth     = +(s.branchShapeWidth     ?? 1);
    this._branchShapeAlign     = s.branchShapeAlign     ?? 'center';
    this._branchShapeSpacing   = +(s.branchShapeSpacing   ?? 3);
    this._branchShapeColor     = s.branchShapeColor     ?? '#aaaaaa';
    this._branchShapeHalo      = +(s.branchShapeHalo      ?? 0);
    this._branchShapeHaloColor = s.branchShapeHaloColor ?? '#02292e';
    this._branchShapeCountBy   = s.branchShapeCountBy   || null;
    this._branchColourBy       = s.branchColourBy       || null;
    this._branchColourScale    = this._branchColourBy
      ? this._buildColourScale(this._branchColourBy)
      : null;
    this._branchShapeColourBy  = s.branchShapeColourBy  || null;
    this._branchShapeColourScale = this._branchShapeColourBy
      ? this._buildColourScale(this._branchShapeColourBy)
      : null;

    this._branchShapesExtra = Array(3).fill('off');
    if (Array.isArray(s.branchShapesExtra)) {
      s.branchShapesExtra.forEach((v, i) => { if (i < 3) this._branchShapesExtra[i] = _baseBranchShape(v ?? 'off'); });
    }
    this._branchShapesExtraColors = Array(3).fill('#aaaaaa');
    if (Array.isArray(s.branchShapesExtraColors)) {
      s.branchShapesExtraColors.forEach((v, i) => { if (i < 3 && v) this._branchShapesExtraColors[i] = v; });
    }
    if (!Array.isArray(this._branchShapesExtraColourBys) || this._branchShapesExtraColourBys.length !== 3) {
      this._branchShapesExtraColourBys = Array(3).fill(null);
    }
    if (!Array.isArray(this._branchShapesExtraColourScales) || this._branchShapesExtraColourScales.length !== 3) {
      this._branchShapesExtraColourScales = Array(3).fill(null);
    }
    if (Array.isArray(s.branchShapesExtraColourBys)) {
      s.branchShapesExtraColourBys.forEach((v, i) => {
        if (i < 3) {
          this._branchShapesExtraColourBys[i] = v || null;
          this._branchShapesExtraColourScales[i] = this._branchShapesExtraColourBys[i]
            ? this._buildColourScale(this._branchShapesExtraColourBys[i])
            : null;
        }
      });
    }
    this._branchShapesExtraCountBys = Array(3).fill(null);
    if (Array.isArray(s.branchShapesExtraCountBys)) {
      s.branchShapesExtraCountBys.forEach((v, i) => { if (i < 3) this._branchShapesExtraCountBys[i] = v || null; });
    }

    // ── Layout geometry ─────────────────────────────────────────────────────
    // Canvas spacing is handled via CSS padding on #tree-axis-wrapper;
    // the renderer always fills the canvas edge-to-edge.
    this.treePaddingLeft   = 0;
    this.treePaddingRight  = 0;
    this.treePaddingTop    = 0;
    this.treePaddingBottom = 0;
    this.elbowRadius            = s.elbowRadius;
    this.rootStubLength         = s.rootStubLength;
    this.rootStemPct            = +(s.rootStemPct ?? 0);  // whole-tree stem as % of tree age
    this.clampNegativeBranches  = !!s.clampNegativeBranches;

    // ── Hover ───────────────────────────────────────────────────────────────
    this.tipHoverFillColor       = s.tipHoverFillColor;
    this.tipHoverStrokeColor     = s.tipHoverStrokeColor;
    this.tipHoverGrowthFactor    = s.tipHoverGrowthFactor;
    this.tipHoverGrowth          = +(s.tipHoverGrowth ?? 0);
    this.tipHoverMinSize         = s.tipHoverMinSize;
    this.tipHoverFillOpacity     = s.tipHoverFillOpacity;
    this.tipHoverStrokeWidth     = s.tipHoverStrokeWidth;
    this.tipHoverStrokeOpacity   = s.tipHoverStrokeOpacity;
    this.nodeHoverFillColor      = s.nodeHoverFillColor;
    this.nodeHoverStrokeColor    = s.nodeHoverStrokeColor;
    this.nodeHoverGrowthFactor   = s.nodeHoverGrowthFactor;
    this.nodeHoverGrowth         = +(s.nodeHoverGrowth ?? 0);
    this.nodeHoverMinSize        = s.nodeHoverMinSize;
    this.nodeHoverFillOpacity    = s.nodeHoverFillOpacity;
    this.nodeHoverStrokeWidth    = s.nodeHoverStrokeWidth;
    this.nodeHoverStrokeOpacity  = s.nodeHoverStrokeOpacity;

    // ── Selection ───────────────────────────────────────────────────────────
    this.selectedTipStrokeColor   = s.selectedTipStrokeColor;
    this.selectedTipFillColor     = s.selectedTipFillColor;
    this.selectedTipGrowthFactor  = s.selectedTipGrowthFactor;
    this.selectedTipGrowth        = +(s.selectedTipGrowth ?? 0);
    this.selectedTipMinSize       = s.selectedTipMinSize;
    this.selectedTipFillOpacity   = s.selectedTipFillOpacity;
    this.selectedTipStrokeWidth   = s.selectedTipStrokeWidth;
    this.selectedTipStrokeOpacity = s.selectedTipStrokeOpacity;
    this.selectedNodeStrokeColor   = s.selectedNodeStrokeColor;
    this.selectedNodeFillColor     = s.selectedNodeFillColor;
    this.selectedNodeGrowthFactor  = s.selectedNodeGrowthFactor;
    this.selectedNodeGrowth        = +(s.selectedNodeGrowth ?? 0);
    this.selectedNodeMinSize       = s.selectedNodeMinSize;
    this.selectedNodeFillOpacity   = s.selectedNodeFillOpacity;
    this.selectedNodeStrokeWidth   = s.selectedNodeStrokeWidth;
    this.selectedNodeStrokeOpacity = s.selectedNodeStrokeOpacity;

    // ── Node bars (95% HPD intervals drawn behind branches) ─────────────────
    this.nodeBarsEnabled    = s.nodeBarsEnabled    ?? false;
    this.nodeBarsHpdKey     = 'nodeBarsHpdKey' in s ? (s.nodeBarsHpdKey ?? null) : (this.nodeBarsHpdKey ?? null);
    this.nodeBarsClipTo     = 'nodeBarsClipTo' in s ? (s.nodeBarsClipTo ?? null) : (this.nodeBarsClipTo ?? null);
    this.nodeBarsColor      = s.nodeBarsColor      ?? '#2aa198';
    this.nodeBarsWidth      = s.nodeBarsWidth      ?? 6;
    if (!Array.isArray(this.nodeBarsExtraHpdKeys)) this.nodeBarsExtraHpdKeys = [null, null, null];
    if (!Array.isArray(this.nodeBarsExtraClipTo)) this.nodeBarsExtraClipTo = [null, null, null];
    if (!Array.isArray(this.nodeBarsExtraWidths)) this.nodeBarsExtraWidths = [6, 6, 6];
    if (!Array.isArray(this.nodeBarsExtraColors)) this.nodeBarsExtraColors = ['#2aa198', '#2aa198', '#2aa198'];
    if (!Array.isArray(this.nodeBarsExtraFillOpacities)) this.nodeBarsExtraFillOpacities = [0.22, 0.22, 0.22];
    if (!Array.isArray(this.nodeBarsExtraStrokeOpacities)) this.nodeBarsExtraStrokeOpacities = [0.55, 0.55, 0.55];
    if ('nodeBarsExtraHpdKeys' in s && Array.isArray(s.nodeBarsExtraHpdKeys)) {
      this.nodeBarsExtraHpdKeys = [0, 1, 2].map(i => s.nodeBarsExtraHpdKeys[i] ?? null);
    }
    if ('nodeBarsExtraClipTo' in s && Array.isArray(s.nodeBarsExtraClipTo)) {
      this.nodeBarsExtraClipTo = [0, 1, 2].map(i => s.nodeBarsExtraClipTo[i] ?? null);
    }
    if ('nodeBarsExtraWidths' in s && Array.isArray(s.nodeBarsExtraWidths)) {
      this.nodeBarsExtraWidths = [0, 1, 2].map(i => +s.nodeBarsExtraWidths[i] || 6);
    }
    if ('nodeBarsExtraColors' in s && Array.isArray(s.nodeBarsExtraColors)) {
      this.nodeBarsExtraColors = [0, 1, 2].map(i => s.nodeBarsExtraColors[i] ?? '#2aa198');
    }
    if ('nodeBarsExtraFillOpacities' in s && Array.isArray(s.nodeBarsExtraFillOpacities)) {
      this.nodeBarsExtraFillOpacities = [0, 1, 2].map(i => s.nodeBarsExtraFillOpacities[i] != null ? +s.nodeBarsExtraFillOpacities[i] : 0.22);
    }
    if ('nodeBarsExtraStrokeOpacities' in s && Array.isArray(s.nodeBarsExtraStrokeOpacities)) {
      this.nodeBarsExtraStrokeOpacities = [0, 1, 2].map(i => s.nodeBarsExtraStrokeOpacities[i] != null ? +s.nodeBarsExtraStrokeOpacities[i] : 0.55);
    }
    this.nodeBarsLine = s.nodeBarsLine ?? 'off';
    this.nodeBarsRange       = s.nodeBarsRange       ?? false;
    this.nodeBarsFillOpacity   = s.nodeBarsFillOpacity   != null ? +s.nodeBarsFillOpacity   : 0.22;
    this.nodeBarsStrokeOpacity = s.nodeBarsStrokeOpacity != null ? +s.nodeBarsStrokeOpacity : 0.55;

    // ── Calendar-date label support ───────────────────────────────────────
    // calCalibration: active TreeCalibration instance (or null)
    // calDateFormat:  format string used by decYearToString()
    // Use 'in' check so an explicit null from _buildRendererSettings properly clears the calibration.
    this._calCalibration = 'calCalibration' in s ? (s.calCalibration ?? null) : (this._calCalibration ?? null);
    this._calDateFormat  = s.calDateFormat  ?? this._calDateFormat  ?? 'yyyy-MM-dd';

    // ── Node labels (internal-node annotation labels drawn on top) ────────
    this.nodeLabelAnnotation      = s.nodeLabelAnnotation || null;
    this._nodeLabelDecimalPlaces = s.nodeLabelDecimalPlaces ?? null;  // null = auto
    this.nodeLabelPosition   = s.nodeLabelPosition   ?? 'right';
    this.nodeLabelFontSize   = s.nodeLabelFontSize   != null ? +s.nodeLabelFontSize : 9;
    this.nodeLabelColor      = s.nodeLabelColor      ?? '#aaaaaa';
    this.nodeLabelSpacing    = s.nodeLabelSpacing    != null ? +s.nodeLabelSpacing  : 4;
    this._nodeLabelTypefaceKey   = s.nodeLabelTypefaceKey   ?? null;  // null = follow main typeface
    this._nodeLabelTypefaceStyle = s.nodeLabelTypefaceStyle ?? null;

    // ── Branch labels (annotation labels at the midpoint of each branch) ──
    this.branchLabelAnnotation      = s.branchLabelAnnotation || null;
    this._branchLabelDecimalPlaces  = s.branchLabelDecimalPlaces ?? null;  // null = auto
    this.branchLabelPosition        = s.branchLabelPosition   ?? 'above';  // 'above' | 'below'
    this.branchLabelFontSize        = s.branchLabelFontSize   != null ? +s.branchLabelFontSize : 9;
    this.branchLabelColor           = s.branchLabelColor      ?? '#aaaaaa';
    this.branchLabelSpacing         = s.branchLabelSpacing    != null ? +s.branchLabelSpacing  : 4;
    this._branchLabelTypefaceKey    = s.branchLabelTypefaceKey   ?? null;  // null = follow main typeface
    this._branchLabelTypefaceStyle  = s.branchLabelTypefaceStyle ?? null;

    this.tipLabelSpacing     = s.tipLabelSpacing     != null ? +s.tipLabelSpacing   : 3;

    // ── Aligned tip labels ────────────────────────────────────────────────
    // Value is a string: 'off' | 'aligned' | 'dashed' | 'dots' | 'solid'
    // Accept legacy boolean true for backwards compatibility.
    const _al = s.tipLabelAlign ?? 'off';
    this.tipLabelAlign = (_al === true || _al === 'on') ? 'aligned' : (_al === false ? 'off' : _al);

    // ── Intro animation style — persisted across tree loads. ──────────────
    if (s.introAnimation !== undefined) this._introAnimationStyle = s.introAnimation;
    if (s.disableAnimations !== undefined) {
      this._disableAnimations = s.disableAnimations === true
        || s.disableAnimations === 1
        || s.disableAnimations === '1'
        || String(s.disableAnimations).toLowerCase() === 'on'
        || String(s.disableAnimations).toLowerCase() === 'true';
    }
    if (s.animationTipThreshold !== undefined) {
      const n = parseInt(s.animationTipThreshold, 10);
      this._animationTipThreshold = Number.isFinite(n) && n >= 0 ? n : 0;
    }

    // ── Collapsed clades ─────────────────────────────────────────────────
    this._collapsedCladeOpacity      = s.collapsedCladeOpacity      != null ? +s.collapsedCladeOpacity      : (this._collapsedCladeOpacity      ?? 0.25);
    this._collapsedCladeStrokeWidth  = s.collapsedCladeStrokeWidth  != null ? +s.collapsedCladeStrokeWidth  : (this._collapsedCladeStrokeWidth  ?? 1);
    this._collapsedCladeStrokeOpacity = s.collapsedCladeStrokeOpacity != null ? +s.collapsedCladeStrokeOpacity : (this._collapsedCladeStrokeOpacity ?? 1);
    this._collapsedCladeShape    = s.collapsedCladeShape    ?? (this._collapsedCladeShape    ?? 'triangle');
    this._collapsedCladePosition = s.collapsedCladePosition ?? (this._collapsedCladePosition ?? 'latest');
    this._collapsedCladeSizeBy   = s.collapsedCladeSizeBy   ?? (this._collapsedCladeSizeBy   ?? 'area');
    this._collapsedCladeMaxSize  = s.collapsedCladeMaxSize  != null ? +s.collapsedCladeMaxSize  : (this._collapsedCladeMaxSize  ?? 30);
    this._collapsedCladeBgColor  = s.collapsedCladeBgColor ?? (this._collapsedCladeBgColor ?? null);  // null = follow tip halo colour
    this._collapsedCladeHaloSize = s.collapsedCladeHaloSize != null ? +s.collapsedCladeHaloSize : (this._collapsedCladeHaloSize ?? null);  // null = follow tip halo
    this._collapsedCladeSpan     = s.collapsedCladeSpan     != null ? +s.collapsedCladeSpan     : (this._collapsedCladeSpan     ?? 0.1);  // fraction 0–1
    this._collapsedCladeSpacing  = s.collapsedCladeSpacing  != null ? Math.min(1, Math.max(0, +s.collapsedCladeSpacing || 0)) : (this._collapsedCladeSpacing ?? 0);  // fraction 0–1
    this._collapsedCladeFontSize = s.collapsedCladeFontSize != null ? +s.collapsedCladeFontSize : (this._collapsedCladeFontSize ?? 11);
    this._collapsedCladeTypefaceKey   = s.collapsedCladeTypefaceKey   ?? null;  // null = follow main typeface
    this._collapsedCladeTypefaceStyle = s.collapsedCladeTypefaceStyle ?? null;

    // ── Clade highlights ──────────────────────────────────────────────────
    this.cladeHighlightLeftEdge    = s.cladeHighlightLeftEdge    ?? (this.cladeHighlightLeftEdge    ?? 'atRoot');
    this.cladeHighlightRightEdge   = s.cladeHighlightRightEdge   ?? (this.cladeHighlightRightEdge   ?? 'atLabels');
    this.cladeHighlightPadding     = s.cladeHighlightPadding     != null ? +s.cladeHighlightPadding     : (this.cladeHighlightPadding     ?? 6);
    this.cladeHighlightRadius      = s.cladeHighlightRadius      != null ? +s.cladeHighlightRadius      : (this.cladeHighlightRadius      ?? 4);
    this.cladeHighlightStrokeWidth = s.cladeHighlightStrokeWidth != null ? +s.cladeHighlightStrokeWidth : (this.cladeHighlightStrokeWidth ?? 1);
    this.cladeHighlightFillOpacity = s.cladeHighlightFillOpacity != null ? +s.cladeHighlightFillOpacity : (this.cladeHighlightFillOpacity ?? 0.15);
    this.cladeHighlightStrokeOpacity = s.cladeHighlightStrokeOpacity != null ? +s.cladeHighlightStrokeOpacity : (this.cladeHighlightStrokeOpacity ?? 0.70);

    // ── Display feature filters ───────────────────────────────────────────
    // Each is a filter ID (string) or null = always show.
    // _filterDefinitions is a Map<id, Filter> injected from filter-manager.js.
    this._filterDefinitions     = s._filterDefinitions   ?? (this._filterDefinitions   ?? new Map());
    this._nodeBarsFilterId      = 'nodeBarsFilter'       in s ? (s.nodeBarsFilter       ?? null) : (this._nodeBarsFilterId      ?? null);
    this._nodeLabelsFilterId    = 'nodeLabelsFilter'     in s ? (s.nodeLabelsFilter     ?? null) : (this._nodeLabelsFilterId    ?? null);
    this._branchLabelsFilterId  = 'branchLabelsFilter'   in s ? (s.branchLabelsFilter   ?? null) : (this._branchLabelsFilterId  ?? null);
    this._branchShapesFilterId  = 'branchShapesFilter'   in s ? (s.branchShapesFilter   ?? null) : (this._branchShapesFilterId  ?? null);
    this._tipLabelsFilterId     = 'tipLabelsFilter'      in s ? (s.tipLabelsFilter      ?? null) : (this._tipLabelsFilterId     ?? null);
    this._nodeShapesFilterId    = 'nodeShapesFilter'     in s ? (s.nodeShapesFilter     ?? null) : (this._nodeShapesFilterId    ?? null);
    this._tipShapesFilterId     = 'tipShapesFilter'      in s ? (s.tipShapesFilter      ?? null) : (this._tipShapesFilterId     ?? null);
    this.cladeHighlightColour      = s.cladeHighlightColour      ?? (this.cladeHighlightColour      ?? '#ffaa00');

    // Propagate bg colour to an attached legend renderer.
    this._legendRenderer?.setBgColor(this.bgColor, this._skipBg);

    // Sync sub-renderers with the updated settings.
    this._syncTipCircleRenderer();
    this._syncNodeCircleRenderer();
    this._syncNodeLabelRenderer();
    this._syncBranchLabelRenderer();

    if (redraw && this.nodes) {
      this._measureLabels();
      this._applyOverheadChange();
      this._dirty = true;
    }
  }

  /** Replace the complete filter definition map (Map<id, Filter>). Marks dirty. */
  setFilterDefinitions(map) {
    this._filterDefinitions = map instanceof Map ? map : new Map(Object.entries(map ?? {}));
    if (this.nodes) this._dirty = true;
  }

  /**
   * Returns true if the node passes the named filter (should be drawn),
   * false if it should be skipped. A null filterId always passes.
   * A missing filter definition is treated as "always pass" for robustness.
   */
  _passesFilter(filterId, node) {
    if (!filterId) return true;
    const f = this._filterDefinitions?.get(filterId);
    if (!f?.root?.items?.length) return true;
    // Augment annotations with __name__ and computed builtin-stat values.
    const ann = node.annotations ?? {};
    const augmented = { ...ann };
    if (node.name) augmented.__name__ = node.name;
    for (const k of ['__divergence__', '__age__', '__branch_length__', '__tips_below__',
                      '__cal_date__', '__temporal_residual__', '__temporal_zscore__', '__temporal_outlier__']) {
      const v = this._statValue(node, k);
      if (v != null) augmented[k] = v;
    }
    return _evalFilterGroup(f.root, augmented, node);
  }

  setData(nodes, nodeMap, maxX, maxY) {
    this._reorderAlpha    = 1;  // cancel any in-progress reorder animation
    this._introPhase      = null;  // cancel any in-progress intro animation
    this._hypFocusScreenY = null;
    this._hypStrength     = 0;
    this._hypTarget       = 0;
    this.nodes = nodes;
    this.nodeMap = nodeMap;
    this.maxX = maxX;
    this.maxY = maxY;
    this._buildGlobalHeightMap(nodes, maxX);
    this._labelCacheKey = null;  // new node set — remeasure label widths
    this._measureLabels();
    // For very large trees, avoid animated intro/fits (costly per-frame redraw).
    // Snap directly to a true fit-to-window state on first load.
    if (nodes.length > 60000) {
      this.fitToWindow(true);
    } else {
      this.fitToWindow();  // animated
    }
    // Colour scales for numeric annotations are based on visible-node values,
    // so rebuild them whenever the node set changes.
    this._rebuildNumericColourScales();
    this._notifyStats();
  }

  /**
   * Replace the layout data (same as setData) but animate each node's y
   * position from its old screen row to the new one.  Does NOT reset the
   * viewport (scaleY / offsetY), so the caller can handle zoom-restoration
   * itself with _setTarget as usual.
   *
   * Pass fitViewport:true to also lerp scaleY/offsetY to fit the new layout
   * in the same animation pass, keeping everything in sync.
   */
  setDataAnimated(nodes, nodeMap, maxX, maxY, { fitViewport = false, immediate = false } = {}) {
    if (!immediate && (this._disableAnimations || this._shouldDisableIntroReorderBySize(maxY))) {
      return this.setData(nodes, nodeMap, maxX, maxY);
    }
    // For very large trees the per-frame node iteration is too expensive.
    // Fall back to an instant update (no reorder animation) above ~30k tips.
    if (!immediate && nodes.length > 60000) return this.setData(nodes, nodeMap, maxX, maxY);

    // Snapshot old y values and collapsedTipCount values by node id.
    const fromY = new Map();
    const fromCollapsedN = new Map();
    if (this.nodes) {
      for (const n of this.nodes) {
        fromY.set(n.id, n.y);
        if (n.isCollapsed) fromCollapsedN.set(n.id, n.collapsedTipCount);
      }
    }
    // Build target y map and target collapsedTipCount map from new layout.
    const toY = new Map();
    const toCollapsedN = new Map();
    for (const n of nodes) {
      toY.set(n.id, n.y);
      if (n.isCollapsed) toCollapsedN.set(n.id, n.collapsedTipCount);
    }

    // Install new layout.
    this.nodes   = nodes;
    this.nodeMap = nodeMap;
    this.maxX    = maxX;
    this.maxY    = maxY;
    this._reorderToY = toY;   // padding is solved against the rows nodes are heading for
    this._buildGlobalHeightMap(nodes, maxX);
    this._labelCacheKey = null;  // new node set — remeasure label widths
    this._measureLabels();
    // The new row order can change the top/bottom padding (e.g. a large collapsed
    // clade shape moving to the first row), so re-seat the view at the same zoom
    // relative to fit-to-window instead of leaving a stale vertical offset.
    const _prevZoomRatio = this.minScaleY > 0 && Number.isFinite(this._targetScaleY)
      ? this._targetScaleY / this.minScaleY : 1;
    this._updateScaleX(!immediate ? false : true);
    this._updateMinScaleY();
    if (!fitViewport && Number.isFinite(this._targetOffsetY)) {
      const s = Math.max(this.minScaleY, this.minScaleY * _prevZoomRatio);
      this._setTarget(this._targetOffsetY, s, immediate);
    }
    // Rebuild numeric colour scales for the new visible node set.
    this._rebuildNumericColourScales();

    // immediate: install the new layout in a single step with no row or zoom
    // animation (used while a slider is being dragged, where a lerp per input
    // event makes the tree appear to rescale twice).
    if (immediate) {
      this._reorderAlpha          = 1;
      this._reorderFromY          = null;
      this._reorderToY            = null;
      this._reorderFromCollapsedN = null;
      this._reorderToCollapsedN   = null;
      this._reorderFromScaleY     = null;
      if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
      this._dirty = true;
      return;
    }

    // Notify observers while nodes still carry their final target y values so
    // consumers (e.g. data table) see the correct post-sort order.
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);

    // Seed animation: set every node's y and collapsedTipCount to their old
    // values so the lerp starts from the current visual state.
    for (const n of this.nodes) {
      const fy = fromY.get(n.id);
      if (fy !== undefined) n.y = fy;
      if (n.isCollapsed) {
        const fc = fromCollapsedN.get(n.id);
        if (fc !== undefined) n.collapsedTipCount = fc;
      }
    }
    this._reorderFromY        = fromY;
    this._reorderToY          = toY;
    this._reorderFromCollapsedN = fromCollapsedN;
    this._reorderToCollapsedN   = toCollapsedN;
    // Optionally lerp the viewport in the same animation so it stays in sync.
    if (fitViewport) {
      this._reorderFromScaleY  = this.scaleY;
      this._reorderFromOffsetY = this.offsetY;
      // Compute where fitToWindow() would land, using the same clamping logic
      // as _setTarget, WITHOUT snapping scaleY/offsetY (an immediate snap would
      // pre-jump to the final scale before the first animation frame, causing a
      // visible one-frame flash and making subsequent drags start from the wrong
      // position because the "from" snapshot would pick up the pre-jumped value).
      const rawOffsetY           = this.treePaddingTop - this.minScaleY;
      this._reorderToScaleY      = Math.max(this.minScaleY, this.minScaleY);  // = minScaleY
      this._reorderToOffsetY     = this._clampedOffsetY(rawOffsetY, this._reorderToScaleY);
      // Keep the spring target in sync so it doesn't re-animate after the
      // reorder finishes.  Don't snap immediately — the reorder owns the lerp.
      this._targetScaleY   = this._reorderToScaleY;
      this._targetOffsetY  = this._reorderToOffsetY;
      this._animating      = false;   // suppress spring while reorder runs
    } else {
      this._reorderFromScaleY = null;
    }
    this._reorderAlpha  = 0;
    this._dirty = true;
  }

  /**
   * Replace layout data with a cross-fade from the current frame.
   * The old frame is captured as a snapshot, the new data is installed
   * immediately (including fitToWindow), then the old snapshot is faded
   * out over the new tree over ~350 ms.
   */
  setDataCrossfade(nodes, nodeMap, maxX, maxY) {
    if (this._disableAnimations) {
      this.setData(nodes, nodeMap, maxX, maxY);
      return;
    }
    // Snapshot the current rendered frame before installing new data.
    const W = this.canvas.width;   // physical pixels
    const H = this.canvas.height;
    const snap = document.createElement('canvas');
    snap.width  = W;
    snap.height = H;
    snap.getContext('2d').drawImage(this.canvas, 0, 0);
    this._crossfadeSnapshot = snap;
    this._crossfadeAlpha    = 1;

    // Install the new layout (resets viewport via fitToWindow).
    this.setData(nodes, nodeMap, maxX, maxY);
  }

  /**
   * Trigger the intro animation for a freshly loaded tree.
   * The style is taken from `this._introAnimationStyle`:
   *   'y-then-x'    – spread vertically from root, then expand horizontally
   *   'x-then-y'    – expand horizontally from root, then spread vertically
   *   'simultaneous'– both axes move together from the root point
   *   'from-bottom' – all nodes slide up from the bottom of the tree space
   *   'from-top'    – all nodes slide down from the top of the tree space
   *   'none'        – no animation
   * Skipped when disabled globally or by the visible-tip threshold policy.
   */
  startIntroAnimation() {
    if (!this.nodes || this.nodes.length === 0) return;
    if (this._disableAnimations) return;
    if (this._shouldDisableIntroReorderBySize(this.maxY)) return;

    const style = this._introAnimationStyle ?? 'y-then-x';
    if (style === 'none') return;

    // Root node: first entry in the DFS order (always x=0, y ≈ midpoint).
    const rootNode = this.nodes[0];
    this._introRootY = rootNode.y;
    this._introStyle  = style;

    // Capture final positions before we displace any nodes.
    this._introFinalX = new Map();
    this._introFinalY = new Map();
    for (const n of this.nodes) {
      this._introFinalX.set(n.id, n.x);
      this._introFinalY.set(n.id, n.y);
    }

    // Place every node at its starting position for the chosen style.
    for (const n of this.nodes) {
      switch (style) {
        case 'y-then-x':
        case 'x-then-y':
        case 'simultaneous':
          n.x = 0; n.y = this._introRootY;
          break;
        case 'from-bottom':
          n.x = this._introFinalX.get(n.id); n.y = this.maxY;
          break;
        case 'from-top':
          n.x = this._introFinalX.get(n.id); n.y = 0;
          break;
      }
    }

    this._introPhase = 1;
    this._introAlpha = 0;
    this._dirty = true;
  }

  /** Snap all nodes to their final positions and clear intro state. */
  _introEnd() {
    for (const node of this.nodes) {
      node.x = this._introFinalX.get(node.id);
      node.y = this._introFinalY.get(node.id);
    }
    this._introPhase = null;
    this._introFinalX = null;
    this._introFinalY = null;
  }

  setTipLabelAnnotation(key) {
    this.tipLabelAnnotation = key || null;
    this._labelCacheKey = null;
    this._measureLabels();
    this._updateScaleX(false);   // animate, never snap mid-load
    this._dirty = true;
  }

  setTipLabelsOff(v) {
    this._tipLabelsOff = !!v;
    this._labelCacheKey = null;
    this._measureLabels();
    this._updateScaleX(false);   // animate, never snap mid-load
    this._dirty = true;
  }

  setTipLabelAlign(val) {
    // Accept legacy boolean gracefully.
    if (val === true  || val === 'on')  val = 'aligned';
    if (val === false || val === null)  val = 'off';
    this.tipLabelAlign = val;
    if (this.nodes) {
      this._measureLabels();
      this._updateScaleX(false);   // animate, never snap mid-load
    }
    this._dirty = true;
  }

  setFontSize(sz) {
    this.fontSize = sz;
    this._measureLabels();
    this._updateScaleX();
    this._updateMinScaleY();
    if (this._fitLabelsMode) {
      // Re-apply fit-labels at the new font size, keeping the vertical centre stable.
      this.fitLabels();
    } else {
      // Preserve the current relative vertical zoom.
      const prevMin = this.minScaleY;
      const newScaleY = Math.max(this.minScaleY, this._targetScaleY * (this.minScaleY / prevMin));
      this._setTarget(this._targetOffsetY, newScaleY, true);
    }
    this._dirty = true;
  }

  /** Switch interaction mode ('nodes' or 'branches'); clears both modes' selections. */
  setMode(mode) {
    if (mode === this._mode) return;
    this._selectedTipIds.clear();
    this._mrcaNodeId      = null;
    this._hoveredNodeId   = null;
    this._hoveredShapeIdx = null;
    this._hoveredBranchShapeValue = null;
    this._hoveredBranchShapeKey = null;
    this._hoveredBranchShapeSetIndex = null;
    this._hoveredBranchShapeSetIndex = null;
    this._branchHoverNode = null;
    this._branchHoverX    = null;
    this._branchSelectNode = null;
    this._branchSelectX    = null;
    this._mode = mode;
    if (this._onBranchSelectChange) this._onBranchSelectChange(false);
    if (this._onNodeSelectChange)   this._onNodeSelectChange(false);
    this._notifyStats();
    this._dirty = true;
  }

  setTipRadius(r) {
    this.tipRadius = r;
    this._measureLabels(); // label offset depends on tip radius
    this._applyOverheadChange();
    this._syncTipCircleRenderer();
    this._dirty = true;
  }

  setNodeRadius(r) {
    this.nodeRadius = r;
    this._applyOverheadChange();
    this._syncNodeCircleRenderer();
    this._syncNodeLabelRenderer(); // anchorRadius uses nodeRadius
    this._dirty = true;
  }

  setTipShapeColor(c) {
    this.tipShapeColor = c;
    this._syncTipCircleRenderer();
    this._dirty = true;
  }

  setNodeShapeColor(c) {
    this.nodeShapeColor = c;
    this._syncNodeCircleRenderer();
    this._dirty = true;
  }

  setTipShapeBgColor(c) {
    this.tipShapeBgColor = c;
    this._syncTipCircleRenderer();
    this._dirty = true;
  }

  setNodeShapeBgColor(c) {
    this.nodeShapeBgColor = c;
    this._syncNodeCircleRenderer();
    this._dirty = true;
  }

  setTipHaloSize(n) {
    this.tipHaloSize = n;
    this._measureLabels();
    this._applyOverheadChange();
    this._syncTipCircleRenderer();
    this._dirty = true;
  }

  setNodeHaloSize(n) {
    this.nodeHaloSize = n;
    this._applyOverheadChange();
    this._syncNodeCircleRenderer();
    this._dirty = true;
  }

  setNodeLabelAnnotation(key) {
    this.nodeLabelAnnotation = key || null;
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setNodeLabelPosition(pos) {
    this.nodeLabelPosition = pos;
    this._syncNodeLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setNodeLabelFontSize(sz) {
    this.nodeLabelFontSize = +sz;
    this._syncNodeLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setNodeLabelColor(c) {
    this.nodeLabelColor = c;
    this._syncNodeLabelRenderer();
    this._dirty = true;
  }

  setNodeLabelTypeface(key, style = null) {
    this._nodeLabelTypefaceKey = key || null;
    this._nodeLabelTypefaceStyle = style || null;
    this._syncNodeLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setNodeLabelSpacing(n) {
    this.nodeLabelSpacing = +n;
    this._syncNodeLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setBranchLabelAnnotation(key) {
    this.branchLabelAnnotation = key || null;
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setBranchLabelPosition(pos) {
    this.branchLabelPosition = pos;
    this._syncBranchLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setBranchLabelFontSize(sz) {
    this.branchLabelFontSize = +sz;
    this._syncBranchLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setBranchLabelColor(c) {
    this.branchLabelColor = c;
    this._syncBranchLabelRenderer();
    this._dirty = true;
  }

  setBranchLabelTypeface(key, style = null) {
    this._branchLabelTypefaceKey = key || null;
    this._branchLabelTypefaceStyle = style || null;
    this._syncBranchLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setBranchLabelSpacing(n) {
    this.branchLabelSpacing = +n;
    this._syncBranchLabelRenderer();
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  setTipLabelSpacing(n) {
    this.tipLabelSpacing = +n;
    if (this.nodes) {
      this._measureLabels();
      this._updateScaleX();
    }
    this._dirty = true;
  }

  /**
   * Build a CSS font string for canvas rendering from typeface key + style + size.
   * If key is null/undefined, falls back to the main tree typeface (_typefaceKey).
   * @param {number} sizePx
   * @param {string|null} [key]   – TYPEFACES key; null → main tree typeface
   * @param {string|null} [style] – style name; null → typeface defaultStyle
   * @returns {string}
   */
  _font(sizePx, key = null, style = null) {
    const k = key   ?? this._typefaceKey   ?? 'Monospace';
    const s = style ?? (key ? (TYPEFACES[k]?.defaultStyle ?? 'Regular') : (this._typefaceStyle ?? 'Regular'));
    return buildFont(k, s, sizePx);
  }

  /** CSS font string for tip labels (uses _tipLabelTypefaceKey if set, else main typeface). */
  _tipFont(sizePx) {
    return this._font(sizePx, this._tipLabelTypefaceKey || null, this._tipLabelTypefaceStyle || null);
  }

  /**
   * CSS font string for selected labels — applies selectedLabelStyle ('bold', 'italic',
   * 'bold italic', 'normal') on top of the base typeface weight, so that e.g. Thin + bold
   * selects the nearest bolder style rather than emitting an invalid two-weight string.
   *
   * @param {number} sizePx
   * @param {string|null} key    – typeface key (null → use main typeface)
   * @param {string|null} style  – base style name (null → use main typeface style)
   */
  _selectedFont(sizePx, key = null, style = null) {
    const sel = this.selectedLabelStyle || 'bold';
    if (sel === 'normal') return this._font(sizePx, key, style);

    const k   = key   ?? this._typefaceKey   ?? 'Monospace';
    const s   = style ?? (key ? (TYPEFACES[k]?.defaultStyle ?? 'Regular') : (this._typefaceStyle ?? 'Regular'));
    const face = TYPEFACES[k];

    if (!face) {
      // Raw CSS family fallback — just prepend the keyword (original behaviour).
      return `${sel} ${this._font(sizePx, key, style)}`;
    }

    // Determine desired weight and fontStyle from the sel override.
    const wantBold   = sel === 'bold' || sel === 'bold italic';
    const wantItalic = sel === 'italic' || sel === 'bold italic';

    // Base weight from the current style.
    const baseWeight = face.styles[s]?.weight ?? 400;
    const targetWeight = wantBold ? Math.min(baseWeight + 300, 900) : baseWeight;
    const targetFontStyle = wantItalic ? 'italic' : 'normal';

    // Find the closest matching style in this typeface.
    let bestKey = s;
    let bestScore = Infinity;
    for (const [name, desc] of Object.entries(face.styles)) {
      const wDiff = Math.abs(desc.weight - targetWeight);
      const fMatch = desc.fontStyle === targetFontStyle ? 0 : 1;
      const score = wDiff + fMatch * 200;
      if (score < bestScore) { bestScore = score; bestKey = name; }
    }
    return buildFont(k, bestKey, sizePx);
  }

  /**
   * @param {TreeCalibration|null} cal
   * @param {string} [fmt]  date format string, e.g. 'yyyy-MM-dd'
   */
  setCalibration(cal, fmt) {
    this._calCalibration = cal?.isActive ? cal : null;
    if (fmt != null) this._calDateFormat = fmt;
    this._labelCacheKey = null;  // invalidate tip-label width cache
    // Re-measure labels and re-fit the X scale: date strings are often wider
    // than the plain node names measured during setData(), and labelRightPad
    // must be updated before the next draw or the rightmost labels will clip.
    if (this.nodes) {
      this._measureLabels();
      this._updateScaleX();
    }
    this._dirty = true;
  }

  /**
   * Apply an axis range override so the tree is scaled to fit the specified range.
   * @param {number|null} worldLeft   World-X of the axis left bound (null = no override)
   * @param {number|null} worldRight  World-X of the axis right bound (null = no override)
   * @param {number} [scaleFactor=1]  Multiplicative scale factor provided by axis logic
   */
  setAxisRangeOverride(worldLeft, worldRight, scaleFactor = 1) {
    this._axisWorldLeft  = (worldLeft  != null && isFinite(worldLeft))  ? worldLeft  : null;
    this._axisWorldRight = (worldRight != null && isFinite(worldRight)) ? worldRight : null;
    this._axisScaleFactor = (scaleFactor != null && isFinite(scaleFactor) && scaleFactor > 0)
      ? Math.min(1, scaleFactor)
      : 1;
    this._updateScaleX(true);
    if (this.nodes) this._dirty = true;
  }

  /**
   * Base tree world extent before any axis override extension.
   * Used by axis logic to derive explicit scale factors.
   */
  getAxisTreeWorldExtent() {
    const barPad = this.nodeBarsEnabled ? this._nodeBarsLeftPad() : 0;
    const stemWorld = (this._viewSubtreeRootId === null)
      ? (this.rootStemPct ?? 0) / 100 * this.maxX
      : 0;
    // Bars and root stem are alternative left overhangs from the same origin.
    const treeLeftPad = Math.max(barPad, stemWorld);
    return {
      worldLeft: -treeLeftPad,
      worldRight: this.maxX,
    };
  }

  /** Update only the date format used for calendar-date labels. */
  setCalDateFormat(fmt) {
    if (this._calDateFormat === fmt) return;
    this._calDateFormat = fmt;
    this._labelCacheKey = null;  // invalidate tip-label width cache
    // Re-measure and re-fit: the formatted date width may differ.
    if (this.nodes) {
      this._measureLabels();
      this._updateScaleX();
    }
    this._dirty = true;
  }

  setBgColor(c) {
    this.bgColor = c;
    this._legendRenderer?.setBgColor(c, this._skipBg);
    this._dirty = true;
  }

  setBranchColor(c) {
    this.branchColor = c;
    this._dirty = true;
  }

  setBranchColourBy(key) {
    this._branchColourBy    = key || null;
    this._branchColourScale = this._branchColourBy ? this._buildColourScale(this._branchColourBy) : null;
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  setBranchWidth(w) {
    this.branchWidth = w;
    if (this.nodes) this._applyOverheadChange();
    this._dirty = true;
  }

  /**
   * Set the base tip-label colour and automatically derive related dim and
   * selected colours from it using HSL lightness/saturation adjustments.
   * dim    → darker + more desaturated (unselected labels when a selection exists)
   * selected → brighter + less saturated (selected labels, approaching white)
   */
  setLabelColor(hex) {
    const { dim, selected } = TreeRenderer._deriveLabelColors(hex);
    this.labelColor         = hex;
    this.dimLabelColor      = dim;
    this.selectedLabelColor = selected;
    this._dirty = true;
  }

  /** Set the font style applied to selected tip labels: 'normal' | 'bold' | 'italic' | 'bold italic'. */
  setSelectedLabelStyle(style) {
    this.selectedLabelStyle = style || 'bold';
    this._dirty = true;
  }

  /** Colour of the ring drawn around selected tip nodes. */
  setSelectedTipStrokeColor(c) {
    this.selectedTipStrokeColor = c;
    this._dirty = true;
  }

  /** Colour of the ring drawn around the MRCA node. */
  setSelectedNodeStrokeColor(c) {
    this.selectedNodeStrokeColor = c;
    this._dirty = true;
  }

  /** Fill colour used for a hovered tip node. */
  setTipHoverFillColor(c) {
    this.tipHoverFillColor = c;
    this._dirty = true;
  }

  /** Fill colour used for a hovered internal node (and MRCA node fill). */
  setNodeHoverFillColor(c) {
    this.nodeHoverFillColor = c;
    this._dirty = true;
  }

  /** Ring/stroke colour drawn around a hovered tip. */
  setTipHoverStrokeColor(c)        { this.tipHoverStrokeColor = c;        this._dirty = true; }
  /** Growth factor (marker radius = max(tipRadius × factor, minSize)). */
  setTipHoverGrowthFactor(f)       { this.tipHoverGrowthFactor = f;       this._dirty = true; }
  /** Additional radius (px) added after tip-hover growth-factor scaling. */
  setTipHoverGrowth(n)             { this.tipHoverGrowth = n;             this._dirty = true; }
  /** Minimum radius (px) of the hover indicator for tips. */
  setTipHoverMinSize(n)            { this.tipHoverMinSize = n;            this._dirty = true; }
  /** Opacity (0–1) of the filled circle for tip hover. */
  setTipHoverFillOpacity(a)        { this.tipHoverFillOpacity = a;        this._dirty = true; }
  /** Stroke width (px) of the hover ring for tips. */
  setTipHoverStrokeWidth(w)        { this.tipHoverStrokeWidth = w;        this._dirty = true; }
  /** Opacity (0–1) of the ring stroke for tip hover. */
  setTipHoverStrokeOpacity(a)      { this.tipHoverStrokeOpacity = a;      this._dirty = true; }

  /** Ring/stroke colour drawn around a hovered internal node. */
  setNodeHoverStrokeColor(c)       { this.nodeHoverStrokeColor = c;       this._dirty = true; }
  /** Growth factor for the node hover indicator. */
  setNodeHoverGrowthFactor(f)      { this.nodeHoverGrowthFactor = f;      this._dirty = true; }
  /** Additional radius (px) added after node-hover growth-factor scaling. */
  setNodeHoverGrowth(n)            { this.nodeHoverGrowth = n;            this._dirty = true; }
  /** Minimum radius (px) of the hover indicator for internal nodes. */
  setNodeHoverMinSize(n)           { this.nodeHoverMinSize = n;           this._dirty = true; }
  /** Opacity (0–1) of the filled circle for node hover. */
  setNodeHoverFillOpacity(a)       { this.nodeHoverFillOpacity = a;       this._dirty = true; }
  /** Stroke width (px) of the hover ring for internal nodes. */
  setNodeHoverStrokeWidth(w)       { this.nodeHoverStrokeWidth = w;       this._dirty = true; }
  /** Opacity (0–1) of the ring stroke for node hover. */
  setNodeHoverStrokeOpacity(a)     { this.nodeHoverStrokeOpacity = a;     this._dirty = true; }

  /** Fill colour of the selection indicator for selected tips. */
  setSelectedTipFillColor(c)       { this.selectedTipFillColor = c;       this._dirty = true; }
  /** Growth factor for the selected-tip indicator. */
  setSelectedTipGrowthFactor(f)    { this.selectedTipGrowthFactor = f;    this._dirty = true; }
  /** Additional radius (px) added after selected-tip growth-factor scaling. */
  setSelectedTipGrowth(n)          { this.selectedTipGrowth = n;          this._dirty = true; }
  /** Minimum radius (px) of the selected-tip indicator. */
  setSelectedTipMinSize(n)         { this.selectedTipMinSize = n;         this._dirty = true; }
  /** Opacity (0–1) of the filled circle for selected tips. */
  setSelectedTipFillOpacity(a)     { this.selectedTipFillOpacity = a;     this._dirty = true; }
  /** Stroke width (px) of the selection ring for tips. */
  setSelectedTipStrokeWidth(w)     { this.selectedTipStrokeWidth = w;     this._dirty = true; }
  /** Opacity (0–1) of the ring stroke for selected tips. */
  setSelectedTipStrokeOpacity(a)   { this.selectedTipStrokeOpacity = a;   this._dirty = true; }

  /** Fill colour of the MRCA/selection indicator for internal nodes. */
  setSelectedNodeFillColor(c)      { this.selectedNodeFillColor = c;      this._dirty = true; }
  /** Growth factor for the selected-node / MRCA indicator. */
  setSelectedNodeGrowthFactor(f)   { this.selectedNodeGrowthFactor = f;   this._dirty = true; }
  /** Additional radius (px) added after selected-node growth-factor scaling. */
  setSelectedNodeGrowth(n)         { this.selectedNodeGrowth = n;         this._dirty = true; }
  /** Minimum radius (px) of the MRCA indicator. */
  setSelectedNodeMinSize(n)        { this.selectedNodeMinSize = n;        this._dirty = true; }
  /** Opacity (0–1) of the filled circle for selected/MRCA node. */
  setSelectedNodeFillOpacity(a)    { this.selectedNodeFillOpacity = a;    this._dirty = true; }
  /** Stroke width (px) of the MRCA/selection ring for internal nodes. */
  setSelectedNodeStrokeWidth(w)    { this.selectedNodeStrokeWidth = w;    this._dirty = true; }
  /** Opacity (0–1) of the ring stroke for selected/MRCA node. */
  setSelectedNodeStrokeOpacity(a)  { this.selectedNodeStrokeOpacity = a;  this._dirty = true; }

  static _hexToHsl(hex) {
    // Expand 3-char shorthand (#rgb → #rrggbb)
    if (hex.length === 4) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    let r = parseInt(hex.slice(1, 3), 16) / 255;
    let g = parseInt(hex.slice(3, 5), 16) / 255;
    let b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
        case g: h = ((b - r) / d + 2) / 6; break;
        case b: h = ((r - g) / d + 4) / 6; break;
      }
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
  }

  /** Convert HSL (h: 0‑360, s: 0‑100, l: 0‑100) to a CSS hex colour. */
  static _hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    l = Math.max(0, Math.min(100, l)) / 100;
    const a = s * Math.min(l, 1 - l);
    const f = n => {
      const k = (n + h / 30) % 12;
      const col = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(255 * col).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  /**
   * Derive the dim and selected label colours from a base label colour.
   * dim      → darker + more desaturated (unselected labels when a selection exists)
   * selected → brighter + less saturated (selected labels, approaching white)
   * @param {string} hex  Base label colour as a CSS hex string.
   * @returns {{ dim: string, selected: string }}
   */
  static _deriveLabelColors(hex) {
    const { h, s, l } = TreeRenderer._hexToHsl(hex);
    return {
      dim:      TreeRenderer._hslToHex(h, s * 0.70, l * 0.83),
      selected: TreeRenderer._hslToHex(h, s * 0.50, Math.min(97, l * 1.08)),
    };
  }

  /**
   * Store the annotation schema so the renderer can build colour scales.
   * Called by peartree.js immediately after graph = fromNestedRoot(root).
   * @param {Map<string, AnnotationDef>} schema
   */
  setAnnotationSchema(schema) {
    this._annotationSchema = schema;
    if (this._mutationFocus && !this._isMutationKey(this._mutationFocus.key)) this.clearMutationFocus();
    if (this._tipColourBy)            this._tipColourScale            = this._buildColourScale(this._tipColourBy);
    if (this._nodeColourBy)           this._nodeColourScale           = this._buildColourScale(this._nodeColourBy);
    if (this._branchColourBy)         this._branchColourScale         = this._buildColourScale(this._branchColourBy);
    if (this._labelColourBy)          this._labelColourScale          = this._buildColourScale(this._labelColourBy);
    if (this._nodeLabelColourBy)      this._nodeLabelColourScale      = this._buildColourScale(this._nodeLabelColourBy);
    if (this._branchLabelColourBy)    this._branchLabelColourScale    = this._buildColourScale(this._branchLabelColourBy);
    if (this._tipLabelShapeColourBy)  this._tipLabelShapeColourScale  = this._buildColourScale(this._tipLabelShapeColourBy);
    if (this._branchShapeColourBy)    this._branchShapeColourScale    = this._buildColourScale(this._branchShapeColourBy);
    for (let i = 0; i < this._tipLabelShapeExtraColourBys.length; i++) {
      if (this._tipLabelShapeExtraColourBys[i])
        this._tipLabelShapeExtraColourScales[i] = this._buildColourScale(this._tipLabelShapeExtraColourBys[i]);
    }
    for (let i = 0; i < this._branchShapesExtraColourBys.length; i++) {
      if (this._branchShapesExtraColourBys[i])
        this._branchShapesExtraColourScales[i] = this._buildColourScale(this._branchShapesExtraColourBys[i]);
    }
    this._legendRenderer?.setAnnotationSchema(schema);
    this._legendRenderer?.setPaletteOverrides(this._annotationPaletteOverrides);
    this._legendRenderer?.setPaletteReverseOverrides(this._annotationPaletteReverses);
    this._legendRenderer?.setScaleModeOverrides(this._annotationScaleModes);
    this._pushLiveRangesToLegend();
    this._dirty = true;
  }

  /**
   * Set the annotation key used to colour tip circles.
   * Pass null (or empty string) to revert to the default tip colour.
   * @param {string|null} key
   */
  setTipColourBy(key) {
    this._tipColourBy    = key || null;
    this._tipColourScale = this._tipColourBy ? this._buildColourScale(this._tipColourBy) : null;
    this._syncTipCircleRenderer();
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  setNodeColourBy(key) {
    this._nodeColourBy    = key || null;
    this._nodeColourScale = this._nodeColourBy ? this._buildColourScale(this._nodeColourBy) : null;
    this._syncNodeCircleRenderer();
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  setLabelColourBy(key) {
    this._labelColourBy    = key || null;
    this._labelColourScale = this._labelColourBy ? this._buildColourScale(this._labelColourBy) : null;
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  setNodeLabelColourBy(key) {
    this._nodeLabelColourBy    = key || null;
    this._nodeLabelColourScale = this._nodeLabelColourBy ? this._buildColourScale(this._nodeLabelColourBy) : null;
    this._syncNodeLabelRenderer();
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  setBranchLabelColourBy(key) {
    this._branchLabelColourBy    = key || null;
    this._branchLabelColourScale = this._branchLabelColourBy ? this._buildColourScale(this._branchLabelColourBy) : null;
    this._syncBranchLabelRenderer();
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  /** Set the shape style for tip-label swatches: 'off' | 'square' | 'circle' | 'block'. */
  setTipLabelShape(shape) {
    this._tipLabelShape = shape || 'off';
    this._measureLabels();
    this._updateScaleX(false);
    this._dirty = true;
  }

  /** Set the size of tip-label shape swatches (1–100). For square/circle: % of scaleY. For block: ×0.1 width factor of scaleY. */
  setTipLabelShapeSize(n) {
    this._tipLabelShapeSize = n;
    this._measureLabels();
    this._updateScaleX(false);
    this._dirty = true;
  }

  /** Set the default fill colour for tip-label shape swatches. */
  setTipLabelShapeColor(hex) {
    this._tipLabelShapeColor = hex;
    this._dirty = true;
  }

  /**
   * Set the annotation key used to colour tip-label shape swatches.
   * Pass null (or empty string) to revert to the default swatch colour.
   */
  setTipLabelShapeColourBy(key) {
    this._tipLabelShapeColourBy    = key || null;
    this._tipLabelShapeColourScale = this._tipLabelShapeColourBy
      ? this._buildColourScale(this._tipLabelShapeColourBy) : null;
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  /** Set the left margin (px) between the tip edge and the left side of the swatch. */
  setTipLabelShapeMarginLeft(n) {
    this._tipLabelShapeMarginLeft = n;
    this._measureLabels();
    this._updateScaleX(false);
    this._dirty = true;
  }

  /** Legacy no-op kept for compatibility with older saved settings/UI code. */
  setTipLabelShapeMarginRight(n) {
    void n;
  }

  /** Set the spacing (px) between consecutive tip-label shapes. */
  setTipLabelShapeSpacing(n) {
    this._tipLabelShapeSpacing = n;
    this._measureLabels();
    this._updateScaleX(false);
    this._dirty = true;
  }

  /** Set the shape type for extra tip-label slot i (0-based, slots 0–8 = shapes 2–10): 'off' | 'square' | 'circle' | 'block'. */
  setTipLabelShapeExtra(i, shape) {
    this._tipLabelShapesExtra[i] = shape || 'off';
    this._measureLabels();
    this._updateScaleX(false);
    this._dirty = true;
  }

  /** Set the annotation key used to colour extra tip-label shape slot i (0-based). */
  setTipLabelShapeExtraColourBy(i, key) {
    this._tipLabelShapeExtraColourBys[i]    = key || null;
    this._tipLabelShapeExtraColourScales[i] = this._tipLabelShapeExtraColourBys[i]
      ? this._buildColourScale(this._tipLabelShapeExtraColourBys[i]) : null;
    this._aggregateTipValueCache?.clear();
    this._dirty = true;
  }

  /**
   * Set (or clear) the palette to use for a specific annotation key.
   * Rebuilds any active colour scales that use that key.
   * @param {string}      key          Annotation name
   * @param {string|null} paletteName  Name from CATEGORICAL_PALETTES or SEQUENTIAL_PALETTES, or null to revert to default
   */
  setAnnotationPalette(key, paletteName, reversed = null) {
    if (paletteName) {
      this._annotationPaletteOverrides.set(key, paletteName);
      if (reversed != null) this._annotationPaletteReverses.set(key, !!reversed);
    } else {
      this._annotationPaletteOverrides.delete(key);
      this._annotationPaletteReverses.delete(key);
    }
    // Rebuild any colour scale that references this annotation key.
    if (this._tipColourBy            === key) this._tipColourScale            = this._buildColourScale(key);
    if (this._nodeColourBy           === key) this._nodeColourScale           = this._buildColourScale(key);
    if (this._branchColourBy         === key) this._branchColourScale         = this._buildColourScale(key);
    if (this._labelColourBy          === key) this._labelColourScale          = this._buildColourScale(key);
    if (this._nodeLabelColourBy      === key) this._nodeLabelColourScale      = this._buildColourScale(key);
    if (this._branchLabelColourBy    === key) this._branchLabelColourScale    = this._buildColourScale(key);
    if (this._tipLabelShapeColourBy  === key) this._tipLabelShapeColourScale  = this._buildColourScale(key);
    if (this._branchShapeColourBy    === key) this._branchShapeColourScale    = this._buildColourScale(key);
    for (let i = 0; i < this._tipLabelShapeExtraColourBys.length; i++) {
      if (this._tipLabelShapeExtraColourBys[i] === key)
        this._tipLabelShapeExtraColourScales[i] = this._buildColourScale(key);
    }
    for (let i = 0; i < this._branchShapesExtraColourBys.length; i++) {
      if (this._branchShapesExtraColourBys[i] === key)
        this._branchShapesExtraColourScales[i] = this._buildColourScale(key);
    }
    // Propagate to legend so it redraws with the new palette.
    this._legendRenderer?.setPaletteOverrides(this._annotationPaletteOverrides);
    this._legendRenderer?.setPaletteReverseOverrides(this._annotationPaletteReverses);
    this._pushLiveRangesToLegend();
    this._dirty = true;
  }

  /**
   * Set (or clear) the scale mode for a specific annotation key.
   * Rebuilds any active colour scales that use that key.
   * @param {string}      key   Annotation name
   * @param {string|null} mode  'symmetric-zero', 'zero-positive', 'zero-one', or null/''/falsy to revert
   */
  setAnnotationScaleMode(key, mode) {
    if (mode) {
      this._annotationScaleModes.set(key, mode);
    } else {
      this._annotationScaleModes.delete(key);
    }
    // The focused categories belong to the previous way of colouring.
    if (this._mutationFocus?.key === key) this.clearMutationFocus();
    if (this._tipColourBy            === key) this._tipColourScale            = this._buildColourScale(key);
    if (this._nodeColourBy           === key) this._nodeColourScale           = this._buildColourScale(key);
    if (this._branchColourBy         === key) this._branchColourScale         = this._buildColourScale(key);
    if (this._labelColourBy          === key) this._labelColourScale          = this._buildColourScale(key);
    if (this._nodeLabelColourBy      === key) this._nodeLabelColourScale      = this._buildColourScale(key);
    if (this._branchLabelColourBy    === key) this._branchLabelColourScale    = this._buildColourScale(key);
    if (this._tipLabelShapeColourBy  === key) this._tipLabelShapeColourScale  = this._buildColourScale(key);
    if (this._branchShapeColourBy    === key) this._branchShapeColourScale    = this._buildColourScale(key);
    for (let i = 0; i < this._tipLabelShapeExtraColourBys.length; i++) {
      if (this._tipLabelShapeExtraColourBys[i] === key)
        this._tipLabelShapeExtraColourScales[i] = this._buildColourScale(key);
    }
    for (let i = 0; i < this._branchShapesExtraColourBys.length; i++) {
      if (this._branchShapesExtraColourBys[i] === key)
        this._branchShapesExtraColourScales[i] = this._buildColourScale(key);
    }
    this._legendRenderer?.setScaleModeOverrides(this._annotationScaleModes);
    this._pushLiveRangesToLegend();
    this._dirty = true;
  }

  /** Build a colour scale Map for the given annotation key. Returns the Map or null. */
  _buildColourScale(key) {
    const schema = this._annotationSchema;
    if (!schema) return null;
    const def = schema.get(key);
    if (!def) return null;

    // user_colour: values ARE CSS colours – identity scale (value → value).
    if (key === 'user_colour') {
      const identity = new Map();
      identity.set('__identity__', true);  // marker: missing → use default colour, not grey
      (def.values || []).forEach(v => identity.set(v, v));
      return identity;
    }

    const scale = new Map();
    if (getEffectiveAnnotationType(def) === 'mutation') {
      // The palette may be applied to the whole mutation or to one part of it
      // (gene, state or site); either way each distinct mutation gets an entry.
      const { colours } = buildMutationColourScale(
        def.values || [],
        this._annotationScaleModes.get(key) ?? '',
        this._annotationPaletteOverrides.get(key),
        !!this._annotationPaletteReverses.get(key),
        def.valueCounts,
      );
      for (const [v, c] of colours) scale.set(v, c);
    } else if (isDiscreteAnnotationType(def)) {
      const paletteName = this._annotationPaletteOverrides.get(key);
      const palette = getCategoricalPalette(paletteName);
      const colours = this._annotationPaletteReverses.get(key) ? [...palette].reverse() : palette;
      const colourMap = new Map();
      (def.values || []).forEach((v, i) => colourMap.set(v, colours[i % colours.length]));
      for (const [v, c] of colourMap) scale.set(v, c);
    } else if (def.dataType === 'date') {
      // Sequential scale; values are ISO date strings converted to decimal years at draw time.
      scale.set('__min__',    dateToDecimalYear(def.min));
      scale.set('__max__',    dateToDecimalYear(def.max));
      scale.set('__palette__', this._annotationPaletteOverrides.get(key) ?? null);
      scale.set('__reverse__', !!this._annotationPaletteReverses.get(key));
      scale.set('__isDate__', true);
    } else if (isContinuousAnnotationType(def) && def.dataType !== 'date') {
      // Compute live min/max from currently visible, non-collapsed nodes,
      // skipping null/undefined/missing values.  This keeps the colour scale
      // accurate after re-roots, subtree navigation, tip hide/show, annotation
      // edits in the data table, and changes to the RTT regression.
      let liveMin = Infinity, liveMax = -Infinity;
      if (this.nodes) {
        for (const n of this.nodes) {
          if (n.isTip && n.isCollapsed) {
            // Expand the individual tips inside the collapsed clade.
            if (n.collapsedTipNames && def.onTips !== false) {
              for (const tip of n.collapsedTipNames) {
                const v = this._statValue(tip, key);
                const values = def.dataType === 'list'
                  ? (Array.isArray(v) ? v : [])
                  : [v];
                for (const element of values) {
                  if (element == null || element === '?' || !Number.isFinite(Number(element))) continue;
                  const numeric = Number(element);
                  if (numeric < liveMin) liveMin = numeric;
                  if (numeric > liveMax) liveMax = numeric;
                }
              }
            }
            continue;
          }
          if (def.onTips  === false && n.isTip)  continue;
          if (def.onNodes === false && !n.isTip) continue;
          const v = this._statValue(n, key);
          const values = def.dataType === 'list'
            ? (Array.isArray(v) ? v : [])
            : [v];
          for (const element of values) {
            if (element == null || element === '?' || !Number.isFinite(Number(element))) continue;
            const numeric = Number(element);
            if (numeric < liveMin) liveMin = numeric;
            if (numeric > liveMax) liveMax = numeric;
          }
        }
      }
      // Fall back to schema bounds when no visible nodes have values (e.g. at
      // startup before setData() is called, or when all values are null).
      if (!isFinite(liveMin)) { liveMin = def.min ?? 0; liveMax = def.max ?? 1; }

      // Apply scale mode on top of the live range.
      const _mode = this._annotationScaleModes.get(key) ?? '';
      let effMin = liveMin, effMax = liveMax;
      if (_mode === 'symmetric-zero') {
        const maxAbs = Math.max(Math.abs(effMin), Math.abs(effMax));
        effMin = -maxAbs;
        effMax = +maxAbs;
      } else if (_mode === 'zero-positive') {
        effMin = 0;
      } else if (_mode === 'zero-one') {
        effMin = Math.min(effMin, 0);
        effMax = Math.max(effMax, 1);
      }
      scale.set('__min__', effMin);
      scale.set('__max__', effMax);
      scale.set('__liveMin__', liveMin);
      scale.set('__liveMax__', liveMax);
      scale.set('__palette__', this._annotationPaletteOverrides.get(key) ?? null);
      scale.set('__reverse__', !!this._annotationPaletteReverses.get(key));
    }
    return scale;
  }

  /**
   * Rebuild all active numeric colour scales (when node data or annotation
   * values have changed but the schema structure is unchanged).
   * Also pushes fresh live ranges to the legend renderer.
   */
  _rebuildNumericColourScales() {
    const rebuild = (key, current) => {
      if (!key) return current;
      const def = this._annotationSchema?.get(key);
      if (def && (isNumericType(def.dataType) || isContinuousAnnotationType(def))) return this._buildColourScale(key);
      return current;
    };
    this._tipColourScale   = rebuild(this._tipColourBy,   this._tipColourScale);
    this._nodeColourScale  = rebuild(this._nodeColourBy,  this._nodeColourScale);
    this._branchColourScale = rebuild(this._branchColourBy, this._branchColourScale);
    this._labelColourScale = rebuild(this._labelColourBy, this._labelColourScale);
    this._nodeLabelColourScale   = rebuild(this._nodeLabelColourBy,   this._nodeLabelColourScale);
    this._branchLabelColourScale = rebuild(this._branchLabelColourBy, this._branchLabelColourScale);
    this._tipLabelShapeColourScale = rebuild(this._tipLabelShapeColourBy, this._tipLabelShapeColourScale);
    this._branchShapeColourScale = rebuild(this._branchShapeColourBy, this._branchShapeColourScale);
    for (let i = 0; i < this._tipLabelShapeExtraColourBys.length; i++) {
      this._tipLabelShapeExtraColourScales[i] =
        rebuild(this._tipLabelShapeExtraColourBys[i], this._tipLabelShapeExtraColourScales[i]);
    }
    for (let i = 0; i < this._branchShapesExtraColourBys.length; i++) {
      this._branchShapesExtraColourScales[i] =
        rebuild(this._branchShapesExtraColourBys[i], this._branchShapesExtraColourScales[i]);
    }
    this._pushLiveRangesToLegend();
  }

  /**
   * Collect the current live min/max from every active numeric colour scale
   * and push them to the legend renderer so its tick labels stay accurate.
   */
  _pushLiveRangesToLegend() {
    if (!this._legendRenderer) return;
    const ranges = new Map();
    const addRange = (key, scale) => {
      if (!key || !scale) return;
      if (scale.has('__liveMin__')) ranges.set(key, { min: scale.get('__liveMin__'), max: scale.get('__liveMax__') });
    };
    addRange(this._tipColourBy,           this._tipColourScale);
    addRange(this._nodeColourBy,          this._nodeColourScale);
    addRange(this._branchColourBy,        this._branchColourScale);
    addRange(this._labelColourBy,         this._labelColourScale);
    addRange(this._nodeLabelColourBy,     this._nodeLabelColourScale);
    addRange(this._branchLabelColourBy,   this._branchLabelColourScale);
    addRange(this._tipLabelShapeColourBy, this._tipLabelShapeColourScale);
    addRange(this._branchShapeColourBy,   this._branchShapeColourScale);
    for (let i = 0; i < this._tipLabelShapeExtraColourBys.length; i++) {
      addRange(this._tipLabelShapeExtraColourBys[i], this._tipLabelShapeExtraColourScales[i]);
    }
    for (let i = 0; i < this._branchShapesExtraColourBys.length; i++) {
      addRange(this._branchShapesExtraColourBys[i], this._branchShapesExtraColourScales[i]);
    }
    this._legendRenderer.setLiveRanges(ranges);
  }

  /** Return a CSS colour string for a value looked up in the given scale, or null. */
  _colourFromScale(value, scale) {
    if (!scale) return null;
    // Missing value: absent key, null/undefined, or '?' missing-data marker.
    // The identity scale (user_colour) is exempt — missing means no colour assigned,
    // so we return null and let the caller fall back to the default shape colour.
    if (value === null || value === undefined || value === '?') {
      return scale.get('__identity__') ? null : MISSING_DATA_COLOUR;
    }
    if (scale.has(value)) return scale.get(value);
    // Numeric interpolation for real/integer scales.
    if (scale.has('__min__')) {
      const rawValue = scale.get('__isDate__') ? dateToDecimalYear(value) : value;
      const min  = scale.get('__min__');
      const max  = scale.get('__max__');
      let t      = max > min ? (rawValue - min) / (max - min) : 0.5;
      if (scale.get('__reverse__')) t = 1 - t;
      return lerpSequential(t, getSequentialPalette(scale.get('__palette__')));
    }
    // Value not found in categorical scale — treat as missing.
    return MISSING_DATA_COLOUR;
  }

  _tipColourForValue(value)             { return this._colourFromScale(value, this._tipColourScale);   }
  _nodeColourForValue(value)            { return this._colourFromScale(value, this._nodeColourScale);  }
  _branchColourForValue(value)          { return this._colourFromScale(value, this._branchColourScale); }
  _labelColourForValue(value)           { return this._colourFromScale(value, this._labelColourScale); }
  _nodeLabelColourForValue(value)       { return this._colourFromScale(value, this._nodeLabelColourScale); }
  _branchLabelColourForValue(value)     { return this._colourFromScale(value, this._branchLabelColourScale); }
  _tipLabelShapeColourForValue(value)   { return this._colourFromScale(value, this._tipLabelShapeColourScale); }
  _tipLabelShapeExtraColourForValue(i, value) { return this._colourFromScale(value, this._tipLabelShapeExtraColourScales[i]); }
  _branchShapeColourForValue(value)     { return this._colourFromScale(value, this._branchShapeColourScale); }
  _branchShapeExtraColourForValue(i, value) { return this._colourFromScale(value, this._branchShapesExtraColourScales[i]); }

  _annotationValue(node, key) {
    if (!node || !key) return null;
    return this._statValue ? (this._statValue(node, key) ?? node.annotations?.[key] ?? null) : (node.annotations?.[key] ?? null);
  }

  _tipShapeColourForNode(node) {
    if (!node || !(this._tipColourBy && this._tipColourScale)) return this.tipShapeColor;
    return this._tipColourForValue(this._annotationValue(node, this._tipColourBy)) ?? this.tipShapeColor;
  }

  _nodeShapeColourForNode(node) {
    if (!node || !(this._nodeColourBy && this._nodeColourScale)) return this.nodeShapeColor;
    return this._nodeColourForValue(this._annotationValue(node, this._nodeColourBy)) ?? this.nodeShapeColor;
  }

  _tipLabelShapeColourForNode(node) {
    if (!node || !(this._tipLabelShapeColourBy && this._tipLabelShapeColourScale)) return this._tipLabelShapeColor;
    return this._tipLabelShapeColourForValue(this._annotationValue(node, this._tipLabelShapeColourBy)) ?? this._tipLabelShapeColor;
  }

  _tipLabelShapeExtraColourForNode(node, idx) {
    const key = this._tipLabelShapeExtraColourBys?.[idx];
    if (!node || !key || !this._tipLabelShapeExtraColourScales?.[idx]) return this._tipLabelShapeColor;
    return this._tipLabelShapeExtraColourForValue(idx, this._annotationValue(node, key)) ?? this._tipLabelShapeColor;
  }

  _labelColourForNode(node) {
    if (!node || !(this._labelColourBy && this._labelColourScale)) return this.labelColor;
    return this._labelColourForValue(this._annotationValue(node, this._labelColourBy)) ?? this.labelColor;
  }

  /**
   * Aggregate descendant tip annotation values for a node (internal or collapsed).
   * Returns the mean (numeric) or modal (categorical) value, or null if none.
   */
  _aggregateTipValue(node, key) {
    // Per-node-per-key aggregate is expensive (DFS walk); cache between frames.
    // Cache is cleared on layout change and on colour-key change.
    if (this._aggregateTipValueCache) {
      const cacheKey = node.id + '|' + key;
      if (this._aggregateTipValueCache.has(cacheKey))
        return this._aggregateTipValueCache.get(cacheKey);
    }
    const def  = this._annotationSchema?.get(key);
    const vals = [];

    if (node.isCollapsed && node.collapsedTipNames) {
      // Collapsed node: use the stored tip objects directly.
      for (const tip of node.collapsedTipNames) {
        const v = this._statValue(tip, key) ?? tip?.annotations?.[key];
        if (v != null && v !== '') vals.push(v);
      }
    } else {
      const tipIds = this._getDescendantTipIds(node.id);
      for (const id of tipIds) {
        const t = this.nodeMap.get(id);
        const v = this._statValue(t, key) ?? t?.annotations?.[key];
        if (v != null && v !== '') vals.push(v);
      }
    }

    if (vals.length === 0) {
      this._aggregateTipValueCache?.set(node.id + '|' + key, null);
      return null;
    }
    let result;
    if (def && isNumericType(def.dataType)) {
      const nums = vals.map(Number).filter(v => !isNaN(v));
      result = nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0) / nums.length;
    } else {
      const freq = new Map();
      for (const v of vals) freq.set(v, (freq.get(v) ?? 0) + 1);
      result = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    this._aggregateTipValueCache?.set(node.id + '|' + key, result);
    return result;
  }

  /** Pixel size of tip-label shape swatches, relative to the current inter-tip spacing (scaleY).
   *  square / circle: sizePercent 1–100 maps to 1–100 % of scaleY.
   *  block: sizePercent 1–100 maps to 0.1×–10× scaleY (width only; height is always scaleY). */
  _shapeSize(sizePercent, shape = 'square') {
    if (shape === 'block') {
      return Math.max(1, sizePercent);  // absolute px width, independent of row spacing
    }
    return Math.max(2, Math.round(this.scaleY * sizePercent / 100));
  }

  _branchShapeHeightPx() {
    return Math.max(1, Math.round(this.scaleY * (this._branchShapeHeightPct ?? 50) / 100));
  }

  _branchShapeCount(node, countKey) {
    if (!countKey) return 1;
    const raw = this._statValue(node, countKey);
    if (Array.isArray(raw)) return Math.max(0, raw.length);
    // A single-valued mutation annotation gives one shape where it is present.
    if (this._annotationSchema?.get(countKey)?.dataType === 'mutation') {
      return (raw != null && raw !== '' && raw !== '?') ? 1 : 0;
    }
    const n = Number.isFinite(raw) ? raw : Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(99, Math.round(n)));
  }

  /**
   * Register a LegendRenderer instance.  TreeRenderer will automatically proxy
   * background-colour and annotation-schema changes to it, and call resize()
   * during its own _resize() pass.
   * @param {import('./legendrenderer.js').LegendRenderer} lr
   */
  setLegendRenderer(lr) {
    this._legendRenderer = lr;
  }

  /** Snapshot the current view state for the nav stacks. */
  _currentViewState() {
    return {
      subtreeRootId:   this._viewSubtreeRootId,
      scaleY:          this._targetScaleY,
      offsetY:         this._targetOffsetY,
      selectedTipIds:  new Set(this._selectedTipIds),
      mrcaNodeId:      this._mrcaNodeId,
    };
  }

  /**
   * Compute a new layout rooted at subtreeRootId (null = full tree) and
   * install it as the current view state, refreshing labels and scale bounds.
   * Used by all five navigation methods to eliminate the repeated 5-line pattern.
   * @param {string|null} subtreeRootId
   */
  _computeAndInstallLayout(subtreeRootId) {
    // The host supplies the layout options (layoutOptionsProvider) so subtree
    // navigation lays out exactly as the host's own relayouts do.
    const { nodes, nodeMap, maxX, maxY } = computeLayoutFromGraph(
      this.graph, subtreeRootId, this.layoutOptionsProvider?.() ?? {
        clampNegativeBranches: this.clampNegativeBranches,
        collapsedCladeSpan: this._collapsedCladeSpan,
        collapsedCladeRowsFor: this.collapsedRowsResolver(),
      });
    this.nodes = nodes; this.nodeMap = nodeMap; this.maxX = maxX; this.maxY = maxY;
    this._measureLabels();
    this._updateScaleX(false);
    this._updateMinScaleY();
  }

  /** Double-click on an internal layout node id → drill into its subtree.
   *  Also accepts collapsed clade nodes (isTip=true, isCollapsed=true). */
  navigateInto(layoutNodeId) {
    const layoutNode = this.nodeMap?.get(layoutNodeId);
    if (!layoutNode || (layoutNode.isTip && !layoutNode.isCollapsed) || !layoutNode.parentId) return;

    // Capture screen position of the clicked node BEFORE layout swap.
    const px_old = this.offsetX + layoutNode.x * this.scaleX;
    const py_old = this.offsetY + layoutNode.y * this.scaleY;

    this._navStack.push(this._currentViewState());
    this._fwdStack         = [];
    this._viewSubtreeRootId = layoutNodeId;
    this._selectedTipIds.clear();
    this._mrcaNodeId = null;

    // Compute new layout rooted at this node (x = 0).
    this._computeAndInstallLayout(layoutNodeId);
    const snap = this._disableAnimations || this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    const newScaleY  = Math.max(this.minScaleY, this._targetScaleY);
    const newOffsetY = this.treePaddingTop - newScaleY;
    this._setTarget(newOffsetY, newScaleY, snap);

    // Seed the animation START so the new root appears at the old screen position.
    if (!snap) {
      const newRoot = this.nodes.find(n => !n.parentId);
      if (newRoot) {
        this.offsetX = px_old;                            // starts at old x, lerps to treePaddingLeft
        this.offsetY = py_old - newRoot.y * this.scaleY; // old scaleY still in effect
      }
      this._animating = true;
    }
    this._dirty = true;
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
    this._notifyStats();
    if (this._onNavChange) this._onNavChange(true, false);
  }

  navigateBack() {
    if (!this._navStack.length) return;

    const currentTipCount = this.maxY;

    // Remember where the current root appears on screen.
    const curRootLayout = this.nodes ? this.nodes.find(n => !n.parentId) : null;
    const px_cur = this.offsetX;   // current root is always at offsetX (world x = 0)
    const py_cur = curRootLayout ? this.offsetY + curRootLayout.y * this.scaleY : this.canvas.clientHeight / 2;
    const curRootId = curRootLayout ? curRootLayout.id : null;

    // Save the current layout's info before we replace it (needed for undo-climb seeding).
    const oldNodeMap = this.nodeMap;
    const oldOffsetX = this.offsetX;
    const oldOffsetY = this.offsetY;
    const oldScaleX  = this.scaleX;
    const oldScaleY  = this.scaleY;

    this._fwdStack.push(this._currentViewState());
    const state              = this._navStack.pop();
    this._viewSubtreeRootId  = state.subtreeRootId;
    this._selectedTipIds     = new Set(state.selectedTipIds || []);
    this._mrcaNodeId         = state.mrcaNodeId || null;

    this._computeAndInstallLayout(state.subtreeRootId);
    const snap = this._disableAnimations
      || this._shouldDisableIntroReorderBySize(currentTipCount)
      || this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    this._setTarget(state.offsetY, state.scaleY, snap);

    // Seed animation so the transition looks smooth.
    // Case A (undo drill-down): the previous layout's root exists in the
    //   restored layout — place it at its old screen position and spring in.
    // Case B (undo climb): the previous layout's root is NOT in the restored
    //   layout, but the restored subtree root IS visible in the old layout —
    //   place the new layout's root at that node's old screen position.
    if (!snap) {
      let seeded = false;
      if (curRootId) {
        const restoredNode = this.nodeMap.get(curRootId);
        if (restoredNode) {
          this.offsetX = px_cur - restoredNode.x * this.scaleX;
          this.offsetY = py_cur - restoredNode.y * this.scaleY;
          seeded = true;
        }
      }
      if (!seeded && state.subtreeRootId && oldNodeMap) {
        const subtreeInOld = oldNodeMap.get(state.subtreeRootId);
        if (subtreeInOld) {
          // Screen position of the future-root node in the OLD layout.
          const px_sub = oldOffsetX + subtreeInOld.x * oldScaleX;
          const py_sub = oldOffsetY + subtreeInOld.y * oldScaleY;
          // The new layout's root sits at world x = 0, so offsetX = px_sub.
          const newRoot = this.nodes.find(n => !n.parentId);
          this.offsetX = px_sub;
          this.offsetY = newRoot ? py_sub - newRoot.y * this.scaleY : py_sub;
        }
      }
      this._animating = true;
    }
    this._dirty = true;
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
    this._notifyStats();
    if (this._onNavChange) this._onNavChange(this._navStack.length > 0, true);
    if (this._onNodeSelectChange) this._onNodeSelectChange(this._selectedTipIds.size > 0 || !!this._mrcaNodeId);
  }

  navigateForward() {
    if (!this._fwdStack.length) return;

    const currentTipCount = this.maxY;

    // Peek at the forward state FIRST so we can find its root node in the
    // current layout (it's an internal node here, just like in navigateInto).
    const state           = this._fwdStack[this._fwdStack.length - 1];
    const fwdSubtreeRootId = state.subtreeRootId;

    const fromNode = fwdSubtreeRootId && this.nodeMap ? this.nodeMap.get(fwdSubtreeRootId) : null;
    const px_old   = fromNode ? this.offsetX + fromNode.x * this.scaleX : this.treePaddingLeft;
    const py_old   = fromNode ? this.offsetY + fromNode.y * this.scaleY : this.canvas.clientHeight / 2;

    this._navStack.push(this._currentViewState());
    this._fwdStack.pop();
    this._viewSubtreeRootId  = state.subtreeRootId;
    this._selectedTipIds     = new Set(state.selectedTipIds || []);
    this._mrcaNodeId         = state.mrcaNodeId || null;

    this._computeAndInstallLayout(fwdSubtreeRootId);
    const snap = this._disableAnimations
      || this._shouldDisableIntroReorderBySize(currentTipCount)
      || this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    this._setTarget(state.offsetY, state.scaleY, snap);

    // Mirror navigateInto: seed the animation so the new root starts at the
    // old screen position of the node we're zooming into.
    if (!snap) {
      const newRoot = this.nodes.find(n => !n.parentId);
      if (newRoot) {
        this.offsetX = px_old;
        this.offsetY = py_old - newRoot.y * this.scaleY;
      }
      this._animating = true;
    }
    this._dirty = true;
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
    this._notifyStats();
    if (this._onNavChange) this._onNavChange(true, this._fwdStack.length > 0);
    if (this._onNodeSelectChange) this._onNodeSelectChange(this._selectedTipIds.size > 0 || !!this._mrcaNodeId);
  }

  /** Jump directly to the global root, pushing the current view onto the back stack. */
  navigateHome() {
    if (!this._viewSubtreeRootId) return; // already showing the full tree

    const currentTipCount = this.maxY;

    // Capture screen position of the current subtree root (world x = 0).
    const curRootLayout = this.nodes ? this.nodes.find(n => !n.parentId) : null;
    const px_cur  = this.offsetX;
    const py_cur  = curRootLayout ? this.offsetY + curRootLayout.y * this.scaleY : this.canvas.clientHeight / 2;
    const curRootId = curRootLayout ? curRootLayout.id : null;

    this._navStack.push(this._currentViewState());
    this._fwdStack          = [];
    this._viewSubtreeRootId = null;
    this._selectedTipIds.clear();
    this._mrcaNodeId = null;

    this._computeAndInstallLayout(null);
    const snap = this._disableAnimations
      || this._shouldDisableIntroReorderBySize(currentTipCount)
      || this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    // Fit the whole tree into view.
    const newOffsetY = this.treePaddingTop - this.minScaleY;
    this._setTarget(newOffsetY, this.minScaleY, snap);

    // Seed animation: the node we were rooted at slides from its current screen
    // position to wherever it lives in the full-tree layout.
    if (!snap && curRootId) {
      const restoredNode = this.nodeMap.get(curRootId);
      if (restoredNode) {
        this.offsetX = px_cur - restoredNode.x * this.scaleX;
        this.offsetY = py_cur - restoredNode.y * this.scaleY;
      }
      this._animating = true;
    }
    this._dirty = true;
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
    this._notifyStats();
    if (this._onNavChange) this._onNavChange(this._navStack.length > 0, false);
    if (this._onNodeSelectChange) this._onNodeSelectChange(false);
  }

  /**
   * Move the view one level up the tree from the current subtree root.
   * The parent of the current subtree root becomes the new subtree root
   * (or the full tree is shown if the parent is the global root).
   * The current state is pushed onto the back stack.
   */
  navigateClimb() {
    if (!this._viewSubtreeRootId) return; // only valid in subtree view

    const currentTipCount = this.maxY;

    const nodeIdx = this.graph.origIdToIdx.get(this._viewSubtreeRootId);
    if (nodeIdx === undefined) return;

    // adjacents[0] is the ‘parent direction’ for any subtree root.
    const parentIdx = this.graph.nodes[nodeIdx].adjacents[0];
    if (parentIdx === undefined || parentIdx < 0) return;

    // Determine whether climbing reaches the global root → show full tree.
    const { nodeA, nodeB, lenA } = this.graph.root;
    const parentIsRoot = lenA === 0
      ? parentIdx === nodeA
      : parentIdx === nodeA || parentIdx === nodeB;
    const newSubtreeRootId = parentIsRoot ? null : this.graph.nodes[parentIdx].origId;

    // Capture current root screen position before installing new layout.
    const curRootLayout = this.nodes ? this.nodes.find(n => !n.parentId) : null;
    const py_cur    = curRootLayout ? this.offsetY + curRootLayout.y * this.scaleY : this.canvas.clientHeight / 2;
    const curRootId = curRootLayout ? curRootLayout.id : null;

    this._navStack.push(this._currentViewState());
    this._fwdStack          = [];
    this._viewSubtreeRootId = newSubtreeRootId;
    this._selectedTipIds.clear();
    this._mrcaNodeId = null;

    this._computeAndInstallLayout(newSubtreeRootId);
    const snap = this._disableAnimations
      || this._shouldDisableIntroReorderBySize(currentTipCount)
      || this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    const newOffsetY = this.treePaddingTop - this.minScaleY;
    this._setTarget(newOffsetY, this.minScaleY, snap);

    // Seed animation: old root slides rightward to its natural x in the new layout.
    if (!snap && curRootId) {
      const restoredNode = this.nodeMap.get(curRootId);
      if (restoredNode) {
        // x: start displaced so old root still appears at treePaddingLeft, animate to treePaddingLeft
        this._rootShiftFromX = this.treePaddingLeft - restoredNode.x * this.scaleX;
        this._rootShiftToX   = this.treePaddingLeft; // = _targetOffsetX
        this._rootShiftAlpha = 0;
        this.offsetX = this._rootShiftFromX;
        // y: old root appears at same screen y, then eases to fit-window position
        this.offsetY = py_cur - restoredNode.y * this.scaleY;
      }
      this._animating = true;
    }
    this._dirty = true;
    if (this._onLayoutChange) this._onLayoutChange(this.maxX, this._viewSubtreeRootId);
    this._notifyStats();
    if (this._onNavChange) this._onNavChange(true, false);
    if (this._onNodeSelectChange) this._onNodeSelectChange(false);
  }
  /**
   * Returns the display text for a tip node label.
   * Uses the tipLabelAnnotation value when set; falls back to node.name.
   * Handles the synthetic CAL_DATE_KEY / CAL_DATE_HPD_KEY / CAL_DATE_HPD_ONLY_KEY sentinels.
   */
  /**
   * Shared implementation for _tipLabelText / _nodeLabelText.
   * @param {object}      node           The tree node.
   * @param {string|null} key            The annotation key.
   * @param {number|null} decimalPlaces  Fixed decimal places for numeric values (null = auto).
   * @param {string|null} nameFallback   Value returned when no label can be derived.
   */
  _labelText(node, key, decimalPlaces, nameFallback) {
    if (!key) return nameFallback;

    // ── Built-in geometry-based stat keys ──────────────────────────────
    if (key === '__divergence__' || key === '__age__' || key === '__branch_length__') {
      const val = this._statValue(node, key);
      if (val == null) return nameFallback;
      const def = this._annotationSchema?.get(key);
      return formatNumericAnnotationValue(val, def, decimalPlaces, {
        autoFormatter: 'fmtValue',
        fallback: 'fixed',
        fallbackDp: 6,
      });
    }
    if (key === '__tips_below__') {
      const val = this._statValue(node, key);
      return val != null ? String(val) : nameFallback;
    }

    // ── Synthetic calendar-date labels ──────────────────────────────────
    if (key === CAL_DATE_KEY || key === CAL_DATE_HPD_KEY || key === CAL_DATE_HPD_ONLY_KEY) {
      const cal = this._calCalibration;
      if (!cal?.isActive) return nameFallback;
      const height  = this.maxX - node.x;
      const hpdKey  = this._annotationSchema?.get('height')?.group?.hpd;
      const hpd     = hpdKey ? node.annotations?.[hpdKey] : null;
      const hasHpd  = Array.isArray(hpd) && hpd.length >= 2;
      if (key === CAL_DATE_HPD_ONLY_KEY) {
        if (!hasHpd) return null;
        // hpd[0] = lower height (newer date), hpd[1] = upper height (older date)
        const dOlder = cal.heightToDateString(hpd[1], 'full', this._calDateFormat);
        const dNewer = cal.heightToDateString(hpd[0], 'full', this._calDateFormat);
        return `[${dOlder} – ${dNewer}]`;
      }
      const dateStr = cal.heightToDateString(height, 'full', this._calDateFormat);
      if (key === CAL_DATE_HPD_KEY && hasHpd) {
        const dOlder = cal.heightToDateString(hpd[1], 'full', this._calDateFormat);
        const dNewer = cal.heightToDateString(hpd[0], 'full', this._calDateFormat);
        return `${dateStr} [${dOlder} – ${dNewer}]`;
      }
      return dateStr;
    }

    const def = this._annotationSchema?.get(key);
    let val = node.annotations?.[key];
    // Synthetic base keys (e.g. 'height' promoted from 'height_mean') are not
    // stored directly on node.annotations – fall back to the mean group member.
    if ((val == null || val === '') && def?.group?.mean) {
      val = node.annotations?.[def.group.mean];
    }
    if (val == null || val === '') return nameFallback;
    if (Array.isArray(val)) return val.join(', ');
    if (typeof val === 'number') {
      if (def?.fmt && !def?.fmtValue) {
        return formatNumericAnnotationValue(val, def, decimalPlaces, {
          autoFormatter: 'fmt',
          fallback: 'string',
        });
      }
      return formatNumericAnnotationValue(val, def, decimalPlaces, {
        autoFormatter: 'fmtValue',
        fallback: 'string',
      });
    }
    return String(val);
  }

  _tipLabelText(node) {
    if (this._tipLabelsOff) return null;
    return this._labelText(node, this.tipLabelAnnotation, this._tipLabelDecimalPlaces, node.name || null);
  }

  /**
   * Get all 4 tip label texts (label 1 + extras 2-4) for a node.
   * Returns array of [text1, text2, text3, text4] where missing/off labels are null.
   */
  _tipLabelTexts(node) {
    if (this._tipLabelsOff) return [null, null, null, null];
    const texts = [
      this._labelText(node, this.tipLabelAnnotation, this._tipLabelDecimalPlaces, node.name || null),
      null, null, null
    ];
    // Add extra labels 2-4
    for (let i = 0; i < 3; i++) {
      const anno = this._tipLabelsExtra[i];
      if (anno !== 'off') {
        texts[i + 1] = this._labelText(node, anno === 'name' ? null : anno, this._tipLabelDecimalPlaces, null);
      }
    }
    return texts;
  }

  _tipLabelJoinSep(mode) {
    switch (mode) {
      case 'join-space': return ' ';
      case 'join-pipe': return '|';
      case 'join-slash': return '/';
      case 'join-underscore': return '_';
      case 'join-dash': return '-';
      default: return '';
    }
  }

  /**
   * Build render parts for tip labels.
   * Join modes are merged into the previous part on the fly.
   * Returns { parts: string[], modes: ('append'|'align')[] } where modes[i]
   * is the placement mode of parts[i+1] relative to parts[i].
   */
  _tipLabelParts(node) {
    const texts = this._tipLabelTexts(node);
    if (!texts[0]) return { parts: [], modes: [] };

    const parts = [texts[0]];
    const modes = [];
    for (let i = 1; i < 4; i++) {
      const t = texts[i];
      if (!t) continue;
      const mode = this._tipLabelsExtraLayouts?.[i - 1] ?? 'append';
      if (mode.startsWith('join-')) {
        const sep = this._tipLabelJoinSep(mode);
        parts[parts.length - 1] += `${sep}${t}`;
      } else {
        parts.push(t);
        modes.push(mode === 'align' ? 'align' : 'append');
      }
    }
    return { parts, modes };
  }

  _tipLabelCopyParts(node) {
    const pd = this._tipLabelPartData?.get(node.id) ?? this._tipLabelParts(node);
    return pd.parts?.length > 0 ? [...pd.parts] : [node.name ?? node.id ?? ''];
  }

  _tipLabelCopyName(node) {
    const parts = this._tipLabelCopyParts(node);
    return parts[0] ?? node.name ?? node.id ?? '';
  }

  /**
   * Returns the display text for an internal-node label.
   * Uses nodeLabelAnnotation to look up the annotation value on the node.
   * Handles the synthetic CAL_DATE_KEY / CAL_DATE_HPD_KEY / CAL_DATE_HPD_ONLY_KEY sentinels.
   */
  _nodeLabelText(node) {
    return this._labelText(node, this.nodeLabelAnnotation, this._nodeLabelDecimalPlaces, null);
  }

  /**
   * Returns the display text for a branch label.
   * Uses branchLabelAnnotation to look up the annotation value on the child node.
   */
  _branchLabelText(node) {
    return this._labelText(node, this.branchLabelAnnotation, this._branchLabelDecimalPlaces, null);
  }

  _measureLabels() {
    if (!this.nodes) return;
    // Only redo the expensive measureText scan when font/annotation settings or node data changes.
    const cacheKey = `${this.fontSize}|${this._tipLabelTypefaceKey ?? this._typefaceKey}|${this._tipLabelTypefaceStyle ?? this._typefaceStyle}|${this.tipLabelAnnotation ?? ''}|${this._tipLabelsExtra.join(',')}|${this._tipLabelsExtraLayouts.join(',')}|${this.tipLabelSpacing}|${this._calDateFormat}|${this._tipLabelDecimalPlaces ?? ''}|${this._nodeLabelDecimalPlaces ?? ''}|${this._tipLabelsOff ? '0' : '1'}`;
    if (this._labelCacheKey !== cacheKey) {
      const ctx = this.ctx;
      ctx.font = this._tipFont(this.fontSize);
      let max = 0;
      const widths = new Map();
      const partData = new Map();
      const segMax = [0, 0, 0, 0];
      for (const n of this.nodes) {
        if (!n.isTip) continue;
        const pd = this._tipLabelParts(n);
        if (pd.parts.length === 0) continue;
        const ws = pd.parts.map(p => ctx.measureText(p).width);
        for (let i = 0; i < ws.length; i++) {
          if (ws[i] > segMax[i]) segMax[i] = ws[i];
        }
        partData.set(n.id, { parts: pd.parts, modes: pd.modes, widths: ws });
      }
      for (const [id, pd] of partData.entries()) {
        let right = pd.widths[0] ?? 0;
        let x = 0;
        for (let i = 1; i < pd.parts.length; i++) {
          const mode = pd.modes[i - 1] ?? 'append';
          if (mode === 'align') {
            x += (segMax[i - 1] ?? 0) + this.tipLabelSpacing;
          } else {
            x += (pd.widths[i - 1] ?? 0) + this.tipLabelSpacing;
          }
          const r = x + (pd.widths[i] ?? 0);
          if (r > right) right = r;
        }
        if (right > 0) {
          widths.set(id, right);
          if (right > max) max = right;
        }
      }
      this._maxLabelWidth = max;
      this._tipLabelWidths = widths;
      this._tipLabelPartData = partData;
      this._tipLabelSegmentMax = segMax;
      this._labelCacheKey = cacheKey;
    }
    const r = this.tipRadius;
    const tipOuterR = r > 0 ? r + this.tipHaloSize : 0;
    // Count active extra shapes to determine the total label-shape width.
    const _activeExtras = [];
    if (this._tipLabelShape !== 'off') {
      for (const s of this._tipLabelShapesExtra) { if (s === 'off') break; _activeExtras.push(s); }
    }
    const shapeExtra = this._tipLabelShape !== 'off'
      ? this._tipLabelShapeMarginLeft + this._shapeSize(this._tipLabelShapeSize, this._tipLabelShape)
        + (_activeExtras.length > 0 ? this._tipLabelShapeSpacing : 0)
      : 0;
    let shapesExtraWidth = 0;
    for (let i = 0; i < _activeExtras.length; i++) {
      shapesExtraWidth += this._shapeSize(this._tipLabelShapeSize, _activeExtras[i])
        + (i < _activeExtras.length - 1 ? this._tipLabelShapeSpacing : 0);
    }
    // _labelOverhead: the fixed non-text portion added to every tip's label clearance.
    // treePaddingRight is set dynamically in _updateScaleX (= tipOuterR) and is
    // NOT included here — it is only used for the no-labels plotWNoLabels path.
    // Keep overhead in sync with _drawNodesAndLabels() label anchor:
    // baseX = tipX + outlineR, then text starts at baseX + shape offsets + tipLabelSpacing.
    this._labelOverhead = Math.max(tipOuterR, 5) + this.tipLabelSpacing + shapeExtra + shapesExtraWidth;
    this.labelRightPad  = this._maxLabelWidth + this._labelOverhead;
  }

  /**
   * Provide an axis-overhang callback used by the layout solver.
  * Callback signature: ({scaleX, offsetX, spacingLeft, spacingRight, labelRightPad, bgColor, fontSize, dpr})
   *   => {left,right,top,bottom} in CSS pixels.
   */
  setAxisDecorationOverflowProvider(fn) {
    this._axisDecorationOverflowProvider = (typeof fn === 'function') ? fn : null;
  }

  setAxisDecorationDebugProvider(fn) {
    this._axisDecorationDebugProvider = (typeof fn === 'function') ? fn : null;
  }

  /** Enable/disable layout solver debug logging. */
  setLayoutSolverDebug(enabled) {
    this._layoutSolverDebug = !!enabled;
  }

  _baseHorizontalPaddingPx() {
    const subtreeStubPx = this._viewSubtreeRootId !== null ? (this.rootStubLength ?? 0) : 0;
    return {
      // Subtree ancestry stub is a fixed UI affordance, independent of decorations.
      left: subtreeStubPx,
      right: 0,
    };
  }

  _resetDecorationOverhang() {
    const overhang = this._decorationOverhang;
    overhang.left = 0;
    overhang.right = 0;
    overhang.top = 0;
    overhang.bottom = 0;
    return overhang;
  }

  _recordDecorationOverhang(overhang, target = this._decorationOverhang) {
    if (!target) return this._decorationOverhang;
    if (!overhang) return target;
    if (overhang.left   != null) target.left   = Math.max(target.left,   Math.max(0, overhang.left));
    if (overhang.right  != null) target.right  = Math.max(target.right,  Math.max(0, overhang.right));
    if (overhang.top    != null) target.top    = Math.max(target.top,    Math.max(0, overhang.top));
    if (overhang.bottom != null) target.bottom = Math.max(target.bottom, Math.max(0, overhang.bottom));
    return target;
  }

  _treeWorldExtent() {
    const barPad = this.nodeBarsEnabled ? this._nodeBarsLeftPad() : 0;
    const stemWorld = (this._viewSubtreeRootId === null)
      ? (this.rootStemPct ?? 0) / 100 * this.maxX
      : 0;

    // Bars and root stem both extend left from x=0; take the farther one.
    const treeLeftPad = Math.max(barPad, stemWorld);
    const treeRightExt = this.maxX;

    const hasAxisLeft   = this._axisWorldLeft  != null;
    const hasAxisRight  = this._axisWorldRight != null;
    const axisDerivedLeftPad = hasAxisLeft ? Math.max(0, -this._axisWorldLeft) : 0;
    const effectiveLeftPad  = Math.max(treeLeftPad, axisDerivedLeftPad);
    const effectiveRightExt = hasAxisRight
      ? Math.max(treeRightExt, this._axisWorldRight)
      : treeRightExt;

    return {
      treeLeftPad,
      treeRightExt,
      effectiveLeftPad,
      effectiveRightExt,
      effectiveSpan: effectiveRightExt + effectiveLeftPad,
      treeSpan: treeRightExt + treeLeftPad,
    };
  }

  _computeHorizontalLayoutForPadding(decPad = null, evalScaleY = null) {
    const W = this.canvas.clientWidth;
    const pad = decPad || this._layoutDecorationPad || { left: 0, right: 0, top: 0, bottom: 0 };
    const basePad = this._baseHorizontalPaddingPx();

    const treePaddingLeft = basePad.left + Math.max(0, pad.left | 0);
    const treePaddingRight = basePad.right + Math.max(0, pad.right | 0);

    const yScale = evalScaleY ?? this._targetScaleY ?? this.scaleY;

    const ext = this._treeWorldExtent();
    const rightLimit = W - treePaddingRight;
    const plotWNoLabels = rightLimit - treePaddingLeft;

    // Tip labels are treated as decorations via _localDecorationOverflowPx(),
    // so horizontal scale fitting only uses tree rectangle + solved decoration pad.
    const targetScaleX = plotWNoLabels / ext.effectiveSpan;

    const targetOffsetX = treePaddingLeft + ext.effectiveLeftPad * targetScaleX;
    return {
      treePaddingLeft,
      treePaddingRight,
      targetScaleX,
      targetOffsetX,
      evalScaleY: yScale,
    };
  }

  _localDecorationOverflowPx(view, overhang = this._decorationOverhang) {
    const out = overhang || this._decorationOverhang;

    // Structural left inset (e.g. Node Bars / axis left extent) is already part of
    // the tree rectangle. Decorations can occupy this space before requiring extra
    // solved padding.
    const ext = this._treeWorldExtent();
    const structuralLeftPx = Math.max(0, (ext?.effectiveLeftPad ?? 0) * (view?.targetScaleX ?? this.scaleX));
    const _leftNeed = (px) => Math.max(0, px - structuralLeftPx);

    const tipOuterR = this.tipRadius > 0 ? this.tipRadius + (this.tipHaloSize ?? 0) : 0;
    const nodeOuterR = this.nodeRadius > 0 ? this.nodeRadius + (this.nodeHaloSize ?? 0) : 0;
    const barsHalfH = this.nodeBarsEnabled ? (this.nodeBarsWidth ?? 0) / 2 : 0;
    const branchStrokeHalf = Math.max(0, (this.branchWidth ?? 1) / 2);
    const outlineR = Math.max(tipOuterR, 5);
    const tipLabelSpacing = this.tipLabelSpacing ?? 3;
    const tipMaxSX = view.targetOffsetX + this.maxX * view.targetScaleX;
    const treeRightSX = tipMaxSX;
    const yScale = view.evalScaleY ?? this._targetScaleY ?? this.scaleY;

    // Core shape clearances are treated as decoration overhang (not structural margins).
    out.left = Math.max(out.left, Math.ceil(_leftNeed(nodeOuterR)));
    out.right = Math.max(out.right, Math.ceil(tipOuterR));
    const coreHalfH = Math.max(tipOuterR, nodeOuterR, barsHalfH);
    out.top = Math.max(out.top, Math.ceil(coreHalfH));
    out.bottom = Math.max(out.bottom, Math.ceil(coreHalfH));
    // Reserve half stroke width so boundary branches are not clipped.
    out.left = Math.max(out.left, Math.ceil(_leftNeed(branchStrokeHalf)));
    out.right = Math.max(out.right, Math.ceil(branchStrokeHalf));
    out.top = Math.max(out.top, Math.ceil(branchStrokeHalf));
    out.bottom = Math.max(out.bottom, Math.ceil(branchStrokeHalf));

    const labelsVisible = yScale >= this.fontSize * 0.5 || this._hypFocusScreenY !== null;
    const tipLabelsShown = labelsVisible && !this._tipLabelsOff;
    if (tipLabelsShown) {
      // textBaseline='middle': reserve half text box above/below the tip row.
      const tipLabelHalfH = Math.max(0, Math.ceil(this.fontSize / 2 + 2));
      out.top = Math.max(out.top, tipLabelHalfH);
      out.bottom = Math.max(out.bottom, tipLabelHalfH);
    }

    if (this._tipLabelShape !== 'off') {
      // Tip-label shapes are drawn even when labels are dense/hidden.
      const activeShapes = [this._tipLabelShape];
      for (const s of (this._tipLabelShapesExtra ?? [])) {
        if (s === 'off') break;
        activeShapes.push(s);
      }
      let maxShapeHalfH = 0;
      for (const shape of activeShapes) {
        const sh = this._shapeSize(this._tipLabelShapeSize, shape);
        const halfH = (shape === 'block') ? Math.ceil(yScale / 2) : Math.ceil(sh / 2);
        if (halfH > maxShapeHalfH) maxShapeHalfH = halfH;
      }
      out.top = Math.max(out.top, maxShapeHalfH);
      out.bottom = Math.max(out.bottom, maxShapeHalfH);
    }

    if (tipLabelsShown && this._tipLabelWidths?.size > 0) {
      if (this.tipLabelAlign === 'off') {
        const overhead = this._labelOverhead ?? (this.labelRightPad - this._maxLabelWidth);
        let maxOver = 0;
        for (const n of this.nodes || []) {
          if (!n?.isTip) continue;
          const lw = this._tipLabelWidths.get(n.id) ?? 0;
          if (lw <= 0) continue;
          const nx = this._introFinalX ? (this._introFinalX.get(n.id) ?? n.x) : n.x;
          const dxFromRightTip = (nx - this.maxX) * view.targetScaleX;
          const over = dxFromRightTip + overhead + lw;
          if (over > maxOver) maxOver = over;
        }
        out.right = Math.max(out.right, Math.ceil(Math.max(0, maxOver)));
      } else {
        // In aligned/connector modes all tips share the right-side label column.
        out.right = Math.max(out.right, Math.ceil(this.labelRightPad ?? 0));
      }
    }

    if (this.nodeLabelAnnotation) {
      const fs = this.nodeLabelFontSize ?? this.fontSize;
      const sp = this.nodeLabelSpacing ?? 0;
      // Estimate horizontal overflow by sampling visible candidate labels.
      let maxNodeLabelW = 0;
      let maxNodeLabelLeftOverflow = 0;
      let maxNodeLabelRightOverflow = 0;
      const sample = this._vInner?.length ? this._vInner : this.nodes;
      const sampleLimit = Math.min(sample?.length ?? 0, 200);
      if (sampleLimit > 0) {
        const ctx = this.ctx;
        ctx.save();
        ctx.font = this._font(fs, this._nodeLabelTypefaceKey, this._nodeLabelTypefaceStyle);
        const sxScale = view.targetScaleX;
        const maxTipSX = this.maxX * sxScale;
        const anchorGap = (this.nodeRadius ?? 0) + sp;
        let nSeen = 0;
        for (const n of sample) {
          if (!n || n.isTip) continue;
          if (!this._passesFilter(this._nodeLabelsFilterId, n)) continue;
          const t = this._nodeLabelText(n);
          if (!t) continue;
          const w = ctx.measureText(t).width;
          if (w > maxNodeLabelW) maxNodeLabelW = w;
          const nodeSX = (n.x ?? 0) * sxScale;
          // Left labels anchor at nodeX - anchorGap and extend by text width to the left.
          const leftOverflow = Math.max(0, w + anchorGap - nodeSX);
          if (leftOverflow > maxNodeLabelLeftOverflow) maxNodeLabelLeftOverflow = leftOverflow;
          // Right labels anchor at nodeX + anchorGap and extend by text width to the right.
          const rightOverflow = Math.max(0, nodeSX + anchorGap + w - maxTipSX);
          if (rightOverflow > maxNodeLabelRightOverflow) maxNodeLabelRightOverflow = rightOverflow;
          nSeen++;
          if (nSeen >= sampleLimit) break;
        }
        ctx.restore();
      }
      if (this.nodeLabelPosition === 'above-left' || this.nodeLabelPosition === 'below-left') {
        out.left = Math.max(out.left, Math.ceil(_leftNeed(maxNodeLabelLeftOverflow)));
      }
      if (this.nodeLabelPosition === 'right') {
        out.right = Math.max(out.right, Math.ceil(maxNodeLabelRightOverflow));
      }
      if (this.nodeLabelPosition === 'above-left') {
        out.top = Math.max(out.top, Math.ceil(fs + sp));
      } else if (this.nodeLabelPosition === 'below-left') {
        out.bottom = Math.max(out.bottom, Math.ceil(fs + sp));
      }
    }

    if (this.branchLabelAnnotation) {
      const fs = this.branchLabelFontSize ?? this.fontSize;
      let maxBranchW = 0;
      const sample = this._vAll?.length ? this._vAll : this.nodes;
      const sampleLimit = Math.min(sample?.length ?? 0, 240);
      if (sampleLimit > 0) {
        const ctx = this.ctx;
        ctx.save();
        ctx.font = this._font(fs, this._branchLabelTypefaceKey, this._branchLabelTypefaceStyle);
        let nSeen = 0;
        for (const n of sample) {
          if (!n || !n.parentId) continue;
          if (!this._passesFilter(this._branchLabelsFilterId, n)) continue;
          const t = this._branchLabelText(n);
          if (!t) continue;
          const w = ctx.measureText(t).width;
          if (w > maxBranchW) maxBranchW = w;
          nSeen++;
          if (nSeen >= sampleLimit) break;
        }
        ctx.restore();
      }
      const half = Math.ceil(maxBranchW / 2);
      out.left = Math.max(out.left, Math.ceil(_leftNeed(half)));
      out.right = Math.max(out.right, half);
      const v = Math.ceil((this.branchLabelFontSize ?? fs) + (this.branchLabelSpacing ?? 0));
      out.top = Math.max(out.top, v);
      out.bottom = Math.max(out.bottom, v);
    }

    // Clade highlight envelopes can extend beyond the tree rectangle.
    if (this._cladeHighlights?.size) {
      const pad = this.cladeHighlightPadding ?? 0;
      const sw2 = (this.cladeHighlightStrokeWidth ?? 1) / 2;
      const shapeW = (() => {
        if (this._tipLabelShape === 'off') return 0;
        let w = (this._tipLabelShapeMarginLeft ?? 0) + this._shapeSize(this._tipLabelShapeSize, this._tipLabelShape);
        const extra = [];
        for (const s of (this._tipLabelShapesExtra ?? [])) { if (s === 'off') break; extra.push(s); }
        if (extra.length > 0) w += this._tipLabelShapeSpacing ?? 0;
        for (let i = 0; i < extra.length; i++) {
          w += this._shapeSize(this._tipLabelShapeSize, extra[i]);
          if (i < extra.length - 1) w += this._tipLabelShapeSpacing ?? 0;
        }
        return w;
      })();

      out.left = Math.max(out.left, Math.ceil(_leftNeed(pad + sw2)));
      out.top = Math.max(out.top, Math.ceil(pad + sw2));
      out.bottom = Math.max(out.bottom, Math.ceil(pad + sw2));

      const rm = this.cladeHighlightRightEdge;
      if (rm === 'atLabels') {
        out.right = Math.max(out.right, Math.ceil(outlineR + sw2));
      } else if (rm === 'atLabelsRight') {
        out.right = Math.max(out.right, Math.ceil(sw2));
      } else if (rm === 'atTips' || rm === 'outlineTips') {
        out.right = Math.max(out.right, Math.ceil(outlineR + pad + sw2));
      } else {
        out.right = Math.max(out.right, Math.ceil(outlineR + tipLabelSpacing + shapeW + pad + sw2));
      }
    }

    const hasCollapsedNodes = (this.nodes || []).some(n => !!n?.isCollapsed);
    if (this._collapsedCladeFontSize && hasCollapsedNodes) {
      const c = Math.ceil(this._collapsedCladeFontSize * 0.8);
      out.top = Math.max(out.top, c);
      out.bottom = Math.max(out.bottom, c);

      // How far circle / square / triangle shapes reach past the rightmost tip
      // (0 for clade triangles).  The aligned label column is shifted by this much.
      const ccOver  = this._collapsedShapeOverhangPx(view.targetScaleX);
      const aligned = this.tipLabelAlign && this.tipLabelAlign !== 'off';
      out.right = Math.max(out.right, ccOver);
      if (aligned && tipLabelsShown && this._tipLabelWidths?.size > 0) {
        out.right = Math.max(out.right, Math.ceil(this.labelRightPad ?? 0) + ccOver);
      }

      if (!this._tipLabelsOff && this.tipLabelAnnotation === null) {
        // Clade labels (Name / "N tips") are drawn whenever the shape is tall
        // enough, even when ordinary tip labels are hidden, so reserve the room
        // each one needs from where it is actually drawn.
        const ctx = this.ctx;
        ctx.save();
        ctx.font = this._font(this._collapsedCladeFontSize, this._collapsedCladeTypefaceKey, this._collapsedCladeTypefaceStyle);
        const overhead = this._labelOverhead ?? (outlineR + tipLabelSpacing);
        let maxEnd = 0;
        for (const n of this._collapsedNodes()) {
          if (this._collapsedShowsTipLabels(n)) continue;   // per-tip labels: covered by tip-label padding
          const t = n.annotations?.Name?.trim() || `${n.collapsedRealTips} tips`;
          if (!t) continue;
          const w = ctx.measureText(t).width;
          const start = aligned
            ? ccOver + overhead
            : (this._collapsedShapeWX(n) - this.maxX) * view.targetScaleX + this._collapsedShapeHalf(n) + (overhead - outlineR);
          if (start + w > maxEnd) maxEnd = start + w;
        }
        ctx.restore();
        out.right = Math.max(out.right, Math.ceil(maxEnd));
      }

      // Circle / square / triangle shapes: reserve only what each shape actually
      // needs beyond the tree rectangle, given where it sits.
      if ((this._collapsedCladeShape ?? 'triangle') !== 'triangle') {
        // Top / bottom: a shape only needs padding when it is close enough to the
        // first / last row to stick out.  Solved self-consistently at the
        // fit-to-window scale, since the padding itself changes that scale.
        const edge = (this._collapsedCladeStrokeWidth ?? 1) / 2 + (this._collapsedCladeHaloSize ?? this.tipHaloSize ?? 0);
        const H    = this.canvas.clientHeight;
        const span = this._tipRowSpan();
        const maxY = this.maxY || 1;
        const cc   = this._collapsedNodes();
        const top0 = out.top, bot0 = out.bottom;
        let top = top0, bot = bot0;
        for (let iter = 0; iter < 8; iter++) {
          const s = Math.max(0, H - top - bot) / span;
          let t = top0, b = bot0;
          for (const n of cc) {
            const hh = this._collapsedShapeHalfHeight(this._collapsedShapeHalf(n)) + edge;
            // Use the row the node is heading for while a reorder is animating.
            const y  = this._reorderToY?.get(n.id) ?? n.y;
            if (!Number.isFinite(y)) continue;
            t = Math.max(t, Math.ceil(hh - (y - 1) * s));
            b = Math.max(b, Math.ceil(hh - (maxY - y) * s));
          }
          if (t <= top && b <= bot) break;
          top = Math.max(top, t); bot = Math.max(bot, b);
        }
        out.top = top; out.bottom = bot;
      }
    }

    return out;
  }

  _measureDecorationOverflowPx(view) {
    const overhang = this._resetDecorationOverhang();
    this._localDecorationOverflowPx(view, overhang);
    if (this._axisDecorationOverflowProvider) {
      this._axisDecorationOverflowProvider({
        scaleX: view.targetScaleX,
        offsetX: view.targetOffsetX,
        spacingLeft: view.treePaddingLeft,
        spacingRight: view.treePaddingRight,
        labelRightPad: this.labelRightPad,
        bgColor: this.bgColor,
        dpr: this.dpr,
      }, overhang);
    }
    this._axisDecorationDebugStats = this._axisDecorationDebugProvider
      ? (this._axisDecorationDebugProvider() || null)
      : null;
    return { ...overhang };
  }

  _solveDecorationPadding(evalScaleY = null) {
    if (!this._layoutSolverEnabled || !this.nodes) return this._layoutDecorationPad;

    // Always start from zero so iterations approach the fixed point from below.
    // Because f(pad) = measuredOverflow(layout(pad)) is monotonically decreasing,
    // warm-starting from a previously-large pad causes the sequence to oscillate
    // (0 → large → small → large …) rather than converging in a small number of
    // steps.  Starting from zero lets the sequence grow monotonically toward the
    // true minimum on the first step and converge in a few alternating steps after.
    let pad = { left: 0, right: 0, top: 0, bottom: 0 };
    let prevPad = null;

    let iterCount = 0;
    for (let i = 0; i < this._layoutSolverMaxIter; i++) {
      iterCount = i + 1;
      const view = this._computeHorizontalLayoutForPadding(pad, evalScaleY);
      const over = this._measureDecorationOverflowPx(view);
      const next = {
        left:   Math.max(0, Math.ceil(over.left   || 0)),
        right:  Math.max(0, Math.ceil(over.right  || 0)),
        top:    Math.max(0, Math.ceil(over.top    || 0)),
        bottom: Math.max(0, Math.ceil(over.bottom || 0)),
      };
      if (next.left === pad.left && next.right === pad.right &&
          next.top === pad.top && next.bottom === pad.bottom) {
        return next;
      }
      prevPad = pad;
      pad = next;
    }

    // Not fully converged: the iteration is oscillating around the fixed point.
    // Taking max(lastTwo) per side guarantees the decorations fit in the padding
    // (safe side of the oscillation = the larger value).
    if (this._layoutSolverDebug) {
      console.warn('[TreeRenderer.layoutSolver] decoration padding did not converge after', iterCount, 'iterations – using safe max of last two values', { padding: pad, prevPad });
    }
    if (prevPad) {
      return {
        left:   Math.max(pad.left,   prevPad.left),
        right:  Math.max(pad.right,  prevPad.right),
        top:    Math.max(pad.top,    prevPad.top),
        bottom: Math.max(pad.bottom, prevPad.bottom),
      };
    }
    return pad;
  }

  /** Recompute scaleX so the tree always fills the full viewport width.
   *  immediate=true (default) snaps instantly; false animates via _targetScaleX. */
  _updateScaleX(immediate = true) {
    const evalScaleY = this._targetScaleY ?? this.scaleY;
    this._layoutDecorationPad = this._solveDecorationPadding(evalScaleY);
    this._layoutSolvedScaleY = evalScaleY;
    const view = this._computeHorizontalLayoutForPadding(this._layoutDecorationPad, evalScaleY);

    this.treePaddingLeft  = view.treePaddingLeft;
    this.treePaddingRight = view.treePaddingRight;
    this._targetScaleX    = view.targetScaleX;
    this._targetOffsetX   = view.targetOffsetX;
    if (immediate) {
      this.scaleX  = this._targetScaleX;
      this.offsetX = this._targetOffsetX;
    } else {
      this._animating = true;
    }
  }

  /**
   * Return the number of world-units by which node bars or whiskers extend to
   * the LEFT of the root (worldX < 0).  Used to add left padding for the scale.
   */
  _nodeBarConfigs(heightDef) {
    const primaryKey = this.nodeBarsHpdKey ?? heightDef?.group?.hpd ?? heightDef?.group?.curve;
    const out = [];
    if (primaryKey) {
      out.push({
        hpdKey: primaryKey,
        clipTo: this.nodeBarsClipTo ?? null,
        width: this.nodeBarsWidth,
        color: this.nodeBarsColor,
        fillOpacity: this.nodeBarsFillOpacity,
        strokeOpacity: this.nodeBarsStrokeOpacity,
      });
    }
    for (let i = 0; i < 3; i += 1) {
      const key = this.nodeBarsExtraHpdKeys?.[i];
      if (!key) continue;
      out.push({
        hpdKey: key,
        clipTo: this.nodeBarsExtraClipTo?.[i] ?? null,
        width: +this.nodeBarsExtraWidths?.[i] || 6,
        color: this.nodeBarsExtraColors?.[i] || '#2aa198',
        fillOpacity: this.nodeBarsExtraFillOpacities?.[i] != null ? +this.nodeBarsExtraFillOpacities[i] : 0.22,
        strokeOpacity: this.nodeBarsExtraStrokeOpacities?.[i] != null ? +this.nodeBarsExtraStrokeOpacities[i] : 0.55,
      });
    }
    return out;
  }

  _nodeBarsLeftPad() {
    if (!this.nodes || !this._annotationSchema) return 0;
    const heightDef = this._annotationSchema.get('height');
    const configs = this._nodeBarConfigs(heightDef);
    if (!configs.length) return 0;
    const rangeKey = (this.nodeBarsRange && heightDef?.group?.range) ? heightDef.group.range : null;
    const upperBoundForValue = (value, clipValue = null) => {
      if (!Array.isArray(value) || value.length === 0) return null;
      if (Array.isArray(value[0])) {
        let max = -Infinity;
        for (const pt of value) {
          if (!Array.isArray(pt) || pt.length < 2) continue;
          const x = +pt[0];
          if (Number.isFinite(x) && x > max) max = x;
        }
        if (Array.isArray(clipValue) && clipValue.length >= 2) {
          const clipHi = +clipValue[1];
          if (Number.isFinite(clipHi)) max = Math.min(max, clipHi);
        }
        return max === -Infinity ? null : max;
      }
      const upper = +value[1];
      if (!Number.isFinite(upper)) return null;
      if (Array.isArray(clipValue) && clipValue.length >= 2) {
        const clipHi = +clipValue[1];
        if (Number.isFinite(clipHi)) return Math.min(upper, clipHi);
      }
      return upper;
    };
    // Use the absolute height of the layout root as the reference for HPD values.
    // For the full tree this equals this.maxX (min tip height = 0).
    // For subtrees not containing the most-recent tip, heightRef > this.maxX,
    // which gives the correct left-overflow amount and keeps bars aligned with nodes.
    const heightRef = this._rootHeightRef();
    let maxLeftward = 0;
    for (const node of this.nodes) {
      if (node.isTip) continue;
      for (const cfg of configs) {
        // HPD / KDE upper bound (larger height = further left)
        const annot = node.annotations?.[cfg.hpdKey];
        const clipAnnot = cfg.clipTo ? node.annotations?.[cfg.clipTo] : null;
        const upper = upperBoundForValue(annot, clipAnnot);
        if (upper != null) {
          const excess = upper - heightRef;
          if (excess > maxLeftward) maxLeftward = excess;
        }
      }
      // Range outer bound (whiskers)
      if (rangeKey) {
        const range = node.annotations?.[rangeKey];
        if (Array.isArray(range) && range.length >= 2) {
          const excess = range[1] - heightRef;
          if (excess > maxLeftward) maxLeftward = excess;
        }
      }
    }
    return maxLeftward;
  }

  /**
   * The absolute height of the current layout root.
   * For the full tree this equals this.maxX (when min tip height = 0).
   * For a subtree that does not contain the most-recent tip of the full dataset
   * this is greater than this.maxX by the minimum tip height in the subtree.
   * HPD / height annotations are always in absolute-height units, so use this
   * as the reference when converting hpd → world-x to keep bars aligned with nodes.
   */
  _rootHeightRef() {
    const root = this.nodes?.[0];
    return (root && this._globalHeightMap)
      ? (this._globalHeightMap.get(root.id) ?? this.maxX)
      : this.maxX;
  }

  /** Vertical span of the tree rectangle in tip-row units. */
  _tipRowSpan() {
    return Math.max(1, (this.maxY || 1) - 1);
  }

  /**
   * Pixel overhead (px) needed above/below the first/last tip row to keep
   * shapes, node bars, and branch labels within the canvas bounds.
   */
  _vertOverheadPx() {
    // Vertical clearance is solved by _layoutDecorationPad; keep structural overhead at zero.
    return 0;
  }

  /** Recompute the minimum scaleY (tree fits the viewport vertically). */
  _updateMinScaleY() {
    const H = this.canvas.clientHeight;
    const evalScaleY = this._targetScaleY ?? this.scaleY;
    if (!Number.isFinite(this._layoutSolvedScaleY) || Math.abs(this._layoutSolvedScaleY - evalScaleY) > 1e-6) {
      this._layoutDecorationPad = this._solveDecorationPadding(evalScaleY);
      this._layoutSolvedScaleY = evalScaleY;
    }
    // Reserve pixel margins for shapes and labels above/below the tip rows.
    // Setting treePaddingTop/Bottom ensures all callers (fitToWindow,
    // _clampedOffsetY, setData, etc.) automatically preserve this margin.
    const extra = this._vertOverheadPx();
    this.treePaddingTop    = extra + (this._layoutDecorationPad?.top ?? 0);
    this.treePaddingBottom = extra + (this._layoutDecorationPad?.bottom ?? 0);
    // Strict mode: no extra fit safety margin beyond solved decoration overflow.
    const fitSafetyPx = 0;
    const plotH = Math.max(0, H - this.treePaddingTop - this.treePaddingBottom - fitSafetyPx);
    // The tree rectangle spans tip rows 1 … maxY; decorations live in padding.
    this.minScaleY = plotH / this._tipRowSpan();
  }

  /**
   * Called after any change that affects _vertOverheadPx() (shape/halo sizes,
   * node bars width). Preserves the current vertical zoom factor:
   *   - If at fit-to-window (zoomRatio ≈ 1), refits to the new minScaleY.
   *   - If zoomed in, keeps the same ratio relative to the new minScaleY.
   * Mirrors the pattern used in _resize().
   */
  _applyOverheadChange() {
    const zoomRatio = this.minScaleY > 0 ? this._targetScaleY / this.minScaleY : 1;
    this._updateScaleX();
    this._updateMinScaleY();
    let newScaleY = Math.max(this.minScaleY, this.minScaleY * zoomRatio);
    this._setTarget(this._targetOffsetY, newScaleY, /*immediate*/ true);
    // The padding was solved at the previous zoom; solve once more at the scale
    // just landed on so the view settles in this step rather than a later one.
    this._updateScaleX();
    this._updateMinScaleY();
    newScaleY = Math.max(this.minScaleY, this.minScaleY * zoomRatio);
    if (Math.abs(newScaleY - this._targetScaleY) > 1e-6) {
      this._setTarget(this._targetOffsetY, newScaleY, /*immediate*/ true);
    }
  }

  // _clampOffsetY is replaced by _clampedOffsetY (pure) + _setTarget.

  fitToWindow(immediate = false) {
    if (!this.nodes) return;
    this._fitLabelsMode = false;
    this._updateMinScaleY();
    if (!immediate && this._shouldDisableIntroReorderBySize(this.maxY)) immediate = true;
    const firstMinScaleY = this.minScaleY;
    const newOffsetY = this.treePaddingTop - firstMinScaleY;
    // Set _targetScaleY BEFORE calling _updateScaleX so that the label-
    // visibility check inside _updateScaleX evaluates the landing zoom level
    // (minScaleY) rather than the current mid-animation scaleY.
    this._setTarget(newOffsetY, firstMinScaleY, immediate);
    this._updateScaleX(immediate);

    // Refine once at the actual landing scale. On very large trees this avoids
    // slight under-fit when the first pass used stale target zoom state.
    this._updateMinScaleY();
    if (Math.abs(this.minScaleY - firstMinScaleY) > 1e-6) {
      const refinedOffsetY = this.treePaddingTop - this.minScaleY;
      this._setTarget(refinedOffsetY, this.minScaleY, immediate);
      this._updateScaleX(immediate);
    }

    this._dirty = true;
  }

  /**
   * Zoom to the level where consecutive tip labels no longer overlap.
   * Each tip occupies 1 world unit; we need at least (fontSize + 2) screen px per unit.
   *
   * If the hyperbolic lens is active the lens focus becomes the vertical midpoint
   * of the new view, then the lens is dismissed.
   */
  fitLabels() {
    if (!this.nodes) return;
    this._fitLabelsMode = true;
    this._updateMinScaleY();
    const snap = this._shouldDisableIntroReorderBySize(this.maxY);
    if (snap) this._updateScaleX(true);
    const labelScaleY = this.fontSize + 2;   // px per world unit – labels just clear each other
    const firstScaleY = Math.max(this.minScaleY, labelScaleY);
    const H           = this.canvas.clientHeight;
    // If the lens is active, use its focus position as the zoom pivot so the
    // region the user was inspecting ends up centred in the view.
    const lensActive   = this._hypFocusScreenY !== null && this._hypTarget !== 0;
    const pivotScreenY = lensActive ? this._hypFocusScreenY : H / 2;
    const centreWorldY = this._worldYfromScreen(pivotScreenY);
    const firstOffsetY = H / 2 - centreWorldY * firstScaleY;
    this._setTarget(firstOffsetY, firstScaleY, /*immediate*/ snap);
    this._updateScaleX(snap);

    // Re-solve decoration padding at the landing fit-labels scale. Top/bottom
    // overhang can increase once labels and shapes become visible.
    this._updateMinScaleY();
    const refinedScaleY = Math.max(this.minScaleY, labelScaleY);
    const refinedOffsetY = this._clampedOffsetY(this._targetOffsetY, refinedScaleY);
    if (Math.abs(refinedScaleY - this._targetScaleY) > 1e-6 ||
        Math.abs(refinedOffsetY - this._targetOffsetY) > 1e-6) {
      this._setTarget(refinedOffsetY, refinedScaleY, /*immediate*/ snap);
      this._updateScaleX(snap);
    }

    if (lensActive) {
      this._hypTarget = 0;   // animated fade-out; focus Y cleared when strength reaches 0
      if (this.onHypDeactivate) this.onHypDeactivate();
    }
    this._dirty = true;
  }

  zoomIn() {
    if (!this.nodes) return;
    this._fitLabelsMode = false;
    const centerY = this.canvas.clientHeight / 2;
    const snap = this._shouldDisableIntroReorderBySize(this.maxY);
    this._setTarget(this._targetOffsetY, this._targetScaleY * 1.5, snap, centerY);
  }

  zoomOut() {
    if (!this.nodes) return;
    this._fitLabelsMode = false;
    const centerY = this.canvas.clientHeight / 2;
    const snap = this._shouldDisableIntroReorderBySize(this.maxY);
    this._setTarget(this._targetOffsetY, this._targetScaleY / 1.5, snap, centerY);
  }

  /** Expand the flat centre zone of the hyperbolic lens by one row. */
  hypMagUp() {
    // For very large trees, avoid animated intro/fits (costly per-frame redraw).
    // Snap directly to a true fit-to-window state on first load.
    this._hypMagMult = Math.max(0, this._hypMagMult - 1);
    this._dirty = true;
  }

  /**
   * Render the full tree (fit-to-window) into an OffscreenCanvas at the given
   * CSS pixel dimensions.  The entire tree is drawn unclipped.
   * Does NOT mutate any persistent rendering state.
   *
   * @param {OffscreenCanvas} offscreenCanvas  target canvas (width × height in physical px)
   * @param {number} targetW   CSS-pixel width  of the canvas
   * @param {number} targetH   CSS-pixel height of the canvas
   */
  renderFull(offscreenCanvas, targetW, targetH, skipBg = false) {
    if (!this.nodes) return;
    // Stash current rendering state.
    const s_ctx = this.ctx, s_canvas = this.canvas;
    const s_sx = this.scaleX, s_ox = this.offsetX;
    const s_sy = this.scaleY, s_oy = this.offsetY;
    const s_padL = this.treePaddingLeft,  s_padR = this.treePaddingRight;
    const s_padT = this.treePaddingTop,   s_padB = this.treePaddingBottom;
    const s_hyp = this._hypFocusScreenY;
    const s_str = this._hypStrength;
    const s_dpr = this.dpr;
    const s_pendingW = this._pendingBitmapW;
    const s_pendingH = this._pendingBitmapH;
    this._hypFocusScreenY = null;  // no fisheye distortion in exports
    this._hypStrength     = 0;

    // Install temporary canvas dimensions before solving decoration padding,
    // so export layout uses the same solver semantics as on-screen rendering.
    this.canvas = { clientWidth: targetW, clientHeight: targetH, width: targetW, height: targetH };
    this.dpr = 1;

    // Solve decoration padding for the export canvas. Iterate a few times because
    // label visibility/overflow can depend on the resulting vertical scale.
    let sy = Math.max(0, (targetH - (this.treePaddingTop + this.treePaddingBottom)) / this._tipRowSpan());
    let pad = this._layoutDecorationPad || { left: 0, right: 0, top: 0, bottom: 0 };
    for (let i = 0; i < 3; i++) {
      pad = this._solveDecorationPadding(sy);
      const top = Math.max(0, pad.top | 0);
      const bottom = Math.max(0, pad.bottom | 0);
      const plotH = Math.max(1, targetH - top - bottom);
      sy = plotH / this._tipRowSpan();
    }
    const view = this._computeHorizontalLayoutForPadding(pad, sy);
    this.treePaddingLeft = view.treePaddingLeft;
    this.treePaddingRight = view.treePaddingRight;
    this.treePaddingTop = Math.max(0, pad.top | 0);
    this.treePaddingBottom = Math.max(0, pad.bottom | 0);

    const sx = view.targetScaleX;
    const ox = view.targetOffsetX;
    const oy = this.treePaddingTop - sy;

    // Install temporary state pointing at the offscreen canvas.
    this.ctx = offscreenCanvas.getContext('2d');
    this.scaleX = sx;  this.offsetX = ox;
    this.scaleY = sy;  this.offsetY = oy;
    this._skipBg = skipBg;

    this._draw();

    this._skipBg = false;
    // Restore.
    this.ctx    = s_ctx;  this.canvas = s_canvas;
    this.dpr    = s_dpr;
    this.scaleX = s_sx;   this.offsetX = s_ox;
    this.scaleY = s_sy;   this.offsetY = s_oy;
    this.treePaddingLeft = s_padL; this.treePaddingRight = s_padR;
    this.treePaddingTop  = s_padT; this.treePaddingBottom = s_padB;
    this._hypFocusScreenY = s_hyp;
    this._hypStrength     = s_str;
    this._pendingBitmapW  = s_pendingW;
    this._pendingBitmapH  = s_pendingH;
  }

  /**
   * Render the current viewport to an OffscreenCanvas without switching
   * scale/offset (used for transparent PNG export).
   */
  renderViewToOffscreen(oc, skipBg = false) {
    if (!this.nodes) return;
    const s_ctx = this.ctx, s_canvas = this.canvas;
    const s_hyp = this._hypFocusScreenY;
    const s_str = this._hypStrength;
    const s_dpr = this.dpr;
    const s_pendingW = this._pendingBitmapW;
    const s_pendingH = this._pendingBitmapH;
    this._hypFocusScreenY = null;  // no fisheye in viewport exports
    this._hypStrength     = 0;
    const W = s_canvas.clientWidth, H = s_canvas.clientHeight;
    this.ctx    = oc.getContext('2d');
    // Offscreen export dimensions are already physical pixels: draw 1:1.
    this.dpr    = 1;
    this.canvas = { clientWidth: W, clientHeight: H, width: W, height: H };
    this._skipBg = skipBg;
    this._draw();
    this._skipBg = false;
    this.ctx    = s_ctx;
    this.canvas = s_canvas;
    this.dpr    = s_dpr;
    this._hypFocusScreenY = s_hyp;
    this._hypStrength     = s_str;
    this._pendingBitmapW  = s_pendingW;
    this._pendingBitmapH  = s_pendingH;
  }

  /**
   * Compute the clamped offsetY for a given scaleY and desired raw offsetY.
   * Does NOT mutate state.
   */
  _clampedOffsetY(offsetY, scaleY) {
    const H = this.canvas.clientHeight;
    const maxOY = this.treePaddingTop - scaleY;
    const minOY = (H - this.treePaddingBottom) - this.maxY * scaleY;
    if (minOY > maxOY) return (minOY + maxOY) / 2; // tree fits – centre it
    return Math.min(maxOY, Math.max(minOY, offsetY));
  }

  /**
   * Set animation targets (and optionally apply immediately).
   * @param {number} offsetY  desired raw offsetY
   * @param {number} scaleY   desired scaleY
   * @param {boolean} immediate  if true, snap with no animation
   * @param {number|null} pivotScreenY  screen-y to hold fixed during zoom
   */
  _setTarget(offsetY, scaleY, immediate = false, pivotScreenY = null) {
    const newScaleY = Math.max(this.minScaleY, scaleY);

    // If a zoom pivot was supplied, recompute offsetY to keep that world-y fixed.
    let newOffsetY = offsetY;
    if (pivotScreenY !== null) {
      const worldY = (pivotScreenY - this._targetOffsetY) / this._targetScaleY;
      newOffsetY   = pivotScreenY - worldY * newScaleY;
    }

    this._targetScaleY  = newScaleY;
    this._targetOffsetY = this._clampedOffsetY(newOffsetY, newScaleY);

    if (immediate || this._disableAnimations) {
      this.scaleY  = this._targetScaleY;
      this.offsetY = this._targetOffsetY;
      this._animating = false;
    } else {
      this._animating = true;
    }
    this._dirty = true;
  }

  // X is anchored to offsetX (animated during navigation, otherwise == treePaddingLeft).
  _wx(worldX) { return this.offsetX + worldX * this.scaleX; }

  /** World Y → screen Y, with animated hyperbolic fisheye blend. */
  _wy(worldY) {
    const sy = this.offsetY + worldY * this.scaleY;
    if (this._hypFocusScreenY === null || this._hypStrength <= 0) return sy;
    const distorted = this._fisheyeScreenY(sy);
    if (this._hypStrength >= 1) return distorted;
    return sy + (distorted - sy) * this._hypStrength;
  }

  _worldYfromScreen(sy) { return (sy - this.offsetY) / this.scaleY; }
  _worldXfromScreen(sx) { return (sx - this.offsetX) / this.scaleX; }

  /**
   * Apply hyperbolic fisheye distortion to a linear screen-Y value.
   *
   * The lens has three zones:
   *   • Flat centre  (|d| ≤ W): uniform expansion at peak magFactor.
   *   • Outer zones  (|d| > W): Möbius-form falloff that smoothly
   *     continues from the flat zone and clamps the tree to its bounds.
   *
   * magFactor is capped at the "fit labels" level so the peak spacing never
   * exceeds what Fit Labels would produce.  _hypMagMult controls how many
   * rows wide the flat centre zone is (0 = pure hyperbolic, no flat section).
   */
  _fisheyeScreenY(sy) {
    const cy        = this._hypFocusScreenY;
    // Peak magnification = fit-labels level (capped)
    const magFactor = Math.max(1, (this.fontSize + 2) / this.scaleY);
    if (magFactor <= 1) return sy;  // already at or above fit-labels zoom

    const d      = sy - cy;
    const sy_top = this.offsetY + this.scaleY;
    const sy_bot = this.offsetY + this.maxY * this.scaleY;

    // Asymmetric flat-zone half-widths: clamped so the flat section can never
    // push output beyond the tree bounds (available_space / magFactor).
    const W_req   = this._hypMagMult * this.scaleY;
    const W_above = Math.min(W_req, Math.max(0, cy - sy_top) / magFactor);
    const W_below = Math.min(W_req, Math.max(0, sy_bot - cy) / magFactor);
    const W       = d < 0 ? W_above : W_below;

    // ── Flat centre zone ──
    if (Math.abs(d) <= W) return cy + d * magFactor;

    // ── Outer hyperbolic zone ──
    // Maps x = |d|-W ∈ [0,D] → y ∈ [0,D_out] via y = b·m·x/(b+x)
    const sign  = d > 0 ? 1 : -1;
    const x     = Math.abs(d) - W;
    const D     = (d > 0 ? sy_bot - cy : cy - sy_top) - W;
    const D_out = D - W * (magFactor - 1);  // remaining output span
    if (D_out <= 0) return d > 0 ? sy_bot : sy_top;  // flat zone fills window

    const b = D * D_out / ((magFactor - 1) * (D + W));
    const y = b * magFactor * x / (b + x);
    return cy + sign * (W * magFactor + y);
  }

  /**
   * Whether a tip label at the given world-Y should be rendered.
   * In normal mode this is a global threshold; in hyperbolic-stretch mode
   * it checks the local inter-tip spacing using the derivative of the
   * piecewise fisheye function.
   */
  _showLabelAt(worldY) {
    const minScale  = this.fontSize * 0.5;
    if (this._hypFocusScreenY === null || this._hypStrength <= 0) return this.scaleY >= minScale;
    const magFactor = Math.max(1, (this.fontSize + 2) / this.scaleY);
    if (magFactor <= 1) return this.scaleY >= minScale;

    const sy_lin = this.offsetY + worldY * this.scaleY;
    const cy     = this._hypFocusScreenY;
    const W_req  = this._hypMagMult * this.scaleY;
    const sy_top = this.offsetY + this.scaleY;
    const sy_bot = this.offsetY + this.maxY * this.scaleY;
    const d      = sy_lin - cy;
    const W      = d < 0
      ? Math.min(W_req, Math.max(0, cy - sy_top) / magFactor)
      : Math.min(W_req, Math.max(0, sy_bot - cy) / magFactor);
    const s      = this._hypStrength;

    // Inside flat zone: blended local scale = scaleY * (1 + (m-1)*s)
    if (Math.abs(d) <= W) {
      return this.scaleY * (1 + (magFactor - 1) * s) >= minScale;
    }

    // Outside flat zone: derivative of Möbius section, blended with identity
    const x      = Math.abs(d) - W;
    const D      = (d > 0 ? sy_bot - cy : cy - sy_top) - W;
    const D_out  = D - W * (magFactor - 1);
    if (D_out <= 0) return false;

    const b    = D * D_out / ((magFactor - 1) * (D + W));
    const dydx = b * b * magFactor / ((b + x) * (b + x));
    return this.scaleY * (1 - s + dydx * s) >= minScale;
  }

  _viewHash() {
    return `${this.scaleX.toFixed(4)}|${this.offsetX.toFixed(2)}|${this.treePaddingLeft}|${this.labelRightPad}|${this.bgColor}|${this.fontSize}|${this.canvas.clientWidth}|${this.canvas.clientHeight}`;
  }

  _resize() {
    const W = this.canvas.parentElement.clientWidth;
    const H = this.canvas.parentElement.clientHeight;
    this.canvas.style.width  = W + 'px';
    this.canvas.style.height = H + 'px';
    // Don't touch canvas.width/height here — resetting the bitmap clears the canvas
    // immediately, but _draw() runs asynchronously in the next rAF, leaving a blank
    // frame visible to the browser.  Instead, stash the required pixel dimensions and
    // let _draw() apply them atomically just before it repaints.
    this._pendingBitmapW = W * this.dpr;
    this._pendingBitmapH = H * this.dpr;
    if (this.nodes) {
      // X always re-fits; preserve the current vertical zoom ratio if already zoomed in.
      const zoomRatio = (this.minScaleY > 0) ? this._targetScaleY / this.minScaleY : 1;
      this._updateScaleX();
      this._updateMinScaleY();
      const newScaleY = Math.max(this.minScaleY, this.minScaleY * zoomRatio);
      this._setTarget(this._targetOffsetY, newScaleY, true);
    }
    this._legendRenderer?.resize();
    this._dirty = true;
  }

  _loop() {
    if (this._disableAnimations) {
      if (this._crossfadeAlpha > 0) {
        this._crossfadeAlpha = 0;
        this._crossfadeSnapshot = null;
        this._dirty = true;
      }
      if (this._introPhase !== null) {
        this._introEnd();
        this._dirty = true;
      }
      if (this._reorderAlpha < 1) {
        if (this.nodes && this._reorderToY) {
          for (const node of this.nodes) {
            const ty = this._reorderToY.get(node.id);
            if (ty !== undefined) node.y = ty;
            if (node.isCollapsed && this._reorderToCollapsedN) {
              const tc = this._reorderToCollapsedN.get(node.id);
              if (tc !== undefined) node.collapsedTipCount = tc;
            }
          }
        }
        if (this._reorderFromScaleY !== null) {
          this.scaleY  = this._reorderToScaleY;
          this.offsetY = this._reorderToOffsetY;
        }
        this._reorderFromY = null;
        this._reorderToY = null;
        this._reorderFromCollapsedN = null;
        this._reorderToCollapsedN = null;
        this._reorderFromScaleY = null;
        this._reorderToScaleY = null;
        this._reorderFromOffsetY = null;
        this._reorderToOffsetY = null;
        this._reorderAlpha = 1;
        this._dirty = true;
      }
      if (this._rootShiftAlpha < 1) {
        this._rootShiftAlpha = 1;
        this.offsetX = this._rootShiftToX;
        this._dirty = true;
      }
      if (this._animating) {
        this.offsetY = this._targetOffsetY;
        this.scaleY  = this._targetScaleY;
        this.scaleX  = this._targetScaleX;
        this.offsetX = this._targetOffsetX;
        this._animating = false;
        this._dirty = true;
      }
      if (this._hypStrength !== this._hypTarget) {
        this._hypStrength = this._hypTarget;
        if (this._hypTarget === 0) this._hypFocusScreenY = null;
        this._dirty = true;
      }
    }

    // ── Cross-fade overlay animation ──
    if (this._crossfadeAlpha > 0) {
      const EASE = 0.055;   // ~400 ms at 60 fps (1 / 0.055 ≈ 18 frames)
      this._crossfadeAlpha = Math.max(0, this._crossfadeAlpha - EASE);
      if (this._crossfadeAlpha === 0) this._crossfadeSnapshot = null;
      this._dirty = true;
    }

    // ── Intro animation ──────────────────────────────────────────────────────
    if (this._introPhase !== null) {
      const EASE  = 0.04;   // ~25 frames ≈ 415 ms at 60 fps per phase
      this._introAlpha = Math.min(1, this._introAlpha + EASE);
      const t    = this._introAlpha;
      const a    = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;   // ease-in-out
      const done = this._introAlpha >= 1;
      const fX   = this._introFinalX;
      const fY   = this._introFinalY;
      const rY   = this._introRootY;

      switch (this._introStyle) {

        case 'y-then-x':
          if (this._introPhase === 1) {
            for (const node of this.nodes) {
              node.y = rY + (fY.get(node.id) - rY) * a;
              node.x = 0;
            }
            if (done) {
              for (const node of this.nodes) { node.y = fY.get(node.id); node.x = 0; }
              this._introPhase = 2; this._introAlpha = 0;
            }
          } else {
            for (const node of this.nodes) node.x = fX.get(node.id) * a;
            if (done) this._introEnd();
          }
          break;

        case 'x-then-y':
          if (this._introPhase === 1) {
            for (const node of this.nodes) {
              node.x = fX.get(node.id) * a;
              node.y = rY;
            }
            if (done) {
              for (const node of this.nodes) { node.x = fX.get(node.id); node.y = rY; }
              this._introPhase = 2; this._introAlpha = 0;
            }
          } else {
            for (const node of this.nodes) node.y = rY + (fY.get(node.id) - rY) * a;
            if (done) this._introEnd();
          }
          break;

        case 'simultaneous':
          for (const node of this.nodes) {
            node.x = fX.get(node.id) * a;
            node.y = rY + (fY.get(node.id) - rY) * a;
          }
          if (done) this._introEnd();
          break;

        case 'from-bottom': {
          const edgeY = this.maxY;
          for (const node of this.nodes) {
            node.x = fX.get(node.id);
            node.y = edgeY + (fY.get(node.id) - edgeY) * a;
          }
          if (done) this._introEnd();
          break;
        }

        case 'from-top':
          for (const node of this.nodes) {
            node.x = fX.get(node.id);
            node.y = fY.get(node.id) * a;  // 0 → finalY
          }
          if (done) this._introEnd();
          break;

        default:
          this._introEnd();  // unknown style — snap immediately
      }

      this._dirty = true;
    }

    // ── Per-node reorder animation (y positions) ──
    if (this._reorderAlpha < 1) {
      const EASE = 0.05;   // ~20 frames ≈ 330 ms at 60 fps (matches root-shift animation)
      this._reorderAlpha = Math.min(1, this._reorderAlpha + EASE);
      const t = this._reorderAlpha;
      const a = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;

      for (const node of this.nodes) {
        const fy = this._reorderFromY.get(node.id);
        const ty = this._reorderToY.get(node.id);
        if (fy !== undefined && ty !== undefined) {
          node.y = fy + (ty - fy) * a;
        }
        if (node.isCollapsed) {
          const fc = this._reorderFromCollapsedN.get(node.id);
          const tc = this._reorderToCollapsedN.get(node.id);
          if (fc !== undefined && tc !== undefined) {
            node.collapsedTipCount = fc + (tc - fc) * a;
          }
        }
      }

      if (this._reorderAlpha >= 1) {
        // Snap to final positions
        for (const node of this.nodes) {
          const ty = this._reorderToY.get(node.id);
          if (ty !== undefined) node.y = ty;
          if (node.isCollapsed) {
            const tc = this._reorderToCollapsedN.get(node.id);
            if (tc !== undefined) node.collapsedTipCount = tc;
          }
        }
        if (this._reorderFromScaleY !== null) {
          this.scaleY  = this._reorderToScaleY;
          this.offsetY = this._reorderToOffsetY;
          this._reorderFromScaleY = null;
        }
        this._reorderFromY          = null;
        this._reorderToY            = null;
        this._reorderFromCollapsedN = null;
        this._reorderToCollapsedN   = null;
      }
      this._dirty = true;
    }

    // ── Root-shift animation (slow ease-in-out for visual-root changes) ──
    if (this._rootShiftAlpha < 1) {
      const EASE = 0.05;   // ~20 frames ≈ 330 ms at 60 fps
      this._rootShiftAlpha = Math.min(1, this._rootShiftAlpha + EASE);
      const t = this._rootShiftAlpha;
      const a = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;   // ease-in-out
      this.offsetX = this._rootShiftFromX + (this._rootShiftToX - this._rootShiftFromX) * a;
      this._dirty = true;
    }

    if (this._animating) {
      const EASE = 0.16;
      const dY  = this._targetOffsetY - this.offsetY;
      const dSY = this._targetScaleY  - this.scaleY;
      const dSX = this._targetScaleX  - this.scaleX;
      // Skip the fast offsetX spring while the dedicated root-shift animation owns it.
      const dOX = this._rootShiftAlpha < 1 ? 0 : this._targetOffsetX - this.offsetX;
      if (Math.abs(dY) < 0.05 && Math.abs(dSY) < 5e-5 && Math.abs(dSX) < 5e-5 && Math.abs(dOX) < 0.05) {
        this.offsetY = this._targetOffsetY;
        this.scaleY  = this._targetScaleY;
        this.scaleX  = this._targetScaleX;
        if (this._rootShiftAlpha >= 1) this.offsetX = this._targetOffsetX;
        this._animating = false;
      } else {
        this.offsetY += dY  * EASE;
        this.scaleY  += dSY * EASE;
        this.scaleX  += dSX * EASE;
        if (this._rootShiftAlpha >= 1) this.offsetX += dOX * EASE;
      }
      this._dirty = true;
    }

    // Recalculate horizontal scale when the TARGET zoom crosses the label-
    // visibility threshold.  Using _targetScaleY (not the current animating
    // scaleY) means the layout is correct from the very first frame rather than
    // correcting mid-animation when scaleY happens to cross fontSize*0.5.
    if (this.nodes) {
      const _labelsNowVisible = (this._targetScaleY ?? this.scaleY) >= this.fontSize * 0.5
                             || this._hypFocusScreenY !== null;
      if (_labelsNowVisible !== this._labelsWereVisible) {
        this._labelsWereVisible = _labelsNowVisible;
        this._updateScaleX(false);
        // Notify the host when labels become hidden or visible due to zoom level
        // (only relevant when the user hasn't explicitly turned labels off).
        if (!this._tipLabelsOff && this.onLabelsHiddenByZoom) {
          this.onLabelsHiddenByZoom(!_labelsNowVisible);
        }
      }
    }

    // Animate hyperbolic-stretch blend factor.
    if (this._hypStrength !== this._hypTarget) {
      const dH = this._hypTarget - this._hypStrength;
      if (Math.abs(dH) < 0.005) {
        this._hypStrength = this._hypTarget;
        if (this._hypTarget === 0) this._hypFocusScreenY = null;  // fully faded out
      } else {
        this._hypStrength += dH * 0.18;
      }
      this._dirty = true;
    }
    if (this._dirty) {
      this._draw();
      this._dirty = false;
    }
    if (this._onViewChange && (this._animating || this._reorderAlpha < 1 || this._rootShiftAlpha < 1 || this._crossfadeAlpha > 0 || this._introPhase !== null || !this._lastViewHash || this._lastViewHash !== this._viewHash())) {
      this._lastViewHash = this._viewHash();
      this._onViewChange(this.scaleX, this.offsetX, this.treePaddingLeft, this.treePaddingRight, this.labelRightPad, this.bgColor, this.fontSize, window.devicePixelRatio || 1);
    }
    this._rafId = requestAnimationFrame(() => this._loop());
  }

  _shouldDisableIntroReorderBySize(visibleTipCount = this.maxY) {
    const threshold = Number(this._animationTipThreshold);
    if (!Number.isFinite(threshold) || threshold <= 0) return false;
    const nTips = Number(visibleTipCount);
    if (!Number.isFinite(nTips) || nTips <= 0) return false;
    return nTips > threshold;
  }

  _draw() {
    const ctx = this.ctx;
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;

    // Apply any pending bitmap resize atomically here, just before drawing, so
    // the canvas is never visibly blank between the clear and the repaint.
    if (this._pendingBitmapW !== undefined) {
      const pw = this._pendingBitmapW;
      const ph = this._pendingBitmapH;
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width  = pw;
        this.canvas.height = ph;
      }
      this._pendingBitmapW = undefined;
      this._pendingBitmapH = undefined;
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);  // re-assert DPR transform each frame
    ctx.clearRect(0, 0, W, H);

    if (!this.nodes) return;

    if (!this._skipBg) {
      ctx.fillStyle = this.bgColor;
      ctx.fillRect(0, 0, W, H);
    }

    // Viewport culling: world y range visible on screen (with a little margin)
    const yWorldMin = this._worldYfromScreen(-this.fontSize * 2);
    const yWorldMax = this._worldYfromScreen(H + this.fontSize * 2);

    // Pre-filter to visible nodes once per frame so sub-functions avoid
    // iterating the full tree on every draw pass.
    //   _vAll   – every node in the Y viewport (any type)
    //   _vTips  – non-collapsed tips in viewport
    //   _vInner – internal nodes + collapsed nodes in viewport
    const _vAll = [], _vTips = [], _vInner = [];
    for (const n of this.nodes) {
      if (n.y < yWorldMin || n.y > yWorldMax) continue;
      _vAll.push(n);
      if (n.isTip && !n.isCollapsed) _vTips.push(n);
      else                           _vInner.push(n);
    }
    this._vAll   = _vAll;
    this._vTips  = _vTips;
    this._vInner = _vInner;

    this._drawCladeHighlights(yWorldMin, yWorldMax);
    this._drawNodeBars(yWorldMin, yWorldMax);
    this._drawBranches(yWorldMin, yWorldMax);
    this._drawBranchShapes(yWorldMin, yWorldMax);
    this._drawCollapsedClades(yWorldMin, yWorldMax);
    this._drawNodesAndLabels(yWorldMin, yWorldMax);
    this._drawSelectionAndHover(yWorldMin, yWorldMax);
    this._drawNodeLabels(yWorldMin, yWorldMax);  // drawn on top
    this._drawBranchLabels(yWorldMin, yWorldMax); // drawn on top

    // ── Cross-fade overlay: draw old snapshot fading out ──
    if (this._crossfadeSnapshot && this._crossfadeAlpha > 0) {
      const cW = this.canvas.clientWidth;
      const cH = this.canvas.clientHeight;
      // Ease-out: start fast, decelerate at end
      const t = this._crossfadeAlpha;
      const a = t * t;
      ctx.globalAlpha = a;
      ctx.drawImage(this._crossfadeSnapshot, 0, 0, cW, cH);
      ctx.globalAlpha = 1;
    }

    if (this._layoutSolverDebug) {
      this._drawLayoutDebugOverlay(ctx, W, H);
    }
  }

  _drawLayoutDebugOverlay(ctx, W, H) {
    if (!this.nodes) return;

    const ext = this._treeWorldExtent();
    const rectLeft = this.offsetX - ext.effectiveLeftPad * this.scaleX;
    const rectRight = this.offsetX + ext.effectiveRightExt * this.scaleX;
    const rectTop = this._wy(1);
    const rectBottom = this._wy(this.maxY);
    const rectW = rectRight - rectLeft;
    const rectH = rectBottom - rectTop;

    const safeLeft = this.treePaddingLeft;
    const safeTop = this.treePaddingTop;
    const safeRight = W - this.treePaddingRight;
    const safeBottom = H - this.treePaddingBottom;

    const dec = this._layoutDecorationPad || { left: 0, right: 0, top: 0, bottom: 0 };

    ctx.save();

    // Full canvas border
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(0.5, 0.5, Math.max(0, W - 1), Math.max(0, H - 1));

    // Safe region (after paddings)
    ctx.strokeStyle = 'rgba(20,180,255,0.9)';
    ctx.setLineDash([6, 3]);
    ctx.strokeRect(
      Math.round(safeLeft) + 0.5,
      Math.round(safeTop) + 0.5,
      Math.max(0, Math.round(safeRight - safeLeft) - 1),
      Math.max(0, Math.round(safeBottom - safeTop) - 1),
    );

    // Tree rectangle
    ctx.strokeStyle = 'rgba(255,180,40,0.95)';
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      Math.round(rectLeft) + 0.5,
      Math.round(rectTop) + 0.5,
      Math.max(0, Math.round(rectW) - 1),
      Math.max(0, Math.round(rectH) - 1),
    );

    // Visualize decoration pads in the safe region.
    if (dec.left > 0) {
      ctx.fillStyle = 'rgba(255,120,40,0.18)';
      ctx.fillRect(this.treePaddingLeft - dec.left, safeTop, dec.left, Math.max(0, safeBottom - safeTop));
    }
    if (dec.right > 0) {
      ctx.fillStyle = 'rgba(255,120,40,0.18)';
      ctx.fillRect(safeRight, safeTop, dec.right, Math.max(0, safeBottom - safeTop));
    }
    if (dec.top > 0) {
      ctx.fillStyle = 'rgba(255,120,40,0.16)';
      ctx.fillRect(safeLeft, this.treePaddingTop - dec.top, Math.max(0, safeRight - safeLeft), dec.top);
    }
    if (dec.bottom > 0) {
      ctx.fillStyle = 'rgba(255,120,40,0.16)';
      ctx.fillRect(safeLeft, safeBottom, Math.max(0, safeRight - safeLeft), dec.bottom);
    }

    const lines = [
      `layout debug`,
      `scaleX=${this.scaleX.toFixed(3)} scaleY=${this.scaleY.toFixed(3)}`,
      `pad L${this.treePaddingLeft} R${this.treePaddingRight} T${this.treePaddingTop} B${this.treePaddingBottom}`,
      `dec L${dec.left|0} R${dec.right|0} T${dec.top|0} B${dec.bottom|0}`,
      `treeRect x=${Math.round(rectLeft)}..${Math.round(rectRight)} y=${Math.round(rectTop)}..${Math.round(rectBottom)}`,
    ];
    const axisDbg = this._axisDecorationDebugStats;
    if (axisDbg) {
      lines.push(`axis pad L${Math.round(axisDbg.plotLeft ?? 0)} R${Math.round(axisDbg.plotRight ?? 0)} font=${Math.round(axisDbg.fontSize ?? 0)}`);
      lines.push(`axis over L${Math.round(axisDbg.overLeft ?? 0)} R${Math.round(axisDbg.overRight ?? 0)} major=${axisDbg.majorCount ?? 0} minor=${axisDbg.minorCount ?? 0}`);
    }

    const pad = 6;
    const lh = 13;
    const boxW = 380;
    const boxH = lines.length * lh + pad * 2;
    const bx = 8;
    const by = 8;

    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.font = '11px Menlo, monospace';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], bx + pad, by + pad + (i + 1) * lh - 3);
    }

    ctx.restore();
  }

  // ── Sub-renderer sync helpers ─────────────────────────────────────────────
  // Each method rebuilds the corresponding sub-renderer's settings from the
  // current TreeRenderer state.  Called at the end of setSettings() and by any
  // individual setter that affects only that sub-renderer's appearance.

  /** Maps user-facing node-label position names to compass directions. */
  static _nodePositionToCompass(pos) {
    switch (pos) {
      case 'right':      return 'E';
      case 'above-left': return 'NW';
      case 'below-left': return 'SW';
      default:           return 'E';
    }
  }

  _syncTipCircleRenderer() {
    const hasTipColour = this._tipColourBy && this._tipColourScale;
    this._tipCircleRenderer.update({
      radius:   this.tipRadius,
      color:    this.tipShapeColor,
      bgColor:  this.tipShapeBgColor,
      haloSize: this.tipHaloSize,
      perNodeColorFn: hasTipColour
        ? (node) => this._tipColourForValue(this._statValue(node, this._tipColourBy))
        : null,
      filterFn: (node) => this._passesFilter(this._tipShapesFilterId, node),
    });
  }

  _syncNodeCircleRenderer() {
    const hasNodeColour = this._nodeColourBy && this._nodeColourScale;
    this._nodeCircleRenderer.update({
      radius:   this.nodeRadius,
      color:    this.nodeShapeColor,
      bgColor:  this.nodeShapeBgColor,
      haloSize: this.nodeHaloSize,
      perNodeColorFn: hasNodeColour
        ? (node) => {
            const def     = this._annotationSchema?.get(this._nodeColourBy);
            const tipOnly = def && !def.onNodes && def.onTips && this._nodeColourBy !== 'user_colour';
            const val     = tipOnly
              ? this._aggregateTipValue(node, this._nodeColourBy)
              : this._statValue(node, this._nodeColourBy);
            return this._nodeColourForValue(val);
          }
        : null,
      filterFn: (node) => this._passesFilter(this._nodeShapesFilterId, node),
    });
  }

  _syncNodeLabelRenderer() {
    const hasColour = this._nodeLabelColourBy && this._nodeLabelColourScale;
    this._nodeLabelRenderer.update({
      position:     TreeRenderer._nodePositionToCompass(this.nodeLabelPosition),
      anchorRadius: Math.max(this.nodeRadius, 0),
      spacing:      this.nodeLabelSpacing,
      fontSize:     this.nodeLabelFontSize,
      color:        this.nodeLabelColor,
      typefaceKey:  this._nodeLabelTypefaceKey,
      typefaceStyle: this._nodeLabelTypefaceStyle,
      colorFn: hasColour
        ? (node) => {
            const def     = this._annotationSchema?.get(this._nodeLabelColourBy);
            const tipOnly = def && !def.onNodes && def.onTips && this._nodeLabelColourBy !== 'user_colour';
            const val     = tipOnly
              ? this._aggregateTipValue(node, this._nodeLabelColourBy)
              : this._statValue(node, this._nodeLabelColourBy);
            return this._nodeLabelColourForValue(val);
          }
        : null,
      filterFn:  (node) => this._passesFilter(this._nodeLabelsFilterId, node),
      getLabel:  (node) => this._nodeLabelText(node),
      getAnchor: (node) => ({ x: node.x, y: node.y }),
      fontFn:    (size, key, style) => this._font(size, key, style),
    });
  }

  _syncBranchLabelRenderer() {
    const hasColour = this._branchLabelColourBy && this._branchLabelColourScale;
    this._branchLabelRenderer.update({
      position:     this.branchLabelPosition === 'below' ? 'S' : 'N',
      anchorRadius: 0,  // branch midpoint — no radius offset
      spacing:      this.branchLabelSpacing,
      fontSize:     this.branchLabelFontSize,
      color:        this.branchLabelColor,
      typefaceKey:  this._branchLabelTypefaceKey,
      typefaceStyle: this._branchLabelTypefaceStyle,
      colorFn: hasColour
        ? (node) => {
            const def     = this._annotationSchema?.get(this._branchLabelColourBy);
            const tipOnly = def && !def.onNodes && def.onTips && this._branchLabelColourBy !== 'user_colour';
            const val     = (node.isTip || !tipOnly)
              ? this._statValue(node, this._branchLabelColourBy)
              : this._aggregateTipValue(node, this._branchLabelColourBy);
            return this._branchLabelColourForValue(val);
          }
        : null,
      filterFn:  (node) => !!node.parentId && this._passesFilter(this._branchLabelsFilterId, node),
      getLabel:  (node) => this._branchLabelText(node),
      getAnchor: (node) => {
        const parent = this.nodeMap?.get(node.parentId);
        return parent ? { x: (parent.x + node.x) / 2, y: node.y } : null;
      },
      fontFn:    (size, key, style) => this._font(size, key, style),
    });
  }

  _drawBranchShapes(yWorldMin, yWorldMax) {
    if (!this.nodes) return;
    this._branchShapeHitRegions = [];
    if (this._branchShape === 'off') return;

    const ctx = this.ctx;
    const baseShape = this._branchShape;
    const shapeSets = [{
      setIndex: 0,
      shape: baseShape,
      color: this._branchShapeColor,
      colourBy: this._branchShapeColourBy,
      colourFn: (node) => this._branchShapeColourForValue(this._statValue(node, this._branchShapeColourBy)),
      colourValueFn: (value) => this._branchShapeColourForValue(value),
      countBy: this._branchShapeCountBy,
    }];
    for (let i = 0; i < 3; i++) {
      shapeSets.push({
        setIndex: i + 1,
        shape: this._branchShapesExtra[i],
        color: this._branchShapesExtraColors[i] ?? this._branchShapeColor,
        colourBy: this._branchShapesExtraColourBys[i],
        colourFn: (node) => this._branchShapeExtraColourForValue(i, this._statValue(node, this._branchShapesExtraColourBys[i])),
        colourValueFn: (value) => this._branchShapeExtraColourForValue(i, value),
        countBy: this._branchShapesExtraCountBys[i],
      });
    }

    const activeSets = [];
    for (const set of shapeSets) {
      if (set.shape === 'off') break;
      activeSets.push(set);
    }
    if (activeSets.length === 0) return;

    const shapeH = this._branchShapeHeightPx();
    const widthFactor = Math.max(0.05, Math.min(5, this._branchShapeWidth ?? 1));
    const shapeW = Math.max(1, Math.round(shapeH * widthFactor));
    const spacing = Math.max(0, this._branchShapeSpacing ?? 0);
    const halo = Math.max(0, this._branchShapeHalo ?? 0);
    const noGapMode = spacing === 0 && halo === 0;

    for (const node of this._vAll) {
      if (!node.parentId) continue;
      if (node.y < yWorldMin || node.y > yWorldMax) continue;
      if (!this._passesFilter(this._branchShapesFilterId, node)) continue;

      const parent = this.nodeMap.get(node.parentId);
      if (!parent) continue;

      const x1 = this._wx(parent.x);
      const x2 = this._wx(node.x);
      const branchMinX = Math.min(x1, x2);
      const branchMaxX = Math.max(x1, x2);
      const branchLen = branchMaxX - branchMinX;
      if (branchLen <= 0) continue;

      const y = this._wy(node.y);
      const laidOutSets = [];
      let totalCount = 0;
      for (const set of activeSets) {
        const count = this._branchShapeCount(node, set.countBy);
        if (count <= 0) continue;
        laidOutSets.push({ ...set, count });
        totalCount += count;
      }
      if (totalCount <= 0) continue;

      const totalSpan = totalCount * shapeW + Math.max(0, totalCount - 1) * spacing;
      let cursorX;
      if (this._branchShapeAlign === 'left') {
        cursorX = branchMinX + spacing;
      } else if (this._branchShapeAlign === 'right') {
        cursorX = branchMaxX - spacing - totalSpan;
      } else {
        cursorX = branchMinX + (branchLen - totalSpan) / 2;
      }
      if (noGapMode) cursorX = Math.round(cursorX);

      if (halo > 0) {
        ctx.strokeStyle = this._branchShapeHaloColor;
        ctx.lineWidth = halo * 2;
      }

      let drawnCount = 0;
      for (const set of laidOutSets) {
        const countRaw = set.countBy ? this._statValue(node, set.countBy) : null;
        const countValues = Array.isArray(countRaw) ? countRaw
          : (this._annotationSchema?.get(set.countBy)?.dataType === 'mutation' ? [countRaw] : null);

        for (let i = 0; i < set.count; i++) {
          const x = cursorX + drawnCount * (shapeW + spacing);
          const elementValue = countValues?.[i] ?? null;
          const colourValue = set.colourBy && set.countBy === set.colourBy
            ? elementValue
            : (set.colourBy ? this._statValue(node, set.colourBy) : null);
          const fillColor = (set.colourBy
            ? (set.countBy === set.colourBy
                ? (set.colourValueFn?.(colourValue) ?? set.color)
                : (set.colourFn(node) ?? set.color))
            : set.color) || this._branchShapeColor;
          ctx.fillStyle = this._branchShapeFocusColour(set, node, elementValue) ?? fillColor;
          if (set.shape === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(x + shapeW / 2, y, shapeW / 2, shapeH / 2, 0, 0, Math.PI * 2);
            if (halo > 0) ctx.stroke();
            ctx.fill();
          } else {
            const top = y - shapeH / 2;
            if (halo > 0) ctx.strokeRect(x, top, shapeW, shapeH);
            ctx.fillRect(x, top, shapeW, shapeH);
          }
          if (countValues) {
            this._branchShapeHitRegions.push({
              nodeId: node.id,
              key: set.countBy,
              setIndex: set.setIndex,
              value: elementValue,
              x0: set.shape === 'ellipse' ? x : x,
              x1: set.shape === 'ellipse' ? x + shapeW : x + shapeW,
              y0: y - shapeH / 2,
              y1: y + shapeH / 2,
            });
          }
          drawnCount++;
        }
      }
    }
    if (halo > 0) ctx.lineWidth = 1;
  }

  /**
   * Draw node bars: translucent HPD intervals rendered behind branches for
   * internal nodes.  Uses the 'height' BEAST annotation group:
   *   – filled rectangle spanning the 95% HPD interval
   *   – dark border around the rectangle
   *   – optional vertical median line inside the rectangle
   *   – optional range whiskers extending beyond the rectangle
   * Heights are converted to x positions as: worldX = maxX − height.
   */

  // ─── Clade highlights ──────────────────────────────────────────────────────

  /**
   * Draw translucent filled shapes highlighting specific clades.
   * Called once per frame, before branches, so the overlay is drawn behind the tree.
   *
   * Left-edge modes
   *   'atRoot'       – vertical line at clade-root x, padded left by `cladeHighlightPadding` px
   *   'outlineNodes' – hugs the subtree outline (branches & elbows), padded left by the same amount
   *
   * Right-edge modes
   *   'atTips'        – vertical line at the rightmost tip x + padding
   *   'atLabels'      – left edge of the clade's rightmost tip label
   *   'atLabelsRight' – right edge of whichever of the clade's tip labels reaches furthest right
   *   'outlineTips'   – staircase outline following individual tip x values + padding
   */
  _drawCladeHighlights(yWorldMin, yWorldMax) {
    if (!this._cladeHighlights.size || !this.nodes || !this.nodeMap) return;

    const ctx         = this.ctx;
    const pad         = this.cladeHighlightPadding;
    const radius      = this.cladeHighlightRadius;
    const leftMode    = this.cladeHighlightLeftEdge;
    const rightMode   = this.cladeHighlightRightEdge;
    const fillOpacity = this.cladeHighlightFillOpacity;
    const strokeOpacity = this.cladeHighlightStrokeOpacity;
    const strokeWidth = this.cladeHighlightStrokeWidth;

    // Right-hand boundary based on global options
    // labelRightPad already covers from maxX tip to the right edge of labels
    const tipMaxSX    = this._wx(this.maxX) + this._collapsedShapeOverhangPx();
    const tipR        = Math.max(this.tipRadius ?? 3.5, 0);
    const shapeW      = this._tipLabelShapesWidth();

    // Determine global right-edge X (CSS px from canvas left)
    // 'atTips':        just right of the clade's rightmost tip circle + padding
    // 'atLabels':      global aligned-label column left edge + padding
    // 'atLabelsRight': canvas right edge minus canvas right padding (no extra pad)
    const outlineR  = tipR + (this.tipHaloSize ?? 1);
    const lblSpacing = this.tipLabelSpacing ?? 3;

    const _rightX = (tipXmax, tipNodes) => {
      // tipXmax: largest tip world-x among descendant tips of this highlight
      const sx = this._wx(tipXmax);
      switch (rightMode) {
        case 'atTips':        return sx + outlineR + pad;
        case 'atLabels':      return this._cladeLabelEdges(tipNodes, x => this._wx(x)).left;
        case 'atLabelsRight': return this._cladeLabelEdges(tipNodes, x => this._wx(x)).right;
        default:           return tipMaxSX + outlineR + lblSpacing + shapeW + pad;
      }
    };

    for (const [nodeId, hlData] of this._cladeHighlights) {
      const rootN = this.nodeMap.get(nodeId);
      if (!rootN) continue;

      // Collect all (non-collapsed) descendant tips visible in nodeMap
      const allTipIds = this._getDescendantTipIds(nodeId);
      // Also include the node itself if it is a tip
      if (rootN.isTip && !allTipIds.includes(nodeId)) allTipIds.push(nodeId);
      if (allTipIds.length === 0) continue;

      const colour = hlData.colour ?? this.cladeHighlightColour;

      // Gather y-sorted tip nodes and their world-x values
      const tipNodes = allTipIds.map(id => this.nodeMap.get(id)).filter(Boolean);
      tipNodes.sort((a, b) => a.y - b.y);

      const tipYs  = tipNodes.map(n => n.y);  // centre y — still used for sorted order
      // For collapsed clade nodes use collapsedMaxX (right tip of the triangle shape)
      // rather than n.x (the root of the collapsed clade).
      const tipXs  = tipNodes.map(n => this._tipRightWX(n));
      // For collapsed clade nodes account for their full y-extent (the top and bottom
      // corners of the triangle shape), not just the centre y of the node.
      const _halfNY   = n => (n.isCollapsed && n.collapsedTipCount) ? n.collapsedTipCount / 2 : 0;
      const _tipTopY  = n => n.y - _halfNY(n);
      const _tipBotY  = n => n.y + _halfNY(n);
      const minTipY = Math.min(...tipNodes.map(_tipTopY));
      const maxTipY = Math.max(...tipNodes.map(_tipBotY));
      const maxTipX = Math.max(...tipXs);

      // Determine top/bottom screen y with padding.
      // Gap to the next tip outside the clade: find nearest tips above/below.
      // We use scaleY (px per row) / 2 as the default half-gap if no neighbour.
      const halfRowPx  = this.scaleY / 2;
      let topSY, botSY;
      {
        // Find the nearest y-neighbour above and below among all visible tips
        let prevY = -Infinity, nextY = Infinity;
        for (const n of this.nodes) {
          if (!n.isTip) continue;
          if (allTipIds.includes(n.id)) continue;
          // Use effective extents so collapsed-clade neighbours are measured from
          // their triangle bottom (for ones above the clade) or top (below).
          const nBot = _tipBotY(n);
          const nTop = _tipTopY(n);
          if (nBot < minTipY && nBot > prevY) prevY = nBot;
          if (nTop > maxTipY && nTop < nextY) nextY = nTop;
        }
        const gapAbove = prevY === -Infinity ? halfRowPx : (minTipY - prevY) * this.scaleY * 0.5;
        const gapBelow = nextY === Infinity  ? halfRowPx : (nextY - maxTipY) * this.scaleY * 0.5;
        topSY = this._wy(minTipY) - gapAbove;   // actual midpoint to next tip above
        botSY = this._wy(maxTipY) + gapBelow;   // actual midpoint to next tip below
      }

      // Left boundary: min(pad, midpoint between root node and its parent in x)
      const rootSX  = this._wx(rootN.x);
      const parentN = rootN.parent != null ? this.nodeMap.get(rootN.parent) : null;
      const gapLeft = parentN ? (rootSX - this._wx(parentN.x)) * 0.5 : pad;
      const leftPad = Math.min(pad, gapLeft);

      ctx.save();
      ctx.beginPath();

      // Top/bottom screen Y: use the smaller of the padding value and the midpoint
      // to the next tip outside the clade, so the highlight never overlaps neighbours.
      const topPadY = this._wy(minTipY) - Math.min(pad, this._wy(minTipY) - topSY);
      const botPadY = this._wy(maxTipY) + Math.min(pad, botSY - this._wy(maxTipY));

      if (leftMode === 'outlineNodes' && tipNodes.length > 1) {
        // Build an outline path that hugs the left edges of all branches.
        // Top walk ends at (topTip.x − pad, topTip.y − pad).
        this._buildCladeOutlinePath(ctx, rootN, pad, radius, leftPad, topPadY);
        // Right edge: from topPadY down to botPadY, with convex corners rounded.
        const rightX = _rightX(maxTipX, tipNodes);
        if (rightMode === 'outlineTips') {
          this._addRightOutlinePath(ctx, tipNodes, topPadY, botPadY, pad, radius, outlineR);
        } else {
          // Two convex corners: top-right (RIGHT→DOWN) and bottom-right (DOWN→LEFT).
          const cr = radius;
          ctx.lineTo(rightX - cr, topPadY);
          ctx.arcTo(rightX, topPadY, rightX, topPadY + cr, cr);   // round top-right
          ctx.lineTo(rightX, botPadY - cr);
          ctx.arcTo(rightX, botPadY, rightX - cr, botPadY, cr);   // round bottom-right
        }
        // Bottom walk: trace from (rightX or last outlineTips sx, botPadY) back to root.
        this._addBotCladeOutlinePath(ctx, rootN, pad, radius, leftPad, botPadY);
        ctx.closePath();
      } else {
        // Hard left edge
        const leftX = rootSX - leftPad;
        const cr = Math.min(radius, (botPadY - topPadY) / 2);
        if (rightMode === 'outlineTips' && tipNodes.length > 1) {
          // Hard left, right outlines individual tips as staircase.
          // Top-left corner (convex): approach from left edge, leave rightward.
          ctx.moveTo(leftX + cr, topPadY);
          this._addRightOutlinePath(ctx, tipNodes, topPadY, botPadY, pad, radius, outlineR);
          // Bottom-left corner (convex): arrive from right, leave upward.
          ctx.lineTo(leftX + cr, botPadY);
          ctx.arcTo(leftX, botPadY, leftX, botPadY - cr, cr);
          ctx.lineTo(leftX, topPadY + cr);
          ctx.arcTo(leftX, topPadY, leftX + cr, topPadY, cr);
          ctx.closePath();
        } else {
          // Simple rounded rectangle.
          const rightX = _rightX(maxTipX, tipNodes);
          this._roundedRectPath(ctx, leftX, topPadY, rightX - leftX, botPadY - topPadY, radius);
        }
      }

      // Fill
      ctx.globalAlpha = fillOpacity;
      ctx.fillStyle   = colour;
      ctx.fill();

      // Stroke
      if (strokeWidth > 0 && strokeOpacity > 0) {
        ctx.globalAlpha  = strokeOpacity;
        ctx.strokeStyle  = colour;
        ctx.lineWidth    = strokeWidth;
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  /**
   * Horizontal extent of the tip labels of a clade, in the coordinates of `toX`
   * (a world-x → screen-x mapper), following the layout in _drawNodesAndLabels().
   *   left  – left edge of the label text that starts furthest right, i.e. after
   *           the label spacing and any label shapes.  With aligned labels this
   *           is the shared label column.
   *   right – right edge of the label text that reaches furthest right.
   * When tip labels are off, `right` is where the text would have started.
   * @param {object[]} tipNodes  the clade's tips
   * @param {(x:number)=>number} toX
   */
  _cladeLabelEdges(tipNodes, toX) {
    const tipOuterR = this.tipRadius > 0 ? this.tipRadius + (this.tipHaloSize ?? 0) : 0;
    const outlineR  = Math.max(tipOuterR, 5);
    const overhead  = this._labelOverhead ?? (outlineR + (this.tipLabelSpacing ?? 0));
    const aligned   = this.tipLabelAlign && this.tipLabelAlign !== 'off';
    const alignX    = aligned ? toX(this.maxX) + this._collapsedShapeOverhangPx(toX(1) - toX(0)) : null;
    let left = -Infinity, right = -Infinity;
    for (const n of tipNodes) {
      const tipX = alignX ?? (toX(this._collapsedShapeWX(n)) + this._collapsedShapeHalf(n));
      const l = tipX + overhead;   // where the label text starts (after spacing and any label shapes)
      const r = l + (this._tipLabelWidths?.get(n.id) ?? 0);
      if (l > left)  left  = l;
      if (r > right) right = r;
    }
    return { left, right };
  }

  /**
   * Trace a rounded-rectangle path into ctx.
   * External corners use `r`; path is always closed by the caller.
   */
  _roundedRectPath(ctx, x, y, w, h, r) {
    traceRoundedRectPath(ctx, x, y, w, h, r);
  }

  /**
   * Trace the TOP-LEFT boundary of a clade outline.
   * Always follows the topmost child at each level (preorder topmost-child spine).
   *
   * At each shoulder the path steps:
   *   1. Vertically to (cur.x − pad, topChild.y − pad)  — corner above the branch
   *   2. Horizontally to (topChild.x − pad, topChild.y − pad)  — right to child column
   *
   * moveTo: (root.x − pad, root.y)
   * Ends at: (topTip.x − pad, topTip.y − pad)
   * Caller then appends the right edge and calls _addBotCladeOutlinePath().
   */
  _buildCladeOutlinePath(ctx, rootNode, pad, r, leftPad = pad, topPadY = null) {
    const topChild = (n) => {
      if (n.isTip || !n.children?.length) return null;
      return n.children.map(id => this.nodeMap.get(id)).filter(Boolean)
        .reduce((best, c) => c.y < best.y ? c : best);
    };
    traceCladeTopPath(ctx, {
      rootNode,
      pad,
      radius: r,
      leftPad,
      topPadY,
      getTopChild: topChild,
      toX: x => this._wx(x),
      toY: y => this._wy(y),
    });
  }

  /**
   * Trace the BOTTOM-LEFT return path from the bottommost tip back to the
   * clade root, following the bottommost-child spine in reverse.
   *
   * Assumes cursor is at (rightEdge, botTip.y + pad) when called.
   * At each shoulder the path steps:
   *   1. Horizontally to (parent.x − pad, child.y + pad)  — corner below the branch
   *   2. Vertically   to (parent.x − pad, parent.y)       — up to parent row
   *
   * Ends at (root.x − pad, root.y).  Caller calls closePath().
   */
  _addBotCladeOutlinePath(ctx, rootNode, pad, r, leftPad = pad, botPadY = null) {
    const botChild = (n) => {
      if (n.isTip || !n.children?.length) return null;
      return n.children.map(id => this.nodeMap.get(id)).filter(Boolean)
        .reduce((best, c) => c.y > best.y ? c : best);
    };
    traceCladeBottomPath(ctx, {
      rootNode,
      pad,
      radius: r,
      leftPad,
      botPadY,
      getBottomChild: botChild,
      toX: x => this._wx(x),
      toY: y => this._wy(y),
    });
  }

  /**
   * Trace the right-side staircase (outlineTips mode) top → bottom.
   * Cursor must be at the start of the top boundary (startY) when called.
   * Each tip gets its own right-edge column; the path steps between tips at
   * their midpoints.  Ends at (botTip.x + …, endY).
   *
   * @param {number} startY  Screen y at the top of the first tip (e.g. topTip.y − pad)
   * @param {number} endY    Screen y at the bottom of the last tip (e.g. botTip.y + pad)
   */
  _addRightOutlinePath(ctx, tipNodes, startY, endY, pad, r, outlineR) {
    const _hN = t => (t.isCollapsed && t.collapsedTipCount) ? t.collapsedTipCount / 2 : 0;
    traceCladeRightPath(ctx, {
      tipNodes,
      startY,
      endY,
      pad,
      radius: r,
      toX: x => this._wx(x),
      toY: y => this._wy(y),
      getTipX: t => this._tipRightWX(t),
      getHalfY: _hN,
    });
  }

  /** Add or update a clade highlight.  `colour` is optional (falls back to cladeHighlightColour). */
  addCladeHighlight(nodeId, colour) {
    this._cladeHighlights.set(nodeId, { colour: colour ?? null });
    this._dirty = true;
  }

  /** Remove the highlight for the given clade root node id. */
  removeCladeHighlight(nodeId) {
    this._cladeHighlights.delete(nodeId);
    this._dirty = true;
  }

  /** Remove all clade highlights. */
  clearCladeHighlights() {
    this._cladeHighlights.clear();
    this._dirty = true;
  }

  /**
   * Update one or more clade-highlight style properties without touching any
   * other renderer settings.  Safe to call with a partial object from a slider
   * or select-change handler.
   */
  setCladeHighlightStyle(s) {
    if ('cladeHighlightLeftEdge'      in s) this.cladeHighlightLeftEdge      = s.cladeHighlightLeftEdge;
    if ('cladeHighlightRightEdge'     in s) this.cladeHighlightRightEdge     = s.cladeHighlightRightEdge;
    if ('cladeHighlightPadding'       in s) this.cladeHighlightPadding       = +s.cladeHighlightPadding;
    if ('cladeHighlightRadius'        in s) this.cladeHighlightRadius        = +s.cladeHighlightRadius;
    if ('cladeHighlightStrokeWidth'   in s) this.cladeHighlightStrokeWidth   = +s.cladeHighlightStrokeWidth;
    if ('cladeHighlightFillOpacity'   in s) this.cladeHighlightFillOpacity   = +s.cladeHighlightFillOpacity;
    if ('cladeHighlightStrokeOpacity' in s) this.cladeHighlightStrokeOpacity = +s.cladeHighlightStrokeOpacity;
    if ('cladeHighlightColour'        in s) this.cladeHighlightColour        = s.cladeHighlightColour;
    this._dirty = true;
  }

  /** Update the colour of an existing highlight. Returns false if not found. */
  setCladeHighlightColour(nodeId, colour) {
    const hl = this._cladeHighlights.get(nodeId);
    if (!hl) return false;
    hl.colour = colour;
    this._dirty = true;
    return true;
  }

  /** Serialise all highlights to a plain-object array (for save/restore). */
  getCladeHighlightsData() {
    return [...this._cladeHighlights.entries()].map(([id, hl]) => ({ id, colour: hl.colour }));
  }

  /** Restore highlights from serialised data (e.g. loaded from saved settings). */
  setCladeHighlightsData(arr) {
    this._cladeHighlights.clear();
    for (const { id, colour } of arr) this._cladeHighlights.set(id, { colour: colour ?? null });
    this._dirty = true;
  }

  _drawNodeBars(yWorldMin, yWorldMax) {
    if (!this.nodeBarsEnabled || !this.nodes) return;
    const schema = this._annotationSchema;
    if (!schema) return;
    const heightDef = schema.get('height');
    if (!heightDef) return;
    const configs = this._nodeBarConfigs(heightDef);
    if (!configs.length) return;
    const medianKey = heightDef.group.median;  // e.g. 'height_median'
    const rangeKey  = heightDef.group.range;   // e.g. 'height_range'
    // Use the absolute height of the layout root, not this.maxX, so that HPD
    // values (always in absolute-height units) map to the correct world-x even
    // when the subtree does not contain the most-recent tip of the full dataset.
    const maxX      = this._rootHeightRef();
    const ctx       = this.ctx;
    const layers = buildNodeBarPrimitives({
      nodes: this._vInner,
      configs,
      maxX,
      medianKey,
      rangeKey,
      lineMode: this.nodeBarsLine,
      includeRange: this.nodeBarsRange,
      toX: x => this._wx(x),
      toY: y => this._wy(y),
      passFilter: node => this._passesFilter(this._nodeBarsFilterId, node),
    });

    for (const layer of layers) {
      const cfg = layer.config;
      const col = cfg.color;

      // Pass 1: fill
      ctx.fillStyle = col;
      ctx.globalAlpha = cfg.fillOpacity;
      for (const r of layer.rects) {
        ctx.fillRect(r.xLeft, r.cy - r.halfW, r.xRight - r.xLeft, r.halfW * 2);
      }
      ctx.globalAlpha = 1;

      // Pass 2: stroke box
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.globalAlpha = cfg.strokeOpacity;
      ctx.beginPath();
      for (const r of layer.rects) {
        ctx.rect(r.xLeft, r.cy - r.halfW, r.xRight - r.xLeft, r.halfW * 2);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Curves are filled closed shapes, so render the interior separately.
      if (layer.curves.length > 0) {
        ctx.fillStyle = col;
        ctx.globalAlpha = cfg.fillOpacity;
        for (const c of layer.curves) {
          if (!c?.points?.length) continue;
          ctx.beginPath();
          ctx.moveTo(c.points[0].x, c.points[0].y);
          for (let i = 1; i < c.points.length; i++) {
            ctx.lineTo(c.points[i].x, c.points[i].y);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.globalAlpha = cfg.strokeOpacity;
        for (const c of layer.curves) {
          if (!c?.points?.length) continue;
          ctx.beginPath();
          ctx.moveTo(c.points[0].x, c.points[0].y);
          for (let i = 1; i < c.points.length; i++) {
            ctx.lineTo(c.points[i].x, c.points[i].y);
          }
          ctx.closePath();
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Pass 3: mean/median line
      if (this.nodeBarsLine !== 'off') {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.globalAlpha = cfg.strokeOpacity;
        ctx.beginPath();
        for (const l of layer.lines) {
          ctx.moveTo(l.xLine, l.cy - l.halfW);
          ctx.lineTo(l.xLine, l.cy + l.halfW);
        }
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
      }

      // Pass 4: range whiskers
      if (this.nodeBarsRange && rangeKey) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.globalAlpha = cfg.strokeOpacity;
        ctx.beginPath();
        for (const w of layer.whiskers) {
          ctx.moveTo(w.xHpdL, w.cy);
          ctx.lineTo(w.xRangeL, w.cy);
          ctx.moveTo(w.xRangeL, w.cy - w.capH);
          ctx.lineTo(w.xRangeL, w.cy + w.capH);
          ctx.moveTo(w.xHpdR, w.cy);
          ctx.lineTo(w.xRangeR, w.cy);
          ctx.moveTo(w.xRangeR, w.cy - w.capH);
          ctx.lineTo(w.xRangeR, w.cy + w.capH);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  /** Draw all branches: horizontal segments, rounded-elbow arcs, root stub, vertical connectors. */
  _drawBranches(yWorldMin, yWorldMax) {
    const ctx = this.ctx;
    const er = this.elbowRadius;
    const rootNode = this.nodes?.[0] ?? null;
    const rootStubLength = rootNode
      ? ((this._viewSubtreeRootId === null)
          ? (this.rootStemPct ?? 0) / 100 * this.maxX * this.scaleX
          : this.rootStubLength)
      : 0;

    const geom = buildBranchPrimitives({
      horizontalNodes: this._vAll,
      verticalNodes: this.nodes,
      nodeMap: this.nodeMap,
      toX: x => this._wx(x),
      toY: y => this._wy(y),
      elbowRadius: er,
      yWorldMin,
      yWorldMax,
      rootNode,
      rootStubLength,
    });

    ctx.save();
    ctx.lineWidth = this.branchWidth;
    ctx.strokeStyle = this.branchColor;
    ctx.lineCap = 'round';

    const hasColourBy = !!(this._branchColourBy && this._branchColourScale);
    if (!hasColourBy) {
      ctx.beginPath();
      for (const h of geom.horizontals) {
        ctx.moveTo(h.x1, h.y1);
        ctx.lineTo(h.x2, h.y2);
      }
      ctx.stroke();

      if (er > 0) {
        ctx.beginPath();
        for (const a of geom.elbows) {
          ctx.moveTo(a.moveX, a.moveY);
          ctx.arcTo(a.x1, a.y1, a.x2, a.y2, a.r);
        }
        ctx.stroke();
      }

      if (geom.rootStub) {
        ctx.beginPath();
        ctx.moveTo(geom.rootStub.x1, geom.rootStub.y1);
        ctx.lineTo(geom.rootStub.x2, geom.rootStub.y2);
        ctx.stroke();
      }

      ctx.beginPath();
      for (const v of geom.verticals) {
        ctx.moveTo(v.x1, v.y1);
        ctx.lineTo(v.x2, v.y2);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    const key = this._branchColourBy;
    const colourForNode = (node) => {
      if (!node || !key) return this.branchColor;
      const def = this._annotationSchema?.get(key);
      const tipOnly = def && !def.onNodes && def.onTips && key !== 'user_colour';
      const value = tipOnly ? this._aggregateTipValue(node, key) : this._statValue(node, key);
      return this._branchColourForValue(value) ?? this.branchColor;
    };

    const strokeGrouped = (items, pathFn) => {
      const groups = new Map();
      for (const item of items) {
        const c = item._color || this.branchColor;
        if (!groups.has(c)) groups.set(c, []);
        groups.get(c).push(item);
      }
      for (const [color, list] of groups) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        for (const item of list) pathFn(item);
        ctx.stroke();
      }
    };

    const colouredHorizontals = geom.horizontals.map(h => ({ ...h, _color: colourForNode(h.node) }));
    strokeGrouped(colouredHorizontals, h => {
      ctx.moveTo(h.x1, h.y1);
      ctx.lineTo(h.x2, h.y2);
    });

    if (er > 0) {
      const colouredElbows = geom.elbows.map(a => ({ ...a, _color: colourForNode(a.node) }));
      strokeGrouped(colouredElbows, a => {
        ctx.moveTo(a.moveX, a.moveY);
        ctx.arcTo(a.x1, a.y1, a.x2, a.y2, a.r);
      });
    }

    if (geom.rootStub) {
      const rootColor = colourForNode(rootNode);
      ctx.strokeStyle = rootColor;
      ctx.beginPath();
      ctx.moveTo(geom.rootStub.x1, geom.rootStub.y1);
      ctx.lineTo(geom.rootStub.x2, geom.rootStub.y2);
      ctx.stroke();
    }

    const colouredVerticals = geom.verticals.map(v => ({ ...v, _color: colourForNode(v.node) }));
    strokeGrouped(colouredVerticals, v => {
      ctx.moveTo(v.x1, v.y1);
      ctx.lineTo(v.x2, v.y2);
    });

    ctx.restore();
  }

  /**
   * Half-width in pixels (radius, or half the side) of the circle / square /
   * equilateral triangle drawn for a collapsed clade; 0 for clade triangles or when the
   * node is not collapsed.  The collapsed clade with the most tips gets
   * _collapsedCladeMaxSize as its diameter; the rest scale by tip count, either
   * linearly ('radius') or so that area is proportional ('area').
   */
  _collapsedShapeHalf(node) {
    if (!node?.isCollapsed || (this._collapsedCladeShape ?? 'triangle') === 'triangle') return 0;
    if (this._ccMaxTipsNodes !== this.nodes) {
      let m = 1;
      for (const n of this.nodes || []) {
        if (n.isCollapsed && n.collapsedRealTips > m) m = n.collapsedRealTips;
      }
      this._ccMaxTips      = m;
      this._ccMaxTipsNodes = this.nodes;
    }
    return this._collapsedHalfFor(node.collapsedRealTips || 1, this._ccMaxTips);
  }

  /** Half-width (px) of the shape for a clade of `count` tips when the largest has `nMax`. */
  _collapsedHalfFor(count, nMax) {
    const frac = Math.min(1, Math.max(0, count / Math.max(1, nMax)));
    const f    = this._collapsedCladeSizeBy === 'radius' ? frac : Math.sqrt(frac);
    return Math.max(2, f * (this._collapsedCladeMaxSize ?? 30) / 2);
  }

  /**
   * Layout hook for the Spacing setting (circle / square / triangle shapes):
   * returns a function for computeLayoutFromGraph's `collapsedCladeRowsFor`
   * option, or null when spacing is off.  At spacing 0 every collapsed clade
   * takes one tip row; at 1 each takes as many rows as its shape is tall at the
   * fit-to-window scale, so neighbouring shapes just clear each other.
   */
  collapsedRowsResolver() {
    const spacing = this._collapsedCladeSpacing ?? 0;
    if ((this._collapsedCladeShape ?? 'triangle') === 'triangle' || !(spacing > 0)) return null;
    return (counts, nPlain) => {
      const nMax = Math.max(1, ...counts);
      const edge = (this._collapsedCladeStrokeWidth ?? 1) / 2 + (this._collapsedCladeHaloSize ?? this.tipHaloSize ?? 0);
      const hOf  = c => 2 * (this._collapsedShapeHalfHeight(this._collapsedHalfFor(c, nMax)) + edge) + 2;
      const hs   = counts.map(hOf);
      const n    = nPlain + counts.length;
      const plotH = Math.max(50, (this.canvas?.clientHeight ?? 0) - (this.treePaddingTop ?? 0) - (this.treePaddingBottom ?? 0));
      // Fit-to-window row height s satisfies  plotH = s · (rows − 1)  where a
      // shape taller than a row takes 1 + spacing·(h/s − 1) rows.  Iterate on
      // which shapes are taller than a row; s only ever shrinks.
      let s = n > 1 ? plotH / (n - 1) : plotH;
      for (let iter = 0; iter < 30; iter++) {
        let nBig = 0, sumBig = 0;
        for (const h of hs) if (h > s) { nBig++; sumBig += h; }
        const denom = n - spacing * nBig - 1;
        const next  = denom > 0 ? (plotH - spacing * sumBig) / denom : 0;
        const clamped = Math.max(1, Math.min(s, next));   // floor at 1 px per row
        if (Math.abs(clamped - s) < 1e-6) break;
        s = clamped;
      }
      return (count) => 1 + spacing * (Math.max(1, hOf(count) / s) - 1);
    };
  }

  /**
   * Total width (px) of the tip-label shapes drawn between a tip and its label
   * text (margin, shape 1, extra shapes and their gaps); 0 when none are shown.
   * Derived from _labelOverhead, which _measureLabels keeps in step with drawing.
   */
  _tipLabelShapesWidth() {
    if (this._labelOverhead == null) return 0;
    const tipOuterR = this.tipRadius > 0 ? this.tipRadius + (this.tipHaloSize ?? 0) : 0;
    return Math.max(0, this._labelOverhead - Math.max(tipOuterR, 5) - (this.tipLabelSpacing ?? 0));
  }

  /** The collapsed-clade nodes of the current layout (cached per layout). */
  _collapsedNodes() {
    if (this._ccNodesFor !== this.nodes) {
      this._ccNodes    = (this.nodes || []).filter(n => n.isCollapsed);
      this._ccNodesFor = this.nodes;
    }
    return this._ccNodes;
  }

  /**
   * How far (px) circle / square / triangle collapsed shapes reach to the right
   * of the rightmost tip, at `pxPerX` pixels per world unit.  The aligned
   * tip-label column is shifted right by this much so shapes never overlap it.
   * 0 for clade triangles.
   */
  _collapsedShapeOverhangPx(pxPerX = this.scaleX) {
    if ((this._collapsedCladeShape ?? 'triangle') === 'triangle') return 0;
    const edge = (this._collapsedCladeStrokeWidth ?? 1) / 2 + (this._collapsedCladeHaloSize ?? this.tipHaloSize ?? 0);
    let over = 0;
    for (const n of this._collapsedNodes()) {
      const o = (this._collapsedShapeWX(n) - this.maxX) * pxPerX + this._collapsedShapeHalf(n) + edge;
      if (o > over) over = o;
    }
    return Math.ceil(over);
  }

  /**
   * World-x at which a collapsed clade's shape sits: for a clade triangle (and
   * for ordinary tips) the node's right-hand extent; for circle / square /
   * triangle shapes the x of the clade's latest (most divergent) tip, its
   * earliest (least divergent) tip, or the midpoint of the two, per
   * _collapsedCladePosition.
   */
  _collapsedShapeWX(node) {
    const maxX = node.collapsedMaxX ?? node.x;
    const pos  = this._collapsedCladePosition ?? 'latest';
    if (!node.isCollapsed || pos === 'latest' || (this._collapsedCladeShape ?? 'triangle') === 'triangle') return maxX;
    if (node._ccMinX === undefined) {
      let m = Infinity;
      for (const t of node.collapsedTipNames ?? []) if (t.x < m) m = t.x;
      node._ccMinX = Number.isFinite(m) ? Math.min(m, maxX) : maxX;
    }
    return pos === 'earliest' ? node._ccMinX : (node._ccMinX + maxX) / 2;
  }

  /** True when a collapsed clade shows one label per enclosed tip (full-height, unnamed triangle). */
  _collapsedShowsTipLabels(node) {
    return (this._collapsedCladeShape ?? 'triangle') === 'triangle'
      && !!node.collapsedTipNames
      && Math.round(node.collapsedTipCount) >= node.collapsedRealTips
      && !(node.annotations?.['Name']?.trim());
  }

  /**
   * World-x of the right-hand extent of a tip or collapsed clade (including the
   * radius of a circle / square collapsed shape).  `pxPerX` is the horizontal
   * scale in pixels per world unit.
   */
  _tipRightWX(node, pxPerX = this.scaleX) {
    const half = this._collapsedShapeHalf(node);
    return this._collapsedShapeWX(node) + (half > 0 && pxPerX > 0 ? half / pxPerX : 0);
  }

  /**
   * Half-height in px of a collapsed-clade shape whose half-width is `half`.
   * The equilateral triangle ('equilateral', apex to the left) is 2·half wide,
   * so its vertical side is 4·half/√3; circles and squares are as tall as wide.
   */
  _collapsedShapeHalfHeight(half) {
    return this._collapsedCladeShape === 'equilateral' ? half * 2 / Math.sqrt(3) : half;
  }

  /**
   * Draw a selection / hover marker on a collapsed clade drawn as a circle,
   * square or triangle: a ring just outside the shape's outline and a
   * translucent fill over it.  Returns false (drawing nothing) for any other node.
   */
  _drawCollapsedShapeMarker(node, { ringColor, ringWidth, ringOpacity, fillColor, fillOpacity }) {
    const half0 = this._collapsedShapeHalf(node);
    if (!(half0 > 0)) return false;
    const ctx   = this.ctx;
    const shape = this._collapsedCladeShape;
    const cx    = this._wx(this._collapsedShapeWX(node));
    const cy    = this._wy(node.y);
    const half  = half0 + (this._collapsedCladeStrokeWidth ?? 1) / 2 + ringWidth / 2 + 1;
    const halfH = this._collapsedShapeHalfHeight(half);
    ctx.beginPath();
    if (shape === 'circle') {
      ctx.arc(cx, cy, half, 0, Math.PI * 2);
    } else if (shape === 'equilateral') {
      ctx.moveTo(cx - half, cy);
      ctx.lineTo(cx + half, cy - halfH);
      ctx.lineTo(cx + half, cy + halfH);
      ctx.closePath();
    } else {
      ctx.rect(cx - half, cy - half, half * 2, half * 2);
    }
    ctx.save();
    ctx.lineJoin    = 'round';
    ctx.globalAlpha = ringOpacity;
    ctx.strokeStyle = ringColor;
    ctx.lineWidth   = ringWidth;
    ctx.stroke();
    ctx.globalAlpha = fillOpacity;
    ctx.fillStyle   = fillColor;
    ctx.fill();
    ctx.restore();
    return true;
  }

  /** Draw collapsed-clade shapes (clade triangle, circle, square or equilateral triangle) over the branches. */
  _drawCollapsedClades(yWorldMin, yWorldMax) {
    if (!this.nodes) return;
    const ctx      = this.ctx;
    const opacity  = this._collapsedCladeOpacity;
    const tipHalo  = this._collapsedCladeHaloSize ?? this.tipHaloSize;
    const shape    = this._collapsedCladeShape ?? 'triangle';

    // Two passes so that every shape sits on top of every branch: pass 0 draws the
    // branch-style lines running to circle / square / triangle shapes, pass 1 the shapes.
    for (let pass = shape === 'triangle' ? 1 : 0; pass < 2; pass++)
    for (const node of this.nodes) {
      if (!node.isCollapsed) continue;

      // Use the layout height stored on the node (from the collapsedCladeSpan option
      // passed to computeLayoutFromGraph) so the triangle exactly spans the rows.
      const halfN = node.collapsedTipCount / 2;
      const half  = this._collapsedShapeHalf(node);   // 0 for triangles

      // Cull: bottom of shape above viewport or top below viewport
      const halfH      = this._collapsedShapeHalfHeight(half);
      const halfWorldY = half > 0 ? halfH / this.scaleY : halfN;
      if (node.y + halfWorldY < yWorldMin || node.y - halfWorldY > yWorldMax) continue;

      const apexSX  = this._wx(node.x);
      const apexSY  = this._wy(node.y);
      const baseSX  = this._wx(this._collapsedShapeWX(node));
      const topSY   = this._wy(node.y - halfN);
      const botSY   = this._wy(node.y + halfN);

      const colour = node.collapsedColour ?? this.tipShapeColor;

      // Adds the shape outline to the current path (no beginPath) so it can be
      // reused for the halo clip, halo stroke, fill and outline.
      const tracePath = () => {
        if (shape === 'circle') {
          ctx.moveTo(baseSX + half, apexSY);
          ctx.arc(baseSX, apexSY, half, 0, Math.PI * 2);
        } else if (shape === 'square') {
          ctx.rect(baseSX - half, apexSY - half, half * 2, half * 2);
        } else if (shape === 'equilateral') {
          ctx.moveTo(baseSX - half, apexSY);
          ctx.lineTo(baseSX + half, apexSY - halfH);
          ctx.lineTo(baseSX + half, apexSY + halfH);
        } else {
          ctx.moveTo(apexSX, apexSY);
          ctx.lineTo(baseSX, topSY);
          ctx.lineTo(baseSX, botSY);
        }
        ctx.closePath();
      };

      // Circle / square: a branch-style line from the clade's root node to the
      // shape, which is centred at the x of the clade's most divergent tip.
      if (pass === 0) {
        if (!(half > 0 && baseSX - half > apexSX)) continue;
        ctx.save();
        ctx.strokeStyle = this.branchColor;
        ctx.lineWidth   = this.branchWidth;
        ctx.lineCap     = 'butt';
        ctx.beginPath();
        ctx.moveTo(apexSX, apexSY);
        ctx.lineTo(baseSX - half, apexSY);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      // Halo: bg-coloured stroke clipped to the exterior of the shape so
      // it only appears outside the edge and never bleeds through a translucent fill.
      if (tipHalo > 0) {
        ctx.save();
        // Clip region = full canvas rect XOR shape interior (even-odd rule).
        // This restricts all subsequent drawing to the area outside the shape.
        ctx.beginPath();
        ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
        tracePath();
        ctx.clip('evenodd');

        ctx.strokeStyle = this._collapsedCladeBgColor || this.tipShapeBgColor;
        ctx.lineWidth   = tipHalo * 2;
        ctx.beginPath();
        tracePath();
        ctx.stroke();
        ctx.restore();
      }

      // Build the shape path once and reuse it for fill + outline.
      ctx.beginPath();
      tracePath();

      // Circle / square / triangle: back the translucent fill with the canvas
      // background so branches underneath do not show through the shape.
      if (half > 0 && opacity < 1) {
        ctx.fillStyle = this.bgColor;
        ctx.fill();
      }
      ctx.globalAlpha = opacity;
      ctx.fillStyle   = colour;
      ctx.fill();
      ctx.globalAlpha = 1;
      // Outline in the clade colour, using the configured stroke width and opacity.
      const sw = this._collapsedCladeStrokeWidth ?? 1;
      if (sw > 0) {
        ctx.globalAlpha = this._collapsedCladeStrokeOpacity ?? 1;
        ctx.strokeStyle = colour;
        ctx.lineWidth   = sw;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  /** Draw node/tip shapes (halos + fills) and tip labels. */
  _drawNodesAndLabels(yWorldMin, yWorldMax) {
    const ctx = this.ctx;

    // ── Node shape rendering ───────────────────────────────────────────────────
    const r     = this.tipRadius;       // tip shape radius  (0 = invisible)
    // Halo stroke extends tipHaloSize px outward from the shape edge.
    const tipHalo  = this.tipHaloSize;

    // Label x-offset: leave at least 5 px even when tip shapes are hidden.
    const outlineR = Math.max(r + tipHalo, 5);
    const tipLabelSpacing = this.tipLabelSpacing;

    ctx.font         = this._tipFont(this.fontSize);
    ctx.textBaseline = 'middle';
    // Show labels only when tips are spaced at least half a label-height apart.
    // In hyperbolic-stretch mode labels are assessed per-node (see _showLabelAt).
    const showLabels = this.scaleY >= this.fontSize * 0.5 || this._hypFocusScreenY !== null;

    // ── Node and tip circle shapes ────────────────────────────────────────────
    // Halos are drawn before fills so halo rings sit visually behind all fills.
    const wx = x => this._wx(x);
    const wy = y => this._wy(y);
    // A collapsed clade drawn as a circle / square / triangle shows no node shape
    // at its root: the branch line simply runs on to the shape.
    const _vNodeShapes = (this._collapsedCladeShape ?? 'triangle') === 'triangle'
      ? this._vInner
      : this._vInner.filter(n => !n.isCollapsed);
    this._nodeCircleRenderer.drawHalos(ctx, _vNodeShapes, wx, wy);
    this._tipCircleRenderer.drawHalos(ctx, this._vTips, wx, wy);
    this._nodeCircleRenderer.drawFills(ctx, _vNodeShapes, wx, wy);
    this._tipCircleRenderer.drawFills(ctx, this._vTips, wx, wy);

    // Shape / label variables – hoisted before the labels pass so shapes can
    // be drawn even when tip labels are hidden due to density.
    // In aligned mode every label is drawn at the column corresponding to the
    // rightmost tip; null means normal (per-tip) positioning.
    const _align     = this.tipLabelAlign; // 'off'|'aligned'|'dashed'|'dots'|'solid'
    // Always use the aligned column when the layout option is set, even when
    // tip labels are hidden due to density, so shapes stay in the same column.
    const alignLabelX = (_align && _align !== 'off')
      ? this._wx(this.maxX) + outlineR + this._collapsedShapeOverhangPx()
      : null;

    // Tip-label shapes: thin coloured swatches drawn to the left of label text.
    const _shape    = this._tipLabelShape;
    const _shSz     = _shape !== 'off' ? this._shapeSize(this._tipLabelShapeSize, _shape) : 0;
    const _shML      = _shape !== 'off' ? this._tipLabelShapeMarginLeft  : 0;
    const _shSpacing = _shape !== 'off' ? this._tipLabelShapeSpacing     : 0;
    // Extra shapes (2..N): each uses shape 1's size/spacing; drawn sequentially after shape 1.
    const _extraShapes = _shape !== 'off' ? this._tipLabelShapesExtra : [];
    // Collect active extra shapes (terminate at first 'off').
    const _activeXShapes = [];
    for (const s of _extraShapes) { if (s === 'off') break; _activeXShapes.push(s); }
    // Offset from baseX past shape 1: extra shapes sit immediately after shape 1,
    // and tipLabelSpacing controls the final gap between the rightmost shape and text.
    const _shOffset = _shML + _shSz + (_activeXShapes.length > 0 ? _shSpacing : 0);
    // Total width of all active extra shapes with appropriate inter-shape gaps.
    let _extraTotalOff = 0;
    for (let i = 0; i < _activeXShapes.length; i++) {
      _extraTotalOff += this._shapeSize(this._tipLabelShapeSize, _activeXShapes[i])
        + (i < _activeXShapes.length - 1 ? _shSpacing : 0);
    }
    // Helper: text x position for a given base x (all shapes accounted for).
    const _tx = (baseX) => baseX + _shOffset + _extraTotalOff + tipLabelSpacing;
    const _pdFor = (node) => this._tipLabelPartData?.get(node.id) ?? this._tipLabelParts(node);
    const _drawTipLabelParts = (node, baseX, y) => {
      const pd = _pdFor(node);
      if (!pd?.parts?.length) return;
      let x = _tx(baseX);
      ctx.fillText(pd.parts[0], x, y);
      for (let i = 1; i < pd.parts.length; i++) {
        const mode = pd.modes?.[i - 1] ?? 'append';
        const prevW = mode === 'align'
          ? (this._tipLabelSegmentMax?.[i - 1] ?? pd.widths?.[i - 1] ?? ctx.measureText(pd.parts[i - 1]).width)
          : (pd.widths?.[i - 1] ?? ctx.measureText(pd.parts[i - 1]).width);
        x += prevW + tipLabelSpacing;
        ctx.fillText(pd.parts[i], x, y);
      }
    };

    // Pass 3 – labels (two sub-passes when selection active: dim then bright)
    if (showLabels) {
      const hasSelection  = this._selectedTipIds.size > 0;
      const dimColor      = this.dimLabelColor;

      // Sub-pass 3-pre: connector lines (aligned + line styles only).
      if (alignLabelX !== null && _align !== 'aligned') {
        ctx.save();
        if      (_align === 'dashed') ctx.setLineDash([3, 4]);
        else if (_align === 'dots')   ctx.setLineDash([1, 4]);
        // 'solid': leave dash array empty
        ctx.lineWidth   = 0.35;
        ctx.strokeStyle = this.dimLabelColor;
        ctx.beginPath();
        for (const node of this.nodes) {
          if (!node.isTip) continue;
          // Full-height collapsed clades WITHOUT a Name annotation: draw per-tip connectors
          // (one per virtual tip row, matching the individual tip labels drawn below).
          if (node.isCollapsed && this._collapsedShowsTipLabels(node)) {
            const _halfN = node.collapsedTipCount / 2;
            if (node.y + _halfN < yWorldMin || node.y - _halfN > yWorldMax) continue;
            const N    = node.collapsedRealTips;
            const topY = node.y - (N - 1) / 2;
            const tipEdgeX = this._wx(node.collapsedMaxX);
            const lineEndX = alignLabelX + (_shOffset > 0 ? _shML : 0);
            if (lineEndX - tipEdgeX >= 8) {
              for (let i = 0; i < N; i++) {
                const wy = topY + i;
                if (wy < yWorldMin || wy > yWorldMax) continue;
                if (!this._showLabelAt(wy)) continue;
                ctx.moveTo(tipEdgeX, this._wy(wy));
                ctx.lineTo(lineEndX, this._wy(wy));
              }
            }
            continue;
          }
          // Compressed clades and full-height named clades: a single connector line is
          // drawn in Pass 3-collapsed (outside this block). Skip them here.
          if (node.isCollapsed) continue;
          // Regular tips: cull by node.y.
          if (node.y < yWorldMin || node.y > yWorldMax) continue;
          if (!this._showLabelAt(node.y)) continue;
          const tipEdgeX = this._wx(node.x) + outlineR;
          // End just before shape (or text when no shape), leaving a gap.
          const lineEndX = alignLabelX + (_shOffset > 0 ? _shML : 0);
          if (lineEndX - tipEdgeX < 8) continue;  // tip already at/near label column
          const sy = this._wy(node.y);
          ctx.moveTo(tipEdgeX, sy);
          ctx.lineTo(lineEndX, sy);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (hasSelection) {
        // Sub-pass 3a: unselected labels in dim grey
        ctx.fillStyle = dimColor;
        for (const node of this._vTips) {
          if (!this._passesFilter(this._tipLabelsFilterId, node)) continue;
          if (this._selectedTipIds.has(node.id)) continue;
          if (!this._showLabelAt(node.y)) continue;
          const _pd = _pdFor(node);
          if (!_pd?.parts?.length) continue;
          const _bX = alignLabelX ?? (this._wx(node.x) + outlineR);
          _drawTipLabelParts(node, _bX, this._wy(node.y));
        }
        // Sub-pass 3b: selected labels in bold + selected colour
        ctx.fillStyle = this.selectedLabelColor;
        ctx.font = this._selectedFont(this.fontSize);
        for (const node of this._vTips) {
          if (!this._passesFilter(this._tipLabelsFilterId, node)) continue;
          if (!this._selectedTipIds.has(node.id)) continue;
          if (!this._showLabelAt(node.y)) continue;
          const _pd = _pdFor(node);
          if (!_pd?.parts?.length) continue;
          const _bX = alignLabelX ?? (this._wx(node.x) + outlineR);
          _drawTipLabelParts(node, _bX, this._wy(node.y));
        }
        ctx.font = this._tipFont(this.fontSize);
      } else if (this._labelColourBy && this._labelColourScale) {
        const key = this._labelColourBy;
        for (const node of this._vTips) {
          if (!this._passesFilter(this._tipLabelsFilterId, node)) continue;
          if (!this._showLabelAt(node.y)) continue;
          const _pd = _pdFor(node);
          if (!_pd?.parts?.length) continue;
          const val = this._statValue(node, key);
          const _bX = alignLabelX ?? (this._wx(node.x) + outlineR);
          ctx.fillStyle = this._labelColourForValue(val) ?? this.labelColor;
          _drawTipLabelParts(node, _bX, this._wy(node.y));
        }
      } else {
        ctx.fillStyle = this.labelColor;
        for (const node of this._vTips) {
          if (!this._passesFilter(this._tipLabelsFilterId, node)) continue;
          if (!this._showLabelAt(node.y)) continue;
          const _pd = _pdFor(node);
          if (!_pd?.parts?.length) continue;
          const _bX = alignLabelX ?? (this._wx(node.x) + outlineR);
          _drawTipLabelParts(node, _bX, this._wy(node.y));
        }
      }

    }

    // Pass 3-collapsed: labels (and per-clade connector lines) for collapsed clade nodes.
    // Outside the showLabels gate so clade labels appear whenever the triangle has enough
    // pixel height, regardless of overall tip-label density.
    // Uses the main typeface (_typefaceKey/_typefaceStyle) unless overridden; label size is
    // independently controlled by _collapsedCladeFontSize.
    if (!this._tipLabelsOff && this.tipLabelAnnotation === null) {
      const hasSelection   = this._selectedTipIds.size > 0;
      const isSelected     = (node) => this._mrcaNodeId === node.id;
      const _cladeFontSize = this._collapsedCladeFontSize ?? this.fontSize;

      // Connector lines for clade labels (dashed / dots / solid alignment modes).
      // Draws ONE line per clade to its label Y (the clade centre, clamped to viewport).
      // Full-height no-Name clades already have per-tip connectors from Sub-pass 3-pre.
      if (alignLabelX !== null && _align !== 'aligned') {
        ctx.save();
        if      (_align === 'dashed') ctx.setLineDash([3, 4]);
        else if (_align === 'dots')   ctx.setLineDash([1, 4]);
        ctx.lineWidth   = 0.35;
        ctx.strokeStyle = this.dimLabelColor;
        ctx.beginPath();
        for (const node of this.nodes) {
          if (!node.isCollapsed) continue;
          const _nodeName = node.annotations?.['Name'];
          const _hasName  = _nodeName && _nodeName.trim();
          // Full-height without Name already handled by per-tip connectors.
          if (this._collapsedShowsTipLabels(node)) continue;
          const _halfN = node.collapsedTipCount / 2;
          if (node.y + _halfN < yWorldMin || node.y - _halfN > yWorldMax) continue;
          const _shapeHalf   = this._collapsedShapeHalf(node);
          const _pixelHeight = Math.max(node.collapsedTipCount * this.scaleY, _shapeHalf * 2);
          if (_pixelHeight < _cladeFontSize) continue;  // label won't show; skip connector
          const _labelY  = Math.max(node.y - _halfN, Math.min(node.y + _halfN,
                             Math.max(yWorldMin, Math.min(yWorldMax, node.y))));
          const tipEdgeX = this._wx(this._collapsedShapeWX(node)) + _shapeHalf;
          const lineEndX = alignLabelX + (_shOffset > 0 ? _shML : 0);
          if (lineEndX - tipEdgeX < 8) continue;
          ctx.moveTo(tipEdgeX, this._wy(_labelY));
          ctx.lineTo(lineEndX, this._wy(_labelY));
        }
        ctx.stroke();
        ctx.restore();
      }

      for (const node of this.nodes) {
        if (!node.isCollapsed) continue;
        const _halfN = node.collapsedTipCount / 2;
        if (node.y + _halfN < yWorldMin || node.y - _halfN > yWorldMax) continue;
        const sel = isSelected(node);
        const dim = hasSelection && !sel;
        const _nodeName = node.annotations?.['Name'];
        const _hasName  = _nodeName && _nodeName.trim();
        // At full height with no Name: render individual tip labels (same typeface as tip labels).
        if (this._collapsedShowsTipLabels(node)) {
          const N    = node.collapsedRealTips;
          const topY = node.y - (N - 1) / 2;
          const _bX  = alignLabelX ?? (this._wx(node.collapsedMaxX));
          for (let i = 0; i < node.collapsedTipNames.length; i++) {
            const tip = node.collapsedTipNames[i];
            if (!tip.name) continue;
            const wy = topY + i;
            if (wy < yWorldMin || wy > yWorldMax) continue;
            if (!this._showLabelAt(wy)) continue;
            if (dim) {
              ctx.fillStyle = this.dimLabelColor;
              ctx.font      = this._tipFont(this.fontSize);
            } else if (sel) {
              ctx.fillStyle = this.selectedLabelColor;
              ctx.font      = this._selectedFont(this.fontSize);
            } else if (this._labelColourBy && this._labelColourScale) {
              ctx.font      = this._tipFont(this.fontSize);
              ctx.fillStyle = this._labelColourForValue(this._statValue(tip, this._labelColourBy)) ?? this.labelColor;
            } else {
              ctx.fillStyle = this.labelColor;
              ctx.font      = this._tipFont(this.fontSize);
            }
            ctx.fillText(tip.name, _tx(_bX), this._wy(wy));
          }
        } else {
          // Name or count label — independent clade font size, theme fontFamily.
          const _shapeHalf   = this._collapsedShapeHalf(node);
          const _pixelHeight = Math.max(node.collapsedTipCount * this.scaleY, _shapeHalf * 2);
          if (_pixelHeight < _cladeFontSize) continue;
          const _labelY = Math.max(node.y - _halfN,
                            Math.min(node.y + _halfN,
                              Math.max(yWorldMin, Math.min(yWorldMax, node.y))));
          const _bX  = alignLabelX ?? (this._wx(this._collapsedShapeWX(node)) + _shapeHalf);
          const label = _hasName ? _nodeName.trim() : `${node.collapsedRealTips} tips`;
          ctx.font = this._font(_cladeFontSize, this._collapsedCladeTypefaceKey, this._collapsedCladeTypefaceStyle);
          if (dim) {
            ctx.fillStyle = this.dimLabelColor;
          } else if (sel) {
            ctx.fillStyle = this.selectedLabelColor;
            ctx.font      = this._selectedFont(_cladeFontSize, this._collapsedCladeTypefaceKey, this._collapsedCladeTypefaceStyle);
          } else {
            ctx.fillStyle = this.labelColor;
          }
          ctx.fillText(label, _tx(_bX), this._wy(_labelY));
        }
      }
      ctx.font = this._tipFont(this.fontSize);
    }

    // Pass 3-shapes – label shapes rendered independently of tip-label density
    // so they remain visible even when labels are too dense to show text.
    // Note: alignLabelX is null when showLabels is false, so shapes always
    // fall back to per-tip positioning when labels are hidden.
    if (_shape !== 'off') {
      const _shKey  = this._tipLabelShapeColourBy;
      const _shScl  = this._tipLabelShapeColourScale;
      const _hasSc  = !!(_shKey && _shScl);
      const halfSz  = _shSz / 2;
      for (const node of this._vTips) {
        if (!this._passesFilter(this._tipShapesFilterId, node)) continue;
        const sy     = this._wy(node.y);
        const baseX  = alignLabelX ?? (this._wx(node.x) + outlineR);
        const shapeX = baseX + _shML;
        ctx.fillStyle = _hasSc
          ? (this._tipLabelShapeColourForValue(this._statValue(node, _shKey)) ?? this._tipLabelShapeColor)
          : this._tipLabelShapeColor;
        if (_shape === 'circle') {
          ctx.beginPath();
          ctx.arc(shapeX + halfSz, sy, halfSz, 0, Math.PI * 2);
          ctx.fill();
        } else if (_shape === 'block') {
          const _bTop = Math.floor(sy - this.scaleY / 2);
          ctx.fillRect(shapeX, _bTop, _shSz, Math.ceil(sy + this.scaleY / 2) - _bTop);
        } else {
          // 'square'
          ctx.fillRect(shapeX, sy - halfSz, _shSz, _shSz);
        }
      }
    }

    // Pass 3-shapes-extra – extra label shapes (2..N), sharing size/colour/spacing from shape 1.
    if (_activeXShapes.length > 0) {
      let extraOff = _shOffset;  // x offset from baseX to the current extra shape
      for (let i = 0; i < _activeXShapes.length; i++) {
        const _shapeXType = _activeXShapes[i];
        const _shSzX  = this._shapeSize(this._tipLabelShapeSize, _shapeXType);
        const halfSzX = _shSzX / 2;
        const _shXKey = this._tipLabelShapeExtraColourBys[i];
        const _shXScl = this._tipLabelShapeExtraColourScales[i];
        const _hasXSc = !!(_shXKey && _shXScl);
        for (const node of this._vTips) {
          if (!this._passesFilter(this._tipLabelsFilterId, node)) continue;
          const baseX   = alignLabelX ?? (this._wx(node.x) + outlineR);
          const shapeXX = baseX + extraOff;
          const sy      = this._wy(node.y);
          ctx.fillStyle = _hasXSc
            ? (this._tipLabelShapeExtraColourForValue(i, this._statValue(node, _shXKey)) ?? this._tipLabelShapeColor)
            : this._tipLabelShapeColor;
          if (_shapeXType === 'circle') {
            ctx.beginPath();
            ctx.arc(shapeXX + halfSzX, sy, halfSzX, 0, Math.PI * 2);
            ctx.fill();
          } else if (_shapeXType === 'block') {
            const _bTop = Math.floor(sy - this.scaleY / 2);
            ctx.fillRect(shapeXX, _bTop, _shSzX, Math.ceil(sy + this.scaleY / 2) - _bTop);
          } else {
            ctx.fillRect(shapeXX, sy - halfSzX, _shSzX, _shSzX);
          }
        }
        extraOff += _shSzX + (i < _activeXShapes.length - 1 ? _shSpacing : 0);
      }
    }
  }
  /** Draw selection markers, MRCA indicator, hover state, branch-mode hit markers and drag-select rect. */
  _drawSelectionAndHover(yWorldMin, yWorldMax) {
    const ctx   = this.ctx;
    const r     = this.tipRadius;
    const nodeR = this.nodeRadius;

    // Pass 3.5 – selected tips (drawn above labels)
    if (this._selectedTipIds.size > 0) {
      const gf      = this.selectedTipGrowthFactor;
      const minR    = this.selectedTipMinSize;
      const markerR = Math.max(r * gf + this.selectedTipGrowth, minR);
      const sw      = this.selectedTipStrokeWidth;

      // Ring (drawn first, underneath everything)
      ctx.globalAlpha = this.selectedTipStrokeOpacity;
      ctx.strokeStyle = this.selectedTipStrokeColor;
      ctx.lineWidth   = sw;
      ctx.beginPath();
      for (const node of this._vTips) {
        if (!this._selectedTipIds.has(node.id)) continue;
        ctx.moveTo(this._wx(node.x) + markerR, this._wy(node.y));
        ctx.arc(this._wx(node.x), this._wy(node.y), markerR, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.lineWidth   = 1;
      ctx.globalAlpha = 1;

      // Re-draw original tip shape (above ring, below filled disk)
      if (r > 0) {
        if (this._tipColourBy && this._tipColourScale) {
          const key = this._tipColourBy;
          for (const node of this._vTips) {
            if (!this._selectedTipIds.has(node.id)) continue;
            const val = this._statValue(node, key);
            ctx.fillStyle = this._tipColourForValue(val) ?? this.tipShapeColor;
            ctx.beginPath();
            ctx.arc(this._wx(node.x), this._wy(node.y), r, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = this.tipShapeColor;
          ctx.beginPath();
          for (const node of this._vTips) {
            if (!this._selectedTipIds.has(node.id)) continue;
            ctx.moveTo(this._wx(node.x) + r, this._wy(node.y));
            ctx.arc(this._wx(node.x), this._wy(node.y), r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      // Filled disk on top
      ctx.globalAlpha = this.selectedTipFillOpacity;
      ctx.fillStyle   = this.selectedTipFillColor;
      ctx.beginPath();
      for (const node of this._vTips) {
        if (!this._selectedTipIds.has(node.id)) continue;
        ctx.moveTo(this._wx(node.x) + markerR, this._wy(node.y));
        ctx.arc(this._wx(node.x), this._wy(node.y), markerR, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Pass 3.6 – MRCA circle: shown when 2+ tips are selected, or when an MRCA
    // node is explicitly set by the app (e.g., after collapsing a clade).
    if (this._mrcaNodeId) {
      const mn = this.nodeMap.get(this._mrcaNodeId);
      // A collapsed clade drawn as a circle / square / triangle is marked on the
      // shape itself rather than at its root node.
      if (mn && this._drawCollapsedShapeMarker(mn, {
        ringColor:   this.selectedNodeStrokeColor,
        ringWidth:   this.selectedNodeStrokeWidth,
        ringOpacity: this.selectedNodeStrokeOpacity,
        fillColor:   this.selectedNodeFillColor,
        fillOpacity: this.selectedNodeFillOpacity,
      })) {
        // drawn on the shape
      } else if (mn) {
        const mnx     = this._wx(mn.x);
        const mny     = this._wy(mn.y);
        const gf      = this.selectedNodeGrowthFactor;
        const minR    = this.selectedNodeMinSize;
        const markerR = Math.max(nodeR * gf + this.selectedNodeGrowth, minR);
        const sw      = this.selectedNodeStrokeWidth;

        // Ring (drawn first, underneath everything)
        ctx.globalAlpha = this.selectedNodeStrokeOpacity;
        ctx.beginPath();
        ctx.arc(mnx, mny, markerR, 0, Math.PI * 2);
        ctx.strokeStyle = this.selectedNodeStrokeColor;
        ctx.lineWidth   = sw;
        ctx.stroke();
        ctx.lineWidth   = 1;
        ctx.globalAlpha = 1;

        // Re-draw original node shape (above ring, below filled disk)
        if (nodeR > 0) {
          ctx.beginPath();
          ctx.arc(mnx, mny, nodeR, 0, Math.PI * 2);
          ctx.fillStyle = this.nodeShapeColor;
          ctx.fill();
        }

        // Filled disk on top
        ctx.globalAlpha = this.selectedNodeFillOpacity;
        ctx.beginPath();
        ctx.arc(mnx, mny, markerR, 0, Math.PI * 2);
        ctx.fillStyle = this.selectedNodeFillColor;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // Pass 3.7 – highlighted internal nodes (same marker as the MRCA node).
    for (const id of this.selectedNodeIds) {
      if (id === this._mrcaNodeId) continue;
      const sn = this.nodeMap.get(id);
      if (!sn || sn.isTip) continue;
      const snx     = this._wx(sn.x);
      const sny     = this._wy(sn.y);
      const markerR = Math.max(nodeR * this.selectedNodeGrowthFactor + this.selectedNodeGrowth, this.selectedNodeMinSize);
      ctx.globalAlpha = this.selectedNodeStrokeOpacity;
      ctx.beginPath();
      ctx.arc(snx, sny, markerR, 0, Math.PI * 2);
      ctx.strokeStyle = this.selectedNodeStrokeColor;
      ctx.lineWidth   = this.selectedNodeStrokeWidth;
      ctx.stroke();
      ctx.lineWidth   = 1;
      ctx.globalAlpha = this.selectedNodeFillOpacity;
      ctx.beginPath();
      ctx.arc(snx, sny, markerR, 0, Math.PI * 2);
      ctx.fillStyle = this.selectedNodeFillColor;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Pass 4 – hovered node: always visible in nodes-mode, distinct colour, minimum size
    if (this._mode === 'nodes' && this._hoveredNodeId && !this._hoveredBranchShapeKey) {
      const hn = this.nodeMap.get(this._hoveredNodeId);
      if (hn && this._drawCollapsedShapeMarker(hn, {
        ringColor:   this.nodeHoverStrokeColor,
        ringWidth:   this.nodeHoverStrokeWidth,
        ringOpacity: this.nodeHoverStrokeOpacity,
        fillColor:   this.nodeHoverFillColor,
        fillOpacity: this.nodeHoverFillOpacity,
      })) {
        // drawn on the shape
      } else if (hn) {
        const hx           = this._wx(hn.x);
        const hy           = this._wy(hn.y);
        const baseR        = hn.isTip ? r : nodeR;
        const gf           = hn.isTip ? this.tipHoverGrowthFactor   : this.nodeHoverGrowthFactor;
        const minR         = hn.isTip ? this.tipHoverMinSize        : this.nodeHoverMinSize;
        const addR         = hn.isTip ? this.tipHoverGrowth : this.nodeHoverGrowth;
        const hr           = Math.max(baseR * gf + addR, minR);
        const fillColor    = hn.isTip ? this.tipHoverFillColor      : this.nodeHoverFillColor;
        const fillOpacity  = hn.isTip ? this.tipHoverFillOpacity    : this.nodeHoverFillOpacity;
        const ringColor    = hn.isTip ? this.tipHoverStrokeColor    : this.nodeHoverStrokeColor;
        const ringW        = hn.isTip ? this.tipHoverStrokeWidth    : this.nodeHoverStrokeWidth;
        const ringOpacity  = hn.isTip ? this.tipHoverStrokeOpacity  : this.nodeHoverStrokeOpacity;

        // Ring (drawn first, underneath everything)
        ctx.globalAlpha = ringOpacity;
        ctx.beginPath();
        ctx.arc(hx, hy, hr, 0, Math.PI * 2);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth   = ringW;
        ctx.stroke();
        ctx.lineWidth   = 1;
        ctx.globalAlpha = 1;

        // Re-draw original node/tip shape (above ring, below filled disk)
        if (baseR > 0) {
          if (hn.isTip) {
            if (this._tipColourBy && this._tipColourScale) {
              const val = this._statValue(hn, this._tipColourBy);
              ctx.fillStyle = this._tipColourForValue(val) ?? this.tipShapeColor;
            } else {
              ctx.fillStyle = this.tipShapeColor;
            }
          } else {
            ctx.fillStyle = this.nodeShapeColor;
          }
          ctx.beginPath();
          ctx.arc(hx, hy, baseR, 0, Math.PI * 2);
          ctx.fill();
        }

        // Filled disk on top
        ctx.globalAlpha = fillOpacity;
        ctx.beginPath();
        ctx.arc(hx, hy, hr, 0, Math.PI * 2);
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // Pass 5 – branches mode: draw hover and/or selection marker on branch
    if (this._mode === 'branches') {
      const gf  = this.selectedNodeGrowthFactor;
      const br  = Math.max(nodeR * gf + this.selectedNodeGrowth, this.selectedNodeMinSize);
      const sw  = this.selectedNodeStrokeWidth;

      const drawBranchMarker = (node, worldX, fillAlpha, strokeAlpha) => {
        const bx = this._wx(worldX);
        const by = this._wy(node.y);
        // Ring (drawn first, underneath)
        ctx.globalAlpha = strokeAlpha;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.strokeStyle = this.selectedNodeStrokeColor;
        ctx.lineWidth   = sw;
        ctx.stroke();
        ctx.lineWidth   = 1;
        ctx.globalAlpha = 1;
        // Filled disk on top
        ctx.globalAlpha = fillAlpha;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = this.selectedNodeFillColor;
        ctx.fill();
        ctx.globalAlpha = 1;
      };

      // Hover preview (semi-transparent)
      if (this._branchHoverNode) {
        drawBranchMarker(this._branchHoverNode, this._branchHoverX,
          this.selectedNodeFillOpacity * 0.5, this.selectedNodeStrokeOpacity * 0.5);
      }
      // Fixed selection (opaque)
      if (this._branchSelectNode) {
        drawBranchMarker(this._branchSelectNode, this._branchSelectX,
          this.selectedNodeFillOpacity, this.selectedNodeStrokeOpacity);
      }
    }

    // Pass 6 – drag-select rectangle overlay
    if (this._dragSel && this._dragSelActive) {
      const { x0, y0, x1, y1 } = this._dragSel;
      const rx = Math.min(x0, x1), ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0), rh = Math.abs(y1 - y0);
      ctx.save();
      ctx.fillStyle   = 'rgba(100,160,255,0.15)';
      ctx.strokeStyle = 'rgba(100,160,255,0.8)';
      ctx.lineWidth   = 1;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  /**
   * Draw annotation labels for internal nodes.
   * Drawn last (on top of everything), controlled by nodeLabelAnnotation.
   * Positions: 'right' = to the right of the node; 'above-left' / 'below-left'
   * = above or below the branch, to the left of the node.
   */
  _drawNodeLabels(yWorldMin, yWorldMax) {
    if (!this.nodeLabelAnnotation || !this.nodes) return;
    if (this._introPhase !== null) return;  // skip during intro: all nodes pile at rootY → _vInner is huge
    const wx = x => this._wx(x);
    const wy = y => this._wy(y);
    this._nodeLabelRenderer.draw(this.ctx, this._vInner, wx, wy, this.scaleY);
  }

  /**
   * Draw annotation labels at the midpoint of each branch.
   * Drawn on top of everything, controlled by branchLabelAnnotation.
   * Positions: 'above' = above the branch; 'below' = below the branch.
   */
  _drawBranchLabels(yWorldMin, yWorldMax) {
    if (!this.branchLabelAnnotation || !this.nodes) return;
    if (this._introPhase !== null) return;  // skip during intro: all nodes pile at rootY → _vInner is huge
    const wx = x => this._wx(x);
    const wy = y => this._wy(y);
    this._branchLabelRenderer.draw(this.ctx, this._vAll, wx, wy, this.scaleY);
  }

  /**
   * Compute the MRCA (most recent common ancestor) of a set of tip IDs.
   * Returns the node id of the MRCA, or null.
   */
  _computeMRCA(tipIds) {
    if (!this.nodeMap || tipIds.size < 2) return null;
    const ids = [...tipIds];

    // Build the ancestor chain for a node (the node itself first, root last).
    // A tip hidden inside a collapsed clade resolves to that clade's node.
    const owners = this._hiddenTipOwners();
    const getChain = (id) => {
      const path = [];
      let cur = this.nodeMap.get(id) ?? this.nodeMap.get(owners.get(id));
      while (cur) {
        path.push(cur.id);
        cur = cur.parentId ? this.nodeMap.get(cur.parentId) : null;
      }
      return path;
    };

    // Start with the full ancestor chain of the first tip.
    let chain    = getChain(ids[0]);
    let chainSet = new Set(chain);

    for (let i = 1; i < ids.length; i++) {
      // Walk up from ids[i] until we reach a node already in the chain.
      let cur = this.nodeMap.get(ids[i]) ?? this.nodeMap.get(owners.get(ids[i]));
      while (cur && !chainSet.has(cur.id)) {
        cur = cur.parentId ? this.nodeMap.get(cur.parentId) : null;
      }
      if (!cur) return null;
      // Trim the chain so it starts at the hit node (discarding deeper ancestors
      // of tip[0] which are no longer common to all tips seen so far).
      const hitIdx = chain.indexOf(cur.id);
      chain    = chain.slice(hitIdx);
      chainSet = new Set(chain);
    }

    // chain[0] is the deepest common ancestor = MRCA.
    return chain[0] ?? null;
  }

  // The tip selection is replaced and edited in place from many places; route
  // it through a tracked Set so the highlighted-node set below can be dropped
  // as soon as the selection changes in any way.
  get _selectedTipIds() { return this.__selectedTipIds; }
  set _selectedTipIds(values) {
    this.__selectionVersion = (this.__selectionVersion ?? 0) + 1;
    this.__selectedTipIds = new _TrackedSet(values, () => { this.__selectionVersion++; });
  }

  // ── Mutation focus ────────────────────────────────────────────────────────
  // Picking a mutation category (by clicking a mutation shape or a legend row)
  // keeps the palette colour on the mutation shapes in that category and draws
  // all other shapes of that annotation in the User Colour.  A category is
  // whatever the annotation's palette is applied to: the whole mutation, gene,
  // state, state change or site.

  /** True when `key` names a mutation annotation (single-valued or a list). */
  _isMutationKey(key) {
    return !!key && getEffectiveAnnotationType(this._annotationSchema?.get(key)) === 'mutation';
  }

  /** The focused categories of annotation `key`, or null when it has no focus. */
  mutationFocusLabels(key) {
    return this._mutationFocus?.key === key ? this._mutationFocus.labels : null;
  }

  /**
   * Focus on one category of a mutation annotation.  With `additive` the
   * category is added to (or, if already there, removed from) the current
   * focus on the same annotation; otherwise it replaces the focus.
   */
  toggleMutationFocus(key, label, additive = false) {
    if (!key || label == null) return;
    const cur = this._mutationFocus;
    if (additive && cur && cur.key === key) {
      const labels = new Set(cur.labels);
      if (labels.has(label)) labels.delete(label); else labels.add(label);
      this._mutationFocus = labels.size > 0 ? { key, labels } : null;
    } else {
      this._mutationFocus = { key, labels: new Set([label]) };
    }
    this._dirty = true;
    this._onMutationFocusChange?.();
  }

  clearMutationFocus() {
    if (!this._mutationFocus) return;
    this._mutationFocus = null;
    this._dirty = true;
    this._onMutationFocusChange?.();
  }

  /**
   * Fill colour for one branch shape while a mutation focus is active, or null
   * when the focus does not apply to it (no focus, or the shape set does not
   * draw the focused annotation) and the ordinary colour should be used.
   * @param {object} set           shape set ({countBy, color})
   * @param {object} node          node whose branch the shape is on
   * @param {any}    elementValue  the mutation the shape stands for
   */
  _branchShapeFocusColour(set, node, elementValue) {
    const focus = this._mutationFocus;
    if (!focus || set.countBy !== focus.key || elementValue == null) return null;
    const key  = focus.key;
    const mode = this._annotationScaleModes.get(key) ?? '';
    if (focus.labels.has(mutationPartLabel(elementValue, mode, this._annotationSchema?.get(key)?.valueCounts))) {
      // In focus: the annotation's palette colour, whatever the set's Colour by.
      const def = this._annotationSchema?.get(key);
      const sig = `${key}|${mode}|${this._annotationPaletteOverrides.get(key) ?? ''}|${!!this._annotationPaletteReverses.get(key)}`;
      const memo = this._mutationFocusScale;
      if (!memo || memo.sig !== sig || memo.values !== def?.values) {
        this._mutationFocusScale = { sig, values: def?.values, scale: this._buildColourScale(key) };
      }
      return this._colourFromScale(elementValue, this._mutationFocusScale.scale);
    }
    // Out of focus: the User Colour painted on the node, else the shape colour.
    const user = node.annotations?.user_colour;
    return (user != null && user !== '' && user !== '?') ? user : (set.color || this._branchShapeColor);
  }

  /**
   * Highlight a set of internal nodes (e.g. those whose branch carries a
   * mutation picked in a legend).  The highlight lasts until the tip selection
   * next changes, so set the tip selection first.
   * @param {Iterable<string>} ids
   */
  setSelectedNodeIds(ids) {
    this._selectedNodeIds        = new Set(ids);
    this._selectedNodeIdsVersion = this.__selectionVersion;
    this._dirty = true;
  }

  /** The currently highlighted internal nodes (empty once the selection has changed). */
  get selectedNodeIds() {
    return this._selectedNodeIds && this._selectedNodeIdsVersion === this.__selectionVersion
      ? this._selectedNodeIds : _NO_IDS;
  }

  /** Recompute and cache the MRCA node id based on the current selection. */
  _updateMRCA() {
    const sel = this._selectedTipIds;
    if (sel.size >= 2) {
      this._mrcaNodeId = this._computeMRCA(sel);
    } else if (sel.size === 1) {
      // A single tip hidden inside a collapsed clade selects that clade's node.
      const id = sel.values().next().value;
      this._mrcaNodeId = this.nodeMap?.has(id) ? null : (this._hiddenTipOwners().get(id) ?? null);
    } else {
      this._mrcaNodeId = null;
    }
  }

  /**
   * Map<hidden tip id, collapsed clade node id> for every tip hidden inside a
   * collapsed clade of the current layout.  Cached per layout.
   */
  _hiddenTipOwners() {
    if (this._hiddenTipOwnersNodes !== this.nodes || !this._hiddenTipOwnersMap) {
      const m = new Map();
      for (const n of this.nodes || []) {
        if (!n.isCollapsed || !n.collapsedTipNames) continue;
        for (const t of n.collapsedTipNames) m.set(t.id, n.id);
      }
      this._hiddenTipOwnersMap   = m;
      this._hiddenTipOwnersNodes = this.nodes;
    }
    return this._hiddenTipOwnersMap;
  }

  /** Ids of the tips hidden inside a collapsed clade node (the node's own id if none are recorded). */
  _collapsedTipIds(node) {
    const ids = (node?.collapsedTipNames ?? []).map(t => t.id);
    return ids.length ? ids : [node.id];
  }

  /**
   * Id of the collapsed clade that contains the whole current selection (i.e. the
   * selection's MRCA is a collapsed clade node), or null.
   */
  selectedCollapsedCladeId() {
    const n = this._mrcaNodeId ? this.nodeMap?.get(this._mrcaNodeId) : null;
    return n?.isCollapsed ? n.id : null;
  }

  /** Replace any collapsed clade node ids in `ids` with the ids of the tips hidden inside them. */
  expandCollapsedIds(ids) {
    const out = new Set();
    for (const id of ids) {
      const n = this.nodeMap?.get(id);
      if (n?.isCollapsed) for (const tid of this._collapsedTipIds(n)) out.add(tid);
      else out.add(id);
    }
    return out;
  }

  /**
   * The selection in terms of layout rows: selected visible tips, plus each
   * collapsed clade node whose hidden tips are all selected.
   */
  rowLevelSelection() {
    const sel = this._selectedTipIds;
    const out = new Set();
    if (!this.nodeMap) return out;
    for (const id of sel) if (this.nodeMap.has(id)) out.add(id);
    if (out.size < sel.size) {
      for (const n of this.nodes || []) {
        if (n.isCollapsed && this._collapsedTipIds(n).every(id => sel.has(id))) out.add(n.id);
      }
    }
    return out;
  }

  /** Collect all descendant tip ids of the node with the given id.
   *  Results are cached in _descendantTipsCache (cleared on layout change). */
  _getDescendantTipIds(nodeId) {
    if (this._descendantTipsCache) {
      const hit = this._descendantTipsCache.get(nodeId);
      if (hit !== undefined) return hit;
    }
    const result = [];
    const stack  = [nodeId];
    while (stack.length) {
      const id   = stack.pop();
      const node = this.nodeMap.get(id);
      if (!node) continue;
      if (node.isTip) { result.push(id); }
      else            { for (const cid of node.children) stack.push(cid); }
    }
    this._descendantTipsCache?.set(nodeId, result);
    return result;
  }

  /** Darken a CSS hex colour by multiplying each channel by `factor` (0–1). */
  _darkenColor(hex, factor) {
    const h = hex.replace('#', '');
    const r = Math.round(parseInt(h.slice(0, 2), 16) * factor);
    const g = Math.round(parseInt(h.slice(2, 4), 16) * factor);
    const b = Math.round(parseInt(h.slice(4, 6), 16) * factor);
    return `rgb(${r},${g},${b})`;
  }

  /**
   * Returns the node (tip or internal) closest to screen point (mx, my),
   * or null if none is within the hit threshold.
   * Tips get a slightly larger hit area.
   */
  _findNodeAtScreen(mx, my) {
    if (!this.nodes) return null;
    const H  = this.canvas.clientHeight;
    const yWorldMin = this._worldYfromScreen(-this.tipRadius * 4);
    const yWorldMax = this._worldYfromScreen(H + this.tipRadius * 4);
    const hitR = this.tipRadius * 3 + 6;
    let best = null, bestDist2 = hitR * hitR;

    // First pass: check collapsed clade triangles (point-in-triangle hit test)
    // Use per-node collapsedTipCount (= layout height) to match _drawCollapsedClades.
    for (const node of this.nodes) {
      if (!node.isCollapsed) continue;
      const halfN  = node.collapsedTipCount / 2;
      const apexSX = this._wx(node.x);
      const apexSY = this._wy(node.y);
      const baseSX = this._wx(this._collapsedShapeWX(node));
      const topSY  = this._wy(node.y - halfN);
      const botSY  = this._wy(node.y + halfN);
      // Circle / square: hit the shape itself or its connecting line.
      const half = this._collapsedShapeHalf(node);
      if (half > 0) {
        const dx = mx - baseSX, dy = my - apexSY;
        const shape = this._collapsedCladeShape;
        const inShape = shape === 'circle'
          ? dx * dx + dy * dy <= half * half
          : shape === 'equilateral'
            // apex at dx = -half, vertical side at dx = +half
            ? Math.abs(dx) <= half && Math.abs(dy) <= this._collapsedShapeHalfHeight(half) * (dx + half) / (2 * half)
            : Math.abs(dx) <= half && Math.abs(dy) <= half;
        if (inShape || (mx >= apexSX && mx <= baseSX && Math.abs(dy) <= 4)) return node;
        continue;
      }
      // Bounding-box cull first
      if (mx < apexSX || mx > baseSX) continue;
      if (my < topSY  || my > botSY) continue;
      // Point-in-triangle: interpolate the triangle edges at x=mx
      const t = baseSX > apexSX ? (mx - apexSX) / (baseSX - apexSX) : 0;
      const triTopY = apexSY + t * (topSY - apexSY);
      const triBotY = apexSY + t * (botSY - apexSY);
      if (my >= triTopY && my <= triBotY) return node;
    }

    for (const node of this.nodes) {
      if (node.y < yWorldMin || node.y > yWorldMax) continue;
      const dx = this._wx(node.x) - mx;
      const dy = this._wy(node.y) - my;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) { bestDist2 = d2; best = node; }
    }
    if (best) return best;

    // Label hit-test for tip nodes when labels are visible
    if (this.scaleY > 1) {
      const r        = this.tipRadius;
      // Match the outlineR formula used in _drawNodesAndLabels
      const outlineR = Math.max(r + this.tipHaloSize, 5);
      const halfH    = this.fontSize / 2 + 2;
      this.ctx.font  = this._tipFont(this.fontSize);
      // When labels are right-aligned they are drawn at the rightmost-tip column,
      // not at each node's own x — mirror that here.
      const _align      = this.tipLabelAlign;
      const isAligned   = _align && _align !== 'off';
      const alignLabelX = isAligned ? this._wx(this.maxX) + outlineR + this._collapsedShapeOverhangPx() + this._tipLabelShapesWidth() + this.tipLabelSpacing : null;
      for (const node of this.nodes) {
        if (!node.isTip || !node.name) continue;
        if (node.y < yWorldMin || node.y > yWorldMax) continue;
        const sy = this._wy(node.y);
        if (my < sy - halfH || my > sy + halfH) continue;
        const lx0 = alignLabelX ?? (this._wx(node.x) + outlineR + this._tipLabelShapesWidth() + this.tipLabelSpacing);
        if (mx < lx0) continue;
        const labelText = this._tipLabelText(node);
        if (!labelText) continue;
        if (mx <= lx0 + this.ctx.measureText(labelText).width) return node;
      }
    }
    return null;
  }

  /**
   * Detect whether (mx, my) is over a tip label shape.
   * Returns { nodeId, shapeIdx } (0 = main shape, 1-8 = extra shapes) or null.
   * Only checks visible, non-collapsed tips.
   */
  _findLabelShapeAtScreen(mx, my) {
    if (!this.nodes) return null;
    const _shape = this._tipLabelShape;
    if (_shape === 'off') return null;

    // Build list of active extra shapes (terminate at first 'off').
    const _activeXShapes = [];
    for (const s of this._tipLabelShapesExtra) { if (s === 'off') break; _activeXShapes.push(s); }

    if (_shape === 'off' && _activeXShapes.length === 0) return null;

    const r          = this.tipRadius;
    const outlineR   = Math.max(r + this.tipHaloSize, 5);
    const _align     = this.tipLabelAlign;
    const isAligned  = _align && _align !== 'off';
    const alignLabelX = isAligned ? this._wx(this.maxX) + outlineR + this._collapsedShapeOverhangPx() : null;

    const _shSz      = _shape !== 'off' ? this._shapeSize(this._tipLabelShapeSize, _shape) : 0;
    const _shML      = _shape !== 'off' ? this._tipLabelShapeMarginLeft  : 0;
    const _shSpacing = _shape !== 'off' ? this._tipLabelShapeSpacing     : 0;
    const _shOffset  = _shML + _shSz + (_activeXShapes.length > 0 ? _shSpacing : 0);

    // Pre-compute x-offsets and widths for all shapes (0 = main, 1-N = extras).
    const shapeOffsets = [_shML];
    const shapeWidths  = [_shSz];
    let extraOff = _shOffset;
    for (let i = 0; i < _activeXShapes.length; i++) {
      const sz = this._shapeSize(this._tipLabelShapeSize, _activeXShapes[i]);
      shapeOffsets.push(extraOff);
      shapeWidths.push(sz);
      extraOff += sz + (i < _activeXShapes.length - 1 ? _shSpacing : 0);
    }

    const H         = this.canvas.clientHeight;
    const yWorldMin = this._worldYfromScreen(-this.tipRadius * 4);
    const yWorldMax = this._worldYfromScreen(H + this.tipRadius * 4);
    const halfH     = Math.max(this.scaleY / 2, this.fontSize / 2 + 2);

    for (const node of this.nodes) {
      if (!node.isTip || node.isCollapsed) continue;
      if (node.y < yWorldMin || node.y > yWorldMax) continue;
      const sy = this._wy(node.y);
      if (my < sy - halfH || my > sy + halfH) continue;
      const baseX = alignLabelX ?? (this._wx(node.x) + outlineR);
      for (let i = 0; i < shapeOffsets.length; i++) {
        const sx = baseX + shapeOffsets[i];
        if (mx >= sx && mx <= sx + shapeWidths[i]) {
          return { nodeId: node.id, shapeIdx: i };
        }
      }
    }
    return null;
  }

  /**
   * Detect a branch shape whose count annotation is a discrete array.
   * Returns the node id, annotation key and exact array element.
   */
  _findBranchShapeAtScreen(mx, my) {
    for (const region of this._branchShapeHitRegions) {
      if (mx >= region.x0 && mx <= region.x1 &&
          my >= region.y0 && my <= region.y1) {
        return region;
      }
    }
    return null;
  }

  /**
   * In branches mode: find the horizontal branch segment under (mx, my).
   * Returns { node, worldX } or null.
   * The horizontal segment of a branch runs from parent.x to node.x at y = node.y.
   */
  _findBranchAtScreen(mx, my) {
    if (!this.nodes) return null;
    const H        = this.canvas.clientHeight;
    const yMin     = this._worldYfromScreen(-20);
    const yMax     = this._worldYfromScreen(H + 20);
    const hitY     = 7;   // pixel tolerance perpendicular to branch
    let   bestNode = null;
    let   bestDY   = Infinity;
    for (const node of this.nodes) {
      if (!node.parentId) continue;
      if (node.y < yMin || node.y > yMax) continue;
      const parent = this.nodeMap.get(node.parentId);
      if (!parent) continue;
      const sy  = this._wy(node.y);
      const dy  = Math.abs(my - sy);
      if (dy > hitY) continue;
      const lx  = this._wx(parent.x);
      const rx  = this._wx(node.x);
      if (mx < lx || mx > rx) continue;
      if (dy < bestDY) { bestDY = dy; bestNode = node; }
    }
    if (!bestNode) return null;
    const parent = this.nodeMap.get(bestNode.parentId);
    const worldX = Math.max(parent.x, Math.min(bestNode.x, this._worldXfromScreen(mx)));
    return { node: bestNode, worldX };
  }

  /** Returns the id of the node whose world-y is closest to the viewport centre. */
  nodeIdAtViewportCenter() {
    if (!this.nodes) return null;
    const centreWorldY = this._worldYfromScreen(this.canvas.clientHeight / 2);
    let bestId = null, bestDist = Infinity;
    for (const n of this.nodes) {
      const d = Math.abs(n.y - centreWorldY);
      if (d < bestDist) { bestDist = d; bestId = n.id; }
    }
    return bestId;
  }

  /**
   * Adjust _targetOffsetY so the appropriate edge aligns on a whole tip.
   * scrolledDown=true  → tree moved up, revealing lower tips → snap top edge.
   * scrolledDown=false → tree moved down, revealing upper tips → snap bottom edge.
   */
  _snapToTip(scrolledDown) {
    const H  = this.canvas.clientHeight;
    const sy = this._targetScaleY;
    if (scrolledDown) {
      // First fully-visible tip from the top
      const topWorldY = (this.treePaddingTop - this._targetOffsetY) / sy;
      const tipY = Math.max(1, Math.min(this.maxY, Math.ceil(topWorldY)));
      this._targetOffsetY = this._clampedOffsetY(this.treePaddingTop - tipY * sy, sy);
    } else {
      // Last fully-visible tip from the bottom
      const botWorldY = (H - this.treePaddingBottom - this._targetOffsetY) / sy;
      const tipY = Math.max(1, Math.min(this.maxY, Math.floor(botWorldY)));
      this._targetOffsetY = this._clampedOffsetY(
        (H - this.treePaddingBottom) - tipY * sy, sy
      );
    }
    this._animating = true;
    this._dirty     = true;
  }

  // ── Input & interaction ────────────────────────────────────────────────────

  _setupEvents() {
    const canvas = this.canvas;
    this._setupClickEvents(canvas);
    this._setupScrollAndZoomEvents(canvas);
    this._setupPointerEvents(canvas);
    this._setupKeyEvents(canvas);
  }

  /** Register dblclick and click event listeners on the canvas. */
  _setupClickEvents(canvas) {
    // ── Double-click on internal node: drill into subtree.
    canvas.addEventListener('dblclick', e => {
      if (this._spaceDown || !this.graph) return;
      const rect = canvas.getBoundingClientRect();
      const node = this._findNodeAtScreen(e.clientX - rect.left, e.clientY - rect.top);
      if (!node) return;
      // Double-click on a collapsed clade: drill into it (shows it expanded).
      if (node.isCollapsed) {
        this.navigateInto(node.id);
        return;
      }
      if (node.isTip) return;
      // Double-clicking the current root while inside a subtree climbs one level up.
      if (!node.parentId && this._viewSubtreeRootId) {
        this.navigateClimb();
      } else {
        this.navigateInto(node.id);
      }
    });

    // ── Click: plain click replaces selection; Cmd+click toggles.
    canvas.addEventListener('click', e => {
      // Suppress the click that inevitably fires at the end of a drag-select.
      if (this._suppressNextClick) {
        this._suppressNextClick = false;
        return;
      }
      if (this._spaceDown) return;
      const rect = canvas.getBoundingClientRect();
      const mx   = e.clientX - rect.left;
      const my   = e.clientY - rect.top;

      // Mutation shapes: clicking one focuses on its category (Cmd/Ctrl-click
      // adds or removes a category); a click anywhere else clears the focus.
      const mutShapeHit = this._findBranchShapeAtScreen(mx, my);
      if (mutShapeHit && mutShapeHit.value != null && this._isMutationKey(mutShapeHit.key)) {
        const mode = this._annotationScaleModes.get(mutShapeHit.key) ?? '';
        this.toggleMutationFocus(mutShapeHit.key,
          mutationPartLabel(mutShapeHit.value, mode, this._annotationSchema?.get(mutShapeHit.key)?.valueCounts),
          e.metaKey || e.ctrlKey);
        return;
      }
      this.clearMutationFocus();

      // Branches mode: fix a branch selection point or clear it.
      if (this._mode === 'branches') {
        const hit = this._findBranchAtScreen(mx, my);
        if (!hit) {
          this._branchSelectNode = null;
          this._branchSelectX    = null;
        } else {
          this._branchSelectNode = hit.node;
          this._branchSelectX    = hit.worldX;
        }
        if (this._onBranchSelectChange) this._onBranchSelectChange(!!hit);
        this._dirty = true;
        return;
      }

      const node     = this._findNodeAtScreen(mx, my);
      const additive = e.metaKey || e.ctrlKey;

      if (!node) {
        if (!additive) this._selectedTipIds.clear();
      } else if (node.isTip && !node.isCollapsed) {
        if (additive) {
          // toggle this tip
          if (this._selectedTipIds.has(node.id)) this._selectedTipIds.delete(node.id);
          else                                   this._selectedTipIds.add(node.id);
        } else {
          this._selectedTipIds.clear();
          this._selectedTipIds.add(node.id);
        }
      } else {
        // Internal node – operate on all descendant tips.
        // Collapsed clade – operate on all the tips hidden inside it, so the
        // clade's own node becomes the selection's MRCA.
        const descIds     = node.isCollapsed ? this._collapsedTipIds(node) : this._getDescendantTipIds(node.id);
        const allSelected = descIds.length > 0 && descIds.every(id => this._selectedTipIds.has(id));
        if (additive) {
          if (allSelected) descIds.forEach(id => this._selectedTipIds.delete(id));
          else             descIds.forEach(id => this._selectedTipIds.add(id));
        } else {
          this._selectedTipIds.clear();
          descIds.forEach(id => this._selectedTipIds.add(id));
        }
      }
      this._updateMRCA();
      if (this._onNodeSelectChange) this._onNodeSelectChange(this._selectedTipIds.size > 0);
      this._notifyStats();
      this._dirty = true;
    });
  }

  /** Register wheel event listener for pinch-zoom, option-scroll zoom and pan. */
  _setupScrollAndZoomEvents(canvas) {
    // ── Wheel: pinch (ctrlKey=true on Mac trackpad) → zoom;
    //          option+scroll (altKey=true) → vertical zoom centred on mouse Y;
    //          scroll (ctrlKey=false, altKey=false) → pan vertically.
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const my   = e.clientY - rect.top;

      if (e.ctrlKey) {
        // Pinch-to-zoom: deltaY in this mode is a small dimensionless zoom delta.
        // Positive deltaY = pinch in (zoom out), negative = spread (zoom in).
        const factor = Math.pow(0.99, e.deltaY); // smooth continuous zoom
        this._fitLabelsMode = false;
        this._setTarget(
          this._targetOffsetY,
          this._targetScaleY * factor,
          false,
          my
        );
      } else if (e.altKey) {
        // Option + scroll: zoom vertically, anchored at the mouse Y position.
        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= 20;
        if (e.deltaMode === 2) delta *= this.canvas.clientHeight;
        const factor = Math.pow(0.998, delta); // positive delta = scroll down = zoom out
        this._fitLabelsMode = false;
        this._setTarget(
          this._targetOffsetY,
          this._targetScaleY * factor,
          false,
          my
        );
      } else {
        // Two-finger scroll or mouse wheel: pan vertically.
        // deltaMode 0 = pixels, 1 = lines, 2 = pages
        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= this.scaleY;       // lines → pixels
        if (e.deltaMode === 2) delta *= this.canvas.clientHeight;
        const scrolledDown = delta > 0;
        this._setTarget(
          this._targetOffsetY - delta,
          this._targetScaleY,
          false
        );
        // Debounce snap: fire after the gesture pauses
        clearTimeout(this._snapTimer);
        this._snapTimer = setTimeout(() => this._snapToTip(scrolledDown), 150);
      }
    }, { passive: false });
  }

  /** Register mousedown, mousemove, mouseleave and mouseup listeners for pan and drag-select. */
  _setupPointerEvents(canvas) {
    // ── mousedown: space held = pan; otherwise = begin drag-select in nodes-mode.
    canvas.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      if (this._spaceDown) {
        this._dragging        = true;
        this._lastY           = e.clientY;
        this._dragStartOffsetY = this.offsetY;
        // cancel any in-progress animation so the tree follows the pointer
        this._targetOffsetY = this.offsetY;
        this._targetScaleY  = this.scaleY;
        this._animating     = false;
        canvas.classList.remove('space');
        canvas.classList.add('grabbing');
      } else if (this._mode === 'nodes') {
        const rect = canvas.getBoundingClientRect();
        this._dragSelStartX = e.clientX - rect.left;
        this._dragSelStartY = e.clientY - rect.top;
        this._dragSelActive = false;
        this._dragSel       = null;
      }
    });

    window.addEventListener('mousemove', e => {
      if (this._dragging) {
        const dy = e.clientY - this._lastY;
        this._lastY  = e.clientY;
        const newOY  = this._clampedOffsetY(this.offsetY + dy, this.scaleY);
        this.offsetY        = newOY;
        this._targetOffsetY = newOY;
        this._dirty  = true;
      } else if (this._mode === 'nodes' && (e.buttons & 1) && this._dragSelStartX !== null) {
        // Drag-select: grow the rubber-band rect.
        const rect = canvas.getBoundingClientRect();
        const mx   = e.clientX - rect.left;
        const my   = e.clientY - rect.top;
        const dx   = mx - this._dragSelStartX;
        const dy   = my - this._dragSelStartY;
        if (!this._dragSelActive && Math.hypot(dx, dy) > 5) {
          this._dragSelActive = true;
          canvas.style.cursor = 'crosshair';
        }
        if (this._dragSelActive) {
          this._dragSel = {
            x0: this._dragSelStartX, y0: this._dragSelStartY,
            x1: mx,                  y1: my,
            additive: e.metaKey || e.ctrlKey,
          };
          this._dirty = true;
        }
      }

      // Hover hit-test (suppressed during any drag)
      if (!this._dragging && !this._dragSelActive) {
        const rect = this.canvas.getBoundingClientRect();
        const mx   = e.clientX - rect.left;
        const my   = e.clientY - rect.top;

        if (this._mode === 'branches') {
          const shapeHit = this._findBranchShapeAtScreen(mx, my);
          const hit      = shapeHit ? null : this._findBranchAtScreen(mx, my);
          const newNode  = shapeHit ? this.nodeMap.get(shapeHit.nodeId) : (hit ? hit.node : null);
          const newX     = hit ? hit.worldX : null;
          const newShapeValue = shapeHit?.value ?? null;
          const newShapeKey = shapeHit?.key ?? null;
          const newShapeSetIndex = shapeHit?.setIndex ?? null;
          if (newNode !== this._branchHoverNode || newX !== this._branchHoverX ||
              newShapeValue !== this._hoveredBranchShapeValue ||
              newShapeKey !== this._hoveredBranchShapeKey ||
              newShapeSetIndex !== this._hoveredBranchShapeSetIndex) {
            this._branchHoverNode = newNode;
            this._branchHoverX    = newX;
            this._hoveredNodeId = newNode?.id ?? null;
            this._hoveredBranchShapeValue = newShapeValue;
            this._hoveredBranchShapeKey = newShapeKey;
            this._hoveredBranchShapeSetIndex = newShapeSetIndex;
            this.canvas.style.cursor = newNode
              ? (this._spaceDown ? 'grab' : 'crosshair')
              : (this._spaceDown ? 'grab' : 'default');
            this._dirty = true;
          }
        } else {
          const hovered   = this._findNodeAtScreen(mx, my);
          const shapeHit  = this._findLabelShapeAtScreen(mx, my);
          // A branch shape (e.g. a mutation) under the pointer is reported in
          // this mode too, unless a node or label shape is there.
          const branchShapeHit = (hovered || shapeHit) ? null : this._findBranchShapeAtScreen(mx, my);
          // Shape hit takes priority for node id (and adds shape index).
          const newId       = shapeHit ? shapeHit.nodeId
                            : hovered ? hovered.id
                            : (branchShapeHit ? branchShapeHit.nodeId : null);
          const newShapeIdx = shapeHit ? shapeHit.shapeIdx : null;
          const newBranchShapeValue = branchShapeHit?.value ?? null;
          const newBranchShapeKey   = branchShapeHit?.key ?? null;
          const newBranchShapeSet   = branchShapeHit?.setIndex ?? null;
          if (newId !== this._hoveredNodeId || newShapeIdx !== this._hoveredShapeIdx ||
              newBranchShapeValue !== this._hoveredBranchShapeValue ||
              newBranchShapeKey !== this._hoveredBranchShapeKey ||
              newBranchShapeSet !== this._hoveredBranchShapeSetIndex) {
            this._hoveredNodeId   = newId;
            this._hoveredShapeIdx = newShapeIdx;
            this._hoveredBranchShapeValue    = newBranchShapeValue;
            this._hoveredBranchShapeKey      = newBranchShapeKey;
            this._hoveredBranchShapeSetIndex = newBranchShapeSet;
            this.canvas.style.cursor = newId
              ? (this._spaceDown ? 'grab' : 'pointer')
              : (this._spaceDown ? 'grab' : 'default');
            this._dirty = true;
            if (this._onHoverChange) this._onHoverChange(newId);
          }
        }
      }

      // ── Hyperbolic stretch: update focus while ~ (backtick/tilde) is held; persists on release ──
      if (this._shiftHeld && !this._dragging && !this._dragSelActive) {
        const rect_h = this.canvas.getBoundingClientRect();
        const hx = e.clientX - rect_h.left;
        const hy = e.clientY - rect_h.top;
        const inCanvas = hx >= 0 && hx <= this.canvas.clientWidth &&
                         hy >= 0 && hy <= this.canvas.clientHeight;
        if (inCanvas) {
          // Clamp focus to the screen range spanned by the tree's tips.
          const sy_top    = this.offsetY + this.scaleY;
          const sy_bot    = this.offsetY + this.maxY * this.scaleY;
          const clampedHy = Math.min(sy_bot, Math.max(sy_top, hy));
          if (clampedHy !== this._hypFocusScreenY || this._hypTarget !== 1) {
            const wasOff = this._hypTarget !== 1;
            this._hypFocusScreenY = clampedHy;
            this._hypTarget       = 1;
            this._dirty           = true;
            if (wasOff) {
              // Lens just turned on — reserve horizontal space for tip labels.
              this._updateScaleX(false);
              if (this.onHypActivate) this.onHypActivate();
            }
          }
          this.canvas.style.cursor = 'ns-resize';
        }
      }
      // Focus is NOT cleared here — it persists until Escape or explicit reset.
    });

    this.canvas.addEventListener('mouseleave', () => {
      let dirty = false;
      if (this._hoveredNodeId !== null)  {
        this._hoveredNodeId   = null;
        this._hoveredShapeIdx = null;
        this._hoveredBranchShapeValue = null;
        this._hoveredBranchShapeKey = null;
        dirty = true;
        if (this._onHoverChange) this._onHoverChange(null);
      }
      if (this._branchHoverNode !== null) { this._branchHoverNode = null; this._branchHoverX = null; dirty = true; }
      // Note: _hypFocusScreenY is NOT cleared here — the lens persists when the pointer leaves.
      if (dirty) this._dirty = true;
    });

    window.addEventListener('mouseup', e => {
      if (this._dragging) {
        // Snap to the edge that was being revealed by the drag
        const scrolledDown = this.offsetY < this._dragStartOffsetY;
        this._targetOffsetY = this.offsetY;
        this._targetScaleY  = this.scaleY;
        this._snapToTip(scrolledDown);
      }
      this._dragging = false;
      this.canvas.classList.remove('grabbing');

      // Finalise drag-select: collect tips inside the rect then fire selection.
      if (this._dragSelActive && this._dragSel) {
        const { x0, y0, x1, y1, additive } = this._dragSel;
        const rxMin = Math.min(x0, x1), rxMax = Math.max(x0, x1);
        const ryMin = Math.min(y0, y1), ryMax = Math.max(y0, y1);
        const hits = [];
        if (this.nodes) {
          // Pre-compute label geometry (same as _findNodeAtScreen / _draw).
          const r        = this.tipRadius;
          const outlineR = Math.max(r + this.tipHaloSize, 5);
          const halfH    = this.fontSize / 2 + 2;  // half-height of a label row
          const showLbls = this.scaleY >= this.fontSize * 0.5;
          this.ctx.font  = this._tipFont(this.fontSize);
          // Respect right-aligned label column (same logic as _findNodeAtScreen and _draw)
          const _align      = this.tipLabelAlign;
          const isAligned   = _align && _align !== 'off';
          const alignLabelX = isAligned ? this._wx(this.maxX) + outlineR + this._collapsedShapeOverhangPx() + this._tipLabelShapesWidth() + this.tipLabelSpacing : null;
          for (const node of this.nodes) {
            if (!node.isTip) continue;
            const sx = this._wx(node.x);
            const sy = this._wy(node.y);
            // Vertical overlap: rect must intersect [sy - halfH, sy + halfH]
            if (ryMax < sy - halfH || ryMin > sy + halfH) continue;
            // Horizontal: hit either the circle or the label text.
            // Circle bounding box: [sx - r, sx + r]
            const circleHit = rxMax >= sx - r && rxMin <= sx + r;
            // Label bounding box: aligned column or per-node x
            let labelHit = false;
            if (showLbls && node.name) {
              const lx0 = alignLabelX ?? (sx + outlineR + this._tipLabelShapesWidth() + this.tipLabelSpacing);
              const labelText = this._tipLabelText(node) ?? node.name;
              const lx1 = lx0 + this.ctx.measureText(labelText).width;
              labelHit   = rxMax >= lx0 && rxMin <= lx1;
            }
            if (circleHit || labelHit) hits.push(node.id);
          }
        }
        if (additive) {
          hits.forEach(id => this._selectedTipIds.add(id));
        } else {
          this._selectedTipIds.clear();
          hits.forEach(id => this._selectedTipIds.add(id));
        }
        this._updateMRCA();
        if (this._onNodeSelectChange) this._onNodeSelectChange(this._selectedTipIds.size > 0);
        this._suppressNextClick = true;
        this._dirty = true;
      }
      this._dragSel       = null;
      this._dragSelActive = false;
      this._dragSelStartX = null;

      // restore cursor based on current state
      if (this._spaceDown) {
        this.canvas.style.cursor = 'grab';
      } else {
        this.canvas.style.cursor = this._hoveredNodeId ? 'pointer' : 'default';
      }
    });
  }

  /** Register keydown, keyup and resize listeners for keyboard navigation and canvas resize. */
  _setupKeyEvents(canvas) {
    // ── Spacebar: enable drag-scroll cursor / mode.
    window.addEventListener('keydown', e => {
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Don't fire repeatedly on key-repeat
        if (!this._spaceDown) {
          this._spaceDown = true;
          this.canvas.classList.add('space');
          this.canvas.style.cursor = 'grab';
        }
        // Prevent page scroll
        e.preventDefault();
        return;
      }

      // Track an unmodified backtick press for hyperbolic stretch.
      // Using e.code (physical key) avoids layout-dependent e.key values.
      if (e.code === 'Backquote' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        this._shiftHeld = true;
      }

      // Track Alt/Option — used to trigger the node info tooltip.
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        if (!this._altHeld) {
          this._altHeld = true;
          if (this._onAltChange) this._onAltChange(true);
        }
        // Prevent AltGr / browser menu bar on some platforms.
        e.preventDefault();
      }

      if (!this.nodes) return;

      const H        = canvas.clientHeight;
      const tipPx    = this.scaleY;               // one tip-row in screen pixels
      const pagePx   = H - tipPx;                 // one page minus one tip
      const zoomStep = 1.5;
      const centerY  = H / 2;

      // Zoom in/out (⌘=/⌘-), fit (⌘0), fit-labels (⌘⇧0), hyperbolic lens
      // magnification (⌘⇧=/⌘⇧-) are all handled via the command registry in
      // peartree.js so they share a single source of truth with the toolbar buttons.

      // Arrow key vertical scroll (↑/↓, ⌘↑/↓, ⌘⇧↑/↓) is handled by a
      // capture-phase listener in peartree.js so all three levels live together.

      // Escape – animate out the hyperbolic lens if active.
      if (e.key === 'Escape') {
        if (this._hypFocusScreenY !== null && this._hypTarget !== 0) {
          this._hypTarget = 0;   // triggers animated fade-out; focus Y cleared when strength reaches 0
          this._dirty     = true;
          // Lens turned off — revert horizontal scale (no longer showing full-size labels).
          this._updateScaleX(false);
          if (this.onHypDeactivate) this.onHypDeactivate();
        }
        return;
      }
    });

    window.addEventListener('keyup', e => {
      if (e.code === 'Space') {
        this._spaceDown = false;
        this._dragging  = false;
        this.canvas.classList.remove('space', 'grabbing');
        this.canvas.style.cursor = this._hoveredNodeId ? 'pointer' : 'default';
      }
      if (e.code === 'Backquote') {
        this._shiftHeld = false;
        // Focus persists — just restore the normal cursor hint.
        if (!this._spaceDown) {
          this.canvas.style.cursor = this._hoveredNodeId ? 'pointer' : 'default';
        }
      }
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        if (this._altHeld) {
          this._altHeld = false;
          if (this._onAltChange) this._onAltChange(false);
        }
      }
    });

    window.addEventListener('resize', () => this._resize());
  }

  /**
   * Build (or rebuild) _globalHeightMap from a full-tree layout.
   * height[id] = maxX - node.x  (distance from node down to most divergent tip).
   * Only called from setData / setDataAnimated so subtree navigation never overwrites it.
   */
  _buildGlobalHeightMap(nodes, maxX) {
    this._globalHeightMap = new Map();
    for (const n of nodes) this._globalHeightMap.set(n.id, maxX - n.x);
    // Lazy caches — cleared on every layout change so sub-tree navigation
    // and re-rooting always produce fresh results.
    this._descendantTipsCache    = new Map();
    this._aggregateTipValueCache = new Map();
    this._buildTipsBelowMap(nodes);
  }

  /** Post-order pass over the pre-order layout array to count descendant tips. */
  _buildTipsBelowMap(nodes) {
    this._tipsBelowMap = new Map();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (n.isTip) {
        this._tipsBelowMap.set(n.id, 1);
      } else {
        let count = 0;
        for (const cid of n.children) count += this._tipsBelowMap.get(cid) ?? 1;
        this._tipsBelowMap.set(n.id, count);
      }
    }
  }

  /**
   * Resolve the value for annotation key `key` on `node`.
   * For built-in sentinel keys (prefixed with `__`) reads from layout geometry;
   * for all others reads from node.annotations.
   */
  _statValue(node, key) {
    switch (key) {
      case '__divergence__':    return node.x;
      case '__age__':           return this._globalHeightMap?.get(node.id) ?? (this.maxX - node.x);
      case '__branch_length__': {
        if (node.parentId == null) return null;
        const parent = this.nodeMap?.get(node.parentId);
        return parent != null ? node.x - parent.x : null;
      }
      case '__tips_below__':    return this._tipsBelowMap?.get(node.id) ?? null;
      case '__temporal_residual__': return this._rttResidualsMap?.get(node.id) ?? null;
      case '__temporal_zscore__':   return this._rttZScoresMap?.get(node.id)   ?? null;
      case '__temporal_outlier__':  return this._rttOutliersMap?.get(node.id)  ?? null;
      case '__cal_date__':
        if (!this._calCalibration?.isActive) return null;
        return this._calCalibration.heightToDecYear(
          this._globalHeightMap?.get(node.id) ?? (this.maxX - node.x));
      default: {
        // Synthetic base keys (e.g. 'height' promoted from 'height_mean') are
        // not stored directly on node.annotations — use def.dataKey if set.
        const def = this._annotationSchema?.get(key);
        const lookupKey = def?.dataKey ?? key;
        return node.annotations?.[lookupKey];
      }
    }
  }

  _computeStats() {
    // Returns { tipCount, distance, height, totalLength } for the status bar.
    if (!this.nodes) return null;
    const tipCount = this._selectedTipIds.size > 0 ? this._selectedTipIds.size : this.maxY;

    // Determine the "reference" node for Distance and Height.
    // Priority: MRCA (2+ tips) > single selected tip > root (no selection).
    let refNode = null;
    if (this._mrcaNodeId) {
      refNode = this.nodeMap.get(this._mrcaNodeId);
    } else if (this._selectedTipIds.size === 1) {
      refNode = this.nodeMap.get([...this._selectedTipIds][0]);
    }

    // Distance: x of refNode, or maxX when nothing is selected.
    const distance = refNode ? refNode.x : this.maxX;

    // Helper: look up global height (full-tree) for a node, fall back to
    // view-relative height when the map doesn't have the id (shouldn't happen).
    const globalH = (n) => {
      const gh = this._globalHeightMap.get(n.id);
      return gh != null ? gh : (this.maxX - n.x);
    };

    // Height above the most divergent tip *in the current view*.
    // = globalHeight(refNode) − min(globalHeight of tips in current view)
    // This gives the correct value whether viewing the full tree or a subtree.
    // Use a loop instead of Math.min(spread) — spreading 100k values as
    // function arguments overflows V8's argument stack.
    let minTipGH = Infinity;
    for (const n of this.nodes) {
      if (!n.isTip) continue;
      const gh = globalH(n);
      if (gh < minTipGH) minTipGH = gh;
    }
    if (!isFinite(minTipGH)) minTipGH = 0;

    let height;
    if (!refNode) {
      // No selection: show height of the view root.
      const viewRoot = this.nodes.find(n => !n.parentId);
      height = viewRoot ? globalH(viewRoot) - minTipGH : this.maxX;
    } else if (refNode.isTip) {
      height = globalH(refNode) - minTipGH;
    } else {
      height = globalH(refNode) - minTipGH;
    }

    // Total branch length: sum of all branches within the selected clade
    // (MRCA subtree, excluding the MRCA's own stem branch) when 2+ tips are
    // selected; otherwise sum of all branches in the visible subtree.
    // A single selected tip has no meaningful clade so falls back to the
    // full visible subtree total.
    const lengthScopeId = this._mrcaNodeId ?? (this.nodes.find(n => !n.parentId) || {}).id;
    let totalLength = 0;
    if (lengthScopeId != null) {
      const stack = [lengthScopeId];
      while (stack.length) {
        const id   = stack.pop();
        const node = this.nodeMap.get(id);
        if (!node) continue;
        // Skip the stem branch of the scope root (it leads outside the clade).
        // The view root's parentId is already null, so the guard is consistent.
        if (node.parentId && id !== lengthScopeId) {
          const parent = this.nodeMap.get(node.parentId);
          if (parent) totalLength += node.x - parent.x;
        }
        if (!node.isTip) for (const cid of node.children) stack.push(cid);
      }
    }

    // Subtree length: sum of branches that actually subtend ≥1 selected tip
    // (minimal spanning subtree for the selected set). Only computed when 2+
    // tips are selected; null otherwise.
    let subtreeLength = null;
    if (this._mrcaNodeId && this._selectedTipIds.size >= 2) {
      // Pre-order DFS to collect nodes within the MRCA clade, then post-order
      // (reverse) to propagate 'selected tip below' counts upward.
      const order = [];
      const dfsStack = [this._mrcaNodeId];
      while (dfsStack.length) {
        const id = dfsStack.pop();
        const node = this.nodeMap.get(id);
        if (!node) continue;
        order.push(id);
        if (!node.isTip) for (const cid of node.children) dfsStack.push(cid);
      }
      const selectedBelow = new Map();
      subtreeLength = 0;
      for (let i = order.length - 1; i >= 0; i--) {
        const id   = order[i];
        const node = this.nodeMap.get(id);
        if (!node) continue;
        let count = this._selectedTipIds.has(id) ? 1 : 0;
        if (!node.isTip) for (const cid of node.children) count += selectedBelow.get(cid) ?? 0;
        selectedBelow.set(id, count);
        // Include this branch if it leads to ≥1 selected tip AND it's not the MRCA root itself.
        if (count > 0 && node.parentId && id !== this._mrcaNodeId) {
          const parent = this.nodeMap.get(node.parentId);
          if (parent) subtreeLength += node.x - parent.x;
        }
      }
    }

    return { tipCount, distance, height, totalLength, subtreeLength };
  }

  /** Fire the stats-change callback with current selection/tree stats. */
  _notifyStats() {
    if (this._onStatsChange) this._onStatsChange(this._computeStats());
  }

  /**
   * Pan the tree view vertically by `deltaY` CSS pixels (positive = scroll
   * down / tree moves up, same convention as WheelEvent.deltaY).
   * Called by external panels (e.g. the data-table) to forward their own
   * wheel events so the tree and table stay synchronised.
   */
  scrollByDelta(deltaY) {
    const scrolledDown = deltaY > 0;
    this._setTarget(
      this._targetOffsetY - deltaY,
      this._targetScaleY,
      false
    );
    clearTimeout(this._snapTimer);
    this._snapTimer = setTimeout(() => this._snapToTip(scrolledDown), 150);
  }
}
