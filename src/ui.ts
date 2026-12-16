import { ACT_META, formatTime, type ActNumber, type EndingInfo, type GameMode, type RunStats } from './game/types';

export interface UIHandlers {
  onStart: () => void;
  onResume: () => void;
  onEndingPrimary: () => void;
  onEndingMenu: () => void;
  onPauseMenu: () => void;
  onMuteToggle: () => void;
  onModalClose: () => void;
}

export interface ModalContent {
  eyebrow: string;
  title: string;
  body: string;
  foot: string;
  tone?: 'manifest' | 'bottle' | 'locked';
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const MODE_HINTS: Record<string, string> = {
  FREE_ROAM:
    '<span><kbd>WASD</kbd> Walk</span><span><kbd>Mouse</kbd> Look</span><span><kbd>E</kbd> Interact</span><span><kbd>Shift</kbd>/<kbd>RMB</kbd> Spyglass</span><span><kbd>Esc</kbd> Pause</span>',
  HELM:
    '<span><kbd>A</kbd>/<kbd>D</kbd> Steer ship</span><span><kbd>E</kbd> Leave helm</span><span><kbd>Esc</kbd> Pause</span>',
  CANNON:
    '<span><kbd>W</kbd>/<kbd>S</kbd> Elevation</span><span><kbd>A</kbd>/<kbd>D</kbd> Swivel</span><span><kbd>Click</kbd>/<kbd>Space</kbd> Fire</span><span><kbd>E</kbd> Step away</span>',
};

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class UI {
  private handlers: UIHandlers | null = null;

  private menu = $('menu');
  private hud = $('hud');
  private pause = $('pause');
  private ending = $('ending');
  private modal = $('modal');

  private hullFill = $('hull-fill');
  private hullText = $('hull-text');
  private hullCard = $('hull-card');
  private actNumeral = $('act-numeral');
  private actTitle = $('act-title');
  private objective = $('objective');
  private targetHealth = $('target-health');
  private targetName = $('target-name');
  private targetFill = $('target-fill');
  private cluesCount = $('clues-count');

  private orderBanner = $('order-banner');
  private orderEyebrow = $('order-eyebrow');
  private orderText = $('order-text');
  private orderTimer = 0;

  private countdown = $('countdown');
  private countdownValue = $('countdown-value');
  private countdownFill = $('countdown-fill');
  private prompt = $('prompt');
  private promptText = $('prompt-text');
  private hints = $('hints');
  private reload = $('reload');
  private reloadFill = $('reload-fill');
  private reloadLabel = $('reload-label');
  private toastEl = $('toast');
  private toastTimer = 0;

  private compassHeading = $('compass-heading');
  private compassDir = $('compass-dir');
  private spyglass = $('spyglass');
  private damageVignette = $('damage-vignette');
  private flashOverlay = $('flash-overlay');
  private damageTimer = 0;

  private modalEyebrow = $('modal-eyebrow');
  private modalTitle = $('modal-title');
  private modalBody = $('modal-body');
  private modalFoot = $('modal-foot');
  private modalCard = $('modal-card');
  private modalCloseLabel = $('modal-close-label');

  private endingCard = $('ending-card');
  private endingEyebrow = $('ending-eyebrow');
  private endingTitle = $('ending-title');
  private endingSubtitle = $('ending-subtitle');
  private endingBody = $('ending-body');
  private btnEndingPrimary = $('btn-ending-primary') as HTMLButtonElement;

  constructor() {
    const soundButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.sound-toggle'));
    soundButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.handlers?.onMuteToggle());
    });
    $('btn-start').addEventListener('click', () => this.handlers?.onStart());
    $('btn-resume').addEventListener('click', () => this.handlers?.onResume());
    $('btn-pause-menu').addEventListener('click', () => this.handlers?.onPauseMenu());
    this.btnEndingPrimary.addEventListener('click', () => this.handlers?.onEndingPrimary());
    $('btn-ending-menu').addEventListener('click', () => this.handlers?.onEndingMenu());
    $('btn-modal-close').addEventListener('click', () => this.handlers?.onModalClose());
  }

  bind(handlers: UIHandlers) {
    this.handlers = handlers;
  }

  showMenu() {
    this.menu.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.pause.classList.remove('flex');
    this.hideEnding();
    this.hideModal();
    this.setSpyglass(0);
    this.setPrompt(null);
    this.hideOrder();
    this.toastEl.classList.remove('is-visible');
    this.showReload(null);
  }

  hideMenu() {
    this.menu.classList.add('hidden');
  }

  showHud(show: boolean) {
    this.hud.classList.toggle('hidden', !show);
  }

  showPause() {
    this.pause.classList.remove('hidden');
    this.pause.classList.add('flex');
  }

  hidePause() {
    this.pause.classList.add('hidden');
    this.pause.classList.remove('flex');
  }

  setMuted(muted: boolean) {
    document.querySelectorAll<HTMLButtonElement>('.sound-toggle').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(muted));
      const label = btn.querySelector<HTMLElement>('[data-sound-label]');
      if (label) label.textContent = muted ? 'Sound: Off' : 'Sound: On';
      btn.classList.toggle('is-muted', muted);
    });
  }

  setHull(hp: number, max: number) {
    const safe = Math.max(0, Math.ceil(hp));
    const pct = Math.max(0, Math.min(1, hp / max));
    this.hullFill.style.width = `${pct * 100}%`;
    this.hullFill.classList.toggle('low', pct <= 0.35);
    this.hullText.textContent = `${safe} / ${max}`;
    this.hullCard.classList.toggle('critical', pct <= 0.35);
  }

  setAct(act: ActNumber) {
    const meta = ACT_META[act];
    this.actNumeral.textContent = meta.numeral;
    this.actTitle.textContent = meta.title;
  }

  setObjective(text: string) {
    this.objective.textContent = text;
  }

  setTargetHealth(name: string | null, ratio: number | null) {
    if (!name || ratio === null) {
      this.targetHealth.classList.add('hidden');
      return;
    }
    this.targetHealth.classList.remove('hidden');
    this.targetName.textContent = name;
    this.targetFill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  }

  setClues(count: number) {
    this.cluesCount.textContent = `${count} / 2`;
  }

  setCompass(heading: number) {
    const deg = (((heading * 180) / Math.PI) % 360 + 360) % 360;
    const dir = COMPASS_POINTS[Math.round(deg / 45) % 8];
    this.compassDir.textContent = dir;
    this.compassHeading.textContent = `${String(Math.round(deg)).padStart(3, '0')}°`;
  }

  setMode(mode: GameMode) {
    this.hud.dataset.mode = mode;
    if (mode === 'FREE_ROAM' || mode === 'CANNON' || mode === 'HELM') {
      this.hints.innerHTML = MODE_HINTS[mode];
    }
  }

  setPrompt(text: string | null) {
    if (!text) {
      this.prompt.classList.remove('is-visible');
      return;
    }
    this.promptText.textContent = text;
    this.prompt.classList.add('is-visible');
  }

  setReload(progress: number | null) {
    this.setReload(progress);
  }

  private showReload(progress: number | null) {
    if (progress === null) {
      this.reload.classList.remove('is-visible');
      return;
    }
    const p = Math.max(0, Math.min(1, progress));
    this.reload.classList.add('is-visible');
    this.reloadFill.style.width = `${p * 100}%`;
    this.reloadLabel.textContent = p >= 1 ? 'CANNON READY' : `RELOADING  ${Math.round(p * 100)}%`;
  }

  setCountdown(seconds: number | null) {
    if (seconds === null) {
      this.countdown.classList.add('hidden');
      this.countdown.classList.remove('flex');
      return;
    }
    const s = Math.max(0, seconds);
    this.countdown.classList.remove('hidden');
    this.countdown.classList.add('flex');
    this.countdownValue.textContent = `0:${String(Math.ceil(s)).padStart(2, '0')}`;
    this.countdownFill.style.width = `${Math.max(0, Math.min(1, s / 25)) * 100}%`;
    this.countdown.classList.toggle('urgent', s <= 8);
  }

  showOrder(eyebrow: string, text: string, duration = 8500) {
    window.clearTimeout(this.orderTimer);
    this.orderEyebrow.textContent = eyebrow;
    this.orderText.textContent = text;
    this.orderBanner.classList.add('is-visible');
    this.orderTimer = window.setTimeout(() => this.orderBanner.classList.remove('is-visible'), duration);
  }

  hideOrder() {
    window.clearTimeout(this.orderTimer);
    this.orderBanner.classList.remove('is-visible');
  }

  toast(text: string, ms = 2800) {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('is-visible'), ms);
  }

  setSpyglass(amount: number) {
    const a = Math.max(0, Math.min(1, amount));
    if (a <= 0.01) {
      this.spyglass.style.display = 'none';
      this.spyglass.style.opacity = '0';
      return;
    }
    this.spyglass.style.display = 'block';
    this.spyglass.style.opacity = String(a);
    this.spyglass.style.setProperty('--spy-scale', String(0.84 + a * 0.16));
  }

  damage() {
    window.clearTimeout(this.damageTimer);
    this.damageVignette.classList.add('hit');
    this.damageTimer = window.setTimeout(() => this.damageVignette.classList.remove('hit'), 420);
  }

  flash(strength = 0.8) {
    if (typeof this.flashOverlay.animate === 'function') {
      this.flashOverlay.animate([{ opacity: strength }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
    }
  }

  showModal(content: ModalContent) {
    const tone = content.tone ?? 'manifest';
    this.modalEyebrow.textContent = content.eyebrow;
    this.modalTitle.textContent = content.title;
    this.modalBody.textContent = content.body;
    this.modalFoot.textContent = content.foot;
    this.modalCloseLabel.textContent = tone === 'bottle' ? 'Fold the note' : tone === 'manifest' ? 'Close the ledger' : 'Close';
    this.modalCard.dataset.tone = tone;
    this.modal.classList.remove('hidden');
    this.modal.classList.remove('is-open');
    // Force a reflow so the paper entrance animation replays for every document.
    void this.modal.offsetWidth;
    this.modal.classList.add('flex', 'is-open');
  }

  hideModal() {
    this.modal.classList.remove('flex', 'is-open');
    this.modal.classList.add('hidden');
  }

  showEnding(info: EndingInfo, stats: RunStats) {
    this.endingCard.dataset.tone = info.tone;
    this.endingEyebrow.textContent = info.eyebrow;
    this.endingTitle.textContent = info.title;
    this.endingSubtitle.textContent = info.subtitle;
    this.endingBody.textContent = info.body;
    $('stat-time').textContent = formatTime(stats.time);
    $('stat-shots').textContent = String(stats.shots);
    $('stat-accuracy').textContent = stats.shots > 0 ? `${Math.round((stats.hits / stats.shots) * 100)}%` : '—';
    $('stat-clues').textContent = `${stats.clues} / 2`;
    $('stat-ending').textContent = info.title;
    this.btnEndingPrimary.textContent = info.primaryLabel;
    this.ending.classList.remove('hidden');
    this.ending.classList.add('flex');
    this.setPrompt(null);
    this.setCountdown(null);
    this.showReload(null);
    this.setSpyglass(0);
    this.hideOrder();
    this.ending.scrollTop = 0;
  }

  hideEnding() {
    this.ending.classList.add('hidden');
    this.ending.classList.remove('flex');
  }
}
