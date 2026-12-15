import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonTitle,
  IonToolbar,
  ModalController,
  ToastController,
  ViewWillLeave
} from '@ionic/angular/standalone';
import { AutoBackupService } from '../../core/auto-backup.service';
import { AutoCaptureService } from '../../core/auto-capture.service';
import { BackNavigationService } from '../../core/back-navigation.service';
import { FinanceStore } from '../../core/finance.store';
import { PinService } from '../../core/pin.service';
import { ACCENT_PRESETS, FONT_PRESETS, FONT_SCALES, ThemeService } from '../../core/theme.service';
import { ImportModalComponent } from '../import-modal/import-modal.component';
import { SettingsAppearanceSectionComponent } from './sections/settings-appearance-section.component';
import { SettingsBackupSectionComponent } from './sections/settings-backup-section.component';
import { SettingsCaptureSectionComponent } from './sections/settings-capture-section.component';
import { SettingsCurrencySectionComponent } from './sections/settings-currency-section.component';
import { SettingsSecuritySectionComponent } from './sections/settings-security-section.component';

export type SettingsSectionId = 'appearance' | 'currency' | 'capture' | 'backup' | 'security';

interface SettingsNavItem {
  id: SettingsSectionId;
  title: string;
  subtitle: string;
  icon: string;
  tint: string;
}

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    SettingsAppearanceSectionComponent,
    SettingsCurrencySectionComponent,
    SettingsCaptureSectionComponent,
    SettingsBackupSectionComponent,
    SettingsSecuritySectionComponent
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          @if (activeSection()) {
            <ion-button class="mm-mobile-back" (click)="backToHub()" aria-label="Back to settings overview">
              <ion-icon slot="icon-only" name="arrow-back-outline"></ion-icon>
            </ion-button>
          }
          <ion-menu-button [class.hide-on-mobile-detail]="activeSection() !== null" class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>{{ headerTitle() }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="settings-shell" [class.has-mobile-detail]="activeSection() !== null">
        <!-- Compact Directory / Overview Hub -->
        <aside class="hub-column">
          <div class="quick-actions mm-card">
            <span class="mm-eyebrow">Quick Actions</span>
            <div class="quick-btn-grid">
              <button type="button" class="quick-chip" (click)="openCsvImporter()">
                <ion-icon name="download-outline"></ion-icon>
                <span>Import Bank File</span>
              </button>
              <button type="button" class="quick-chip" [disabled]="autoBackup.running()" (click)="runQuickBackup()">
                <ion-icon name="folder-open-outline"></ion-icon>
                <span>{{ autoBackup.running() ? 'Saving...' : 'Back Up Now' }}</span>
              </button>
            </div>
          </div>

          <nav class="hub-list mm-card" aria-label="Settings categories">
            @for (item of navItems(); track item.id) {
              <button
                type="button"
                class="hub-row"
                [class.selected]="resolvedSection() === item.id"
                (click)="openSection(item.id)"
              >
                <span class="hub-icon" [style.background]="item.tint">
                  <ion-icon [name]="item.icon"></ion-icon>
                </span>
                <span class="hub-copy">
                  <span class="hub-title">{{ item.title }}</span>
                  <span class="hub-sub mm-muted">{{ item.subtitle }}</span>
                </span>
                <ion-icon class="hub-chevron" name="chevron-forward"></ion-icon>
              </button>
            }
          </nav>

          <div class="hub-footer mm-muted">
            Fynvo v2.0 · 100% Offline &amp; Local Storage
          </div>
        </aside>

        <!-- Focused Detail Panel -->
        <main class="detail-column">
          @switch (resolvedSection()) {
            @case ('appearance') {
              <app-settings-appearance-section></app-settings-appearance-section>
            }
            @case ('currency') {
              <app-settings-currency-section></app-settings-currency-section>
            }
            @case ('capture') {
              <app-settings-capture-section></app-settings-capture-section>
            }
            @case ('backup') {
              <app-settings-backup-section></app-settings-backup-section>
            }
            @case ('security') {
              <app-settings-security-section></app-settings-security-section>
            }
          }
        </main>
      </div>
    </ion-content>
  `,
  styles: [`
    .settings-shell {
      max-width: 1080px;
      margin: 0 auto;
      padding: clamp(12px, 2vw, 18px) clamp(10px, 2.2vw, 18px) 36px;
      display: grid;
      grid-template-columns: 320px minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    .hub-column {
      display: flex;
      flex-direction: column;
      gap: 12px;
      position: sticky;
      top: 12px;
    }
    .quick-actions {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .quick-btn-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .quick-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 10px;
      border-radius: 11px;
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 26%, var(--mm-border));
      background: color-mix(in srgb, var(--ion-color-primary) 9%, var(--mm-surface-elevated));
      color: var(--mm-accent-readable);
      font-size: calc(12.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      cursor: pointer;
    }
    .quick-chip:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .hub-list {
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .hub-row {
      width: 100%;
      text-align: left;
      padding: 13px 14px;
      border: none;
      border-bottom: 1px solid var(--mm-border);
      background: transparent;
      color: var(--mm-text);
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
      transition: background-color 0.16s var(--mm-ease);
    }
    .hub-row:last-child {
      border-bottom: none;
    }
    .hub-row:hover {
      background: color-mix(in srgb, var(--ion-color-primary) 6%, transparent);
    }
    .hub-row.selected {
      background: color-mix(in srgb, var(--ion-color-primary) 12%, var(--mm-surface));
    }
    .hub-icon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 19px;
      flex-shrink: 0;
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.14);
    }
    .hub-copy {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .hub-title {
      font-size: calc(14.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      letter-spacing: -0.012em;
      color: var(--mm-text);
    }
    .hub-sub {
      font-size: calc(12px * var(--mm-font-scale, 1));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hub-chevron {
      font-size: 16px;
      color: var(--mm-text-muted);
      flex-shrink: 0;
    }
    .hub-footer {
      text-align: center;
      font-size: calc(11.5px * var(--mm-font-scale, 1));
      padding: 2px 6px;
    }
    .detail-column {
      min-width: 0;
      animation: mmCardRise 0.22s var(--mm-ease) both;
    }
    .mm-mobile-back {
      display: none;
    }

    @media (max-width: 899px) {
      .settings-shell {
        grid-template-columns: 1fr;
        gap: 12px;
      }
      .hub-column {
        position: static;
      }
      .detail-column {
        display: none;
      }
      .settings-shell.has-mobile-detail .hub-column {
        display: none;
      }
      .settings-shell.has-mobile-detail .detail-column {
        display: block;
      }
      .mm-mobile-back {
        display: inline-flex;
      }
      .hide-on-mobile-detail {
        display: none !important;
      }
    }
  `]
})
export class SettingsPage implements ViewWillLeave {
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  private readonly backNav = inject(BackNavigationService);
  readonly store = inject(FinanceStore);
  readonly themeService = inject(ThemeService);
  readonly autoBackup = inject(AutoBackupService);
  readonly autoCapture = inject(AutoCaptureService);
  readonly pinService = inject(PinService);

  readonly activeSection = signal<SettingsSectionId | null>(null);
  readonly resolvedSection = computed<SettingsSectionId>(() => this.activeSection() ?? 'appearance');

  constructor() {
    const unregister = this.backNav.registerHandler(95, () => {
      if (!this.backNav.isRouteActive('/tabs/settings')) return false;
      if (this.activeSection() !== null && typeof window !== 'undefined' && window.innerWidth < 900) {
        this.backToHub();
        return true;
      }
      return false;
    });
    inject(DestroyRef).onDestroy(() => unregister());
  }

  readonly navItems = computed<SettingsNavItem[]>(() => {
    const s = this.store.settings();
    const accentName =
      ACCENT_PRESETS.find((p) => p.hex.toLowerCase() === s.accentColor.toLowerCase())?.name ?? 'Custom';
    const fontName =
      FONT_PRESETS.find((f) => f.id === (s.fontFamily ?? 'jakarta'))?.name ?? 'Plus Jakarta Sans';
    const scalePct =
      FONT_SCALES.find((sc) => sc.id === (s.fontScale ?? 'default'))?.pctLabel ?? '100%';
    const modeLabel = s.themeMode === 'system' ? 'Auto' : s.themeMode === 'dark' ? 'Dark' : 'Light';

    const recCount = this.store.activeRecurringRules().length;
    const ruleCount = this.store.activeMerchantRules().length;
    const captureFlag = this.autoCapture.isAndroid && this.autoCapture.nativeEnabled() ? 'Capture ON · ' : '';

    const freq = this.autoBackup.frequency();
    const backupLabel = freq === 'off' ? 'Manual Backup' : `${freq[0].toUpperCase()}${freq.slice(1)} Auto-Backup`;

    return [
      {
        id: 'appearance',
        title: 'Appearance & Typography',
        subtitle: `${modeLabel} · ${accentName} · ${fontName} (${scalePct})`,
        icon: 'color-palette-outline',
        tint: 'linear-gradient(135deg, #0d7a7f 0%, #218557 100%)'
      },
      {
        id: 'currency',
        title: 'Currency & Formatting',
        subtitle: `${s.currencyCode} (${s.currencySymbol}) · ${s.decimalPlaces} decimal places`,
        icon: 'globe-outline',
        tint: 'linear-gradient(135deg, #1565c0 0%, #3b82f6 100%)'
      },
      {
        id: 'capture',
        title: 'Auto Capture & Rules',
        subtitle: `${captureFlag}${recCount} Recurring · ${ruleCount} Payee Rules`,
        icon: 'sparkles-outline',
        tint: 'linear-gradient(135deg, #6d28d9 0%, #9333ea 100%)'
      },
      {
        id: 'backup',
        title: 'Backup, Import & Export',
        subtitle: `${backupLabel} · Excel, CSV & PDF`,
        icon: 'download-outline',
        tint: 'linear-gradient(135deg, #c84b31 0%, #ea580c 100%)'
      },
      {
        id: 'security',
        title: 'App Security',
        subtitle: this.pinService.deviceLockEnabled()
          ? 'Phone Biometrics / Screen Lock ON'
          : 'Native App Lock Disabled',
        icon: 'shield-checkmark-outline',
        tint: 'linear-gradient(135deg, #263238 0%, #475569 100%)'
      }
    ];
  });

  readonly headerTitle = computed(() => {
    const id = this.activeSection();
    if (!id) return 'Settings';
    return this.navItems().find((item) => item.id === id)?.title ?? 'Settings';
  });

  ionViewWillLeave(): void {
    if (typeof window !== 'undefined' && window.innerWidth < 900) {
      this.activeSection.set(null);
    }
  }

  openSection(id: SettingsSectionId): void {
    this.activeSection.set(id);
  }

  backToHub(): void {
    this.activeSection.set(null);
  }

  async openCsvImporter(): Promise<void> {
    const modal = await this.modalCtrl.create({ component: ImportModalComponent });
    await modal.present();
  }

  async runQuickBackup(): Promise<void> {
    const res = await this.autoBackup.performBackup();
    const toast = await this.toastCtrl.create({
      message: res.saved
        ? `Backup saved to ${res.location} (${res.keptCopies} rolling copy/copies).`
        : res.error || 'Auto-backup failed.',
      duration: 2400,
      position: 'bottom'
    });
    await toast.present();
  }
}
