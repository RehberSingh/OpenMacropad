cmake_minimum_required(VERSION 3.25)

# ---- Firmware version (firmware/VERSION, shared by every firmware project) ----
file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/../VERSION" FW_VERSION LIMIT_COUNT 1)
if(NOT FW_VERSION MATCHES "^([0-9]+)\\.([0-9]+)\\.([0-9]+)$")
    message(FATAL_ERROR "firmware/VERSION must be MAJOR.MINOR.PATCH, got '${FW_VERSION}'")
endif()
set(FW_VERSION_MAJOR ${CMAKE_MATCH_1})
set(FW_VERSION_MINOR ${CMAKE_MATCH_2})
set(FW_VERSION_PATCH ${CMAKE_MATCH_3})

project(macropad_stm32 VERSION ${FW_VERSION} LANGUAGES C ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS ON) # gnu11 on target code (plan §5.2)

# ---- Preset selection (plan §7.3) ----
# Preset numbers 1..N map to the descriptor names in config/presets.c, in order.
# Configuring fails if CMakePresets.json disagrees with them.
# "all" builds every preset in one tree (used by the all-presets workflow).
include(cmake/preset_list.cmake)
macropad_preset_names(MODULE_PRESET_NAMES "${CMAKE_CURRENT_LIST_DIR}")
list(LENGTH MODULE_PRESET_NAMES MODULE_PRESET_COUNT)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    config/presets.c CMakePresets.json)
set(MODULE_PRESET "" CACHE STRING "Module preset: 1-${MODULE_PRESET_COUNT}, or all")

if(MODULE_PRESET STREQUAL "all")
    foreach(preset_number RANGE 1 ${MODULE_PRESET_COUNT})
        list(APPEND PRESETS_TO_BUILD ${preset_number})
    endforeach()
elseif(MODULE_PRESET MATCHES "^[1-9][0-9]*$" AND MODULE_PRESET LESS_EQUAL MODULE_PRESET_COUNT)
    set(PRESETS_TO_BUILD ${MODULE_PRESET})
else()
    message(FATAL_ERROR "MODULE_PRESET must be 1-${MODULE_PRESET_COUNT} or all, got '${MODULE_PRESET}'. "
                        "Use a configure preset, e.g. cmake --preset keys16")
endif()

# ---- Vendored HAL + CMSIS (warnings relaxed, never edited) ----
set(HAL_DIR "${CMAKE_CURRENT_LIST_DIR}/third_party/STM32G0xx_HAL_Driver")
set(CMSIS_DIR "${CMAKE_CURRENT_LIST_DIR}/third_party/CMSIS")
set(CMSIS_DEVICE_DIR "${CMSIS_DIR}/Device/ST/STM32G0xx")

# Only the modules enabled in config/stm32g0xx_hal_conf.h (plan §7.2.11).
set(HAL_MODULES
    hal hal_adc hal_adc_ex hal_cortex hal_dma hal_dma_ex hal_exti hal_flash hal_flash_ex
    hal_gpio hal_iwdg hal_pwr hal_pwr_ex hal_rcc hal_rcc_ex hal_tim hal_tim_ex hal_uart
    hal_uart_ex)
list(TRANSFORM HAL_MODULES PREPEND "${HAL_DIR}/Src/stm32g0xx_")
list(TRANSFORM HAL_MODULES APPEND ".c")

# OBJECT library: every object reaches the linker, so the vector table in the
# startup file is never dropped the way an unreferenced archive member would be.
add_library(stm32_vendor OBJECT
    ${HAL_MODULES}
    "${CMSIS_DEVICE_DIR}/Source/Templates/system_stm32g0xx.c"
    "${CMSIS_DEVICE_DIR}/Source/Templates/gcc/startup_stm32g030xx.s"
)
target_compile_definitions(stm32_vendor PUBLIC STM32G030xx USE_HAL_DRIVER)
target_include_directories(stm32_vendor PUBLIC config)
target_include_directories(stm32_vendor SYSTEM PUBLIC
    "${HAL_DIR}/Inc"
    "${CMSIS_DEVICE_DIR}/Include"
    "${CMSIS_DIR}/Core/Include"
)

# ---- Wire protocol (firmware/shared) ----
add_subdirectory("${CMAKE_CURRENT_LIST_DIR}/../shared" shared)

# ---- First-party firmware ----
set(FIRMWARE_SOURCES
    app/main.c
    config/board_pins.c
    config/presets.c
    core/controls.c
    core/debounce.c
    core/diag.c
    core/dip.c
    core/encoder_accum.c
    core/live_state.c
    core/pot_filter.c
    core/quadrature.c
    core/slave_link.c
    core/stack_watermark.c
    drivers/adc_input.c
    drivers/bus_tx.c
    drivers/clock.c
    drivers/dip_input.c
    drivers/encoder_exti.c
    drivers/encoder_tim.c
    drivers/error_handler.c
    drivers/fault_inject.c
    drivers/gpio_map.c
    drivers/irq_handlers.c
    drivers/led.c
    drivers/matrix.c
    drivers/reset_cause.c
    drivers/rs485.c
    drivers/stack_paint.c
    drivers/timebase.c
    drivers/watchdog.c
)

set(LINKER_SCRIPT "${CMAKE_CURRENT_LIST_DIR}/linker/STM32G030C8TX_FLASH.ld")

# Bench-only instrumentation (task 3.4): the yellow LED pin toggles on every RX
# interrupt instead of blipping per reply. Never enable it for normal use:
#   cmake --preset keys16 -DMACROPAD_BENCH_PROBES=ON
option(MACROPAD_BENCH_PROBES "Toggle the yellow LED on every bus RX interrupt" OFF)

