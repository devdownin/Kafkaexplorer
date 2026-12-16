// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useCallback, useMemo, useState } from 'react';
import { NO_HIGHLIGHT, splitForHighlight, type SearchHighlight } from './topicSearch';
import {
  computePayloadStats,
  findMatchingJsonPaths,
  formatPayloadBytes,
  looksLikeEmbeddedJson,
  normalizeFieldPath,
  parseEmbeddedJson,
} from './payloadInspectorLogic';

const DEFAULT_OPEN_DEPTH = 2;
const ARRAY_PAGE_SIZE = 20;
const OBJECT_KEY_PAGE_SIZE = 100;
const LONG_STRING_LIMIT = 300;

/**
 * Renders text with every search match highlighted. Odd indices are the matches.
 */
export const Highlighted: React.FC<{ text: string; highlight: SearchHighlight }> = ({
  text, highlight,
}) => {
  if (highlight.kind === 'NONE') return <>{text}</>;
  const parts = splitForHighlight(text, highlight);
  return (
    <>
      {parts.map((part, i) => (i % 2 === 1
        ? <mark key={i} className="bg-warning/40 text-on-surface rounded-sm">{part}</mark>
        : <React.Fragment key={i}>{part}</React.Fragment>
      ))}
    </>
  );
};

// ── Embedded string leaf (long-string truncation + Parse JSON toggle) ──────
const JsonStringLeaf: React.FC<{
  value: string;
  highlight: SearchHighlight;
  onCopy?: (text: string) => void;
}> = ({ value, highlight, onCopy }) => {
  const [expanded, setExpanded] = useState(false);
  const [parseEmbedded, setParseEmbedded] = useState(false);

  const isLong = value.length > LONG_STRING_LIMIT;
  const embeddedCandidate = looksLikeEmbeddedJson(value);
  const embeddedParsed = useMemo(
    () => (parseEmbedded ? parseEmbeddedJson(value) : null),
    [parseEmbedded, value],
  );

  if (parseEmbedded && embeddedParsed !== null) {
    return (
      <span className="inline-block align-top max-w-full">
        <button
          type="button"
          onClick={() => setParseEmbedded(false)}
          className="mr-1.5 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-sans font-medium hover:bg-primary/25 transition-colors"
        >
          Raw string
        </button>
        <div className="mt-1 pl-2.5 border-l-2 border-primary/40">
          <JsonTreeViewer
            value={embeddedParsed}
            rawByteLength={value.length}
            onCopy={onCopy}
            nested
          />
        </div>
      </span>
    );
  }

  const shown = isLong && !expanded ? `${value.slice(0, LONG_STRING_LIMIT)}…` : value;

  return (
    <span className="text-primary font-mono text-[11px] break-all">
      &quot;<Highlighted text={shown} highlight={highlight} />&quot;
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          className="ml-1.5 text-[10px] font-sans font-medium text-on-surface-variant hover:text-primary underline decoration-dotted"
        >
          {expanded ? 'Show less' : `Show more (${value.length.toLocaleString()} chars)`}
        </button>
      )}
      {embeddedCandidate && (
        <button
          type="button"
          onClick={() => setParseEmbedded(true)}
          className="ml-1.5 px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-sans font-medium hover:bg-primary/20 transition-colors"
        >
          Parse JSON
        </button>
      )}
    </span>
  );
};

// ── Collapsible JSON tree node ─────────────────────────────────────────────
interface JsonTreeNodeProps {
  value: unknown;
  depth: number;
  path: string;
  keyName?: string;
  indexLabel?: number;
  trailingComma?: boolean;
  defaultOpenDepth: number;
  overrides: Record<string, boolean>;
  onToggleNode: (path: string, nextOpen: boolean) => void;
  onFieldClick?: (field: string) => void;
  selectedFieldsSet?: ReadonlySet<string>;
  highlight: SearchHighlight;
  highlightPath?: string | null;
  filterActive: boolean;
  matchPaths: ReadonlySet<string>;
  ancestorPaths: ReadonlySet<string>;
  onHoverPath: (path: string) => void;
  onCopy?: (text: string) => void;
}

