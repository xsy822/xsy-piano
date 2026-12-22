"""Optional: regenerate the three demo scores from the project root with Python and mido."""

import random
from dataclasses import dataclass
from pathlib import Path

import mido

WORK = Path("examples")
WORK.mkdir(parents=True, exist_ok=True)
BEAT = 0.625
BAR = BEAT * 4
BARS = 82
DURATION = BARS * BAR
rng = random.Random(7316)

# First chord pitch is the bass, remaining pitches follow the arc of the left hand.
voicings = {
    "F": [41, 48, 52, 57, 60, 64, 67],
    "G": [43, 50, 55, 59, 62, 67, 69],
    "Em": [40, 47, 52, 55, 59, 62, 67],
    "Am": [45, 52, 57, 60, 64, 67, 71],
    "Dm": [38, 45, 50, 53, 57, 60, 64],
    "C": [36, 43, 48, 52, 55, 60, 64],
    "Cs": [40, 48, 52, 55, 60, 64, 67],
    "Gs": [47, 50, 55, 59, 62, 67, 71],
    "Bb": [46, 53, 58, 62, 65, 69, 72],
    "Fm": [41, 48, 53, 56, 60, 65, 68],
    "A": [45, 52, 55, 61, 64, 67, 73],
    "E": [40, 47, 52, 56, 59, 62, 68],
    "D": [38, 45, 50, 54, 57, 62, 66],
    "Bm": [35, 42, 47, 50, 54, 59, 62],
    "As": [37, 45, 49, 52, 57, 61, 64],
    "Bm7": [47, 54, 57, 62, 66, 69, 74],
    "G9": [43, 50, 53, 57, 60, 65, 69],
    "C9": [36, 43, 50, 52, 55, 60, 64],
    "F9": [41, 48, 55, 57, 60, 64, 67],
    "Am9": [33, 40, 45, 52, 59, 60, 64],
    "C5": [43, 48, 52, 55, 60, 64, 67],
}
# Each row is one four-beat bar. A token lasts one eighth, '-' holds it,
# a '/' splits a beat subdivision and '.' lifts the phrase.
stanzas = [
    # The first gesture returns as a higher, harmonised answer at 66.
    (
        0,
        """F9 76 - - 74 72 - 67 -
 G 71 - 72 74 - 67 69 71
 Em 76 - 74 71 67 - 64 67
 Am 69 - - - . 72 76 79""",
    ),
    (
        4,
        """Dm 77 - - 76 74 - 72 69
 G9 72 - 69 65 62 - 67 69
 Cs 71 - - 67 64 - 62 64
 Am 67 - 69 71 72 - - 76
 Bb 77 - 76 72 70 - 69 65
 G 67 - - 69 71 - 74 79""",
    ),
    (
        10,
        """F9 76 - - 74 72 - 67 69
 G 71 67 72 74 - 79 76 74
 Em 71 - 67 64 67 71 74 76
 Am9 79 - - 76 81 - 79 76
 Dm 77 - 74 72 69 72 76 74
 G9 72 - 69 67 65 - 67 71""",
    ),
    (
        16,
        """C 72 - 76 79 83 - - 79
 Gs 81 - 79 74 71 - 74 -
 Am9 76 - 72 71 69 - 67 64
 Em 67 - - 71 74 - 72 71
 F9 69 72 76 79 81 - 79 76
 Cs 79 - 76 74 72 - - 67
 Dm 69 72 74/76 74 72 69 65 64
 G 62 - - 67 71 74 79 83""",
    ),
    (
        24,
        """F9 84 - - 83 81 - 76 79
 G 83 - 81 79 74 - - 71
 Em 76 - 74 71 67 71 74 76
 Am 79 - - 76 81 - 83 84
 F 81 79 76 - 72 - 74 76
 Cs 79 - 76 74 72 - 67 64
 Dm 65 69 72 76 74 - 69 65
 E 68 - 71 76 80 - 83 -""",
    ),
    (
        32,
        """Am9 84 83 81 76 72 - 76 79
 G 83 81 79 74 71 - 74 76
 F9 81 79 76 72 69 72 76 79
 G 74 - 71 67 62 - 67 71
 C 72 - 76 79 76 - 74 72
 F 69 72 76 - 79 76 74 72
 C 72 - 76 79 76 - 74 72
 F 69 72 76 - 79 76 74 72""",
    ),
    (
        40,
        """Em 71 - 74 76 79 - 76 74
 Am 72 - 69 64 60 - - 64
 Dm 65 - 69 72 74 - 69 65
 G9 67 - 69 72 74 - - 69
 G9 67 - 69 72 74 - - 69
 G 67 - - 71 74 - - -""",
    ),
    # Deliberately exposed motif, also supplied on its own as an exercise.
    (
        46,
        """C 60 - 64 - 67 - 69 -
 F 67 - - - . . . .
 Dm 65 - 64 - 62 - . -
 G 67 - - - . . . .
 C 60 - 64 - 67 - 69 -
 F 67 - - - . . . .
 Am 69 - 72 76 79 - - 76
 Em 71 - 67 64 62 - 64 -
 F9 65 - - 67 69 - 72 76
 G 74 - 71 67 62 - - -""",
    ),
    (
        56,
        """C 60 64 67 72 76 - 74 72
 Am 69 72 76 - 72 - 69 67
 F 65 - 69 72 76 - - 72
 G 67 - 71 74 76 74 71 67
 Am9 69 - 72 76 79 76 72 69
 Em 67 - - 71 74 - 76 79
 F9 81 - 79 76 72 - - 69
 Cs 67 - 72 76 79 - 76 74
 Bb 70 - 74 77 81 - 82 84
 A 85 - 83 81 79 76 73 69""",
    ),
    (
        66,
        """G 78 - - 76 74 - 69 71
 A 73 69 74 76 - 81 78 76
 Bm 74 - 71 69 66 69 71 74
 D 81 - 78 76 74 - 76 78
 G 83 - 81 78 74 78 81 83
 A 85 83 81 76 73 76 81 85
 D 86 - 85 81 78 - 76 74
 As 76 - 73 69 64 - 69 73
 Bm7 74 - 76 78 81 - 83 85
 G 86 - 83 81 78 - 76 74""",
    ),
    (
        76,
        """G 78 - - 76 74 - 69 -
 A 73 - 74 76 - - 69 -
 D 74 - - - . 69 74 78
 G 81 - 78 - 74 - 71 -
 D 74 - - - - - - -
 D . . . . . . . .""",
    ),
]


