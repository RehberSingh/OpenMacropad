// Shared mutable state written from more than one module.

export const state = {
  // models/carousel.js
  hasFramedOnce: false,
  // models/carousel.js
  activeTransitionTween: null,
  modelLoadEpoch: 0,
  urlLoadEpoch: 0,
  // models/preload.js
  loader: null,
  modelsReady: false,
  modelLoadStatus: new Map(),
  // models/carousel.js
  interactiveMeshes: [],
  // ui/hover.js
  hoveredMesh: null,
  // models/manifest.js
  isApplyingUrlHash: false,
  // models/explode.js
  preExplodeCameraState: null,
  // models/callouts.js
  currentHighlightedLayerKey: null,
  // hub/layout.js
  hubConnected: false,
  // The desktop app clears this while no Pico is plugged in (device/index.js)
  hubAvailable: true,
  hubDeviceStatus: 'No hub connected',
  // hub/layout.js
  hubLayout: null,
  // hub/layout.js
  hubTimeline: null,
  // ui/settings.js: modules re-form from dust instead of sliding in
  debugMode: false,
  highlightsEnabled: false,
  singleKeyShortcuts: true,
  reduceMotion: false,
  soundEnabled: true,
  thanosSnapConnect: true,
  // ui/settings.js: modules crumble to dust instead of pulling away
  thanosSnapDisconnect: true,
  // ui/settings.js: keys built in the Layout Studio wear the ook (owl) keycap, and hoot
  owlKeycaps: false,
  // ui/settings.js: Modules 1–5 wear the Tsukiyo or Simpsons printed parts and colours (themes/tsukiyo.js)
  tsukiyoTheme: true,
  simpsonsTheme: false,
  // studio/: the Layout Studio is open over the viewer
  studioOpen: false,
  // ar/: the AR view is open over the viewer and has borrowed its renderer
  arOpen: false,
  // device/ (desktop app only): flash mode is open, and Settings > Hardware
  flashMode: false,
  // device/macros/: the Macros panel is open
  macrosMode: false,
  autoFlashMode: false,
  liveInput: true,
  ignoreEncoderClick: true,
  popupAtBottom: true,
  autoConnectHub: false,
};
