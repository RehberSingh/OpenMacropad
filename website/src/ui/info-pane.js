// Module specifications info pane.
import { gsap } from 'gsap';
import { colorArcs, setColorArcOpen } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import {
  infoHeaderMetaEl,
  infoHighlightsList,
  infoModuleBadge,
  infoModuleSubtitle,
  infoModuleTag,
  infoModuleTitle,
  infoPaneEl,
  infoPaneScrollEl,
  infoSectionsList,
  infoStatsGrid,
  infoTagsContainer,
  infoToggleBtn,
} from '../core/dom.js';
import { camera } from '../core/scene.js';
import { currentModelId, currentModelIndex, loadedModels } from '../models/carousel.js';
import { setRecordExploded } from '../models/explode.js';
import { removeCustomModel } from '../models/custom.js';
import { MODELS, MODULE_INFO_DATA } from '../models/manifest.js';
import { openStudio } from '../studio/index.js';
import { triggerHaptic } from '../core/util.js';
import { playUiClickSound } from '../audio/ui.js';
import { infoTabBtns } from './nav.js';

export let infoPaneOpen = false;
let viewOffsetTween = null;
const viewOffsetState = { progress: 0 };
// The desktop flash panel takes the same right-hand slot; on narrow windows it
// becomes a bottom sheet of this fraction of the height instead
export const FLASH_SHEET_FRACTION = 0.46;
let flashOffsetTween = null;
const flashOffsetState = { progress: 0 };

export function updateCameraViewOffset() {
  const paneW = infoPaneEl ? infoPaneEl.offsetWidth : 520;
  const wide = window.innerWidth >= 861;
  // On desktop/tablet, shift model to the left by half the floating pane width + inset
  const maxOffset = wide ? (paneW + 24) / 2 : 0;
  const currentOffset = maxOffset * Math.max(viewOffsetState.progress, flashOffsetState.progress);
  // Below that, lift the model above the flash panel's bottom sheet
  const liftOffset = wide ? 0 : (window.innerHeight * FLASH_SHEET_FRACTION * flashOffsetState.progress) / 2;

  if (currentOffset > 0.5 || liftOffset > 0.5) {
    camera.setViewOffset(
      window.innerWidth,
      window.innerHeight,
      currentOffset,
      liftOffset,
      window.innerWidth,
      window.innerHeight,
    );
  } else {
    camera.clearViewOffset();
  }
}

export function setFlashPanelViewOffset(open) {
  if (flashOffsetTween) flashOffsetTween.kill();
  flashOffsetTween = gsap.to(flashOffsetState, {
    progress: open ? 1 : 0,
    duration: 0.48,
    ease: 'power3.out',
    onUpdate: updateCameraViewOffset,
    onComplete: () => {
      updateCameraViewOffset();
      flashOffsetTween = null;
    },
  });
}

let activeInfoTextTween = null;

function applyInfoPaneData(index) {
  const info = MODULE_INFO_DATA[index];
  if (!info || !infoPaneEl) return;

  if (infoModuleTag) infoModuleTag.textContent = info.tag;
  if (infoModuleBadge) infoModuleBadge.textContent = info.badge || '';
  if (infoModuleTitle) infoModuleTitle.textContent = info.title;
  if (infoModuleSubtitle) infoModuleSubtitle.textContent = info.subtitle;

  // Modules built in the Layout Studio can be changed or deleted, and have no
  // hardware files or workflows of their own
  const custom = Boolean(info.custom);
  const actions = document.getElementById('info-custom-actions');
  if (actions) actions.hidden = !custom;
  resetDeleteButton();
  document.getElementById('info-downloads-box')?.toggleAttribute('hidden', custom);
  document.getElementById('info-tags-box')?.toggleAttribute('hidden', custom);

  if (infoStatsGrid) {
    infoStatsGrid.innerHTML = info.stats
      .map(
        (stat) => `
        <div class="info-stat-card">
          <span class="info-stat-label">${stat.label}</span>
          <span class="info-stat-value">${stat.value}</span>
        </div>`,
      )
      .join('');
  }

  if (infoSectionsList) {
    infoSectionsList.innerHTML = info.sections
      .map(
        (sec) => `
        <div class="info-section-item">
          <div class="info-section-title">${sec.heading}</div>
          <p class="info-section-desc">${sec.description}</p>
        </div>`,
      )
      .join('');
  }

  if (infoHighlightsList) {
    infoHighlightsList.innerHTML = info.highlights
      .map(
        (hl) => `
        <li class="info-highlight-item">
          <svg class="info-check-icon" viewBox="0 0 24 24" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>${hl}</span>
        </li>`,
      )
      .join('');
  }

  const downloadsGrid = document.getElementById('info-downloads-grid');
  if (downloadsGrid) {
    if (info.downloads && info.downloads.length > 0) {
      const baseUrl = import.meta.env.BASE_URL || './';
      const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
      downloadsGrid.innerHTML = info.downloads
        .map(
          (dl, i) => `
          <div class="info-download-card ${i === 0 ? 'featured' : ''}">
            <div class="info-download-info">
              <div class="info-download-title-row">
                <span class="info-download-title">${dl.title}</span>
                <span class="info-download-tag">${dl.badge}</span>
              </div>
              <p class="info-download-desc">${dl.description}</p>
            </div>
            <a class="info-download-btn" href="${cleanBase}${encodeURI(dl.url)}" download
              aria-label="Download ${dl.title}, ${dl.format} ${dl.size}" title="${dl.size}">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>${dl.format}</span>
              <span class="info-download-size">${dl.size}</span>
            </a>
          </div>`,
        )
        .join('');
    } else {
      downloadsGrid.innerHTML = '<p class="info-download-desc" style="padding: 8px 0;">The hardware downloads could not be loaded. Reload the page to try again.</p>';
    }
  }

  if (infoTagsContainer) {
    infoTagsContainer.innerHTML = (info.tags || [])
      .map((t) => `<span class="info-tag-chip">${t}</span>`)
      .join('');
  }
}

