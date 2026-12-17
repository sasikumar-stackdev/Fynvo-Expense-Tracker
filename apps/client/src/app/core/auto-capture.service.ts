import { effect, inject, Injectable, Injector, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ModalController, ToastController } from '@ionic/angular/standalone';
import { CapturedDraft, extractReceiptTimestampIso, Transaction } from '@fynvo/shared';
import { CaptureConfirmModalComponent } from '../features/capture-confirm-modal/capture-confirm-modal.component';
import { SplitExpenseModalComponent } from '../features/splits/split-expense-modal.component';
import { TransactionModalComponent } from '../features/transaction-modal/transaction-modal.component';
import { DuplicateReceiptDialogComponent } from '../shared/duplicate-receipt-dialog.component';
import { FinanceStore } from './finance.store';
import { PinService } from './pin.service';

export interface CapturedNotificationItem {
  id?: string;
  packageName: string;
  title: string;
  text: string;
  timestamp: number;
  amountMinor?: number;
  amountDisplay?: string;
  type?: 'income' | 'expense' | 'transfer';
  merchant?: string;
  note?: string;
  accountId?: string;
  categoryId?: string;
  categoryName?: string;
  resolution?: 'pending' | 'approved' | 'dismissed';
}

export interface CapturedResolutionEvent {
  id: string;
  resolution: 'approved' | 'dismissed' | 'pending';
  categoryId?: string;
  accountId?: string;
  type?: 'income' | 'expense' | 'transfer';
  note?: string;
}

export interface WidgetSnapshotPayload {
  todayExpenseFormatted: string;
  monthExpenseFormatted: string;
  monthIncomeFormatted: string;
  netWorthFormatted: string;
  monthLabel: string;
  pendingCount: number;
  currencySymbol: string;
  decimalPlaces: number;
  todayExpenseMinor: number;
  monthExpenseMinor: number;
  monthIncomeMinor: number;
}

