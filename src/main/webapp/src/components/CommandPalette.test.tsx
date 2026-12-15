// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import CommandPalette from './CommandPalette';

describe('CommandPalette — 3D visualization shortcuts', () => {
  const renderPalette = (onClose = vi.fn()) => {
    const router = createMemoryRouter(
      [
        { path: '/', element: <CommandPalette onClose={onClose} topics={[]} tables={[]} /> },
        { path: '/flow-studio', element: <div>Flow Studio target</div> },
        { path: '/strata', element: <div>Strata target</div> },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    return { router, onClose };
  };

  it('matches Flow Studio views and Strata 3D by keywords and navigates directly to the chosen view', async () => {
    const user = userEvent.setup();
    const { router, onClose } = renderPalette();
    const input = screen.getByRole('textbox');

    await user.type(input, '3d');
    expect(screen.getByRole('button', { name: /Flow Studio\s*Page/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Strata 3D\s*Page/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bioluminescent Aqueduct/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Thermal Topography/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Temporal Loom/i })).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'aqueduct');
    expect(screen.getByText('Bioluminescent Aqueduct')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'loom');
    expect(screen.getByText('Temporal Loom')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'topography');
    await user.click(screen.getByText('Thermal Topography'));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/flow-studio');
    expect(router.state.location.search).toBe('?view=topography');
  });
});
