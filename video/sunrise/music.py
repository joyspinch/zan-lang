"""Arrange Groove.zan's score and the selected studio take at 48 kHz."""
from pathlib import Path
import subprocess
import wave

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BUILD = ROOT / 'build' / 'sunrise'
BPM = 128
BEAT = 60 / BPM
DURATION = 64 * BEAT
RATE = 48000
TAU = np.pi * 2


def voice(part, midi, rng):
    t = np.arange(int(RATE * 0.48)) / RATE
    f = 440 * 2 ** ((midi - 69) / 12)
    noise = rng.standard_normal(len(t))
    air = np.diff(noise, prepend=0)
    if part == 'goose':
        # A nasal reed with a quick scoop and a downward bend on release.
        pitch = f * (1.04 - .32 * np.exp(-t * 110) - .19 * (t / .19)**3)
        phase = TAU * np.cumsum(pitch) / RATE
        reed = sum(np.sin(k * phase) * a for k, a in enumerate(
            [0, .4, .65, 1, .6, .28, .13, .22, .18, .06]))
        a = np.tanh(.62 * reed) + .022 * air
        return .31 * a * np.minimum(1, 135*t) * np.clip((.17-t)*23, 0, 1)
    if part == 'kick':
        return .76 * np.sin(TAU*(52*t + 2.7*(1-np.exp(-t*57)))) * np.exp(-t*15)
    if part == 'clap':
        burst = sum(np.exp(-np.maximum(0, t-d)*96)*(t >= d) for d in [0,.011,.021])
        return .095 * noise * (burst + .72*np.exp(-t*24))
    if part == 'hat':
        return .042 * air * np.exp(-t*(64 if midi else 145))
    if part == 'bass':
        return .38 * np.tanh(1.6*np.sin(TAU*f*t)) * np.exp(-t*11)
    if part == 'key':
        wavelet = np.sin(TAU*f*t) + .32*np.sin(TAU*f*2.012*t)
        return .31*wavelet*np.exp(-t*17) + .12*noise*np.exp(-t*180)
    if part == 'chord':
        chord = sum(np.sin(TAU*f*2**(n/12)*t) for n in [-12,0,4,7,14])
        return .13*chord*np.exp(-t*11)
    raise ValueError(part)


def arrange():
    exe = BUILD / 'groove.exe'
    lines = subprocess.check_output([exe], cwd=BUILD).decode('utf-8').splitlines()
    rng = np.random.default_rng(128)
    mix = np.zeros((round(DURATION*RATE), 2))
    hits = []

    def hit(sec, part, midi, gain=1):
        hits.append([sec, part, midi])
        a = voice(part, midi, rng)
        a *= np.minimum(1, np.arange(len(a))/40)
        pan = {'goose': .16, 'key': -.22, 'hat': -.14}.get(part, 0)
        for delay, scale in [(0, 1), (.079, .09), (.145, .048)]:
            i = round((sec + delay)*RATE)
            dest = mix[i:i+len(a)]
            dest += a[:len(dest), None] * gain * scale * np.array([1-pan, 1+pan])

    for line in lines:
        step, part, midi = line.split(',')
        gain = {'clap': .66, 'goose': .32, 'key': .39, 'kick': .39,
                'bass': .59, 'hat': .55, 'chord': .52}[part]
        hit(int(step)*BEAT/4 + .111, part, int(midi), gain)

    # Both takes are in D at 128 BPM. Use the pickup before each downbeat
    # to crossfade without swallowing the consonant of the next line.
    def decode(name):
        source = subprocess.check_output(['ffmpeg','-v','error','-i',HERE/name,
                                         '-ac','2','-ar',str(RATE),'-f','f32le','-'])
        return np.frombuffer(source, dtype='<f4').reshape(-1, 2).astype(float)

    lead, bridge = decode('lead.opus'), decode('bridge.opus')
    bars = [(lead,.253,1.08), (lead,15.253,.86), (bridge,.311,1.03), (lead,7.753,.82)]
    length = round(16*BEAT*RATE)
    fade = round(.072*RATE)
    for i, (take, start, level) in enumerate(bars):
        at = round(start*RATE)
        clip = level*take[at:at+length+fade].copy()
        clip[:fade] *= np.sin(np.linspace(0, np.pi/2, fade))[:,None]
        clip[-fade:] *= np.cos(np.linspace(0, np.pi/2, fade))[:,None]
        mix[i*length:(i+1)*length] += clip[:length]
        nxt = (i+1)%4*length
        mix[nxt:nxt+fade] += clip[length:]
    mix = np.tanh(mix*1.08)
    mix *= .744 / np.max(abs(mix))
    with wave.open(str(BUILD/'mix.wav'), 'wb') as out:
        out.setparams((2,2,RATE,0,'NONE',''))
        out.writeframes(np.round(mix*32767).astype('<i2').tobytes())
    return sorted(hits)
