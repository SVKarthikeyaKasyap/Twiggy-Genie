import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, AlertCircle } from 'lucide-react';
import type { ToolTrace } from '../types.ts';

interface ToolCallTraceProps {
  traces: ToolTrace[];
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: 'Search restaurants',
  get_menu: 'Fetch restaurant menu',
  add_to_cart: 'Update cart',
  view_cart: 'Inspect cart',
  preview_order: 'Create order preview',
  place_order: 'Place confirmed order',
  track_order: 'Track order status',
  cancel_order: 'Cancel order',
};

export const ToolCallTrace: React.FC<ToolCallTraceProps> = ({ traces }) => {
  const [expanded, setExpanded] = useState(false);

  if (!traces || traces.length === 0) return null;

  return (
    <div className="mb-3 rounded-lg border border-[#1F262E] bg-[#0D1116] overflow-hidden">
      <button
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs text-[#9AA7B4] hover:text-[#E8EDF2] transition-colors"
      >
        <span className="flex items-center gap-2 font-medium">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          MCP Activity ({traces.length} {traces.length === 1 ? 'call' : 'calls'})
        </span>
        <span className="font-mono text-[11px] text-[#7F8C99] tabular-nums">
          {traces.reduce((sum, t) => sum + (t.durationMs || 0), 0)}ms
        </span>
      </button>

      <div className="border-t border-[#192028] divide-y divide-[#151B22]">
        {traces.map((trace) => {
          const isRunning = trace.status === 'running';
          return (
            <div key={trace.id} className="px-3 py-2 text-xs">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 shrink-0">
                  {isRunning ? (
                    <Loader2 className="h-3.5 w-3.5 text-[#14B8A6] animate-spin" />
                  ) : trace.isError ? (
                    <AlertCircle className="h-3.5 w-3.5 text-[#F87171]" />
                  ) : (
                    <Check className="h-3.5 w-3.5 text-[#10B981]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#D0DAE3]">
                      {TOOL_LABELS[trace.name] ?? trace.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#7F8C99] tabular-nums shrink-0">
                      {isRunning ? 'running…' : `${trace.durationMs}ms`}
                    </span>
                  </div>
                  <p
                    className={`mt-0.5 leading-snug ${
                      trace.isError ? 'text-[#FCA5A5]' : 'text-[#8B98A5]'
                    }`}
                  >
                    {trace.summary}
                  </p>
                  {expanded && (
                    <pre className="mt-2 p-2 rounded bg-[#090C10] border border-[#192028] text-[10px] font-mono text-[#9AA7B4] overflow-x-auto">
                      {JSON.stringify({ tool: trace.name, args: trace.args }, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
