import { CurrentReadingService } from 'src/app/services/current-reading.service';
import { Component, EventEmitter, Input, Output, OnDestroy, OnInit } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { MenuItem } from 'primeng/api/menuitem';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AuthStateService } from 'src/app/services/auth-state.service';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html'
})
export class SidebarComponent implements OnInit, OnDestroy {

  @Input() show = false;
  @Output() dismiss = new EventEmitter<void>();

  items: MenuItem[];

  private destroy$ = new Subject<void>();

  constructor(
    public translate: TranslateService,
    public reading: CurrentReadingService,
    private authState: AuthStateService
  ) { }

  ngOnInit(): void {
    this.translate.onTranslationChange
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.items = this.buildMenu();
      });

    this.items = this.buildMenu();
  }

  buildMenu(): MenuItem[] {
    const menu: MenuItem[] = [

      {
        label: this.translate.instant('locale.sidebar.menu.recommendations'),
        icon: 'menu-item-icon pi pi-star',
        routerLink: ['/recommendations'],
        routerLinkActiveOptions: { exact: true },
      },{
        label: this.translate.instant('locale.sidebar.menu.books'),
        icon: 'menu-item-icon pi pi-book',
        routerLink: ['/books'],
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: this.translate.instant('locale.sidebar.menu.authors'),
        icon: 'menu-item-icon pi pi-user-edit',
        routerLink: ['/authors'],
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: this.translate.instant('locale.sidebar.menu.tags'),
        icon: 'menu-item-icon pi pi-tags',
        routerLink: ['/categories'],
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: this.translate.instant('locale.sidebar.menu.series'),
        icon: 'menu-item-icon pi pi-th-large',
        routerLink: ['/series'],
        routerLinkActiveOptions: { exact: true },
      },
      {separator:true},
      {
        label: this.translate.instant('locale.sidebar.menu.search'),
        icon: 'menu-item-icon pi pi-search-plus',
        routerLink: ['/search'],
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: this.translate.instant('locale.sidebar.menu.notifications'),
        icon: 'menu-icon pi pi-bell',
        routerLink: ['/notifications'],
        routerLinkActiveOptions: { exact: true },
        visible: this.isAdmin()
      },
      {
        label: this.translate.instant('locale.sidebar.menu.settings'),
        icon: 'menu-icon pi pi-cog',
        routerLink: ['/settings'],
        routerLinkActiveOptions: { exact: true },
        visible: this.isAdmin()
      },
    ];
    return menu;
  }

  isAdmin(){
    return this.authState.isAdmin();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

}
