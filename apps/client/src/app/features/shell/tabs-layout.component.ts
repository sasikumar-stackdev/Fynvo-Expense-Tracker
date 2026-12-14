import { CommonModule } from '@angular/common';
import { Component, HostListener, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonMenu,
  IonMenuToggle,
  IonSplitPane,
  IonTabBar,
  IonTabButton,
  IonTitle,
  IonToolbar,
  MenuController,
  ModalController
} from '@ionic/angular/standalone';
import { ThemeMode } from '@fynvo/shared';
import { FinanceStore } from '../../core/finance.store';
import { TransactionModalComponent } from '../transaction-modal/transaction-modal.component';

@Component({
  selector: 'app-tabs-layout',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    IonSplitPane,
    IonMenu,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonIcon,
    IonLabel,
    IonMenuToggle,
    IonButton,
    IonTabBar,
    IonTabButton
  ],
  template: `
    <ion-split-pane contentId="main-content" when="(min-width: 768px)">
      <ion-menu contentId="main-content" type="overlay">
        <ion-header>
          <ion-toolbar>
            <ion-title>
              <span class="brand-title">
                <img src="logo.svg" alt="Fynvo" class="brand-logo" />
                <span>Fynvo</span>
              </span>
            </ion-title>
          </ion-toolbar>
        </ion-header>

        <ion-content class="sidebar-content">
          <div class="sidebar-shell">
            <div class="sidebar-wallet-card mm-card">
              <span class="wallet-label mm-muted">NET BALANCE</span>
              <strong class="mm-num wallet-balance">{{ store.formatMoney(store.totalNetWorthMinor()) }}</strong>
              <ion-button expand="block" size="small" (click)="openNewTransaction()" class="sidebar-add-btn">
                <ion-icon slot="start" name="add"></ion-icon>
                New Record (N)
              </ion-button>
            </div>

            <ion-list lines="none" class="nav-list">
              @for (item of navItems; track item.path) {
                <ion-menu-toggle auto-hide="false">
                  <ion-item
                    button
                    [routerLink]="item.path"
                    routerLinkActive="active-nav-item"
                    [detail]="false"
                    (click)="onNavSelect()"
                  >
                    <ion-icon slot="start" [name]="item.icon"></ion-icon>
                    <ion-label>{{ item.label }}</ion-label>
                  </ion-item>
                </ion-menu-toggle>
              }
            </ion-list>

            <div class="sidebar-footer">
              <div class="theme-switcher mm-card">
                <span class="theme-switcher-label mm-muted">Theme</span>
                <div class="theme-seg">
                  @for (opt of themeModes; track opt.mode) {
                    <button
                      type="button"
                      class="theme-chip"
                      [class.active]="store.settings().themeMode === opt.mode"
                      (click)="setThemeMode(opt.mode)"
                      [title]="opt.label"
                    >
                      <ion-icon [name]="opt.icon"></ion-icon>
                      <span>{{ opt.label }}</span>
                    </button>
                  }
                </div>
              </div>
            </div>
          </div>
        </ion-content>
      </ion-menu>

      <div class="main-shell" id="main-content">
        <div class="page-outlet-host">
          <router-outlet></router-outlet>
        </div>

        <ion-tab-bar class="mm-mobile-only mobile-bottom-bar">
          @for (tab of mobileTabs; track tab.path) {
            <ion-tab-button
              [tab]="tab.tab"
              [selected]="isActiveRoute(tab.path)"
              (click)="navigateTo(tab.path)"
            >
              <ion-icon [name]="tab.icon"></ion-icon>
              <ion-label>{{ tab.label }}</ion-label>
            </ion-tab-button>
          }
        </ion-tab-bar>
      </div>
    </ion-split-pane>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }
    .main-shell {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      position: relative;
      background: var(--mm-bg);
    }
    .page-outlet-host {
      flex: 1;
      min-height: 0;
      position: relative;
      display: flex;
      flex-direction: column;
    }
    .mobile-bottom-bar {
      flex-shrink: 0;
      border-top: 1px solid var(--mm-border);
      --background: var(--mm-surface);
    }
    .mobile-bottom-bar ion-tab-button {
      transition: transform 0.16s var(--mm-ease);
    }
    .mobile-bottom-bar ion-tab-button.tab-selected ion-icon {
      transform: translateY(-2px) scale(1.08);
    }
    .sidebar-content {
      --padding-top: 10px;
      --background: var(--mm-surface);
    }
    .brand-title {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      vertical-align: middle;
    }
    .brand-logo {
      width: 26px;
      height: 26px;
      border-radius: 7px;
      display: block;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
    }
    .sidebar-shell {
      min-height: 100%;
      display: flex;
      flex-direction: column;
    }
    .sidebar-wallet-card {
      margin: 8px 12px 14px;
      padding: 16px 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      background: var(--mm-surface-elevated);
    }
    .wallet-label {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
    }
    .wallet-balance {
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 10px;
    }
    .sidebar-add-btn {
      --border-radius: 10px;
      font-weight: 700;
      letter-spacing: 0.01em;
      transition: transform 0.14s var(--mm-ease);
    }
    .sidebar-add-btn:active {
      transform: scale(0.97);
    }
    .nav-list {
      padding: 0 10px;
      background: transparent;
      flex: 1;
    }
    .nav-list ion-item {
      --border-radius: 12px;
      --background: transparent;
      --padding-start: 12px;
      margin-bottom: 4px;
      font-weight: 600;
      font-size: 14px;
      transition: transform 0.15s var(--mm-ease);
    }
    .nav-list ion-item:hover {
      --background: color-mix(in srgb, var(--ion-color-primary) 8%, transparent);
      transform: translateX(3px);
    }
    .nav-list ion-item.active-nav-item {
      --background: var(--ion-color-primary);
      --color: #ffffff;
      font-weight: 700;
      box-shadow: 0 4px 12px color-mix(in srgb, var(--ion-color-primary) 30%, transparent);
    }
    .nav-list ion-item.active-nav-item ion-icon {
      color: #ffffff;
    }
    .sidebar-footer {
      padding: 12px;
    }
    .theme-switcher {
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: var(--mm-surface-elevated);
    }
    .theme-switcher-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .theme-seg {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
    }
    .theme-chip {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      padding: 7px 4px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: var(--mm-surface);
      color: var(--mm-text-muted);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.16s var(--mm-ease);
    }
    .theme-chip ion-icon {
      font-size: 15px;
    }
    .theme-chip.active {
      background: var(--ion-color-primary);
      color: #ffffff;
      border-color: var(--ion-color-primary);
    }
  `]
})
export class TabsLayoutComponent {
  private readonly router = inject(Router);
  private readonly modalCtrl = inject(ModalController);
  private readonly menuCtrl = inject(MenuController);
  readonly store = inject(FinanceStore);

