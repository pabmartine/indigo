import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BookCoverComponent } from './book-cover.component';

describe('BookCoverComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [BookCoverComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  it('renders all 3D book faces and typographic cover fallback', () => {
    const fixture = TestBed.createComponent(BookCoverComponent);
    fixture.componentInstance.title = 'Enviado especial';
    fixture.componentInstance.author = 'Arturo Pérez-Reverte';
    fixture.componentInstance.useLazyImage = false;
    fixture.componentInstance.image = '/cover/1';
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.book-scene')?.getAttribute('tabindex')).toBe('0');
    expect(root.querySelector('.book-3d')).not.toBeNull();
    expect(root.querySelector('.book-back-face')).not.toBeNull();
    expect(root.querySelector('.book-pages-edge')).not.toBeNull();
    expect(root.querySelector('.book-spine-edge')).not.toBeNull();
    expect(root.querySelector('.book-edge-top')).not.toBeNull();
    expect(root.querySelector('.book-edge-bottom')).not.toBeNull();
    expect(root.querySelector('.book-cover-face')).not.toBeNull();
    expect(root.querySelector('.library-type-cover strong')?.textContent).toBe('Enviado especial');
    expect(root.querySelector('.library-type-cover span')?.textContent).toBe('Arturo Pérez-Reverte');
  });

  it('computes 3D perspective and depth proportionally to container width', () => {
    const fixture = TestBed.createComponent(BookCoverComponent);
    const host: HTMLElement = fixture.nativeElement;
    host.style.width = '200px';
    document.body.appendChild(host);
    try {
      fixture.detectChanges();
      const scene = host.querySelector('.book-scene') as HTMLElement;
      const pages = host.querySelector('.book-pages-edge') as HTMLElement;
      const coverFace = host.querySelector('.book-cover-face') as HTMLElement;

      expect(getComputedStyle(scene).perspective).toBe('900px');
      expect(getComputedStyle(pages).width).toBe('26px');
      expect(getComputedStyle(coverFace).transform).toContain('matrix3d');
    } finally {
      host.remove();
    }
  });

  it('falls back to placeholder when static image fails to load', () => {
    const fixture = TestBed.createComponent(BookCoverComponent);
    fixture.componentInstance.useLazyImage = false;
    fixture.componentInstance.image = '/missing-cover.jpg';
    fixture.detectChanges();

    const img: HTMLImageElement = fixture.nativeElement.querySelector('img.book-cover-img');
    expect(img.getAttribute('src')).toBe('/missing-cover.jpg');

    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(img.getAttribute('src')).toBe('./assets/images/unknown.jpg');
  });
});
