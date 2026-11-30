import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  FakeAnalyserNode,
  FakeAudioBuffer,
  FakeAudioBufferSourceNode,
  FakeAudioContext,
  FakeAudioNode,
  FakeAudioParam,
  FakeBiquadFilterNode,
  FakeChannelMergerNode,
  FakeChannelSplitterNode,
  FakeConvolverNode,
  FakeDelayNode,
  FakeDynamicsCompressorNode,
  FakeGainNode,
  FakeMediaElementAudioSourceNode,
  FakeOscillatorNode,
  FakePannerNode,
  FakePeriodicWave,
  FakeStereoPannerNode,
  FakeWaveShaperNode,
  installFakeAudioContext,
} from './fake-audio-context';

type GlobalWithAudio = Record<string, unknown>;

describe('installFakeAudioContext', () => {
  const g = globalThis as unknown as GlobalWithAudio;
  let saved: { AudioContext: unknown; webkitAudioContext: unknown };

  beforeEach(() => {
    saved = { AudioContext: g['AudioContext'], webkitAudioContext: g['webkitAudioContext'] };
  });

  afterEach(() => {
    g['AudioContext'] = saved.AudioContext;
    g['webkitAudioContext'] = saved.webkitAudioContext;
  });

  it('rend new AudioContext() disponible et renvoie un FakeAudioContext', () => {
    const restore = installFakeAudioContext();
    const Ctor = g['AudioContext'] as new () => FakeAudioContext;
    const ctx = new Ctor();
    expect(ctx).toBeInstanceOf(FakeAudioContext);
    expect(g['webkitAudioContext']).toBe(FakeAudioContext);
    restore();
  });

  it("la fonction retournée restaure l'état précédent", () => {
    const sentinel = class SentinelAudioContext {};
    g['AudioContext'] = sentinel;
    g['webkitAudioContext'] = undefined;
    const restore = installFakeAudioContext();
    expect(g['AudioContext']).toBe(FakeAudioContext);
    restore();
    expect(g['AudioContext']).toBe(sentinel);
    expect(g['webkitAudioContext']).toBeUndefined();
  });
});

