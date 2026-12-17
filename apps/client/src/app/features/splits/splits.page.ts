import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ActionSheetController,
  AlertController,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonLabel,
  IonMenuButton,
  IonModal,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToggle,
  IonToolbar,
  ModalController,
  ToastController
} from '@ionic/angular/standalone';
import { DebtTransfer, SplitExpense, SplitGroup, SplitMember } from '@fynvo/shared';
import { BackNavigationService } from '../../core/back-navigation.service';
import { ExportService } from '../../core/export.service';
import { FinanceStore } from '../../core/finance.store';
import { SplitExpenseModalComponent } from './split-expense-modal.component';

const GROUP_COLORS = ['#1976d2', '#2e7d32', '#6a1b9a', '#ef6c00', '#00897b', '#c62828'];

@Component({
  selector: 'app-splits-page',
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
    IonLabel,
    IonModal,
    IonToggle
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          @if (selectedGroup() || selectedFriend()) {
            <ion-button (click)="clearDetailSelection()">
              <ion-icon slot="start" name="arrow-back-outline"></ion-icon>
              Back
            </ion-button>
          } @else {
            <ion-menu-button></ion-menu-button>
          }
        </ion-buttons>
        <ion-title>
          @if (selectedGroup(); as grp) {
            {{ grp.name }}
          } @else {
            @if (selectedFriend(); as friend) {
              {{ friend.name }}
            } @else {
              Splits & Shared Bills
            }
          }
        </ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="openManageSplitsMenu()" aria-label="Manage Splitwise options" title="Manage Splitwise">
            <ion-icon slot="icon-only" name="ellipsis-vertical"></ion-icon>
          </ion-button>
          <ion-button (click)="openAddSplitExpense()" [strong]="true">
            <ion-icon slot="start" name="add"></ion-icon>
            Split
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <div class="splits-shell">
        <!-- Detail View: Group -->
        @if (selectedGroup(); as grp) {
          <div class="mm-card detail-header-card">
            <div class="detail-top-row">
              <div class="group-avatar" [style.background]="grp.color">
                <ion-icon [name]="grp.icon || 'people-outline'"></ion-icon>
              </div>
              <div class="detail-title-meta">
                <h2>{{ grp.name }}</h2>
                <div class="mm-muted small-text">{{ grp.memberIds.length }} members</div>
              </div>
              <div class="detail-actions-mini">
                <button type="button" class="icon-action-btn" (click)="shareGroupSummary(grp)" title="Share summary">
                  <ion-icon name="share-social-outline"></ion-icon>
                </button>
                <button type="button" class="icon-action-btn" (click)="openGroupModal(grp)" title="Edit group">
                  <ion-icon name="create-outline"></ion-icon>
                </button>
                <button type="button" class="icon-action-btn danger" (click)="confirmDeleteGroup(grp)" title="Delete group">
                  <ion-icon name="trash-outline"></ion-icon>
                </button>
              </div>
            </div>

            <div class="group-net-banner" [class.pos]="store.getGroupSelfNetMinor(grp.id) > 0" [class.neg]="store.getGroupSelfNetMinor(grp.id) < 0">
              @if (store.getGroupSelfNetMinor(grp.id) > 0) {
                <span>Overall, you are owed <strong>{{ store.formatMoney(store.getGroupSelfNetMinor(grp.id)) }}</strong> in this group</span>
              } @else if (store.getGroupSelfNetMinor(grp.id) < 0) {
                <span>Overall, you owe <strong>{{ store.formatMoney(-store.getGroupSelfNetMinor(grp.id)) }}</strong> in this group</span>
              } @else {
                <span>All settled up in {{ grp.name }}</span>
              }
            </div>

            <div class="simplify-row">
              <div>
                <div class="strong-label">Simplify group debts</div>
                <div class="mm-muted small-text">Combine cross-member debts into fewest payments</div>
              </div>
              <ion-toggle
                [checked]="grp.simplifyDebts"
                (ionChange)="toggleGroupSimplify(grp, $event.detail.checked)"
              ></ion-toggle>
            </div>
          </div>

          <!-- Suggested Repayments -->
          <div class="mm-card section-card">
            <div class="section-head-row">
              <strong>Balances to Settle</strong>
              <ion-button size="small" fill="outline" (click)="openAddSplitExpense(grp.id)">
                <ion-icon slot="start" name="add"></ion-icon>
                Add Expense
              </ion-button>
            </div>

            @if (selectedGroupDebts().length === 0) {
              <div class="empty-inline mm-muted">No pending balances in this group.</div>
            } @else {
              <div class="debt-list">
                @for (debt of selectedGroupDebts(); track debt.fromMemberId + '-' + debt.toMemberId) {
                  <div class="debt-row">
                    <div class="debt-info">
                      <span>
                        <strong>{{ memberName(debt.fromMemberId) }}</strong>
                        pays
                        <strong>{{ memberName(debt.toMemberId) }}</strong>
                      </span>
                      <span class="debt-amount mm-num">{{ store.formatMoney(debt.amountMinor) }}</span>
                    </div>
                    @if (isSelfInvolvedInDebt(debt)) {
                      <ion-button size="small" fill="solid" (click)="openSettleForDebt(debt, grp.id)">
                        Settle
                      </ion-button>
                    }
                  </div>
                }
              </div>
            }
          </div>

          <!-- Group Expense Timeline -->
          <div class="mm-card section-card">
            <div class="section-head-row">
              <strong>Expenses ({{ selectedGroupExpenses().length }})</strong>
              <div class="head-mini-actions">
                @if (selectedGroupExpenses().length > 0) {
                  <ion-button size="small" fill="clear" color="danger" (click)="confirmClearGroupExpenses(grp)">
                    Clear Bills
                  </ion-button>
                }
                <ion-button size="small" fill="clear" (click)="shareGroupSummary(grp)">
                  <ion-icon slot="start" name="share-social-outline"></ion-icon>
                  Share
                </ion-button>
              </div>
            </div>
            @if (selectedGroupExpenses().length === 0) {
              <div class="empty-inline mm-muted">No expenses yet. Tap Add Expense to split a bill.</div>
            } @else {
              <div class="expense-list">
                @for (exp of selectedGroupExpenses(); track exp.id) {
                  <div class="expense-row" (click)="!exp.isSettlement && editSplitExpense(exp)">
                    <div class="exp-badge" [class.settlement]="exp.isSettlement">
                      <ion-icon [name]="exp.isSettlement ? 'checkmark-circle-outline' : 'receipt-outline'"></ion-icon>
                    </div>
                    <div class="exp-main">
                      <div class="exp-title">
                        {{ exp.title }}
                        @if (hasLinkedTx(exp)) {
                          <span class="in-records-pill">In Records</span>
                        }
                      </div>
                      <div class="mm-muted small-text">
                        {{ payerSummary(exp) }} • {{ exp.occurredAt | date:'mediumDate' }}
                        @if (!exp.isSettlement) {
                          <span> • {{ modeLabel(exp.splitMode) }}</span>
                        }
                      </div>
                    </div>
                    <div class="exp-right">
                      <div class="exp-total mm-num">{{ store.formatMoney(exp.totalMinor) }}</div>
                      <div
                        class="exp-self-net small-text mm-num"
                        [class.mm-amount-income]="selfNetForExpense(exp) > 0"
                        [class.mm-amount-expense]="selfNetForExpense(exp) < 0"
                      >
                        {{ selfExpenseLabel(exp) }}
                      </div>
                    </div>
                    <button
                      type="button"
                      class="icon-action-btn danger"
                      (click)="$event.stopPropagation(); confirmDeleteExpense(exp)"
                      title="Delete"
                    >
                      <ion-icon name="trash-outline"></ion-icon>
                    </button>
                  </div>
                }
              </div>
            }
          </div>
        } @else {
          @if (selectedFriend(); as friend) {
            <!-- Detail View: Friend -->
            <div class="mm-card detail-header-card">
              <div class="detail-top-row">
                <div class="friend-avatar">
                  {{ friend.name.slice(0, 1).toUpperCase() }}
                </div>
                <div class="detail-title-meta">
                  <h2>{{ friend.name }}</h2>
                  @if (friend.phoneOrUpi) {
                    <div class="mm-muted small-text">{{ friend.phoneOrUpi }}</div>
                  }
                </div>
                <div class="detail-actions-mini">
                  <button type="button" class="icon-action-btn" (click)="shareFriendSummary(friend)" title="Share reminder">
                    <ion-icon name="share-social-outline"></ion-icon>
                  </button>
                  <button type="button" class="icon-action-btn" (click)="openFriendModal(friend)" title="Edit friend">
                    <ion-icon name="create-outline"></ion-icon>
                  </button>
                  <button type="button" class="icon-action-btn danger" (click)="confirmDeleteFriend(friend)" title="Delete friend">
                    <ion-icon name="trash-outline"></ion-icon>
                  </button>
                </div>
              </div>

              <div class="group-net-banner" [class.pos]="friendNet(friend.id) > 0" [class.neg]="friendNet(friend.id) < 0">
                @if (friendNet(friend.id) > 0) {
                  <span>{{ friend.name }} owes you <strong>{{ store.formatMoney(friendNet(friend.id)) }}</strong></span>
                } @else if (friendNet(friend.id) < 0) {
                  <span>You owe {{ friend.name }} <strong>{{ store.formatMoney(-friendNet(friend.id)) }}</strong></span>
                } @else {
                  <span>All settled up with {{ friend.name }}</span>
                }
              </div>

              <div class="friend-cta-row">
                <ion-button expand="block" (click)="openSettleForFriend(friend)">
                  <ion-icon slot="start" name="cash-outline"></ion-icon>
                  Settle Up
                </ion-button>
                <ion-button expand="block" fill="outline" (click)="openAddSplitExpense(null)">
                  <ion-icon slot="start" name="add"></ion-icon>
                  Split Expense
                </ion-button>
              </div>
            </div>

            <div class="mm-card section-card">
              <div class="section-head-row">
                <strong>Shared History ({{ selectedFriendExpenses().length }})</strong>
                @if (selectedFriendExpenses().length > 0) {
                  <ion-button size="small" fill="clear" color="danger" (click)="confirmClearFriendExpenses(friend)">
                    Clear History
                  </ion-button>
                }
              </div>
              @if (selectedFriendExpenses().length === 0) {
                <div class="empty-inline mm-muted">No shared expenses with {{ friend.name }} yet.</div>
              } @else {
                <div class="expense-list">
                  @for (exp of selectedFriendExpenses(); track exp.id) {
                    <div class="expense-row" (click)="!exp.isSettlement && editSplitExpense(exp)">
                      <div class="exp-badge" [class.settlement]="exp.isSettlement">
                        <ion-icon [name]="exp.isSettlement ? 'checkmark-circle-outline' : 'receipt-outline'"></ion-icon>
                      </div>
                      <div class="exp-main">
                        <div class="exp-title">
                          {{ exp.title }}
                          @if (hasLinkedTx(exp)) {
                            <span class="in-records-pill">In Records</span>
                          }
                        </div>
                        <div class="mm-muted small-text">
                          {{ payerSummary(exp) }} • {{ exp.occurredAt | date:'mediumDate' }}
                        </div>
                      </div>
                      <div class="exp-right">
                        <div class="exp-total mm-num">{{ store.formatMoney(exp.totalMinor) }}</div>
                        <div
                          class="exp-self-net small-text mm-num"
                          [class.mm-amount-income]="selfNetForExpense(exp) > 0"
                          [class.mm-amount-expense]="selfNetForExpense(exp) < 0"
                        >
                          {{ selfExpenseLabel(exp) }}
                        </div>
                      </div>
                      <button
                        type="button"
                        class="icon-action-btn danger"
                        (click)="$event.stopPropagation(); confirmDeleteExpense(exp)"
                      >
                        <ion-icon name="trash-outline"></ion-icon>
                      </button>
                    </div>
                  }
                </div>
              }
            </div>
          } @else {
            <!-- Main Overview -->
            <div class="summary-strip">
              <div class="mm-card kpi-card">
                <span class="mm-muted kpi-label">Owed to you</span>
                <strong class="kpi-val mm-num mm-amount-income">{{ store.formatMoney(store.splitOwedToYouMinor()) }}</strong>
              </div>
              <div class="mm-card kpi-card">
                <span class="mm-muted kpi-label">You owe</span>
                <strong class="kpi-val mm-num mm-amount-expense">{{ store.formatMoney(store.splitYouOweMinor()) }}</strong>
              </div>
              <div class="mm-card kpi-card">
                <span class="mm-muted kpi-label">Net Balance</span>
                <strong
                  class="kpi-val mm-num"
                  [class.mm-amount-income]="store.splitNetMinor() > 0"
                  [class.mm-amount-expense]="store.splitNetMinor() < 0"
                >
                  {{ store.formatMoney(store.splitNetMinor(), true) }}
                </strong>
              </div>
            </div>

            <ion-segment
              [value]="activeTab()"
              (ionChange)="onTabChange($event.detail.value)"
              mode="md"
            >
              <ion-segment-button value="groups">
                <ion-label>Groups ({{ store.activeSplitGroups().length }})</ion-label>
              </ion-segment-button>
              <ion-segment-button value="friends">
                <ion-label>Friends ({{ store.otherSplitMembers().length }})</ion-label>
              </ion-segment-button>
              <ion-segment-button value="activity">
                <ion-label>Activity ({{ store.activeSplitExpenses().length }})</ion-label>
              </ion-segment-button>
            </ion-segment>

            <!-- Tab 1: Groups -->
            @if (activeTab() === 'groups') {
              <div class="tab-toolbar">
                <ion-button size="small" fill="outline" (click)="openGroupModal()">
                  <ion-icon slot="start" name="add"></ion-icon>
                  New Group
                </ion-button>
                <ion-button size="small" (click)="openAddSplitExpense()">
                  <ion-icon slot="start" name="receipt-outline"></ion-icon>
                  Split Bill
                </ion-button>
              </div>

              @if (store.activeSplitGroups().length === 0) {
                <div class="mm-card empty-state-card">
                  <ion-icon name="people-outline" class="empty-ic"></ion-icon>
                  <h3>No Split Groups Yet</h3>
                  <p class="mm-muted">Create a group for Trips, Roommates, or Office Lunches — works 100% offline.</p>
                  <ion-button (click)="openGroupModal()">
                    <ion-icon slot="start" name="add"></ion-icon>
                    Create First Group
                  </ion-button>
                </div>
              } @else {
                <div class="cards-stack">
                  @for (grp of store.activeSplitGroups(); track grp.id) {
                    <div class="mm-card row-card" (click)="selectedGroupId.set(grp.id)">
                      <div class="group-avatar" [style.background]="grp.color">
                        <ion-icon [name]="grp.icon || 'people-outline'"></ion-icon>
                      </div>
                      <div class="row-main">
                        <div class="row-title">{{ grp.name }}</div>
                        <div class="mm-muted small-text">
                          {{ grp.memberIds.length }} members • {{ store.getGroupExpenses(grp.id).length }} expenses
                        </div>
                      </div>
                      <div class="row-right">
                        @if (store.getGroupSelfNetMinor(grp.id) > 0) {
                          <span class="net-tag pos mm-num">Owed {{ store.formatMoney(store.getGroupSelfNetMinor(grp.id)) }}</span>
                        } @else if (store.getGroupSelfNetMinor(grp.id) < 0) {
                          <span class="net-tag neg mm-num">You owe {{ store.formatMoney(-store.getGroupSelfNetMinor(grp.id)) }}</span>
                        } @else {
                          <span class="net-tag settled">Settled</span>
                        }
                        <ion-icon name="chevron-forward" class="mm-muted"></ion-icon>
                      </div>
                    </div>
                  }
                </div>
              }
            }

            <!-- Tab 2: Friends -->
            @if (activeTab() === 'friends') {
              <div class="tab-toolbar">
                <ion-button size="small" fill="outline" (click)="openFriendModal()">
                  <ion-icon slot="start" name="person-add-outline"></ion-icon>
                  Add Friend
                </ion-button>
                <ion-button size="small" (click)="openAddSplitExpense()">
                  <ion-icon slot="start" name="add"></ion-icon>
                  Split 1-on-1
                </ion-button>
              </div>

              @if (store.otherSplitMembers().length === 0) {
                <div class="mm-card empty-state-card">
                  <ion-icon name="person-add-outline" class="empty-ic"></ion-icon>
                  <h3>No Friends Added Yet</h3>
                  <p class="mm-muted">Add friends once and split bills or track IOUs privately offline.</p>
                  <ion-button (click)="openFriendModal()">
                    <ion-icon slot="start" name="person-add-outline"></ion-icon>
                    Add First Friend
                  </ion-button>
                </div>
              } @else {
                <div class="cards-stack">
                  @for (friend of store.otherSplitMembers(); track friend.id) {
                    <div class="mm-card row-card" (click)="selectedFriendId.set(friend.id)">
                      <div class="friend-avatar">{{ friend.name.slice(0, 1).toUpperCase() }}</div>
                      <div class="row-main">
                        <div class="row-title">{{ friend.name }}</div>
                        <div class="mm-muted small-text">{{ friend.phoneOrUpi || 'Tap to view history' }}</div>
                      </div>
                      <div class="row-right">
                        @if (friendNet(friend.id) > 0) {
                          <span class="net-tag pos mm-num">Owes {{ store.formatMoney(friendNet(friend.id)) }}</span>
                        } @else if (friendNet(friend.id) < 0) {
                          <span class="net-tag neg mm-num">Owe {{ store.formatMoney(-friendNet(friend.id)) }}</span>
                        } @else {
                          <span class="net-tag settled">Settled</span>
                        }
                        <ion-icon name="chevron-forward" class="mm-muted"></ion-icon>
                      </div>
                    </div>
                  }
                </div>
              }
            }

            <!-- Tab 3: Activity -->
            @if (activeTab() === 'activity') {
              @if (store.activeSplitExpenses().length === 0) {
                <div class="mm-card empty-state-card">
                  <ion-icon name="receipt-outline" class="empty-ic"></ion-icon>
                  <h3>No Split Activity Yet</h3>
                  <p class="mm-muted">Split any personal expense or add a shared bill to start tracking.</p>
                  <ion-button (click)="openAddSplitExpense()">Split First Bill</ion-button>
                </div>
              } @else {
                <div class="tab-toolbar">
                  <ion-button size="small" fill="outline" (click)="confirmClearSettled()">
                    <ion-icon slot="start" name="checkmark-done-outline"></ion-icon>
                    Clear Settled
                  </ion-button>
                  <ion-button size="small" fill="outline" color="danger" (click)="confirmClearAllActivity()">
                    <ion-icon slot="start" name="trash-outline"></ion-icon>
                    Clear All
                  </ion-button>
                </div>
                <div class="mm-card section-card">
                  <div class="expense-list">
                    @for (exp of store.activeSplitExpenses(); track exp.id) {
                      <div class="expense-row" (click)="!exp.isSettlement && editSplitExpense(exp)">
                        <div class="exp-badge" [class.settlement]="exp.isSettlement">
                          <ion-icon [name]="exp.isSettlement ? 'checkmark-circle-outline' : 'receipt-outline'"></ion-icon>
                        </div>
                        <div class="exp-main">
                          <div class="exp-title">
                            {{ exp.title }}
                            @if (hasLinkedTx(exp)) {
                              <span class="in-records-pill">In Records</span>
                            }
                          </div>
                          <div class="mm-muted small-text">
                            {{ groupName(exp.groupId) }} • {{ payerSummary(exp) }} • {{ exp.occurredAt | date:'mediumDate' }}
                          </div>
                        </div>
                        <div class="exp-right">
                          <div class="exp-total mm-num">{{ store.formatMoney(exp.totalMinor) }}</div>
                          <div
                            class="exp-self-net small-text mm-num"
                            [class.mm-amount-income]="selfNetForExpense(exp) > 0"
                            [class.mm-amount-expense]="selfNetForExpense(exp) < 0"
                          >
                            {{ selfExpenseLabel(exp) }}
                          </div>
                        </div>
                        <button
                          type="button"
                          class="icon-action-btn danger"
                          (click)="$event.stopPropagation(); confirmDeleteExpense(exp)"
                          title="Delete"
                        >
                          <ion-icon name="trash-outline"></ion-icon>
                        </button>
                      </div>
                    }
                  </div>
                </div>
              }
            }
          }
        }
      </div>

      <!-- Create / Edit Group Modal -->
      <ion-modal [isOpen]="groupModalOpen()" (didDismiss)="groupModalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="groupModalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ editingGroupId() ? 'Edit Group' : 'New Split Group' }}</ion-title>
              <ion-buttons slot="end">
                <ion-button [strong]="true" [disabled]="!groupNameText().trim()" (click)="saveGroup()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="modal-stack">
              <div class="field-group">
                <label class="field-label">Group Name</label>
                <input
                  type="text"
                  class="mm-input"
                  [ngModel]="groupNameText()"
                  (ngModelChange)="groupNameText.set($event)"
                  placeholder="e.g., Goa Trip, Apartment 4B, Team Lunch"
                />
              </div>

              <div class="field-group">
                <label class="field-label">Color</label>
                <div class="color-row">
                  @for (c of groupColors; track c) {
                    <button
                      type="button"
                      class="color-dot"
                      [style.background]="c"
                      [class.active]="groupColor() === c"
                      (click)="groupColor.set(c)"
                    ></button>
                  }
                </div>
              </div>

              <div class="field-group">
                <label class="field-label">Members (You are included automatically)</label>
                <div class="chip-grid">
                  @for (friend of store.otherSplitMembers(); track friend.id) {
                    <button
                      type="button"
                      class="member-chip"
                      [class.selected]="groupMemberIds().includes(friend.id)"
                      (click)="toggleGroupMember(friend.id)"
                    >
                      {{ friend.name }}
                    </button>
                  }
                </div>
                <div class="quick-add-row">
                  <input
                    type="text"
                    class="mm-input"
                    [ngModel]="inlineFriendName()"
                    (ngModelChange)="inlineFriendName.set($event)"
                    (keyup.enter)="quickAddFriendToGroup()"
                    placeholder="Add new friend name..."
                  />
                  <ion-button size="small" fill="outline" [disabled]="!inlineFriendName().trim()" (click)="quickAddFriendToGroup()">
                    Add
                  </ion-button>
                </div>
              </div>

              <div class="simplify-row">
                <span>Simplify group debts automatically</span>
                <ion-toggle [checked]="groupSimplify()" (ionChange)="groupSimplify.set($event.detail.checked)"></ion-toggle>
              </div>
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>

      <!-- Add / Edit Friend Modal -->
      <ion-modal [isOpen]="friendModalOpen()" (didDismiss)="friendModalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="friendModalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>{{ editingFriendId() ? 'Edit Friend' : 'Add Friend' }}</ion-title>
              <ion-buttons slot="end">
                <ion-button [strong]="true" [disabled]="!friendNameText().trim()" (click)="saveFriend()">Save</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="modal-stack">
              <div class="field-group">
                <label class="field-label">Name</label>
                <input
                  type="text"
                  class="mm-input"
                  [ngModel]="friendNameText()"
                  (ngModelChange)="friendNameText.set($event)"
                  placeholder="Friend's name"
                />
              </div>
              <div class="field-group">
                <label class="field-label">UPI ID / Phone (Optional, for your reference)</label>
                <input
                  type="text"
                  class="mm-input"
                  [ngModel]="friendUpiText()"
                  (ngModelChange)="friendUpiText.set($event)"
                  placeholder="e.g., friend@okaxis or +91..."
                />
              </div>
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>

      <!-- Settle Up Modal -->
      <ion-modal [isOpen]="settleModalOpen()" (didDismiss)="settleModalOpen.set(false)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start">
                <ion-button (click)="settleModalOpen.set(false)">Cancel</ion-button>
              </ion-buttons>
              <ion-title>Record Settlement</ion-title>
              <ion-buttons slot="end">
                <ion-button [strong]="true" [disabled]="settleMinor() <= 0" (click)="confirmSettle()">Settle</ion-button>
              </ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            <div class="modal-stack">
              <div class="chip-grid">
                <button
                  type="button"
                  class="member-chip"
                  [class.selected]="settleDirection() === 'you_paid'"
                  (click)="settleDirection.set('you_paid')"
                >
                  You paid {{ settleMemberName() }}
                </button>
                <button
                  type="button"
                  class="member-chip"
                  [class.selected]="settleDirection() === 'they_paid'"
                  (click)="settleDirection.set('they_paid')"
                >
                  {{ settleMemberName() }} paid You
                </button>
              </div>

              <div class="field-group">
                <label class="field-label">Amount ({{ store.settings().currencySymbol }})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  class="mm-input mm-num"
                  [ngModel]="settleAmountText()"
                  (ngModelChange)="settleAmountText.set($event === null ? '' : String($event))"
                />
              </div>

              <div class="field-group">
                <label class="field-label">Note (Optional)</label>
                <input
                  type="text"
                  class="mm-input"
                  [ngModel]="settleNote()"
                  (ngModelChange)="settleNote.set($event)"
                  placeholder="e.g., Paid via GPay"
                />
              </div>

              <div class="simplify-row">
                <div>
                  <div class="strong-label">Record in Personal Ledger</div>
                  <div class="mm-muted small-text">Updates your personal Account balance</div>
                </div>
                <ion-toggle [checked]="settleRecordInLedger()" (ionChange)="settleRecordInLedger.set($event.detail.checked)"></ion-toggle>
              </div>

              @if (settleRecordInLedger()) {
                <div class="field-group">
                  <label class="field-label">Account</label>
                  <select class="mm-select" [ngModel]="settleAccountId()" (ngModelChange)="settleAccountId.set($event)">
                    @for (acc of store.activeAccounts(); track acc.id) {
                      <option [value]="acc.id">{{ acc.name }}</option>
                    }
                  </select>
                </div>
              }
            </div>
          </ion-content>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: [`
    .splits-shell {
      max-width: 1040px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-bottom: 32px;
    }
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
      gap: 10px;
    }
    .kpi-card {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
    .kpi-val { font-size: 16px; font-weight: 800; }
    .tab-toolbar {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    @media (min-width: 520px) {
      .tab-toolbar {
        display: flex;
        align-items: center;
        justify-content: flex-end;
      }
    }
    .cards-stack {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .row-card {
      padding: 14px;
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
    }
    .group-avatar, .friend-avatar {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #fff;
      font-size: 20px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .friend-avatar {
      background: var(--ion-color-primary);
    }
    .row-main {
      flex: 1;
      min-width: 0;
    }
    .row-title {
      font-size: 15px;
      font-weight: 700;
    }
    .row-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .net-tag {
      font-size: 12px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--mm-surface-elevated);
    }
    .net-tag.pos {
      color: var(--mm-income);
      background: color-mix(in srgb, var(--mm-income) 14%, var(--mm-surface));
    }
    .net-tag.neg {
      color: var(--mm-expense);
      background: color-mix(in srgb, var(--mm-expense) 14%, var(--mm-surface));
    }
    .net-tag.settled {
      color: var(--mm-text-muted);
    }
    .small-text { font-size: 12px; }
    .strong-label { font-size: 14px; font-weight: 700; }
    .empty-state-card {
      padding: 32px 18px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .empty-ic {
      font-size: 40px;
      color: var(--mm-accent-readable);
    }
    .detail-header-card, .section-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .detail-top-row {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .detail-title-meta {
      flex: 1;
      min-width: 0;
    }
    .detail-title-meta h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
    }
    .detail-actions-mini {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .icon-action-btn {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 17px;
      cursor: pointer;
    }
    .icon-action-btn.danger {
      color: var(--mm-expense);
    }
    .group-net-banner {
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--mm-surface-elevated);
      font-size: 13px;
    }
    .group-net-banner.pos {
      background: color-mix(in srgb, var(--mm-income) 14%, var(--mm-surface));
      color: var(--mm-income);
    }
    .group-net-banner.neg {
      background: color-mix(in srgb, var(--mm-expense) 14%, var(--mm-surface));
      color: var(--mm-expense);
    }
    .simplify-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-top: 4px;
      border-top: 1px solid var(--mm-border);
    }
    .section-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .debt-list, .expense-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .debt-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--mm-surface-elevated);
    }
    .debt-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
    }
    .debt-amount {
      font-size: 15px;
      font-weight: 800;
    }
    .expense-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px;
      border-radius: 12px;
      background: var(--mm-surface-elevated);
      cursor: pointer;
    }
    .exp-badge {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--ion-color-primary) 16%, var(--mm-surface));
      color: var(--mm-accent-readable);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .exp-badge.settlement {
      background: color-mix(in srgb, var(--mm-income) 16%, var(--mm-surface));
      color: var(--mm-income);
    }
    .exp-main {
      flex: 1;
      min-width: 0;
    }
    .exp-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 14px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .in-records-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--ion-color-primary) 13%, transparent);
      color: var(--mm-accent-readable);
      flex-shrink: 0;
    }
    .head-mini-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .exp-right {
      text-align: right;
      flex-shrink: 0;
    }
    .exp-total { font-size: 14px; font-weight: 700; }
    .exp-self-net { font-weight: 700; }
    .friend-cta-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .empty-inline {
      font-size: 13px;
      padding: 8px 0;
    }
    .modal-stack {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .field-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .field-label {
      font-size: 12px;
      font-weight: 700;
      color: var(--mm-text-muted);
    }
    .mm-input, .mm-select {
      width: 100%;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 14px;
      font-weight: 600;
      outline: none;
    }
    .color-row {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }
    .color-dot {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: 2px solid transparent;
      cursor: pointer;
    }
    .color-dot.active {
      border-color: var(--mm-text);
      transform: scale(1.1);
    }
    .chip-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .member-chip {
      padding: 7px 12px;
      border-radius: 999px;
      border: 1px solid var(--mm-border);
      background: var(--mm-surface-elevated);
      color: var(--mm-text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .member-chip.selected {
      background: color-mix(in srgb, var(--ion-color-primary) 16%, var(--mm-surface));
      border-color: var(--ion-color-primary);
      color: var(--mm-accent-readable);
    }
    .quick-add-row {
      display: flex;
      gap: 8px;
      align-items: center;
      margin-top: 6px;
    }
  `]
})
export class SplitsPage {
  private readonly modalCtrl = inject(ModalController);
  private readonly actionSheetCtrl = inject(ActionSheetController);
  private readonly alertCtrl = inject(AlertController);
  private readonly toastCtrl = inject(ToastController);
  private readonly exportService = inject(ExportService);
  private readonly backNav = inject(BackNavigationService);
  readonly store = inject(FinanceStore);

