#include "usb_midi.h"

#include "tusb.h"

void UsbMidi_DrainOut(void)
{
    uint8_t packet[4];

    while (tud_midi_available()) {
        (void)tud_midi_packet_read(packet);
    }
}
