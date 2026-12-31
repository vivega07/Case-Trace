import { useMemo, useState } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { type CaseRecord, type EventRecord } from '../types/forensic';

interface RelationshipGraphViewProps {
  activeCase: CaseRecord | null;
  events: EventRecord[];
}

type NodeKind = 'source' | 'event' | 'entity' | 'location' | 'vehicle';

interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  x: number;
  y: number;
  supportingEvents: EventRecord[];
}

interface GraphEdge {
  from: string;
  to: string;
  relation: string;
}

const NODE_COLORS: Record<NodeKind, { fill: string; stroke: string; text: string; label: string }> = {
  source: { fill: '#1E3A8A', stroke: '#60A5FA', text: '#BFDBFE', label: 'Evidence Source' },
  event: { fill: '#1F2937', stroke: '#64748B', text: '#E2E8F0', label: 'Event Observation' },
  entity: { fill: '#064E3B', stroke: '#34D399', text: '#A7F3D0', label: 'Entity' },
  location: { fill: '#78350F', stroke: '#FBBF24', text: '#FDE68A', label: 'Location' },
  vehicle: { fill: '#581C87', stroke: '#C084FC', text: '#E9D5FF', label: 'Vehicle' },
};

function classifyEntity(entityName: string): 'vehicle' | 'location' | 'entity' {
  const lower = entityName.trim().toLowerCase();
  if (/\b(vehicle|van|car|truck|sedan|suv|motorcycle|plate|bike|cruiser)\b/.test(lower)) {
    return 'vehicle';
  }
  if (
    /\b(entrance|exit|bay|lobby|gate|hall|corridor|office|vault|room|garage|parking|street|avenue|dock|roof|server|warehouse|cage)\b/.test(
      lower
    )
  ) {
    return 'location';
  }
  return 'entity';
}

/**
 * Deterministic layered radial graph layout supported strictly by recorded evidence rows.
 */
