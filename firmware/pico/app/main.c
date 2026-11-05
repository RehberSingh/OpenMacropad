/* Hub firmware, Phase 1 bring-up: USB MIDI + CDC enumerate, GP25 heartbeat,
 * one CDC status line per second. No bus traffic yet. */
#include <stdint.h>
#include <stdio.h>

#include "pico/time.h"
#include "tusb.h"

#include "bus_uart.h"
#include "cdc_log.h"
#include "led.h"
#include "usb_descriptors.h"
#include "usb_midi.h"

#include "hub_config.h"

int main(void)
{
    /* GP0 must idle HIGH before anything else runs (ADR 0005 §2). */
    BusUart_InitIdle();
    Led_Init();
    UsbDevice_Init();

    uint32_t last_toggle_ms = 0u;
    uint32_t last_status_ms = 0u;

    for (;;) {
        tud_task();
        UsbMidi_DrainOut();

        const uint32_t now_ms = to_ms_since_boot(get_absolute_time());

        if ((uint32_t)(now_ms - last_toggle_ms) >= HUB_HEARTBEAT_TOGGLE_MS) {
            last_toggle_ms += HUB_HEARTBEAT_TOGGLE_MS;
            Led_Toggle();
        }

        if ((uint32_t)(now_ms - last_status_ms) >= HUB_STATUS_LINE_MS) {
            last_status_ms += HUB_STATUS_LINE_MS;
            char line[48];
            (void)snprintf(line, sizeof(line), "hub v%s up %lus", FW_VERSION_STR,
                           (unsigned long)(now_ms / 1000u));
            CdcLog_Line(line);
        }
    }
}