describe('FakeAudioContext', () => {
  let ctx: FakeAudioContext;

  beforeEach(() => {
    ctx = new FakeAudioContext();
  });

  it("démarre à l'état 'suspended' avec destination, sampleRate et currentTime", () => {
    expect(ctx.state).toBe('suspended');
    expect(ctx.destination).toBeInstanceOf(FakeAudioNode);
    expect(ctx.sampleRate).toBe(44100);
    expect(ctx.currentTime).toBe(0);
    expect(ctx.createdNodes).toEqual([]);
  });

  it("resume() passe l'état à 'running'", async () => {
    await ctx.resume();
    expect(ctx.state).toBe('running');
  });

  it("suspend() et close() mettent à jour l'état", async () => {
    await ctx.resume();
    await ctx.suspend();
    expect(ctx.state).toBe('suspended');
    await ctx.close();
    expect(ctx.state).toBe('closed');
  });

  it('audioWorklet.addModule() renvoie une promesse résolue', async () => {
    await expect(ctx.audioWorklet.addModule('/worklet.js')).resolves.toBeUndefined();
  });

  it('createGain() : gain = 1', () => {
    const n = ctx.createGain();
    expect(n).toBeInstanceOf(FakeGainNode);
    expect(n.gain).toBeInstanceOf(FakeAudioParam);
    expect(n.gain.value).toBe(1);
    expect(n.gain.defaultValue).toBe(1);
    expect(n.context).toBe(ctx);
  });

  it('createBiquadFilter() : lowpass, 350 Hz, Q = 1, gain = 0', () => {
    const n = ctx.createBiquadFilter();
    expect(n).toBeInstanceOf(FakeBiquadFilterNode);
    expect(n.type).toBe('lowpass');
    expect(n.frequency.value).toBe(350);
    expect(n.Q.value).toBe(1);
    expect(n.gain.value).toBe(0);
    expect(n.detune.value).toBe(0);
  });

  it('createDelay() : delayTime = 0 et maxDelayTime transmis', () => {
    const d1 = ctx.createDelay();
    const d2 = ctx.createDelay(5);
    expect(d1).toBeInstanceOf(FakeDelayNode);
    expect(d1.delayTime.value).toBe(0);
    expect(d1.maxDelayTime).toBe(1);
    expect(d2.maxDelayTime).toBe(5);
  });

  it('createDynamicsCompressor() : threshold -24, ratio 12, knee 30', () => {
    const n = ctx.createDynamicsCompressor();
    expect(n).toBeInstanceOf(FakeDynamicsCompressorNode);
    expect(n.threshold.value).toBe(-24);
    expect(n.ratio.value).toBe(12);
    expect(n.knee.value).toBe(30);
    expect(n.attack.value).toBeCloseTo(0.003);
    expect(n.release.value).toBeCloseTo(0.25);
    expect(n.reduction).toBe(0);
  });

  it('createWaveShaper() : curve null, oversample none', () => {
    const n = ctx.createWaveShaper();
    expect(n).toBeInstanceOf(FakeWaveShaperNode);
    expect(n.curve).toBeNull();
    expect(n.oversample).toBe('none');
  });

  it('createConvolver() : buffer null, normalize true', () => {
    const n = ctx.createConvolver();
    expect(n).toBeInstanceOf(FakeConvolverNode);
    expect(n.buffer).toBeNull();
    expect(n.normalize).toBe(true);
  });

  it('createStereoPanner() : pan = 0', () => {
    const n = ctx.createStereoPanner();
    expect(n).toBeInstanceOf(FakeStereoPannerNode);
    expect(n.pan.value).toBe(0);
  });

  it('createPanner() : setPosition met à jour positionX/Y/Z', () => {
    const n = ctx.createPanner();
    expect(n).toBeInstanceOf(FakePannerNode);
    expect(n.positionX.value).toBe(0);
    n.setPosition(1, -2, 3);
    expect([n.positionX.value, n.positionY.value, n.positionZ.value]).toEqual([1, -2, 3]);
  });

  it('createPanner() : panningModel, distanceModel, refDistance, rolloffFactor modifiables', () => {
    const n = ctx.createPanner();
    expect(n.panningModel).toBe('equalpower');
    expect(n.distanceModel).toBe('inverse');
    expect(n.refDistance).toBe(1);
    expect(n.rolloffFactor).toBe(1);
    expect([n.positionY.value, n.positionZ.value]).toEqual([0, 0]);
    n.panningModel = 'HRTF';
    n.distanceModel = 'linear';
    n.refDistance = 3;
    n.rolloffFactor = 0.5;
    expect([n.panningModel, n.distanceModel, n.refDistance, n.rolloffFactor]).toEqual(['HRTF', 'linear', 3, 0.5]);
  });

  it('createPeriodicWave() : FakePeriodicWave avec copies Float32Array de real/imag, non enregistrée comme nœud', () => {
    const real = new Float32Array([0, 1]);
    const w = ctx.createPeriodicWave(real, [0, 0.5], { disableNormalization: true });
    expect(w).toBeInstanceOf(FakePeriodicWave);
    expect(w.real).toBeInstanceOf(Float32Array);
    expect(w.imag).toBeInstanceOf(Float32Array);
    expect(Array.from(w.real)).toEqual([0, 1]);
    expect(Array.from(w.imag)).toEqual([0, 0.5]);
    expect(w.real).not.toBe(real);
    expect(ctx.createdNodes).toHaveLength(0);
    expect(ctx.createPeriodicWave([1], [0]).real).toEqual(new Float32Array([1]));
  });

  it("setPeriodicWave() : mémorise l'onde et passe le type à 'custom'", () => {
    const o = ctx.createOscillator();
    expect(o.periodicWave).toBeNull();
    const w = ctx.createPeriodicWave([0, 1], [0, 0]);
    o.setPeriodicWave(w);
    expect(o.periodicWave).toBe(w);
    expect(o.type).toBe('custom');
  });

  it('createOscillator() : sine 440 Hz, sans entrée', () => {
    const n = ctx.createOscillator();
    expect(n).toBeInstanceOf(FakeOscillatorNode);
    expect(n.type).toBe('sine');
    expect(n.frequency.value).toBe(440);
    expect(n.numberOfInputs).toBe(0);
  });

  it('createAnalyser() : fftSize 2048, frequencyBinCount 1024', () => {
    const n = ctx.createAnalyser();
    expect(n).toBeInstanceOf(FakeAnalyserNode);
    expect(n.fftSize).toBe(2048);
    expect(n.frequencyBinCount).toBe(1024);
  });

  it('createChannelSplitter()/createChannelMerger() : nombre de sorties/entrées', () => {
    const s = ctx.createChannelSplitter(2);
    const m = ctx.createChannelMerger(2);
    expect(s).toBeInstanceOf(FakeChannelSplitterNode);
    expect(m).toBeInstanceOf(FakeChannelMergerNode);
    expect(s.numberOfOutputs).toBe(2);
    expect(m.numberOfInputs).toBe(2);
    expect(ctx.createChannelSplitter().numberOfOutputs).toBe(6);
    expect(ctx.createChannelMerger().numberOfInputs).toBe(6);
  });

  it("createMediaElementSource() conserve l'élément média", () => {
    const audio = document.createElement('audio');
    const n = ctx.createMediaElementSource(audio);
    expect(n).toBeInstanceOf(FakeMediaElementAudioSourceNode);
    expect(n.mediaElement).toBe(audio);
    expect(n.numberOfInputs).toBe(0);
  });

  it('createBufferSource() : buffer null, playbackRate 1, start/stop', () => {
    const n = ctx.createBufferSource();
    expect(n).toBeInstanceOf(FakeAudioBufferSourceNode);
    expect(n.buffer).toBeNull();
    expect(n.playbackRate.value).toBe(1);
    expect(n.loop).toBe(false);
    n.start(0, 1);
    expect(n.started).toBe(true);
    n.stop();
    expect(n.stopped).toBe(true);
  });

  it('chaque create*() enregistre le nœud dans createdNodes, dans l’ordre', () => {
    const nodes = [
      ctx.createGain(),
      ctx.createBiquadFilter(),
      ctx.createDelay(),
      ctx.createDynamicsCompressor(),
      ctx.createWaveShaper(),
      ctx.createConvolver(),
      ctx.createStereoPanner(),
      ctx.createPanner(),
      ctx.createOscillator(),
      ctx.createAnalyser(),
      ctx.createChannelSplitter(),
      ctx.createChannelMerger(),
      ctx.createMediaElementSource(document.createElement('audio')),
      ctx.createBufferSource(),
    ];
    expect(ctx.createdNodes).toEqual(nodes);
    expect(ctx.createdNodes).toHaveLength(14);
    expect(ctx.createdNodes).not.toContain(ctx.destination);
  });

  it('createBuffer() renvoie un FakeAudioBuffer non enregistré comme nœud', () => {
    const b = ctx.createBuffer(2, 44100, 44100);
    expect(b).toBeInstanceOf(FakeAudioBuffer);
    expect(b.numberOfChannels).toBe(2);
    expect(ctx.createdNodes).toHaveLength(0);
  });
});