foreach(preset_number IN LISTS PRESETS_TO_BUILD)
    math(EXPR preset_index "${preset_number} - 1")
    list(GET MODULE_PRESET_NAMES ${preset_index} preset_name)

    set(fw_target "macropad_${preset_name}")
    set(fw_output "macropad_${preset_name}_v${FW_VERSION}")
    set(gen_dir "${CMAKE_CURRENT_BINARY_DIR}/generated/${preset_name}")

    # The preset header goes into the build tree, never the source tree (plan §7.3).
    set(MODULE_PRESET_NUMBER ${preset_number})
    set(MODULE_PRESET_NAME ${preset_name})
    configure_file(config/module_preset.h.in "${gen_dir}/module_preset.h" @ONLY)

    add_executable(${fw_target} ${FIRMWARE_SOURCES})
    set_target_properties(${fw_target} PROPERTIES
        OUTPUT_NAME "${fw_output}"
        LINK_DEPENDS "${LINKER_SCRIPT}")
    target_include_directories(${fw_target} PRIVATE "${gen_dir}" config core drivers)
    target_compile_definitions(${fw_target} PRIVATE FW_VERSION_STR="${FW_VERSION}")
    if(MACROPAD_BENCH_PROBES)
        target_compile_definitions(${fw_target} PRIVATE MACROPAD_BENCH_PROBES)
    endif()
    target_compile_options(${fw_target} PRIVATE -Wall -Wextra -Werror)
    target_link_libraries(${fw_target} PRIVATE stm32_vendor macropad_protocol)
    target_link_options(${fw_target} PRIVATE
        "-T${LINKER_SCRIPT}"
        "-Wl,-Map=${CMAKE_CURRENT_BINARY_DIR}/$<CONFIG>/${fw_output}.map"
        "-Wl,--print-memory-usage")

    # .hex + .bin next to the .elf, then the size report.
    add_custom_command(TARGET ${fw_target} POST_BUILD
        COMMAND "${CMAKE_OBJCOPY}" -O ihex "$<TARGET_FILE:${fw_target}>"
                "$<TARGET_FILE_DIR:${fw_target}>/${fw_output}.hex"
        COMMAND "${CMAKE_OBJCOPY}" -O binary "$<TARGET_FILE:${fw_target}>"
                "$<TARGET_FILE_DIR:${fw_target}>/${fw_output}.bin"
        COMMAND "${CMAKE_SIZE}" "$<TARGET_FILE:${fw_target}>"
        BYPRODUCTS
            "${CMAKE_CURRENT_BINARY_DIR}/$<CONFIG>/${fw_output}.hex"
            "${CMAKE_CURRENT_BINARY_DIR}/$<CONFIG>/${fw_output}.bin"
            "${CMAKE_CURRENT_BINARY_DIR}/$<CONFIG>/${fw_output}.map"
        VERBATIM)
endforeach()

# ---- Flashing and option bytes (ST-Link + OpenOCD), single-preset trees only ----
if(NOT MODULE_PRESET STREQUAL "all")
    find_program(OPENOCD_EXECUTABLE openocd DOC "OpenOCD executable (xPack OpenOCD >= 0.12)")

    if(OPENOCD_EXECUTABLE)
        add_custom_target(flash
            COMMAND "${OPENOCD_EXECUTABLE}"
                -f interface/stlink.cfg
                -f target/stm32g0x.cfg
                -c "program $<TARGET_FILE:${fw_target}> verify reset exit"
            DEPENDS ${fw_target}
            USES_TERMINAL
            VERBATIM)
        # Phase 7 bench: write a fault code (drivers/fault_inject.h) into the
        # running module over SWD. Debug images act on it, Release images
        # ignore it. fault-init resets the chip so init meets the code. Writing
        # DHCSR last drops OpenOCD's debug enable, which outlives the session,
        # so a Debug image's Error_Handler breakpoint falls through to the red
        # strobe instead of halting a core no debugger is watching.
        set(FAULT_INJECT_ADDRESS 0x20000020) # FAULT_INJECT_ADDRESS
        set(FAULT_CODE_hang 0x48414E47)      # FAULT_INJECT_HANG
        set(FAULT_CODE_error 0x4552524F)     # FAULT_INJECT_ERROR
        set(FAULT_CODE_init 0x494E4954)      # FAULT_INJECT_INIT
        set(FAULT_RESET_hang "")
        set(FAULT_RESET_error "")
        set(FAULT_RESET_init -c "reset run")
        foreach(fault hang error init)
            add_custom_target(fault-${fault}
                COMMAND "${OPENOCD_EXECUTABLE}"
                    -f interface/stlink.cfg
                    -f target/stm32g0x.cfg
                    -c "init"
                    -c "mww ${FAULT_INJECT_ADDRESS} ${FAULT_CODE_${fault}}"
                    ${FAULT_RESET_${fault}}
                    -c "mww 0xE000EDF0 0xA05F0000"
                    -c "shutdown"
                USES_TERMINAL
                VERBATIM)
        endforeach()
        add_custom_target(read-option-bytes
            COMMAND "${CMAKE_COMMAND}" "-DOPENOCD=${OPENOCD_EXECUTABLE}"
                -P "${CMAKE_CURRENT_LIST_DIR}/cmake/read_option_bytes.cmake"
            USES_TERMINAL
            VERBATIM)
    else()
        foreach(ocd_target flash read-option-bytes fault-hang fault-error fault-init)
            add_custom_target(${ocd_target}
                COMMAND "${CMAKE_COMMAND}" -E echo
                    "OpenOCD not found: put it on PATH or set OPENOCD_EXECUTABLE"
                COMMAND "${CMAKE_COMMAND}" -E false
                VERBATIM)
        endforeach()
    endif()
endif()
