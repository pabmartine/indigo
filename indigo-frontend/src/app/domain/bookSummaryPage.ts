import { Book } from './book';

export interface BookSummaryPage {
  items: Book[];
  total?: number;
  hasMore?: boolean;
  page: number;
  size: number;
}

// Older servers return an exact total instead of a lookahead flag.
export function moreBooks(response: BookSummaryPage, loaded: number, size: number): boolean {
  return response.hasMore ?? (response.items?.length === size && loaded < (response.total ?? 0));
}
