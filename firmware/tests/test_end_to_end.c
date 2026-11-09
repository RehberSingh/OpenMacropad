/* Protocol end-to-end (plan §12.1, P2 task 2.11).
 *
 * Six modules (one per preset, addresses 1-6) run the real SlaveLink on a
 * shared fake bus: every module hears every byte, including the other
 * modules' replies. The hub runs the real PollSched and MidiXlate. Each module
 * answers every poll with a report set shaped like its preset's maximum
 * (all report slots, random values). The test checks that every report set
 * arrives intact and that the MIDI bytes match plan §11, computed here
 * independently. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "diag.h"
#include "frame.h"
#include "hub_config.h"
#include "link_config.h"
#include "midi_config.h"
#include "midi_xlate.h"
#include "poll_sched.h"
#include "presets.h"
#include "slave_link.h"
#include "test_rng.h"
#include "unity.h"

/* The hub's guard gap must leave room for the slave's quiet-before rule. */
_Static_assert(T_IDLE_BEFORE_REQUEST_US < T_GUARD_US, "quiet-before must be shorter than T_GUARD");

#define MODULES        PRESET_COUNT
#define HUB_SENDER     0u
#define STEP_US        10u /* simulation resolution */
#define SLAVE_LOOP_US  50u /* how often a module's superloop polls SlaveLink */
#define POLLS_PER_TEST 40u /* polls answered by every module */
#define MAX_BUS_BYTES  256u
#define MAX_MIDI_BYTES 400000u

typedef struct {
    SlaveLink link;
    Diag diag;
    const PresetDescriptor *preset;
    ProtoReport shape[PROTO_MAX_REPORTS]; /* every (id, type) slot of the preset */
    size_t slots;
    ProtoReport last_sent[PROTO_MAX_REPORTS];
    size_t last_sent_n;
    unsigned answered;
    unsigned verified;
    uint32_t reply_first_byte_us;
    uint32_t reply_done_us;
    bool replying;
} Module;

typedef struct {
    uint8_t byte;
    uint32_t at_us; /* when the byte has fully arrived */
    uint8_t sender; /* HUB_SENDER or module address */
} BusByte;

static Module modules[MODULES + 1u]; /* index = address */
static PollSched hub;
static MidiXlate xlate;
static TestRng rng;
static uint32_t now_us;

static BusByte bus[MAX_BUS_BYTES];
static size_t bus_count;
static uint32_t bus_free_us; /* the wire is busy until then */
static bool hub_sending;
static uint32_t hub_tx_end_us;

static uint8_t midi_got[MAX_MIDI_BYTES];
static size_t midi_got_len;
static uint8_t midi_want[MAX_MIDI_BYTES];
static size_t midi_want_len;

/* ---- Report sources: every slot of the preset, fresh random values ---- */

static size_t module_fill(void *ctx, ProtoReport *reports, size_t max_reports)
{
    Module *m = ctx;
    TEST_ASSERT_TRUE(m->slots <= max_reports);
    for (size_t i = 0; i < m->slots; i++) {
        reports[i] = m->shape[i];
        switch (m->shape[i].control_type) {
            case PROTO_TYPE_KEY:
            case PROTO_TYPE_ENC_PUSH:
                reports[i].value = (uint8_t)TestRng_Below(&rng, 2u);
                break;
            case PROTO_TYPE_POT:
            case PROTO_TYPE_FADER:
                reports[i].value = (uint8_t)TestRng_Below(&rng, 128u);
                break;
            default: {
                const int magnitude = (int)TestRng_Below(&rng, 127u) + 1;
                reports[i].value =
                    Proto_EncDeltaToByte(TestRng_Below(&rng, 2u) != 0u ? magnitude : -magnitude);
                break;
            }
        }
    }
    /* Remember them in wire order for the check at the hub. */
    memcpy(m->last_sent, reports, m->slots * sizeof(ProtoReport));
    Frame_SortReports(m->last_sent, m->slots);
    m->last_sent_n = m->slots;
    return m->slots;
}

static void build_shape(Module *m)
{
    const PresetDescriptor *p = m->preset;
    m->slots = 0;
    for (size_t c = 0; c < PRESET_CELL_COUNT; c++) {
        if (p->cells[c].control_type != PROTO_TYPE_NONE) {
            m->shape[m->slots++] =
                (ProtoReport){p->cells[c].control_id, p->cells[c].control_type, 0};
        }
    }
    for (size_t a = 0; a < p->analog_count; a++) {
        m->shape[m->slots++] = (ProtoReport){p->analog[a].control_id, p->analog[a].control_type, 0};
    }
    for (size_t e = 0; e < p->encoder_count; e++) {
        m->shape[m->slots++] = (ProtoReport){p->encoders[e].control_id, PROTO_TYPE_ENC, 0};
    }
}

/* ---- Plan §11, written out independently of MidiXlate ---- */

