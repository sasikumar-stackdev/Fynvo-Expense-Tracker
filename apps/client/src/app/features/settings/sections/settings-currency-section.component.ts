import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { DEFAULT_CURRENCIES } from '@fynvo/shared';
import { FinanceStore } from '../../../core/finance.store';

@Component({
  selector: 'app-settings-currency-section',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon],
  template: `
    <section class="settings-card mm-card">
      <h3><ion-icon name="globe-outline"></ion-icon> Currency &amp; Formatting</h3>
      <div class="form-grid">
        <label>Currency Preset
          <select
            class="mm-input"
            [ngModel]="store.settings().currencyCode"
            (ngModelChange)="onSelectCurrencyPreset($event)"
          >
            @for (c of currencies; track c.code) {
              <option [value]="c.code">{{ c.code }} ({{ c.symbol }}) — {{ c.name }}</option>
            }
            <option value="CUSTOM">Custom Currency...</option>
          </select>
        </label>

        <label>Custom Symbol
          <input
            type="text"
            class="mm-input"
            [ngModel]="store.settings().currencySymbol"
            (ngModelChange)="store.updateSettings({ currencySymbol: $event || '₹' })"
          />
        </label>

        <label>Custom Code
          <input
            type="text"
            class="mm-input"
            [ngModel]="store.settings().currencyCode"
            (ngModelChange)="store.updateSettings({ currencyCode: ($event || 'INR').toUpperCase() })"
          />
        </label>

        <label>Decimal Places
          <select
            class="mm-input"
            [ngModel]="store.settings().decimalPlaces"
            (ngModelChange)="store.updateSettings({ decimalPlaces: +$event })"
          >
            <option [value]="0">0 (e.g. ₹100)</option>
            <option [value]="2">2 (e.g. ₹100.00)</option>
          </select>
        </label>
      </div>
    </section>
  `,
  styles: [`
    .settings-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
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
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
      gap: 10px;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: calc(12px * var(--mm-font-scale, 1));
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: calc(14px * var(--mm-font-scale, 1));
    }
  `]
})
export class SettingsCurrencySectionComponent {
  readonly store = inject(FinanceStore);
  readonly currencies = DEFAULT_CURRENCIES;

  async onSelectCurrencyPreset(code: string): Promise<void> {
    const preset = this.currencies.find((c) => c.code === code);
    if (!preset) return;
    await this.store.updateSettings({
      currencyCode: preset.code,
      currencySymbol: preset.symbol,
      currencyPosition: preset.defaultPosition,
      decimalPlaces: preset.decimalPlaces
    });
  }
}
