// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import { createPointerHoverThrottle } from './webglSupport';

describe('createPointerHoverThrottle', () => {
  it('coalesces high-frequency events and sub-threshold micro-movements', () => {
    const throttle = createPointerHoverThrottle(32, 4);

    // First sample is always accepted
    expect(throttle.shouldSample(100, 100, 1000)).toBe(true);
    // Too soon (< 32ms) even with large movement -> rejected
    expect(throttle.shouldSample(140, 140, 1015)).toBe(false);
    // Enough time (>= 32ms) but tiny movement (< 4px) -> rejected
    expect(throttle.shouldSample(101, 102, 1050)).toBe(false);
    // Enough time and enough movement -> accepted
    expect(throttle.shouldSample(110, 100, 1050)).toBe(true);

    throttle.reset();
    expect(throttle.shouldSample(110, 100, 1055)).toBe(true);
  });
});
