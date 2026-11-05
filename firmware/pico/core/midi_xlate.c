#include "midi_xlate.h"

#include "midi_config.h"

#define MIDI_DATA_MAX 127u

void MidiXlate_Init(MidiXlate *xlate)
{
    *xlate = (MidiXlate){{0}};
}

static uint8_t clamp_data(unsigned value)
{
    return (uint8_t)(value > MIDI_DATA_MAX ? MIDI_DATA_MAX : value);
}

size_t MidiXlate_Report(MidiXlate *xlate, uint8_t addr, const ProtoReport *report,
                        MidiMessage out[MIDI_XLATE_MAX_MESSAGES], bool *first_unknown)
{
    if (first_unknown != NULL) {
        *first_unknown = false;
    }
    if (addr < PROTO_ADDR_MIN || addr > PROTO_ADDR_MAX) {
        return 0;
    }
    const uint8_t channel = (uint8_t)(addr - 1u);
    const uint8_t id = report->control_id;

    switch (report->control_type) {
        case PROTO_TYPE_KEY:
        case PROTO_TYPE_ENC_PUSH: {
            const uint8_t note = clamp_data(MIDI_BASE_NOTE + id);
            if (report->value != 0u) {
                out[0] = (MidiMessage){MIDI_STATUS_NOTE_ON | channel, note, MIDI_NOTE_VELOCITY};
            } else {
                out[0] = (MidiMessage){MIDI_STATUS_NOTE_OFF | channel, note, 0u};
            }
            return 1;
        }

        case PROTO_TYPE_POT:
        case PROTO_TYPE_FADER:
            out[0] =
                (MidiMessage){MIDI_STATUS_CC | channel, clamp_data(id), clamp_data(report->value)};
            return 1;

        case PROTO_TYPE_ENC: {
            int delta = Proto_EncByteToDelta(report->value);
            size_t count = 0;
            while (delta != 0 && count < MIDI_XLATE_MAX_MESSAGES) {
                int step = delta;
                if (step > MIDI_ENC_MAX_STEP) {
                    step = MIDI_ENC_MAX_STEP;
                } else if (step < -MIDI_ENC_MAX_STEP) {
                    step = -MIDI_ENC_MAX_STEP;
                }
                out[count++] = (MidiMessage){MIDI_STATUS_CC | channel, clamp_data(id),
                                             (uint8_t)((int)MIDI_ENC_CENTER + step)};
                delta -= step;
            }
            return count;
        }

        default: {
            const uint8_t type = report->control_type;
            const uint8_t bit = (uint8_t)(1u << (type % 8u));
            if ((xlate->unknown_seen[type / 8u] & bit) == 0u) {
                xlate->unknown_seen[type / 8u] |= bit;
                if (first_unknown != NULL) {
                    *first_unknown = true;
                }
            }
            return 0;
        }
    }
}
