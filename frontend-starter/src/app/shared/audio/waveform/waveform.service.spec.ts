import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { WaveformService } from './waveform.service';
import { PlayerService } from '../../services/player.service';
import { AudioEngineService } from '../audio-engine.service';
import { Track } from '../../models/track.model';

const mk = (id: string): Track => ({
  id,
  title: id,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
});

/** Faux AudioBuffer : canal 0 = rampe [0..amp], canal 1 = moitié. */
function fakeBuffer(amp = 0.5, length = 4000) {
  const c0 = new Float32Array(length).map((_, i) => (i / length) * amp);
  const c1 = c0.map((v) => v / 2);
  return { numberOfChannels: 2, length, sampleRate: 44100, getChannelData: vi.fn((c: number) => (c === 0 ? c0 : c1)) };
}

const flush = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setTimeout(r));
};

describe('WaveformService', () => {
  let tracks: ReturnType<typeof signal<readonly Track[]>>;
  let index: ReturnType<typeof signal<number>>;
  let blob: ReturnType<typeof signal<Blob | null>>;
  let playerError: ReturnType<typeof signal<string | null>>;
  let engine: { context: unknown };
  let decode: ReturnType<typeof vi.fn>;
  let service: WaveformService;

  const select = async (id: string | null, b: Blob | null = new Blob([new Uint8Array(16)])) => {
    if (id === null) {
      index.set(-1);
    } else {
      if (!tracks().some((t) => t.id === id)) tracks.update((l) => [...l, mk(id)]);
      index.set(tracks().findIndex((t) => t.id === id));
    }
    blob.set(b);
    TestBed.tick();
    await flush();
  };

  beforeEach(() => {
    tracks = signal<readonly Track[]>([]);
    index = signal(-1);
    blob = signal<Blob | null>(null);
    playerError = signal<string | null>(null);
    decode = vi.fn(() => Promise.resolve(fakeBuffer()));
    engine = { context: { decodeAudioData: decode } };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PlayerService,
          useValue: {
            currentTrack: computed(() => tracks()[index()] ?? null),
            currentBlob: blob,
            error: playerError,
          },
        },
        { provide: AudioEngineService, useValue: engine },
      ],
    });
    service = TestBed.inject(WaveformService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('état initial : pas de pics, pas de chargement, pas d’erreur', () => {
    TestBed.tick();
    expect(service.peaks()).toBeNull();
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
  });

  it('calcule 1000 pics normalisés via engine.context', async () => {
    await select('a');
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode.mock.calls[0][0]).toBeInstanceOf(ArrayBuffer);
    const p = service.peaks()!;
    expect(p).toBeInstanceOf(Float32Array);
    expect(p.length).toBe(1000);
    expect(Math.max(...p)).toBeCloseTo(1, 5);
    for (const v of p) expect(v >= 0 && v <= 1).toBe(true);
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
  });

  it('piste sélectionnée sans Blob encore chargé → loading true, pas de décodage', async () => {
    await select('a', null);
    expect(service.loading()).toBe(true);
    expect(service.peaks()).toBeNull();
    expect(decode).not.toHaveBeenCalled();
    blob.set(new Blob([new Uint8Array(8)]));
    TestBed.tick();
    await flush();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(service.peaks()!.length).toBe(1000);
  });

  it('loading true pendant le décodage puis false', async () => {
    let resolve!: (b: unknown) => void;
    decode.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    await select('a');
    expect(service.loading()).toBe(true);
    resolve(fakeBuffer());
    await flush();
    expect(service.loading()).toBe(false);
    expect(service.peaks()).not.toBeNull();
  });

  it('aucune piste → peaks null', async () => {
    await select('a');
    await select(null, null);
    expect(service.peaks()).toBeNull();
    expect(service.loading()).toBe(false);
  });

  it('revenir sur une piste en cache ne redécode pas', async () => {
    await select('a');
    const pa = service.peaks();
    await select('b');
    expect(decode).toHaveBeenCalledTimes(2);
    // Comme le lecteur : currentBlob repasse à null au début du load.
    await select('a', null);
    expect(service.peaks()).toBe(pa);
    expect(service.loading()).toBe(false);
    await select('a');
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it('cache limité à 10 entrées, la plus ancienne est évincée', async () => {
    for (let i = 1; i <= 11; i++) await select(`t${i}`);
    expect(decode).toHaveBeenCalledTimes(11);
    await select('t11');
    await select('t2');
    expect(decode).toHaveBeenCalledTimes(11);
    await select('t1');
    expect(decode).toHaveBeenCalledTimes(12);
  });

  it('échec de décodage : message français, et pas gardé en cache (nouvel essai au retour)', async () => {
    decode.mockImplementationOnce(() => Promise.reject(new Error('EncodingError')));
    await select('a');
    expect(service.error()).toBe("Forme d'onde indisponible pour ce morceau.");
    expect(service.loading()).toBe(false);
    expect(service.peaks()).toBeNull();
    await select('b');
    expect(service.error()).toBeNull();
    await select('a');
    expect(decode).toHaveBeenCalledTimes(3);
    expect(service.peaks()).not.toBeNull();
  });

  it('résultat obsolète ignoré si la piste change pendant le décodage', async () => {
    let resolveA!: (b: unknown) => void;
    decode.mockImplementationOnce(() => new Promise((r) => (resolveA = r)));
    decode.mockImplementationOnce(() => Promise.resolve(fakeBuffer(0.2, 1000)));
    await select('a');
    await select('b');
    const pb = service.peaks();
    expect(pb).not.toBeNull();
    resolveA(fakeBuffer());
    await flush();
    expect(service.peaks()).toBe(pb);
    expect(service.loading()).toBe(false);
  });

  it('erreur obsolète ignorée', async () => {
    let rejectA!: (e: unknown) => void;
    decode.mockImplementationOnce(() => new Promise((_, rej) => (rejectA = rej)));
    await select('a');
    await select('b');
    rejectA(new Error('x'));
    await flush();
    expect(service.error()).toBeNull();
    expect(service.peaks()).not.toBeNull();
  });

  it('Blob > 60 Mo : pas de décodage, erreur explicite', async () => {
    const big = new Blob([new Uint8Array(4)]);
    Object.defineProperty(big, 'size', { value: 61 * 1024 * 1024 });
    const ab = vi.spyOn(big, 'arrayBuffer');
    await select('a', big);
    expect(decode).not.toHaveBeenCalled();
    expect(ab).not.toHaveBeenCalled();
    expect(service.loading()).toBe(false);
    expect(service.error()).toContain('60 Mo');
  });

  it('sans engine.context : OfflineAudioContext temporaire (forme promesse)', async () => {
    engine.context = null;
    const offDecode = vi.fn(() => Promise.resolve(fakeBuffer()));
    const Ctor = vi.fn(function (this: Record<string, unknown>) {
      this['decodeAudioData'] = offDecode;
    });
    vi.stubGlobal('OfflineAudioContext', Ctor);
    await select('a');
    expect(Ctor).toHaveBeenCalledTimes(1);
    expect(offDecode).toHaveBeenCalledTimes(1);
    expect(service.peaks()!.length).toBe(1000);
  });

  it('sans engine.context : ancienne forme à callbacks (decodeAudioData ne renvoie rien)', async () => {
    engine.context = null;
    const Ctor = vi.fn(function (this: Record<string, unknown>) {
      this['decodeAudioData'] = (_d: ArrayBuffer, ok: (b: unknown) => void) => {
        setTimeout(() => ok(fakeBuffer()));
        return undefined;
      };
    });
    vi.stubGlobal('OfflineAudioContext', Ctor);
    await select('a');
    expect(service.peaks()!.length).toBe(1000);
  });

  it('ancienne forme : callback d’erreur → message', async () => {
    engine.context = null;
    vi.stubGlobal(
      'OfflineAudioContext',
      vi.fn(function (this: Record<string, unknown>) {
        this['decodeAudioData'] = (_d: ArrayBuffer, _ok: unknown, err: (e: unknown) => void) => {
          err(new Error('bad'));
          return undefined;
        };
      }),
    );
    await select('a');
    expect(service.error()).toBe("Forme d'onde indisponible pour ce morceau.");
  });

  it('ni contexte ni OfflineAudioContext → erreur, pas de plantage', async () => {
    engine.context = null;
    vi.stubGlobal('OfflineAudioContext', undefined);
    await select('a');
    expect(service.error()).not.toBeNull();
    expect(service.loading()).toBe(false);
  });

  it('les pics ne référencent pas les données du canal (AudioBuffer non conservé)', async () => {
    const buf = fakeBuffer();
    decode.mockImplementationOnce(() => Promise.resolve(buf));
    await select('a');
    const p = service.peaks()!;
    expect(p.buffer).not.toBe(buf.getChannelData(0).buffer);
    expect(p.length).toBe(1000);
    // Aucun champ du service ne pointe vers l'AudioBuffer.
    expect(Object.values(service as unknown as Record<string, unknown>)).not.toContain(buf);
  });

  it('non-régression : rechargement de la même piste pendant son décodage → deux décodages en parallèle', async () => {
    let resolveA!: (b: unknown) => void;
    decode.mockImplementationOnce(() => new Promise((r) => (resolveA = r)));
    await select('a');
    // Le lecteur recharge la même piste (ex. playTrack de la piste en cours) : blob → null → nouveau blob.
    await select('a', null);
    await select('a');
    resolveA(fakeBuffer());
    await flush();
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('non-régression : échec de chargement du lecteur (pas de Blob, player.error) → « Analyse… » infinie', async () => {
    await select('a', null);
    playerError.set('Impossible de charger la piste.');
    TestBed.tick();
    await flush();
    expect(service.loading()).toBe(false);
  });
});
