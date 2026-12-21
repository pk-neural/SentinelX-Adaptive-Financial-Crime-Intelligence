'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import { Crosshair, Minus, Plus } from 'lucide-react';
import type { GraphEdge, GraphNode } from '@/lib/types';

interface SimNode extends SimulationNodeDatum {
  id: string;
  r: number;
  data: GraphNode;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  edge: GraphEdge;
}

interface Transform {
  x: number;
  y: number;
  k: number;
}

interface Palette {
  accent: string;
  danger: string;
  cycle: string;
  idle: string;
  anchor: string;
  text: string;
  muted: string;
  line: string;
  amber: string;
}

const FALLBACK_PALETTE: Palette = {
  accent: '#3ee6cd',
  danger: '#ff7482',
  cycle: '#b79cff',
  idle: '#5f7690',
  anchor: '#8fd9ff',
  text: '#e8f1f8',
  muted: '#8ea3b8',
  line: 'rgba(148, 176, 204, 0.22)',
  amber: '#f5b85a',
};

function readPalette(): Palette {
  if (typeof window === 'undefined') return FALLBACK_PALETTE;
  const style = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => {
    const value = style.getPropertyValue(name).trim();
    return value || fallback;
  };
  return {
    accent: pick('--accent', FALLBACK_PALETTE.accent),
    danger: pick('--danger', FALLBACK_PALETTE.danger),
    cycle: pick('--cycle', FALLBACK_PALETTE.cycle),
    idle: pick('--graph-idle', FALLBACK_PALETTE.idle),
    anchor: pick('--info', FALLBACK_PALETTE.anchor),
    text: pick('--text', FALLBACK_PALETTE.text),
    muted: pick('--muted', FALLBACK_PALETTE.muted),
    line: pick('--line', FALLBACK_PALETTE.line),
    amber: pick('--warn', FALLBACK_PALETTE.amber),
  };
}

function nodeColor(node: GraphNode, palette: Palette): string {
  if (node.is_focus) return palette.accent;
  if (node.on_cycle) return palette.cycle;
  if (node.max_risk !== null && node.max_risk >= 99) return palette.danger;
  if (node.is_anchor) return palette.anchor;
  return palette.idle;
}

function nodeRadius(node: GraphNode): number {
  const base = 5 + Math.min(9, Math.sqrt(node.degree) * 1.7);
  if (node.is_focus) return base + 3.5;
  if (node.is_anchor) return base + 1.5;
  return base;
}

