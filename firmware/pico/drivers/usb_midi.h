/* USB MIDI interface (cable 0). */
#ifndef USB_MIDI_H
#define USB_MIDI_H

#include <stdbool.h>
#include <stdint.h>

/* Reads and discards everything the host sent on MIDI OUT. */
void UsbMidi_DrainOut(void);

/* Queues one 3-byte channel message on MIDI IN. Returns false, and drops the
 * message, while USB is not mounted, is suspended or its buffer is full
 * (plan §10.2: bus polling carries on without USB). */
bool UsbMidi_Send(uint8_t status, uint8_t data1, uint8_t data2);

#endif /* USB_MIDI_H */
