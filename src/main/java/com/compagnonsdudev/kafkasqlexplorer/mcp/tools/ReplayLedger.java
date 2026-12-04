// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

/**
 * What a replay under an idempotency key has already published: the plan it was bound to and the
 * source offsets acknowledged. A second run with the same key republishes nothing already sent,
 * and one interrupted part-way resumes with the remainder.
 *
 * <p>In memory, or in files when a directory is given — which is what makes the key hold across
 * a restart. Only offsets and a digest are kept, never a payload.
 */
public interface ReplayLedger {

    record Entry(String planDigest, Set<Long> offsetsSent) {
        public Entry {
            offsetsSent = Set.copyOf(offsetsSent);
        }
    }

    Entry get(String key) throws IOException;

    void put(String key, Entry entry) throws IOException;

    static ReplayLedger inMemory() {
        Map<String, Entry> entries = java.util.Collections.synchronizedMap(new LinkedHashMap<String, ReplayLedger.Entry>(16, 0.75f, false) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, ReplayLedger.Entry> eldest) {
                return size() > 10_000;
            }
        });
        return new ReplayLedger() {
            @Override public Entry get(String key) { return entries.get(key); }
            @Override public void put(String key, Entry entry) { entries.put(key, entry); }
        };
    }

    static ReplayLedger shared(Path directory) {
        Path root = directory.toAbsolutePath().normalize();
        return new ReplayLedger() {
            @Override
            public synchronized Entry get(String key) throws IOException {
                Path file = root.resolve(hash(key) + ".replay");
                if (!Files.exists(file)) return null;
                List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
                if (lines.isEmpty()) return null;
                Set<Long> offsets = new TreeSet<>();
                if (lines.size() >= 2 && !lines.get(1).isBlank()) {
                    for (String token : lines.get(1).split(",")) {
                        try {
                            offsets.add(Long.parseLong(token.trim()));
                        } catch (NumberFormatException e) {
                            // A damaged ledger is unreadable, not empty: read as empty, a rerun
                            // would republish everything the key had already sent.
                            throw new IOException("replay ledger entry is corrupt", e);
                        }
                    }
                }
                return new Entry(lines.get(0), offsets);
            }

            @Override
            public synchronized void put(String key, Entry entry) throws IOException {
                Files.createDirectories(root);
                Path file = root.resolve(hash(key) + ".replay");
                Path temp = root.resolve(hash(key) + ".tmp");
                String body = entry.planDigest() + "\n" + new TreeSet<>(entry.offsetsSent()).stream()
                        .map(String::valueOf).collect(Collectors.joining(",")) + "\n";
                Files.writeString(temp, body, StandardCharsets.UTF_8);
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            }
        };
    }

    private static String hash(String key) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
