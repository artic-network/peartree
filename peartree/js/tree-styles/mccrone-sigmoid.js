// "McCrone Swooshy" tree style, after JT McCrone's figtreejs-react rendering
// (https://jtmccr1.github.io/sars2/).
//
// For time trees with posterior support.  Internal nodes whose support is
// below the threshold are dropped from the layout; every remaining ("shown")
// node hangs off its nearest shown ancestor.  A shown node that swallowed at
// least one unsupported child is drawn as a filled swoosh spanning its
// descendants, and its children reach back towards it on stems that fade to
// transparent.  Fully resolved parts of the tree keep rectangular branches.

import { rectangularBranchOps } from './rectangular.js';

// ── Tunables ────────────────────────────────────────────────────────────────
const SHAPE_PAD_ROWS    = 0.4;  // vertical padding beyond the outermost tips (rows)
const X_EXTENT_PROP    = 0.5;  // extent of flat part of swoosh. 0 is nearest child 1.0 is farthest child
const Y_EXTENT_PROP    = 0.5;  // extent vertical extent. 0 is based on children 1.0 is based on all descendants
const SHAPE_START_PX    = 2;    // height of the shape where it leaves its node
const SHAPE_ALPHA_START = 0.85; // fill opacity at the node
const SHAPE_ALPHA_END   = 0;    // fill opacity where the swoosh flattens out
const SHAPE_FLATTEN_PROP = 0.5 // The swoosh flattens this far between the node and its nearest child
const MIN_FADE_PX       = 0.5;  // stems shorter than this are not drawn

/** Annotations that can act as node support: node-borne proportions/percentages. */
export function supportAnnotationCandidates(schema) {
  const out = [];
  if (!schema) return out;
  for (const [name, def] of schema) {
    if (!def?.onNodes || def.groupMember) continue;
    if (def.dataType === 'proportion' || def.dataType === 'percentage') out.push(name);
  }
  return out;
}

/** Preferred default among candidates: 'posterior' if present, else the first. */
export function defaultSupportAnnotation(schema) {
  const c = supportAnnotationCandidates(schema);
  return c.includes('posterior') ? 'posterior' : (c[0] ?? '');
}

function supportOf(node, key) {
  const v = node.annotations?.[key];
  if (v == null || v === '') return NaN;
  return typeof v === 'number' ? v : parseFloat(v);
}

/**
 * Outline of one clade shape (the sigmoid "swoosh").  Works with a canvas
 * context or an SVG path recorder.  Swap this out to try other shapes.
 *   xs,ys  the clade node          xf  where the curve flattens
 *   yt,yb  top / bottom extent     xe  right-hand edge
 */
export function traceSwoosh(start_width=SHAPE_START_PX){
  return function(p,s) {
    const h  = start_width / 2;
    const xm = (s.xs + s.xf) / 2;
    p.moveTo(s.xs, s.ys - h);
    p.bezierCurveTo(xm, s.ys - h, xm, s.yt, s.xf, s.yt);
    p.lineTo(s.xe, s.yt);
    p.lineTo(s.xe, s.yb);
    p.lineTo(s.xf, s.yb);
    p.bezierCurveTo(xm, s.yb, xm, s.ys + h, s.xs, s.ys + h);
    p.closePath();
  }
} 

