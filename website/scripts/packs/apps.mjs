// The apps the packs are for: a macOS bundle ID and a Windows program file
// each, as the app in front reports them (context.rs). An app whose ID
// changes with its version is listed once per version; the profile a pack
// installs into matches any of them.

export const OBS = { name: 'OBS Studio', mac: 'com.obsproject.obs-studio', win: 'obs64.exe' };
export const DISCORD = { name: 'Discord', mac: 'com.hnc.Discord', win: 'Discord.exe' };
export const SPOTIFY = { name: 'Spotify', mac: 'com.spotify.client', win: 'Spotify.exe' };
export const ZOOM = { name: 'Zoom Workplace', mac: 'us.zoom.xos', win: 'Zoom.exe' };
export const TEAMS = { name: 'Microsoft Teams', mac: 'com.microsoft.teams2', win: 'ms-teams.exe' };
export const PREMIERE = [24, 25, 26, 27].map((v) => ({
  name: 'Adobe Premiere Pro', mac: `com.adobe.PremierePro.${v}`, win: v === 24 ? 'Adobe Premiere Pro.exe' : '',
}));
export const FINAL_CUT = { name: 'Final Cut Pro', mac: 'com.apple.FinalCut', win: '' };
export const BLENDER = { name: 'Blender', mac: 'org.blenderfoundation.blender', win: 'blender.exe' };
export const FIGMA = { name: 'Figma', mac: 'com.figma.Desktop', win: 'Figma.exe' };
export const PHOTOSHOP = { name: 'Adobe Photoshop', mac: 'com.adobe.Photoshop', win: 'Photoshop.exe' };
export const LIGHTROOM = { name: 'Adobe Lightroom Classic', mac: 'com.adobe.LightroomClassicCC7', win: 'Lightroom.exe' };
export const VSCODE = { name: 'Visual Studio Code', mac: 'com.microsoft.VSCode', win: 'Code.exe' };
export const ABLETON = ['Suite', 'Standard', 'Intro', 'Lite'].map((edition, i) => ({
  name: 'Ableton Live', mac: i === 0 ? 'com.ableton.live' : '', win: `Ableton Live 12 ${edition}.exe`,
}));
export const TERMINAL = { name: 'Terminal', mac: 'com.apple.Terminal', win: 'WindowsTerminal.exe' };
