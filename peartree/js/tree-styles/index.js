// Tree styles: pluggable alternatives for how the tree's branches are drawn.
//
// A style is an object with:
//   id, label
//   capabilities        { collapse, highlights, branchMode } – features it supports
//   isAvailable(graph)  whether the loaded tree qualifies
//   transformLayout(layout, opts)   rewrite the rectangular layout (may drop nodes)
//   buildDrawList(drawContext)      → { underlay, branches } draw lists (see draw-list.js)
//
// Everything else – node and tip shapes, labels, node bars, axis, legends,
// hit-testing – is shared and works from whatever layout the style returns.

import { computeLayoutFromGraph } from '../tree-utils.js';
import { rectangularStyle } from './rectangular.js';
import { mccroneSwooshyStyle } from './mccrone-swooshy.js';

export { supportAnnotationCandidates, defaultSupportAnnotation } from './mccrone-swooshy.js';
export { paintCanvas, paintSvg, makeSvgPath } from './draw-list.js';

export const DEFAULT_TREE_STYLE = rectangularStyle.id;

const STYLES = new Map([rectangularStyle, mccroneSwooshyStyle].map(s => [s.id, s]));

export function listStyles() { return [...STYLES.values()]; }

export function getStyle(id) { return STYLES.get(id) ?? rectangularStyle; }

/**
 * The style that will actually be used for this tree: the requested one if the
 * tree qualifies and its support annotation exists, otherwise rectangular.
 * @param {{styleId?:string, supportKey?:string}} [styleOpts]
 */
export function resolveStyle(graph, styleOpts) {
  const style = getStyle(styleOpts?.styleId);
  if (style === rectangularStyle) return style;
  if (!style.isAvailable(graph)) return rectangularStyle;
  if (!graph.annotationSchema?.has(styleOpts?.supportKey)) return rectangularStyle;
  return style;
}

/**
 * computeLayoutFromGraph() followed by the active style's layout transform.
 * @param {object} graph
 * @param {string|null} subtreeRootId
 * @param {object} layoutOptions  options for computeLayoutFromGraph
 * @param {{styleId?:string, supportKey?:string, threshold?:number}} [styleOpts]
 *        threshold is a proportion (0–1); it is rescaled for percentage annotations.
 */
export function computeStyledLayout(graph, subtreeRootId, layoutOptions = {}, styleOpts = {}) {
  const style = resolveStyle(graph, styleOpts);
  const layout = computeLayoutFromGraph(graph, subtreeRootId, {
    ...layoutOptions,
    ignoreCollapsed: !style.capabilities.collapse,
  });
  if (style === rectangularStyle) return layout;

  const def = graph.annotationSchema.get(styleOpts.supportKey);
  const t   = styleOpts.threshold ?? 0.5;
  return style.transformLayout(layout, {
    supportKey: styleOpts.supportKey,
    threshold:  def?.dataType === 'percentage' ? t * 100 : t,
  });
}
