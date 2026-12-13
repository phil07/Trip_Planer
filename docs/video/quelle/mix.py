# Mischt Musik und Soundeffekte auf dem Beat-Raster (120,19 BPM, 1 Takt = 1,997 s) zu mix.wav.
# Die Audiodateien stammen aus dem /brag-Plugin (latent-spaces/brag):
#   python3 docs/video/quelle/mix.py <plugin>/skills/brag/assets
# Musik: „Happy Beats / Business Moves Vol. 1“ – Sascha Ende, ende.app (CC BY 4.0)
import sys, subprocess
A = sys.argv[1]; B = 4 * 60 / 120.19; DUR = 22 * B
ev = [(f'{A}/sfx/impact/impactSoft_medium_003.ogg', 2 * B, -14)]            # Reveal
ev += [(f'{A}/sfx/casino/card-slide-1.ogg', b * B + 0.08, -20) for b in range(4, 20, 2)]  # Szenenwechsel
ev.append((f'{A}/sfx/impact/impactSoft_medium_003.ogg', 20 * B, -14))      # Outro
ev += [(f'{A}/sfx/ui/click2.ogg', b * B + at, -16) for b, at in [(6, 1.6), (8, 2.0), (12, 1.5)]]  # simulierte Taps
ev.append((f'{A}/sfx/interface/bong_001.ogg', B / 2, -20))                 # Hook, zweiter Satz
args = ['ffmpeg', '-y', '-loglevel', 'error', '-ss', '3.02', '-t', f'{DUR:.3f}',
        '-i', f'{A}/music/happy-beats-business-moves-vol-1-by-ende-dot-app.mp3']
for f, _, _ in ev: args += ['-i', f]
fl = [f'[0:a]volume=-3dB,afade=t=out:st={DUR - 1.8:.3f}:d=1.8,aformat=sample_rates=48000:channel_layouts=stereo[m]']
for i, (f, t, g) in enumerate(ev, 1):
    ms = int(t * 1000)
    fl.append(f'[{i}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume={g}dB,adelay={ms}|{ms}[s{i}]')
fl.append('[m]' + ''.join(f'[s{i}]' for i in range(1, len(ev) + 1)) +
          f'amix=inputs={len(ev) + 1}:normalize=0:duration=first,alimiter=limit=0.89[out]')
subprocess.run(args + ['-filter_complex', ';'.join(fl), '-map', '[out]', '-c:a', 'pcm_s16le', 'mix.wav'], check=True)
