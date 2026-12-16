// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JsonTreeViewer, XmlTreeViewer } from './PayloadInspector';

describe('JsonTreeViewer', () => {
  it('collapses deeply nested nodes beyond depth 2 by default and expands on demand', async () => {
    const user = userEvent.setup();
    const deep = {
      level1: {
        level2: {
          level3: {
            secret: 'deep-value',
          },
        },
      },
    };

    render(<JsonTreeViewer value={deep} rawByteLength={120} />);
    expect(screen.getByText(/depth 4/i)).toBeInTheDocument();
    expect(screen.queryByText(/deep-value/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText(/deep-value/)).toBeInTheDocument();
  });

  it('paginates arrays beyond 20 items and propagates onFieldClick inside array items', async () => {
    const user = userEvent.setup();
    const onFieldClick = vi.fn();
    const payload = {
      items: Array.from({ length: 25 }, (_, i) => ({ sku: `SKU-${i}` })),
    };

    render(<JsonTreeViewer value={payload} onFieldClick={onFieldClick} />);
    expect(screen.getByText('[0]')).toBeInTheDocument();
    expect(screen.queryByText('[24]')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show all \(25 items\)/i }));
    expect(screen.getByText('[24]')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expand items[0]' }));
    expect(screen.getByText(/SKU-0/)).toBeInTheDocument();

    const skuButtons = screen.getAllByRole('button', { name: '"sku"' });
    await user.click(skuButtons[0]);
    expect(onFieldClick).toHaveBeenCalledWith('items.sku');
  });

  it('supports root JSON arrays interactively', () => {
    const payload = [{ id: 1 }, { id: 2 }];
    render(<JsonTreeViewer value={payload} />);
    expect(screen.getByText('[0]')).toBeInTheDocument();
    expect(screen.getByText('[1]')).toBeInTheDocument();
  });

  it('filters intra-message keys/values and reveals deep matching branches', async () => {
    const user = userEvent.setup();
    const payload = {
      unrelated: { alpha: 'one' },
      envelope: { payload: { target: { code: 'ERR-77' } } },
    };

    render(<JsonTreeViewer value={payload} />);
    await user.type(screen.getByLabelText('Filter fields in this record'), 'ERR-77');
    expect(screen.getByText(/ERR-77/)).toBeInTheDocument();
    expect(screen.queryByText(/alpha/)).not.toBeInTheDocument();
  });

  it('offers Parse JSON on embedded JSON string leaves and renders nested keys', async () => {
    const user = userEvent.setup();
    const payload = { body: '{"innerKey":"innerVal"}' };
    render(<JsonTreeViewer value={payload} />);

    await user.click(screen.getByRole('button', { name: 'Parse JSON' }));
    expect(screen.getByText('"innerKey"')).toBeInTheDocument();
    expect(screen.getByText(/innerVal/)).toBeInTheDocument();
  });
});

describe('XmlTreeViewer', () => {
  it('renders XML attributes and allows collapsing and expanding nested elements', async () => {
    const user = userEvent.setup();
    const xml = '<order id="42"><customer><address><city>Lyon</city></address></customer></order>';
    render(<XmlTreeViewer xml={xml} />);

    expect(screen.getByText('id')).toBeInTheDocument();
    expect(screen.getByText('"42"')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText('Lyon')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Collapse customer' }));
    expect(screen.queryByText('Lyon')).not.toBeInTheDocument();
  });
});
