#include "controls.h"

/* Never a 7-bit value, so the first poll reports every pot and fader. */
#define ANALOG_NEVER_SENT 0xFFu

void Controls_Init(Controls *controls, const PresetDescriptor *preset, const ControlsInputs *inputs,
                   uint8_t debounce_samples)
{
    *controls = (Controls){0};
    controls->preset = preset;
    if (inputs != NULL) {
        controls->inputs = *inputs;
    }
    Debounce_Init(&controls->keys, debounce_samples);
    for (unsigned cell = 0; cell < PRESET_CELL_COUNT; cell++) {
        if (preset->cells[cell].control_type != PROTO_TYPE_NONE) {
            controls->cell_mask |= (uint16_t)(1u << cell);
        }
    }
    for (unsigned i = 0; i < PRESET_MAX_ANALOG; i++) {
        controls->analog_reported[i] = ANALOG_NEVER_SENT;
    }
}

void Controls_SampleKeys(Controls *controls, uint16_t raw_cells)
{
    Debounce_Sample(&controls->keys, (uint16_t)(raw_cells & controls->cell_mask));
}

static int32_t clamp_detents(int32_t detents)
{
    if (detents > PROTO_ENC_DELTA_MAX) {
        return PROTO_ENC_DELTA_MAX;
    }
    if (detents < -PROTO_ENC_DELTA_MAX) {
        return -PROTO_ENC_DELTA_MAX;
    }
    return detents;
}

size_t Controls_Fill(Controls *controls, ProtoReport *reports, size_t max_reports)
{
    const PresetDescriptor *preset = controls->preset;
    const ControlsInputs *inputs = &controls->inputs;
    size_t n = 0;

    controls->built_cells = 0;
    controls->built_analog_mask = 0;
    for (unsigned i = 0; i < PRESET_MAX_ENCODERS; i++) {
        controls->built_detents[i] = 0;
    }

    const uint16_t due = (uint16_t)(Debounce_Due(&controls->keys) & controls->cell_mask);
    const uint16_t values = Debounce_DueValues(&controls->keys);
    for (unsigned cell = 0; cell < PRESET_CELL_COUNT && n < max_reports; cell++) {
        const uint16_t bit = (uint16_t)(1u << cell);
        if ((due & bit) == 0u) {
            continue;
        }
        reports[n++] =
            (ProtoReport){preset->cells[cell].control_id, preset->cells[cell].control_type,
                          (values & bit) != 0u ? 1u : 0u};
        controls->built_cells |= bit;
    }

    if (inputs->analog_value != NULL) {
        for (uint8_t i = 0; i < preset->analog_count && n < max_reports; i++) {
            uint8_t value = inputs->analog_value(inputs->ctx, i);
            if (value > PROTO_VALUE_MAX) {
                value = PROTO_VALUE_MAX;
            }
            if (value == controls->analog_reported[i]) {
                continue;
            }
            reports[n++] =
                (ProtoReport){preset->analog[i].control_id, preset->analog[i].control_type, value};
            controls->built_analog_mask |= (uint8_t)(1u << i);
            controls->built_analog_value[i] = value;
        }
    }

    if (inputs->encoder_pending != NULL) {
        for (uint8_t i = 0; i < preset->encoder_count && n < max_reports; i++) {
            const int32_t detents = clamp_detents(inputs->encoder_pending(inputs->ctx, i));
            if (detents == 0) {
                continue;
            }
            reports[n++] = (ProtoReport){preset->encoders[i].control_id, PROTO_TYPE_ENC,
                                         Proto_EncDeltaToByte((int)detents)};
            controls->built_detents[i] = (int8_t)detents;
        }
    }
    return n;
}

void Controls_Ack(Controls *controls)
{
    Debounce_Ack(&controls->keys, controls->built_cells);
    controls->built_cells = 0;

    for (unsigned i = 0; i < PRESET_MAX_ANALOG; i++) {
        if ((controls->built_analog_mask & (1u << i)) != 0u) {
            controls->analog_reported[i] = controls->built_analog_value[i];
        }
    }
    controls->built_analog_mask = 0;

    const ControlsInputs *inputs = &controls->inputs;
    for (uint8_t i = 0; i < PRESET_MAX_ENCODERS; i++) {
        if (controls->built_detents[i] != 0 && inputs->encoder_consume != NULL) {
            inputs->encoder_consume(inputs->ctx, i, controls->built_detents[i]);
        }
        controls->built_detents[i] = 0;
    }
}

static size_t fill_source(void *ctx, ProtoReport *reports, size_t max_reports)
{
    return Controls_Fill((Controls *)ctx, reports, max_reports);
}

static void ack_source(void *ctx)
{
    Controls_Ack((Controls *)ctx);
}

SlaveLinkReportSource Controls_ReportSource(Controls *controls)
{
    return (SlaveLinkReportSource){fill_source, controls, ack_source};
}