@dataclass
class Note:
    bar: int
    part: int
    start: float
    pitch: int
    length: float
    vel: int


notes = []


def put(b, tr, t, k, d, v):
    notes.append(
        Note(
            b,
            tr,
            (4 * b + t) * BEAT,
            int(k),
            d * BEAT,
            int(min(120, max(16, v + rng.uniform(-3, 3)))),
        )
    )


def phrase(tokens):
    events = []
    assert len(tokens) == 8, tokens
    for i, cell in enumerate(tokens):
        if cell == "-":
            continue
        pitches = cell.split("/")
        events.extend(
            ((i + j / len(pitches)) * 0.5, int(q) if q != "." else None)
            for j, q in enumerate(pitches)
        )
    for (t, k), (end, _) in zip(events, events[1:] + [(4, None)]):
        if k is not None:
            yield t, k, end - t


arcs = [
    [0, 1, 2, 3, 4, 3, 2, 1],
    [0, 1, 3, 4, 5, 4, 3, 2],
    [0, 1, 2, 4, 3, 4, 5, 3],
    [0, 1, 3, 2, 4, 3, 2, 1],
]
names = ["主旋律", "钢琴左手", "弦乐", "回声", "低音"]
programs = [0, 0, 48, 46, 42]
chords = []
for first, block in stanzas:
    assert len(chords) == first
    for line in block.splitlines():
        b = len(chords)
        chord, *cells = line.split()
        chords.append(chord)
        a = voicings[chord]
        peak = 66 <= b < 76
        rest = 46 <= b < 52
        soft = 4 <= b < 9 or 40 <= b < 46 or 52 <= b < 60 or b >= 76
        energy = 1.1 if peak else 0.73 if rest else 0.80 if soft else 0.97
        if b in [9, 15, 23, 31, 35, 64, 65]:
            energy = 1.04
        for t, k, d in phrase(cells):
            put(
                b,
                1,
                t,
                k,
                d * 0.95,
                (89 + (6 if t == 0 else -3 if t % 1 else 2) + 4 * (k - 72) / 12) * energy,
            )
        if b == 81:
            continue
        if b == 80:
            for i, k in enumerate([38, 45, 50, 54, 61, 66, 81]):
                put(b, 2 if i < 4 else 4, i * 0.085, k, 5.7 - i * 0.09, 63 - i * 3)
            continue
        arc = arcs[(b + b // 4) % 4]
        if b == 0 or rest or b >= 76:
            positions = [(0, 0), (1, 1), (2, 3), (3, 4)] if not rest else [(0, 0), (2, 1)]
        elif peak or b in [2, 3, 12, 13, 22, 23, 32, 33, 34, 64, 65]:
            wave = [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1]
            if b % 2:
                wave = [0, 1, 2, 3, 4, 3, 2, 3, 1, 2, 3, 4, 5, 4, 3, 2]
            positions = [(i / 4, k) for i, k in enumerate(wave)]
        elif soft and b % 2 == 0:
            positions = [(0, 0), (0.5, 1), (1, 3), (2, 4), (2.5, 3), (3, 2)]
        else:
            positions = [(i / 2, k) for i, k in enumerate(arc)]
        for i, (t, ix) in enumerate(positions):
            span = (
                1.45
                if rest
                else 0.74
                if len(positions) < 8
                else 0.45
                if len(positions) == 8
                else 0.235
            )
            put(b, 2, t, a[ix], span, (68 if t == 0 else 56 if t % 1 == 0 else 43 + ix * 2) * energy)
        if (2 <= b <= 41 or 52 <= b <= 78) and b not in [26, 27, 36, 37, 38, 39, 56, 57, 58, 59]:
            for j in [2, 3, 4]:
                put(b, 3, 0, a[j], 3.93, (39 if peak else 29 if soft else 34) - (j - 2) * 2)
        if b in [
            1,
            3,
            7,
            9,
            11,
            12,
            13,
            14,
            17,
            19,
            21,
            23,
            24,
            25,
            28,
            29,
            30,
            31,
            32,
            33,
            34,
            35,
            41,
            45,
            49,
            51,
            53,
            55,
            60,
            61,
            62,
            63,
            64,
            65,
            76,
            77,
            78,
        ]:
            for i, ix in enumerate([2, 3, 4, 5]):
                put(b, 4, 2.5 + i * 0.375, a[ix] + 12, 0.35, (48 - i * 3) * energy)
        if peak:
            for i, ix in enumerate([3, 2, 1, 2, 3, 4, 5, 4]):
                put(b, 4, 0.25 + 0.5 * i, a[ix] + 12, 0.32, (51 + i % 3 * 5))
        if peak or b in [
            2,
            3,
            10,
            11,
            12,
            13,
            14,
            15,
            24,
            25,
            28,
            29,
            30,
            31,
            32,
            33,
            34,
            35,
            62,
            63,
            64,
            65,
        ]:
            put(b, 5, 0, a[0] - 12 if a[0] > 41 else a[0], 3.86, 52 if peak else 44)
assert len(chords) == BARS
notes.sort(key=lambda n: (n.start, n.part, n.pitch))


def save(file, events, titles=names, banks=programs):
    mid = mido.MidiFile(type=1, ticks_per_beat=960, charset="utf8")
    head = mid.add_track()
    head.extend(
        [
            mido.MetaMessage("time_signature", numerator=4, denominator=4),
            mido.MetaMessage("set_tempo", tempo=625000),
            mido.MetaMessage("key_signature", key="C"),
        ]
    )
    if any(n.bar >= 66 for n in events):
        head.append(mido.MetaMessage("key_signature", key="D", time=66 * 4 * 960))
    for i, title in enumerate(titles):
        part = mid.add_track(name=title)
        part.append(mido.Message("program_change", channel=i, program=banks[i]))
        hits = []
        for n in events:
            if n.part == i + 1:
                hits.append((round(n.start * 960 / BEAT), 1, n.pitch, n.vel))
                hits.append((round((n.start + n.length) * 960 / BEAT), 0, n.pitch, 0))
        prev = 0
        for tick, on, k, v in sorted(hits):
            part.append(
                mido.Message(
                    "note_on" if on else "note_off", channel=i, note=k, velocity=v, time=tick - prev
                )
            )
            prev = tick
    mid.save(file)


if __name__ == "__main__":
    save(WORK / "潮生.mid", notes)
    save(
        WORK / "潮生 · 钢琴.mid",
        [n for n in notes if n.bar < 16 and n.part < 3],
        names[:2],
        programs[:2],
    )
    line = [Note(0, 1, i * BEAT, k, 0.48, 79) for i, k in enumerate([60, 64, 67, 69, 67])]
    save(WORK / "潮生 · 练习.mid", line, ["主题"], [0])
    print(len(notes), "notes,", BARS, "bars,", DURATION, "seconds")