  constructor() {
    const unregister = this.backNav.registerHandler(95, () => {
      if (!this.backNav.isRouteActive('/tabs/splits')) return false;
      if (this.selectedGroup() || this.selectedFriend()) {
        this.clearDetailSelection();
        return true;
      }
      return false;
    });
    inject(DestroyRef).onDestroy(() => unregister());
  }
  protected readonly String = String;
  protected readonly groupColors = GROUP_COLORS;

  readonly activeTab = signal<'groups' | 'friends' | 'activity'>('groups');
  readonly selectedGroupId = signal<string | null>(null);
  readonly selectedFriendId = signal<string | null>(null);

  // Group Modal State
  readonly groupModalOpen = signal(false);
  readonly editingGroupId = signal<string | null>(null);
  readonly groupNameText = signal('');
  readonly groupColor = signal(GROUP_COLORS[0]!);
  readonly groupMemberIds = signal<string[]>([]);
  readonly groupSimplify = signal(true);
  readonly inlineFriendName = signal('');

  // Friend Modal State
  readonly friendModalOpen = signal(false);
  readonly editingFriendId = signal<string | null>(null);
  readonly friendNameText = signal('');
  readonly friendUpiText = signal('');

  // Settle Up Modal State
  readonly settleModalOpen = signal(false);
  readonly settleMemberId = signal<string>('');
  readonly settleGroupId = signal<string | null>(null);
  readonly settleDirection = signal<'you_paid' | 'they_paid'>('they_paid');
  readonly settleAmountText = signal('');
  readonly settleNote = signal('');
  readonly settleRecordInLedger = signal(true);
  readonly settleAccountId = signal('');

