import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, of, switchMap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { Book } from '../domain/book';
import { BookSummaryPage } from '../domain/bookSummaryPage';
import { Search } from '../domain/search';


@Injectable({
  providedIn: 'root'
})
export class BookService {

  private service: string = "book";
  private endpoint: string;

  constructor(public http: HttpClient) {
    this.endpoint = environment.endpoint + this.service;
  }

  public count(adv_search: Search): Observable<any> {
    let url = this.endpoint + "/count/search";
    return this.http.post<Search>(url + "/advance", adv_search);
  }

  public getAll(adv_search: Search, page: number,
    size: number,
    sort: string,
    order: string): Observable<any> {
    let url = this.endpoint + "/all/advance?" + "page=" + page + "&size=" + size + "&sort=" + sort + "&order=" + order;
    return this.http.post(url, adv_search);
  }

  public getAllSummary(adv_search: Search, page: number,
    size: number,
    sort: string,
    order: string): Observable<any> {
    let url = this.endpoint + "/all/advance/summary?" + "page=" + page + "&size=" + size + "&sort=" + sort + "&order=" + order;
    return this.http.post(url, adv_search);
  }

  public getAllSummaryPage(adv_search: Search, page: number,
    size: number,
    sort: string,
    order: string, knownTotal = 0): Observable<BookSummaryPage> {
    // Reuse a total only for interior pages of the same search.
    if (page > 0 && (page + 1) * size < knownTotal) {
      return this.getAllSummary(adv_search, page, size, sort, order).pipe(
        switchMap((items: Book[]) => items.length === size
          ? of({ items, page, size, total: knownTotal })
          : this.getAllSummaryPage(adv_search, page, size, sort, order))
      );
    }
    let url = this.endpoint + "/all/advance/summary/page?" + "page=" + page + "&size=" + size + "&sort=" + sort + "&order=" + order;
    return this.http.post<BookSummaryPage>(url, adv_search);
  }

  getEpub(path: string): Observable<Blob> {
    path = path.replace('&', '@_@');
    path = path.replace('[', '@-@');
    path = path.replace(']', '@¡@');
    path = path.replace('`', '@!@');
    return this.http.get(this.endpoint + "/epub?path=" + path, {
      responseType: 'blob'
    });
  }

  getSerie(serie: string, languages: string[]): Observable<Book[]> {
    return this.http.get<Book[]>(this.endpoint + "/serie", { params: { serie, languages: languages.join(",") } });
  }

  getSimilar(similar: string[], languages: string[]): Observable<any> {
    return this.http.get(this.endpoint + "/similar?similar=" + similar + "&languages=" + languages);
  }

  getRecommendationsByBook(recommendations: string[], languages: string[]): Observable<any> {
    return this.http.get(this.endpoint + "/recommendations/book?recommendations=" + recommendations + "&languages=" + languages);
  }

  countRecommendationsByUser(user: string): Observable<any> {
    return this.http.get(this.endpoint + "/recommendations/user/count?user=" + user);
  }

  getRecommendationSummaryPage(user: string, page: number, size: number, sort: string, order: string): Observable<BookSummaryPage> {
    return this.http.get<BookSummaryPage>(this.endpoint + "/recommendations/user/summary/page", {
      params: { user, page: String(page), size: String(size), sort, order }
    });
  }

  getRecommendationsByUser(user: string, page: number,
    size: number,
    sort: string,
    order: string): Observable<any> {
    return this.http.get(this.endpoint + "/recommendations/user?user=" + user + "&page=" + page + "&size=" + size + "&sort=" + sort + "&order=" + order);
  }

  getFavorite(book: string, user: string): Observable<any> {
    return this.http.get(this.endpoint + "/favorite?user=" + user + "&book=" + book);
  }

  getFavorites(user: string): Observable<any> {
    return this.http.get(this.endpoint + "/favorites", { params: { user, summary: "true" } });
  }

  addFavorite(book: string, user: string): Observable<any> {
    return this.http.post(this.endpoint + "/favorite?user=" + user + "&book=" + book, null);
  }

  deleteFavorite(book: string, user: string): Observable<any> {
    return this.http.delete(this.endpoint + "/favorite?user=" + user + "&book=" + book);
  }

  getBookId(id: string): Observable<Book> {
    return this.http.get(this.endpoint + "/id?id=" + id);
  }

  getBookByPath(path: string): Observable<Book> {
    return this.http.get(this.endpoint + "/path?path=" + path);
  }

  getSent(user: string): Observable<any> {
    return this.http.get(this.endpoint + "/sent?user=" + user);
  }

  view(book: string, user: string): Observable<any> {
    return this.http.post(this.endpoint + "/view?user=" + user + "&book=" + book, null);
  }

  getLanguages(): Observable<any> {
    return this.http.get(this.endpoint + "/languages");
  }

  public buildCoverImageUrl(bookId?: string | null): string | null {
    if (!bookId) {
      return null;
    }
    return `${this.endpoint}/cover/${bookId}`;
  }

  deleteBook(id: string): Observable<any> {
    return this.http.delete(this.endpoint + "/delete?id=" + id);
  }

  editBook(book: Book): Observable<any> {
    const payload: any = { ...book };
    if (payload.image && typeof payload.image === 'string' && payload.image.startsWith('http')) {
      delete payload.image;
    }
    return this.http.put(this.endpoint + "/edit", payload);
  }
}