describe('FakeAudioNode connect/disconnect', () => {
  let ctx: FakeAudioContext;

  beforeEach(() => {
    ctx = new FakeAudioContext();
  });

  it('connect() renvoie la destination et l’ajoute à connections', () => {
    const a = ctx.createGain();
    const b = ctx.createGain();
    expect(a.connect(b)).toBe(b);
    expect(a.connections).toEqual([b]);
  });

  it('permet de chaîner a.connect(b).connect(c)', () => {
    const a = ctx.createGain();
    const b = ctx.createBiquadFilter();
    const c = ctx.createAnalyser();
    a.connect(b).connect(c);
    expect(a.connections).toEqual([b]);
    expect(b.connections).toEqual([c]);
    expect(c.connections).toEqual([]);
  });

  it('connect() vers un AudioParam fonctionne', () => {
    const lfo = ctx.createOscillator();
    const g = ctx.createGain();
    const ret = lfo.connect(g.gain);
    expect(ret).toBe(g.gain);
    expect(lfo.connections).toEqual([g.gain]);
  });

  it('disconnect(dest) retire uniquement dest', () => {
    const a = ctx.createGain();
    const b = ctx.createGain();
    const c = ctx.createGain();
    a.connect(b);
    a.connect(c);
    a.disconnect(b);
    expect(a.connections).toEqual([c]);
  });

  it('disconnect() sans argument retire toutes les connexions', () => {
    const a = ctx.createGain();
    a.connect(ctx.createGain());
    a.connect(ctx.destination);
    a.disconnect();
    expect(a.connections).toEqual([]);
  });

  it('disconnect(dest) sur un nœud non connecté ne modifie rien', () => {
    const a = ctx.createGain();
    const b = ctx.createGain();
    a.connect(b);
    a.disconnect(ctx.createGain());
    expect(a.connections).toEqual([b]);
  });
});