  readonly selectedGroup = computed(() =>
    this.selectedGroupId()
      ? this.store.activeSplitGroups().find((g) => g.id === this.selectedGroupId()) ?? null
      : null
  );

  readonly selectedFriend = computed(() =>
    this.selectedFriendId()
      ? this.store.otherSplitMembers().find((m) => m.id === this.selectedFriendId()) ?? null
      : null
  );

  readonly selectedGroupExpenses = computed(() =>
    this.selectedGroupId() ? this.store.getGroupExpenses(this.selectedGroupId()!) : []
  );

  readonly selectedGroupDebts = computed(() =>
    this.selectedGroupId() ? this.store.getGroupDebts(this.selectedGroupId()!) : []
  );

  readonly selectedFriendExpenses = computed(() => {
    const fId = this.selectedFriendId();
    if (!fId) return [];
    const selfId = this.store.selfSplitMemberId();
    return this.store.activeSplitExpenses().filter((exp) => {
      const hasFriend =
        exp.payers.some((p) => p.memberId === fId) || exp.shares.some((s) => s.memberId === fId);
      const hasSelf =
        exp.payers.some((p) => p.memberId === selfId) || exp.shares.some((s) => s.memberId === selfId);
      return hasFriend && hasSelf;
    });
  });

  readonly settleMinor = computed(() => {
    const val = Number(this.settleAmountText());
    if (!Number.isFinite(val) || val <= 0) return 0;
    return Math.round(val * Math.pow(10, this.store.settings().decimalPlaces));
  });

