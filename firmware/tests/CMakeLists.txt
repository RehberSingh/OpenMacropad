cmake_minimum_required(VERSION 3.25)

# ---- Firmware version (firmware/VERSION, shared by every firmware project) ----
file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/../VERSION" FW_VERSION LIMIT_COUNT 1)
if(NOT FW_VERSION MATCHES "^([0-9]+)\\.([0-9]+)\\.([0-9]+)$")
    message(FATAL_ERROR "firmware/VERSION must be MAJOR.MINOR.PATCH, got '${FW_VERSION}'")
endif()
set(FW_VERSION_MAJOR ${CMAKE_MATCH_1})
set(FW_VERSION_MINOR ${CMAKE_MATCH_2})
set(FW_VERSION_PATCH ${CMAKE_MATCH_3})

project(macropad_tests VERSION ${FW_VERSION} LANGUAGES C)

# Shared and test code is strict, portable C11 (plan §5.2).
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

enable_testing()

# ---- Unity (vendored, default warnings) ----
add_library(unity STATIC third_party/unity/src/unity.c)
target_include_directories(unity SYSTEM PUBLIC third_party/unity/src)


# ---- Warning flags for first-party code ----
add_library(first_party_warnings INTERFACE)
if(MSVC)
    target_compile_options(first_party_warnings INTERFACE /W4 /WX)
else()
    target_compile_options(first_party_warnings INTERFACE -Wall -Wextra -Wpedantic -Werror)
endif()

# ---- Code under test, built with the host compiler ----
set(FIRMWARE_DIR "${CMAKE_CURRENT_LIST_DIR}/..")

# Wire protocol (firmware/shared), the same library the targets compile.
add_subdirectory("${FIRMWARE_DIR}/shared" shared)

# STM32 board and preset data (portable C, no HAL).
add_library(stm32_config STATIC
    "${FIRMWARE_DIR}/stm32/config/board_pins.c"
    "${FIRMWARE_DIR}/stm32/config/presets.c")
target_include_directories(stm32_config PUBLIC "${FIRMWARE_DIR}/stm32/config")
target_link_libraries(stm32_config PUBLIC macropad_protocol PRIVATE first_party_warnings)

# STM32 pure logic (firmware/stm32/core): no HAL, so it builds on the host.
add_library(stm32_core STATIC
    "${FIRMWARE_DIR}/stm32/core/controls.c"
    "${FIRMWARE_DIR}/stm32/core/debounce.c"
    "${FIRMWARE_DIR}/stm32/core/diag.c"
    "${FIRMWARE_DIR}/stm32/core/dip.c"
    "${FIRMWARE_DIR}/stm32/core/encoder_accum.c"
    "${FIRMWARE_DIR}/stm32/core/live_state.c"
    "${FIRMWARE_DIR}/stm32/core/pot_filter.c"
    "${FIRMWARE_DIR}/stm32/core/quadrature.c"
    "${FIRMWARE_DIR}/stm32/core/slave_link.c"
    "${FIRMWARE_DIR}/stm32/core/stack_watermark.c")
target_include_directories(stm32_core PUBLIC "${FIRMWARE_DIR}/stm32/core")
target_link_libraries(stm32_core PUBLIC stm32_config PRIVATE first_party_warnings)

# Hub pure logic (firmware/pico/core): no Pico SDK, so it builds on the host.
add_library(pico_core STATIC
    "${FIRMWARE_DIR}/pico/core/bus_monitor.c"
    "${FIRMWARE_DIR}/pico/core/midi_xlate.c"
    "${FIRMWARE_DIR}/pico/core/poll_sched.c"
    "${FIRMWARE_DIR}/pico/display/ui_state.c"
    "${FIRMWARE_DIR}/pico/display/ui_draw.c"
    "${FIRMWARE_DIR}/pico/display/ui_nv.c")
