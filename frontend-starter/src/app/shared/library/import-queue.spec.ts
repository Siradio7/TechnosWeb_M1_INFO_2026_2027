import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ImportQueueService } from './import-queue.service';
import { AuthService } from '../services/auth.service';
import { TrackService } from '../services/track.service';
import { Track } from '../models/track.model';
import { validateAudioFile } from './audio-file';

const file = (name: string, type = 'audio/mpeg', size = 10) => new File([new Uint8Array(size)], name, { type });
const track = (id: string): Track => ({ id, title: id, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '' });

describe('validateAudioFile', () => {
  it('accepte un audio, refuse un non-audio et un fichier trop gros', () => {
    expect(validateAudioFile(file('a.mp3'))).toBeNull();
    expect(validateAudioFile(file('photo.png', 'image/png'))).toContain('Format');
    expect(validateAudioFile(file('x.wav', 'audio/wav', 26 * 1024 * 1024))).toContain('trop volumineux');
  });
});

describe('ImportQueueService', () => {
  let uploads: Subject<HttpEvent<Track>>[];
  let upload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    uploads = [];
    upload = vi.fn(() => {
      const s = new Subject<HttpEvent<Track>>();
      uploads.push(s);
      return s.asObservable();
    });
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: TrackService, useValue: { upload } },
        { provide: AuthService, useValue: { currentUser: signal({ id: 'u1' }) } },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('refuse les fichiers non audio avec un message', () => {
    const q = TestBed.inject(ImportQueueService);
    const rejected = q.add([file('notes.txt', 'text/plain')]);
    expect(rejected.length).toBe(1);
    expect(rejected[0]).toContain('notes.txt');
    expect(q.items()).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it('envoie un fichier à la fois et suit les états', () => {
    const q = TestBed.inject(ImportQueueService);
    const done = vi.fn();
    q.onImported(done);
    q.add([file('a.mp3'), file('b.mp3')]);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][1]).toBe('a');
    expect(q.items().map((i) => i.status)).toEqual(['uploading', 'pending']);

    uploads[0].next({ type: HttpEventType.UploadProgress, loaded: 5, total: 10 } as HttpEvent<Track>);
    expect(q.items()[0].progress).toBe(50);
    uploads[0].next(new HttpResponse({ body: track('a') }));
    expect(done).toHaveBeenCalledWith(track('a'));
    expect(upload).toHaveBeenCalledTimes(2);
    expect(q.items().map((i) => i.status)).toEqual(['done', 'uploading']);

    uploads[1].error({ error: { message: 'Refusé' } });
    expect(q.items()[1]).toMatchObject({ status: 'error', error: 'Refusé' });
    expect(q.busy()).toBe(false);

    q.clearFinished();
    expect(q.items()).toEqual([]);
  });
});
