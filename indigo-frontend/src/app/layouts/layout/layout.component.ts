import { Router } from '@angular/router';
import { Component } from '@angular/core';

@Component({
  selector: 'app-layout',
  templateUrl: './layout.component.html'
})
export class LayoutComponent {
  sideBar = false;
  constructor(private router: Router) {}

  get section(): string {
    return this.router.url.split(/[/?#]/)[1] || 'books';
  }

  get titleKey(): string {
    if (this.section === 'categories') return 'locale.sidebar.menu.tags';
    if (this.section === 'profile') return 'locale.header.menu.profile';
    return 'locale.sidebar.menu.' + this.section;
  }

  showSideBar(show: boolean): void {
    this.sideBar = show;
  }
}
