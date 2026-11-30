import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TrackService } from './track.service';
import { Page } from '../models/page.model';
import { Track } from '../models/track.model';

describe('TrackService', () => {
  let service: TrackService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        TrackService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    service = TestBed.inject(TrackService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('list() envoie un GET vers /api/tracks avec page et limit comme query params', () => {
    const mockPage: Page<Track> = {
      items: [
        {
          id: 'track-1',
          title: 'Blues Backing Track',
          originalName: 'blues.mp3',
          mimeType: 'audio/mpeg',
          size: 1048576,
          createdAt: '2026-10-01T12:00:00.000Z',
        },
      ],
      page: 2,
      limit: 5,
      total: 12,
      pages: 3,
    };

    service.list(2, 5).subscribe((response) => {
      expect(response).toEqual(mockPage);
      expect(response.items.length).toBe(1);
      expect(response.page).toBe(2);
    });

    const req = httpMock.expectOne('/api/tracks?page=2&limit=5');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('limit')).toBe('5');

    req.flush(mockPage);
  });

  it('delete() envoie une requête DELETE vers /api/tracks/:id', () => {
    service.delete('track-to-remove-99').subscribe(() => {
      // callback vide pour 204 No Content
    });

    const req = httpMock.expectOne('/api/tracks/track-to-remove-99');
    expect(req.request.method).toBe('DELETE');

    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('upload() envoie une requête POST multipart avec reportProgress activé', () => {
    const fakeFile = new File(['fake-audio-bytes'], 'solo.mp3', { type: 'audio/mpeg' });

    service.upload(fakeFile, 'Mon Solo Rock').subscribe();

    const req = httpMock.expectOne('/api/tracks');
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBe(true);
    expect(req.request.body instanceof FormData).toBe(true);

    const formData = req.request.body as FormData;
    expect(formData.get('title')).toBe('Mon Solo Rock');
    expect(formData.get('audio')).toBeDefined();

    req.flush({
      id: 'new-track-id',
      title: 'Mon Solo Rock',
      originalName: 'solo.mp3',
      mimeType: 'audio/mpeg',
      size: fakeFile.size,
      createdAt: '2026-10-05T12:00:00.000Z',
    });
  });
});
