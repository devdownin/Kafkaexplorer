// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import axios from 'axios';
import FlowStudioRedirect from '../components/FlowStudioRedirect';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

// Mock WebGL2 unavailable in jsdom so the page draws its 2D fallback
vi.mock('../visualizers/webglSupport', async importOriginal => ({
  ...(await importOriginal<typeof import('../visualizers/webglSupport')>()),
  isWebGL2Available: () => false,
}));

describe('Topography page', () => {
  beforeEach(() => {
    mockedAxios.get.mockImplementation(url => {
      if (String(url).includes('/topology')) {
        return Promise.resolve({
          data: {
            timestamp: 1000,
            activeBrokers: 3,
            totalPartitions: 2,
            simulated: true,
            topics: [{
              name: 'payment.transactions',
              dlqTopic: 'payment.transactions.dlq',
              cleanupPolicy: 'delete',
              retentionMs: 604_800_000,
              partitions: [
                { id: 0, leaderBrokerId: 1, replicaCount: 3, isrCount: 3 },
                { id: 1, leaderBrokerId: 2, replicaCount: 3, isrCount: 3 },
              ],
            }],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
  });

  async function open(url: string) {
    const { default: Topography } = await import('./Topography');
    const router = createMemoryRouter(
      [
        { path: '/topography', element: <Topography /> },
        { path: '/flow-studio', element: <FlowStudioRedirect /> },
      ],
      { initialEntries: [url] },
    );
    render(<RouterProvider router={router} />);
    return router;
  }

  it('offers one view, its display settings, and no tab to choose another', async () => {
    const user = userEvent.setup();
    await open('/topography?mock=1');

    expect(await screen.findByText('2D fallback')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sort ridges by')).toHaveValue('topic');

    await user.click(screen.getByRole('button', { name: /Display/i }));
    expect(screen.getByRole('dialog', { name: /Display settings/i })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Height scale'), 'log');
    expect(screen.getByRole('group', { name: 'Topography legend' })).toHaveTextContent('(log)');
    await user.selectOptions(screen.getByLabelText('Ridges drawn at most'), '12');
    await user.selectOptions(screen.getByLabelText('One ridge per'), 'partition');

    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: /Keyboard shortcuts/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Collapse legend/i }));
    expect(screen.getByRole('button', { name: 'Topography legend' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('pauses with Space, except on a control, which Space activates', async () => {
    const user = userEvent.setup();
    await open('/topography?mock=1');
    await screen.findByText('2D fallback');
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: /Resume/i })).toBeInTheDocument();
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: /^Pause$/i })).toBeInTheDocument();

    screen.getByRole('button', { name: /^Table$/i }).focus();
    await user.keyboard(' ');
    expect(screen.getByRole('region', { name: /Live telemetry table/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Pause$/i })).toBeInTheDocument();
  });

  it('exports what it shows and links to Strata 3D', async () => {
    const user = userEvent.setup();
    await open('/topography?mock=1');
    await user.click(await screen.findByRole('button', { name: /Export snapshot/i }));
    expect(screen.getByRole('button', { name: /Export PNG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export JSON/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Strata 3D/i })).toHaveAttribute('href', '/strata');
  });

  it('answers a link shared when the page was Flow Studio, with its topics', async () => {
    const router = await open('/flow-studio?view=loom&topics=orders.lifecycle&mock=1');
    await screen.findByText('2D fallback');
    expect(router.state.location.pathname).toBe('/topography');
    expect(router.state.location.search).toBe('?topics=orders.lifecycle&mock=1');
  });
});
