/* USB identity of the hub (ADR 0007 §1). */
#ifndef USB_IDENTITY_H
#define USB_IDENTITY_H

/* pid.codes test PID, development only. Replace before any public release (O10). */
#define USB_VID 0x1209u
#define USB_PID 0x0001u

#define USB_MANUFACTURER_STR "OpenMacropad"
#define USB_PRODUCT_STR      "Modular Macropad Hub"
#define USB_CDC_ITF_STR      "Modular Macropad Hub Log"
#define USB_MIDI_ITF_STR     "Modular Macropad Hub MIDI"

/* mA requested from the host. The hub also powers the docked modules. */
#define USB_MAX_POWER_MA 500u

/* bcdDevice = firmware version as BCD 0xMMmp (MAJOR 0-99, MINOR 0-9, PATCH 0-9). */
#if (FW_VERSION_MAJOR > 99) || (FW_VERSION_MINOR > 9) || (FW_VERSION_PATCH > 9)
#error "firmware/VERSION does not fit the USB bcdDevice encoding 0xMMmp"
#endif
#define USB_BCD_DEVICE                                                                             \
    ((((FW_VERSION_MAJOR) / 10u) << 12) | (((FW_VERSION_MAJOR) % 10u) << 8) |                      \
     ((FW_VERSION_MINOR) << 4) | (FW_VERSION_PATCH))

#endif /* USB_IDENTITY_H */
