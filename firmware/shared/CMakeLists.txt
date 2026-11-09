# Wire protocol library: the one definition of the frame format, compiled by the
# stm32, pico and tests projects with their own compilers (plan §6).
# Strict, portable C11 on every compiler (plan §5.2).

add_library(macropad_protocol STATIC
    protocol/crc16.c
    protocol/frame.c
    protocol/request_parser.c
    protocol/response_parser.c
    protocol/rx_ring.c
)
target_include_directories(macropad_protocol PUBLIC protocol)
set_target_properties(macropad_protocol PROPERTIES
    C_STANDARD 11
    C_STANDARD_REQUIRED ON
    C_EXTENSIONS OFF)

if(MSVC)
    target_compile_options(macropad_protocol PRIVATE /W4 /WX)
else()
    target_compile_options(macropad_protocol PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
