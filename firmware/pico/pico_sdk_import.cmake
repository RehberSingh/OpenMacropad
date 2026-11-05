# Points the build at the vendored pico-sdk (ADR 0007 §2).
# Unlike the SDK's own pico_sdk_import.cmake, this file never downloads anything
# and ignores any PICO_SDK_PATH in the environment, so every machine builds the
# same pinned SDK.

set(PICO_SDK_PATH "${CMAKE_CURRENT_LIST_DIR}/third_party/pico-sdk")
if(NOT EXISTS "${PICO_SDK_PATH}/pico_sdk_init.cmake")
    message(FATAL_ERROR "Vendored pico-sdk not found at ${PICO_SDK_PATH}")
endif()
set(PICO_SDK_PATH "${PICO_SDK_PATH}" CACHE PATH "Path to the vendored Raspberry Pi Pico SDK" FORCE)

include("${PICO_SDK_PATH}/pico_sdk_init.cmake")
