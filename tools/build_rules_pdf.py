#!/usr/bin/env python3
"""Render the Musical Chairs house rules to rules/Musical-Chairs-Rules.pdf."""

import sys
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.pdfbase import pdfmetrics

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_script_pdf import (  # noqa: E402
    background, band, esc, INK, BODY, MUTE, BLUE, RED, LINE, PW, PH, LM, RM, CW,
)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "rules" / "Musical-Chairs-Rules.pdf"

TITLE = "MUSICAL CHAIRS"
SUB = "Blood on the Clocktower \u00b7 house rules"

CONTENT = [
    ("lead", "In a normal game of Clocktower your character belongs to you. "
             "Here it belongs to your chair. Sit somewhere else and you are "
             "somebody else."),

    ("band", "SETUP", BLUE),
    ("b", "You will be called up one at a time and given a chair number. Go and sit in that chair."),
    ("b", "A few of you will also be told that you are the Demon or a Minion, along with your chair "
          "number. If that is you, you are evil for the whole night. Nothing that follows changes it."),
    ("b", "Everybody else: your character is whatever is sitting on the chair you are in. You will be "
          "shown it before the first night."),

    ("band", "WHEN THE MUSIC STOPS", BLUE),
    ("b", "At some point in the day the music starts. Get up and move."),
    ("b", "When it stops, take any free chair. There is no penalty for being slow \u2014 this is not "
          "the children's game, nobody is eliminated for standing."),
    ("b", "You are now the character on your new chair. Your old character stays behind for whoever "
          "takes your old seat."),
    ("b", "You keep nothing except what you already learned. The information you gathered is yours "
          "forever and stays true. The ability that gave it to you does not come with you."),

    ("band", "IF YOU ARE EVIL", RED),
    ("b", "Your character travels with you. You are the same Minion or Demon in every chair you sit in."),
    ("b", "The good character on your chair is <b>dormant</b> while you are sitting in it. It does "
          "nothing and nobody gets its information. As far as the town can tell, that chair is simply "
          "having a quiet game."),
    ("b", "Your cover story changes every time the music stops \u2014 and so does everybody else's. "
          "That is the whole point. Use it."),

    ("band", "USING ABILITIES", BLUE),
    ("b", "Night abilities belong to whoever is sitting in the chair when night falls."),
    ("b", "Once-per-game abilities refresh for each new occupant. If the Slayer chair has already "
          "fired and you move into it later, you get your own shot."),
    ("b", "\u201cOn your first day\u201d means your first day in that chair."),
    ("b", "If you are not sure whether your new chair has already been used, ask the Storyteller "
          "privately. You will get an honest answer."),

    ("band", "WHEN SOMEONE DIES", BLUE),
    ("b", "The dead stay in their chair. They keep a single vote, as normal."),
    ("b", "A dead player's chair leaves the dance. It is not a free chair when the music stops, so "
          "every death makes the scramble tighter."),

    ("band", "TONIGHT'S SCRIPT \u2014 THE LAST WALTZ", RED),
    ("b", "<b>The Leviathan is in play and everybody knows it.</b> It does not kill at night. "
          "There will be no body in the morning to tell you anything."),
    ("b", "<b>The game ends after day 5.</b> If the town has not executed the Demon by then, evil wins."),
    ("b", "<b>If more than one good player is executed, evil wins.</b> You get one mistake. One."),
    ("b", "Two things can still kill you: the Lycanthrope's chair, and the Assassin. Neither of those "
          "is an execution, so neither counts against the town's one allowed error."),

    ("rule", None),
    ("close", "Nobody stays cleared for long. The player who was the Empath an hour ago is somebody "
              "else now \u2014 what they told you is still true, but they cannot go and get you more "
              "of it. Work out who was sitting where, and when."),
]


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    c = rl_canvas.Canvas(str(OUT), pagesize=A4)
    c.setTitle("Musical Chairs \u2014 house rules")
    c.setAuthor("Minor Deity")
    background(c)

    y = PH - 24 * mm
    c.setFillColor(INK)
    size = 28
    tracking = size * 0.08
    w = pdfmetrics.stringWidth(TITLE, "Cardo-B", size) + tracking * (len(TITLE) - 1)
    x = (PW - w) / 2
    c.setFont("Cardo-B", size)
    for ch in TITLE:
        c.drawString(x, y, ch)
        x += pdfmetrics.stringWidth(ch, "Cardo-B", size) + tracking
    y -= 6.4 * mm
    c.setStrokeColor(LINE)
    c.setLineWidth(1.0)
    c.line(LM + 20 * mm, y, PW - RM - 20 * mm, y)
    c.setLineWidth(0.5)
    c.line(LM + 20 * mm, y - 1.6, PW - RM - 20 * mm, y - 1.6)
    y -= 6.2 * mm
    c.setFont("Cardo-I", 10.5)
    c.setFillColor(MUTE)
    c.drawCentredString(PW / 2, y, SUB)
    y -= 8.5 * mm

    def render(scale, measure=False):
        yy = y
        st_lead = ParagraphStyle("lead", fontName="Crim-I", fontSize=11.6 * scale,
                                 leading=15.6 * scale, textColor=INK, alignment=1)
        st_b = ParagraphStyle("b", fontName="Crim", fontSize=10.5 * scale,
                              leading=14.2 * scale, textColor=BODY,
                              leftIndent=7 * mm, bulletIndent=2.2 * mm)
        st_close = ParagraphStyle("c", fontName="Crim-I", fontSize=10.6 * scale,
                                  leading=14.6 * scale, textColor=INK, alignment=1,
                                  leftIndent=10 * mm, rightIndent=10 * mm)
        for kind, *rest in CONTENT:
            if kind == "band":
                label, colour = rest
                yy -= 2.0 * mm
                if not measure:
                    yy = band(c, label, colour, yy)
                else:
                    yy -= 5.6 * mm + 2.4 * mm
                yy -= 0.8 * mm
                continue
            if kind == "rule":
                yy -= 3.5 * mm
                if not measure:
                    c.setStrokeColor(LINE)
                    c.setLineWidth(0.7)
                    c.line(LM + 30 * mm, yy, PW - RM - 30 * mm, yy)
                yy -= 6.5 * mm
                continue
            text = rest[0]
            if kind == "lead":
                p = Paragraph(text, st_lead)
                _, h = p.wrap(CW - 16 * mm, PH)
                if not measure:
                    p.drawOn(c, LM + 8 * mm, yy - h)
                yy -= h + 4.5 * mm
            elif kind == "close":
                p = Paragraph(text, st_close)
                _, h = p.wrap(CW, PH)
                if not measure:
                    p.drawOn(c, LM, yy - h)
                yy -= h + 3 * mm
            else:
                p = Paragraph(text, st_b, bulletText="\u2022")
                _, h = p.wrap(CW - 7 * mm, PH)
                if not measure:
                    p.drawOn(c, LM, yy - h)
                yy -= h + 2.1 * mm * scale
        return yy

    scale = 1.0
    while scale > 0.70 and render(scale, measure=True) < 19 * mm:
        scale -= 0.01
    render(scale)

    c.setFont("Cardo-I", 8.2)
    c.setFillColor(MUTE)
    c.drawCentredString(PW / 2, 13 * mm,
                        "Ask the Storyteller if anything here is unclear. "
                        "Better now than at 3 a.m. on day four.")
    c.showPage()
    c.save()
    print(OUT, f"(scale {scale:.2f})")


if __name__ == "__main__":
    main()
