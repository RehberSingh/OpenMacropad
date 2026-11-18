/* Debug log over the USB CDC interface, plus the 1200-baud touch that asks a
 * running hub to reboot into the RP2040 BOOTSEL USB bootloader. */
#ifndef CDC_LOG_H
#define CDC_LOG_H

#include <stdbool.h>

/* Writes one line and appends "\r\n". Drops it if the port is closed or full. */
void CdcLog_Line(const char *line);

/* True once the host has opened the CDC port at 1200 baud or asked for BOOTSEL. */
bool CdcLog_BootselRequested(void);

/* Marks a BOOTSEL reboot request to be handled on the main superloop pass. */
void CdcLog_RequestBootsel(void);

#endif /* CDC_LOG_H */