const JsonTreeNode: React.FC<JsonTreeNodeProps> = React.memo(({
  value,
  depth,
  path,
  keyName,
  indexLabel,
  trailingComma,
  defaultOpenDepth,
  overrides,
  onToggleNode,
  onFieldClick,
  selectedFieldsSet,
  highlight,
  highlightPath,
  filterActive,
  matchPaths,
  ancestorPaths,
  onHoverPath,
  onCopy,
}) => {
  const [visibleLimit, setVisibleLimit] = useState<number>(
    Array.isArray(value) ? ARRAY_PAGE_SIZE : OBJECT_KEY_PAGE_SIZE,
  );

  const normalizedPath = path ? normalizeFieldPath(path) : '';
  const isSelected = normalizedPath !== '' && Boolean(selectedFieldsSet?.has(normalizedPath));
  const targeted = Boolean(highlightPath) && (normalizedPath === highlightPath || path === highlightPath);
  const matchedHere = matchPaths.has(path);
  const leafHighlight = highlightPath ? (targeted ? highlight : NO_HIGHLIGHT) : highlight;

  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object' && !isArray;
  const isContainer = isArray || isObject;

  // Prune non-matching branches when an intra-message filter is active.
  if (filterActive && !matchedHere && !ancestorPaths.has(path)) {
    return null;
  }

  const autoOpen = ancestorPaths.has(path) || depth < defaultOpenDepth;
  const isOpen = path in overrides ? overrides[path] : autoOpen;

  const keyEl = keyName !== undefined ? (
    onFieldClick && normalizedPath ? (
      <button
        type="button"
        onClick={() => onFieldClick(normalizedPath)}
        title={isSelected ? `Remove ${normalizedPath} from SELECT` : `Add ${normalizedPath} to SELECT`}
        className={`font-mono text-[11px] font-semibold transition-colors rounded px-0.5 -mx-0.5 ${
          isSelected
            ? 'text-primary bg-primary/20 line-through'
            : 'text-warning hover:text-primary hover:bg-primary/10 cursor-pointer'
        } ${targeted || (filterActive && matchedHere) ? 'ring-1 ring-warning/60' : ''}`}
      >
        &quot;{keyName}&quot;
      </button>
    ) : (
      <span className={`text-warning font-mono text-[11px] ${targeted || (filterActive && matchedHere) ? 'ring-1 ring-warning/60 rounded' : ''}`}>
        &quot;{keyName}&quot;
      </span>
    )
  ) : indexLabel !== undefined ? (
    <span className="text-outline font-mono text-[10px] mr-1 select-none">[{indexLabel}]</span>
  ) : null;

  const copyActions = path && onCopy ? (
    <span className="inline-flex items-center gap-1 ml-2 opacity-0 group-hover/node:opacity-100 focus-within:opacity-100 transition-opacity">
      <button
        type="button"
        onClick={() => onCopy(path)}
        title={`Copy path: ${path}`}
        aria-label={`Copy path ${path}`}
        className="text-[10px] font-sans text-on-surface-variant hover:text-primary px-1 rounded bg-surface-container-high/80"
      >
        path
      </button>
      <button
        type="button"
        onClick={() => onCopy(typeof value === 'string' ? value : JSON.stringify(value, null, 2))}
        title="Copy value"
        aria-label={`Copy value at ${path}`}
        className="text-[10px] font-sans text-on-surface-variant hover:text-primary px-1 rounded bg-surface-container-high/80"
      >
        val
      </button>
    </span>
  ) : null;

  const comma = trailingComma ? <span className="text-on-surface-variant">,</span> : null;

  if (!isContainer) {
    let renderedLeaf: React.ReactNode;
    if (value === null) {
      renderedLeaf = <span className="text-on-surface-variant font-mono text-[11px]">null</span>;
    } else if (typeof value === 'boolean') {
      renderedLeaf = <span className="text-secondary font-mono text-[11px]">{String(value)}</span>;
    } else if (typeof value === 'number') {
      renderedLeaf = (
        <span className="text-success font-mono text-[11px]">
          <Highlighted text={String(value)} highlight={leafHighlight} />
        </span>
      );
    } else if (typeof value === 'string') {
      renderedLeaf = <JsonStringLeaf value={value} highlight={leafHighlight} onCopy={onCopy} />;
    } else {
      renderedLeaf = <span className="text-on-surface-variant font-mono text-[11px]">{String(value)}</span>;
    }

    return (
      <div
        className={`group/node font-mono text-[11px] leading-relaxed flex items-baseline flex-wrap ${
          targeted ? 'bg-warning/10 rounded px-1 -mx-1' : ''
        }`}
        onMouseEnter={() => { if (path) onHoverPath(path); }}
      >
        {keyEl && <>{keyEl}{keyName !== undefined && <span className="text-on-surface-variant mr-1">:</span>}</>}
        {renderedLeaf}
        {comma}
        {copyActions}
      </div>
    );
  }

  if (isArray) {
    const len = value.length;
    if (len === 0) {
      return (
        <div
          className="group/node font-mono text-[11px] leading-relaxed"
          onMouseEnter={() => { if (path) onHoverPath(path); }}
        >
          {keyEl && <>{keyEl}{keyName !== undefined && <span className="text-on-surface-variant mr-1">:</span>}</>}
          <span className="text-on-surface-variant">[]</span>
          {comma}
          {copyActions}
        </div>
      );
    }

    const shownItems = filterActive
      ? value.map((item, idx) => ({ item, idx }))
      : value.slice(0, visibleLimit).map((item, idx) => ({ item, idx }));
    const remaining = filterActive ? 0 : Math.max(0, len - visibleLimit);

    return (
      <div className="font-mono text-[11px] leading-relaxed">
        <div
          className="group/node flex items-center flex-wrap"
          onMouseEnter={() => { if (path) onHoverPath(path); }}
        >
          <button
            type="button"
            onClick={() => onToggleNode(path, !isOpen)}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${path || 'root array'}`}
            className="inline-flex items-center justify-center w-4 h-4 -ml-0.5 mr-0.5 rounded hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface shrink-0"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[13px]">
              {isOpen ? 'expand_more' : 'chevron_right'}
            </span>
          </button>
          {keyEl && <>{keyEl}{keyName !== undefined && <span className="text-on-surface-variant mr-1">:</span>}</>}
          <span className="text-on-surface-variant">{isOpen ? '[' : `[ ${len} item${len === 1 ? '' : 's'} ]`}</span>
          {!isOpen && comma}
          {isOpen && <span className="ml-1.5 text-[10px] text-outline font-sans">{len} item{len === 1 ? '' : 's'}</span>}
          {copyActions}
        </div>
        {isOpen && (
          <>
            <div className="pl-3.5 ml-1.5 border-l border-outline-variant/30 space-y-0.5">
              {shownItems.map(({ item, idx }, pos) => {
                const childPath = path ? `${path}[${idx}]` : `[${idx}]`;
                return (
                  <JsonTreeNode
                    key={childPath}
                    value={item}
                    depth={depth + 1}
                    path={childPath}
                    indexLabel={idx}
                    trailingComma={pos < shownItems.length - 1 || remaining > 0}
                    defaultOpenDepth={defaultOpenDepth}
                    overrides={overrides}
                    onToggleNode={onToggleNode}
                    onFieldClick={onFieldClick}
                    selectedFieldsSet={selectedFieldsSet}
                    highlight={highlight}
                    highlightPath={highlightPath}
                    filterActive={filterActive}
                    matchPaths={matchPaths}
                    ancestorPaths={ancestorPaths}
                    onHoverPath={onHoverPath}
                    onCopy={onCopy}
                  />
                );
              })}
              {remaining > 0 && (
                <div className="flex items-center gap-2 py-0.5 font-sans text-[11px]">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(l => l + ARRAY_PAGE_SIZE)}
                    className="text-primary hover:underline font-medium"
                  >
                    Show {Math.min(ARRAY_PAGE_SIZE, remaining)} more
                  </button>
                  <span className="text-outline">·</span>
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(len)}
                    className="text-on-surface-variant hover:text-primary hover:underline"
                  >
                    Show all ({len} items)
                  </button>
                </div>
              )}
            </div>
            <div className="text-on-surface-variant">]{comma}</div>
          </>
        )}
      </div>
    );
  }

  // Object container
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return (
      <div
        className="group/node font-mono text-[11px] leading-relaxed"
        onMouseEnter={() => { if (path) onHoverPath(path); }}
      >
        {keyEl && <>{keyEl}{keyName !== undefined && <span className="text-on-surface-variant mr-1">:</span>}</>}
        <span className="text-on-surface-variant">{'{}'}</span>
        {comma}
        {copyActions}
      </div>
    );
  }

  const shownEntries = filterActive ? entries : entries.slice(0, visibleLimit);
  const remainingKeys = filterActive ? 0 : Math.max(0, entries.length - visibleLimit);

  return (
    <div className="font-mono text-[11px] leading-relaxed">
      <div
        className="group/node flex items-center flex-wrap"
        onMouseEnter={() => { if (path) onHoverPath(path); }}
      >
        <button
          type="button"
          onClick={() => onToggleNode(path, !isOpen)}
          aria-expanded={isOpen}
          aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${path || 'root object'}`}
          className="inline-flex items-center justify-center w-4 h-4 -ml-0.5 mr-0.5 rounded hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface shrink-0"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[13px]">
            {isOpen ? 'expand_more' : 'chevron_right'}
          </span>
        </button>
        {keyEl && <>{keyEl}{keyName !== undefined && <span className="text-on-surface-variant mr-1">:</span>}</>}
        <span className="text-on-surface-variant">
          {isOpen ? '{' : `{ ${entries.length} key${entries.length === 1 ? '' : 's'} }`}
        </span>
        {!isOpen && comma}
        {isOpen && entries.length > 3 && (
          <span className="ml-1.5 text-[10px] text-outline font-sans">{entries.length} keys</span>
        )}
        {copyActions}
      </div>
      {isOpen && (
        <>
          <div className="pl-3.5 ml-1.5 border-l border-outline-variant/30 space-y-0.5">
            {shownEntries.map(([k, v], i) => {
              const childPath = path ? `${path}.${k}` : k;
              return (
                <JsonTreeNode
                  key={childPath}
                  value={v}
                  depth={depth + 1}
                  path={childPath}
                  keyName={k}
                  trailingComma={i < shownEntries.length - 1 || remainingKeys > 0}
                  defaultOpenDepth={defaultOpenDepth}
                  overrides={overrides}
                  onToggleNode={onToggleNode}
                  onFieldClick={onFieldClick}
                  selectedFieldsSet={selectedFieldsSet}
                  highlight={highlight}
                  highlightPath={highlightPath}
                  filterActive={filterActive}
                  matchPaths={matchPaths}
                  ancestorPaths={ancestorPaths}
                  onHoverPath={onHoverPath}
                  onCopy={onCopy}
                />
              );
            })}
            {remainingKeys > 0 && (
              <div className="flex items-center gap-2 py-0.5 font-sans text-[11px]">
                <button
                  type="button"
                  onClick={() => setVisibleLimit(l => l + OBJECT_KEY_PAGE_SIZE)}
                  className="text-primary hover:underline font-medium"
                >
                  Show {Math.min(OBJECT_KEY_PAGE_SIZE, remainingKeys)} more keys
                </button>
                <span className="text-outline">·</span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(entries.length)}
                  className="text-on-surface-variant hover:text-primary hover:underline"
                >
                  Show all ({entries.length} keys)
                </button>
              </div>
            )}
          </div>
          <div className="text-on-surface-variant">{'}'}{comma}</div>
        </>
      )}
    </div>
  );
});
JsonTreeNode.displayName = 'JsonTreeNode';

