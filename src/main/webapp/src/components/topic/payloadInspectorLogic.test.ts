// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import {
  buildSchemaTree,
  computePayloadStats,
  extractValueAtPath,
  findMatchingJsonPaths,
  formatPayloadBytes,
  looksLikeEmbeddedJson,
  normalizeFieldPath,
  parseEmbeddedJson,
} from './payloadInspectorLogic';
import { NO_HIGHLIGHT } from './topicSearch';

describe('payloadInspectorLogic', () => {
  it('computes depth, key count and node count on deeply nested structures', () => {
    const deep = { a: { b: { c: { d: { e: { f: [1, { g: 'ok' }] } } } } } };
    const stats = computePayloadStats(deep, 1024);
    expect(stats.maxDepth).toBe(8);
    expect(stats.keyCount).toBe(7);
    expect(stats.capped).toBe(false);
    expect(formatPayloadBytes(stats.bytes)).toBe('1.0 KB');
  });

  it('detects and parses embedded JSON strings while ignoring plain text', () => {
    expect(looksLikeEmbeddedJson('hello world')).toBe(false);
    expect(looksLikeEmbeddedJson('{"order":{"id":42}}')).toBe(true);
    expect(parseEmbeddedJson('{"order":{"id":42}}')).toEqual({ order: { id: 42 } });
    expect(parseEmbeddedJson('[1, 2, 3]')).toEqual([1, 2, 3]);
    expect(parseEmbeddedJson('{not-json}')).toBeNull();
  });

  it('finds matching paths and all ancestors for deep intra-message filtering and highlightPath', () => {
    const payload = {
      envelope: { meta: { version: 1 } },
      orders: [
        { id: 'A', item: { sku: 'SKU-1' } },
        { id: 'B', item: { sku: 'SKU-999' } },
      ],
    };

    const byFilter = findMatchingJsonPaths(payload, 'sku-999', NO_HIGHLIGHT);
    expect(byFilter.matchPaths.has('orders[1].item.sku')).toBe(true);
    expect(byFilter.ancestorPaths.has('')).toBe(true);
    expect(byFilter.ancestorPaths.has('orders')).toBe(true);
    expect(byFilter.ancestorPaths.has('orders[1]')).toBe(true);
    expect(byFilter.ancestorPaths.has('orders[1].item')).toBe(true);
    expect(byFilter.ancestorPaths.has('envelope')).toBe(false);

    const byPath = findMatchingJsonPaths(payload, '', NO_HIGHLIGHT, 'orders.item.sku');
    expect(byPath.matchPaths.has('orders[0].item.sku')).toBe(true);
    expect(byPath.matchPaths.has('orders[1].item.sku')).toBe(true);
    expect(normalizeFieldPath('orders[1].item.sku')).toBe('orders.item.sku');
  });

  it('extracts values at nested dot, bracketed array and implicit array paths', () => {
    const payload = {
      customer: { address: { city: 'Paris' } },
      items: [{ sku: 'A-1' }, { sku: 'B-2' }],
    };
    expect(extractValueAtPath(payload, 'customer.address.city')).toBe('Paris');
    expect(extractValueAtPath(payload, '$.items[1].sku')).toBe('B-2');
    expect(extractValueAtPath(payload, 'items.sku')).toBe('A-1');
    expect(extractValueAtPath(payload, 'missing.path')).toBeNull();
  });

  it('builds a hierarchical schema tree and filters by field or type', () => {
    const schema = {
      'envelope.id': 'STRING',
      'envelope.meta.region': 'STRING',
      'order.amount': 'DOUBLE',
      'order.customer.name': 'STRING',
    };
    const tree = buildSchemaTree(schema);
    expect(tree.map(n => n.name)).toEqual(['envelope', 'order']);
    expect(tree[0].leafCount).toBe(2);
    expect(tree[1].children.map(c => c.name)).toEqual(['amount', 'customer']);

    const filtered = buildSchemaTree(schema, 'double');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe('order');
    expect(filtered[0].children).toHaveLength(1);
    expect(filtered[0].children[0].fullPath).toBe('order.amount');
  });
});
