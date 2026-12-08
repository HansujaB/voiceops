"""Render immutable report snapshots and deliver only a reviewed envelope."""

import base64, io, os
from email.message import EmailMessage
from xml.sax.saxutils import escape
import httpx
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    Flowable,
    PageBreak,
)

ink = "#202722"
orange = "#d64b19"
slate = "#40586a"


class Comparison(Flowable):
    def __init__(self, data):
        super().__init__()
        self.width, self.height = 490, 150
        self.data = data

    def draw(self):
        c = self.canv
        maximum = max(
            1,
            *(
                self.data[p][k]
                for p in ("current", "previous")
                for k in ("revenue", "expenses", "profit")
            ),
        )
        for i, key in enumerate(("revenue", "expenses", "profit")):
            y = 126 - i * 47
            c.setFillColor(HexColor(ink))
            c.setFont("Helvetica-Bold", 11)
            c.drawString(0, y, key.title())
            for j, p in enumerate(("current", "previous")):
                value = self.data[p][key]
                c.setFillColor(HexColor(orange if j == 0 else slate))
                c.rect(
                    86, y - j * 15, 280 * max(0, value) / maximum, 9, fill=1, stroke=0
                )
                c.setFont("Helvetica", 10)
                c.drawRightString(488, y - j * 15, f"${value / 100:,.2f}")


def pdf(turn):
    output = io.BytesIO()
    doc = SimpleDocTemplate(
        output,
        pagesize=A4,
        leftMargin=48,
        rightMargin=48,
        topMargin=75,
        bottomMargin=60,
        title="VoiceOps | Financial review",
        author="VoiceOps",
        invariant=1,
    )

    def frame(c, doc):
        c.setFillColor(HexColor(orange))
        c.setFont("Helvetica-Bold", 15)
        c.drawString(48, 800, "VoiceOps")
        c.setFillColor(HexColor(slate))
        c.setFont("Helvetica", 9)
        c.drawRightString(547, 800, "FINANCIAL REVIEW   /   USD")
        c.line(48, 786, 547, 786)
        c.drawString(48, 32, "Synthetic ledger   /   Amounts in US dollars")
        c.drawRightString(547, 32, str(doc.page))

    def para(text, size=11, bold=False, color=ink):
        return Paragraph(
            escape(text),
            ParagraphStyle(
                "body",
                fontName="Helvetica-Bold" if bold else "Helvetica",
                fontSize=size,
                leading=size * 1.38,
                textColor=HexColor(color),
                spaceAfter=9,
            ),
        )

    d = turn["data"]
    story = [
        para("Financial review", 25, True),
        para(turn["period"], 13, True, slate),
        Spacer(1, 12),
        para("Current period  /  orange      Previous period  /  blue", 10),
        Comparison(d),
        Spacer(1, 14),
        para("Findings", 16, True),
    ]
    story.extend(para(line) for line in turn["answer"].splitlines() if line)
    story.extend(
        [
            PageBreak(),
            para("Ledger evidence", 23, True),
            para(turn["period"], 12, True, slate),
        ]
    )
    rows = [["Category", "Previous", "Current", "Change"]]
    for row in d["breakdown"]:
        a, b = row["previous"], row["current"]
        rows.append([row["name"], *[f"${v / 100:,.2f}" for v in (a, b, b - a)]])
    table = Table(rows, colWidths=[130, 120, 120, 120], repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), HexColor(ink)),
                ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#ffffff")),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                (
                    "ROWBACKGROUNDS",
                    (0, 1),
                    (-1, -1),
                    [HexColor("#f3f5f2"), HexColor("#ffffff")],
                ),
                ("TOPPADDING", (0, 0), (-1, -1), 9),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
            ]
        )
    )
    story.extend(
        [
            table,
            Spacer(1, 24),
            para(
                "Enterprise, Growth and Starter are sales categories. The remaining categories are expenses. Profit equals revenue less recorded expenses."
            ),
            para(
                "The comparison uses the immediately preceding period of equal length. Invoice counts and category movements do not establish why customers changed their spending."
            ),
        ]
    )
    doc.build(story, onFirstPage=frame, onLaterPages=frame)
    return output.getvalue()


def configured(org):
    return os.getenv("GMAIL_WORKSPACE_ID") == org and all(
        os.getenv(k)
        for k in ("GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN")
    )


def deliver(envelope, attachment):
    message = EmailMessage()
    message["To"] = envelope["recipient"]
    message["Subject"] = envelope["subject"]
    message.set_content(envelope["body"])
    message.add_attachment(
        attachment,
        maintype="application",
        subtype="pdf",
        filename="VoiceOps-report.pdf",
    )
    token = httpx.post(
        "https://oauth2.googleapis.com/token",
        data=dict(
            client_id=os.environ["GMAIL_CLIENT_ID"],
            client_secret=os.environ["GMAIL_CLIENT_SECRET"],
            refresh_token=os.environ["GMAIL_REFRESH_TOKEN"],
            grant_type="refresh_token",
        ),
        timeout=15,
    )
    token.raise_for_status()
    result = httpx.post(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        headers={"Authorization": "Bearer " + token.json()["access_token"]},
        json={"raw": base64.urlsafe_b64encode(message.as_bytes()).decode()},
        timeout=20,
    )
    result.raise_for_status()
    return result.json()["id"]
