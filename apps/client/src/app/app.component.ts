import { CommonModule } from '@angular/common';
import { Component, effect, inject, Injector, OnInit } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { TransactionType } from '@fynvo/shared';
import { IonApp, IonSpinner, ModalController } from '@ionic/angular/standalone';
import { AutoBackupService } from './core/auto-backup.service';
import { AutoCaptureService } from './core/auto-capture.service';
import { BackNavigationService } from './core/back-navigation.service';
import { FinanceStore } from './core/finance.store';
import { PinService } from './core/pin.service';
import { WidgetBridgeService } from './core/widget-bridge.service';
import { TransactionModalComponent } from './features/transaction-modal/transaction-modal.component';
import { PinLockComponent } from './shared/pin-lock.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, IonApp, IonSpinner, PinLockComponent],
  template: `
    <ion-app>
      @if (!store.initialized()) {
        <div class="boot-screen">
          <ion-spinner name="crescent" color="primary"></ion-spinner>
          <p>Loading Fynvo...</p>
        </div>
      } @else {
        <router-outlet></router-outlet>
        @if (pinService.isLocked()) {
          <app-pin-lock></app-pin-lock>
        }
      }
    </ion-app>
  `,
  styles: [`
    .boot-screen {
      height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      color: var(--mm-text-muted);
    }
  `]
})
export class AppComponent implements OnInit {
  readonly store = inject(FinanceStore);
  readonly pinService = inject(PinService);
  private readonly autoBackup = inject(AutoBackupService);
  private readonly autoCapture = inject(AutoCaptureService);
  private readonly backNav = inject(BackNavigationService);
  private readonly widgetBridge = inject(WidgetBridgeService);
  private readonly modalCtrl = inject(ModalController);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  private pendingDeepLink: string | null = null;

  async ngOnInit(): Promise<void> {
    await this.store.init();
    await this.pinService.refreshDeviceSecuritySupport();
    this.pinService.evaluateStartupLock();
    await this.pinService.initLifecycleProtection();
    this.backNav.init();
    this.widgetBridge.init();
    await this.autoBackup.init();
    await this.autoCapture.init();

    if (Capacitor.isNativePlatform()) {
      void App.addListener('appUrlOpen', ({ url }) => {
        if (url) void this.handleDeepLink(url);
      });

      const launched = await App.getLaunchUrl();
      if (launched?.url?.startsWith('fynvo://')) {
        void this.handleDeepLink(launched.url);
      } else {
        const pendingShare = await this.autoCapture.consumePendingShareUrl();
        if (pendingShare) {
          void this.handleDeepLink(pendingShare);
        }
      }
    }

    effect(
      () => {
        if (this.pinService.isLocked()) return;

        if (this.pendingDeepLink) {
          const url = this.pendingDeepLink;
          this.pendingDeepLink = null;
          void this.handleDeepLink(url);
        }
      },
      { injector: this.injector }
    );
  }

  private async handleDeepLink(rawUrl: string): Promise<void> {
    if (!rawUrl.startsWith('fynvo://')) return;
    if (this.pinService.isLocked()) {
      this.pendingDeepLink = rawUrl;
      return;
    }

    try {
      const parsed = new URL(rawUrl);
      const target = parsed.host || parsed.pathname.replace(/^\/+/, '');

      if (target === 'quick-add') {
        const typeParam = parsed.searchParams.get('type');
        const presetType: TransactionType =
          typeParam === 'income' || typeParam === 'transfer' ? typeParam : 'expense';
        await this.openQuickAddModal(presetType);
      } else if (target === 'capture') {
        const text = parsed.searchParams.get('text') ?? '';
        const isReceipt = parsed.searchParams.get('receipt') === '1';
        await this.autoCapture.handleSharedOrDeepLinkCapture(text, isReceipt);
      } else if (target === 'review-pending') {
        await this.router.navigateByUrl('/tabs/records');
      } else if (target === 'capture-confirm') {
        const draftId = parsed.searchParams.get('id') ?? '';
        const openSplit = parsed.searchParams.get('split') === '1';
        await this.autoCapture.openDraftForConfirmation(draftId, openSplit);
      }
    } catch {
      // Ignore malformed deep links
    }
  }

  private async openQuickAddModal(presetType: TransactionType): Promise<void> {
    const top = await this.modalCtrl.getTop();
    if (top) {
      await top.dismiss();
    }
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent,
      componentProps: { presetType }
    });
    await modal.present();
  }
}