export function GraphCanvas({
  nodes,
  edges,
  focusId = null,
  alertEdge = null,
  selectedId = null,
  onSelect,
  height = 560,
  ariaLabel = 'Account transaction network. Select an account from the list below the canvas or click a node to inspect it.',
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focusId?: string | null;
  alertEdge?: { source: string; target: string } | null;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  height?: number;
  ariaLabel?: string;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const simNodesRef = useRef<SimNode[]>([]);
  const nodeMapRef = useRef<Map<string, SimNode>>(new Map());
  const simLinksRef = useRef<SimLink[]>([]);
  const transformRef = useRef<Transform>({ x: 0, y: 0, k: 1 });
  const sizeRef = useRef({ w: 800, h: height });
  const paletteRef = useRef<Palette>(FALLBACK_PALETTE);
  const hoverRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(selectedId);
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<{ mode: 'none' | 'pan' | 'node' | 'maybe'; node: SimNode | null; startX: number; startY: number; moved: boolean; lastX: number; lastY: number }>({
    mode: 'none',
    node: null,
    startX: 0,
    startY: 0,
    moved: false,
    lastX: 0,
    lastY: 0,
  });
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number } | null>(null);
  const [zoomLabel, setZoomLabel] = useState(100);
  const [fitSignal, setFitSignal] = useState(0);
  const [wrapWidth, setWrapWidth] = useState(800);

  const alertEdgeKey = alertEdge ? `${alertEdge.source}->${alertEdge.target}` : null;

  const graphKey = useMemo(
    () =>
      `${nodes.length}:${edges.length}:${focusId ?? ''}:${nodes
        .slice(0, 6)
        .map((n) => n.id.slice(0, 6))
        .join(',')}`,
    [nodes, edges, focusId]
  );

  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  const adjacent = useCallback(
    (a: string, b: string) => {
      for (const link of simLinksRef.current) {
        const s = typeof link.source === 'object' ? link.source.id : String(link.source);
        const d = typeof link.target === 'object' ? link.target.id : String(link.target);
        if ((s === a && d === b) || (s === b && d === a)) return true;
      }
      return false;
    },
    []
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = sizeRef.current;
    const palette = paletteRef.current;
    const t = transformRef.current;
    const selected = selectedRef.current;
    const hover = hoverRef.current;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle dot grid that moves with the view.
    const step = 28 * t.k;
    if (step > 12) {
      ctx.save();
      ctx.fillStyle = 'rgba(148, 176, 204, 0.10)';
      const ox = ((t.x % step) + step) % step;
      const oy = ((t.y % step) + step) % step;
      for (let x = ox; x < w; x += step) {
        for (let y = oy; y < h; y += step) {
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(t.k, t.k);

    // Edges
    for (const link of simLinksRef.current) {
      const s = typeof link.source === 'object' ? link.source : nodeMapRef.current.get(String(link.source));
      const d = typeof link.target === 'object' ? link.target : nodeMapRef.current.get(String(link.target));
      if (!s || !d || s.x === undefined || s.y === undefined || d.x === undefined || d.y === undefined) continue;
      const key = `${link.edge.source}->${link.edge.target}`;
      const isAlert = alertEdgeKey === key;
      let stroke = palette.line;
      let width = Math.min(3.4, 0.9 + Math.log1p(link.edge.tx_count) * 0.55);
      let dash: number[] = [];

      if (isAlert) {
        stroke = palette.accent;
        width = 3.2;
      } else if (link.edge.on_cycle) {
        stroke = 'rgba(183, 156, 255, 0.78)';
        width = 2;
        dash = [6, 4];
      } else if (link.edge.max_risk >= 99) {
        stroke = 'rgba(255, 116, 130, 0.36)';
      }
      if (hover && hover !== s.id && hover !== d.id && !isAlert) {
        stroke = isAlert ? stroke : 'rgba(148, 176, 204, 0.10)';
      }

      const dx = d.x - s.x;
      const dy = d.y - s.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const startX = s.x + ux * (s.r + 1);
      const startY = s.y + uy * (s.r + 1);
      const endX = d.x - ux * (d.r + 4.5);
      const endY = d.y - uy * (d.r + 4.5);

      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width / Math.max(0.55, Math.min(1.4, t.k));
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Arrowhead
      const head = 6 + width;
      ctx.beginPath();
      ctx.fillStyle = stroke;
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - ux * head - uy * head * 0.45, endY - uy * head + ux * head * 0.45);
      ctx.lineTo(endX - ux * head + uy * head * 0.45, endY - uy * head - ux * head * 0.45);
      ctx.closePath();
      ctx.fill();
    }

    // Nodes
    const labelNodes: { x: number; y: number; r: number; text: string; color: string }[] = [];
    for (const n of simNodesRef.current) {
      if (n.x === undefined || n.y === undefined) continue;
      const color = nodeColor(n.data, palette);
      const isSelected = selected === n.id;
      const isHover = hover === n.id;
      const dim = hover && !isHover && !isSelected && !n.data.is_focus && !n.data.on_cycle && hover !== n.id && !adjacent(hover, n.id);

      ctx.beginPath();
      ctx.globalAlpha = dim ? 0.32 : 1;
      ctx.fillStyle = color;
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();

      if (n.data.on_cycle || n.data.is_focus || n.data.is_anchor || n.data.max_risk !== null) {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(6, 10, 16, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (n.data.on_cycle && !isSelected) {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(183, 156, 255, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.arc(n.x, n.y, n.r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (isSelected || isHover) {
        ctx.beginPath();
        ctx.strokeStyle = isSelected ? palette.accent : palette.text;
        ctx.lineWidth = 2.2;
        ctx.arc(n.x, n.y, n.r + (isSelected ? 4.5 : 3), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (isSelected || isHover || n.data.is_focus || n.data.is_anchor || (n.data.degree >= 5 && labelNodes.length < 16)) {
        labelNodes.push({ x: n.x, y: n.y, r: n.r, text: n.id, color: isSelected || isHover || n.data.is_focus ? palette.text : palette.muted });
      }
    }

    if (t.k >= 0.45) {
      ctx.font = '600 10.5px "IBM Plex Sans Variable", "IBM Plex Sans", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      for (const label of labelNodes) {
        const text = label.text.length > 14 ? `${label.text.slice(0, 12)}…` : label.text;
        const width = ctx.measureText(text).width;
        const lx = label.x + label.r + 5;
        const ly = label.y;
        ctx.fillStyle = 'rgba(4, 9, 15, 0.72)';
        ctx.fillRect(lx - 2, ly - 7, width + 4, 14);
        ctx.fillStyle = label.color;
        ctx.fillText(text, lx, ly);
      }
    }

    ctx.restore();
  }, [alertEdgeKey, adjacent]);

  const fitView = useCallback(() => {
    const list = simNodesRef.current;
    const { w, h } = sizeRef.current;
    if (list.length === 0) {
      transformRef.current = { x: w / 2, y: h / 2, k: 1 };
      setZoomLabel(100);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of list) {
      if (n.x === undefined || n.y === undefined) continue;
      minX = Math.min(minX, n.x - n.r);
      maxX = Math.max(maxX, n.x + n.r);
      minY = Math.min(minY, n.y - n.r);
      maxY = Math.max(maxY, n.y + n.r);
    }
    if (!Number.isFinite(minX)) return;
    const bw = Math.max(40, maxX - minX);
    const bh = Math.max(40, maxY - minY);
    const k = Math.max(0.3, Math.min(2.1, Math.min((w - 80) / bw, (h - 80) / bh)));
    transformRef.current = {
      x: w / 2 - ((minX + maxX) / 2) * k,
      y: h / 2 - ((minY + maxY) / 2) * k,
      k,
    };
    setZoomLabel(Math.round(k * 100));
    draw();
  }, [draw]);

  const zoomBy = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      const { w, h } = sizeRef.current;
      const t = transformRef.current;
      const nextK = Math.max(0.25, Math.min(4.5, t.k * factor));
      const px = cx ?? w / 2;
      const py = cy ?? h / 2;
      const gx = (px - t.x) / t.k;
      const gy = (py - t.y) / t.k;
      transformRef.current = { k: nextK, x: px - gx * nextK, y: py - gy * nextK };
      setZoomLabel(Math.round(nextK * 100));
      draw();
    },
    [draw]
  );

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      draw();
    });
  }, [draw]);

  // Mount size observer + palette
  useEffect(() => {
    paletteRef.current = readPalette();
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(280, rect.width);
      const h = Math.max(260, rect.height);
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { w, h };
      setWrapWidth(w);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const sim = simRef.current;
      if (sim) {
        sim.force('center', forceCenter(w / 2, h / 2));
        sim.force('x', forceX(w / 2).strength(0.05));
        sim.force('y', forceY(h / 2).strength(0.07));
        sim.alpha(0.2).restart();
      }
      scheduleDraw();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();
    return () => observer.disconnect();
  }, [scheduleDraw]);

  // Build simulation whenever the graph view changes
  useEffect(() => {
    const { w, h } = sizeRef.current;
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const simNodes: SimNode[] = nodes.map((node, index) => {
      const angle = (index / Math.max(1, nodes.length)) * Math.PI * 2;
      const ring = node.is_focus ? 0 : 60 + (index % 7) * 26;
      return {
        id: node.id,
        r: nodeRadius(node),
        data: node,
        x: node.is_focus ? w / 2 : w / 2 + Math.cos(angle) * ring,
        y: node.is_focus ? h / 2 : h / 2 + Math.sin(angle) * ring * 0.8,
      };
    });
    const map = new Map(simNodes.map((n) => [n.id, n]));
    simNodesRef.current = simNodes;
    nodeMapRef.current = map;

    const nodeIds = new Set(nodes.map((n) => n.id));
    const links: SimLink[] = edges
      .filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target))
      .map((edge) => ({ source: edge.source, target: edge.target, edge }));
    simLinksRef.current = links;

    simRef.current?.stop();
    const sim = forceSimulation<SimNode, SimLink>(simNodes)
      .force(
        'link',
        forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance((link) => (link.edge.on_cycle ? 58 : 76))
          .strength((link) => (link.edge.on_cycle ? 0.5 : 0.16))
      )
      .force('charge', forceManyBody<SimNode>().strength((d) => (d.data.is_focus ? -420 : -150)).distanceMax(520))
      .force('collide', forceCollide<SimNode>().radius((d) => d.r + 11).iterations(2))
      .force('center', forceCenter(w / 2, h / 2))
      .force('x', forceX<SimNode>(w / 2).strength(0.05))
      .force('y', forceY<SimNode>(h / 2).strength(0.07))
      .alphaDecay(0.045)
      .velocityDecay(0.36)
      .on('tick', scheduleDraw)
      .on('end', () => {
        scheduleDraw();
      });

    simRef.current = sim;

    if (reduced) {
      sim.stop();
      for (let i = 0; i < 180; i += 1) sim.tick();
      fitView();
    } else {
      sim.alpha(1).restart();
      // Fit once the layout has mostly settled.
      const timer = window.setTimeout(() => fitView(), 720);
      const timer2 = window.setTimeout(() => fitView(), 1500);
      return () => {
        window.clearTimeout(timer);
        window.clearTimeout(timer2);
        sim.stop();
      };
    }
    return () => {
      sim.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey, height]);

  // Refit when data changes arrive after mount
  useEffect(() => {
    if (fitSignal === 0) return;
    fitView();
  }, [fitSignal, fitView]);

  useEffect(() => {
    scheduleDraw();
  }, [selectedId, scheduleDraw]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      simRef.current?.stop();
    },
    []
  );

  const findNodeAt = useCallback((clientX: number, clientY: number): SimNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const t = transformRef.current;
    const gx = (px - t.x) / t.k;
    const gy = (py - t.y) / t.k;
    let best: SimNode | null = null;
    let bestDist = Infinity;
    for (const n of simNodesRef.current) {
      if (n.x === undefined || n.y === undefined) continue;
      const dist = Math.hypot(n.x - gx, n.y - gy);
      const hitR = n.r + 7 / t.k;
      if (dist <= hitR && dist < bestDist) {
        best = n;
        bestDist = dist;
      }
    }
    return best;
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const node = findNodeAt(event.clientX, event.clientY);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      mode: node ? 'node' : 'pan',
      node,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
    };
    if (node) {
      node.fx = node.x;
      node.fy = node.y;
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (drag.mode === 'pan') {
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true;
      transformRef.current = { ...transformRef.current, x: transformRef.current.x + dx, y: transformRef.current.y + dy };
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      scheduleDraw();
      return;
    }
    if (drag.mode === 'node' && drag.node) {
      const t = transformRef.current;
      const gx = (event.clientX - rect.left - t.x) / t.k;
      const gy = (event.clientY - rect.top - t.y) / t.k;
      drag.node.fx = gx;
      drag.node.fy = gy;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true;
      simRef.current?.alphaTarget(0.18).restart();
      scheduleDraw();
      return;
    }

    const node = findNodeAt(event.clientX, event.clientY);
    const nextHover = node ? node.id : null;
    if (nextHover !== hoverRef.current) {
      hoverRef.current = nextHover;
      canvas.style.cursor = node ? 'pointer' : 'grab';
      scheduleDraw();
    }
    if (node && node.x !== undefined && node.y !== undefined) {
      const t = transformRef.current;
      setHovered({ id: node.id, x: node.x * t.k + t.x, y: node.y * t.k + t.y });
    } else {
      setHovered(null);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = event.currentTarget;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (drag.mode === 'node' && drag.node) {
      drag.node.fx = null;
      drag.node.fy = null;
      simRef.current?.alphaTarget(0);
      if (!drag.moved) onSelect?.(drag.node.id);
    } else if (drag.mode === 'pan' && !drag.moved) {
      onSelect?.(null);
    }
    dragRef.current = { mode: 'none', node: null, startX: 0, startY: 0, moved: false, lastX: 0, lastY: 0 };
    setHovered(null);
    hoverRef.current = null;
    scheduleDraw();
  };

  const handlePointerLeave = () => {
    if (dragRef.current.mode === 'none') {
      hoverRef.current = null;
      setHovered(null);
      scheduleDraw();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomBy(factor, event.clientX - rect.left, event.clientY - rect.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const hoveredNode = hovered ? nodes.find((n) => n.id === hovered.id) ?? null : null;

  return (
    <div
      ref={wrapRef}
      className="graph-canvas-wrap relative w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--bg-deep)]"
      style={{ height }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none select-none"
        role="img"
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      />

      <div className="absolute right-3 top-3 flex flex-col gap-1.5" role="group" aria-label="Graph zoom controls">
        <button type="button" className="graph-ctl" onClick={() => zoomBy(1.22)} aria-label="Zoom in" title="Zoom in">
          <Plus size={16} aria-hidden="true" />
        </button>
        <button type="button" className="graph-ctl" onClick={() => zoomBy(1 / 1.22)} aria-label="Zoom out" title="Zoom out">
          <Minus size={16} aria-hidden="true" />
        </button>
        <button type="button" className="graph-ctl" onClick={() => setFitSignal((v) => v + 1)} aria-label="Fit graph to view" title="Fit to view">
          <Crosshair size={15} aria-hidden="true" />
        </button>
      </div>
      <span className="t-micro mono-id pointer-events-none absolute bottom-3 right-3 rounded-full border border-[var(--line)] bg-[rgba(4,9,15,.72)] px-2.5 py-1 text-[var(--faint)]">
        {zoomLabel}% · drag to pan · scroll to zoom
      </span>

      {hovered && hoveredNode ? (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[240px] rounded-[var(--radius-sm)] border border-[var(--line-strong)] bg-[rgba(6,12,20,.94)] px-3 py-2 shadow-[var(--shadow-2)]"
          style={{
            left: Math.min(Math.max(8, hovered.x + 14), Math.max(8, wrapWidth - 230)),
            top: Math.min(Math.max(8, hovered.y - 10), Math.max(8, height - 120)),
          }}
        >
          <p className="mono-id text-[0.78rem] font-semibold text-[var(--text)]">{hoveredNode.id}</p>
          <p className="t-micro mt-0.5 text-[var(--muted)]">
            degree {hoveredNode.degree} · in {hoveredNode.in_deg} / out {hoveredNode.out_deg}
          </p>
          <p className="t-micro text-[var(--muted)]">
            max risk {hoveredNode.max_risk !== null ? hoveredNode.max_risk.toFixed(2) : '—'}
            {hoveredNode.on_cycle ? ' · on cycle' : ''}
          </p>
        </div>
      ) : null}
    </div>
  );
}
