#include "st7735.h"
#include "display_config.h"
#include "hub_pins.h"
#include "hardware/dma.h"
#include "hardware/gpio.h"
#include "hardware/spi.h"
#include "pico/time.h"
_Static_assert((HUB_LCD_LEFT_MADCTL & 0x20u) == 0 && (HUB_LCD_RIGHT_MADCTL & 0x20u) == 0,
               "128x160 renderer requires portrait MADCTL; use 0xC0 or 0x00, plus 0x08 for BGR");
_Static_assert(HUB_LCD_LEFT_X_OFFSET <= 4 && HUB_LCD_RIGHT_X_OFFSET <= 4 &&
                   HUB_LCD_LEFT_Y_OFFSET <= 2 && HUB_LCD_RIGHT_Y_OFFSET <= 2,
               "ST7735 128x160 viewport must fit in 132x162 RAM");
#define LCD_SPI spi0
static const unsigned cs[2] = {HUB_PIN_LCD_CS_LEFT, HUB_PIN_LCD_CS_RIGHT};
static const unsigned xoff[2] = {HUB_LCD_LEFT_X_OFFSET, HUB_LCD_RIGHT_X_OFFSET};
static const unsigned yoff[2] = {HUB_LCD_LEFT_Y_OFFSET, HUB_LCD_RIGHT_Y_OFFSET};
static const unsigned hz[2] = {HUB_LCD_SPI_HZ, HUB_LCD_RIGHT_SPI_HZ};
static int dma_channel;
static unsigned clocked = 2;
/* Only called with the SPI idle: every write below waits for it to drain. */
static void clock_for(unsigned screen)
{
    if (clocked != screen) {
        spi_set_baudrate(LCD_SPI, hz[screen]);
        clocked = screen;
    }
}
/* DMA reads SRAM only, so flash programming is safe even during a transfer. */
static uint8_t lines[2][128 * 8 * 2];
static void command(unsigned screen, uint8_t cmd, const uint8_t *data, size_t n)
{
    clock_for(screen);
    gpio_put(cs[screen], 0);
    gpio_put(HUB_PIN_LCD_DC, 0);
    spi_write_blocking(LCD_SPI, &cmd, 1);
    if (n) {
        gpio_put(HUB_PIN_LCD_DC, 1);
        spi_write_blocking(LCD_SPI, data, n);
    }
    gpio_put(cs[screen], 1);
}
static void byte_command(unsigned screen, uint8_t cmd, uint8_t arg)
{
    command(screen, cmd, &arg, 1);
}
void St7735_Init(void)
{
    const unsigned pins[] = {HUB_PIN_LCD_CS_LEFT, HUB_PIN_LCD_CS_RIGHT, HUB_PIN_LCD_DC,
                             HUB_PIN_LCD_RST};
    for (unsigned i = 0; i < 4; i++) {
        gpio_init(pins[i]);
        gpio_put(pins[i], 1);
        gpio_set_dir(pins[i], GPIO_OUT);
    }
    spi_init(LCD_SPI, HUB_LCD_SPI_HZ);
    spi_set_format(LCD_SPI, 8, SPI_CPOL_0, SPI_CPHA_0, SPI_MSB_FIRST);
    gpio_set_function(HUB_PIN_LCD_SCK, GPIO_FUNC_SPI);
    gpio_set_function(HUB_PIN_LCD_MOSI, GPIO_FUNC_SPI);
    gpio_put(HUB_PIN_LCD_RST, 0);
    sleep_ms(20);
    gpio_put(HUB_PIN_LCD_RST, 1);
    sleep_ms(150);
    for (unsigned s = 0; s < 2; s++) {
        command(s, 0x01, NULL, 0);
    }
    sleep_ms(150);
    for (unsigned s = 0; s < 2; s++) {
        command(s, 0x11, NULL, 0);
    }
    sleep_ms(500);
    for (unsigned s = 0; s < 2; s++) {
        const uint8_t rate[] = {1, 0x2c, 0x2d}, partial[] = {1, 0x2c, 0x2d, 1, 0x2c, 0x2d};
        const uint8_t power[] = {0xa2, 2, 0x84}, p3[] = {0x0a, 0}, p4[] = {0x8a, 0x2a},
                      p5[] = {0x8a, 0xee};
        command(s, 0xb1, rate, 3);
        command(s, 0xb2, rate, 3);
        command(s, 0xb3, partial, 6);
        byte_command(s, 0xb4, 7);
        command(s, 0xc0, power, 3);
        byte_command(s, 0xc1, 0xc5);
        command(s, 0xc2, p3, 2);
        command(s, 0xc3, p4, 2);
        command(s, 0xc4, p5, 2);
        byte_command(s, 0xc5, 0x0e);
        byte_command(s, 0x3a, 5);
        byte_command(s, 0x36, (uint8_t)(s ? HUB_LCD_RIGHT_MADCTL : HUB_LCD_LEFT_MADCTL));
        command(s, (s ? HUB_LCD_RIGHT_INVERT : HUB_LCD_LEFT_INVERT) ? 0x21 : 0x20, NULL, 0);
        command(s, 0x13, NULL, 0);
        sleep_ms(10);
        command(s, 0x29, NULL, 0);
    }
    sleep_ms(100);
    dma_channel = dma_claim_unused_channel(true);
    dma_channel_config cfg = dma_channel_get_default_config((unsigned)dma_channel);
    channel_config_set_transfer_data_size(&cfg, DMA_SIZE_8);
    channel_config_set_read_increment(&cfg, true);
    channel_config_set_write_increment(&cfg, false);
    channel_config_set_dreq(&cfg, spi_get_dreq(LCD_SPI, true));
    dma_channel_configure((unsigned)dma_channel, &cfg, &spi_get_hw(LCD_SPI)->dr, NULL, 0, false);
}
void St7735_Frame(unsigned screen, const UiFrame *frame, unsigned palette, bool blank)
{
    uint16_t colors[16];
    for (unsigned i = 0; i < 16; i++)
        colors[i] = blank ? 0 : Ui_Color(palette, i);
#if HUB_LCD_TEST_PATTERN
    const uint16_t diagnostic[5] = {0x0000, 0xf800, 0x07e0, 0x001f, 0xffff};
    for (unsigned i = 0; i < 5; i++)
        colors[i] = diagnostic[i];
#endif
    unsigned x = xoff[screen], y = yoff[screen];
    uint8_t col[] = {0, (uint8_t)x, 0, (uint8_t)(x + 127)},
            row[] = {0, (uint8_t)y, 0, (uint8_t)(y + 159)};
    command(screen, 0x2a, col, 4);
    command(screen, 0x2b, row, 4);
    gpio_put(cs[screen], 0);
    gpio_put(HUB_PIN_LCD_DC, 0);
    uint8_t cmd = 0x2c;
    spi_write_blocking(LCD_SPI, &cmd, 1);
    gpio_put(HUB_PIN_LCD_DC, 1);
    for (unsigned tile = 0; tile < 20; tile++) {
        uint8_t *dest = lines[tile % 2];
        unsigned first = tile * 128 * 8;
        for (unsigned i = 0; i < 128 * 8; i++) {
            unsigned p = first + i, shade = (frame->pixels[p / 2] >> ((p & 1u) * 4)) & 15u;
            uint16_t v = colors[shade];
            dest[i * 2] = (uint8_t)(v >> 8);
            dest[i * 2 + 1] = (uint8_t)v;
        }
        dma_channel_wait_for_finish_blocking((unsigned)dma_channel);
        dma_channel_set_read_addr((unsigned)dma_channel, dest, false);
        dma_channel_set_trans_count((unsigned)dma_channel, sizeof(lines[0]), true);
    }
    dma_channel_wait_for_finish_blocking((unsigned)dma_channel);
    while (spi_is_busy(LCD_SPI))
        tight_loop_contents();
    gpio_put(cs[screen], 1);
    /* NOP ends RAMWR, so a glitch on this screen's CS while the other screen
     * is streaming cannot write stray pixels into this screen's RAM. */
    command(screen, 0x00, NULL, 0);
#if HUB_LCD_TEST_PATTERN
    /* Blink inversion every frame: visible even if pixel writes are lost,
     * so a steady screen means the controller hears no commands at all. */
    static bool inverted[2];
    inverted[screen] = !inverted[screen];
    command(screen, inverted[screen] ? 0x21 : 0x20, NULL, 0);
#endif
}
