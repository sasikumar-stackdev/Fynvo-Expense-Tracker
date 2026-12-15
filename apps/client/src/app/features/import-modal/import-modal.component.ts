import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import { FinanceStore } from '../../core/finance.store';
import { ImportService, LoadedStatementWorkbook, ParsedCsvRow } from '../../core/import.service';

@Component({
  selector: 'app-import-modal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonCheckbox
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="close()">Close</ion-button>
        </ion-buttons>
        <ion-title>Smart Statement Importer</ion-title>
        <ion-buttons slot="end">
          <ion-button strong="true" [disabled]="selectedCount() === 0" (click)="commit()">
            Import ({{ selectedCount() }})
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <div class="imp-wrap">
        <div class="mm-card picker-card">
          <p class="mm-muted">Supports Bank Excel (.xlsx, .xls, .ods) and CSV / Fynvo exports with automatic header detection, categorization, and duplicate detection.</p>
          <div class="picker-actions">
            <ion-button (click)="statementInput.click()">Choose Excel / CSV File</ion-button>
            <input
              #statementInput
              type="file"
              accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              hidden
              (change)="onFileSelected($event)"
            />
            @if (workbook(); as wb) {
              <span class="file-badge">{{ wb.fileName }}</span>
            }
          </div>

          @if (workbook(); as wb) {
            <div class="picker-options">
              @if (wb.sheetNames.length > 1) {
                <label class="picker-field">
                  <span>Sheet</span>
                  <select
                    class="mini-select"
                    [ngModel]="selectedSheet()"
                    (ngModelChange)="onSheetOrAccountChange($event, overrideAccountId())"
                  >
                    @for (sheet of wb.sheetNames; track sheet) {
                      <option [value]="sheet">{{ sheet }}</option>
                    }
                  </select>
                </label>
              }
              <label class="picker-field">
                <span>Default Account</span>
                <select
                  class="mini-select"
                  [ngModel]="overrideAccountId()"
                  (ngModelChange)="onSheetOrAccountChange(selectedSheet(), $event)"
                >
                  <option value="">Auto-detect from statement</option>
                  @for (acc of store.activeAccounts(); track acc.id) {
                    <option [value]="acc.id">{{ acc.name }}</option>
                  }
                </select>
              </label>
            </div>
          }
        </div>

        @if (rows().length > 0) {
          <div class="mm-card preview-card">
            <div class="preview-head">
              <strong>Preview ({{ rows().length }} rows • {{ selectedCount() }} selected)</strong>
              <label class="learn-check">
                <ion-checkbox
                  [checked]="learnFromEdits()"
                  (ionChange)="learnFromEdits.set($event.detail.checked)"
                ></ion-checkbox>
                <span>Remember edited payees &amp; categories</span>
              </label>
            </div>

            <div class="preview-list">
              @for (row of rows(); track $index) {
                <div class="preview-row" [class.dup]="row.isDuplicate">
                  <ion-checkbox [checked]="row.include" (ionChange)="toggleRow($index, $event.detail.checked)"></ion-checkbox>
                  <div class="row-main">
                    <div class="row-title">
                      <input
                        type="text"
                        class="mini-note-input"
                        [ngModel]="row.note"
                        (ngModelChange)="updateRowNote($index, $event)"
                      />
                      @if (row.isDuplicate) {
                        <span class="dup-badge">Duplicate</span>
                      }
                    </div>
                    @if (row.rawNote && row.rawNote !== row.note) {
                      <div class="raw-note-hint">Raw: {{ row.rawNote }}</div>
                    }
                    <div class="row-controls">
                      <span class="mm-muted">{{ row.occurredAt | date:'mediumDate' }}</span>
                      <select class="mini-select" [ngModel]="row.accountId" (ngModelChange)="updateRowAccount($index, $event)">
                        @for (acc of store.activeAccounts(); track acc.id) {
                          <option [value]="acc.id">{{ acc.name }}</option>
                        }
                      </select>
                      @if (row.type !== 'transfer') {
                        <select class="mini-select" [ngModel]="row.categoryId ?? ''" (ngModelChange)="updateRowCategory($index, $event)">
                          @for (cat of getCatsForType(row.type); track cat.id) {
                            <option [value]="cat.id">{{ cat.name }}</option>
                          }
                        </select>
                      }
                    </div>
                  </div>
                  <strong
                    [class.mm-amount-income]="row.type === 'income'"
                    [class.mm-amount-expense]="row.type === 'expense'"
                  >
                    {{ row.type === 'income' ? '+' : '-' }}{{ store.formatMoney(row.amountMinor) }}
                  </strong>
                </div>
              }
            </div>
          </div>
        }
      </div>
    </ion-content>
  `,
  styles: [`
    .imp-wrap {
      max-width: 720px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .picker-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .picker-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .file-badge {
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      color: var(--mm-accent-readable);
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .picker-options {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      padding-top: 4px;
      border-top: 1px dashed var(--mm-border);
    }
    .picker-field {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--mm-text-muted);
    }
    .preview-card {
      overflow: hidden;
    }
    .preview-head {
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      background: var(--mm-surface-elevated);
      border-bottom: 1px solid var(--mm-border);
      font-size: 13px;
    }
    .preview-list {
      display: flex;
      flex-direction: column;
    }
    .preview-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-bottom: 1px solid var(--mm-border);
    }
    .preview-row.dup {
      opacity: 0.65;
    }
    .row-main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .row-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
    }
    .dup-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 6px;
      background: color-mix(in srgb, var(--ion-color-warning) 18%, transparent);
      color: var(--ion-color-warning);
    }
    .row-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-size: 12px;
    }
    .mini-select {
      padding: 4px 6px;
      border-radius: 6px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: 12px;
    }
    .mini-note-input {
      flex: 1;
      min-width: 0;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--mm-border);
      background: var(--mm-bg);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 700;
    }
    .raw-note-hint {
      font-size: 11px;
      color: var(--mm-text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .learn-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--mm-text-muted);
    }
  `]
})
export class ImportModalComponent {
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  private readonly importService = inject(ImportService);
  readonly store = inject(FinanceStore);

  readonly workbook = signal<LoadedStatementWorkbook | null>(null);
  readonly selectedSheet = signal<string>('');
  readonly overrideAccountId = signal<string>('');
  readonly rows = signal<ParsedCsvRow[]>([]);
  readonly learnFromEdits = signal<boolean>(true);
  private readonly initialSnapshots = signal<Array<{ note: string; accountId: string; categoryId: string | null }>>([]);
  readonly selectedCount = computed(() => this.rows().filter((r) => r.include).length);

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const wb = await this.importService.loadStatementFile(file);
      this.workbook.set(wb);
      const firstSheet = wb.sheetNames[0] ?? '';
      this.selectedSheet.set(firstSheet);
      const parsed = wb.parseSheet(firstSheet || undefined, this.overrideAccountId() || undefined);
      this.rows.set(parsed);
      this.initialSnapshots.set(
        parsed.map((r) => ({ note: r.note, accountId: r.accountId, categoryId: r.categoryId }))
      );
      if (parsed.length === 0) {
        const toast = await this.toastCtrl.create({
          message: 'No transaction rows detected in that sheet. Try another sheet or check date/amount columns.',
          duration: 3200
        });
        await toast.present();
      }
    } catch (err) {
      const toast = await this.toastCtrl.create({
        message: err instanceof Error ? err.message : 'Unable to read that statement file.',
        duration: 3200
      });
      await toast.present();
    } finally {
      input.value = '';
    }
  }

  onSheetOrAccountChange(sheetName: string, accountId: string): void {
    this.selectedSheet.set(sheetName);
    this.overrideAccountId.set(accountId);
    const wb = this.workbook();
    if (!wb) return;
    const parsed = wb.parseSheet(sheetName || undefined, accountId || undefined);
    this.rows.set(parsed);
    this.initialSnapshots.set(
      parsed.map((r) => ({ note: r.note, accountId: r.accountId, categoryId: r.categoryId }))
    );
  }

  getCatsForType(type: string) {
    return type === 'income' ? this.store.incomeCategories() : this.store.expenseCategories();
  }

  toggleRow(index: number, checked: boolean): void {
    this.rows.update((list) => list.map((r, i) => (i === index ? { ...r, include: checked } : r)));
  }

  updateRowAccount(index: number, accountId: string): void {
    this.rows.update((list) => list.map((r, i) => (i === index ? { ...r, accountId } : r)));
  }

  updateRowNote(index: number, note: string): void {
    this.rows.update((list) => list.map((r, i) => (i === index ? { ...r, note } : r)));
  }

  updateRowCategory(index: number, categoryId: string): void {
    this.rows.update((list) => list.map((r, i) => (i === index ? { ...r, categoryId: categoryId || null } : r)));
  }

  async commit(): Promise<void> {
    const currentRows = this.rows();
    const res = await this.importService.commitRows(currentRows);

    if (this.learnFromEdits()) {
      const initial = this.initialSnapshots();
      for (let i = 0; i < currentRows.length; i++) {
        const row = currentRows[i]!;
        const orig = initial[i];
        if (!row.include || !orig || row.type === 'transfer') continue;
        const edited =
          row.note.trim() !== orig.note ||
          row.accountId !== orig.accountId ||
          row.categoryId !== orig.categoryId;
        if (edited) {
          await this.store.learnMerchantRuleFromCorrection({
            rawSource: row.rawNote || orig.note,
            cleanName: row.note.trim() || orig.note,
            categoryId: row.categoryId,
            accountId: row.accountId
          });
        }
      }
    }

    const toast = await this.toastCtrl.create({
      message: `Imported ${res.imported} records (${res.skippedDuplicates} duplicates skipped).`,
      duration: 2800
    });
    await toast.present();
    await this.modalCtrl.dismiss(res, 'imported');
  }

  async close(): Promise<void> {
    await this.modalCtrl.dismiss();
  }
}