describe('FakeAudioParam', () => {
  let p: FakeAudioParam;

  beforeEach(() => {
    p = new FakeAudioParam(0.5);
  });

  it('initialise value et defaultValue, sans appels', () => {
    expect(p.value).toBe(0.5);
    expect(p.defaultValue).toBe(0.5);
    expect(p.calls).toEqual([]);
    expect(new FakeAudioParam().value).toBe(0);
  });

  it('setValueAtTime enregistre l’appel et met à jour value', () => {
    expect(p.setValueAtTime(0.2, 1)).toBe(p);
    expect(p.value).toBe(0.2);
    expect(p.calls).toEqual([{ method: 'setValueAtTime', args: [0.2, 1] }]);
  });

  it('linearRampToValueAtTime et exponentialRampToValueAtTime enregistrent et mettent à jour value', () => {
    p.linearRampToValueAtTime(0.8, 2);
    expect(p.value).toBe(0.8);
    p.exponentialRampToValueAtTime(0.1, 3);
    expect(p.value).toBe(0.1);
    expect(p.calls.map((c) => c.method)).toEqual(['linearRampToValueAtTime', 'exponentialRampToValueAtTime']);
    expect(p.calls[1].args).toEqual([0.1, 3]);
  });

  it('setTargetAtTime enregistre les 3 arguments et met à jour value', () => {
    p.setTargetAtTime(0, 1, 0.05);
    expect(p.value).toBe(0);
    expect(p.calls).toEqual([{ method: 'setTargetAtTime', args: [0, 1, 0.05] }]);
  });

  it('cancelScheduledValues enregistre l’appel sans modifier value', () => {
    p.cancelScheduledValues(4);
    expect(p.value).toBe(0.5);
    expect(p.calls).toEqual([{ method: 'cancelScheduledValues', args: [4] }]);
  });

  it('les méthodes sont chaînables', () => {
    p.cancelScheduledValues(0).setValueAtTime(0, 0).linearRampToValueAtTime(1, 1);
    expect(p.calls).toHaveLength(3);
    expect(p.value).toBe(1);
  });

  it('value reste modifiable directement', () => {
    p.value = 0.9;
    expect(p.value).toBe(0.9);
  });
});