export interface JsonTreeViewerProps {
  value: unknown;
  rawByteLength?: number;
  onFieldClick?: (field: string) => void;
  selectedFieldsSet?: ReadonlySet<string>;
  highlight?: SearchHighlight;
  highlightPath?: string | null;
  onCopy?: (text: string) => void;
  /** Suppresses the outer toolbar when rendered inside a parsed embedded JSON leaf. */
  nested?: boolean;
}

export const JsonTreeViewer: React.FC<JsonTreeViewerProps> = ({
  value,
  rawByteLength = 0,
  onFieldClick,
  selectedFieldsSet,
  highlight = NO_HIGHLIGHT,
  highlightPath,
  onCopy,
  nested = false,
}) => {
  const [defaultOpenDepth, setDefaultOpenDepth] = useState(DEFAULT_OPEN_DEPTH);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [nodeFilter, setNodeFilter] = useState('');
  const [hoveredPath, setHoveredPath] = useState('');

  const stats = useMemo(
    () => computePayloadStats(value, rawByteLength),
    [value, rawByteLength],
  );

  const matchResult = useMemo(
    () => findMatchingJsonPaths(value, nodeFilter, highlight, highlightPath),
    [value, nodeFilter, highlight, highlightPath],
  );

  const filterActive = nodeFilter.trim().length > 0;

  const handleToggleNode = useCallback((path: string, nextOpen: boolean) => {
    setOverrides(prev => ({ ...prev, [path]: nextOpen }));
  }, []);

  const expandAll = () => {
    setDefaultOpenDepth(Number.MAX_SAFE_INTEGER);
    setOverrides({});
  };

  const resetDepth = () => {
    setDefaultOpenDepth(DEFAULT_OPEN_DEPTH);
    setOverrides({});
  };

  const collapseAll = () => {
    setDefaultOpenDepth(1);
    setOverrides({});
  };

  const showToolbar = !nested && (stats.maxDepth >= 2 || stats.nodeCount > 8);

  return (
    <div className="space-y-1.5">
      {showToolbar && (
        <div className="flex flex-wrap items-center gap-2 pb-1.5 border-b border-outline-variant/30 text-[11px]">
          <span className="font-mono text-[10px] text-on-surface-variant bg-surface-container-high/80 px-1.5 py-0.5 rounded">
            depth {stats.maxDepth} · {stats.keyCount} keys{stats.bytes > 0 ? ` · ${formatPayloadBytes(stats.bytes)}` : ''}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={expandAll}
              className="min-h-6 px-2 rounded text-[11px] text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors"
            >
              Expand all
            </button>
            <button
              type="button"
              onClick={resetDepth}
              className="min-h-6 px-2 rounded text-[11px] text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors"
            >
              Depth 2
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="min-h-6 px-2 rounded text-[11px] text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors"
            >
              Collapse
            </button>
          </div>
          <div className="relative flex-1 min-w-[10rem] max-w-xs">
            <input
              type="text"
              value={nodeFilter}
              onChange={e => setNodeFilter(e.target.value)}
              placeholder="Filter keys or values…"
              aria-label="Filter fields in this record"
              className="w-full h-6 pl-2 pr-6 rounded bg-surface-container-high/70 border border-outline-variant/60 text-[11px] text-on-surface placeholder:text-outline focus:outline-hidden focus:border-primary/60"
            />
            {filterActive && (
              <button
                type="button"
                onClick={() => setNodeFilter('')}
                aria-label="Clear record filter"
                className="absolute right-1 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[13px]">close</span>
              </button>
            )}
          </div>
          {filterActive && (
            <span className="font-mono text-[10px] text-primary">
              {matchResult.matchCount} match{matchResult.matchCount === 1 ? '' : 'es'}
            </span>
          )}
          {hoveredPath && (
            <span className="ml-auto inline-flex items-center gap-1 max-w-xs font-mono text-[10px] text-on-surface-variant truncate">
              <span className="truncate" title={hoveredPath}>{hoveredPath}</span>
              {onCopy && (
                <button
                  type="button"
                  onClick={() => onCopy(hoveredPath)}
                  aria-label="Copy hovered path"
                  title="Copy path"
                  className="text-primary hover:underline shrink-0"
                >
                  copy
                </button>
              )}
            </span>
          )}
        </div>
      )}

      {filterActive && matchResult.matchCount === 0 ? (
        <p className="text-[11px] text-on-surface-variant py-1">
          No field or value matches &ldquo;{nodeFilter}&rdquo; in this record.
        </p>
      ) : (
        <JsonTreeNode
          value={value}
          depth={0}
          path=""
          defaultOpenDepth={defaultOpenDepth}
          overrides={overrides}
          onToggleNode={handleToggleNode}
          onFieldClick={onFieldClick}
          selectedFieldsSet={selectedFieldsSet}
          highlight={highlight}
          highlightPath={highlightPath}
          filterActive={filterActive}
          matchPaths={matchResult.matchPaths}
          ancestorPaths={matchResult.ancestorPaths}
          onHoverPath={setHoveredPath}
          onCopy={onCopy}
        />
      )}
    </div>
  );
};