  readonly themeModes: ReadonlyArray<{ mode: ThemeMode; label: string; icon: string }> = [
    { mode: 'light', label: 'Light', icon: 'sunny-outline' },
    { mode: 'dark', label: 'Dark', icon: 'moon-outline' },
    { mode: 'system', label: 'System', icon: 'contrast-outline' }
  ];

  readonly navItems = [
    { path: '/tabs/records', label: 'Records', icon: 'receipt-outline' },
    { path: '/tabs/analysis', label: 'Analysis', icon: 'pie-chart-outline' },
    { path: '/tabs/budgets', label: 'Budgets & Goals', icon: 'calculator-outline' },
    { path: '/tabs/splits', label: 'Splits', icon: 'people-outline' },
    { path: '/tabs/accounts', label: 'Accounts', icon: 'wallet-outline' },
    { path: '/tabs/categories', label: 'Categories', icon: 'layers-outline' },
    { path: '/tabs/settings', label: 'Settings & Sync', icon: 'settings-outline' }
  ];

  readonly mobileTabs = [
    { tab: 'records', path: '/tabs/records', label: 'Records', icon: 'receipt-outline' },
    { tab: 'analysis', path: '/tabs/analysis', label: 'Analysis', icon: 'pie-chart-outline' },
    { tab: 'budgets', path: '/tabs/budgets', label: 'Budgets', icon: 'calculator-outline' },
    { tab: 'splits', path: '/tabs/splits', label: 'Splits', icon: 'people-outline' },
    { tab: 'accounts', path: '/tabs/accounts', label: 'Accounts', icon: 'wallet-outline' }
  ];

  isActiveRoute(path: string): boolean {
    return this.router.url.startsWith(path);
  }

  async navigateTo(path: string): Promise<void> {
    await this.router.navigateByUrl(path);
  }

  async setThemeMode(mode: ThemeMode): Promise<void> {
    await this.store.updateSettings({ themeMode: mode });
  }

  @HostListener('window:keydown', ['$event'])
  async onShortcut(event: KeyboardEvent): Promise<void> {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey) {
      const topModal = await this.modalCtrl.getTop();
      if (!topModal) {
        event.preventDefault();
        await this.openNewTransaction();
      }
    }
  }

  async onNavSelect(): Promise<void> {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      await this.menuCtrl.close();
    }
  }

  async openNewTransaction(): Promise<void> {
    await this.onNavSelect();
    const modal = await this.modalCtrl.create({
      component: TransactionModalComponent
    });
    await modal.present();
  }
}
