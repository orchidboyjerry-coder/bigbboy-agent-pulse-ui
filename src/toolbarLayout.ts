import { floats, kernel } from "./pulseKernel";
import type { ToolbarPosition } from "./types";

const edges = ["top", "right", "bottom", "left"] as const;

export function isToolbarDrag(dx: number, dy: number): boolean {
  return !!kernel().toolbar_drag(dx, dy);
}

export function placeToolbar(
  width: number, height: number, barWidth: number, barHeight: number,
  request: ToolbarPosition | { x: number; y: number },
  avoid?: { left: number; top: number; right: number; bottom: number },
): { x: number; y: number; position: ToolbarPosition } {
  const drag = "x" in request;
  const saved = !drag && edges.includes(request.edge) && Number.isFinite(request.offset);
  const edge = drag ? 4 : saved ? edges.indexOf(request.edge) : 1;
  const buf = floats(10);
  buf.set([width, height, barWidth, barHeight,
    drag ? request.x : saved ? Math.min(1, Math.max(0, request.offset)) : 0, drag ? request.y : 0,
    avoid?.left ?? 0, avoid?.top ?? 0, avoid?.right ?? 0, avoid?.bottom ?? 0]);
  const side = kernel().toolbar_position(edge);
  return { x: buf[0], y: buf[1], position: { edge: edges[side], offset: buf[2] } };
}
