import { Injectable } from '@angular/core';
import { Book } from '../domain/book';
import { AuthStateService } from './auth-state.service';

interface ReadingPosition {
  id: string;
  title: string;
  author: string;
  cfi: string;
  percent: number | null;
}

@Injectable({ providedIn: 'root' })
export class CurrentReadingService {
  private key = '';
  private position: ReadingPosition | null = null;

  private activeSince: number | null = null;
  private activeTimeKey = '';

  private monthKey(): string {
    const now = new Date();
    return 'indigo.reading-time.' + this.auth.getUsername() + '.' + now.getFullYear() + '.' + (now.getMonth() + 1);
  }

  get minutesThisMonth(): number {
    try {
      return Math.floor(Number(localStorage.getItem(this.monthKey()) || 0) / 60000);
    } catch {
      return 0;
    }
  }

  startTiming(): void {
    if (this.activeSince === null && !document.hidden) {
      this.activeTimeKey = this.monthKey();
      this.activeSince = Date.now();
    }
  }

  stopTiming(): void {
    if (this.activeSince === null) return;
    const elapsed = Math.max(0, Date.now() - this.activeSince);
    this.activeSince = null;
    try {
      const previous = Number(localStorage.getItem(this.activeTimeKey) || 0);
      localStorage.setItem(this.activeTimeKey, String(previous + elapsed));
    } catch {
      // Reading remains available when the browser disables local storage.
    }
  }

  constructor(private auth: AuthStateService) {}

  get current(): ReadingPosition | null {
    const key = 'indigo.reading.' + this.auth.getUsername();
    if (this.key !== key) {
      this.key = key;
      try {
        this.position = JSON.parse(localStorage.getItem(key) || 'null');
      } catch {
        this.position = null;
      }
    }
    return this.position;
  }

  save(book: Book, cfi: string, fraction: number | undefined): void {
    if (!book.id || !book.title || !cfi) return;
    this.key = 'indigo.reading.' + this.auth.getUsername();
    this.position = {
      id: book.id, title: book.title, author: book.authors?.join(', ') || '', cfi,
      percent: Number.isFinite(fraction) ? Math.min(100, Math.max(0, Math.round(fraction * 100))) : null
    };
    try {
      localStorage.setItem(this.key, JSON.stringify(this.position));
    } catch {
      // The position remains available for this session when storage is full.
    }
  }
}