export interface AutoCapturePluginInterface {
  isAccessEnabled(): Promise<{
    nativeSupported?: boolean;
    granted: boolean;
    enabled: boolean;
    overlayGranted?: boolean;
    notificationsGranted?: boolean;
  }>;
  getPermissionStatus(): Promise<{
    nativeSupported?: boolean;
    granted: boolean;
    overlayGranted: boolean;
    notificationsGranted: boolean;
  }>;
  openAccessSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  openAppDetailsSettings(): Promise<void>;
  requestNotificationPermission(): Promise<{ notificationsGranted: boolean }>;
  setEnabled(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  syncConfig(options: {
    enabled: boolean;
    autoPost: boolean;
    popupEnabled: boolean;
    currencySymbol: string;
    decimalPlaces: number;
    categories: Array<{ id: string; name: string; type: string }>;
    accounts: Array<{ id: string; name: string }>;
    merchantRules?: Array<{
      matchPattern: string;
      cleanName: string;
      categoryId: string | null;
      accountId: string | null;
      hitCount: number;
    }>;
    defaultAccountId: string;
  }): Promise<void>;
  drainQueue(): Promise<{
    items: CapturedNotificationItem[];
    resolutions?: CapturedResolutionEvent[];
    pendingEditId?: string;
    pendingSplitId?: string;
  }>;
  consumePendingShareUrl(): Promise<{ url: string }>;
  updateWidgetData(snapshot: WidgetSnapshotPayload): Promise<void>;
  addListener(
    eventName: 'captureReceived',
    listenerFunc: (item: CapturedNotificationItem) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'resolutionApplied',
    listenerFunc: (event: CapturedResolutionEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'shareCapture',
    listenerFunc: (data: { url: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const AutoCaptureNative = registerPlugin<AutoCapturePluginInterface>('AutoCapture');

@Injectable({ providedIn: 'root' })
export class AutoCaptureService {
  private readonly store = inject(FinanceStore);
  private readonly injector = inject(Injector);
  private readonly modalCtrl = inject(ModalController);
  private readonly toastCtrl = inject(ToastController);
  private readonly router = inject(Router);
  private readonly pinService = inject(PinService);

  private initialized = false;
  private activePopupDraftId: string | null = null;
  private activeEditorDraftId: string | null = null;
  private deferredPendingAction: { draftId: string; openSplit: boolean } | null = null;
  private deferredConfirmDraftId: string | null = null;
  private deferredShareUrl: string | null = null;
  private drainPromise: Promise<number> | null = null;

  private static readonly AUTO_ENABLED_ONCE_KEY = 'fynvo_capture_auto_enabled_once';

  readonly isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  readonly nativeSupported = signal(true);
  readonly permissionGranted = signal(false);
  readonly overlayGranted = signal(false);
  readonly notificationsGranted = signal(true);
  readonly nativeEnabled = signal(false);

  async init(): Promise<void> {
    if (!this.isAndroid || this.initialized) return;
    this.initialized = true;

    await this.refreshStatus();
    await this.syncNativeConfig();
    await this.drainAndIngest();

    effect(
      () => {
        if (!this.store.initialized()) return;
        this.store.settings();
        this.store.activeCategories();
        this.store.activeAccounts();
        this.store.activeMerchantRules();
        void this.syncNativeConfig();
      },
      { injector: this.injector }
    );

    effect(
      () => {
        if (!this.store.initialized() || this.pinService.isLocked()) return;
        if (this.deferredShareUrl || this.deferredPendingAction || this.deferredConfirmDraftId) {
          void this.flushDeferredUiActions();
        }
      },
      { injector: this.injector }
    );

    void AutoCaptureNative.addListener('captureReceived', (item) => {
      void this.handleForegroundCapture(item);
    });

    void AutoCaptureNative.addListener('resolutionApplied', (ev) => {
      void this.handleNativeResolution(ev);
    });

    void AutoCaptureNative.addListener('shareCapture', ({ url }) => {
      if (!url) return;
      void this.consumePendingShareUrl().then((pending) => {
        const targetUrl = pending || url;
        void this.handleCaptureUrl(targetUrl);
      });
    });

    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void this.handleAppResume();
      }
    });
  }

  async consumePendingShareUrl(): Promise<string> {
    if (!this.isAndroid) return '';
    try {
      const { url } = await AutoCaptureNative.consumePendingShareUrl();
      return url ?? '';
    } catch {
      return '';
    }
  }

  private async handleCaptureUrl(rawUrl: string): Promise<void> {
    if (this.pinService.isLocked()) {
      this.deferredShareUrl = rawUrl;
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      const text = parsed.searchParams.get('text') ?? '';
      const isReceipt = parsed.searchParams.get('receipt') === '1';
      await this.handleSharedOrDeepLinkCapture(text, isReceipt);
    } catch {
      // Ignore malformed capture URL
    }
  }

  private async handleAppResume(): Promise<void> {
    await this.refreshStatus();
    await this.autoEnableIfJustGranted();
    await this.syncNativeConfig();
    await this.drainAndIngest();
  }

  private async autoEnableIfJustGranted(): Promise<void> {
    if (!this.permissionGranted() || this.nativeEnabled()) return;
    if (localStorage.getItem(AutoCaptureService.AUTO_ENABLED_ONCE_KEY) === '1') return;
    localStorage.setItem(AutoCaptureService.AUTO_ENABLED_ONCE_KEY, '1');
    await this.setEnabled(true);
  }

  async refreshStatus(): Promise<void> {
    if (!this.isAndroid) return;
    try {
      const status = await AutoCaptureNative.isAccessEnabled();
      this.nativeSupported.set(status.nativeSupported ?? true);
      this.permissionGranted.set(Boolean(status.granted));
      this.nativeEnabled.set(Boolean(status.enabled));
      this.overlayGranted.set(Boolean(status.overlayGranted));
      this.notificationsGranted.set(status.notificationsGranted ?? true);
    } catch {
      // Ignore outside native Android WebView
    }
  }

  async openNotificationAccessSettings(): Promise<void> {
    if (!this.isAndroid) return;
    await AutoCaptureNative.openAccessSettings();
  }

  async openOverlaySettings(): Promise<void> {
    if (!this.isAndroid) return;
    await AutoCaptureNative.openOverlaySettings();
  }

  async openAppDetailsSettings(): Promise<void> {
    if (!this.isAndroid) return;
    await AutoCaptureNative.openAppDetailsSettings();
  }

  async requestNotificationPermission(): Promise<boolean> {
    if (!this.isAndroid) return true;
    try {
      const res = await AutoCaptureNative.requestNotificationPermission();
      this.notificationsGranted.set(Boolean(res.notificationsGranted));
      return Boolean(res.notificationsGranted);
    } catch {
      return false;
    }
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.store.updateSettings({ autoCaptureEnabled: enabled });
    if (this.isAndroid) {
      await AutoCaptureNative.setEnabled({ enabled });
      await this.syncNativeConfig();
      await this.refreshStatus();
      if (enabled) {
        await this.drainAndIngest();
      }
    }
  }

  async syncNativeConfig(): Promise<void> {
    if (!this.isAndroid || !this.store.initialized()) return;
    const settings = this.store.settings();
    try {
      await AutoCaptureNative.syncConfig({
        enabled: Boolean(settings.autoCaptureEnabled),
        autoPost: Boolean(settings.autoPostCaptured),
        popupEnabled: settings.capturePopupEnabled !== false,
        currencySymbol: settings.currencySymbol,
        decimalPlaces: settings.decimalPlaces,
        categories: this.store.activeCategories().map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type
        })),
        accounts: this.store.activeAccounts().map((a) => ({
          id: a.id,
          name: a.name
        })),
        merchantRules: this.store.activeMerchantRules()
          .filter((r) => r.isActive && !r.deletedAt)
          .map((r) => ({
            matchPattern: r.matchPattern,
            cleanName: r.cleanName,
            categoryId: r.categoryId,
            accountId: r.accountId,
            hitCount: r.hitCount
          })),
        defaultAccountId: settings.defaultCaptureAccountId ?? ''
      });
    } catch {
      // Ignore outside native Android WebView
    }
  }