static void want_midi(uint8_t a, uint8_t b, uint8_t c)
{
    TEST_ASSERT_TRUE(midi_want_len + 3u <= MAX_MIDI_BYTES);
    midi_want[midi_want_len++] = a;
    midi_want[midi_want_len++] = b;
    midi_want[midi_want_len++] = c;
}

static void expect_midi(uint8_t addr, const ProtoReport *r)
{
    const uint8_t ch = (uint8_t)(addr - 1u);
    switch (r->control_type) {
        case PROTO_TYPE_KEY:
        case PROTO_TYPE_ENC_PUSH:
            if (r->value) {
                want_midi((uint8_t)(0x90u | ch), (uint8_t)(36u + r->control_id), 100u);
            } else {
                want_midi((uint8_t)(0x80u | ch), (uint8_t)(36u + r->control_id), 0u);
            }
            break;
        case PROTO_TYPE_POT:
        case PROTO_TYPE_FADER:
            want_midi((uint8_t)(0xB0u | ch), r->control_id, r->value);
            break;
        case PROTO_TYPE_ENC: {
            int delta = r->value < 128u ? (int)r->value : (int)r->value - 256;
            while (delta != 0) {
                const int step = delta > 63 ? 63 : (delta < -63 ? -63 : delta);
                want_midi((uint8_t)(0xB0u | ch), r->control_id, (uint8_t)(64 + step));
                delta -= step;
            }
            break;
        }
        default:
            break;
    }
}

/* ---- Fake bus ---- */

static void put_on_bus(const uint8_t *bytes, size_t n, uint8_t sender, uint32_t start_us)
{
    uint32_t t = start_us > bus_free_us ? start_us : bus_free_us;
    for (size_t i = 0; i < n; i++) {
        TEST_ASSERT_TRUE(bus_count < MAX_BUS_BYTES);
        t += PROTO_BYTE_TIME_US;
        bus[bus_count++] = (BusByte){bytes[i], t, sender};
    }
    bus_free_us = t;
}

static void deliver_bus_bytes(void)
{
    size_t kept = 0;
    for (size_t i = 0; i < bus_count; i++) {
        const BusByte b = bus[i];
        if ((int32_t)(now_us - b.at_us) < 0) {
            bus[kept++] = b;
            continue;
        }
        /* Every node hears every byte except its own (its echo is flushed). */
        if (b.sender != HUB_SENDER) {
            PollSched_OnByte(&hub, b.byte, b.at_us);
        }
        for (uint8_t a = 1; a <= MODULES; a++) {
            if (a != b.sender) {
                SlaveLink_OnByte(&modules[a].link, b.byte, b.at_us);
            }
        }
    }
    bus_count = kept;
}

static void handle_hub_events(void)
{
    PollEvent event;
    while (PollSched_PopEvent(&hub, &event)) {
        switch (event.type) {
            case POLL_EVT_REPLY: {
                Module *m = &modules[event.addr];
                TEST_ASSERT_EQUAL_size_t(m->last_sent_n, event.n_reports);
                for (size_t i = 0; i < event.n_reports; i++) {
                    TEST_ASSERT_EQUAL_UINT8(m->last_sent[i].control_id,
                                            event.reports[i].control_id);
                    TEST_ASSERT_EQUAL_UINT8(m->last_sent[i].control_type,
                                            event.reports[i].control_type);
                    TEST_ASSERT_EQUAL_UINT8(m->last_sent[i].value, event.reports[i].value);

                    expect_midi(event.addr, &m->last_sent[i]);
                    MidiMessage msgs[MIDI_XLATE_MAX_MESSAGES];
                    const size_t k =
                        MidiXlate_Report(&xlate, event.addr, &event.reports[i], msgs, NULL);
                    for (size_t j = 0; j < k; j++) {
                        TEST_ASSERT_TRUE(midi_got_len + 3u <= MAX_MIDI_BYTES);
                        midi_got[midi_got_len++] = msgs[j].status;
                        midi_got[midi_got_len++] = msgs[j].data1;
                        midi_got[midi_got_len++] = msgs[j].data2;
                    }
                }
                m->verified++;
                break;
            }
            case POLL_EVT_TIMEOUT:
            case POLL_EVT_CRC_ERROR:
            case POLL_EVT_BAD_FRAME:
            case POLL_EVT_ABSENT:
                TEST_FAIL_MESSAGE("unexpected bus error");
                break;
            default:
                break;
        }
    }
}

