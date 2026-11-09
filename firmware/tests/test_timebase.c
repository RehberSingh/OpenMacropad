/* Microsecond timebase across TIM14 overflows (plan §7.2.5, §9.1), on the
 * fake HAL. The overflow count is static in timebase.c and carries over
 * between tests, so every expectation is relative to the current epoch. */
#include <stdbool.h>
#include <stdint.h>

#include "error_handler.h"
#include "stm32g0xx_hal.h"
#include "timebase.h"
#include "unity.h"

TIM_TypeDef fake_tim14;
uint32_t fake_primask;
void (*fake_pending_irq)(void);

static bool uart_irq_ran;
static uint32_t uart_irq_now;

void Error_Handler(void)
{
    TEST_FAIL_MESSAGE("Error_Handler called");
    for (;;) {
    }
}

/* What HAL_UART_RxCpltCallback does first: stamp the byte. */
static void uart_irq(void)
{
    uart_irq_ran = true;
    uart_irq_now = Timebase_NowUs();
}

/* Start of the current epoch, read with the counter at 0 and no overflow pending. */
static uint32_t epoch_start(void)
{
    fake_tim14.SR = 0u;
    fake_tim14.CNT = 0u;
    return Timebase_NowUs();
}

void setUp(void)
{
    fake_tim14 = (TIM_TypeDef){0};
    fake_primask = 0u;
    fake_pending_irq = NULL;
    uart_irq_ran = false;
    uart_irq_now = 0u;
    Timebase_Init();
}

void tearDown(void)
{
}

static void test_counts_within_an_epoch(void)
{
    const uint32_t epoch = epoch_start();
    fake_tim14.CNT = 0x1234u;
    TEST_ASSERT_EQUAL_UINT32(epoch + 0x1234u, Timebase_NowUs());
}

static void test_counts_pending_overflow_before_its_irq_runs(void)
{
    /* A higher-priority interrupt reads the time after the wrap, before the
     * TIM14 interrupt has run: the pending flag must still be counted. */
    const uint32_t epoch = epoch_start();
    fake_tim14.CNT = 5u;
    fake_tim14.SR = TIM_FLAG_UPDATE;
    TEST_ASSERT_EQUAL_UINT32(epoch + 0x10005u, Timebase_NowUs());

    Timebase_OnOverflowIrq();
    TEST_ASSERT_EQUAL_UINT32(epoch + 0x10005u, Timebase_NowUs());
}

static void test_uart_irq_during_overflow_irq_never_goes_back(void)
{
    /* STA-G-001: USART2 (priority 0) arrives while TIM14 (priority 1) is
     * handling the wrap. Its timestamp used to fall back ~65.5 ms. */
    const uint32_t epoch = epoch_start();
    fake_tim14.CNT = 0xFFF0u;
    const uint32_t before = Timebase_NowUs();

    fake_tim14.CNT = 5u;
    fake_tim14.SR = TIM_FLAG_UPDATE;
    fake_pending_irq = uart_irq;
    Timebase_OnOverflowIrq();

    TEST_ASSERT_TRUE(uart_irq_ran);
    TEST_ASSERT_TRUE((uint32_t)(uart_irq_now - before) < 0x8000u);
    TEST_ASSERT_EQUAL_UINT32(epoch + 0x10005u, uart_irq_now);
    TEST_ASSERT_EQUAL_UINT32(epoch + 0x10005u, Timebase_NowUs());
}

static void test_overflow_irq_without_flag_changes_nothing(void)
{
    const uint32_t epoch = epoch_start();
    fake_tim14.CNT = 10u;
    Timebase_OnOverflowIrq();
    TEST_ASSERT_EQUAL_UINT32(epoch + 10u, Timebase_NowUs());
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_counts_within_an_epoch);
    RUN_TEST(test_counts_pending_overflow_before_its_irq_runs);
    RUN_TEST(test_uart_irq_during_overflow_irq_never_goes_back);
    RUN_TEST(test_overflow_irq_without_flag_changes_nothing);
    return UNITY_END();
}
