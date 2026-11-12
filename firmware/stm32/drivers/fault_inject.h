/* Debug-build fault injection for the Phase 7 bench gate: a forced hang
 * (watchdog test) and a provoked Error_Handler (error-handling test).
 *
 * A debugger writes one of the FAULT_INJECT_* codes into g_fault_inject over
 * SWD while the core runs; the fault-* build targets do it with OpenOCD. The
 * word sits at FAULT_INJECT_ADDRESS, right after LiveState, in RAM the startup
 * code never clears, so a code written just before a reset survives it. A
 * code is cleared when it is acted on, so the module comes back normally after
 * the reset it causes. Release builds keep the word (writing it is harmless)
 * but never read it. */
#ifndef FAULT_INJECT_H
#define FAULT_INJECT_H

#include <stdint.h>

#define FAULT_INJECT_ADDRESS 0x20000020u /* checked by the linker script */

#define FAULT_INJECT_HANG  0x48414E47u /* "HANG": the superloop stops, the IWDG must reset */
#define FAULT_INJECT_ERROR 0x4552524Fu /* "ERRO": Error_Handler from the superloop */
#define FAULT_INJECT_INIT  0x494E4954u /* "INIT": Error_Handler during init; write, then reset */

extern volatile uint32_t g_fault_inject;

/* Acts on FAULT_INJECT_INIT. Called once during init, after the bus driver
 * has taken PA2 and before the IWDG starts. */
void FaultInject_AtInit(void);

/* Acts on FAULT_INJECT_HANG and FAULT_INJECT_ERROR. Called every superloop pass. */
void FaultInject_Poll(void);

#endif /* FAULT_INJECT_H */
