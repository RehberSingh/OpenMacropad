/* The preset this firmware image is built for. MODULE_PRESET comes from the
 * module_preset.h that CMake generates into the build tree (plan §7.3). */
#ifndef ACTIVE_PRESET_H
#define ACTIVE_PRESET_H

#include "module_preset.h"
#include "presets.h"

#if MODULE_PRESET == 1
#define ACTIVE_PRESET (&g_preset_keys16)
#elif MODULE_PRESET == 2
#define ACTIVE_PRESET (&g_preset_keys12_enc4)
#elif MODULE_PRESET == 3
#define ACTIVE_PRESET (&g_preset_keys12_pot4)
#elif MODULE_PRESET == 4
#define ACTIVE_PRESET (&g_preset_keys8_fader1_enc4)
#elif MODULE_PRESET == 5
#define ACTIVE_PRESET (&g_preset_enc4_fader3)
#elif MODULE_PRESET == 6
#define ACTIVE_PRESET (&g_preset_keys8_pot4_enc4)
#else
#error "Unknown MODULE_PRESET: add the preset to presets.c and active_preset.h"
#endif

#endif /* ACTIVE_PRESET_H */
