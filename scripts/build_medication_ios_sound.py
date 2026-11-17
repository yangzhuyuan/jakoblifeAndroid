"""Generate the bundled 2.4, 12 and 24 second PCM notification sounds."""
import math
import pathlib
import struct
import wave

root = pathlib.Path(__file__).resolve().parents[1]
output = root / 'uni_modules/jakob-medication-ios/utssdk/app-ios/Resources/jakob_medication_alarm.wav'
output.parent.mkdir(parents=True, exist_ok=True)
rate = 22050
samples = []
for i in range(int(rate * 2.4)):
    time = i / rate
    step = int(time / 0.4)
    phase = time % 0.4
    envelope = min(phase / 0.015, 1) * max(0, 1 - phase / 0.32) ** 2
    frequency = (660, 880, 990, 660, 880, 990)[min(step, 5)]
    samples.append(struct.pack('<h', int(14500 * envelope * math.sin(2 * math.pi * frequency * phase))))
pcm = b''.join(samples)
for suffix, repeats in [('', 1), ('_12', 5), ('_24', 10)]:
    target = output.with_name('jakob_medication_alarm' + suffix + '.wav')
    with wave.open(str(target), 'wb') as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(rate)
        sound.writeframes(pcm * repeats)
    print('Generated iOS medication alert: {} seconds, 22050 Hz, mono PCM WAV'.format(2.4 * repeats))
