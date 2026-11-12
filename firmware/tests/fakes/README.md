# Test fakes

Helpers shared by the host tests. This folder is on every test's include path.

- `test_rng.h` – a seedable random number generator that gives the same sequence
  on every OS and compiler, for the fuzz tests.
- `fake_traffic.h` – random but valid module replies for the parser tests.
- `stm32_hal/stm32g0xx_hal.h` – a stand-in for the STM32 HAL with just enough of
  TIM14 and the interrupt mask to run `drivers/timebase.c` on the host.
