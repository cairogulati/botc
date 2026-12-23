#!/usr/bin/env python3
"""Render a script JSON in scripts/ to a 2-page A4 PDF.

Page 1: the character sheet, official-style on parchment.
Page 2: night order (first night / other nights) and any jinxes.

Usage:  python3 tools/build_script_pdf.py scripts/The-Last-Waltz.json
"""

import json
import sys
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GF = Path("/usr/share/fonts/truetype/google-fonts/ofl")

for alias, path in [
    ("Cardo", GF / "cardo/Cardo-Regular.ttf"),
    ("Cardo-B", GF / "cardo/Cardo-Bold.ttf"),
    ("Cardo-I", GF / "cardo/Cardo-Italic.ttf"),
    ("Crim", GF / "crimsontext/CrimsonText-Regular.ttf"),
    ("Crim-B", GF / "crimsontext/CrimsonText-SemiBold.ttf"),
    ("Crim-I", GF / "crimsontext/CrimsonText-Italic.ttf"),
]:
    pdfmetrics.registerFont(TTFont(alias, str(path)))
pdfmetrics.registerFontFamily("Crim", normal="Crim", bold="Crim-B", italic="Crim-I")

PARCH = colors.HexColor("#EFE3C6")
PARCH2 = colors.HexColor("#E6D7B4")
INK = colors.HexColor("#2B2118")
BODY = colors.HexColor("#3B3025")
MUTE = colors.HexColor("#6B5B46")
BLUE = colors.HexColor("#1C4E80")
RED = colors.HexColor("#8B1A1A")
LINE = colors.HexColor("#C3AE85")

TEAMS = [
    ("townsfolk", "TOWNSFOLK", BLUE),
    ("outsider", "OUTSIDERS", BLUE),
    ("minion", "MINIONS", RED),
    ("demon", "DEMONS", RED),
]

META_STEPS = {
    "dusk": ("Dusk", "Check that all eyes are closed. Some travellers act."),
    "minioninfo": ("Minion info", "If 7 or more players: wake the Minions. Show the THIS IS THE DEMON token and point to the Demon."),
    "demoninfo": ("Demon info", "If 7 or more players: wake the Demon. Show the THESE ARE YOUR MINIONS token and point to the Minions. No bluffs in Musical Chairs \u2014 the Demon's cover is whatever chair they are sitting on, and it changes every music round."),
    "dawn": ("Dawn", "Wait a few seconds. Call for eyes open, then announce who died."),
}

PW, PH = A4
LM = RM = 14 * mm
CW = PW - LM - RM


def background(c):
    c.setFillColor(PARCH)
    c.rect(0, 0, PW, PH, stroke=0, fill=1)
    # soft darker frame
    c.setStrokeColor(PARCH2)
    for i in range(14):
        c.setLineWidth(1.4)
        c.setStrokeColorRGB(0.87 - i * 0.004, 0.80 - i * 0.004, 0.66 - i * 0.004)
        c.rect(i * 0.9, i * 0.9, PW - i * 1.8, PH - i * 1.8, stroke=1, fill=0)
    c.setStrokeColor(LINE)
    c.setLineWidth(1.1)
    c.rect(9 * mm, 9 * mm, PW - 18 * mm, PH - 18 * mm, stroke=1, fill=0)
    c.setLineWidth(0.5)
    c.rect(10.6 * mm, 10.6 * mm, PW - 21.2 * mm, PH - 21.2 * mm, stroke=1, fill=0)


