"""Bot calibration on the web app's own engine (Stockfish 18 lite wasm, run under node).

For each humanlike bot setting: self-play from 18 openings (40 plies each, every move's loss
measured at depth 10, clamped to 1000), plus two probes: how often it takes a piece the opponent
just hung, and how often it plays a mate in 1 (30 bank puzzles). Mirrors `pickHumanlikeMove`
(kind "new"); kind "old" is the picker shipped before 2026-12-20, kept for comparison.

usage: python3 scripts/bot-calibration.py <configs.json> <out.json>   (needs python-chess, node)
configs: {"name": {"kind": "new", "s": depth, "n": multiPV, "T": temperatureCp, "b": blunderChance,
                   "G": obviousGainCp}, "name2": {"kind": "old", "T": ..., "b": ...}}
Results and the shipped values: docs/reference/engine-measurements.md."""
import chess, chess.engine, json, math, os, random, shutil, statistics, sys, tempfile
from multiprocessing import Pool

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# The wasm build loads as a CommonJS CLI only outside web/ ("type": "module"), next to its .wasm.
_ENG = tempfile.mkdtemp(prefix="sf-")
for ext in ("js", "wasm"):
    shutil.copy(os.path.join(ROOT, "web/public/engine", f"stockfish-18-lite-single.{ext}"),
                os.path.join(_ENG, "sf." + ("cjs" if ext == "js" else ext)))
SF = ["node", os.path.join(_ENG, "sf.cjs")]
PUZ = json.load(open(os.path.join(ROOT, "web/src/core/data/puzzles.json")))
OPEN = ["e4 e5 Nf3 Nc6 Bc4 Bc5", "d4 d5 c4 e6 Nc3 Nf6", "e4 c5 Nf3 d6 d4 cxd4", "e4 e6 d4 d5 Nc3 Bb4",
        "d4 Nf6 c4 g6 Nc3 Bg7", "e4 e5 Nf3 Nc6 Bb5 a6", "c4 e5 Nc3 Nf6 g3 d5", "e4 c6 d4 d5 Nc3 dxe4",
        "d4 d5 Bf4 Nf6 e3 e6", "e4 d5 exd5 Qxd5 Nc3 Qa5", "Nf3 d5 g3 Nf6 Bg2 c6", "e4 e5 f4 exf4 Nf3 g5",
        "d4 f5 g3 Nf6 Bg2 e6", "e4 g6 d4 Bg7 Nc3 d6", "e4 e5 Nf3 d6 d4 exd4", "d4 Nf6 c4 e6 Nc3 Bb4",
        "e4 c5 Nc3 Nc6 g3 g6", "e4 e5 Nc3 Nf6 f4 d5"]
PLIES = 40
LOSS_DEPTH = 10

def cp(s): return s.relative.score(mate_score=10000)

def lines(eng, b, depth, n):
    info = eng.analyse(b, chess.engine.Limit(depth=depth), multipv=n)
    return [(l["pv"][0], cp(l["score"])) for l in info if "pv" in l]

def pick(eng, b, cfg, rng):
    """Returns the bot's move under cfg."""
    legal = list(b.legal_moves)
    if cfg["kind"] == "old":
        cand = lines(eng, b, 8, 12)
        best_m, best = max(cand, key=lambda x: x[1])
        if len(legal) > 1 and rng.random() < cfg["b"]:
            return rng.choice([m for m in legal if m != best_m])
        w = [math.exp(-(best - c) / cfg["T"]) for _, c in cand]
    else:
        cand = lines(eng, b, cfg["s"], cfg.get("n", 8))
        best = max(c for _, c in cand)
        second = sorted((c for _, c in cand), reverse=True)[1] if len(cand) > 1 else best
        obvious = best - second >= cfg.get("G", 10**9)
        if len(cand) > 1 and not obvious and rng.random() < cfg["b"]:
            return rng.choice(cand[1:])[0]       # a plausible move that is not the one it likes best
        w = [math.exp(-(best - c) / cfg["T"]) for _, c in cand]
    r = rng.random() * sum(w)
    for (m, _), x in zip(cand, w):
        if r < x: return m
        r -= x
    return cand[0][0]

