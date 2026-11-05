# Vendored: CMSIS device files for STM32G0

| | |
|---|---|
| Source | https://github.com/STMicroelectronics/cmsis_device_g0 |
| Tag | `v1.4.5` |
| Commit | `f576c24e123edf3332988ecd49512c0f35f85186` |
| Copied | 2026-11-04 |
| Licence | Apache-2.0 (`LICENSE.md`) |

## Contents

- `Include/stm32g0xx.h`, `Include/stm32g030xx.h`, `Include/system_stm32g0xx.h`
- `Source/Templates/system_stm32g0xx.c`
- `Source/Templates/gcc/startup_stm32g030xx.s`
- `LICENSE.md`

Trimmed on purpose: the device headers and startup files for every other G0 part
(G031 … G0C1), the `arm/` and `iar/` startup files, `_htmresc/` and the release notes.
`stm32g0xx.h` only includes the header for the selected part (`STM32G030xx`).

**Not edited.**
