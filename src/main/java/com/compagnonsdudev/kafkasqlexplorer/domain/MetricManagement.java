// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain;

/**
 * What makes a metric <em>managed</em>: it was created by a reconciler from a design contract, and
 * the next reconciliation will overwrite a hand edit. Absent ({@code null} on the metric) for every
 * metric made in the editor, from a suggestion or through {@code POST /api/metrics}.
 *
 * <p>Owned by the server: a save from the editor keeps the stored value whatever it posts, the same
 * rule {@code lastValue} follows, so a page cannot make a managed metric unmanaged by omission.
 *
 * @param managedBy      who reconciles it (for example {@code kex-sentinel}), from the request
 * @param externalKey    the reconciler's own key, {@code component_id/nfr_id/environment}; the
 *                       metric id is derived from it, so replaying a command creates nothing
 * @param state          see {@link MetricState}
 * @param lastCommandId  the command that last changed it, echoed to the reconciler so it can tell
 *                       "my command was applied" from "someone else changed it"
 * @param stateChangedAt epoch milliseconds of the last state change, which is when a retention
 *                       of a {@code DEPRECATED} metric starts
 */
public record MetricManagement(String managedBy, String externalKey, MetricState state,
                               String lastCommandId, Long stateChangedAt) {

    public MetricManagement withState(MetricState next, String commandId, long now) {
        boolean changed = next != state;
        return new MetricManagement(managedBy, externalKey, next, commandId,
            changed || stateChangedAt == null ? now : stateChangedAt);
    }
}