  readonly settleMemberName = computed(() => this.memberName(this.settleMemberId()));

  onTabChange(val: unknown): void {
    const next = String(val ?? 'groups');
    if (next === 'friends' || next === 'activity') {
      this.activeTab.set(next);
    } else {
      this.activeTab.set('groups');
    }
  }

  clearDetailSelection(): void {
    this.selectedGroupId.set(null);
    this.selectedFriendId.set(null);
  }

  friendNet(memberId: string): number {
    return this.store.splitBalancesByMember().get(memberId) ?? 0;
  }

  memberName(id: string): string {
    return this.store.activeSplitMembers().find((m) => m.id === id)?.name ?? 'Member';
  }

  groupName(groupId: string | null): string {
    if (!groupId) return '1-on-1';
    return this.store.activeSplitGroups().find((g) => g.id === groupId)?.name ?? 'Group';
  }

  modeLabel(mode: string): string {
    switch (mode) {
      case 'equal': return 'Equal';
      case 'exact': return 'Exact';
      case 'percent': return '%';
      case 'shares': return 'Shares';
      case 'itemized': return 'By Item';
      default: return mode;
    }
  }

  payerSummary(exp: SplitExpense): string {
    if (exp.payers.length === 1) {
      return `${this.memberName(exp.payers[0]!.memberId)} paid`;
    }
    return `${exp.payers.length} people paid`;
  }

