# Reads and decodes the STM32G0 option bytes (FLASH_OPTR) through OpenOCD + ST-Link.
# Read-only: nothing is written to the chip.
#
#   cmake -DOPENOCD=<openocd executable> -P read_option_bytes.cmake
#
# Usually run through the `read-option-bytes` build target.

if(NOT OPENOCD)
    message(FATAL_ERROR "Pass -DOPENOCD=<path to openocd>")
endif()

# FLASH_OPTR: FLASH_R_BASE 0x40022000 + offset 0x20 (RM0454, stm32g030xx.h).
set(FLASH_OPTR_ADDR 0x40022020)

execute_process(
    COMMAND "${OPENOCD}"
        -f interface/stlink.cfg
        -f target/stm32g0x.cfg
        -c "init"
        -c "reset halt"
        -c "mdw ${FLASH_OPTR_ADDR}"
        -c "reset run"
        -c "shutdown"
    OUTPUT_VARIABLE ocd_out
    ERROR_VARIABLE ocd_err
    RESULT_VARIABLE ocd_rc)

string(REGEX MATCH "0x40022020: ([0-9a-fA-F]+)" _ "${ocd_out}\n${ocd_err}")
if(NOT CMAKE_MATCH_1)
    message(FATAL_ERROR "Could not read FLASH_OPTR (openocd exit ${ocd_rc}):\n${ocd_out}\n${ocd_err}")
endif()

math(EXPR optr "0x${CMAKE_MATCH_1}" OUTPUT_FORMAT HEXADECIMAL)
math(EXPR rdp "${optr} & 0xFF" OUTPUT_FORMAT HEXADECIMAL)
math(EXPR nboot_sel "(${optr} >> 24) & 1")
math(EXPR nboot1 "(${optr} >> 25) & 1")
math(EXPR nboot0 "(${optr} >> 26) & 1")

if(rdp STREQUAL "0xaa")
    set(rdp_text "level 0, no read protection")
elseif(rdp STREQUAL "0xcc")
    set(rdp_text "level 2, debug disabled for good")
else()
    set(rdp_text "level 1, read protection")
endif()

message("FLASH_OPTR = ${optr}")
message("  RDP       = ${rdp} (${rdp_text})")
message("  nBOOT_SEL = ${nboot_sel} (1: BOOT0 from nBOOT0 option bit, 0: from the PA14-BOOT0 pin)")
message("  nBOOT1    = ${nboot1}")
message("  nBOOT0    = ${nboot0}")
