#ifndef HUB_DISPLAY_CONFIG_H
#define HUB_DISPLAY_CONFIG_H
/* ST7735R/S portrait defaults. Edit individual values here after the first hardware test.
 * Compiler overrides must preserve the SDK architecture flags. */
#ifndef HUB_LCD_SPI_HZ
#define HUB_LCD_SPI_HZ 12000000u
#endif
#ifndef HUB_LCD_LEFT_X_OFFSET
#define HUB_LCD_LEFT_X_OFFSET 0u
#endif
#ifndef HUB_LCD_LEFT_Y_OFFSET
#define HUB_LCD_LEFT_Y_OFFSET 0u
#endif
#ifndef HUB_LCD_RIGHT_X_OFFSET
#define HUB_LCD_RIGHT_X_OFFSET 0u
#endif
#ifndef HUB_LCD_RIGHT_Y_OFFSET
#define HUB_LCD_RIGHT_Y_OFFSET 0u
#endif
/* 0xC0 portrait RGB, 0xC8 portrait BGR; 0x00/0x08 rotates 180 degrees.
 * Green-tab modules commonly need X=2,Y=1 and BGR. No autodetection without MISO. */
#ifndef HUB_LCD_LEFT_MADCTL
#define HUB_LCD_LEFT_MADCTL 0x00u /* J6 mounted upside down: rotated 180 */
#endif
#ifndef HUB_LCD_RIGHT_MADCTL
#define HUB_LCD_RIGHT_MADCTL 0xC0u
#endif
#ifndef HUB_LCD_LEFT_INVERT
#define HUB_LCD_LEFT_INVERT 0
#endif
#ifndef HUB_LCD_RIGHT_INVERT
#define HUB_LCD_RIGHT_INVERT 0
#endif
#ifndef HUB_LCD_PALETTE
#define HUB_LCD_PALETTE 0u /* green=0, amber=1, blue=2, white=3 */
#endif
#ifndef HUB_LCD_TEST_PATTERN
#define HUB_LCD_TEST_PATTERN 0
#endif
#define HUB_DISPLAY_FRAME_MS    50u /* 20 fps budget; actual rate depends on SPI */
#define HUB_XP_SAVE_INTERVAL_MS 60000u
#define HUB_XP_QUIET_MS         2000u
#endif
