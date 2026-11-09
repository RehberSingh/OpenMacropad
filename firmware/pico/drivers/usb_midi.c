#include "usb_midi.h"

#include "tusb.h"

bool UsbMidi_Send(uint8_t status, uint8_t data1, uint8_t data2)
{
    if (!tud_mounted() || tud_suspended()) {
        return false;
    }
    const uint8_t message[3] = {status, data1, data2};
    return tud_midi_stream_write(0, message, sizeof(message)) == sizeof(message);
}

void UsbMidi_DrainOut(void)
{
    uint8_t packet[4];

    while (tud_midi_available()) {
        (void)tud_midi_packet_read(packet);
    }
}
