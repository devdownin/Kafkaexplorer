// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import axios from 'axios';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

// Mock WebGL2 unavailable in jsdom so FlowStudio cleanly exercises its 2D fallback path
vi.mock('../visualizers/webglSupport', async importOriginal => ({
  ...(await importOriginal<typeof import('../visualizers/webglSupport')>()),
  isWebGL2Available: () => false,
}));

describe('FlowStudio page', () => {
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

  it('switches between Aqueduct, Thermal Topography and Temporal Loom and exposes view-specific controls', async () => {
    const user = userEvent.setup();
    const { default: FlowStudio } = await import('./FlowStudio');
    const router = createMemoryRouter(
      [{ path: '/flow-studio', element: <FlowStudio /> }],
      { initialEntries: ['/flow-studio?mock=1'] },
    );

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('tab', { name: /Bioluminescent Aqueduct/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('2D Fallback')).toBeInTheDocument();

    // Switch to Thermal Topography -> exposes Sort and Scale controls
    await user.click(screen.getByRole('tab', { name: /Thermal Topography/i }));
    expect(screen.getByLabelText('Sort ridges by')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Scale: Log/i })).toBeInTheDocument();

    // Switch to Temporal Loom -> exposes Focus Rebalance control
    await user.click(screen.getByRole('tab', { name: /Temporal Loom/i }));
    expect(screen.getByRole('button', { name: /Focus Rebalance/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Temporal loom legend')).toBeInTheDocument();

    // Display settings popover & keyboard shortcuts help
    await user.click(screen.getByRole('button', { name: /Display/i }));
    expect(screen.getByRole('dialog', { name: /Display settings/i })).toBeInTheDocument();

    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: /Keyboard shortcuts/i })).toBeInTheDocument();

    await user.keyboard('1');
    expect(screen.getByRole('tab', { name: /Bioluminescent Aqueduct/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Aqueduct color legend')).toBeInTheDocument();

    // Collapsible legend & Space pause/resume toggle
    await user.click(screen.getByRole('button', { name: /Collapse legend/i }));
    expect(screen.getByRole('button', { name: 'Aqueduct color legend' })).toHaveAttribute('aria-expanded', 'false');

    // Space on a focused control activates it: the shortcut only applies away from controls.
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: /Resume/i })).toBeInTheDocument();
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: /^Pause$/i })).toBeInTheDocument();

    // Arrow keys move between the view tabs, which keep a single tab stop.
    screen.getByRole('tab', { name: /Bioluminescent Aqueduct/i }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: /Temporal Loom/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Temporal Loom/i })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /Bioluminescent Aqueduct/i })).toHaveAttribute('tabindex', '-1');

    screen.getByRole('tab', { name: /Thermal Topography/i }).focus();
    await user.keyboard(' ');
    expect(screen.getByRole('tab', { name: /Thermal Topography/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /^Pause$/i })).toBeInTheDocument();

    // Synchronous accessible table view toggle (T)
    await user.click(screen.getByRole('button', { name: /^Table$/i }));
    expect(screen.getByRole('region', { name: /Live telemetry table/i })).toBeInTheDocument();

    // Snapshot export popover (PNG + allowlisted JSON)
    await user.click(screen.getByRole('button', { name: /Export snapshot/i }));
    expect(screen.getByRole('dialog', { name: /Export snapshot/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export PNG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export JSON/i })).toBeInTheDocument();

    // Return link to Strata 3D
    expect(screen.getByRole('link', { name: /Open Strata 3D/i })).toHaveAttribute('href', '/strata');
  });
});