  async drainAndIngest(options?: { suppressPendingLaunch?: boolean }): Promise<number> {
    if (!this.isAndroid) return 0;
    if (this.drainPromise) {
      return this.drainPromise;
    }

    this.drainPromise = this.executeDrainAndIngest(
      Boolean(options?.suppressPendingLaunch)
    ).finally(() => {
      this.drainPromise = null;
    });
    return this.drainPromise;
  }

  private async executeDrainAndIngest(suppressPendingLaunch = false): Promise<number> {
    try {
      const { items, resolutions, pendingEditId, pendingSplitId } = await AutoCaptureNative.drainQueue();
      const list = Array.isArray(items) ? items : [];
      const resList = Array.isArray(resolutions) ? resolutions : [];

      let count = 0;
      let savedCount = 0;
      for (const item of list) {
        const res = await this.ingestQueueItem(item);
        if (res.status === 'saved' || res.status === 'draft') {
          count += 1;
        }
        if (res.status === 'saved') {
          savedCount += 1;
        }
      }

      for (const ev of resList) {
        const applied = await this.store.applyNativeResolution(ev);
        if (applied && ev.resolution === 'approved') {
          savedCount += 1;
        }
      }

      if (savedCount > 0) {
        const toast = await this.toastCtrl.create({
          message: `Synced ${savedCount} captured transaction${savedCount > 1 ? 's' : ''} to Records.`,
          duration: 2400,
          position: 'bottom'
        });
        await toast.present();
      }

      if (!suppressPendingLaunch) {
        if (pendingSplitId) {
          if (this.pinService.isLocked()) {
            this.deferredPendingAction = { draftId: pendingSplitId, openSplit: true };
          } else {
            const draft = this.store.pendingDrafts().find((d) => d.id === pendingSplitId);
            if (draft) {
              void this.openDraftSplitModal(draft);
            }
          }
        } else if (pendingEditId) {
          if (this.pinService.isLocked()) {
            this.deferredPendingAction = { draftId: pendingEditId, openSplit: false };
          } else {
            const draft = this.store.pendingDrafts().find((d) => d.id === pendingEditId);
            if (draft) {
              void this.openDraftEditorModal(draft);
            }
          }
        }
      }

      return count;
    } catch {
      return 0;
    }
  }

