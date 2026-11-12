# Toolchain file: Arm GNU Toolchain (arm-none-eabi-gcc) for the STM32G030 (Cortex-M0+).
#
# The compiler is found on PATH. To use a toolchain that is not on PATH, set
# ARM_TOOLCHAIN_DIR to its install directory (the folder holding bin/, or bin/ itself):
#   cmake --preset keys16 -DARM_TOOLCHAIN_DIR=<path>
# find_program adds the .exe suffix on Windows, so no path is hard-coded.

set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR arm)

# Compiler checks build a static library: a bare-metal executable cannot link
# without the linker script.
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

set(ARM_TOOLCHAIN_DIR "" CACHE PATH "Arm GNU Toolchain install directory (empty: search PATH)")
list(APPEND CMAKE_TRY_COMPILE_PLATFORM_VARIABLES ARM_TOOLCHAIN_DIR)

if(ARM_TOOLCHAIN_DIR)
    find_program(ARM_GCC arm-none-eabi-gcc
        HINTS "${ARM_TOOLCHAIN_DIR}/bin" "${ARM_TOOLCHAIN_DIR}"
        NO_DEFAULT_PATH REQUIRED)
else()
    find_program(ARM_GCC arm-none-eabi-gcc REQUIRED)
endif()

get_filename_component(ARM_TOOLCHAIN_BIN "${ARM_GCC}" DIRECTORY)
find_program(ARM_OBJCOPY arm-none-eabi-objcopy HINTS "${ARM_TOOLCHAIN_BIN}" NO_DEFAULT_PATH REQUIRED)
find_program(ARM_SIZE arm-none-eabi-size HINTS "${ARM_TOOLCHAIN_BIN}" NO_DEFAULT_PATH REQUIRED)
find_program(ARM_LD arm-none-eabi-ld HINTS "${ARM_TOOLCHAIN_BIN}" NO_DEFAULT_PATH REQUIRED)

set(CMAKE_C_COMPILER "${ARM_GCC}")
set(CMAKE_ASM_COMPILER "${ARM_GCC}")
set(CMAKE_OBJCOPY "${ARM_OBJCOPY}" CACHE FILEPATH "objcopy for the Arm GNU Toolchain")
set(CMAKE_SIZE "${ARM_SIZE}" CACHE FILEPATH "size for the Arm GNU Toolchain")

set(ARM_CPU_FLAGS "-mcpu=cortex-m0plus -mthumb")

set(CMAKE_C_FLAGS_INIT "${ARM_CPU_FLAGS} -ffunction-sections -fdata-sections")
set(CMAKE_ASM_FLAGS_INIT "${ARM_CPU_FLAGS} -x assembler-with-cpp")
# No nosys.specs: nothing may need syscalls, so a stray printf fails the link (plan §7.2.7).
set(CMAKE_EXE_LINKER_FLAGS_INIT "${ARM_CPU_FLAGS} --specs=nano.specs -Wl,--gc-sections")

# binutils >= 2.39 warns that the flash segment is RWX: the init/fini arrays are
# writable section types sharing it with code. Harmless without an MMU. ST's fix,
# the READONLY keyword, breaks binutils < 2.38 (e.g. Ubuntu 22.04's GCC 10), so the
# linker script stays portable and the warning is silenced where the option exists.
execute_process(COMMAND "${ARM_LD}" --version OUTPUT_VARIABLE ARM_LD_VERSION_TEXT ERROR_QUIET)
if(ARM_LD_VERSION_TEXT MATCHES "\\) ([0-9]+\\.[0-9]+)" AND CMAKE_MATCH_1 VERSION_GREATER_EQUAL 2.39)
    string(APPEND CMAKE_EXE_LINKER_FLAGS_INIT " -Wl,--no-warn-rwx-segments")
endif()

# Release keeps -g: debug info stays in the ELF only (not in flash) and lets GDB
# read the diag counters over SWD (ADR 0007 §3).
# Set outright, not through the *_INIT variables: CMake appends its GNU defaults
# to those (-g for Debug, -O3 -DNDEBUG for Release) and the last option wins,
# which turned -Os into -O3 and -g3 into -g. FORCE also corrects existing build trees.
set(CMAKE_C_FLAGS_DEBUG "-Og -g3" CACHE STRING "C flags for Debug builds" FORCE)
set(CMAKE_C_FLAGS_RELEASE "-Os -g -DNDEBUG" CACHE STRING "C flags for Release builds" FORCE)
set(CMAKE_ASM_FLAGS_DEBUG "-g3" CACHE STRING "ASM flags for Debug builds" FORCE)
set(CMAKE_ASM_FLAGS_RELEASE "-g" CACHE STRING "ASM flags for Release builds" FORCE)

set(CMAKE_EXECUTABLE_SUFFIX_C ".elf")
set(CMAKE_EXECUTABLE_SUFFIX_ASM ".elf")

set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE ONLY)