export const mccroneSwooshyStyle = {
  id: 'mccrone-swooshy',
  label: 'McCrone Swooshy',
  capabilities: { collapse: false, highlights: false, branchMode: false },

  /** Needs a time tree carrying at least one support-like node annotation. */
  isAvailable(graph) {
    return !!graph?.isTimeTree && supportAnnotationCandidates(graph.annotationSchema).length > 0;
  },

  /**
   * Remove unsupported internal nodes from a freshly computed layout (in place).
   * Shown nodes are tips, the view root, and internal nodes with support ≥ threshold.
   * @param {{nodes:Array, nodeMap:Map}} layout
   * @param {{supportKey:string, threshold:number}} opts  threshold in the annotation's own units
   */
  transformLayout(layout, { supportKey, threshold }) {
    const { nodes, nodeMap } = layout;
    const isShown = n => n.isTip || n.parentId == null || supportOf(n, supportKey) >= threshold;

    // Pre-order: parents are always resolved before their children.
    const effOfHidden = new Map();   // hidden node id → nearest shown ancestor id
    const kept = [];
    for (const n of nodes) {
      const shown  = isShown(n);
      const parent = n.parentId != null ? nodeMap.get(n.parentId) : null;
      const length = parent ? n.x - parent.x : 0;
      let eff = parent;
      if (parent && effOfHidden.has(parent.id)) eff = nodeMap.get(effOfHidden.get(parent.id));

      if (!shown) {
        effOfHidden.set(n.id, eff.id);
        eff.isShapeNode = true;
        eff.hiddenBranchLength = (eff.hiddenBranchLength ?? 0) + length;
        continue;
      }
      n.trueBranchLength = length;
      if (!n.isTip) n.children = [];
      if (eff) {
        n.parentId = eff.id;
        eff.children.push(n.id);
      }
      kept.push(n);
    }
    for (const id of effOfHidden.keys()) nodeMap.delete(id);

    // Reverse pre-order: children before parents.  Internal y = mean of children.
    for (let i = kept.length - 1; i >= 0; i--) {
      const n = kept[i];
      if (n.isTip || !n.children.length) continue;
      let sum = 0;
      for (const cid of n.children) sum += nodeMap.get(cid).y;
      n.y = sum / n.children.length;
    }

    layout.nodes = kept;
    return layout;
  },

  buildDrawList(d) {
    const { nodes, visibleNodes, nodeMap, toX, toY, yWorldMin, yWorldMax, colourFor,branchWidth } = d;

    // Subtree extents from live coordinates (they move during animations).
    // nodes is pre-order, so a reverse walk folds children into parents.
    const ext = new Map();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      let e = ext.get(n.id);
      if (!e) ext.set(n.id, e = { minY: n.y, maxY: n.y, nearX: Infinity }); // tips
      if (n.parentId == null) continue;
      let pe = ext.get(n.parentId);
      if (!pe) ext.set(n.parentId, pe = { minY: Infinity, maxY: -Infinity, childMinY:Infinity, childMaxY:-Infinity,nearX: Infinity, farX:-Infinity});
      if (e.minY < pe.minY) pe.minY = e.minY;
      if (e.maxY > pe.maxY) pe.maxY = e.maxY;

      if (n.y < pe.childMinY) pe.childMinY = n.y;
      if (n.y > pe.childMaxY) pe.childMaxY = n.y;

      if (n.x < pe.nearX) pe.nearX = n.x;
      if (n.x > pe.farX) pe.farX = n.x;
    }

    // Shapes: ancestors first (pre-order) so nested clades composite on top.
    const shapes = []; // swooshes
    const nodeSwooshMap = new Map();
    for (const n of nodes) {
      if (!n.isShapeNode) continue;
      const e = ext.get(n.id);
      if (!e || !isFinite(e.nearX)||!isFinite(e.farX)) continue;
      if (e.maxY + SHAPE_PAD_ROWS < yWorldMin || e.minY - SHAPE_PAD_ROWS > yWorldMax) continue;
      const xs = toX(n.x);
      const xf = Math.max(xs+(toX(e.nearX)-xs)*SHAPE_FLATTEN_PROP, xs); 
      //xf where it flattens currently SHAPE_FLAT *nearest child. 
      // extent of the swoosh. 
      const xe = toX((e.nearX+e.farX)*X_EXTENT_PROP); 
      const shape={
        xs, ys: toY(n.y), xf,xe,
        yt: toY(e.childMinY- (e.childMinY-e.minY)*Y_EXTENT_PROP - SHAPE_PAD_ROWS),
        yb: toY(e.childMaxY- (e.childMaxY-e.maxY)*Y_EXTENT_PROP + SHAPE_PAD_ROWS),
        gx0: xs, gx1: Math.max(xe, xs + 1),
        alpha0: SHAPE_ALPHA_START, alpha1: SHAPE_ALPHA_END,
        colour: colourFor ? colourFor(n) : null,
      };
      nodeSwooshMap.set(n.id,shape)
      shapes.push(shape)
    }

    // Stems inside a shape fade back towards the shape's node.
    const stems = [];
    const rectStems = [];
    for (const n of visibleNodes) {
      const parent = n.parentId != null ? nodeMap.get(n.parentId) : null;
      if (!parent) continue;
      if (!parent.isShapeNode) { rectStems.push(n); continue; }
      const underlaidSwoosh = nodeSwooshMap.get(n.parentId);
      const x0 = underlaidSwoosh.xf, x1 = toX(n.x); // start at the flattening 
      if (Math.abs(x1 - x0) < MIN_FADE_PX) continue;
      stems.push({ x0, x1, y: toY(n.y), colour: colourFor ? colourFor(n) : null });
    }

    // Everything else is ordinary rectangular branching.
    const branches = rectangularBranchOps({
      ...d,
      horizontalNodes: rectStems,
      verticalNodes: nodes.filter(n => !n.isShapeNode),
    });
    branches.push({ kind: 'fadeLines', items: stems });

    return {
      underlay: [{ kind: 'fadeShapes', trace: traceSwoosh(branchWidth), items: shapes }],
      branches,
    };
  },
};