  private async handleNativeResolution(ev: CapturedResolutionEvent): Promise<void> {
    if (!ev?.id) return;
    await this.store.applyNativeResolution(ev);
    if (this.activePopupDraftId === ev.id) {
      const top = await this.modalCtrl.getTop();
      if (top) {
        await top.dismiss(null, ev.resolution === 'approved' ? 'saved' : 'dismiss');
      }
    }
  }

  async openDraftForConfirmation(draftId: string, openSplit = false): Promise<boolean> {
    if (this.deferredPendingAction?.draftId === draftId) {
      this.deferredPendingAction = null;
    }
    if (this.pinService.isLocked()) {
      this.deferredPendingAction = { draftId, openSplit };
      return true;
    }
    if (this.isAndroid) {
      await this.drainAndIngest({ suppressPendingLaunch: true });
    }
    if (this.pinService.isLocked()) {
      this.deferredPendingAction = { draftId, openSplit };
      return true;
    }
    if (this.activeEditorDraftId === draftId) {
      return true;
    }
    const draft = this.store.pendingDrafts().find((d) => d.id === draftId);
    if (!draft) {
      await this.router.navigateByUrl(openSplit ? '/tabs/splits' : '/tabs/records');
      return false;
    }
    if (openSplit) {
      await this.openDraftSplitModal(draft);
    } else {
      await this.openDraftEditorModal(draft);
    }
    return true;
  }

  async handleSharedOrDeepLinkCapture(rawText: string, isReceipt = false): Promise<void> {
    const clean = rawText.trim();
    if (!clean) {
      const toast = await this.toastCtrl.create({
        message: isReceipt
          ? 'Could not read text from shared receipt image.'
          : 'No transaction text was shared.',
        duration: 2400,
        position: 'bottom'
      });
      await toast.present();
      return;
    }

    const occurredAtIso = (isReceipt ? extractReceiptTimestampIso(clean) : null) ?? new Date().toISOString();
    const captureSource = isReceipt ? 'receipt' : 'notification';
    const res = await this.store.ingestCapturedTextDetailed(
      clean,
      captureSource,
      occurredAtIso,
      { allowBareReceiptAmount: isReceipt }
    );
    if (res.status === 'saved' && res.transaction) {
      const toast = await this.toastCtrl.create({
        message: `Saved ${this.store.formatMoney(res.transaction.amountMinor)} to Records.`,
        duration: 2400,
        position: 'bottom'
      });
      await toast.present();
    } else if (res.status === 'draft' && res.draft) {
      await this.presentConfirmationPopup(res.draft);
    } else if (res.status === 'duplicate') {
      if (isReceipt) {
        await this.presentDuplicateReceiptPrompt(clean, occurredAtIso, res);
      } else {
        const toast = await this.toastCtrl.create({
          message: 'Duplicate transaction already recorded.',
          duration: 2200,
          position: 'bottom'
        });
        await toast.present();
      }
    } else {
      const cleanPreview = clean
        .replace(/^\[HERO_(?:AMOUNT|MERCHANT)\][^\r\n]*(?:\r?\n)?/gim, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      const toast = await this.toastCtrl.create({
        message: isReceipt
          ? 'Could not detect transaction amount on receipt. Enter amount manually.'
          : 'Could not detect transaction amount from shared text.',
        duration: 2800,
        position: 'bottom'
      });
      await toast.present();
      if (isReceipt && cleanPreview) {
        const modal = await this.modalCtrl.create({
          component: TransactionModalComponent,
          componentProps: {
            presetType: 'expense',
            presetNote: cleanPreview
          }
        });
        await modal.present();
      }
    }
  }

  private async presentDuplicateReceiptPrompt(
    cleanText: string,
    occurredAtIso: string,
    result: { duplicateTransaction?: Transaction; duplicateDraft?: CapturedDraft }
  ): Promise<void> {
    const matched = result.duplicateTransaction ?? result.duplicateDraft;
    const accountLabel = matched?.accountId
      ? (this.store.activeAccounts().find((a) => a.id === matched.accountId)?.name ?? '')
      : '';
    const categoryLabel = matched?.categoryId
      ? (this.store.activeCategories().find((c) => c.id === matched.categoryId)?.name ?? '')
      : '';
    const dateFormatted = matched?.occurredAt
      ? new Date(matched.occurredAt).toLocaleString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit'
        })
      : '';