export function updateInfoPaneContent(index, direction = 0, duration = 0) {
  if (infoTabBtns.length) {
    infoTabBtns.forEach((btn, idx) => {
      const isSelected = idx === index;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
  }

  const animTargets = [
    infoHeaderMetaEl || document.querySelector('.info-header-meta'),
    infoPaneScrollEl || document.getElementById('info-pane-scroll'),
  ].filter(Boolean);

  if (activeInfoTextTween) {
    activeInfoTextTween.kill();
    activeInfoTextTween = null;
  }

  // If pane is closed or duration is 0, update instantly
  if (!infoPaneOpen || duration <= 0 || direction === 0 || !animTargets.length) {
    gsap.set(animTargets, { opacity: 1, x: 0 });
    applyInfoPaneData(index);
    if (infoPaneScrollEl) infoPaneScrollEl.scrollTop = 0;
    return;
  }

  const dirSign = direction > 0 ? 1 : -1;
  const slideDist = 24; // px to slide in sync with the 3D model arc
  const halfDuration = duration * 0.46;
  const secondHalfDuration = duration - halfDuration;

  activeInfoTextTween = gsap.timeline({
    onComplete: () => {
      gsap.set(animTargets, { opacity: 1, x: 0 });
      activeInfoTextTween = null;
    },
  });

  // Phase 1: Slide out in direction of transition and fade out
  activeInfoTextTween.to(animTargets, {
    opacity: 0,
    x: -dirSign * slideDist,
    duration: halfDuration,
    ease: 'power2.in',
    onComplete: () => {
      applyInfoPaneData(index);
      if (infoPaneScrollEl) infoPaneScrollEl.scrollTop = 0;
      gsap.set(animTargets, {
        opacity: 0,
        x: dirSign * slideDist,
      });
    },
  });

  // Phase 2: Slide in from opposite side and fade in over remaining time
  activeInfoTextTween.to(animTargets, {
    opacity: 1,
    x: 0,
    duration: secondHalfDuration,
    ease: 'power2.out',
  });
}

export function setInfoPaneOpen(open) {
  infoPaneOpen = Boolean(open);
  document.body.classList.toggle('info-pane-open', infoPaneOpen);
  if (infoPaneOpen) {
    setColorArcOpen(colorArcs.find((arc) => arc.part === 'faceplate'), false);
    setColorDropdownOpen(false);
  }
  if (infoPaneEl) {
    infoPaneEl.classList.toggle('open', infoPaneOpen);
    infoPaneEl.setAttribute('aria-hidden', infoPaneOpen ? 'false' : 'true');
  }
  if (infoToggleBtn) {
    infoToggleBtn.classList.toggle('active', infoPaneOpen);
    infoToggleBtn.setAttribute('aria-expanded', infoPaneOpen ? 'true' : 'false');
  }

  if (infoPaneOpen) {
    // If currently exploded, smoothly collapse back to assembled
    const record = loadedModels.get(currentModelId);
    if ((record?.explodeProgress || 0) > 0.005 || record?.isExploded) {
      setRecordExploded(record, false, true);
    }
    updateInfoPaneContent(currentModelIndex);
  }

  if (viewOffsetTween) viewOffsetTween.kill();
  viewOffsetTween = gsap.to(viewOffsetState, {
    progress: infoPaneOpen ? 1 : 0,
    duration: 0.45,
    ease: 'power3.out',
    onUpdate: updateCameraViewOffset,
    onComplete: () => {
      updateCameraViewOffset();
      viewOffsetTween = null;
    },
  });
}

// Delete asks once more before it goes: the first click arms the button.
let deleteArmed = null;
function resetDeleteButton() {
  clearTimeout(deleteArmed);
  deleteArmed = null;
  const button = document.getElementById('info-custom-delete');
  if (!button) return;
  button.classList.remove('armed');
  button.querySelector('span').textContent = 'Delete module';
}

// Runs once from main.js, in the original load order
export function setupInfoPane() {
  updateInfoPaneContent(0);
  document.getElementById('info-custom-edit')?.addEventListener('click', () => {
    const entry = MODELS[currentModelIndex];
    if (!entry?.custom) return;
    triggerHaptic(5);
    openStudio({ module: entry });
  });
  const remove = document.getElementById('info-custom-delete');
  remove?.addEventListener('click', () => {
    const entry = MODELS[currentModelIndex];
    if (!entry?.custom) return;
    triggerHaptic(6);
    if (!deleteArmed) {
      remove.classList.add('armed');
      remove.querySelector('span').textContent = 'Click again to delete';
      deleteArmed = setTimeout(resetDeleteButton, 3200);
      return;
    }
    resetDeleteButton();
    playUiClickSound('toggle', false);
    removeCustomModel(entry.id);
  });
}
