import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';

interface JsonTreeViewerProps {
  data: unknown;
  initialExpandDepth?: number;
  className?: string;
}

interface JsonNodeProps {
  label?: string;
  value: unknown;
  depth: number;
  initialExpandDepth: number;
}

function JsonNode({ label, value, depth, initialExpandDepth }: JsonNodeProps) {
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object' && !isArray;
  const isExpandable = isArray || isObject;
  const entries = isArray
    ? value.map((v, i) => [String(i), v] as const)
    : isObject
      ? Object.entries(value as Record<string, unknown>)
      : [];

  const [expanded, setExpanded] = useState(depth < initialExpandDepth || entries.length <= 3);

  const labelEl = label !== undefined && (
    <span className="text-slate-500 mr-1 select-all">
      <span className="text-[#1769aa] font-semibold">{label}</span>
      <span className="text-slate-400">:</span>
    </span>
  );

  if (!isExpandable) {
    let valEl: React.ReactNode;
    if (value === null) {
      valEl = <span className="italic text-slate-400">null</span>;
    } else if (typeof value === 'boolean') {
      valEl = <span className="font-semibold text-amber-700">{String(value)}</span>;
    } else if (typeof value === 'number') {
      valEl = <span className="font-semibold text-sky-700">{String(value)}</span>;
    } else {
      valEl = <span className="text-[#0f766e] break-words">"{String(value)}"</span>;
    }
    return (
      <div className="leading-relaxed pl-4">
        {labelEl}
        {valEl}
      </div>
    );
  }

  const openBracket = isArray ? '[' : '{';
  const closeBracket = isArray ? ']' : '}';
  const summary = isArray ? `${entries.length} item${entries.length === 1 ? '' : 's'}` : `${entries.length} key${entries.length === 1 ? '' : 's'}`;

  if (entries.length === 0) {
    return (
      <div className="leading-relaxed pl-4">
        {labelEl}
        <span className="text-slate-400">
          {openBracket}
          {closeBracket}
        </span>
      </div>
    );
  }

  return (
    <div className="leading-relaxed">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-0.5 rounded px-1 -ml-1 hover:bg-slate-200/60 text-left cursor-pointer"
      >
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
        {labelEl}
        <span className="text-slate-500">{openBracket}</span>
        {!expanded && (
          <span className="text-[11px] text-slate-400 mx-1 font-sans">
            {summary}
          </span>
        )}
        {!expanded && <span className="text-slate-500">{closeBracket}</span>}
      </button>

      {expanded && (
        <div className="ml-3.5 pl-2.5 border-l border-slate-200">
          {entries.map(([k, v]) => (
            <JsonNode
              key={k}
              label={isArray ? k : `"${k}"`}
              value={v}
              depth={depth + 1}
              initialExpandDepth={initialExpandDepth}
            />
          ))}
          <div className="pl-1 text-slate-500">{closeBracket}</div>
        </div>
      )}
    </div>
  );
}

export function JsonTreeViewer({ data, initialExpandDepth = 2, className = '' }: JsonTreeViewerProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className={`relative rounded-lg border border-slate-200 bg-slate-50/90 p-3 font-mono text-xs overflow-auto ${className}`}>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-sans text-[11px] font-bold text-slate-600 hover:text-[#0d1f33] hover:bg-slate-100 cursor-pointer"
        title="Copy JSON"
      >
        {copied ? <Check className="w-3 h-3 text-[#169374]" /> : <Copy className="w-3 h-3" />}
        {copied ? 'OK' : 'JSON'}
      </button>
      <div className="pr-14">
        <JsonNode value={data} depth={0} initialExpandDepth={initialExpandDepth} />
      </div>
    </div>
  );
}
