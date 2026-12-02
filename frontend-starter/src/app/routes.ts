import { Routes } from '@angular/router';
import { authGuard } from './shared/guards/auth.guard';
import { LoginPageComponent } from './components/login-page/login-page';
import { ProfilePageComponent } from './components/profile-page/profile-page';
import { RegisterPageComponent } from './components/register-page/register-page';
import { EffectsPageComponent } from './components/effects-page/effects-page';
import { NowPlayingPageComponent } from './components/now-playing-page/now-playing-page';
import { PlaylistsPageComponent } from './components/playlists-page/playlists-page';
import { TracksPageComponent } from './components/tracks-page/tracks-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'tracks' },
  { path: 'login', component: LoginPageComponent },
  { path: 'register', component: RegisterPageComponent },
  { path: 'profile', component: ProfilePageComponent, canActivate: [authGuard] },
  { path: 'tracks', component: TracksPageComponent, canActivate: [authGuard] },
  { path: 'playlists', component: PlaylistsPageComponent, canActivate: [authGuard] },
  { path: 'effects', component: EffectsPageComponent, canActivate: [authGuard] },
  { path: 'now-playing', component: NowPlayingPageComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'tracks' },
];
