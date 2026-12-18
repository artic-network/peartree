// Rectangular tree style: the standard right-angled branches, with optional
// rounded elbows.  Geometry comes from buildBranchPrimitives().

import { buildBranchPrimitives } from '../branch-geometry.js';
import { groupByColour } from './draw-list.js';

/**
 * Rectangular branch ops for a set of nodes.  Exported so other styles can
 * reuse it for the parts of the tree they draw conventionally.
 *
 * @param {object} a
 * @param {Array}    a.horizontalNodes  nodes whose stem (parent → node) is drawn
 * @param {Array}    a.verticalNodes    internal nodes whose child connector is drawn
 * @param {function} [a.colourFor]      node → colour; omit for the default colour
 */
export function rectangularBranchOps({
  horizontalNodes, verticalNodes, nodeMap, toX, toY, elbowRadius,
  yWorldMin, yWorldMax, rootNode, rootStubLength, colourFor,
}) {
  const geom = buildBranchPrimitives({
    horizontalNodes, verticalNodes, nodeMap, toX, toY, elbowRadius,
    yWorldMin, yWorldMax, rootNode, rootStubLength,
  });
  const ops = [
    ...groupByColour('lines', geom.horizontals, colourFor),
    ...groupByColour('arcs',  geom.elbows,      colourFor),
  ];
  if (geom.rootStub) {
    ops.push({ kind: 'lines', colour: colourFor ? colourFor(rootNode) : null, items: [geom.rootStub] });
  }
  ops.push(...groupByColour('lines', geom.verticals, colourFor));
  return ops;
}

export const rectangularStyle = {
  id: 'rectangular',
  label: 'Rectangular',
  capabilities: { collapse: true, highlights: true, branchMode: true },

  isAvailable() { return true; },

  /** Rectangular draws the layout exactly as computed. */
  transformLayout(layout) { return layout; },

  /**
   * @param {object} d  draw context (screen-space transforms, visible nodes, colours)
   * @returns {{underlay: Array, branches: Array}} draw lists
   */
  buildDrawList(d) {
    return {
      underlay: [],
      branches: rectangularBranchOps({ ...d, horizontalNodes: d.visibleNodes, verticalNodes: d.nodes }),
    };
  },
};
