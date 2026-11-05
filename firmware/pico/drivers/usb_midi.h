/* USB MIDI interface (cable 0). */
#ifndef USB_MIDI_H
#define USB_MIDI_H

/* Reads and discards everything the host sent on MIDI OUT. */
void UsbMidi_DrainOut(void);

#endif /* USB_MIDI_H */
