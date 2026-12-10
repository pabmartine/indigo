import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewEncapsulation,
} from '@angular/core';

@Component({
  selector: 'app-book-cover',
  templateUrl: './book-cover.component.html',
  styleUrls: ['./book-cover.component.css'],
  encapsulation: ViewEncapsulation.None,
})
export class BookCoverComponent implements OnChanges {
  @Input() title?: string;
  @Input() author?: string;
  @Input() image?: string | null;
  @Input() lazySource?: string | null;
  @Input() lazyPlaceholder: string = './assets/images/unknown.jpg';
  @Input() useLazyImage: boolean = true;
  @Input() showTypeCover: boolean = true;
  @Input() focusable: boolean = true;
  @Input() ariaLabel?: string;

  @Output() lazyLoaded = new EventEmitter<string>();

  fallbackActive = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['image']) {
      this.fallbackActive = false;
    }
  }

  get effectiveSrc(): string {
    if (this.fallbackActive || !this.image) {
      return this.lazyPlaceholder;
    }
    return this.image;
  }

  get computedAriaLabel(): string | null {
    if (this.ariaLabel !== undefined) {
      return this.ariaLabel;
    }
    if (!this.focusable || !this.title) {
      return null;
    }
    return `Libro ${this.title}. Enfoca o pasa el ratón para ver el canto.`;
  }

  onStaticImageError(): void {
    this.fallbackActive = true;
  }
}
