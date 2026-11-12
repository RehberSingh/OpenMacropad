/* TinyUSB configuration: device only, one CDC (debug log) + one MIDI (data). */
#ifndef TUSB_CONFIG_H
#define TUSB_CONFIG_H

#ifndef CFG_TUSB_MCU
#error "CFG_TUSB_MCU must be defined by the pico-sdk build"
#endif

#ifndef CFG_TUSB_OS
#define CFG_TUSB_OS OPT_OS_PICO
#endif

#define BOARD_TUD_RHPORT      0
#define CFG_TUSB_RHPORT0_MODE (OPT_MODE_DEVICE | OPT_MODE_FULL_SPEED)
#define CFG_TUD_ENABLED       1
#define CFG_TUD_MAX_SPEED     OPT_MODE_FULL_SPEED

#define CFG_TUD_ENDPOINT0_SIZE 64

#define CFG_TUD_CDC    1
#define CFG_TUD_MIDI   1
#define CFG_TUD_MSC    0
#define CFG_TUD_HID    0
#define CFG_TUD_VENDOR 0

#define CFG_TUD_CDC_RX_BUFSIZE 64  /* bytes; only Debug builds read host input */
#define CFG_TUD_CDC_TX_BUFSIZE 512 /* bytes; holds a few log lines */
#define CFG_TUD_CDC_EP_BUFSIZE 64  /* bytes, full-speed bulk packet */

#define CFG_TUD_MIDI_RX_BUFSIZE 64 /* bytes; MIDI OUT is drained and ignored */
#define CFG_TUD_MIDI_TX_BUFSIZE 64 /* bytes */
#define CFG_TUD_MIDI_EP_BUFSIZE 64 /* bytes, full-speed bulk packet */

#endif /* TUSB_CONFIG_H */
