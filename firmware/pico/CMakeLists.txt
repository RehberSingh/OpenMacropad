cmake_minimum_required(VERSION 3.25)

# ---- Firmware version (firmware/VERSION, shared by every firmware project) ----
file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/../VERSION" FW_VERSION LIMIT_COUNT 1)
if(NOT FW_VERSION MATCHES "^([0-9]+)\\.([0-9]+)\\.([0-9]+)$")
    message(FATAL_ERROR "firmware/VERSION must be MAJOR.MINOR.PATCH, got '${FW_VERSION}'")
endif()
set(FW_VERSION_MAJOR ${CMAKE_MATCH_1})
set(FW_VERSION_MINOR ${CMAKE_MATCH_2})
set(FW_VERSION_PATCH ${CMAKE_MATCH_3})

# ---- Pico SDK (vendored, never fetched) ----
set(PICO_BOARD pico CACHE STRING "Target board (non-W Pico)")
include(pico_sdk_import.cmake)

project(macropad_hub VERSION ${FW_VERSION} LANGUAGES C CXX ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

pico_sdk_init()

# ---- Wire protocol (firmware/shared) ----
add_subdirectory("${CMAKE_CURRENT_LIST_DIR}/../shared" shared)

# ---- Hub firmware ----
set(HUB_SOURCES
    app/main.c
    core/bus_monitor.c
    core/midi_xlate.c
    core/poll_sched.c
    drivers/bus_uart.c
    drivers/cdc_log.c
    drivers/led.c
    drivers/usb_descriptors.c
    drivers/usb_midi.c
    drivers/watchdog.c
    drivers/display.c
    drivers/st7735.c
    drivers/progress_store.c
    display/ui_state.c
    display/ui_draw.c
    display/ui_nv.c
)

add_executable(hub ${HUB_SOURCES})
set_target_properties(hub PROPERTIES OUTPUT_NAME "macropad_hub_v${FW_VERSION}")

target_include_directories(hub PRIVATE config core drivers display assets)
target_compile_definitions(hub PRIVATE
    FW_VERSION_MAJOR=${FW_VERSION_MAJOR}
    FW_VERSION_MINOR=${FW_VERSION_MINOR}
    FW_VERSION_PATCH=${FW_VERSION_PATCH}
    FW_VERSION_STR="${FW_VERSION}"
)

# SDK libraries are INTERFACE libraries whose sources compile inside this target,
# so the strict warning flags go on first-party sources only.
set_source_files_properties(${HUB_SOURCES} PROPERTIES COMPILE_OPTIONS "-Wall;-Wextra;-Werror")

target_link_libraries(hub PRIVATE
    macropad_protocol
    pico_stdlib
    pico_unique_id
    hardware_irq
    hardware_sync
    hardware_uart
    hardware_watchdog
    pico_multicore
    pico_flash
    hardware_spi
    hardware_dma
    hardware_adc
    m
    tinyusb_device
)

option(MACROPAD_HUB_VAULTBOY "Use locally generated Vault Boy assets" ON)
if(MACROPAD_HUB_VAULTBOY)
    if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/assets/vaultboy_generated.h")
        message(FATAL_ERROR "Generate the local sprite: python3 ../tools/gen_display_assets.py --sprite /path/to/vaultboy-walk-preview.png ; or set MACROPAD_HUB_VAULTBOY=OFF for a placeholder")
    endif()
    target_compile_definitions(hub PRIVATE HUB_VAULTBOY_ASSET=1)
endif()
target_compile_definitions(hub PRIVATE PICO_CORE1_STACK_SIZE=4096)

option(MACROPAD_HUB_DISPLAY_DIAGNOSTIC "Show LCD color bars at 1 MHz SPI" OFF)
if(MACROPAD_HUB_DISPLAY_DIAGNOSTIC)
    target_compile_definitions(hub PRIVATE HUB_LCD_TEST_PATTERN=1 HUB_LCD_SPI_HZ=1000000u)
endif()


# Both stdio backends off: the default stdio UART is uart0 on GP0/GP1, which is
# unused on this PCB, and stdio USB brings descriptors that clash with
# the composite device (plan §10.2).
pico_enable_stdio_uart(hub 0)
pico_enable_stdio_usb(hub 0)

# Bench-only bus modes for the physical-layer measurement (Phase 3 task 3.1):
#   SILENT    the hub never transmits: measure the idle A-B voltage
#   TESTBYTE  the hub sends 0x00 then 0x55 every 1 ms: measure the 0 level and
#             the 0 -> 1 rise time on a scope
# Never flash these for normal use. Example:
#   cmake --preset hub-debug -DMACROPAD_HUB_BENCH=SILENT
set(MACROPAD_HUB_BENCH OFF CACHE STRING "Bench bus mode: OFF, SILENT or TESTBYTE")
set_property(CACHE MACROPAD_HUB_BENCH PROPERTY STRINGS OFF SILENT TESTBYTE)
if(MACROPAD_HUB_BENCH STREQUAL "SILENT")
    target_compile_definitions(hub PRIVATE HUB_BENCH_SILENT)
elseif(MACROPAD_HUB_BENCH STREQUAL "TESTBYTE")
    target_compile_definitions(hub PRIVATE HUB_BENCH_TESTBYTE)
elseif(NOT MACROPAD_HUB_BENCH STREQUAL "OFF")
    message(FATAL_ERROR "MACROPAD_HUB_BENCH must be OFF, SILENT or TESTBYTE")
endif()

pico_add_linker_script_override_path(hub "${CMAKE_CURRENT_LIST_DIR}/linker" FILES pico_flash_region.ld)
pico_add_extra_outputs(hub)

# ---- Size report after every build ----
get_filename_component(ARM_TOOLCHAIN_BIN "${CMAKE_C_COMPILER}" DIRECTORY)
find_program(ARM_SIZE arm-none-eabi-size HINTS "${ARM_TOOLCHAIN_BIN}" REQUIRED)
add_custom_command(TARGET hub POST_BUILD
    COMMAND "${ARM_SIZE}" "$<TARGET_FILE:hub>"
    VERBATIM)

# ---- flash: reboot a running hub (1200-baud touch / "bootsel") and load over USB ----
find_program(PICOTOOL_EXECUTABLE picotool)
set(HUB_FLASH_ARGS
    "${CMAKE_CURRENT_LIST_DIR}/../tools/flash_hub.py"
    --elf "$<TARGET_FILE:hub>")
if(PICOTOOL_EXECUTABLE)
    list(APPEND HUB_FLASH_ARGS --picotool "${PICOTOOL_EXECUTABLE}")
endif()
add_custom_target(flash
    COMMAND "${Python3_EXECUTABLE}" ${HUB_FLASH_ARGS}
    DEPENDS hub
    USES_TERMINAL
    VERBATIM)