  selfNetForExpense(exp: SplitExpense): number {
    const selfId = this.store.selfSplitMemberId();
    const paid = exp.payers.find((p) => p.memberId === selfId)?.paidMinor ?? 0;
    const owed = exp.shares.find((s) => s.memberId === selfId)?.owedMinor ?? 0;
    return paid - owed;
  }

  selfExpenseLabel(exp: SplitExpense): string {
    if (exp.isSettlement) return 'Settled';
    const net = this.selfNetForExpense(exp);
    if (net > 0) return `Lent ${this.store.formatMoney(net)}`;
    if (net < 0) return `You owe ${this.store.formatMoney(-net)}`;
    return 'Not involved';
  }

  isSelfInvolvedInDebt(debt: DebtTransfer): boolean {
    const selfId = this.store.selfSplitMemberId();
    return debt.fromMemberId === selfId || debt.toMemberId === selfId;
  }

  async openAddSplitExpense(presetGroupId?: string | null): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SplitExpenseModalComponent,
      componentProps: {
        presetGroupId: presetGroupId ?? this.selectedGroupId()
      }
    });
    await modal.present();
  }

  async editSplitExpense(exp: SplitExpense): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SplitExpenseModalComponent,
      componentProps: { existing: exp }
    });
    await modal.present();
  }

  openGroupModal(existing?: SplitGroup): void {
    this.editingGroupId.set(existing?.id ?? null);
    this.groupNameText.set(existing?.name ?? '');
    this.groupColor.set(existing?.color ?? GROUP_COLORS[0]!);
    this.groupMemberIds.set(existing ? [...existing.memberIds] : []);
    this.groupSimplify.set(existing?.simplifyDebts ?? true);
    this.inlineFriendName.set('');
    this.groupModalOpen.set(true);
  }

  toggleGroupMember(id: string): void {
    this.groupMemberIds.update((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
    );
  }

  async quickAddFriendToGroup(): Promise<void> {
    const name = this.inlineFriendName().trim();
    if (!name) return;
    const friend = await this.store.saveSplitMember({ name });
    this.inlineFriendName.set('');
    this.groupMemberIds.update((list) => [...list, friend.id]);
  }

  async saveGroup(): Promise<void> {
    const name = this.groupNameText().trim();
    if (!name) return;
    const grp = await this.store.saveSplitGroup({
      id: this.editingGroupId() ?? undefined,
      name,
      color: this.groupColor(),
      memberIds: this.groupMemberIds(),
      simplifyDebts: this.groupSimplify()
    });
    this.groupModalOpen.set(false);
    this.selectedGroupId.set(grp.id);
  }

  async toggleGroupSimplify(grp: SplitGroup, simplify: boolean): Promise<void> {
    await this.store.saveSplitGroup({
      id: grp.id,
      name: grp.name,
      icon: grp.icon,
      color: grp.color,
      memberIds: grp.memberIds,
      simplifyDebts: simplify
    });
  }

  async confirmDeleteGroup(grp: SplitGroup): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Delete Group?',
      message: `Remove "${grp.name}" from active groups? Existing split expenses stay in Activity.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: async () => {
            await this.store.deleteSplitGroup(grp.id);
            this.selectedGroupId.set(null);
          }
        }
      ]
    });
    await alert.present();
  }

  openFriendModal(existing?: SplitMember): void {
    this.editingFriendId.set(existing?.id ?? null);
    this.friendNameText.set(existing?.name ?? '');
    this.friendUpiText.set(existing?.phoneOrUpi ?? '');
    this.friendModalOpen.set(true);
  }

  async saveFriend(): Promise<void> {
    const name = this.friendNameText().trim();
    if (!name) return;
    await this.store.saveSplitMember({
      id: this.editingFriendId() ?? undefined,
      name,
      phoneOrUpi: this.friendUpiText().trim() || undefined
    });
    this.friendModalOpen.set(false);
  }

  async confirmDeleteFriend(friend: SplitMember): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Remove Friend?',
      message: `Remove ${friend.name} from your friends list?`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Remove',
          role: 'destructive',
          handler: async () => {
            await this.store.deleteSplitMember(friend.id);
            this.selectedFriendId.set(null);
          }
        }
      ]
    });
    await alert.present();
  }

  openSettleForFriend(friend: SplitMember): void {
    const net = this.friendNet(friend.id);
    const dec = this.store.settings().decimalPlaces;
    const factor = Math.pow(10, dec);
    this.settleMemberId.set(friend.id);
    this.settleGroupId.set(null);
    this.settleDirection.set(net >= 0 ? 'they_paid' : 'you_paid');
    this.settleAmountText.set((Math.abs(net) / factor).toFixed(dec));
    this.settleNote.set('');
    this.settleAccountId.set(this.store.activeAccounts()[0]?.id ?? '');
    this.settleRecordInLedger.set(this.store.activeAccounts().length > 0);
    this.settleModalOpen.set(true);
  }

  openSettleForDebt(debt: DebtTransfer, groupId: string): void {
    const selfId = this.store.selfSplitMemberId();
    const otherId = debt.fromMemberId === selfId ? debt.toMemberId : debt.fromMemberId;
    const dec = this.store.settings().decimalPlaces;
    const factor = Math.pow(10, dec);
    this.settleMemberId.set(otherId);
    this.settleGroupId.set(groupId);
    this.settleDirection.set(debt.fromMemberId === selfId ? 'you_paid' : 'they_paid');
    this.settleAmountText.set((debt.amountMinor / factor).toFixed(dec));
    this.settleNote.set('');
    this.settleAccountId.set(this.store.activeAccounts()[0]?.id ?? '');
    this.settleRecordInLedger.set(this.store.activeAccounts().length > 0);
    this.settleModalOpen.set(true);
  }

  async confirmSettle(): Promise<void> {
    if (this.settleMinor() <= 0 || !this.settleMemberId()) return;
    await this.store.settleUpMember({
      otherMemberId: this.settleMemberId(),
      amountMinor: this.settleMinor(),
      direction: this.settleDirection(),
      groupId: this.settleGroupId(),
      accountId: this.settleAccountId() || null,
      recordInLedger: this.settleRecordInLedger(),
      note: this.settleNote()
    });
    this.settleModalOpen.set(false);
    const toast = await this.toastCtrl.create({
      message: 'Settlement recorded',
      duration: 1600,
      position: 'bottom'
    });
    await toast.present();
  }

  hasLinkedTx(exp: SplitExpense): boolean {
    return Boolean(
      exp.linkedTransactionId &&
        this.store.activeTransactions().some((t) => t.id === exp.linkedTransactionId)
    );
  }

  async openManageSplitsMenu(): Promise<void> {
    const sheet = await this.actionSheetCtrl.create({
      header: 'Manage Splitwise',
      buttons: [
        {
          text: 'Clear Settled History',
          icon: 'checkmark-done-outline',
          handler: () => {
            void this.confirmClearSettled();
          }
        },
        {
          text: 'Clear All Split Bills (Keep Groups & Friends)',
          icon: 'receipt-outline',
          role: 'destructive',
          handler: () => {
            void this.confirmClearAllActivity();
          }
        },
        {
          text: 'Reset All Splitwise Data',
          icon: 'trash-outline',
          role: 'destructive',
          handler: () => {
            void this.confirmResetAllSplitwise();
          }
        },
        { text: 'Cancel', role: 'cancel' }
      ]
    });
    await sheet.present();
  }

  async confirmClearGroupExpenses(grp: SplitGroup): Promise<void> {
    const count = this.selectedGroupExpenses().length;
    if (count === 0) return;
    await this.promptClearWithLinkedChoice(
      `Clear ${grp.name} Bills?`,
      `Remove ${count} bill${count === 1 ? '' : 's'} from ${grp.name}?`,
      (alsoDeleteLinked) => this.store.clearGroupSplitExpenses(grp.id, { alsoDeleteLinkedTransactions: alsoDeleteLinked })
    );
  }

  async confirmClearFriendExpenses(friend: SplitMember): Promise<void> {
    const count = this.selectedFriendExpenses().length;
    if (count === 0) return;
    await this.promptClearWithLinkedChoice(
      `Clear History with ${friend.name}?`,
      `Remove ${count} shared entry${count === 1 ? '' : ' entries'} involving ${friend.name}?`,
      (alsoDeleteLinked) => this.store.clearFriendSplitExpenses(friend.id, { alsoDeleteLinkedTransactions: alsoDeleteLinked })
    );
  }

  async confirmClearSettled(): Promise<void> {
    await this.promptClearWithLinkedChoice(
      'Clear Settled History?',
      'Removes expenses inside groups and friend balances that are already settled up to zero.',
      (alsoDeleteLinked) => this.store.clearSettledSplitActivity({ alsoDeleteLinkedTransactions: alsoDeleteLinked })
    );
  }

  async confirmClearAllActivity(): Promise<void> {
    const count = this.store.activeSplitExpenses().length;
    if (count === 0) return;
    await this.promptClearWithLinkedChoice(
      'Clear All Split Bills?',
      `Remove all ${count} split expenses and settlements? Your Groups and Friends list will stay intact.`,
      (alsoDeleteLinked) => this.store.clearAllSplitExpenses({ alsoDeleteLinkedTransactions: alsoDeleteLinked })
    );
  }

  async confirmResetAllSplitwise(): Promise<void> {
    await this.promptClearWithLinkedChoice(
      'Reset All Splitwise Data?',
      'Removes all split bills, settlements, groups, and friends.',
      async (alsoDeleteLinked) => {
        await this.store.clearAllSplitwiseData({ alsoDeleteLinkedTransactions: alsoDeleteLinked });
        this.selectedGroupId.set(null);
        this.selectedFriendId.set(null);
        return 1;
      }
    );
  }

  private async promptClearWithLinkedChoice(
    header: string,
    message: string,
    action: (alsoDeleteLinked: boolean) => Promise<number>
  ): Promise<void> {
    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Clear Split Only',
          handler: () => {
            void action(false).then((n) => this.showClearedToast(n));
          }
        },
        {
          text: 'Clear Split & Records',
          role: 'destructive',
          handler: () => {
            void action(true).then((n) => this.showClearedToast(n));
          }
        }
      ]
    });
    await alert.present();
  }

  private async showClearedToast(count: number): Promise<void> {
    const toast = await this.toastCtrl.create({
      message:
        count > 0
          ? `Cleared ${count} Splitwise ${count === 1 ? 'entry' : 'entries'}.`
          : 'No matching settled Splitwise entries to clear.',
      duration: 2200,
      position: 'bottom'
    });
    await toast.present();
  }

  async confirmDeleteExpense(exp: SplitExpense): Promise<void> {
    const hasLinked = this.hasLinkedTx(exp);
    const alert = await this.alertCtrl.create({
      header: 'Delete Split Entry?',
      message: hasLinked
        ? `Delete "${exp.title}" (${this.store.formatMoney(exp.totalMinor)})? It is also linked to a transaction in Records.`
        : `Delete "${exp.title}" (${this.store.formatMoney(exp.totalMinor)})?`,
      buttons: hasLinked
        ? [
            { text: 'Cancel', role: 'cancel' },
            {
              text: 'Delete Split Only',
              handler: async () => {
                await this.store.deleteSplitExpense(exp.id, { alsoDeleteLinkedTransaction: false });
              }
            },
            {
              text: 'Delete Both',
              role: 'destructive',
              handler: async () => {
                await this.store.deleteSplitExpense(exp.id, { alsoDeleteLinkedTransaction: true });
              }
            }
          ]
        : [
            { text: 'Cancel', role: 'cancel' },
            {
              text: 'Delete',
              role: 'destructive',
              handler: async () => {
                await this.store.deleteSplitExpense(exp.id);
              }
            }
          ]
    });
    await alert.present();
  }

  async shareGroupSummary(grp: SplitGroup): Promise<void> {
    const debts = this.store.getGroupDebts(grp.id);
    const lines: string[] = [
      `📊 ${grp.name} — Fynvo Split Summary`,
      ''
    ];
    if (debts.length === 0) {
      lines.push('All settled up!');
    } else {
      lines.push('Settlements needed:');
      for (const d of debts) {
        lines.push(`• ${this.memberName(d.fromMemberId)} -> ${this.memberName(d.toMemberId)}: ${this.store.formatMoney(d.amountMinor)}`);
      }
    }
    const status = await this.exportService.shareSplitSummary(`${grp.name} Summary`, lines.join('\n'));
    await this.showShareToast(status);
  }

  async shareFriendSummary(friend: SplitMember): Promise<void> {
    const net = this.friendNet(friend.id);
    let summary = `Hi ${friend.name}, we are all settled up on Fynvo!`;
    if (net > 0) {
      summary = `Hi ${friend.name}, friendly reminder on Fynvo splits: your balance owed to me is ${this.store.formatMoney(net)}.`;
    } else if (net < 0) {
      summary = `Hi ${friend.name}, quick note from Fynvo splits: I owe you ${this.store.formatMoney(-net)}.`;
    }
    const status = await this.exportService.shareSplitSummary(`Fynvo Split — ${friend.name}`, summary);
    await this.showShareToast(status);
  }

  private async showShareToast(status: 'shared' | 'copied' | 'failed'): Promise<void> {
    if (status === 'shared') return;
    const toast = await this.toastCtrl.create({
      message: status === 'copied' ? 'Summary copied to clipboard!' : 'Could not open share sheet',
      duration: 1800,
      position: 'bottom'
    });
    await toast.present();
  }
}