    const modal = await this.modalCtrl.create({
      component: DuplicateReceiptDialogComponent,
      cssClass: 'fynvo-confirm-modal',
      componentProps: {
        txType: matched?.type ?? 'expense',
        amountFormatted: matched ? this.store.formatMoney(matched.amountMinor) : '',
        matchedNote: matched?.note || 'Transaction',
        accountLabel,
        categoryLabel,
        dateFormatted,
        externalRef: matched?.externalRef ?? '',
        locationLabel: result.duplicateDraft ? 'In Pending Review' : 'In Active Records'
      }
    });
    await modal.present();
    const { role } = await modal.onDidDismiss();
    if (role !== 'add-anyway') return;

    const forced = await this.store.ingestCapturedTextDetailed(
      cleanText,
      'receipt',
      occurredAtIso,
      { allowBareReceiptAmount: true, forceDuplicate: true }
    );
    if (forced.status === 'saved' && forced.transaction) {
      const toast = await this.toastCtrl.create({
        message: `Saved ${this.store.formatMoney(forced.transaction.amountMinor)} to Records.`,
        duration: 2200,
        position: 'bottom'
      });
      await toast.present();
    } else if (forced.status === 'draft' && forced.draft) {
      await this.presentConfirmationPopup(forced.draft);
    }
  }

  async simulateSampleCapture(sampleText: string): Promise<'saved' | 'draft' | 'duplicate' | 'ignored'> {
    const res = await this.store.ingestCapturedTextDetailed(
      sampleText,
      'notification',
      new Date().toISOString()
    );
    if (
      res.status === 'draft' &&
      res.draft &&
      !this.store.settings().autoPostCaptured &&
      this.store.settings().capturePopupEnabled !== false
    ) {
      void this.presentConfirmationPopup(res.draft);
    }
    return res.status;
  }

  private async handleForegroundCapture(item: CapturedNotificationItem): Promise<void> {
    // Drain queue to remove the live-delivered item cleanly and avoid duplicate processing on resume
    await this.drainAndIngest();
    if (!item.id) return;

    const draft = this.store.pendingDrafts().find((d) => d.id === item.id);
    if (
      draft &&
      !this.store.settings().autoPostCaptured &&
      this.store.settings().capturePopupEnabled !== false
    ) {
      await this.presentConfirmationPopup(draft);
    }
  }

  private async ingestQueueItem(item: CapturedNotificationItem) {
    const occurredAt = item.timestamp ? new Date(item.timestamp).toISOString() : new Date().toISOString();
    const isExplicitApproval = item.resolution === 'approved';
    return this.store.ingestCapturedTextDetailed(item.text, 'notification', occurredAt, {
      draftId: item.id,
      resolution: item.resolution ?? 'pending',
      categoryId: isExplicitApproval ? (item.categoryId ? item.categoryId : undefined) : undefined,
      accountId: isExplicitApproval ? (item.accountId ? item.accountId : undefined) : undefined,
      amountMinor: item.amountMinor,
      type: item.type,
      merchant: isExplicitApproval ? item.merchant : undefined,
      note: isExplicitApproval ? item.note : undefined
    });
  }

  private async flushDeferredUiActions(): Promise<void> {
    const shareUrl = this.deferredShareUrl;
    this.deferredShareUrl = null;
    if (shareUrl) {
      await this.handleCaptureUrl(shareUrl);
    }

    const action = this.deferredPendingAction;
    this.deferredPendingAction = null;
    const confirmDraftId = this.deferredConfirmDraftId;
    this.deferredConfirmDraftId = null;

    if (action) {
      if (this.activeEditorDraftId === action.draftId) return;
      const draft = this.store.pendingDrafts().find((d) => d.id === action.draftId);
      if (draft) {
        if (action.openSplit) {
          await this.openDraftSplitModal(draft);
        } else {
          await this.openDraftEditorModal(draft);
        }
        return;
      }
    }

    if (confirmDraftId) {
      const draft = this.store.pendingDrafts().find((d) => d.id === confirmDraftId);
      if (draft) {
        await this.presentConfirmationPopup(draft);
      }
    }
  }

  async presentConfirmationPopup(draft: CapturedDraft): Promise<void> {
    if (this.pinService.isLocked()) {
      this.deferredConfirmDraftId = draft.id;
      return;
    }
    if (this.activePopupDraftId === draft.id) return;
    this.activePopupDraftId = draft.id;

    try {
      const top = await this.modalCtrl.getTop();
      if (top) {
        return;
      }

      const amountLabel = this.store.formatMoney(draft.amountMinor);
      const modal = await this.modalCtrl.create({
        component: CaptureConfirmModalComponent,
        componentProps: { draft },
        cssClass: 'fynvo-confirm-modal'
      });

      await modal.present();
      const { data, role } = await modal.onDidDismiss();

      if (role === 'saved') {
        const toast = await this.toastCtrl.create({
          message: `Saved ${amountLabel} to Records.`,
          duration: 2000,
          position: 'bottom'
        });
        await toast.present();
      } else if (role === 'edit') {
        const edited = (data as CapturedDraft | undefined) ?? draft;
        await this.openDraftEditorModal(edited);
      }
    } finally {
      this.activePopupDraftId = null;
    }
  }

  private async openDraftEditorModal(draft: CapturedDraft): Promise<void> {
    if (this.activeEditorDraftId === draft.id) return;
    this.activeEditorDraftId = draft.id;
    try {
      const top = await this.modalCtrl.getTop();
      if (top) {
        await top.dismiss();
      }
      const modal = await this.modalCtrl.create({
        component: TransactionModalComponent,
        componentProps: { presetDraft: draft }
      });
      await modal.present();
      const { role } = await modal.onDidDismiss();
      if (role === 'saved') {
        await this.store.dismissDraft(draft.id, false);
      }
    } finally {
      this.activeEditorDraftId = null;
    }
  }

  private async openDraftSplitModal(draft: CapturedDraft): Promise<void> {
    if (this.activeEditorDraftId === draft.id) return;
    this.activeEditorDraftId = draft.id;
    try {
      const top = await this.modalCtrl.getTop();
      if (top) {
        await top.dismiss();
      }
      const savedTx = await this.store.approveDraft(draft.id);
      const modal = await this.modalCtrl.create({
        component: SplitExpenseModalComponent,
        componentProps: {
          presetTitle: savedTx?.note || draft.note || draft.merchant,
          presetAmountMinor: savedTx?.amountMinor ?? draft.amountMinor,
          presetItems: savedTx?.items ?? draft.items ?? [],
          presetAccountId: savedTx?.accountId ?? draft.accountId,
          presetCategoryId: savedTx?.categoryId ?? draft.categoryId,
          linkedTransactionId: savedTx?.id ?? null
        }
      });
      await modal.present();
      await modal.onDidDismiss();
    } finally {
      this.activeEditorDraftId = null;
    }
  }
}
