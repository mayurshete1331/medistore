import { Component, inject, signal, computed } from '@angular/core';
import { Router, RouterOutlet, NavigationEnd } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';

import { NavbarComponent } from './components/layout/navbar/navbar.component';
import { filter } from 'rxjs';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, NavbarComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  title = 'medi';
  private router = inject(Router);
  private swUpdate = inject(SwUpdate);

  currentUrl = signal<string>(typeof window !== 'undefined' ? window.location.pathname : '');

  isAuthPage = computed(() => {
    const url = this.currentUrl();
    return url.startsWith('/login') || url.includes('login');
  });

  constructor() {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: any) => {
        this.currentUrl.set(event.urlAfterRedirects || event.url || '');
        this.checkForAppUpdate();
      });

    this.setupAutoUpdate();
  }

  private checkForAppUpdate(): void {
    if (this.swUpdate.isEnabled) {
      this.swUpdate.checkForUpdate().catch(() => {});
    }
  }

  private setupAutoUpdate(): void {
    if (!this.swUpdate.isEnabled) return;

    this.swUpdate.versionUpdates
      .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
      .subscribe(() => {
        this.swUpdate.activateUpdate().then(() => document.location.reload());
      });

    this.checkForAppUpdate();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.checkForAppUpdate();
        }
      });
    }

    if (typeof window !== 'undefined') {
      setInterval(() => {
        this.checkForAppUpdate();
      }, 60_000);
    }
  }
}
