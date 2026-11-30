// Files the window downloads (the Hardware Downloads, the studio's saved
// layouts) go to the Downloads folder (src-tauri/src/downloads.rs); a toast says
// so and can show the file in Finder or Explorer.
import { Channel, invoke } from '@tauri-apps/api/core';
import { showToast } from './toast.js';

const SHOW = navigator.userAgent.includes('Mac') ? 'Show in Finder' : 'Show in folder';

function downloadToast({ name, path, success }) {
  if (!success) {
    return { title: 'Download failed', subtitle: name, tooltip: 'Try the download again', action: null, sticky: false, progress: null, tone: 'error' };
  }
  return {
    title: 'Saved to Downloads',
    subtitle: name,
    tooltip: path,
    action: SHOW,
    onAction: () => invoke('download_reveal', { path }).catch((error) => console.warn('[OpenMacropad] Could not show the download:', error)),
    sticky: false,
    progress: null,
    tone: 'success',
  };
}

export async function setupDownloads() {
  const channel = new Channel();
  channel.onmessage = (done) => showToast('download', downloadToast(done));
  await invoke('downloads_watch', { channel });
}
