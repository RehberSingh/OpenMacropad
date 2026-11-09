/* Board description for the unified module PCB (pinouts.md, ADR 0004/0006).
 * The only place pins exist. Everything here is portable data (port letter,
 * pin number, mode, pull, active level, AF number), so host tests can check it
 * against pinouts.md; drivers convert it to HAL types. */
#ifndef BOARD_PINS_H
#define BOARD_PINS_H

#include <stdint.h>

/* ---- Pins ---- */

typedef enum {
    PIN_MODE_INPUT = 0, /* GPIO input (also EXTI inputs) */
    PIN_MODE_OUTPUT,    /* GPIO push-pull output */
    PIN_MODE_AF,        /* alternate function, see af */
    PIN_MODE_ANALOG     /* ADC input */
} PinMode;

typedef enum { PIN_PULL_NONE = 0, PIN_PULL_UP, PIN_PULL_DOWN } PinPull;

typedef enum {
    PIN_ACTIVE_NONE = 0, /* not a logic-level signal (bus, analog, quadrature) */
    PIN_ACTIVE_HIGH,
    PIN_ACTIVE_LOW
} PinActive;

#define PIN_AF_NONE 0xFFu

/* Enc3A is PA9 (TIM1_CH2) routed to the PA11 pad: SYSCFG PA11_RMP must be set
 * before GPIO init (ADR 0004 amendment, R12). */
#define PIN_FLAG_PA11_REMAP 0x01u

typedef struct {
    char port;      /* 'A', 'B', 'C', 'D' or 'F' */
    uint8_t pin;    /* 0-15 */
    uint8_t mode;   /* PinMode */
    uint8_t pull;   /* PinPull */
    uint8_t active; /* PinActive */
    uint8_t af;     /* AF number, or PIN_AF_NONE */
    uint8_t flags;  /* PIN_FLAG_* */
} BoardPin;

typedef enum {
    BOARD_PIN_BUS_TX = 0, /* PA2, USART2_TX. Must never idle LOW (ADR 0005). */
    BOARD_PIN_BUS_RX,     /* PA3, USART2_RX, pull-up */
    BOARD_PIN_LED_RED,    /* PB5, active-high */
    BOARD_PIN_LED_GREEN,  /* PF1, active-high */
    BOARD_PIN_LED_YELLOW, /* PC13, active-high, limited drive */
    BOARD_PIN_DIP0,       /* PB6, DIP switch 1 (weight 1), active-low */
    BOARD_PIN_DIP1,       /* PB7, switch 2 (weight 2) */
    BOARD_PIN_DIP2,       /* PB8, switch 3 (weight 4) */
    BOARD_PIN_DIP3,       /* PB9, switch 4 (weight 8) */
    BOARD_PIN_ROW1,       /* PB10, matrix row, driven LOW to scan */
    BOARD_PIN_ROW2,       /* PB11 */
    BOARD_PIN_ROW3,       /* PB14 */
    BOARD_PIN_ROW4,       /* PB15 */
    BOARD_PIN_COL1,       /* PD0, matrix column, pull-up, LOW = pressed */
    BOARD_PIN_COL2,       /* PD1 */
    BOARD_PIN_COL3,       /* PD2 */
    BOARD_PIN_COL4,       /* PD3 */
    BOARD_PIN_ENC1_A,     /* PB2, EXTI2 */
    BOARD_PIN_ENC1_B,     /* PB1, EXTI1 */
    BOARD_PIN_ENC2_A,     /* PC7, TIM3_CH2 */
    BOARD_PIN_ENC2_B,     /* PC6, TIM3_CH1 */
    BOARD_PIN_ENC3_A,     /* PA9 on the PA11 pad, TIM1_CH2 */
    BOARD_PIN_ENC3_B,     /* PA8, TIM1_CH1 */
    BOARD_PIN_ENC4_A,     /* PB4, EXTI4 */
    BOARD_PIN_ENC4_B,     /* PB3, EXTI3 */
    BOARD_PIN_POT1,       /* PA0, ADC1_IN0 */
    BOARD_PIN_POT2,       /* PA1, ADC1_IN1 */
    BOARD_PIN_POT3,       /* PA4, ADC1_IN4 */
    BOARD_PIN_POT4,       /* PA5, ADC1_IN5 */
    BOARD_PIN_FADER1,     /* PB0, ADC1_IN8 */
    BOARD_PIN_FADER2,     /* PA7, ADC1_IN7 */
    BOARD_PIN_FADER3,     /* PA6, ADC1_IN6 */
    BOARD_PIN_COUNT
} BoardPinRole;

extern const BoardPin g_board_pins[BOARD_PIN_COUNT];

/* ---- Encoders (plan §4.4) ---- */

typedef enum {
    ENC_BACKEND_EXTI = 0, /* both edges of A and B, software quadrature table */
    ENC_BACKEND_TIM1,     /* TIM1 hardware encoder mode */
    ENC_BACKEND_TIM3      /* TIM3 hardware encoder mode */
} EncoderBackend;

typedef enum {
    BOARD_ENC1 = 0, /* leftmost in the top row */
    BOARD_ENC2,
    BOARD_ENC3,
    BOARD_ENC4,
    BOARD_ENCODER_COUNT
} BoardEncoderId;

/* Backends are macros so the plan §7.3 checks can run at compile time. */
#define BOARD_ENC1_BACKEND ENC_BACKEND_EXTI
#define BOARD_ENC2_BACKEND ENC_BACKEND_TIM3
#define BOARD_ENC3_BACKEND ENC_BACKEND_TIM1
#define BOARD_ENC4_BACKEND ENC_BACKEND_EXTI

/* Alps EC11E18244AU: 2 quadrature counts per detent (ADR 0002). */
#define ENC_COUNTS_PER_DETENT 2u

typedef struct {
    uint8_t pin_a;   /* BoardPinRole */
    uint8_t pin_b;   /* BoardPinRole */
    uint8_t backend; /* EncoderBackend */
    uint8_t invert;  /* 1: flip direction so clockwise is positive. TBD until the Phase 6 bench. */
} BoardEncoder;

extern const BoardEncoder g_board_encoders[BOARD_ENCODER_COUNT];

/* ---- Analog inputs ---- */

typedef enum {
    BOARD_POT1 = 0, /* bottom row, leftmost */
    BOARD_POT2,
    BOARD_POT3,
    BOARD_POT4,
    BOARD_FADER1, /* physical row 2 */
    BOARD_FADER2, /* physical row 3 */
    BOARD_FADER3, /* physical row 4 (bottom) */
    BOARD_ANALOG_COUNT
} BoardAnalogId;

/* ADC1 channels that exist on the board: the size of the ADC DMA buffer. */
#define BOARD_ADC_CHANNEL_COUNT 7u

typedef struct {
    uint8_t pin;         /* BoardPinRole */
    uint8_t adc_channel; /* ADC1_INx */
} BoardAnalog;

extern const BoardAnalog g_board_analog[BOARD_ANALOG_COUNT];

#endif /* BOARD_PINS_H */
