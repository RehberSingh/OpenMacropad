# Module preset names, read from the descriptors in config/presets.c (the one
# hand-written list, in preset-number order), and checked against the configure
# presets in CMakePresets.json so the three can never drift apart.
#
# include() it and call macropad_preset_names(<out_var>), or run it as a check:
#   cmake -DSTM32_DIR=<firmware/stm32> -P preset_list.cmake

function(macropad_preset_names out_var stm32_dir)
    file(STRINGS "${stm32_dir}/config/presets.c" name_lines REGEX "\\.name = \"[a-z0-9_]+\"")
    set(names "")
    foreach(line IN LISTS name_lines)
        string(REGEX MATCH "\"([a-z0-9_]+)\"" _ "${line}")
        list(APPEND names "${CMAKE_MATCH_1}")
    endforeach()
    list(LENGTH names count)
    if(count EQUAL 0)
        message(FATAL_ERROR "No preset descriptors found in ${stm32_dir}/config/presets.c")
    endif()

    # Every numeric MODULE_PRESET in CMakePresets.json must name the matching descriptor.
    file(READ "${stm32_dir}/CMakePresets.json" json)
    string(JSON preset_total LENGTH "${json}" configurePresets)
    math(EXPR last "${preset_total} - 1")
    set(seen "")
    foreach(i RANGE ${last})
        string(JSON number ERROR_VARIABLE no_number
               GET "${json}" configurePresets ${i} cacheVariables MODULE_PRESET)
        if(no_number OR NOT number MATCHES "^[1-9][0-9]*$")
            continue()
        endif()
        string(JSON name GET "${json}" configurePresets ${i} name)
        math(EXPR index "${number} - 1")
        if(number GREATER count)
            message(FATAL_ERROR "CMakePresets.json: preset '${name}' has MODULE_PRESET ${number}, "
                                "but config/presets.c only defines ${count} presets")
        endif()
        list(GET names ${index} expected)
        if(NOT name STREQUAL expected)
            message(FATAL_ERROR "CMakePresets.json: MODULE_PRESET ${number} is named '${name}', "
                                "config/presets.c calls it '${expected}'")
        endif()
        list(APPEND seen ${number})
    endforeach()
    foreach(number RANGE 1 ${count})
        if(NOT number IN_LIST seen)
            math(EXPR index "${number} - 1")
            list(GET names ${index} missing)
            message(FATAL_ERROR "CMakePresets.json has no configure preset for "
                                "'${missing}' (MODULE_PRESET ${number})")
        endif()
    endforeach()

    set(${out_var} "${names}" PARENT_SCOPE)
endfunction()

if(CMAKE_SCRIPT_MODE_FILE STREQUAL CMAKE_CURRENT_LIST_FILE)
    if(NOT STM32_DIR)
        message(FATAL_ERROR "Pass -DSTM32_DIR=<firmware/stm32>")
    endif()
    macropad_preset_names(names "${STM32_DIR}")
    message("Preset lists agree: ${names}")
endif()
