import { ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { ApiService } from '../services/api.service';

export type ClientUserRow = {
  email: string;
  role: string;
  createdAt?: string;
};

@Component({
  selector: 'app-client-users',
  standalone: false,
  templateUrl: './client-users.component.html',
  styleUrl: './client-users.component.scss'
})
export class ClientUsersComponent implements OnInit, OnDestroy {
  clientCode = '';
  clientName = '';
  userRows: ClientUserRow[] = [];
  loading = false;
  loadError = '';
  actionMessage = '';

  searchQuery = '';
  pageIndex = 0;
  pageSize = 25;
  readonly pageSizeOptions: number[] = [10, 25, 50, 100];

  inviteEmail = '';
  inviteError = '';
  invitingOwner = false;

  @ViewChild('ownerInviteDialog') private ownerInviteDialog?: ElementRef<HTMLDialogElement>;
  private routeSub?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.paramMap.subscribe(() => {
      const code = this.route.snapshot.paramMap.get('code')?.trim() ?? '';
      this.ownerInviteDialog?.nativeElement.close();
      this.clientCode = code;
      const navState =
        typeof history !== 'undefined' ? (history.state as { clientName?: string } | null) : null;
      const fromState = (navState?.clientName ?? '').trim();
      this.clientName = fromState || code;
      this.pageIndex = 0;
      this.searchQuery = '';
      this.actionMessage = '';
      void this.loadUsers();
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
  }

  get visibleUsers(): ClientUserRow[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) {
      return this.userRows;
    }
    return this.userRows.filter((u) => {
      const hay = [u.email, u.role, u.createdAt ?? ''].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  get pagedUsers(): ClientUserRow[] {
    const list = this.visibleUsers;
    const start = this.pageIndex * this.pageSize;
    return list.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    const n = this.visibleUsers.length;
    return Math.max(1, Math.ceil(n / this.pageSize));
  }

  get pageRangeStart(): number {
    if (!this.visibleUsers.length) {
      return 0;
    }
    return this.pageIndex * this.pageSize + 1;
  }

  get pageRangeEnd(): number {
    return Math.min((this.pageIndex + 1) * this.pageSize, this.visibleUsers.length);
  }

  get emptyHint(): string {
    if (this.loading || this.loadError) {
      return '';
    }
    if (!this.userRows.length) {
      return 'No users listed for this client.';
    }
    if (!this.visibleUsers.length) {
      return 'No users match your search.';
    }
    return '';
  }

  onSearchChange(): void {
    this.pageIndex = 0;
  }

  onPageSizeChange(size: number): void {
    this.pageSize = Number(size);
    this.pageIndex = 0;
  }

  prevPage(): void {
    this.pageIndex = Math.max(0, this.pageIndex - 1);
  }

  nextPage(): void {
    this.pageIndex = Math.min(this.totalPages - 1, this.pageIndex + 1);
  }

  backToClients(): void {
    void this.router.navigate(['/clients']);
  }

  openInviteDialog(dialog: HTMLDialogElement): void {
    this.inviteEmail = '';
    this.inviteError = '';
    this.actionMessage = '';
    dialog.showModal();
  }

  async submitOwnerInvite(dialog: HTMLDialogElement): Promise<void> {
    if (this.invitingOwner) {
      return;
    }

    const email = this.inviteEmail.trim();
    const clientCode = this.clientCode;
    const accessToken = localStorage.getItem('accessToken');
    if (!email) {
      this.inviteError = 'Email is required.';
      return;
    }
    if (!clientCode) {
      this.inviteError = 'Missing client code.';
      return;
    }
    if (!accessToken) {
      this.inviteError = 'Session expired. Please log in again.';
      return;
    }

    this.invitingOwner = true;
    this.inviteError = '';
    try {
      const { emailSent } = await this.api.inviteClientOwner(clientCode, email, accessToken);
      dialog.close();
      if (clientCode === this.clientCode) {
        this.actionMessage = emailSent
          ? 'Owner invitation sent.'
          : 'Owner invitation created, but the email could not be sent.';
      }
    } catch (error) {
      this.inviteError = this.ownerInviteError(error);
    } finally {
      this.invitingOwner = false;
      this.cdr.markForCheck();
    }
  }

  private ownerInviteError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error;
      switch (body?.code ?? body?.error ?? body?.message ?? body) {
        case 'email_required':
          return 'Email is required.';
        case 'invalid_email':
          return 'Email is invalid.';
      }
      switch (error.status) {
        case 401:
          return 'Session expired. Please log in again.';
        case 403:
          return 'Karta staff access is turned off for this client.';
        case 404:
          return 'Client not found.';
        case 409:
          return 'This user is already a member of this client.';
      }
    }
    return 'Unable to invite an owner right now.';
  }

  private clampPageIndex(): void {
    const maxIdx = Math.max(0, this.totalPages - 1);
    if (this.pageIndex > maxIdx) {
      this.pageIndex = maxIdx;
    }
  }

  async loadUsers(): Promise<void> {
    const code = (this.clientCode ?? '').trim();
    if (!code) {
      return;
    }
    this.loading = true;
    this.loadError = '';

    const accessToken = localStorage.getItem('accessToken');
    if (!accessToken) {
      this.loading = false;
      this.loadError = 'Session expired. Please log in again.';
      return;
    }

    try {
      const res = await this.api.getClientUsers(code, accessToken);
      const raw = res.users ?? [];
      this.userRows = raw.map((u) => ({
        email: (u.email ?? '').trim() || '—',
        role: (u.role ?? '').trim() || '—',
        createdAt: u.createdAt
      }));
    } catch (error) {
      console.error(error);
      this.loadError = 'Unable to load users for this client.';
      this.userRows = [];
    } finally {
      this.loading = false;
      this.clampPageIndex();
      this.cdr.markForCheck();
    }
  }
}
