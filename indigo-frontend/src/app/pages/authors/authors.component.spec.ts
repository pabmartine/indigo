import { NO_ERRORS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { DropdownModule } from 'primeng/dropdown';
import { of, Subject } from 'rxjs';
import { AuthorsComponent } from './authors.component';
import { AuthorService } from 'src/app/services/author.service';
import { AuthStateService } from 'src/app/services/auth-state.service';
import { ImageService } from 'src/app/utils/image.service';

@Pipe({ name: 'translate' })
class TranslateStub implements PipeTransform {
  transform(value: string): string { return value; }
}

describe('Author details from summary cards', () => {
  let component: AuthorsComponent;
  let requests: Subject<any>[];
  let getByName: jasmine.Spy;
  let showDetails: jasmine.Spy;

  beforeEach(() => {
    requests = [];
    getByName = jasmine.createSpy('getByName').and.callFake(() => {
      const response = new Subject<any>();
      requests.push(response);
      return response;
    });
    showDetails = jasmine.createSpy('showDetails');
    component = new AuthorsComponent(
      { getByName, buildCoverImageUrl: (id: string) => '/cover/' + id } as any,
      {} as any, {} as any, {} as any, { detectChanges() {} } as any, {} as any,
      { getCurrentUser: () => ({ languageBooks: ['es'] }) } as any, new ImageService());
    component.authorComponent = { showDetails } as any;
  });

  afterEach(() => component.ngOnDestroy());

  it('loads the stored description for A. A. Attanasio even without sort', () => {
    const summary = { id: 'attanasio', name: 'A. A. Attanasio' };
    component.showDetails(summary);
    expect(getByName).toHaveBeenCalledWith(summary.name);
    expect(showDetails).not.toHaveBeenCalled();
    requests[0].next({ ...summary, description: 'Descripción almacenada', image: 'aW1hZ2U=' });
    expect(showDetails).toHaveBeenCalledWith(jasmine.objectContaining({
      description: 'Descripción almacenada', image: 'data:image/jpeg;base64,aW1hZ2U='
    }));
    expect((summary as any).description).toBeUndefined();
  });

  it('falls back to name for blank sort and preserves image URLs', () => {
    const author = { id: '1', name: 'Author', sort: '   ' };
    component.showDetails(author);
    expect(getByName).toHaveBeenCalledWith('Author');
    requests[0].next({ ...author, description: 'Bio', image: 'https://example.org/photo.jpg' });
    expect(showDetails.calls.mostRecent().args[0].image).toBe('https://example.org/photo.jpg');
  });

  it('still loads full details by sort when present', () => {
    component.showDetails({ id: '1', name: 'Author Name', sort: 'Name, Author' });
    expect(getByName).toHaveBeenCalledWith('Name, Author');
    requests[0].next({ id: '1', name: 'Author Name', description: 'Bio' });
    expect(showDetails.calls.mostRecent().args[0].image).toBe('/cover/1');
  });

  it('does not let a delayed response replace the latest selected author', () => {
    component.showDetails({ id: '1', name: 'First' });
    component.showDetails({ id: '2', name: 'Second' });
    expect(requests[0].observers.length).toBe(0);
    requests[0].next({ name: 'First', description: 'Old' });
    requests[1].next({ name: 'Second', description: 'Current' });
    expect(showDetails).toHaveBeenCalledTimes(1);
    expect(showDetails.calls.mostRecent().args[0].name).toBe('Second');
  });

  it('cancels detail requests when leaving the component', () => {
    component.showDetails({ id: '1', name: 'First' });
    component.ngOnDestroy();
    expect(requests[0].observers.length).toBe(0);
  });
});

describe('AuthorsComponent dropdown and card layout', () => {
  let translations$: Subject<Record<string, string>>;

  beforeEach(async () => {
    sessionStorage.removeItem('authors_order');
    translations$ = new Subject<Record<string, string>>();
    await TestBed.configureTestingModule({
      declarations: [AuthorsComponent, TranslateStub],
      imports: [FormsModule, DropdownModule, NoopAnimationsModule],
      providers: [
        { provide: AuthorService, useValue: {
          getSummaryPage: () => of({ items: [{ id: '1', name: 'Ursula K. Le Guin', numBooks: 24 }], total: 1 }),
          getFavorites: () => of([]),
          buildCoverImageUrl: () => ''
        } },
        { provide: Router, useValue: { navigate: jasmine.createSpy('navigate') } },
        { provide: TranslateService, useValue: {
          get: () => translations$.asObservable(),
          instant: (key: string) => key
        } },
        { provide: AuthStateService, useValue: { getCurrentUser: () => ({ username: '', languageBooks: ['es'] }), getLanguageBooks: () => ['es'] } },
        ImageService
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
  });

  afterEach(() => sessionStorage.removeItem('authors_order'));

  it('displays the default sort option in the dropdown even when translations load asynchronously', async () => {
    const fixture = TestBed.createComponent(AuthorsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const initialLabel = fixture.nativeElement.querySelector('.p-dropdown-label') as HTMLElement;
    expect(initialLabel?.textContent?.trim()).toBe('Total (Desc)');

    translations$.next({
      'locale.authors.order_by.total.desc': 'Autores con más libros',
      'locale.authors.order_by.total.asc': 'Autores con menos libros',
      'locale.authors.order_by.sort.asc': 'Nombre (A-Z)',
      'locale.authors.order_by.sort.desc': 'Nombre (Z-A)'
    });
    translations$.complete();
    await fixture.whenStable();
    fixture.detectChanges();

    const translatedLabel = fixture.nativeElement.querySelector('.p-dropdown-label') as HTMLElement;
    expect(translatedLabel?.textContent?.trim()).toBe('Autores con más libros');
  });

  it('renders author cards as horizontal rows matching the POC layout', async () => {
    const fixture = TestBed.createComponent(AuthorsComponent);
    fixture.componentInstance.authors = [{ id: '1', name: 'Ursula K. Le Guin', numBooks: 24 }];
    fixture.detectChanges();
    await fixture.whenStable();

    const card = fixture.nativeElement.querySelector('.library-author-card') as HTMLElement;
    expect(card).not.toBeNull();
    expect(getComputedStyle(card).flexDirection).toBe('row');
  });
});
