"""Pulse. Original 24-bar score and sync effects, stereo 48 kHz."""
import sys
import wave
import numpy as np

SR = 48000
TAU = np.pi * 2
rng = np.random.default_rng(73)
mix = np.zeros((SR * 48, 2))

def time(sec):
    return np.arange(round(SR * sec)) / SR

def env(t, attack, release):
    return np.minimum(1, t/attack) * np.minimum(1, (t[-1]-t)/release)

def pan_in(start, x, pan=0):
    i = round(start * SR)
    if i >= len(mix):
        return
    n = min(len(x), len(mix)-i)
    mix[i:i+n] += x[:n,None] * np.sqrt([1-pan, 1+pan])

def freq(key):
    return 440 * 2**((key-69)/12)

def noise(t, low, high):
    f = np.fft.rfftfreq(len(t), 1/SR)
    bands = np.minimum(1, f/low)**2 / (1+(f/high)**4)
    x = np.fft.irfft(bands*np.fft.rfft(rng.standard_normal(len(t))), n=len(t))
    return x/x.std()

def bell(at, key, vol, pos=0, length=1.7):
    t = time(length)
    u = TAU * freq(key) * t
    s = np.sin(u + 1.8*np.sin(2.001*u)*np.exp(-t*32))
    s += .28*np.sin(2.004*u)*np.exp(-t*4) + .14*np.sin(4.012*u)*np.exp(-t*10)
    s *= vol*env(t,.003,.18)*np.exp(-t*5/length)
    for d, gain, p in [(0,1,pos),(.375,.23,-.68),(.625,.13,.75),(.875,.07,-.48)]:
        pan_in(at+d, s*gain, p)

def pad(at, keys, level, length):
    t = time(length)
    sw = env(t,.54,.82)**1.6
    for j,key in enumerate(keys):
        for side in [-1,1]:
            phase = TAU*t*(freq(key)*(1+side*.003)+.24*side)
            shimmer = np.sin(phase*.002+j)
            x = np.sin(phase + .5*shimmer) + .32*np.sin(2*phase) + .13*np.sin(3*phase)
            pan_in(at,x*sw*level*(1+.23*shimmer),side*.74)

def bass(at, key, length, vol):
    t = time(length)
    u = TAU*freq(key)*t
    x = np.sin(u)+.5*np.sin(2*u)+.23*np.sin(3*u)+.12*np.sin(5*u)*np.exp(-t*7)
    pan_in(at,vol*np.tanh(1.28*x)*env(t,.018,.095))

def kick(at, vol):
    t = time(.56)
    tr = 47*t + 3.15*(1-np.exp(-42*t)) + .26*(1-np.exp(-520*t))
    s = np.tanh(1.48*np.sin(TAU*tr))*np.exp(-t*9.6)
    pan_in(at,(s+.2*noise(t,2200,6400)*np.exp(-t*315))*vol*env(t,.0006,.02))

def snap(at, vol):
    t = time(.35)
    s = sum(np.where(t>d,np.exp(-50*(t-d)),0) for d in [0,.012,.024])
    for p in [-.58,.58]:
        hiss = noise(t,1800,8000)*(.2*s+.2*np.exp(-t*14))
        pan_in(at,vol*hiss*env(t,.001,.02),p)
    pan_in(at,vol*np.sin(TAU*198*t)*np.exp(-t*34)*env(t,.001,.05))

def whoosh(at, rise, vol):
    t = time(rise+1.6)
    u = t - rise
    a = np.exp(np.minimum(u*5/rise,-u*3.8)) * env(t,.1,.2)
    for p in [-.88,.88]:
        high = noise(t,2500,8400)
        low = noise(t,140,900)
        pan_in(at-rise, vol*a*(low+.42*high*a**2),p)

def impact(at):
    t = time(2.5)
    pan_in(at, .46*np.sin(TAU*(36*t+2.2*(1-np.exp(-23*t))))*env(t,.002,.3)*np.exp(-t*2.6))
    for p in [-.55,.55]:
        pan_in(at,noise(t,70,205)*.092*env(t,.015,.5)*np.exp(-t*2.7),p)

