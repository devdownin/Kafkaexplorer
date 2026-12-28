// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import Header from './Header';
import { resetCatalog, setCatalog } from '../catalogStore';

/*
 * The pill is the one element whose job is to say what you are connected to, so what it renders
 * is worth pinning: it used to show `explorer.cluster-name`, shipped as "KRAFT 4.2" — a Kafka
 * version asserted by every deployment without ever asking the broker.
 */

const renderHeader = (props: Omit<Parameters<typeof Header>[0], 'theme' | 'onThemeToggle'>) =>
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <Header theme="dark" onThemeToggle={() => {}} {...props} /> }], { initialEntries: ['/'] })} />);

describe('Header connection pill', () => {
  it('exposes the selected theme and switches modes through an accessible control', () => {
    const onThemeToggle = vi.fn();
    render(<RouterProvider router={createMemoryRouter([{
      path: '/', element: <Header theme="light" onThemeToggle={onThemeToggle} isHealthy={null} clusterName="" />,
    }], { initialEntries: ['/'] })} />);
    const switchButton = screen.getByRole('switch', { name: 'Dark mode' });
    expect(switchButton).toHaveAttribute('aria-checked', 'false');
    expect(switchButton.closest('[title]')).toHaveAttribute('title', 'Switch to dark mode');
    switchButton.click();
    expect(onThemeToggle).toHaveBeenCalledOnce();
  });

  it('exposes dark mode as the checked state with an explicit light-mode hint', () => {
    render(<RouterProvider router={createMemoryRouter([{
      path: '/', element: <Header theme="dark" onThemeToggle={() => {}} isHealthy={null} clusterName="" />,
    }], { initialEntries: ['/'] })} />);
    const switchButton = screen.getByRole('switch', { name: 'Dark mode' });
    expect(switchButton).toHaveAttribute('aria-checked', 'true');
    expect(switchButton.closest('[title]')).toHaveAttribute('title', 'Switch to light mode');
  });

  it('shows the deployment name and the effective bootstrap address on hover', () => {
    renderHeader({ isHealthy: true, clusterName: 'Orders prod', bootstrapServers: 'kafka:29092' });
    expect(screen.getByText('Orders prod')).toBeInTheDocument();
    expect(screen.getByTitle('Connected — Orders prod · kafka:29092')).toBeInTheDocument();
  });

  it('claims no name before the first dashboard poll answers', () => {
    renderHeader({ isHealthy: true, clusterName: '' });
    expect(screen.getByText('Connecting…')).toBeInTheDocument();
    expect(screen.queryByText(/kraft|docker cluster/i)).toBeNull();
  });

  it('is neither green nor red before anything has been probed', () => {
    renderHeader({ isHealthy: null, clusterName: 'Orders prod', bootstrapServers: 'kafka:9092' });
    const pill = screen.getByTitle('Checking the connection…');
    expect(pill).toHaveTextContent('Connecting…');
    expect(pill.className).not.toMatch(/success|error/);
  });

  it('names the unreachable address when disconnected', () => {
    renderHeader({ isHealthy: false, clusterName: 'Orders prod', bootstrapServers: 'kafka:9092' });
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
    expect(screen.getByTitle('Disconnected — no answer from kafka:9092')).toBeInTheDocument();
  });

  it('does not duplicate Settings and Help links already pinned in the sidebar', () => {
    renderHeader({ isHealthy: true, clusterName: 'Orders prod', bootstrapServers: 'kafka:9092' });
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
  });

  it('opens the Argos suite switcher and highlights Argos Explorer as current', async () => {
    const user = userEvent.setup();
    renderHeader({ isHealthy: true, clusterName: 'Orders prod', bootstrapServers: 'kafka:9092' });
    await user.click(screen.getByRole('button', { name: 'Argos applications' }));
    expect(screen.getByRole('navigation', { name: 'Argos applications' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Argos Explorer/i })).toHaveAttribute('aria-current', 'page');
  });
});

describe('Header topic breadcrumb and quick switcher', () => {
  it('shows a Dashboard link and lets operators switch topics from the breadcrumb', async () => {
    const user = userEvent.setup();
    setCatalog(['demo.orders.5.shipped', 'demo.payments.captured', 'demo.customers'], []);
    try {
      const router = createMemoryRouter(
        [
          {
            path: '/topic/:name',
            element: <Header theme="dark" onThemeToggle={() => {}} isHealthy={true} clusterName="Prod" />,
          },
          { path: '/', element: <div>Dashboard home</div> },
        ],
        { initialEntries: ['/topic/demo.orders.5.shipped'] },
      );
      render(<RouterProvider router={router} />);

      expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/');
      const switcher = screen.getByRole('button', { name: 'Switch topic' });
      expect(switcher).toHaveTextContent('demo.orders.5.shipped');

      await user.click(switcher);
      const filter = screen.getByLabelText('Filter topics to switch');
      await user.type(filter, 'payments');

      const option = screen.getByRole('option', { name: 'demo.payments.captured' });
      expect(screen.queryByRole('option', { name: 'demo.customers' })).toBeNull();
      await user.click(option);

      expect(router.state.location.pathname).toBe('/topic/demo.payments.captured');
    } finally {
      resetCatalog();
    }
  });
});