// ── Collapsible XML viewer (constant relative indent + attributes) ─────────
function xmlSubtreeMatches(el: Element, needle: string, parentPath: string, highlightPath?: string | null): boolean {
  const path = parentPath ? `${parentPath}.${el.tagName}` : el.tagName;
  if (needle) {
    if (el.tagName.toLowerCase().includes(needle)) return true;
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().includes(needle) || attr.value.toLowerCase().includes(needle)) return true;
    }
    const childEls = Array.from(el.childNodes).filter(n => n.nodeType === Node.ELEMENT_NODE) as Element[];
    if (childEls.length === 0 && (el.textContent ?? '').toLowerCase().includes(needle)) return true;
    return childEls.some(child => xmlSubtreeMatches(child, needle, path, highlightPath));
  }
  if (highlightPath) {
    if (path === highlightPath) return true;
    const childEls = Array.from(el.childNodes).filter(n => n.nodeType === Node.ELEMENT_NODE) as Element[];
    return childEls.some(child => xmlSubtreeMatches(child, '', path, highlightPath));
  }
  return true;
}

export interface XmlTreeViewerProps {
  xml: string;
  onFieldClick?: (field: string) => void;
  selectedFieldsSet?: ReadonlySet<string>;
  highlight?: SearchHighlight;
  highlightPath?: string | null;
}