def loss(eng, b, m):
    """Centipawn loss of m at LOSS_DEPTH, clamped to 1000."""
    best = cp(eng.analyse(b, chess.engine.Limit(depth=LOSS_DEPTH))["score"])
    b2 = b.copy(); b2.push(m)
    if b2.is_checkmate(): return 0
    after = -cp(eng.analyse(b2, chess.engine.Limit(depth=LOSS_DEPTH - 1))["score"])
    return max(0, min(1000, best - after))

def selfplay(args):
    name, cfg, oi = args
    eng = chess.engine.SimpleEngine.popen_uci(SF)
    rng = random.Random(f"{name}-{oi}")
    b = chess.Board()
    for s in OPEN[oi].split(): b.push_san(s)
    losses = []
    for _ in range(PLIES):
        if b.is_game_over(): break
        m = pick(eng, b, cfg, rng)
        losses.append(loss(eng, b, m)); b.push(m)
    eng.quit()
    return name, losses

def probes(args):
    """Takes-a-hung-piece and mate-in-1 rates (Monte Carlo over the picker)."""
    name, cfg, tests = args
    eng = chess.engine.SimpleEngine.popen_uci(SF)
    rng = random.Random(name)
    out = {}
    for kind, items in tests.items():
        hits = 0; tot = 0
        for fen, good in items:
            b = chess.Board(fen)
            for _ in range(12):
                hits += pick(eng, b, cfg, rng).uci() in good; tot += 1
        out[kind] = hits / tot
    eng.quit()
    return name, out

def build_tests():
    eng = chess.engine.SimpleEngine.popen_uci(SF)
    hung = []
    for o in OPEN + ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6", "d4 d5 Bf4 Nf6 e3 e6 Nf3 c5", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5"]:
        b = chess.Board()
        for s in o.split(): b.push_san(s)
        base = cp(eng.analyse(b, chess.engine.Limit(depth=10))["score"])
        found = 0
        for m in list(b.legal_moves):
            if found >= 3: break
            p = b.piece_at(m.from_square)
            if p.piece_type not in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN): continue
            b2 = b.copy(); b2.push(m)
            info = eng.analyse(b2, chess.engine.Limit(depth=10))
            rep = info["pv"][0]
            if cp(info["score"]) + base >= 250 and rep.to_square == m.to_square and b2.is_capture(rep):
                # every capture of the hung piece that keeps the gain counts
                good = [x.uci() for x in b2.legal_moves if x.to_square == m.to_square]
                hung.append((b2.fen(), good)); found += 1
    mates = []
    for pid, fen, mv, r, th in PUZ:
        if "mateIn1" in th.split() and len(mates) < 30:
            b = chess.Board(fen); u = mv.split(); b.push_uci(u[0])
            good = []
            for x in b.legal_moves:
                bb = b.copy(); bb.push(x)
                if bb.is_checkmate(): good.append(x.uci())
            mates.append((b.fen(), good))
    eng.quit()
    return {"hung": hung, "mate1": mates}

if __name__ == "__main__":
    cfgs = json.load(open(sys.argv[1]))
    tests = build_tests()
    print(len(tests["hung"]), "hung-piece positions,", len(tests["mate1"]), "mate-in-1 positions", flush=True)
    with Pool(8) as pool:
        sp = pool.map(selfplay, [(n, c, oi) for n, c in cfgs.items() for oi in range(len(OPEN))])
        pr = pool.map(probes, [(n, c, tests) for n, c in cfgs.items()])
    acc = {}
    for n, l in sp: acc.setdefault(n, []).extend(l)
    res = {}
    for n, o in pr:
        L = acc[n]
        res[n] = dict(acpl=round(statistics.mean(L), 1), blunders_per_40=round(40 * sum(x >= 300 for x in L) / len(L), 2),
                      mistakes_per_40=round(40 * sum(100 <= x < 300 for x in L) / len(L), 2), takes_hung=round(o["hung"], 2), mate1=round(o["mate1"], 2))
        print(n, res[n], flush=True)
    json.dump(res, open(sys.argv[2], "w"), indent=1)
