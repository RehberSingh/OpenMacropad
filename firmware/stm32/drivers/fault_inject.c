#include "fault_inject.h"

#include <stdbool.h>

#include "error_handler.h"

__attribute__((section(".fault_inject"))) volatile uint32_t g_fault_inject;

#ifdef NDEBUG

void FaultInject_AtInit(void)
{
}

void FaultInject_Poll(void)
{
}

#else

static bool take(uint32_t code)
{
    if (g_fault_inject != code) {
        return false;
    }
    g_fault_inject = 0u;
    return true;
}

void FaultInject_AtInit(void)
{
    if (take(FAULT_INJECT_INIT)) {
        Error_Handler();
    }
}

void FaultInject_Poll(void)
{
    if (take(FAULT_INJECT_HANG)) {
        for (;;) {
            /* interrupts keep running; only the watchdog refresh stops */
        }
    }
    if (take(FAULT_INJECT_ERROR)) {
        Error_Handler();
    }
}

#endif
