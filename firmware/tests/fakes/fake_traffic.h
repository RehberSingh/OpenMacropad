/* Synthetic bus traffic for parser tests: random but valid module replies. */
#ifndef FAKE_TRAFFIC_H
#define FAKE_TRAFFIC_H

#include <stddef.h>
#include <stdint.h>

#include "frame.h"
#include "test_rng.h"

/* Fills reports with a random, valid, wire-ordered report set (0..max_n reports)
 * and returns the count. Encoder deltas are often negative, so report values
 * >= 0x80 (which look like commands) are common. */
static inline size_t FakeTraffic_Reports(TestRng *rng, ProtoReport *reports, size_t max_n)
{
    size_t n = 0;
    for (uint8_t id = 0; id < PROTO_MAX_CONTROL_IDS && n < max_n; id++) {
        if (TestRng_Below(rng, 3u) == 0u) {
            continue;
        }
        switch (TestRng_Below(rng, 4u)) {
            case 0:
                reports[n++] = (ProtoReport){id, PROTO_TYPE_KEY, (uint8_t)TestRng_Below(rng, 2u)};
                break;
            case 1:
                reports[n++] = (ProtoReport){
                    id, (uint8_t)(TestRng_Below(rng, 2u) != 0u ? PROTO_TYPE_POT : PROTO_TYPE_FADER),
                    (uint8_t)TestRng_Below(rng, 128u)};
                break;
            default: {
                const int magnitude = (int)TestRng_Below(rng, 127u) + 1;
                const int delta = TestRng_Below(rng, 2u) != 0u ? -magnitude : magnitude;
                reports[n++] = (ProtoReport){id, PROTO_TYPE_ENC, Proto_EncDeltaToByte(delta)};
                if (n < max_n && TestRng_Below(rng, 2u) != 0u) {
                    reports[n++] =
                        (ProtoReport){id, PROTO_TYPE_ENC_PUSH, (uint8_t)TestRng_Below(rng, 2u)};
                }
                break;
            }
        }
    }
    return n;
}

/* Encodes a random reply from a random address 1-16. Returns its length. */
static inline size_t FakeTraffic_Reply(TestRng *rng, uint8_t frame[PROTO_RESPONSE_MAX_LEN])
{
    ProtoReport reports[PROTO_MAX_REPORTS];
    const size_t n = FakeTraffic_Reports(rng, reports, PROTO_MAX_REPORTS);
    const uint8_t addr = (uint8_t)(TestRng_Below(rng, PROTO_ADDR_MAX) + PROTO_ADDR_MIN);
    size_t len = 0;
    (void)Frame_EncodeResponse(addr, reports, n, frame, PROTO_RESPONSE_MAX_LEN, &len);
    return len;
}

#endif /* FAKE_TRAFFIC_H */
