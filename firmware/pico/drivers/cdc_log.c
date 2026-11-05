#include "cdc_log.h"

#include <string.h>

#include "tusb.h"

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
