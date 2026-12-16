// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { splitForHighlight, type SearchHighlight } from './topicSearch';

export interface PayloadStats {
  bytes: number;
  maxDepth: number;
  keyCount: number;
  nodeCount: number;
  capped: boolean;
}

export interface JsonMatchResult {
  /** Exact node paths that matched the filter or search highlight. */
  matchPaths: Set<string>;
  /** All ancestor paths (including "" for root) leading to a matching node. */
  ancestorPaths: Set<string>;
  matchCount: number;
}

export interface SchemaTreeNode {
  name: string;
  fullPath: string;
  type: string | null;
  leafCount: number;
  children: SchemaTreeNode[];
}

const MAX_EMBEDDED_JSON_CHARS = 200_000;

/**
 * Bounded single-pass structural statistics for a parsed JSON value.
 * Caps traversal at `maxVisit` nodes so even huge payloads stay instant.
 */
export function computePayloadStats(
  value: unknown,
  rawByteLength: number,
  maxVisit = 50_000,
): PayloadStats {
  let maxDepth = 0;
  let keyCount = 0;
  let nodeCount = 0;
  let capped = false;

  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop()!;
    nodeCount++;
    if (nodeCount > maxVisit) {
      capped = true;
      break;
    }
    if (current.depth > maxDepth) maxDepth = current.depth;
    const { node, depth } = current;
    if (node === null || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push({ node: node[i], depth: depth + 1 });
      }
    } else {
      const entries = Object.entries(node as Record<string, unknown>);
      keyCount += entries.length;
      for (let i = entries.length - 1; i >= 0; i--) {
        stack.push({ node: entries[i][1], depth: depth + 1 });
      }
    }
  }

  return { bytes: rawByteLength, maxDepth, keyCount, nodeCount: Math.min(nodeCount, maxVisit), capped };
}

/** Cheap syntactic check before offering an inline "Parse JSON" toggle on string leaves. */
export function looksLikeEmbeddedJson(value: string): boolean {
  if (value.length < 2 || value.length > MAX_EMBEDDED_JSON_CHARS) return false;
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  return (trimmed.startsWith('{') && trimmed.endsWith('}'))
    || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

/** Parses a stringified JSON object or array; returns null for invalid JSON or bare primitives. */
export function parseEmbeddedJson(value: string): unknown | null {
  if (!looksLikeEmbeddedJson(value)) return null;
  try {
    const parsed: unknown = JSON.parse(value.trim());
    return parsed !== null && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Formats byte lengths concisely for the payload inspector header. */
export function formatPayloadBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Normalizes a bracketed JSON path (e.g. `orders[2].product.sku`) to dot-only schema notation
 * (`orders.product.sku`) for `SELECT` field selection and `highlightPath` matching.
 */
export function normalizeFieldPath(path: string): string {
  return path.replace(/\[\d+\]/g, '').replace(/^\./, '');
}

function textMatchesHighlight(text: string, highlight: SearchHighlight): boolean {
  if (highlight.kind === 'NONE') return false;
  return splitForHighlight(text, highlight).length > 1;
}

/**
 * Walks a parsed JSON structure (bounded to `maxVisit` nodes) to collect every node path that
 * matches either the intra-message `filterText` or the active search `highlight` / `highlightPath`,
 * along with all ancestor paths so the UI can auto-expand directly to deep matches.
 */
export function findMatchingJsonPaths(
  value: unknown,
  filterText: string,
  highlight: SearchHighlight,
  highlightPath?: string | null,
  maxVisit = 50_000,
): JsonMatchResult {
  const matchPaths = new Set<string>();
  const ancestorPaths = new Set<string>();
  const needle = filterText.trim().toLowerCase();
  const hasFilter = needle.length > 0;
  const hasHighlight = highlight.kind !== 'NONE';
  const hasPathTarget = Boolean(highlightPath);

  if (!hasFilter && !hasHighlight && !hasPathTarget) {
    return { matchPaths, ancestorPaths, matchCount: 0 };
  }

  let visited = 0;

  const mark = (path: string, ancestors: string[]) => {
    matchPaths.add(path);
    for (const anc of ancestors) ancestorPaths.add(anc);
  };

  const walk = (node: unknown, path: string, keyName: string | undefined, ancestors: string[]) => {
    if (++visited > maxVisit) return;

    const normalized = normalizeFieldPath(path);
    let matched = false;

    if (hasFilter) {
      if (keyName !== undefined && keyName.toLowerCase().includes(needle)) matched = true;
      else if (path && path.toLowerCase().includes(needle)) matched = true;
      else if (node === null && 'null'.includes(needle)) matched = true;
      else if (node !== null && typeof node !== 'object' && String(node).toLowerCase().includes(needle)) {
        matched = true;
      }
    } else if (hasPathTarget) {
      if (normalized === highlightPath || path === highlightPath) {
        matched = true;
      }
    } else if (hasHighlight) {
      if (node !== null && typeof node !== 'object' && textMatchesHighlight(String(node), highlight)) {
        matched = true;
      }
    }

    if (matched) mark(path, ancestors);

    if (node === null || typeof node !== 'object') return;

    const nextAncestors = [...ancestors, path];
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (visited > maxVisit) break;
        const childPath = path ? `${path}[${i}]` : `[${i}]`;
        walk(node[i], childPath, undefined, nextAncestors);
      }
    } else {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (visited > maxVisit) break;
        const childPath = path ? `${path}.${k}` : k;
        walk(v, childPath, k, nextAncestors);
      }
    }
  };

  walk(value, '', undefined, []);
  return { matchPaths, ancestorPaths, matchCount: matchPaths.size };
}

