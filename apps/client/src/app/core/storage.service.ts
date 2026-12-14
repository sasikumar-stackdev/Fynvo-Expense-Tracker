import { Injectable } from '@angular/core';
import {
  Account,
  AppSettings,
  Budget,
  CapturedDraft,
  Category,
  GoalPot,
  MerchantRule,
  RecurringRule,
  SplitExpense,
  SplitGroup,
  SplitMember,
  Transaction
} from '@fynvo/shared';

export type StoreCollectionName =
  | 'accounts'
  | 'categories'
  | 'transactions'
  | 'budgets'
  | 'recurring_rules'
  | 'captured_drafts'
  | 'split_members'
  | 'split_groups'
  | 'split_expenses'
  | 'merchant_rules'
  | 'goal_pots';

const DB_NAME = 'fynvo_offline_db';
const DB_VERSION = 5;
const SETTINGS_STORE = 'settings';
const SETTINGS_KEY = 'app_settings';

@Injectable({ providedIn: 'root' })
export class StorageService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        const collections: StoreCollectionName[] = [
          'accounts',
          'categories',
          'transactions',
          'budgets',
          'recurring_rules',
          'captured_drafts',
          'split_members',
          'split_groups',
          'split_expenses',
          'merchant_rules',
          'goal_pots'
        ];
        for (const name of collections) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' });
          }
        }
        if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
          db.createObjectStore(SETTINGS_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async getAll<T>(storeName: StoreCollectionName): Promise<T[]> {
    const db = await this.getDb();
    return new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  }

  async putOne<T>(storeName: StoreCollectionName, item: T): Promise<void> {
    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async putMany<T>(storeName: StoreCollectionName, items: T[]): Promise<void> {
    if (items.length === 0) return;
    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteOne(storeName: StoreCollectionName, id: string): Promise<void> {
    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async replaceAllData(payload: {
    accounts: Account[];
    categories: Category[];
    transactions: Transaction[];
    budgets: Budget[];
    recurringRules?: RecurringRule[];
    capturedDrafts?: CapturedDraft[];
    splitMembers?: SplitMember[];
    splitGroups?: SplitGroup[];
    splitExpenses?: SplitExpense[];
    merchantRules?: MerchantRule[];
    goalPots?: GoalPot[];
    settings: AppSettings;
  }): Promise<void> {
    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        [
          'accounts',
          'categories',
          'transactions',
          'budgets',
          'recurring_rules',
          'captured_drafts',
          'split_members',
          'split_groups',
          'split_expenses',
          'merchant_rules',
          'goal_pots',
          SETTINGS_STORE
        ],
        'readwrite'
      );
      const writeStore = (name: StoreCollectionName, items: unknown[]) => {
        const store = tx.objectStore(name);
        store.clear();
        for (const item of items) {
          store.put(item);
        }
      };
      writeStore('accounts', payload.accounts);
      writeStore('categories', payload.categories);
      writeStore('transactions', payload.transactions);
      writeStore('budgets', payload.budgets);
      writeStore('recurring_rules', payload.recurringRules ?? []);
      writeStore('captured_drafts', payload.capturedDrafts ?? []);
      writeStore('split_members', payload.splitMembers ?? []);
      writeStore('split_groups', payload.splitGroups ?? []);
      writeStore('split_expenses', payload.splitExpenses ?? []);
      writeStore('merchant_rules', payload.merchantRules ?? []);
      writeStore('goal_pots', payload.goalPots ?? []);
      tx.objectStore(SETTINGS_STORE).put(payload.settings, SETTINGS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getSettings(): Promise<AppSettings | null> {
    const db = await this.getDb();
    return new Promise<AppSettings | null>((resolve, reject) => {
      const tx = db.transaction(SETTINGS_STORE, 'readonly');
      const req = tx.objectStore(SETTINGS_STORE).get(SETTINGS_KEY);
      req.onsuccess = () => resolve((req.result as AppSettings | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SETTINGS_STORE, 'readwrite');
      tx.objectStore(SETTINGS_STORE).put(settings, SETTINGS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