# F minor, opening into Ab major. Six notes return as the logo resolves.
chords = [(25,53,56,60,63,67), (27,51,58,62,65,70), (29,53,60,63,68,72), (24,51,55,58,63,67),
          (25,53,56,60,65,72), (27,55,58,62,67,70), (29,53,60,63,68,72), (32,55,60,63,67,70),
          (25,53,56,60,63,68), (27,51,58,62,65,70), (32,55,60,63,70,72), (27,55,58,62,65,70),
          (29,53,56,60,67,72), (25,53,56,60,63,67), (27,51,58,62,65,70), (32,55,60,63,67,70),
          (32,55,60,63,67,72)]
chords[13:13] = [chords[i] for i in [0,1,2,3,8,9]]
for bar, chord in enumerate(chords):
    at = 2*bar
    pad(at, chord[1:], .031 if bar<6 else .041, 3 if bar<22 else 3.8)
    if bar in [0,1,2,3,13,14,21,22]:
        bass(at+.05,chord[0],1.83,.21)
    else:
        for d,k in [(0,0),(.375,12),(.75,0),(1.25,7),(1.5,12),(1.75,0)]:
            bass(at+d+.028,chord[0]+k,.205 if d else .32,.31 if k==0 else .15)
    if 2 <= bar < 21:
        steps = [1,3,5,4,2,3,4,5,1,4,3,5,2,4,5,3]
        for j,i in enumerate(steps):
            if (bar<6 or bar in [8,9]) and j%2==1:
                continue
            if bar in [5,14,20] and j>11:
                continue
            bell(at+.125*j, chord[i]+(12 if j%8==3 else 0), .093 if j%4==0 else .046, np.sin(j*1.68)*.65,.54)
            t = time(.13 if j%4==2 else .055)
            pan_in(at+j*.125, .034*noise(t,7200,10100)*np.exp(-t*5/t[-1])*env(t,.001,.005),.36*(-1)**j)
    if 4 <= bar < 21:
        for d in ([0,.75,1.5] if bar in (4,5,8,9) else [0,.5,1,1.5]):
            if bar!=20 or d<1.5:
                kick(at+d,.73)
        if bar not in [5,14,20]:
            for d in [.5,1.5]:
                snap(at+d,.28)
    if bar in [0,6,10,15,21]:
        for d,k in [(0,72),(.5,79),(.75,80),(1.5,87),(2.5,82),(3,79)]:
            bell(at+d,k,.145,.19*np.sin(k),2.55)
for beat in [1,4,8,12,16,20,26,30,34,38,42,44]:
    whoosh(beat,.9 if beat in [12,20,30] else .54,.114 if beat in [12,20] else .067)
    if beat in [1,8,12,16,20,26,30,34,38,42]:
        impact(beat)
bell(44.0, 92, .158, -.16, 3.7)
bell(44.5, 87, .113, .26, 3.2)
for i in range(9):
    t = time(.052)
    pan_in(4.28+i*.105,noise(t,1300,5600)*np.exp(-t*114)*.077*env(t,.001,.01),-.45+i*.1)
for at in [6,6.5,7,9,9.5,10,21,21.5,22,22.5,23,27,27.5,28,28.5,31,32,33.5,35,35.5,36,36.75,39,39.5,40]:
    bell(at,84+int(2*at)%3*3,.068,.5*np.cos(at),.29)
for i in range(12):
    bell(11.25+i*.0625, [65,68,72,75,79,80,84,87,89,91,92,96][i], .057, i/7-.8,.28)
# Short stereo hall with a distinct early return on either side.
for ch in range(2):
    t = time(1.75)
    ir = noise(t,140,5100)*np.exp(-4.3*t)*env(t,.036,.22)
    ir *= .135/np.linalg.norm(ir)
    n = len(mix)+len(ir)
    mix[:,ch] += np.fft.irfft(np.fft.rfft(mix[:,ch],n)*np.fft.rfft(ir,n),n)[:len(mix)]
mix = np.tanh(mix*1.34) * env(time(48),.082,1.72)[:,None]*.91
with wave.open(sys.argv[1], 'wb') as out:
    out.setparams((2,2,SR,0,'NONE',''))
    out.writeframes((mix*32767).astype('<i2').tobytes())