def esc(t):
    return (t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def title_block(c, name, author, subtitle, y):
    c.setFillColor(INK)
    size = 30
    while pdfmetrics.stringWidth(name.upper(), "Cardo-B", size) > CW - 30 * mm and size > 14:
        size -= 0.5
    c.setFont("Cardo-B", size)
    # letterspaced title
    text = name.upper()
    tracking = size * 0.08
    w = pdfmetrics.stringWidth(text, "Cardo-B", size) + tracking * (len(text) - 1)
    x = (PW - w) / 2
    for ch in text:
        c.drawString(x, y, ch)
        x += pdfmetrics.stringWidth(ch, "Cardo-B", size) + tracking
    y -= 6.6 * mm
    c.setStrokeColor(LINE)
    c.setLineWidth(1.0)
    c.line(LM + 18 * mm, y, PW - RM - 18 * mm, y)
    c.setLineWidth(0.5)
    c.line(LM + 18 * mm, y - 1.6, PW - RM - 18 * mm, y - 1.6)
    y -= 6.0 * mm
    c.setFont("Cardo-I", 10)
    c.setFillColor(MUTE)
    c.drawCentredString(PW / 2, y, subtitle)
    return y - 6.0 * mm


def band(c, label, colour, y, w=CW, x=LM):
    h = 5.6 * mm
    c.setFillColor(colour)
    c.rect(x, y - h, w, h, stroke=0, fill=1)
    c.setFillColor(colors.white)
    size = 8.4
    tracking = 1.7
    tw = pdfmetrics.stringWidth(label, "Cardo-B", size) + tracking * (len(label) - 1)
    tx = x + (w - tw) / 2
    c.setFont("Cardo-B", size)
    for ch in label:
        c.drawString(tx, y - h + 1.9 * mm, ch)
        tx += pdfmetrics.stringWidth(ch, "Cardo-B", size) + tracking
    return y - h - 2.4 * mm


def row_para(ch, fs):
    st = ParagraphStyle(
        "r", fontName="Crim", fontSize=fs, leading=fs * 1.21,
        textColor=BODY, spaceAfter=0,
    )
    txt = (f'<font name="Crim-B" color="#2B2118">{esc(ch["name"])}</font>'
           f'<font color="#8B7254"> \u00b7 </font>{esc(ch["ability"])}')
    return Paragraph(txt, st)


def layout_page1(c, meta, groups, fs, jinx_paras=(), jinx_h=0, measure=False):
    y = PH - 20 * mm
    if not measure:
        background(c)
    n_good = len(groups["townsfolk"]) + len(groups["outsider"])
    sub = (f'by {meta.get("author", "")}   \u00b7   '
           f'{n_good} good characters \u00b7 '
           f'{len(groups["minion"])} minions \u00b7 {len(groups["demon"])} '
           f'{"demon" if len(groups["demon"]) == 1 else "demons"}')
    if measure:
        y -= 30 * mm
    else:
        y = title_block(c, meta["name"], meta.get("author", ""), sub, y)

    for key, label, colour in TEAMS:
        chars = groups[key]
        if not chars:
            continue
        if measure:
            y -= 5.6 * mm + 2.4 * mm
        else:
            y = band(c, label, colour, y)
        for i, ch in enumerate(chars):
            p = row_para(ch, fs)
            w, h = p.wrap(CW - 7 * mm, PH)
            if not measure:
                if i % 2 == 1:
                    c.setFillColor(colors.Color(1, 1, 1, alpha=0.30))
                    c.rect(LM - 1.5 * mm, y - h - 1.0 * mm, CW + 3 * mm,
                           h + 2.0 * mm, stroke=0, fill=1)
                p.drawOn(c, LM + 3.5 * mm, y - h)
            y -= h + 2.15 * mm
        y -= 1.6 * mm

    if jinx_paras:
        if measure:
            y -= jinx_h
        else:
            y = band(c, "JINXES", RED, y - 1.5 * mm)
            for p in jinx_paras:
                _, h = p.wrap(CW - 6 * mm, PH)
                p.drawOn(c, LM + 3 * mm, y - h)
                y -= h + 2.0 * mm
    return y


def draw_page1(c, meta, groups, jinx_paras=(), jinx_h=0):
    fs = 11.6
    while fs > 6.8:
        if layout_page1(c, meta, groups, fs, jinx_paras, jinx_h,
                        measure=True) > 16 * mm:
            break
        fs -= 0.2
    layout_page1(c, meta, groups, fs, jinx_paras, jinx_h)


def night_entries(order, chars_by_id, key):
    out = []
    for cid in order:
        if cid in META_STEPS:
            out.append(META_STEPS[cid])
            continue
        ch = chars_by_id.get(cid)
        if not ch:
            continue
        rem = ch.get("firstNightReminder" if key == "firstNight" else "otherNightReminder") or ""
        rem = rem.replace(":reminder:", "").strip()
        out.append((ch["name"], rem or ch["ability"]))
    return out


def draw_night_column(c, entries, x, y, w, fs):
    for i, (name, note) in enumerate(entries, 1):
        c.setFillColor(colors.Color(1, 1, 1, alpha=0.34))
        # number
        c.setFillColor(LINE)
        c.circle(x + 2.4 * mm, y - 2.0 * mm, 2.3 * mm, stroke=0, fill=1)
        c.setFillColor(colors.white)
        c.setFont("Cardo-B", fs - 1.2)
        c.drawCentredString(x + 2.4 * mm, y - 3.0 * mm, str(i))
        c.setFillColor(INK)
        c.setFont("Crim-B", fs + 0.6)
        c.drawString(x + 6.6 * mm, y - 3.0 * mm, name)
        yy = y - 3.0 * mm - (fs + 1.4)
        if note:
            st = ParagraphStyle("n", fontName="Crim", fontSize=fs - 0.9,
                                leading=(fs - 0.9) * 1.18, textColor=MUTE)
            p = Paragraph(esc(note), st)
            pw, ph = p.wrap(w - 6.6 * mm, PH)
            p.drawOn(c, x + 6.6 * mm, y - 3.4 * mm - ph - 0.6 * mm)
            yy = y - 3.4 * mm - ph - 2.2 * mm
        y = yy - 1.2 * mm
    return y


def draw_page2(c, meta, chars_by_id):
    background(c)
    y = PH - 20 * mm
    c.setFillColor(INK)
    c.setFont("Cardo-B", 15)
    c.drawCentredString(PW / 2, y, meta["name"].upper())
    y -= 5.0 * mm
    c.setFont("Cardo-I", 9.5)
    c.setFillColor(MUTE)
    c.drawCentredString(PW / 2, y, "Night order")
    y -= 5.4 * mm
    c.setStrokeColor(LINE)
    c.setLineWidth(0.8)
    c.line(LM + 18 * mm, y, PW - RM - 18 * mm, y)
    y -= 7.0 * mm

    gap = 7 * mm
    colw = (CW - gap) / 2
    first = night_entries(meta["firstNight"], chars_by_id, "firstNight")
    other = night_entries(meta["otherNight"], chars_by_id, "otherNight")

    fs = 8.6
    top = y
    for label, x in [("FIRST NIGHT", LM), ("OTHER NIGHTS", LM + colw + gap)]:
        band(c, label, colors.HexColor("#4A3B28"), top, w=colw, x=x)
    y = top - 5.6 * mm - 4.2 * mm

    while fs > 6.2:
        h1 = _measure_col(first, colw, fs)
        h2 = _measure_col(other, colw, fs)
        if y - max(h1, h2) > 14 * mm:
            break
        fs -= 0.2

    draw_night_column(c, first, LM, y, colw, fs)
    draw_night_column(c, other, LM + colw + gap, y, colw, fs)


def _measure_col(entries, w, fs):
    total = 0
    for name, note in entries:
        h = 3.0 * mm + (fs + 1.4)
        if note:
            st = ParagraphStyle("n", fontName="Crim", fontSize=fs - 0.9,
                                leading=(fs - 0.9) * 1.18)
            _, ph = Paragraph(esc(note), st).wrap(w - 6.6 * mm, PH)
            h = 3.4 * mm + ph + 2.2 * mm
        total += h + 1.2 * mm
    return total


def find_jinxes(ids, jinx_data, chars):
    seen, out = set(), []
    for a in ids:
        for b, text in (jinx_data.get(a) or {}).items():
            if b in ids and (b, a) not in seen:
                seen.add((a, b))
                out.append((chars[a]["name"], chars[b]["name"], text))
    return out


def build(script_path):
    script_path = Path(script_path)
    doc = json.loads(script_path.read_text(encoding="utf-8"))
    chars = json.loads((DATA / "characters.json").read_text(encoding="utf-8"))
    jinx_data = json.loads((DATA / "jinxes.json").read_text(encoding="utf-8"))

    meta = next(e for e in doc if e.get("id") == "_meta")
    ids = [e["id"] for e in doc if e.get("id") != "_meta"]
    groups = {k: [] for k, _, _ in TEAMS}
    by_id = {}
    for cid in ids:
        ch = dict(chars[cid])
        ch["id"] = cid
        by_id[cid] = ch
        groups[ch["team"]].append(ch)

    jinxes = find_jinxes(ids, jinx_data, chars)
    jst = ParagraphStyle("j", fontName="Crim", fontSize=8.4, leading=10.6,
                         textColor=BODY)
    jinx_paras = [
        Paragraph(f'<font name="Crim-B">{esc(a)} &amp; {esc(b)}.</font> {esc(text)}', jst)
        for a, b, text in jinxes
    ]
    jinx_h = 0
    if jinx_paras:
        jinx_h = 5.6 * mm + 4.0 * mm
        for p in jinx_paras:
            _, h = p.wrap(CW - 6 * mm, PH)
            jinx_h += h + 2.0 * mm

    out = script_path.with_suffix(".pdf")
    c = rl_canvas.Canvas(str(out), pagesize=A4)
    c.setTitle(meta["name"])
    c.setAuthor(meta.get("author", ""))
    draw_page1(c, meta, groups, jinx_paras, jinx_h)
    c.showPage()
    draw_page2(c, meta, by_id)
    c.showPage()
    c.save()
    print(f"{out}  ({len(ids)} characters)")
    return out


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        build(arg)
