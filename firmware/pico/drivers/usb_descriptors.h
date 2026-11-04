/* USB composite device: CDC (debug log) + MIDI (data). */
#ifndef USB_DESCRIPTORS_H
#define USB_DESCRIPTORS_H

/* Builds the serial-number string from the flash unique ID and starts TinyUSB. */
void UsbDevice_Init(void);

#endif /* USB_DESCRIPTORS_H */
