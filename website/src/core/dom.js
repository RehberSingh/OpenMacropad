// DOM element lookups used across the UI.

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

export const container = document.getElementById('canvas-container');
export const modelSelector = document.getElementById('model-selector');
export const prevModelBtn = document.getElementById('prev-model');
export const explodeToggleBtn = document.getElementById('explode-toggle');
export const nextModelBtn = document.getElementById('next-model');
export const colorTriggerBtns = Array.from(document.querySelectorAll('.color-trigger'));
export const colorArcEls = Array.from(document.querySelectorAll('.color-arc'));
export const colorToggleBtn = document.getElementById('color-toggle');
export const colorDropdownEl = document.getElementById('color-dropdown');
export const leftNavEl = document.getElementById('left-nav');
export const rightNavEl = document.getElementById('right-nav');
export const cameraPresetBtns = Array.from(document.querySelectorAll('.preset-btn'));
export const themeToggleBtn = document.getElementById('theme-toggle');
export const highlightToggleBtn = document.getElementById('highlight-toggle');
export const infoToggleBtn = document.getElementById('info-toggle');
export const explodeScrubberEl = document.getElementById('explode-scrubber');
export const explodeFillEl = document.getElementById('explode-fill');
export const explodeThumbEl = document.getElementById('explode-thumb');
export const infoPaneEl = document.getElementById('info-pane');
export const infoCloseBtn = document.getElementById('info-close-btn');
export const infoHeaderMetaEl = document.querySelector('.info-header-meta');
export const infoPaneScrollEl = document.getElementById('info-pane-scroll');
export const infoModuleTag = document.getElementById('info-module-tag');
export const infoModuleBadge = document.getElementById('info-module-badge');
export const infoModuleTitle = document.getElementById('info-module-title');
export const infoModuleSubtitle = document.getElementById('info-module-subtitle');
export const infoStatsGrid = document.getElementById('info-stats-grid');
export const infoSectionsList = document.getElementById('info-sections-list');
export const infoHighlightsList = document.getElementById('info-highlights-list');
export const infoTagsContainer = document.getElementById('info-tags-container');
export const layerCalloutsEl = document.getElementById('layer-callouts');
export const hubToggleBtn = document.getElementById('hub-toggle');
export const hubToggleStatusEl = document.getElementById('hub-toggle-status');
export const hubToggleActionEl = document.getElementById('hub-toggle-action');
export const hubLabelsEl = document.getElementById('hub-labels');
export const hubTrayEl = document.getElementById('hub-tray');
export const hubEmptyEl = document.getElementById('hub-empty');
export const loadingEl = document.getElementById('loading');
export const loadingBar = document.getElementById('loading-bar');
export const loadingText = document.getElementById('loading-text');
export const debugToggle = document.getElementById('debug-toggle');
export const debugPanel = document.getElementById('debug-panel');
export const debugParts = document.getElementById('debug-parts');
export const tooltip = document.getElementById('tooltip');
export const errorDisplay = document.getElementById('error-display');
export const settingsToggleBtn = document.getElementById('settings-toggle');
export const settingsEl = document.getElementById('settings');
export const settingsCloseBtn = document.getElementById('settings-close-btn');
export const settingsTabBtns = Array.from(document.querySelectorAll('.settings-tab'));
export const settingsPanelEls = Array.from(document.querySelectorAll('.settings-panel'));
export const settingSwitchInputs = Array.from(document.querySelectorAll('.settings-switch[data-setting]'));
