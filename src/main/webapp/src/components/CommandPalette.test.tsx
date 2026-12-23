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
        { path: '/topography', element: <div>Topography target</div> },
        { path: '/strata', element: <div>Strata target</div> },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    return { router, onClose };
  };

  it('finds Topography by its name, and by the one it used to have', async () => {
    const user = userEvent.setup();
    const { router, onClose } = renderPalette();
    const input = screen.getByRole('textbox');

    await user.type(input, '3d');
    expect(screen.getByRole('button', { name: /Topography\s*Page/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Strata 3D\s*Page/i })).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'flow studio');
    await user.click(screen.getByRole('button', { name: /Topography\s*Page/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/topography');
  });
});
