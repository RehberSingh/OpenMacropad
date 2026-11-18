#include "cdc_log.h"

#include <string.h>

#include "tusb.h"

#define CDC_BOOTSEL_BAUD 1200u

static volatile bool bootsel_requested;

void CdcLog_Line(const char *line)
{
    if (!tud_cdc_connected()) {
        return;
    }

    const uint32_t len = (uint32_t)strlen(line);
    if (tud_cdc_write_available() < len + 2u) {
        return;
    }

    tud_cdc_write(line, len);
    tud_cdc_write("\r\n", 2u);
    tud_cdc_write_flush();
}

bool CdcLog_BootselRequested(void)
{
    return bootsel_requested;
}

void CdcLog_RequestBootsel(void)
{
    bootsel_requested = true;
}

void tud_cdc_line_coding_cb(uint8_t itf, const cdc_line_coding_t *p_line_coding)
{
    (void)itf;
    if (p_line_coding != NULL && p_line_coding->bit_rate == CDC_BOOTSEL_BAUD) {
        bootsel_requested = true;
    }
}
