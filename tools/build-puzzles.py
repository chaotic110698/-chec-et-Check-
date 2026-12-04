#!/usr/bin/env python3
"""Builds data/puzzles/*.json from the Lichess puzzle database (CC0).
Usage: python3 tools/build-puzzles.py lichess_db_puzzle.csv.zst   (needs: pip install zstandard)
Source: https://database.lichess.org/#puzzles  — CSV columns: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,...
Each puzzle is stored as [id, fen, "uci uci ...", rating]. The FIRST move is the opponent's move; the solver plays from the second."""
import sys, io, csv, json, os, random, collections
import zstandard

THEMES = ["mateIn1","mateIn2","mateIn3","backRankMate","smotheredMate","arabianMate","anastasiaMate",
          "fork","pin","skewer","discoveredAttack","doubleCheck","deflection","attraction","capturingDefender",
          "hangingPiece","trappedPiece","sacrifice","intermezzo","quietMove","clearance","interference","xRayAttack",
          "advancedPawn","promotion","enPassant","zugzwang","defensiveMove","exposedKing",
          "pawnEndgame","rookEndgame","bishopEndgame","knightEndgame","queenEndgame"]
BANDS = [(0, 900), (900, 1300), (1300, 1700), (1700, 2100), (2100, 4000)]
PER_BAND = 20
random.seed(2026)

pool = {t: [[] for _ in BANDS] for t in THEMES}
with open(sys.argv[1], 'rb') as f, zstandard.ZstdDecompressor().stream_reader(f) as r:
    rd = csv.DictReader(io.TextIOWrapper(r, encoding='utf-8'))
    for row in rd:
        if int(row['RatingDeviation']) > 90 or int(row['Popularity']) < 88 or int(row['NbPlays']) < 400:
            continue
        rating = int(row['Rating'])
        th = row['Themes'].split()
        for t in THEMES:
            if t in th:
                for i, (lo, hi) in enumerate(BANDS):
                    if lo <= rating < hi:
                        pool[t][i].append((int(row['Popularity']), row['PuzzleId'], row['FEN'], row['Moves'], rating))

out = 'data/puzzles'
os.makedirs(out, exist_ok=True)
index = []
for t in THEMES:
    picked = []
    for band in pool[t]:
        random.shuffle(band)
        band.sort(key=lambda x: -x[0])
        picked += band[:PER_BAND * 3]  # keep best-liked, then sample
    chosen = []
    for i, band in enumerate(pool[t]):
        top = band[:PER_BAND * 3]
        random.shuffle(top)
        chosen += top[:PER_BAND]
    chosen.sort(key=lambda x: x[4])
    data = {"theme": t, "puzzles": [[c[1], c[2], c[3], c[4]] for c in chosen]}
    with open(f'{out}/{t}.json', 'w') as fh:
        json.dump(data, fh, separators=(',', ':'))
    index.append({"theme": t, "count": len(chosen)})
    print(t, len(chosen))
with open(f'{out}/index.json', 'w') as fh:
    json.dump({"themes": index, "source": "https://database.lichess.org/#puzzles", "license": "CC0-1.0"}, fh, indent=1)
