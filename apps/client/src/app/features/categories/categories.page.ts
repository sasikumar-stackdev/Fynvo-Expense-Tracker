import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonMenuButton,
  IonModal,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToolbar
} from '@ionic/angular/standalone';
import { Category, CategoryType } from '@fynvo/shared';
import { FinanceStore } from '../../core/finance.store';
import { CATEGORY_ICON_CHOICES } from '../../core/icons';

const CATEGORY_COLORS = [
  '#e53935', '#d81b60', '#8e24aa', '#5e35b1', '#3949ab',
  '#1e88e5', '#039be5', '#00897b', '#2e7d32', '#7cb342',
  '#f9a825', '#fb8c00', '#ef6c00', '#6d4c41', '#546e7a'
];

@Component({
  selector: 'app-categories-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonModal
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-menu-button class="mm-mobile-only"></ion-menu-button>
        </ion-buttons>
        <ion-title>Categories</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="openForm()">
            <ion-icon slot="start" name="add"></ion-icon>
            Add
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page-wrap">
        <ion-segment [value]="activeType()" (ionChange)="onTabChange($event.detail.value)">
          <ion-segment-button value="expense">Expense Categories ({{ store.expenseCategories().length }})</ion-segment-button>
          <ion-segment-button value="income">Income Categories ({{ store.incomeCategories().length }})</ion-segment-button>
        </ion-segment>

        <div class="cat-grid">
          @for (cat of visibleCategories(); track cat.id) {
            <div class="cat-card mm-card mm-card-interactive">
              <div class="cat-badge" [style.background]="cat.color">
                <ion-icon [name]="cat.icon"></ion-icon>
              </div>
              <div class="cat-name">{{ cat.name }}</div>
              <div class="cat-actions">
                <ion-button fill="clear" size="small" (click)="openForm(cat)" aria-label="Edit category">
                  <ion-icon slot="icon-only" name="create-outline"></ion-icon>
                </ion-button>
                @if (visibleCategories().length > 1) {
                  <ion-button fill="clear" size="small" color="danger" (click)="deleteCat(cat)" aria-label="Delete category">
                    <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
                  </ion-button>
                }
              </div>
            </div>
          }
        </div>
      </div>

      <ion-modal [isOpen]="formOpen()" (didDismiss)="formOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="formOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ editingId() ? 'Edit Category' : 'New Category' }}</ion-title>
              <ion-buttons slot="end">
                <ion-button strong="true" (click)="saveForm()" [disabled]="!nameInput().trim()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="form-stack">
              <ion-segment [value]="typeInput()" (ionChange)="onModalTypeChange($event.detail.value)">
                <ion-segment-button value="expense">Expense</ion-segment-button>
                <ion-segment-button value="income">Income</ion-segment-button>
              </ion-segment>

              <label>Category Name
                <input type="text" class="mm-input" [ngModel]="nameInput()" (ngModelChange)="nameInput.set($event)" placeholder="e.g. Groceries, Freelance" />
              </label>

              <div>
                <span class="field-label">Icon</span>
                <div class="icon-picker">
                  @for (ic of iconChoices; track ic) {
                    <button type="button" class="icon-choice" [class.selected]="iconInput() === ic" (click)="iconInput.set(ic)">
                      <ion-icon [name]="ic"></ion-icon>
                    </button>
                  }
                </div>
              </div>

              <div>
                <span class="field-label">Color</span>
                <div class="color-picker">
                  @for (col of colorChoices; track col) {
                    <button
                      type="button"
                      class="color-choice"
                      [style.background]="col"
                      [class.selected]="colorInput() === col"
                      (click)="colorInput.set(col)"
                    ></button>
                  }
                </div>
              </div>
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: [`
    .page-wrap {
      max-width: 1080px;
      margin: 0 auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .cat-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 10px;
    }
    .cat-card {
      padding: 12px 14px;
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .cat-badge {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    .cat-name {
      flex: 1;
      font-size: 15px;
      font-weight: 600;
    }
    .cat-actions {
      display: flex;
      gap: 2px;
    }
    .form-stack {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .form-stack label, .field-label {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
      font-weight: 600;
      color: var(--mm-text-muted);
    }
    .mm-input {
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 15px;
    }
    .icon-picker {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 6px;
      max-height: 220px;
      overflow-y: auto;
      padding: 8px;
      border-radius: 12px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
    }
    .color-picker {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 6px;
    }
    .icon-choice {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface);
      color: var(--mm-text);
      font-size: 20px;
      cursor: pointer;
    }
    .icon-choice.selected {
      border-color: var(--ion-color-primary);
      background: color-mix(in srgb, var(--ion-color-primary) 16%, transparent);
      color: var(--mm-accent-readable);
    }
    .color-choice {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: 3px solid transparent;
      cursor: pointer;
    }
    .color-choice.selected {
      border-color: var(--mm-text);
    }
  `]
})
export class CategoriesPage {
  readonly store = inject(FinanceStore);
  readonly iconChoices = CATEGORY_ICON_CHOICES;
  readonly colorChoices = CATEGORY_COLORS;

  readonly activeType = signal<CategoryType>('expense');
  readonly formOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly nameInput = signal('');
  readonly typeInput = signal<CategoryType>('expense');
  readonly iconInput = signal(CATEGORY_ICON_CHOICES[0]);
  readonly colorInput = signal(CATEGORY_COLORS[0]);

  readonly visibleCategories = computed(() =>
    this.activeType() === 'expense' ? this.store.expenseCategories() : this.store.incomeCategories()
  );

  onTabChange(val: unknown): void {
    if (val === 'expense' || val === 'income') {
      this.activeType.set(val);
    }
  }

  onModalTypeChange(val: unknown): void {
    if (val === 'expense' || val === 'income') {
      this.typeInput.set(val);
    }
  }

  openForm(cat?: Category): void {
    if (cat) {
      this.editingId.set(cat.id);
      this.nameInput.set(cat.name);
      this.typeInput.set(cat.type);
      this.iconInput.set(cat.icon);
      this.colorInput.set(cat.color);
    } else {
      this.editingId.set(null);
      this.nameInput.set('');
      this.typeInput.set(this.activeType());
      this.iconInput.set(CATEGORY_ICON_CHOICES[0]);
      this.colorInput.set(CATEGORY_COLORS[0]);
    }
    this.formOpen.set(true);
  }

  async saveForm(): Promise<void> {
    if (!this.nameInput().trim()) return;
    await this.store.saveCategory({
      id: this.editingId() ?? undefined,
      name: this.nameInput(),
      type: this.typeInput(),
      icon: this.iconInput(),
      color: this.colorInput()
    });
    this.formOpen.set(false);
  }

  async deleteCat(cat: Category): Promise<void> {
    const fallback = this.visibleCategories().find((c) => c.id !== cat.id)?.id;
    await this.store.deleteCategory(cat.id, fallback);
  }
}
