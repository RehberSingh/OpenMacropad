/* Debug log over the USB CDC interface. Lines are dropped while no host
 * terminal is connected, so logging never blocks the superloop. */
#ifndef CDC_LOG_H
#define CDC_LOG_H

/* Writes one line and appends "\r\n". Drops it if the port is closed or full. */
void CdcLog_Line(const char *line);

#endif /* CDC_LOG_H */
