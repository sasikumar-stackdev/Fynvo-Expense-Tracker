import { Injectable, NgZone, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import {
  ActionSheetController,
  AlertController,
  MenuController,
  ModalController,
  Platform,
  PopoverController,
  ToastController
} from '@ionic/angular/standalone';
import { Subscription, filter } from 'rxjs';
import { PinService } from './pin.service';

export interface BackHandlerEntry {
  id: number;
  priority: number;
  handler: () => boolean | Promise<boolean>;
}

const HOME_ROUTE = '/tabs/records';
const EXIT_CONFIRM_WINDOW_MS = 2200;

@Injectable({ providedIn: 'root' })
export class BackNavigationService {
  private readonly router = inject(Router);
  private readonly ngZone = inject(NgZone);
  private readonly platform = inject(Platform);
  private readonly modalCtrl = inject(ModalController);
  private readonly alertCtrl = inject(AlertController);
  private readonly actionSheetCtrl = inject(ActionSheetController);
  private readonly popoverCtrl = inject(PopoverController);
  private readonly menuCtrl = inject(MenuController);
  private readonly toastCtrl = inject(ToastController);
  private readonly pinService = inject(PinService);

  private initialized = false;
  private nextHandlerId = 1;
  private handlers: BackHandlerEntry[] = [];
  private routeHistory: string[] = [];
  private suppressNextHistoryPush = false;
  private isHandling = false;
  private lastHandledAt = 0;
  private lastRootExitPromptAt = 0;

  private routerSub: Subscription | null = null;
  private ionicBackSub: Subscription | null = null;
  private nativeBackHandle: PluginListenerHandle | null = null;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    const initialUrl = this.normalizeRoute(this.router.url);
    this.routeHistory = initialUrl ? [initialUrl] : [HOME_ROUTE];

    this.routerSub = this.router.events
      .pipe(filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd))
      .subscribe((ev) => {
        const nextUrl = this.normalizeRoute(ev.urlAfterRedirects || ev.url);
        if (!nextUrl) return;
        if (this.suppressNextHistoryPush) {
          this.suppressNextHistoryPush = false;
          return;
        }
        const top = this.routeHistory[this.routeHistory.length - 1];
        if (top !== nextUrl) {
          this.routeHistory.push(nextUrl);
          if (this.routeHistory.length > 24) {
            this.routeHistory = this.routeHistory.slice(-24);
          }
        }
      });

    if (Capacitor.isNativePlatform()) {
      void App.addListener('backButton', () => {
        this.triggerBackPress();
      }).then((handle) => {
        this.nativeBackHandle = handle;
      });
    }

    this.ionicBackSub = this.platform.backButton.subscribeWithPriority(10, () => {
      this.triggerBackPress();
    });
  }

  registerHandler(
    priority: number,
    handler: () => boolean | Promise<boolean>
  ): () => void {
    const id = this.nextHandlerId++;
    this.handlers.push({ id, priority, handler });
    this.handlers.sort((a, b) => b.priority - a.priority || b.id - a.id);

    return () => {
      this.handlers = this.handlers.filter((h) => h.id !== id);
    };
  }

  isRouteActive(prefix: string): boolean {
    return this.normalizeRoute(this.router.url).startsWith(prefix);
  }

  private triggerBackPress(): void {
    const now = Date.now();
    if (this.isHandling || now - this.lastHandledAt < 260) {
      return;
    }
    this.lastHandledAt = now;
    void this.ngZone.run(() => this.handleBackPress());
  }

  private async handleBackPress(): Promise<void> {
    if (this.isHandling) return;
    this.isHandling = true;

    try {
      // 1. Never bypass native app lock screen
      if (this.pinService.isLocked()) {
        if (Capacitor.isNativePlatform()) {
          await App.minimizeApp();
        }
        return;
      }

      // 2. Dismiss active Ionic overlays (ActionSheet -> Popover -> Alert -> Modal)
      if (await this.dismissTopOverlay()) {
        return;
      }

      // 3. Close open side drawer menu
      if (await this.menuCtrl.isOpen()) {
        await this.menuCtrl.close();
        return;
      }

      // 4. Run contextual page/component handlers (selection mode, sub-views, search, pickers)
      for (const entry of [...this.handlers]) {
        try {
          if (await entry.handler()) {
            return;
          }
        } catch {
          // Continue chain cleanly
        }
      }

      // 5. Navigate back along tab/route history
      const current = this.normalizeRoute(this.router.url);
      if (this.routeHistory.length > 1) {
        this.routeHistory.pop();
        const prev = this.routeHistory[this.routeHistory.length - 1] || HOME_ROUTE;
        if (prev !== current) {
          this.suppressNextHistoryPush = true;
          await this.router.navigateByUrl(prev);
          return;
        }
      }

      if (current && current !== HOME_ROUTE) {
        this.routeHistory = [HOME_ROUTE];
        this.suppressNextHistoryPush = true;
        await this.router.navigateByUrl(HOME_ROUTE);
        return;
      }

      // 6. On root Records screen: double-back prompt to minimize cleanly
      if (Capacitor.isNativePlatform()) {
        const now = Date.now();
        if (now - this.lastRootExitPromptAt < EXIT_CONFIRM_WINDOW_MS) {
          this.lastRootExitPromptAt = 0;
          await App.minimizeApp();
        } else {
          this.lastRootExitPromptAt = now;
          const toast = await this.toastCtrl.create({
            message: 'Press back again to exit Fynvo',
            duration: 2000,
            position: 'bottom'
          });
          await toast.present();
        }
      }
    } finally {
      this.isHandling = false;
    }
  }

  private async dismissTopOverlay(): Promise<boolean> {
    const actionSheet = await this.actionSheetCtrl.getTop();
    if (actionSheet) {
      await actionSheet.dismiss();
      return true;
    }

    const popover = await this.popoverCtrl.getTop();
    if (popover) {
      await popover.dismiss();
      return true;
    }

    const alert = await this.alertCtrl.getTop();
    if (alert) {
      await alert.dismiss();
      return true;
    }

    const modal = await this.modalCtrl.getTop();
    if (modal) {
      await modal.dismiss(undefined, 'cancel');
      return true;
    }

    if (typeof document !== 'undefined') {
      const inlineModal = document.querySelector('ion-modal.show-modal') as HTMLIonModalElement | null;
      if (inlineModal && typeof inlineModal.dismiss === 'function') {
        await inlineModal.dismiss(undefined, 'cancel');
        return true;
      }
    }

    return false;
  }

  private normalizeRoute(url: string): string {
    const clean = (url || '').split('?')[0] ?? '';
    return clean.startsWith('#') ? clean.slice(1) : clean;
  }

  destroy(): void {
    this.routerSub?.unsubscribe();
    this.ionicBackSub?.unsubscribe();
    void this.nativeBackHandle?.remove();
    this.nativeBackHandle = null;
  }
}
