#!/usr/bin/env python3
"""Render 1280x800 screenshots from real engine data (tools/shots-data.json).

No headless browser in this environment, so shots are drawn with PIL in the
same layout/colours as game/index.html. All numbers, seed and hash come from
an actual engine run; the same states reproduce in a browser via
game/index.html?shot=arena|replay|board|compare
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
D = json.loads((ROOT / "tools" / "shots-data.json").read_text())
W, H = 1280, 800
BG, PANEL, CARD, LINE = (11, 15, 23), (18, 26, 41), (10, 17, 32), (34, 49, 77)
TEXT, MUTED, ACCENT = (232, 238, 248), (147, 164, 189), (255, 176, 46)
CA, CB, GOOD, BAD = (34, 211, 238), (244, 114, 182), (52, 211, 153), (248, 113, 113)
SANS = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"


def f(path, size):
    return ImageFont.truetype(path, size)


def base(active):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    for y in range(240):  # soft top glow like the CSS radial gradient
        t = 1 - y / 240
        d.line([(0, y), (W, y)], fill=(11 + int(16 * t), 15 + int(20 * t), 23 + int(34 * t)))
    d.text((48, 30), "Bot", font=f(BOLD, 40), fill=TEXT)
    d.text((48 + d.textlength("Bot", font=f(BOLD, 40)), 30), "Arena", font=f(BOLD, 40), fill=ACCENT)
    d.text((48, 84), "Sealed-bid delivery duels — 30 orders, 24 capacity, lowest valid bid wins.",
           font=f(SANS, 17), fill=MUTED)
    tabs = ["Arena", "Replay", "Leaderboard", "Version comparison", "Developer"]
    x = 48
    for t in tabs:
        w = d.textlength(t, font=f(SANS, 16)) + 34
        on = t == active
        d.rounded_rectangle([x, 122, x + w, 160], 19, fill=ACCENT if on else PANEL,
                            outline=ACCENT if on else LINE)
        d.text((x + 17, 131), t, font=f(BOLD if on else SANS, 16),
               fill=(26, 18, 6) if on else MUTED)
        x += w + 10
    return img, d


def panel(d, y0, y1):
    d.rounded_rectangle([48, y0, W - 48, y1], 14, fill=PANEL, outline=LINE)


def chips(d, y, leg):
    items = [f"seed  {D['seed']}", f"duel-log hash  {D['hash']}", f"leg  {leg} / 2"]
    x = 72
    for it in items:
        w = d.textlength(it, font=f(MONO, 17)) + 30
        d.rounded_rectangle([x, y, x + w, y + 36], 18, fill=CARD, outline=LINE)
        d.text((x + 15, y + 7), it, font=f(MONO, 17), fill=TEXT)
        x += w + 10


def bot_card(d, x, card, color):
    d.rounded_rectangle([x, 300, x + 430, 520], 12, fill=CARD, outline=LINE)
    d.rectangle([x + 2, 300, x + 428, 306], fill=color)
    d.text((x + 24, 320), f"SEAT {card['seat']}" + (" · WINS TIES" if card["seat"] == 0 else ""),
           font=f(SANS, 13), fill=MUTED)
    d.text((x + 24, 342), card["bot"], font=f(BOLD, 30), fill=color)
    d.text((x + 24, 382), f"{card['score']}", font=f(MONOB, 52), fill=TEXT)
    sw = d.textlength(f"{card['score']}", font=f(MONOB, 52))
    d.text((x + 30 + sw, 408), "¢", font=f(SANS, 22), fill=MUTED)
    bid = "pass" if card["bid"] is None else f"bid {card['bid']}¢"
    if card["won"]:
        bid += "  ·  won"
    d.text((x + 24, 448), bid, font=f(MONO, 19), fill=GOOD if card["won"] else TEXT)
    d.rounded_rectangle([x + 24, 482, x + 406, 494], 6, fill=(28, 41, 66))
    if card["capacity"]:
        d.rounded_rectangle([x + 24, 482, x + 24 + 382 * card["capacity"] / 24, 494], 6, fill=ACCENT)
    # capacity label sits under bar area via small text right side
    d.text((x + 300, 448), f"cap {card['capacity']}/24", font=f(MONO, 16), fill=MUTED)


def duel_shot(state, active, fname, footer):
    img, d = base(active)
    panel(d, 182, 752)
    d.text((72, 204), f"{D['botA']}   vs   {D['botB']}", font=f(BOLD, 22), fill=TEXT)
    d.text((880, 208), f"order {state['step']} / 60", font=f(MONO, 18), fill=MUTED)
    chips(d, 242, state["leg"] + 1)
    bot_card(d, 72, state["a"], CA)
    bot_card(d, 778, state["b"], CB)
    cx = W // 2
    lines = [(f"Order {state['index'] + 1} / 30", BOLD, 24, ACCENT),
             (f"leg {state['leg'] + 1} of 2", MONO, 16, MUTED),
             (f"size {state['size']}", MONO, 18, TEXT),
             (f"cap {state['cap']}¢", MONO, 18, TEXT),
             (f"cost {state['cost']}¢", MONO, 18, TEXT)]
    y = 330
    for text, font, size, color in lines:
        d.text((cx - d.textlength(text, font=f(font, size)) / 2, y), text,
               font=f(font, size), fill=color)
        y += size + 16
    reason = (f"{state['winner']} takes order {state['index'] + 1} — {state['reason']}, "
              f"profit {state['profit']}¢.") if state["winner"] else \
             f"Order {state['index'] + 1} unfilled — {state['reason']}."
    d.rounded_rectangle([72, 540, W - 72, 592], 10, fill=CARD, outline=LINE)
    d.text((92, 554), reason, font=f(SANS, 19), fill=TEXT)
    # recent orders mini-table
    y = 616
    d.text((72, y), "Recent orders", font=f(BOLD, 16), fill=MUTED)
    y += 28
    for r in state["recent"]:
        ba = "pass" if r["bidA"] is None else str(r["bidA"])
        bb = "pass" if r["bidB"] is None else str(r["bidB"])
        line = (f"L{r['leg']} #{r['n']:<3} size {r['size']}  cap {r['cap']:>2}  cost {r['cost']:>2}"
                f"   {D['botA']} {ba:>4}   {D['botB']} {bb:>4}   → {r['winner']}  +{r['profit']}")
        d.text((72, y), line, font=f(MONO, 15), fill=TEXT if r["n"] == state["index"] + 1 else MUTED)
        y += 21
        if y > 730:
            break
    d.text((48, 764), footer, font=f(SANS, 13), fill=MUTED)
    img.save(ROOT / "screenshots" / fname, quality=90)
    print(fname)


def table(d, x, y, col_x, headers, rows, row_h=34, hl_first=False):
    for cx, h in zip(col_x, headers):
        d.text((x + cx, y), h.upper(), font=f(SANS, 13), fill=MUTED)
    y += 26
    d.line([(x, y), (W - 72, y)], fill=LINE)
    y += 8
    for i, row in enumerate(rows):
        if hl_first and i == 0:
            d.rounded_rectangle([x - 8, y - 4, W - 64, y + row_h - 6], 8, fill=(29, 44, 71))
        for cx, (val, color, bold) in zip(col_x, row):
            d.text((x + cx, y), str(val), font=f(MONOB if bold else MONO, 17), fill=color)
        y += row_h
        d.line([(x, y - 6), (W - 72, y - 6)], fill=(27, 41, 66))
    return y


def board_shot():
    img, d = base("Leaderboard")
    panel(d, 182, 752)
    d.text((72, 204), "Round-robin — every pair, both seat orders", font=f(BOLD, 22), fill=TEXT)
    d.text((72, 240), f"league seed {D['seed']} · win 3 pts · draw 1 pt · 20 duels",
           font=f(MONO, 16), fill=MUTED)
    rows = []
    for i, r in enumerate(D["board"]):
        rows.append([(i + 1, MUTED, False), (r["bot"], TEXT, True), (r["played"], TEXT, False),
                     (r["won"], GOOD, False), (r["drawn"], TEXT, False), (r["lost"], BAD, False),
                     (r["leaguePoints"], ACCENT, True), (r["totalScore"], TEXT, False),
                     (f"{r['avgScore']:.2f}", TEXT, False)])
    y = table(d, 72, 300, [0, 50, 300, 420, 480, 540, 620, 800, 950],
              ["#", "Bot", "Played", "W", "D", "L", "League pts", "Total ¢", "Avg ¢"],
              rows, row_h=46, hl_first=True)
    d.text((72, y + 26), "Sprint burns its 24 capacity on 1¢ margins and finishes last;",
           font=f(SANS, 17), fill=MUTED)
    d.text((72, y + 54), "Marge's margin discipline tops the league on seed 42.",
           font=f(SANS, 17), fill=MUTED)
    d.text((48, 764), "BotArena leaderboard · ?shot=board", font=f(SANS, 13), fill=MUTED)
    img.save(ROOT / "screenshots" / "3-leaderboard.jpg", quality=90)
    print("3-leaderboard.jpg")


def compare_shot():
    c = D["compare"]
    img, d = base("Version comparison")
    panel(d, 182, 752)
    d.text((72, 204), f"{c['x']}  (X)   vs   {c['y']}  (Y)", font=f(BOLD, 22), fill=TEXT)
    d.text((72, 240), "same three opponents · same seeds · seed 42", font=f(MONO, 16), fill=MUTED)
    rows = []
    for o in c["perOpponent"]:
        rows.append([(o["opponent"], TEXT, True),
                     (f"{o['x']['total']} ({o['x']['result']})", TEXT, False),
                     (f"{o['y']['total']} ({o['y']['result']})", TEXT, False),
                     (f"{o['delta']:+d}", GOOD if o["delta"] > 0 else BAD, True),
                     (f"{o['changed']} / 60", TEXT, False)])
    rows.append([("TOTAL", ACCENT, True), (c["totals"]["x"], TEXT, True),
                 (c["totals"]["y"], TEXT, True),
                 (f"{c['totals']['delta']:+d}", GOOD, True),
                 (f"{c['totals']['changedOrders']} / 180", TEXT, True)])
    y = table(d, 72, 292, [0, 320, 560, 800, 950],
              ["Opponent", "X total ¢", "Y total ¢", "Δ Y−X", "Changed orders"], rows, row_h=42)
    d.text((72, y + 18), "Orders whose outcome changed (first 9 of 55)", font=f(BOLD, 16), fill=MUTED)
    y += 52
    for s in c["changedSample"]:
        line = (f"vs {s['opponent']:<14} leg {s['leg']} #{s['n']:<3} size {s['size']} cap {s['cap']:>2}"
                f"    X: {s['x']:<12} Y: {s['y']}")
        d.text((72, y), line, font=f(MONO, 15), fill=TEXT)
        y += 23
    d.text((48, 764), "BotArena version comparison · ?shot=compare", font=f(SANS, 13), fill=MUTED)
    img.save(ROOT / "screenshots" / "4-version-comparison.jpg", quality=90)
    print("4-version-comparison.jpg")


duel_shot(D["arena"], "Arena", "1-live-duel.jpg",
          "BotArena live duel · seed 42 · ?shot=arena")
duel_shot(D["replay"], "Replay", "2-replay.jpg",
          "BotArena replay · seed 42 · ?shot=replay · final score 96 : 96 (draw)")
board_shot()
compare_shot()