/**
 * Extracts a concise string representation at a dot/bracket path from an already-parsed JSON value.
 * Supports `$.` prefix, explicit indices (`items[0].sku`), and first-match array descent (`items.sku`).
 */
export function extractValueAtPath(parsed: unknown, path: string): string | null {
  const cleaned = path.trim().replace(/^\$\.?/, '');
  if (!cleaned) return null;
  const tokens: Array<string | number> = [];
  for (const part of cleaned.split('.')) {
    if (!part) continue;
    const re = /([^[\]]+)|\[(\d+|\*)\]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(part)) !== null) {
      if (m[1] !== undefined) tokens.push(m[1]);
      else if (m[2] !== undefined && m[2] !== '*') tokens.push(Number(m[2]));
    }
  }
  if (tokens.length === 0) return null;

  const resolve = (node: unknown, idx: number): unknown => {
    if (node === null || node === undefined) return undefined;
    if (idx >= tokens.length) return node;
    const token = tokens[idx];
    if (typeof token === 'number') {
      if (!Array.isArray(node) || token >= node.length) return undefined;
      return resolve(node[token], idx + 1);
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = resolve(item, idx);
        if (found !== undefined) return found;
      }
      return undefined;
    }
    if (typeof node === 'object') {
      return resolve((node as Record<string, unknown>)[token], idx + 1);
    }
    return undefined;
  };

  const found = resolve(parsed, 0);
  if (found === undefined || found === null) return null;
  if (typeof found === 'object') {
    if (Array.isArray(found)) return `[${found.length} items]`;
    return `{${Object.keys(found as Record<string, unknown>).length} keys}`;
  }
  const text = String(found);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/**
 * Groups flat dot-separated schema paths (`envelope.payload.order.id`) into a collapsible tree,
 * optionally filtered by case-insensitive substring on path or type.
 */
export function buildSchemaTree(schema: Record<string, string>, filter = ''): SchemaTreeNode[] {
  const needle = filter.trim().toLowerCase();
  const entries = Object.entries(schema).filter(([field, type]) =>
    !needle || field.toLowerCase().includes(needle) || type.toLowerCase().includes(needle),
  );

  interface MutableNode {
    name: string;
    fullPath: string;
    type: string | null;
    children: Map<string, MutableNode>;
  }

  const root = new Map<string, MutableNode>();

  for (const [field, type] of entries) {
    const segments = field.split('.');
    let currentMap = root;
    let accPath = '';
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      accPath = accPath ? `${accPath}.${seg}` : seg;
      let node = currentMap.get(seg);
      if (!node) {
        node = { name: seg, fullPath: accPath, type: null, children: new Map() };
        currentMap.set(seg, node);
      }
      if (i === segments.length - 1) {
        node.type = type;
      }
      currentMap = node.children;
    }
  }

  const finalize = (map: Map<string, MutableNode>): SchemaTreeNode[] => {
    const list: SchemaTreeNode[] = [];
    for (const m of map.values()) {
      const children = finalize(m.children);
      const leafCount = (m.type !== null ? 1 : 0) + children.reduce((sum, c) => sum + c.leafCount, 0);
      list.push({
        name: m.name,
        fullPath: m.fullPath,
        type: m.type,
        leafCount,
        children,
      });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  };

  return finalize(root);
}