describe('FakeAnalyserNode', () => {
  let analyser: FakeAnalyserNode;

  beforeEach(() => {
    analyser = new FakeAudioContext().createAnalyser();
  });

  it('un changement de fftSize met à jour frequencyBinCount', () => {
    analyser.fftSize = 512;
    expect(analyser.frequencyBinCount).toBe(256);
  });

  it('getByteTimeDomainData remplit le tableau (silence = 128)', () => {
    const arr = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(arr);
    expect(arr.every((v) => v === 128)).toBe(true);
  });

  it('getByteFrequencyData / getFloat*Data remplissent les tableaux', () => {
    const bytes = new Uint8Array(analyser.frequencyBinCount).fill(7);
    analyser.getByteFrequencyData(bytes);
    expect(bytes.every((v) => v === 0)).toBe(true);

    const floats = new Float32Array(analyser.fftSize).fill(1);
    analyser.getFloatTimeDomainData(floats);
    expect(floats.every((v) => v === 0)).toBe(true);

    const freq = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(freq);
    expect(freq.every((v) => v === -Infinity)).toBe(true);
  });
});

describe('FakeAudioBuffer', () => {
  it('duration = length / sampleRate', () => {
    const b = new FakeAudioBuffer({ numberOfChannels: 2, length: 22050, sampleRate: 44100 });
    expect(b.duration).toBe(0.5);
    expect(b.length).toBe(22050);
    expect(b.sampleRate).toBe(44100);
  });

  it('getChannelData renvoie un Float32Array de la bonne longueur, distinct par canal', () => {
    const b = new FakeAudioBuffer({ numberOfChannels: 2, length: 100, sampleRate: 8000 });
    const left = b.getChannelData(0);
    const right = b.getChannelData(1);
    expect(left).toBeInstanceOf(Float32Array);
    expect(left).toHaveLength(100);
    expect(left).not.toBe(right);
    left[0] = 0.5;
    expect(b.getChannelData(0)[0]).toBe(0.5);
    expect(right[0]).toBe(0);
  });

  it('getChannelData lève une RangeError pour un canal inexistant', () => {
    const b = new FakeAudioBuffer({ numberOfChannels: 1, length: 10, sampleRate: 8000 });
    expect(() => b.getChannelData(1)).toThrow(RangeError);
  });
});

describe('FakeOscillatorNode', () => {
  it('start() puis stop() mettent à jour started/stopped', () => {
    const osc = new FakeAudioContext().createOscillator();
    expect(osc.started).toBe(false);
    expect(osc.stopped).toBe(false);
    osc.start();
    expect(osc.started).toBe(true);
    expect(osc.stopped).toBe(false);
    osc.stop(1);
    expect(osc.stopped).toBe(true);
  });
});

describe("Scénario d'intégration", () => {
  let restore: () => void;

  beforeEach(() => {
    restore = installFakeAudioContext();
  });

  afterEach(() => {
    restore();
  });

  it('source → gain → analyser → destination', async () => {
    const Ctor = (globalThis as unknown as GlobalWithAudio)['AudioContext'] as new () => FakeAudioContext;
    const ctx = new Ctor();
    await ctx.resume();

    const source = ctx.createMediaElementSource(document.createElement('audio'));
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();

    source.connect(gain).connect(analyser).connect(ctx.destination);
    gain.gain.setValueAtTime(0.5, ctx.currentTime);

    expect(ctx.state).toBe('running');
    expect(source.connections).toEqual([gain]);
    expect(gain.connections).toEqual([analyser]);
    expect(analyser.connections).toEqual([ctx.destination]);
    expect(ctx.createdNodes).toEqual([source, gain, analyser]);
    expect(gain.gain.value).toBe(0.5);

    // Parcours de la chaîne depuis la source jusqu'à la destination.
    const chain: FakeAudioNode[] = [];
    let current: FakeAudioNode | undefined = source;
    while (current) {
      chain.push(current);
      current = current.connections[0] as FakeAudioNode | undefined;
    }
    expect(chain).toEqual([source, gain, analyser, ctx.destination]);

    // Insertion d'un filtre entre gain et analyser.
    const filter = ctx.createBiquadFilter();
    gain.disconnect(analyser);
    gain.connect(filter).connect(analyser);
    expect(gain.connections).toEqual([filter]);
    expect(filter.connections).toEqual([analyser]);
  });
});
