// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain;

/**
 * Where a metric created from a design contract stands (SUPERVISION-METRICS-SCOPE.md).
 *
 * <p>Five situations that must not look the same on a card or to a forecast. Before this, the only
 * lever was {@code DELETE}, which loses the history an audit may still ask for. {@code DEPRECATED}
 * and {@code NOT_APPLICABLE} come from the contract, through the reconciliation endpoint;
 * {@code UNAVAILABLE} and {@code SOURCE_LOST} are observations, this application's to set, and a
 * reconciler that sends them is refused.
 */
public enum MetricState {
    /** Computed on every cycle, like any metric. */
    ACTIVE,
    /** Removed from the design: no longer computed, its history kept and readable. */
    DEPRECATED,
    /** Temporarily not computed (an observation of this application). */
    UNAVAILABLE,
    /** Excluded for this environment by the contract: not computed. */
    NOT_APPLICABLE,
    /** Its source topic is gone (an observation of this application). */
    SOURCE_LOST;

    /** Whether the refresh loop computes a metric in this state. */
    public boolean computed() {
        return this == ACTIVE || this == UNAVAILABLE || this == SOURCE_LOST;
    }

    /** Whether a reconciler may ask for this state; the others are observations. */
    public boolean declarable() {
        return this == ACTIVE || this == DEPRECATED || this == NOT_APPLICABLE;
    }
}
