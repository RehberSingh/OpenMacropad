#include "live_state.h"

void LiveState_Init(volatile LiveState *live, uint8_t preset)
{
    /* The reader ignores the record until magic is valid, so clear it first
     * and set it last. */
    live->magic = 0u;
    live->version = LIVE_STATE_VERSION;
    live->preset = preset;
    live->seq = 0u;
    live->pressed = 0u;
    live->flags = 0u;
    live->reserved0 = 0u;
    for (unsigned i = 0; i < LIVE_STATE_ANALOG_SLOTS; i++) {
        live->analog[i] = LIVE_STATE_ANALOG_NONE;
    }
    for (unsigned i = 0; i < LIVE_STATE_ENCODER_SLOTS; i++) {
        live->encoder[i] = 0;
    }
    live->reserved1 = 0u;
    live->magic = LIVE_STATE_MAGIC;
}

void LiveState_SetPressed(volatile LiveState *live, uint16_t pressed)
{
    if (live->pressed == pressed) {
        return;
    }
    live->seq = (uint16_t)(live->seq + 1u); /* odd: writing */
    live->pressed = pressed;
    live->seq = (uint16_t)(live->seq + 1u); /* even: stable */
}

uint16_t LiveState_PressedFromCells(const PresetDescriptor *preset, uint16_t cells)
{
    /* Walks the cell bits until none are left: short, and GCC does not unroll
     * it into ~400 B of flash the way it does a fixed 16-step loop. */
    uint16_t pressed = 0;
    for (const PresetCell *cell = preset->cells; cells != 0u; cell++, cells >>= 1) {
        if ((cells & 1u) != 0u && cell->control_type != PROTO_TYPE_NONE) {
            pressed |= (uint16_t)(1u << cell->control_id);
        }
    }
    return pressed;
}