export const XmlTreeViewer: React.FC<XmlTreeViewerProps> = ({
  xml,
  onFieldClick,
  selectedFieldsSet,
  highlight = NO_HIGHLIGHT,
  highlightPath,
}) => {
  const [defaultOpenDepth, setDefaultOpenDepth] = useState(DEFAULT_OPEN_DEPTH);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [nodeFilter, setNodeFilter] = useState('');

  const doc = useMemo(() => {
    try {
      const parser = new DOMParser();
      const parsed = parser.parseFromString(xml, 'text/xml');
      if (parsed.querySelector('parsererror')) return null;
      return parsed;
    } catch {
      return null;
    }
  }, [xml]);

  if (!doc) {
    return (
      <span className="font-mono text-[11px] text-on-surface whitespace-pre-wrap break-all leading-relaxed">
        <Highlighted text={xml} highlight={highlight} />
      </span>
    );
  }

  const needle = nodeFilter.trim().toLowerCase();
  const filterActive = needle.length > 0;

  const renderElement = (el: Element, parentPath: string, depth: number, siblingIndex: number): React.ReactNode => {
    const tag = el.tagName;
    const path = parentPath ? `${parentPath}.${tag}` : tag;
    const nodeKey = `${path}[${siblingIndex}]`;
    const childEls = Array.from(el.childNodes).filter(n => n.nodeType === Node.ELEMENT_NODE) as Element[];
    const isLeaf = childEls.length === 0;
    const isSelected = Boolean(selectedFieldsSet?.has(path));
    const targeted = Boolean(highlightPath) && path === highlightPath;
    const leafHighlight = highlightPath ? (targeted ? highlight : NO_HIGHLIGHT) : highlight;

    if (filterActive && !xmlSubtreeMatches(el, needle, parentPath, highlightPath)) {
      return null;
    }

    const attrs = Array.from(el.attributes);
    const attrEls = attrs.map(attr => (
      <span key={attr.name} className="ml-1">
        <span className="text-warning">{attr.name}</span>
        <span className="text-on-surface-variant">=</span>
        <span className="text-primary">&quot;{attr.value}&quot;</span>
      </span>
    ));

    const tagBtn = onFieldClick ? (
      <button
        type="button"
        onClick={() => onFieldClick(path)}
        title={isSelected ? 'Remove from SELECT' : 'Add to SELECT'}
        className={`transition-colors rounded px-0.5 -mx-0.5 ${
          isSelected
            ? 'text-primary bg-primary/20 line-through'
            : 'text-success hover:text-primary hover:bg-primary/10 cursor-pointer'
        } ${targeted ? 'ring-1 ring-warning/60' : ''}`}
      >
        {tag}
      </button>
    ) : <span className="text-success">{tag}</span>;

    if (isLeaf) {
      return (
        <div key={nodeKey} className="font-mono text-[11px] leading-relaxed">
          <span className="text-on-surface-variant">{'<'}</span>
          {tagBtn}
          {attrEls}
          <span className="text-on-surface-variant">{'>'}</span>
          <span className="text-on-surface">
            <Highlighted text={el.textContent?.trim() ?? ''} highlight={leafHighlight} />
          </span>
          <span className="text-on-surface-variant">{`</${tag}>`}</span>
        </div>
      );
    }

    const forceOpen = filterActive || (Boolean(highlightPath) && xmlSubtreeMatches(el, '', parentPath, highlightPath));
    const isOpen = nodeKey in overrides ? overrides[nodeKey] : (forceOpen || depth < defaultOpenDepth);

    return (
      <div key={nodeKey} className="font-mono text-[11px] leading-relaxed">
        <div className="flex items-center flex-wrap">
          <button
            type="button"
            onClick={() => setOverrides(prev => ({ ...prev, [nodeKey]: !isOpen }))}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${tag}`}
            className="inline-flex items-center justify-center w-4 h-4 -ml-0.5 mr-0.5 rounded hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface shrink-0"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[13px]">
              {isOpen ? 'expand_more' : 'chevron_right'}
            </span>
          </button>
          <span className="text-on-surface-variant">{'<'}</span>
          {tagBtn}
          {attrEls}
          <span className="text-on-surface-variant">{'>'}</span>
          {!isOpen && (
            <span className="ml-1 text-[10px] text-outline font-sans">
              … ({childEls.length} child{childEls.length === 1 ? '' : 'ren'}) {`</${tag}>`}
            </span>
          )}
        </div>
        {isOpen && (
          <>
            <div className="pl-3.5 ml-1.5 border-l border-outline-variant/30 space-y-0.5">
              {childEls.map((child, i) => renderElement(child, path, depth + 1, i))}
            </div>
            <div className="text-on-surface-variant">{`</${tag}>`}</div>
          </>
        )}
      </div>
    );
  };

  const root = doc.documentElement;
  const rootChildren = Array.from(root.childNodes).filter(n => n.nodeType === Node.ELEMENT_NODE) as Element[];
  const rootAttrs = Array.from(root.attributes);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 pb-1.5 border-b border-outline-variant/30 text-[11px]">
        <button
          type="button"
          onClick={() => { setDefaultOpenDepth(Number.MAX_SAFE_INTEGER); setOverrides({}); }}
          className="min-h-6 px-2 rounded text-[11px] text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors"
        >
          Expand all
        </button>
        <button
          type="button"
          onClick={() => { setDefaultOpenDepth(DEFAULT_OPEN_DEPTH); setOverrides({}); }}
          className="min-h-6 px-2 rounded text-[11px] text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors"
        >
          Depth 2
        </button>
        <input
          type="text"
          value={nodeFilter}
          onChange={e => setNodeFilter(e.target.value)}
          placeholder="Filter XML tags or values…"
          aria-label="Filter fields in this record"
          className="flex-1 min-w-[10rem] max-w-xs h-6 px-2 rounded bg-surface-container-high/70 border border-outline-variant/60 text-[11px] text-on-surface placeholder:text-outline focus:outline-hidden focus:border-primary/60"
        />
      </div>

      <div className="font-mono text-[11px] leading-relaxed">
        <div>
          <span className="text-on-surface-variant">{'<'}</span>
          <span className="text-success/80">{root.tagName}</span>
          {rootAttrs.map(attr => (
            <span key={attr.name} className="ml-1">
              <span className="text-warning">{attr.name}</span>
              <span className="text-on-surface-variant">=</span>
              <span className="text-primary">&quot;{attr.value}&quot;</span>
            </span>
          ))}
          <span className="text-on-surface-variant">{'>'}</span>
        </div>
        <div className="pl-3.5 ml-1.5 border-l border-outline-variant/30 space-y-0.5">
          {rootChildren.map((child, i) => renderElement(child, '', 0, i))}
        </div>
        <div className="text-on-surface-variant">{`</${root.tagName}>`}</div>
      </div>
    </div>
  );
};
