import { CommonModule } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { FontPresetId, FontScale, ThemeMode } from '@fynvo/shared';
import { FinanceStore } from '../../../core/finance.store';
import { ACCENT_PRESETS, FONT_PRESETS, FONT_SCALES } from '../../../core/theme.service';

@Component({
  selector: 'app-settings-appearance-section',
  standalone: true,
  imports: [CommonModule, IonIcon],
  template: `
    <div class="section-stack">
      <!-- Theme Mode & Color Palette -->
      <section class="settings-card mm-card">
        <h3><ion-icon name="contrast-outline"></ion-icon> Theme &amp; Color Palette</h3>

        <div class="theme-pills" role="radiogroup" aria-label="Theme mode">
          @for (mode of themeModes; track mode) {
            <button
              type="button"
              class="pill-btn"
              [class.active]="store.settings().themeMode === mode"
              (click)="setTheme(mode)"
            >
              {{ mode | titlecase }}
            </button>
          }
        </div>

        <div class="accent-row">
          <span class="sub-label mm-muted">Fresh Color Themes</span>
          <div class="swatches">
            @for (preset of accentPresets; track preset.hex) {
              <button
                type="button"
                class="solid-theme-pill"
                [class.active]="store.settings().accentColor.toLowerCase() === preset.hex.toLowerCase()"
                (click)="store.updateSettings({ accentColor: preset.hex })"
              >
                <span class="swatch-dot" [style.background]="preset.gradient"></span>
                <span>{{ preset.name }}</span>
              </button>
            }
          </div>
        </div>
      </section>

      <!-- Font Family & Text Size Customizer -->
      <section class="settings-card mm-card">
        <h3><ion-icon name="color-palette-outline"></ion-icon> Typography &amp; Custom Fonts</h3>

        <div class="font-preview-card">
          <div class="font-preview-top">
            <div>
              <span class="mm-eyebrow">Live Preview</span>
              <div class="font-preview-name">{{ currentFont().name }} · {{ currentScale().label }}</div>
            </div>
            <span class="font-preview-amount mm-num">₹12,480.00</span>
          </div>
          <div class="font-preview-sub mm-muted">
            Swiggy Order · HDFC *6026 · Today, 7:42 PM
          </div>
        </div>

        <div class="accent-row">
          <span class="sub-label mm-muted">Font Style (100% Offline Bundled)</span>
          <div class="font-grid">
            @for (font of fontPresets; track font.id) {
              <button
                type="button"
                class="font-option-card"
                [class.active]="activeFontId() === font.id"
                [style.font-family]="font.stack"
                (click)="setFontFamily(font.id)"
              >
                <div class="font-option-head">
                  <span class="font-option-title">{{ font.name }}</span>
                  <span class="font-badge">{{ font.badge }}</span>
                </div>
                <div class="font-option-sample">Abc · ₹2,450.00</div>
                <div class="font-option-tag">{{ font.tagline }}</div>
              </button>
            }
          </div>
        </div>

        <div class="accent-row">
          <span class="sub-label mm-muted">Display &amp; Reading Size</span>
          <div class="scale-pills" role="radiogroup" aria-label="Font size">
            @for (scale of fontScales; track scale.id) {
              <button
                type="button"
                class="pill-btn scale-btn"
                [class.active]="activeScaleId() === scale.id"
                (click)="setFontScale(scale.id)"
              >
                <span>{{ scale.label }}</span>
                <span class="scale-pct">{{ scale.pctLabel }}</span>
              </button>
            }
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .section-stack {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .settings-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .settings-card h3 {
      margin: 0;
      font-size: calc(16.5px * var(--mm-font-scale, 1));
      font-weight: 800;
      letter-spacing: -0.018em;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .sub-label {
      font-size: calc(12px * var(--mm-font-scale, 1));
      font-weight: 700;
    }
    .theme-pills,
    .scale-pills {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
      gap: 8px;
    }
    .pill-btn {
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: calc(13px * var(--mm-font-scale, 1));
      font-weight: 700;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }
    .pill-btn.active {
      background: var(--ion-color-primary);
      color: #fff;
      border-color: var(--ion-color-primary);
      box-shadow: 0 4px 12px color-mix(in srgb, var(--ion-color-primary) 26%, transparent);
    }
    .scale-pct {
      font-size: 11px;
      opacity: 0.78;
      font-weight: 600;
    }
    .accent-row {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    .swatches {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 145px), 1fr));
      gap: 8px;
    }
    .solid-theme-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 11px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: calc(12.5px * var(--mm-font-scale, 1));
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.14s var(--mm-ease), border-color 0.16s var(--mm-ease), background-color 0.16s var(--mm-ease);
    }
    .solid-theme-pill:hover {
      transform: translateY(-1px);
    }
    .solid-theme-pill.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 13%, var(--mm-surface));
      box-shadow: 0 3px 10px color-mix(in srgb, var(--ion-color-primary) 16%, transparent);
    }
    .swatch-dot {
      width: 18px;
      height: 18px;
      border-radius: 6px;
      display: inline-block;
      flex-shrink: 0;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
    }
    .font-preview-card {
      padding: 14px;
      border-radius: 14px;
      border: 1px solid color-mix(in srgb, var(--ion-color-primary) 26%, var(--mm-border));
      background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--ion-color-primary) 8%, var(--mm-surface-elevated)) 0%,
        var(--mm-surface-elevated) 100%
      );
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .font-preview-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
    }
    .font-preview-name {
      font-size: calc(15px * var(--mm-font-scale, 1));
      font-weight: 800;
      letter-spacing: -0.015em;
      color: var(--mm-text);
      margin-top: 2px;
    }
    .font-preview-amount {
      font-size: calc(20px * var(--mm-font-scale, 1));
      font-weight: 800;
      color: var(--mm-accent-readable);
    }
    .font-preview-sub {
      font-size: calc(12.5px * var(--mm-font-scale, 1));
    }
    .font-grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 205px), 1fr));
      gap: 9px;
    }
    .font-option-card {
      text-align: left;
      padding: 12px;
      border-radius: 14px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 4px;
      transition: transform 0.14s var(--mm-ease), border-color 0.16s var(--mm-ease), background-color 0.16s var(--mm-ease);
    }
    .font-option-card:hover {
      transform: translateY(-1px);
    }
    .font-option-card.active {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 13%, var(--mm-surface));
      box-shadow: 0 4px 12px color-mix(in srgb, var(--ion-color-primary) 16%, transparent);
    }
    .font-option-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .font-option-title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mm-text);
    }
    .font-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 14%, transparent);
      color: var(--mm-accent-readable);
      flex-shrink: 0;
    }
    .font-option-sample {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: var(--mm-text);
      font-variant-numeric: tabular-nums lining-nums;
    }
    .font-option-tag {
      font-size: 11.5px;
      color: var(--mm-text-muted);
      line-height: 1.3;
    }
  `]
})
export class SettingsAppearanceSectionComponent {
  readonly store = inject(FinanceStore);

  readonly themeModes: readonly ThemeMode[] = ['light', 'dark', 'system'];
  readonly accentPresets = ACCENT_PRESETS;
  readonly fontPresets = FONT_PRESETS;
  readonly fontScales = FONT_SCALES;

  readonly activeFontId = computed<FontPresetId>(() => this.store.settings().fontFamily ?? 'jakarta');
  readonly activeScaleId = computed<FontScale>(() => this.store.settings().fontScale ?? 'default');
  readonly currentFont = computed(
    () => this.fontPresets.find((f) => f.id === this.activeFontId()) ?? this.fontPresets[0]
  );
  readonly currentScale = computed(
    () => this.fontScales.find((s) => s.id === this.activeScaleId()) ?? this.fontScales[1]
  );

  async setTheme(mode: ThemeMode): Promise<void> {
    await this.store.updateSettings({ themeMode: mode });
  }

  async setFontFamily(fontFamily: FontPresetId): Promise<void> {
    await this.store.updateSettings({ fontFamily });
  }

  async setFontScale(fontScale: FontScale): Promise<void> {
    await this.store.updateSettings({ fontScale });
  }
}