static void step(void)
{
    uint8_t request[PROTO_REQUEST_LEN];

    /* Hub superloop. */
    PollSched_Tick(&hub, now_us);
    if (!hub_sending && PollSched_NextRequest(&hub, now_us, request)) {
        put_on_bus(request, sizeof(request), HUB_SENDER, now_us);
        hub_sending = true;
        hub_tx_end_us = bus_free_us;
    }
    if (hub_sending && (int32_t)(now_us - hub_tx_end_us) >= 0) {
        hub_sending = false;
        PollSched_SendDone(&hub, now_us);
    }

    deliver_bus_bytes();

    /* Module superloops. */
    for (uint8_t a = 1; a <= MODULES; a++) {
        Module *m = &modules[a];
        if (m->replying) {
            if ((int32_t)(now_us - m->reply_done_us) >= 0) {
                m->replying = false;
                SlaveLink_ReplySent(&m->link, m->reply_first_byte_us);
            }
            continue;
        }
        if (now_us % SLAVE_LOOP_US != (a * STEP_US) % SLAVE_LOOP_US) {
            continue; /* each module polls on its own phase */
        }
        uint8_t frame[PROTO_RESPONSE_MAX_LEN];
        size_t len = 0;
        if (SlaveLink_Poll(&m->link, now_us, frame, sizeof(frame), &len) == SLAVE_LINK_REPLY) {
            m->reply_first_byte_us = now_us;
            put_on_bus(frame, len, a, now_us);
            m->reply_done_us = bus_free_us;
            m->replying = true;
            m->answered++;
        }
    }

    handle_hub_events();
    now_us += STEP_US;
}

void setUp(void)
{
    const ReqParserTiming timing = {T_RESYNC_IDLE_US, T_QUIET_US, T_IDLE_BEFORE_REQUEST_US};
    const PollSchedConfig config = {T_FIRST_BYTE_TIMEOUT_US, T_FRAME_MARGIN_US,
                                    PROTO_BYTE_TIME_US,      T_GUARD_US,
                                    PRESENCE_MISS_LIMIT,     PROBES_PER_SWEEP};
    memset(modules, 0, sizeof(modules));
    for (uint8_t a = 1; a <= MODULES; a++) {
        Module *m = &modules[a];
        m->preset = g_all_presets[a - 1u];
        build_shape(m);
        Diag_Init(&m->diag);
        SlaveLink_Init(&m->link, a, &timing, (SlaveLinkReportSource){module_fill, m, NULL},
                       &m->diag);
    }
    PollSched_Init(&hub, &config);
    MidiXlate_Init(&xlate);
    TestRng_Seed(&rng, 0xE2E00001u);
    now_us = 0u;
    bus_count = 0;
    bus_free_us = 0;
    hub_sending = false;
    midi_got_len = 0;
    midi_want_len = 0;
}

void tearDown(void)
{
}

static void test_report_sets_have_each_presets_maximum_size(void)
{
    const size_t expected[MODULES] = {16u, 20u, 16u, 17u, 11u, 20u};
    for (uint8_t a = 1; a <= MODULES; a++) {
        TEST_ASSERT_EQUAL_size_t_MESSAGE(expected[a - 1u], modules[a].slots,
                                         modules[a].preset->name);
    }
}

static void test_six_presets_on_one_bus_deliver_every_report_and_midi_byte(void)
{
    bool done = false;
    for (unsigned guard = 0; guard < 2000000u && !done; guard++) {
        step();
        done = true;
        for (uint8_t a = 1; a <= MODULES; a++) {
            done = done && modules[a].verified >= POLLS_PER_TEST;
        }
    }
    TEST_ASSERT_TRUE_MESSAGE(done, "not every module was polled enough");

    for (uint8_t a = 1; a <= MODULES; a++) {
        const Module *m = &modules[a];
        TEST_ASSERT_TRUE(PollSched_IsPresent(&hub, a));
        /* Every answered poll reached the hub, except possibly one still in flight. */
        TEST_ASSERT_TRUE(m->answered - m->verified <= 1u);
        /* Other modules' replies never looked like requests. */
        TEST_ASSERT_EQUAL_UINT32_MESSAGE(0u, m->diag.parser.quiet_rejects, m->preset->name);
        TEST_ASSERT_EQUAL_UINT32_MESSAGE(0u, m->diag.unknown_commands, m->preset->name);
        TEST_ASSERT_EQUAL_UINT32_MESSAGE(0u, m->diag.reply_encode_errors, m->preset->name);
        TEST_ASSERT_TRUE(m->diag.requests_for_others > 0u);
        TEST_ASSERT_TRUE(m->diag.max_reply_latency_us <= T_REPLY_START_MAX_US);
    }
    TEST_ASSERT_EQUAL_UINT32(0u, hub.stats.crc_errors);
    TEST_ASSERT_EQUAL_UINT32(0u, hub.stats.bad_frames);
    TEST_ASSERT_EQUAL_UINT32(0u, hub.stats.timeouts);
    TEST_ASSERT_EQUAL_UINT32(0u, hub.stats.events_dropped);

    TEST_ASSERT_TRUE(midi_want_len > 0u);
    TEST_ASSERT_EQUAL_size_t(midi_want_len, midi_got_len);
    TEST_ASSERT_EQUAL_HEX8_ARRAY(midi_want, midi_got, midi_want_len);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_report_sets_have_each_presets_maximum_size);
    RUN_TEST(test_six_presets_on_one_bus_deliver_every_report_and_midi_byte);
    return UNITY_END();
}
