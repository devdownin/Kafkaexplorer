// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * A short series of complete offset readings per topic and group, oldest first.
 *
 * <p>{@link LagSampleStore} keeps exactly one reading, which answers "what changed since the last
 * call" and nothing else. A catch-up estimate needs a reading from the start of a chosen window,
 * and a progress check needs the reading taken just before an action — neither is the latest one
 * once a second caller has passed by. So this keeps several, thinned rather than truncated: past
 * {@link #MAX_READINGS} the reading closest to its predecessor goes, which keeps the series spread
 * over time instead of letting a burst of calls push the window's start out.
 *
 * <p>Only offsets are kept — no payload, no key, no credential.
 */
public interface OffsetHistoryStore {

    int MAX_READINGS = 240;

    record Reading(long atMs, Map<Integer, Long> endOffsets, Map<Integer, Long> committedOffsets) {
        public Reading {
            endOffsets = Map.copyOf(endOffsets);
            committedOffsets = Map.copyOf(committedOffsets);
            if (!endOffsets.keySet().equals(committedOffsets.keySet())) {
                throw new IllegalArgumentException("a reading holds an end and a commit for every partition");
            }
        }
    }

    /**
     * Appends a reading and returns the unexpired readings held <em>before</em> it, oldest first.
     * The new reading is never part of the answer: a caller compares against the past.
     */
    List<Reading> append(String key, Reading reading, long ttlMs) throws IOException;

    static OffsetHistoryStore inMemory() {
        return new OffsetHistoryStore() {
            private final Map<String, List<Reading>> series = new ConcurrentHashMap<>();

            @Override
            public List<Reading> append(String key, Reading reading, long ttlMs) {
                if (series.size() >= 1000 && !series.containsKey(key)) series.clear();
                List<Reading> before = new ArrayList<>();
                series.compute(key, (k, held) -> {
                    List<Reading> kept = prune(held == null ? List.of() : held, reading.atMs(), ttlMs);
                    before.addAll(kept);
                    List<Reading> next = new ArrayList<>(kept);
                    next.add(reading);
                    return thin(next);
                });
                return List.copyOf(before);
            }
        };
    }

    /** Instances that mount the same directory share the series, restarts included. */
    static OffsetHistoryStore shared(Path directory) {
        return new FileStore(directory);
    }

    /** Readings no older than the TTL and not from the future, oldest first. */
    static List<Reading> prune(List<Reading> held, long nowMs, long ttlMs) {
        return held.stream()
                .filter(r -> r.atMs() <= nowMs && nowMs - r.atMs() <= ttlMs)
                .sorted(java.util.Comparator.comparingLong(Reading::atMs))
                .toList();
    }

    /**
     * Drops the reading closest to its predecessor until the cap holds, never the first nor the
     * last: the first is the oldest baseline a window can start from, the last is the newest.
     */
    static List<Reading> thin(List<Reading> readings) {
        List<Reading> kept = new ArrayList<>(readings);
        while (kept.size() > MAX_READINGS) {
            int victim = 1;
            long smallest = Long.MAX_VALUE;
            for (int i = 1; i < kept.size() - 1; i++) {
                long gap = kept.get(i).atMs() - kept.get(i - 1).atMs();
                if (gap < smallest) {
                    smallest = gap;
                    victim = i;
                }
            }
            kept.remove(victim);
        }
        return kept;
    }

    final class FileStore implements OffsetHistoryStore {
        private static final int MAGIC = 0x4b455832;
        private static final long MAX_FILE_BYTES = 8L * 1024 * 1024;
        private static final int MAX_PARTITIONS = 1000;
        private static final Map<Path, Object> LOCAL_LOCKS = new ConcurrentHashMap<>();
        private final Path directory;

        private FileStore(Path directory) {
            this.directory = directory.toAbsolutePath().normalize();
        }

        @Override
        public List<Reading> append(String key, Reading reading, long ttlMs) throws IOException {
            if (reading.endOffsets().size() > MAX_PARTITIONS) {
                throw new IOException("too many partitions for an offset reading");
            }
            Files.createDirectories(directory);
            Path file = directory.resolve(hash(key) + ".hist");
            if (!Files.exists(file)) {
                try (var entries = Files.list(directory)) {
                    if (entries.limit(10_001).count() >= 10_000) {
                        throw new IOException("offset history directory reached its 10000-key limit");
                    }
                }
            }
            // FileLock coordinates processes; the JVM lock prevents overlapping locks in one process.
            synchronized (LOCAL_LOCKS.computeIfAbsent(file, ignored -> new Object())) {
                try (FileChannel channel = FileChannel.open(file, StandardOpenOption.CREATE,
                        StandardOpenOption.READ, StandardOpenOption.WRITE);
                     var lock = channel.lock()) {
                    List<Reading> kept = prune(read(channel), reading.atMs(), ttlMs);
                    List<Reading> next = new ArrayList<>(kept);
                    next.add(reading);
                    byte[] bytes = encode(thin(next));
                    channel.truncate(0);
                    channel.position(0);
                    ByteBuffer buffer = ByteBuffer.wrap(bytes);
                    while (buffer.hasRemaining()) channel.write(buffer);
                    channel.force(true);
                    return List.copyOf(kept);
                }
            }
        }

        private static List<Reading> read(FileChannel channel) throws IOException {
            if (channel.size() == 0) return List.of();
            if (channel.size() > MAX_FILE_BYTES) throw new IOException("offset history exceeds size limit");
            ByteBuffer buffer = ByteBuffer.allocate((int) channel.size());
            channel.position(0);
            while (buffer.hasRemaining() && channel.read(buffer) != -1) { /* read the whole series */ }
            if (buffer.hasRemaining()) throw new IOException("incomplete offset history");
            try (var in = new DataInputStream(new ByteArrayInputStream(buffer.array()))) {
                if (in.readInt() != MAGIC) throw new IOException("invalid offset history format");
                int readings = in.readInt();
                if (readings < 0 || readings > MAX_READINGS) throw new IOException("invalid reading count");
                List<Reading> series = new ArrayList<>(readings);
                for (int r = 0; r < readings; r++) {
                    long at = in.readLong();
                    int count = in.readInt();
                    if (count < 0 || count > MAX_PARTITIONS) throw new IOException("invalid partition count");
                    Map<Integer, Long> ends = new LinkedHashMap<>();
                    Map<Integer, Long> commits = new LinkedHashMap<>();
                    for (int i = 0; i < count; i++) {
                        int partition = in.readInt();
                        ends.put(partition, in.readLong());
                        commits.put(partition, in.readLong());
                    }
                    series.add(new Reading(at, ends, commits));
                }
                return series;
            }
        }

        private static byte[] encode(List<Reading> series) throws IOException {
            var bytes = new ByteArrayOutputStream();
            try (var out = new DataOutputStream(bytes)) {
                out.writeInt(MAGIC);
                out.writeInt(series.size());
                for (Reading reading : series) {
                    out.writeLong(reading.atMs());
                    out.writeInt(reading.endOffsets().size());
                    for (var entry : reading.endOffsets().entrySet()) {
                        out.writeInt(entry.getKey());
                        out.writeLong(entry.getValue());
                        out.writeLong(reading.committedOffsets().get(entry.getKey()));
                    }
                }
            }
            return bytes.toByteArray();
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
}