target_include_directories(pico_core PUBLIC "${FIRMWARE_DIR}/pico/core" "${FIRMWARE_DIR}/pico/config" "${FIRMWARE_DIR}/pico/display" "${FIRMWARE_DIR}/pico/assets")
target_link_libraries(pico_core PUBLIC macropad_protocol PRIVATE first_party_warnings)
if(NOT MSVC)
    target_link_libraries(pico_core PUBLIC m)
endif()
if(EXISTS "${FIRMWARE_DIR}/pico/assets/vaultboy_generated.h")
    target_compile_definitions(pico_core PRIVATE HUB_VAULTBOY_ASSET=1)
endif()

# macropad_add_test(<name> [SOURCES <file>...] [LIBRARIES <target>...])
# Builds <name>.c plus SOURCES into one executable and registers it with CTest.
function(macropad_add_test name)
    cmake_parse_arguments(PARSE_ARGV 1 arg "" "" "SOURCES;LIBRARIES")
    add_executable(${name} ${name}.c ${arg_SOURCES})
    target_link_libraries(${name} PRIVATE unity first_party_warnings ${arg_LIBRARIES})
    target_include_directories(${name} PRIVATE fakes)
    add_test(NAME ${name} COMMAND ${name})
endfunction()

# ---- Tests ----
macropad_add_test(test_crc16 LIBRARIES macropad_protocol)
macropad_add_test(test_frame LIBRARIES macropad_protocol)
macropad_add_test(test_request_parser LIBRARIES macropad_protocol)
macropad_add_test(test_response_parser LIBRARIES macropad_protocol)
macropad_add_test(test_rx_ring LIBRARIES macropad_protocol)
macropad_add_test(test_board_config LIBRARIES stm32_config)
macropad_add_test(test_presets LIBRARIES stm32_config)
macropad_add_test(test_dip LIBRARIES stm32_core)
macropad_add_test(test_debounce LIBRARIES stm32_core)
macropad_add_test(test_pot_filter LIBRARIES stm32_core)
macropad_add_test(test_quadrature LIBRARIES stm32_core)
macropad_add_test(test_encoder_accum LIBRARIES stm32_core)
macropad_add_test(test_controls LIBRARIES stm32_core)
macropad_add_test(test_live_state LIBRARIES stm32_core)
macropad_add_test(test_slave_link LIBRARIES stm32_core)
macropad_add_test(test_stack_watermark LIBRARIES stm32_core)
macropad_add_test(test_poll_sched LIBRARIES pico_core)
macropad_add_test(test_midi_xlate LIBRARIES pico_core)
macropad_add_test(test_bus_monitor LIBRARIES pico_core)
macropad_add_test(test_end_to_end LIBRARIES stm32_core pico_core)

# STM32 timebase driver on a fake HAL.
macropad_add_test(test_timebase SOURCES "${FIRMWARE_DIR}/stm32/drivers/timebase.c")
target_include_directories(test_timebase PRIVATE
    fakes/stm32_hal
    "${FIRMWARE_DIR}/stm32/drivers"
    "${FIRMWARE_DIR}/stm32/config")
add_test(NAME preset_lists_agree
         COMMAND "${CMAKE_COMMAND}" "-DSTM32_DIR=${FIRMWARE_DIR}/stm32"
                 -P "${FIRMWARE_DIR}/stm32/cmake/preset_list.cmake")

macropad_add_test(test_version)
target_compile_definitions(test_version PRIVATE
    FW_VERSION_STR="${FW_VERSION}"
    FW_VERSION_MAJOR=${FW_VERSION_MAJOR}
    FW_VERSION_MINOR=${FW_VERSION_MINOR}
    FW_VERSION_PATCH=${FW_VERSION_PATCH})

macropad_add_test(test_ui LIBRARIES pico_core)
macropad_add_test(test_ui_nv LIBRARIES pico_core)
add_executable(render_ui render_ui.c)
target_link_libraries(render_ui PRIVATE pico_core first_party_warnings)
