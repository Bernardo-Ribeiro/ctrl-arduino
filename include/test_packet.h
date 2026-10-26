#pragma once

#include <stdint.h>

struct TestPacket {
    uint32_t sequence;
    uint32_t timestamp;
    uint32_t checksum;
};

static_assert(sizeof(TestPacket) <= 32, "RF24 payload exceeds 32 bytes");

// FNV-1a over the two data fields, serialized least-significant byte first.
inline uint32_t packetChecksum(uint32_t sequence, uint32_t timestamp) {
    uint32_t hash = 2166136261UL;
    const uint32_t fields[2] = {sequence, timestamp};

    for (uint8_t field = 0; field < 2; ++field) {
        for (uint8_t byteIndex = 0; byteIndex < 4; ++byteIndex) {
            hash ^= static_cast<uint8_t>(fields[field] >> (byteIndex * 8));
            hash *= 16777619UL;
        }
    }

    return hash;
}
