#include "usb_descriptors.h"

#include <string.h>

#include "pico/unique_id.h"
#include "tusb.h"

#include "usb_identity.h"

enum { ITF_NUM_CDC = 0, ITF_NUM_CDC_DATA, ITF_NUM_MIDI, ITF_NUM_MIDI_STREAMING, ITF_NUM_TOTAL };

enum {
    STRID_LANGID = 0,
    STRID_MANUFACTURER,
    STRID_PRODUCT,
    STRID_SERIAL,
    STRID_CDC,
    STRID_MIDI,
    STRID_COUNT
};

#define EPNUM_CDC_NOTIF 0x81
#define EPNUM_CDC_OUT   0x02
#define EPNUM_CDC_IN    0x82
#define EPNUM_MIDI_OUT  0x03
#define EPNUM_MIDI_IN   0x83

#define CDC_NOTIF_EP_SIZE 8u  /* bytes */
#define BULK_EP_SIZE      64u /* bytes, full speed */

#define CONFIG_TOTAL_LEN (TUD_CONFIG_DESC_LEN + TUD_CDC_DESC_LEN + TUD_MIDI_DESC_LEN)

/* "0x0409" English (US) */
#define LANGID_EN_US 0x0409u

/* Longest descriptor string, in UTF-16 code units, without the header. */
#define STRING_DESC_MAX_CHARS 32u

static const tusb_desc_device_t desc_device = {
    .bLength = sizeof(tusb_desc_device_t),
    .bDescriptorType = TUSB_DESC_DEVICE,
    .bcdUSB = 0x0200,
    /* Interface association descriptors (CDC uses two interfaces). */
    .bDeviceClass = TUSB_CLASS_MISC,
    .bDeviceSubClass = MISC_SUBCLASS_COMMON,
    .bDeviceProtocol = MISC_PROTOCOL_IAD,
    .bMaxPacketSize0 = CFG_TUD_ENDPOINT0_SIZE,
    .idVendor = USB_VID,
    .idProduct = USB_PID,
    .bcdDevice = USB_BCD_DEVICE,
    .iManufacturer = STRID_MANUFACTURER,
    .iProduct = STRID_PRODUCT,
    .iSerialNumber = STRID_SERIAL,
    .bNumConfigurations = 1,
};

static const uint8_t desc_configuration[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, CONFIG_TOTAL_LEN, 0x00, USB_MAX_POWER_MA),
    TUD_CDC_DESCRIPTOR(ITF_NUM_CDC, STRID_CDC, EPNUM_CDC_NOTIF, CDC_NOTIF_EP_SIZE, EPNUM_CDC_OUT,
                       EPNUM_CDC_IN, BULK_EP_SIZE),
    TUD_MIDI_DESCRIPTOR(ITF_NUM_MIDI, STRID_MIDI, EPNUM_MIDI_OUT, EPNUM_MIDI_IN, BULK_EP_SIZE),
};

_Static_assert(sizeof(desc_configuration) == CONFIG_TOTAL_LEN, "configuration length mismatch");

static char serial_str[2u * PICO_UNIQUE_BOARD_ID_SIZE_BYTES + 1u];

static const char *const string_table[STRID_COUNT] = {
    [STRID_LANGID] = NULL, /* handled separately */
    [STRID_MANUFACTURER] = USB_MANUFACTURER_STR,
    [STRID_PRODUCT] = USB_PRODUCT_STR,
    [STRID_SERIAL] = serial_str,
    [STRID_CDC] = USB_CDC_ITF_STR,
    [STRID_MIDI] = USB_MIDI_ITF_STR,
};

static uint16_t string_desc[1u + STRING_DESC_MAX_CHARS];

void UsbDevice_Init(void)
{
    pico_get_unique_board_id_string(serial_str, sizeof(serial_str));
    (void)tud_init(BOARD_TUD_RHPORT);
}

const uint8_t *tud_descriptor_device_cb(void)
{
    return (const uint8_t *)&desc_device;
}

const uint8_t *tud_descriptor_configuration_cb(uint8_t index)
{
    (void)index;
    return desc_configuration;
}

const uint16_t *tud_descriptor_string_cb(uint8_t index, uint16_t langid)
{
    (void)langid;
    size_t chars;

    if (index == STRID_LANGID) {
        string_desc[1] = LANGID_EN_US;
        chars = 1u;
    } else if (index < STRID_COUNT) {
        const char *str = string_table[index];
        chars = strlen(str);
        if (chars > STRING_DESC_MAX_CHARS) {
            chars = STRING_DESC_MAX_CHARS;
        }
        for (size_t i = 0; i < chars; i++) {
            string_desc[1u + i] = (uint16_t)(uint8_t)str[i];
        }
    } else {
        return NULL;
    }

    /* First half-word: total length in bytes (header included) and descriptor type. */
    string_desc[0] = (uint16_t)((TUSB_DESC_STRING << 8) | (2u * chars + 2u));
    return string_desc;
}
