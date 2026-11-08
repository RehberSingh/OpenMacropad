/* 4 x 4 key matrix (plan §9.3, pinouts.md). Rows PB10/PB11/PB14/PB15 are
 * push-pull outputs that idle HIGH; one at a time is driven LOW. Columns
 * PD0-PD3 have pull-ups and read LOW where a switch is closed (diode cathodes
 * face the rows). The driver always scans the full matrix and knows nothing
 * about presets. */
#ifndef MATRIX_H
#define MATRIX_H

#include <stdint.h>

/* Rows HIGH, columns as inputs with pull-ups. */
void Matrix_Init(void);

/* One full scan. Bit (row - 1) * 4 + (col - 1) set = switch closed. */
uint16_t Matrix_Scan(void);

#endif /* MATRIX_H */
