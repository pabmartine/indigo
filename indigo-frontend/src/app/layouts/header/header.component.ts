import { Component, ElementRef, ViewChild, EventEmitter, HostListener, Input, OnInit, OnDestroy, Output } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService, TranslationChangeEvent } from '@ngx-translate/core';
import { MenuItem } from 'primeng/api/menuitem';
import { Notification } from 'src/app/domain/notification';
import { Search } from 'src/app/domain/search';
import { User } from 'src/app/domain/user';
import { NotificationEnum } from 'src/app/enums/notification.enum.';
import { NotificationService } from 'src/app/services/notification.service';
import { AuthStateService } from 'src/app/services/auth-state.service';
import { Subject, of, timer } from 'rxjs';
import { switchMap, map, takeUntil } from 'rxjs/operators';


@Component({
  selector: 'app-header',
  templateUrl: './header.component.html'
})
export class HeaderComponent implements OnInit, OnDestroy {



  @Input() showSideBar = false;

  @Output() emitterSideBar = new EventEmitter<boolean>();


  items: MenuItem[];
  messages: Notification[] = [];

  search: string;
  private searchSubject = new Subject<{term: string, immediate: boolean}>();
  private destroy$ = new Subject<void>();


  constructor(
    private router: Router,
    public translate: TranslateService,
    private notificationService: NotificationService,
    private authState: AuthStateService) {
  }

  ngOnInit(): void {

    this.translate.onTranslationChange
      .pipe(takeUntil(this.destroy$))
      .subscribe(
      (_event: TranslationChangeEvent) => {
        this.items = this.buildMenu();
      },
    );

    this.items = this.buildMenu();
    this.loadMessagesDeferred();

    // Configurar búsqueda en tiempo real con debounce
    this.searchSubject.pipe(
      switchMap(request => request.immediate ? of(request.term) : timer(300).pipe(map(() => request.term))),
      takeUntil(this.destroy$)
    ).subscribe(searchTerm => {
      this.performSearch(searchTerm);
    });

  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  buildMenu(): MenuItem[] {
    const menu: MenuItem[] = [
      {
        label: this.translate.instant('locale.header.menu.profile'),
        icon: 'menu-icon pi pi-user',
        routerLink: ['/profile'],
        routerLinkActiveOptions: { exact: true },
      },
      { separator: true },
      {
        label: this.translate.instant('locale.header.menu.logout'), icon: 'menu-icon pi pi-sign-out', command: () => this.logout()
      }
    ];
    return menu;
  }

  private loadMessagesDeferred(): void {
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as Window & { requestIdleCallback: (callback: () => void) => void }).requestIdleCallback(() => this.getMessages());
      return;
    }

    setTimeout(() => this.getMessages(), 0);
  }

  getMessages() {
    const user = this.authState.getCurrentUser();
    if (!user) return;

    const successCallback = (data: Notification[]) => {
      this.fillMessages(data, user);
    };

    const errorCallback = (_error: unknown) => {
    };

    if (this.isAdmin()) {
      this.notificationService.findAllNotRead().subscribe({
        next: successCallback,
        error: errorCallback
      });
    } else {
      this.notificationService.findAllByUser(user.username).subscribe({
        next: successCallback,
        error: errorCallback
      });
    }
  }


  fillMessages(data: Notification[], user: User) {
    this.messages = data;
    this.messages.forEach((message) => {

      if (message.type === NotificationEnum.KINDLE) {
        const bookTitle = message.kindle?.title || message.kindle?.book || '';
        const targetUser = user.username === message.user ? user.username : message.user;
        const translationKey = message.kindle?.error
          ? 'locale.messages.kindle.error'
          : 'locale.messages.kindle.ok';

        message.message = this.translate.instant(translationKey, {
          book: bookTitle,
          user: targetUser
        });
      } else {
        message.message = this.translate.instant('locale.messages.upload',
          {
            total: message.upload.total,
            extractError: message.upload.extractError,
            moveError: message.upload.moveError,
            deleteError: message.upload.deleteError,
            newBooks: message.upload.newBooks,
            updatedBooks: message.upload.updatedBooks,
            newAuthors: message.upload.newAuthors,
            newTags: message.upload.newTags
          }
        );

      }
    });
  }

  onSearchInput() {
    const term = (this.search || '').trim();
    // Empty input also cancels the previously scheduled search.
    this.searchSubject.next({term, immediate: !term});
  }

  doSearch() {
    this.searchSubject.next({term: (this.search || '').trim(), immediate: true});
  }

  private performSearch(searchTerm: string) {
    if (!searchTerm) {
      this.router.navigate(["books"]);
      return;
    }
    const search = new Search();
    search.path = searchTerm;
    this.router.navigate(["books"], { queryParams: { adv_search: JSON.stringify(search) } });
  }

  clearSearch() {
    this.search = "";
    this.searchSubject.next({term: '', immediate: true});
  }


  get sectionLabel(): string {
    const sections: Record<string, string> = {
      recommendations: 'recommendations', books: 'books', authors: 'authors',
      categories: 'tags', series: 'series', search: 'search',
      notifications: 'notifications', settings: 'settings'
    };
    const section = this.router.url.split(/[/?#]/)[1];
    if (section === 'profile') return 'locale.header.menu.profile';
    return sections[section] ? 'locale.sidebar.menu.' + sections[section] : '';
  }

  get accountInitial(): string {
    return this.authState.getCurrentUser()?.username?.charAt(0).toUpperCase() || 'I';
  }

  @ViewChild('librarySearch') searchInput: ElementRef<HTMLInputElement>;

  @HostListener('document:keydown', ['$event'])
  focusSearch(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchInput.nativeElement.focus();
    }
  }

  @HostListener('document:keydown.escape')
  dismissNavigation(): void {
    if (this.showSideBar) this.emitterSideBar.emit(false);
  }

  logout() {
    this.authState.clearUser();
    this.router.navigate(['/login']);
  }

  isAdmin() {
    return this.authState.isAdmin();
  }

  markMessageAsRead(id: string) {
    const user = this.authState.getCurrentUser();
    if (!user?.id) return;

    this.notificationService.read(id, user.id).subscribe(
      data => {
        this.messages = this.messages.filter(obj => obj.id !== id);
      }
    );
  }

  showRow(valor: number): boolean {
    return valor > 0;
  }

}
