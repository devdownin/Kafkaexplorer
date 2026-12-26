// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import McpGuide from './McpGuide';

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="guide-url">{location.search}</output>;
};

const renderGuide = (url = '/mcp/guide') => render(
  <MemoryRouter initialEntries={[url]}>
    <McpGuide />
    <LocationProbe />
  </MemoryRouter>,
);

describe('MCP practical guide', () => {
  it('explains the four primitives and labels the graph as a reference, not a live trace', () => {
    renderGuide();
    for (const title of ['Skill', 'Tool', 'Resource', 'Prompt']) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText('Reference, not live trace')).toBeInTheDocument();
    expect(screen.getByText(/not derived from a live run/)).toBeInTheDocument();
  });

  it('switches scenarios and exposes responsibilities, sources, and guardrails for the selected node', async () => {
    const user = userEvent.setup();
    renderGuide();
    await user.click(screen.getByRole('button', { name: 'Forecast analysis' }));
    expect(screen.getByRole('button', { name: 'Forecast analysis' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Step 6: kex_forecast_/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /Step 7: ForecastPilot/ }));
    expect(screen.getByText(/Argos Explorer returns history/)).toBeInTheDocument();
    expect(screen.getByText(/Horizons, model revisions/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: /Step 8: History ≠ future/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('distinguishes Argos Supervisor internal skills from Argos Explorer MCP resource distribution', async () => {
    const user = userEvent.setup();
    renderGuide();
    await user.click(screen.getByRole('button', { name: 'Skill discovery' }));
    expect(screen.getByText(/two distinct mechanisms/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Step 3: Argos Supervisor skills/ }));
    expect(screen.getByText(/PENDING Argos Supervisor skills are not injected/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Step 6: kex:\/\/skills/ }));
    expect(screen.getByText(/does not advertise the native skills\/list/)).toBeInTheDocument();
  });

  it('restores a shared scenario, step, and lens from URL parameters', async () => {
    const user = userEvent.setup();
    renderGuide('/mcp/guide?scenario=skill&step=evidence&focus=evidence');
    expect(screen.getByRole('button', { name: 'Skill discovery' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Step 8: Verified manifest/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Evidence' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Governance' }));
    expect(screen.getByRole('button', { name: /Step 4: Review & permissions/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('guide-url')).toHaveTextContent('focus=guard');
    expect(screen.getByTestId('guide-url')).toHaveTextContent('step=policy');
  });

  it('exposes all nine steps via the quick rail and separates return evidence from requests', async () => {
    const user = userEvent.setup();
    renderGuide('/mcp/guide?scenario=forecast&step=evidence&focus=evidence');
    const rail = screen.getByRole('group', { name: 'Quick step access' });
    const selectedRailStep = within(rail).getByRole('button', { name: /08.*History ≠ future/ });
    expect(selectedRailStep).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText(/Return and evidence/)).toBeInTheDocument();
    await user.click(within(rail).getByRole('button', { name: /04.*Tool controls/ }));
    expect(screen.getByTestId('guide-url')).toHaveTextContent('step=policy');
    expect(screen.getByText(/Request and invocation/)).toBeInTheDocument();
  });

  it('remains readable as a list on mobile and keyboard-navigable on the graph', async () => {
    const user = userEvent.setup();
    renderGuide();
    await user.click(screen.getByRole('button', { name: /Select point 7: Trace & Kafka/ }));
    expect(screen.getByRole('button', { name: /Step 7: Trace & Kafka/ })).toHaveAttribute('aria-pressed', 'true');

    const server = screen.getByRole('button', { name: /Step 6: kex_trace_key/ });
    server.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: /Step 7: Trace & Kafka/ })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('button', { name: /Step 1: Business question/ })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByLabelText('Current zoom')).toHaveTextContent('75%');
    await user.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(screen.getByLabelText('Current zoom')).toHaveTextContent('100%');
  });
});
