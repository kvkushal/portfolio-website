import type { Diagram } from "../types";

/**
 * Shared layout for the project architecture diagrams.
 *
 * A node's x and y are the centre of its box, in the diagram's own units.
 * Nodes sit on a grid: columns 240 units apart, rows 140 apart, with a margin
 * round the edge. A 160 × 64 node box leaves an 80-unit gap between columns for
 * edge labels and 76 units between rows. Half rows (row 0.5) centre a node
 * between two rows. Data flows left to right; an edge never points left.
 */
export const DIAGRAM_GRID = { column: 240, row: 140, marginX: 120, marginY: 80 } as const;

/** Intended size of a node box, in diagram units. */
export const DIAGRAM_NODE = { width: 160, height: 64 } as const;

/** Centre of the grid cell at `column`, `row` (both zero-based). */
export function cell(column: number, row: number): { x: number; y: number } {
  return {
    x: DIAGRAM_GRID.marginX + column * DIAGRAM_GRID.column,
    y: DIAGRAM_GRID.marginY + row * DIAGRAM_GRID.row,
  };
}

/** Width and height of a diagram with the given number of columns and rows. */
export function gridSize(columns: number, rows: number): Pick<Diagram, "width" | "height"> {
  return {
    width: 2 * DIAGRAM_GRID.marginX + (columns - 1) * DIAGRAM_GRID.column,
    height: 2 * DIAGRAM_GRID.marginY + (rows - 1) * DIAGRAM_GRID.row,
  };
}