function buildEvidenceGraph(events: EventRecord[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodeMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const ensureNode = (id: string, label: string, kind: NodeKind, event: EventRecord) => {
    const existing = nodeMap.get(id);
    if (existing) {
      if (!existing.supportingEvents.some((e) => e.eventId === event.eventId)) {
        existing.supportingEvents.push(event);
      }
      return;
    }
    nodeMap.set(id, {
      id,
      label: label.length > 26 ? `${label.slice(0, 24)}…` : label,
      kind,
      x: 450,
      y: 280,
      supportingEvents: [event],
    });
  };

  const addEdge = (from: string, to: string, relation: string) => {
    const key = `${from}->${to}:${relation}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, relation });
  };

  // Cap rendered events at 24 to preserve readability and clean geometry
  const scopedEvents = events.slice(0, 24);
  for (const ev of scopedEvents) {
    const evNodeId = `evt:${ev.eventId}`;
    ensureNode(
      evNodeId,
      `${ev.sourceRowNumber ? `R${ev.sourceRowNumber}` : ''} ${ev.eventDescription.slice(0, 20)}`.trim(),
      'event',
      ev
    );

    if (ev.source.trim()) {
      const srcId = `src:${ev.source.trim().toLowerCase()}`;
      ensureNode(srcId, ev.source.trim(), 'source', ev);
      addEdge(srcId, evNodeId, 'recorded');
    }

    if (ev.entity.trim()) {
      const kind = classifyEntity(ev.entity);
      const entId = `${kind}:${ev.entity.trim().toLowerCase()}`;
      ensureNode(entId, ev.entity.trim(), kind, ev);
      addEdge(evNodeId, entId, 'mentions');
    }

    if (ev.location.trim()) {
      const locId = `location:${ev.location.trim().toLowerCase()}`;
      ensureNode(locId, ev.location.trim(), 'location', ev);
      addEdge(evNodeId, locId, 'location');
    }
  }

  // Place nodes into deterministic concentric rings for clear, zero-overlap readability
  const cx = 480;
  const cy = 290;
  const byKind: Record<NodeKind, GraphNode[]> = {
    source: [],
    event: [],
    entity: [],
    location: [],
    vehicle: [],
  };
  for (const n of nodeMap.values()) byKind[n.kind].push(n);

  const placeRing = (items: GraphNode[], radiusX: number, radiusY: number, startAngle = -Math.PI / 2) => {
    items.forEach((item, idx) => {
      const angle = startAngle + (2 * Math.PI * idx) / Math.max(1, items.length);
      item.x = cx + Math.cos(angle) * radiusX;
      item.y = cy + Math.sin(angle) * radiusY;
    });
  };

  placeRing(byKind.source, 95, 70);
  placeRing(byKind.event, 215, 160, -Math.PI / 3);
  placeRing([...byKind.entity, ...byKind.vehicle, ...byKind.location], 370, 230, -Math.PI / 6);

  return { nodes: Array.from(nodeMap.values()), edges };
}

export function RelationshipGraphView({ activeCase, events }: RelationshipGraphViewProps) {
  const [zoom, setZoom] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [visibleKinds, setVisibleKinds] = useState<Record<NodeKind, boolean>>({
    source: true,
    event: true,
    entity: true,
    location: true,
    vehicle: true,
  });

  const graph = useMemo(() => buildEvidenceGraph(events), [events]);

  const filteredNodes = useMemo(
    () => graph.nodes.filter((n) => visibleKinds[n.kind]),
    [graph.nodes, visibleKinds]
  );

  const visibleNodeIds = useMemo(
    () => new Set(filteredNodes.map((n) => n.id)),
    [filteredNodes]
  );

  const filteredEdges = useMemo(
    () => graph.edges.filter((e) => visibleNodeIds.has(e.from) && visibleNodeIds.has(e.to)),
    [graph.edges, visibleNodeIds]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const n of graph.nodes) map.set(n.id, n);
    return map;
  }, [graph.nodes]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;

  if (!activeCase) {
    return (
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
        <p className="text-sm font-medium text-slate-200">No case selected</p>
        <p className="text-xs text-slate-400">
          Select or create a case to explore evidence-supported relationships.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Evidence Relationship Graph
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span className="font-mono text-blue-400">{activeCase.caseId}</span> · Displays only connections supported by recorded evidence rows. Click any node to inspect underlying records.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            className="p-2 text-slate-300 bg-[#111827] border border-[#1E2D45] rounded-md hover:bg-[#1A253B]"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-400 w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            className="p-2 text-slate-300 bg-[#111827] border border-[#1E2D45] rounded-md hover:bg-[#1A253B]"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-2 text-slate-300 bg-[#111827] border border-[#1E2D45] rounded-md hover:bg-[#1A253B]"
            aria-label="Reset zoom"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Layer toggle buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(NODE_COLORS) as NodeKind[]).map((kind) => {
          const meta = NODE_COLORS[kind];
          const active = visibleKinds[kind];
          return (
            <button
              key={kind}
              type="button"
              onClick={() => setVisibleKinds((prev) => ({ ...prev, [kind]: !prev[kind] }))}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                active
                  ? 'bg-[#151E31] border-[#25344F] text-slate-100'
                  : 'bg-[#0B1120] border-[#1E2D45] text-slate-500'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: active ? meta.stroke : '#475569' }}
                aria-hidden="true"
              />
              {meta.label}
            </button>
          );
        })}
      </div>

      {/* Graph Canvas + Side Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 bg-[#0D1424] border border-[#1E2D45] rounded-lg overflow-hidden min-h-[500px] flex items-center justify-center">
          {events.length === 0 ? (
            <div className="text-center p-10 space-y-1">
              <p className="text-sm text-slate-300">No evidence records to map</p>
              <p className="text-xs text-slate-500">
                Import CSV event observations to render sources, events, entities, locations, and vehicles.
              </p>
            </div>
          ) : (
            <svg
              viewBox="0 0 960 580"
              className="w-full h-[540px] select-none"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center', transition: 'transform 160ms ease' }}
            >
              {/* Edges */}
              {filteredEdges.map((edge, idx) => {
                const from = nodeById.get(edge.from);
                const to = nodeById.get(edge.to);
                if (!from || !to) return null;
                const isHighlighted =
                  selectedNodeId !== null && (edge.from === selectedNodeId || edge.to === selectedNodeId);
                return (
                  <line
                    key={idx}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={isHighlighted ? '#60A5FA' : '#25344F'}
                    strokeWidth={isHighlighted ? 2 : 1.1}
                    strokeOpacity={selectedNodeId && !isHighlighted ? 0.25 : 0.85}
                  />
                );
              })}

              {/* Nodes */}
              {filteredNodes.map((node) => {
                const palette = NODE_COLORS[node.kind];
                const isSelected = node.id === selectedNodeId;
                const radius = node.kind === 'source' ? 16 : node.kind === 'event' ? 10 : 13;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
                    className="cursor-pointer"
                  >
                    <circle
                      r={radius + (isSelected ? 4 : 0)}
                      fill={palette.fill}
                      stroke={isSelected ? '#FFFFFF' : palette.stroke}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill={palette.text}
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <div className="lg:col-span-4 bg-[#111827] border border-[#1E2D45] rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-[#1E2D45]">
            <h2 className="text-sm font-semibold text-slate-100">Node Inspector</h2>
            {selectedNode && (
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="text-slate-400 hover:text-slate-100"
                aria-label="Clear selection"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!selectedNode ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 space-y-2">
              <p className="text-xs text-slate-300">Select a graph node</p>
              <p className="text-[11px] text-slate-500 max-w-xs">
                Inspect every underlying CSV row, source file, and preserved timestamp supporting a selected entity, vehicle, location, source, or event.
              </p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto pt-4 space-y-4">
              <div>
                <p className="text-[11px] font-medium" style={{ color: NODE_COLORS[selectedNode.kind].stroke }}>
                  {NODE_COLORS[selectedNode.kind].label}
                </p>
                <p className="text-sm font-semibold text-slate-100 mt-0.5">{selectedNode.label}</p>
                <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                  Supported by {selectedNode.supportingEvents.length} recorded observation(s)
                </p>
              </div>

              <div className="space-y-2.5">
                {selectedNode.supportingEvents.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="p-3 rounded-md bg-[#0B1120] border border-[#1E2D45] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-blue-400">{ev.eventId}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {ev.sourceFilename}:R{ev.sourceRowNumber}
                      </span>
                    </div>
                    <p className="text-slate-200">{ev.eventDescription}</p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {ev.rawTimestamp || '(missing timestamp)'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Source: {ev.source || '—'} · Entity: {ev.entity || '—'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {events.length > 24 && (
        <p className="text-[11px] text-slate-500">
          Showing the first 24 imported observations in the visual graph for legibility. Use Timeline and Correlation views to inspect all {events.length} records.
        </p>
      )}
    </div>
  );
}
