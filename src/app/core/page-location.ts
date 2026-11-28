import { HashLocationStrategy, Location, PlatformLocation } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/** Keep previously shared #!/ links while using Angular's router for every page. */
@Injectable()
export class HashBangLocationStrategy extends HashLocationStrategy {
    constructor() {
        super(inject(PlatformLocation), '');
    }

    override path(): string {
        return super.path().replace(/^!/, '');
    }

    override prepareExternalUrl(internal: string): string {
        return super.prepareExternalUrl(internal).replace(/^#/, '#!');
    }
}

export interface LocationWriteOptions {
    replace?: boolean;
    fragment?: string | null;
}

@Injectable({ providedIn: 'root' })
export class PageLocation {
    private readonly location = inject(Location);
    private readonly router = inject(Router);
    readonly changes = this.router.events.pipe(filter(event => event instanceof NavigationEnd));

    read(): Record<string, string> {
        const path = this.location.path().split('#', 1)[0];
        const question = path.indexOf('?');
        return question === -1 ? {} : Object.fromEntries(new URLSearchParams(path.slice(question + 1)));
    }

    fragment(): string {
        const path = this.location.path();
        const pound = path.indexOf('#');
        if (pound === -1) return '';
        const fragment = path.slice(pound + 1);
        try {
            return decodeURIComponent(fragment);
        } catch {
            return fragment;
        }
    }

    write(params: Record<string, unknown>, options: LocationWriteOptions = {}): Promise<boolean> {
        const path = this.location.path().split(/[?#]/, 1)[0] || '/search';
        const fragment = options.fragment === undefined ? this.fragment() : options.fragment;
        const queryParams = Object.fromEntries(Object.entries(params).filter(([, value]) => value != null));
        const target = this.router.createUrlTree([path], {
            queryParams,
            fragment: fragment || undefined,
        });
        return this.router.navigateByUrl(target, { replaceUrl: !!options.replace });
    }

    baseUrl(): string {
        const url = new URL(window.location.href);
        url.searchParams.delete('release');
        url.hash = '';
        return url.href;
    }
}
