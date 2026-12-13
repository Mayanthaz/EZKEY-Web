"""Generates docs/diagrams/ezkey-use-case.drawio (diagrams.net use case diagram)."""
import base64, os, urllib.parse, zlib
from xml.sax.saxutils import escape

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ezkey-use-case.drawio")

COLORS = {
    "blue": ("#dae8fc", "#6c8ebf"),
    "green": ("#d5e8d4", "#82b366"),
    "orange": ("#ffe6cc", "#d79b00"),
    "red": ("#f8cecc", "#b85450"),
    "purple": ("#e1d5e7", "#9673a6"),
}

# Each band: actor label, colour, list of (primary use case, [(relation, secondary, colour-or-None)])
BANDS = [
    ("Buyer", "blue", [
        ("Browse marketplace", [("include", "Search & filter listings", None),
                                ("include", "View listing details", None)]),
        ("Purchase game key", [("include", "Process payment via gateway", "purple"),
                               ("extend", "Add to cart", None)]),
        ("View my keys", [("include", "Reveal license key", None)]),
        ("View order history", [("include", "View order details", None),
                                ("extend", "Open dispute (if key faulty)", None)]),
        ("Message seller", [("include", "Chat in real time", None)]),
    ]),
    ("Seller", "green", [
        ("Verify identity (KYC)", [("include", "Scan ID & liveness via Didit", "purple")]),
        ("Manage listings", [("include", "Add / edit listing", None),
                             ("include", "Upload license keys", None)]),
        ("Manage orders", [("include", "Deliver key to buyer", None)]),
        ("Respond to dispute", [("include", "Submit evidence", None)]),
        ("Request payout", [("include", "View earnings balance", None)]),
        ("Message buyer", [("include", "Chat in real time", None)]),
    ]),
    ("Admin", "orange", [
        ("Review seller KYC", [("include", "Approve / reject verification", None)]),
        ("Moderate listings", [("include", "Suspend / remove listing", None)]),
        ("Manage buyers & sellers", [("include", "Suspend / ban user", None)]),
        ("Monitor orders", [("include", "View order details", None)]),
        ("Resolve dispute", [("include", "Issue refund or release funds", None)]),
        ("Handle reports", [("include", "View platform reports", None)]),
        ("Process withdrawals", [("include", "Approve / reject payout", None)]),
        ("Manage admins", [("include", "Add admin & assign role", None),
                           ("include", "Suspend / disable admin", None)]),
        ("Manage categories", [("include", "Add / edit category", None)]),
        ("View audit log", [("include", "Filter admin actions", None)]),
    ]),
]

W = 1100
ACTOR_X, LOGIN_X, PRIM_X, SEC_X = 50, 170, 370, 700
UC_W, UC_H, ROW = 200, 40, 56
cells, nid = [], [10]


def new_id():
    nid[0] += 1
    return f"c{nid[0]}"


def vertex(value, style, x, y, w, h):
    i = new_id()
    cells.append(f'<mxCell id="{i}" value="{escape(value, {chr(34): "&quot;"})}" style="{style}" vertex="1" parent="1">'
                 f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
    return i


def edge(src, dst, label, style_extra="", pos=None):
    i = new_id()
    style = ("endArrow=open;endSize=10;dashed=1;html=1;fontSize=10;fontStyle=2;"
             "edgeStyle=orthogonalEdgeStyle;rounded=1;labelBackgroundColor=#ffffff;" + style_extra)
    cells.append(f'<mxCell id="{i}" value="{escape(label)}" style="{style}" edge="1" parent="1" source="{src}" target="{dst}">'
                 + (f'<mxGeometry x="{pos}" relative="1" as="geometry"/></mxCell>' if pos is not None else '<mxGeometry relative="1" as="geometry"/></mxCell>'))
    return i


def uc_style(colour, bold=False):
    fill, stroke = COLORS[colour]
    return (f"ellipse;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};"
            f"fontSize=11;{'fontStyle=1;' if bold else ''}")


title_y = 20
vertex("EZKEY DIGITAL KEY MARKETPLACE", "text;html=1;align=center;fontSize=24;fontStyle=1;",
       0, title_y, W, 34)
vertex("(Login is a precondition for every actor)", "text;html=1;align=center;fontSize=15;",
       0, title_y + 34, W, 24)

y = 100
actor_ids = {}
for actor, colour, primaries in BANDS:
    rows = sum(max(1, len(secs)) for _, secs in primaries)
    band_h = rows * ROW + 40
    vertex("", "rounded=0;whiteSpace=wrap;html=1;fillColor=none;strokeColor=#B3B3B3;dashed=1;",
           20, y, W - 40, band_h)
    mid = y + band_h / 2
    a = vertex(actor, "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;"
                      "outlineConnect=0;fontSize=12;fontStyle=1;whiteSpace=wrap;",
               ACTOR_X, mid - 45, 34, 64)
    actor_ids[actor] = a
    login = vertex("Login", uc_style(colour, True), LOGIN_X, mid - 20, 110, UC_H)
    edge(a, login, "", "dashed=0;endArrow=none;edgeStyle=none;")

    row_y = y + 20
    for prim, secs in primaries:
        n = max(1, len(secs))
        block_mid = row_y + n * ROW / 2
        p = vertex(prim, uc_style(colour), PRIM_X, block_mid - UC_H / 2, UC_W, UC_H)
        edge(login, p, "«include»", "exitX=1;exitY=0.5;entryX=0;entryY=0.5;", pos=0.75)
        for k, (rel, sec, sec_col) in enumerate(secs):
            sy = row_y + k * ROW + (ROW - UC_H) / 2
            sx = SEC_X + (130 if sec_col else 0)
            s = vertex(sec, uc_style(sec_col or colour), sx, sy, UC_W + 20, UC_H)
            if rel == "include":
                edge(p, s, "«include»", "exitX=1;exitY=0.5;entryX=0;entryY=0.5;")
            else:  # extend: arrow from extending case to base case
                edge(s, p, "«extend»", "exitX=0;exitY=0.5;entryX=1;entryY=0.5;")
        row_y += n * ROW
    y += band_h + 20

vertex("Figure 1: Use case diagram of the EZKEY system",
       "text;html=1;align=center;fontSize=13;fontStyle=2;", 0, y, W, 24)

xml = ('<mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" page="1" pageWidth="1169" '
       f'pageHeight="{int(y + 60)}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
       + "".join(cells) + "</root></mxGraphModel>")
doc = f'<mxfile><diagram name="EZKEY use cases" id="ezkey-uc">{xml}</diagram></mxfile>'
with open(OUT, "w", encoding="utf-8") as f:
    f.write(doc)

c = zlib.compressobj(9, zlib.DEFLATED, -15)
raw = c.compress(urllib.parse.quote(doc, safe="").encode()) + c.flush()
print("https://app.diagrams.net/#R" + urllib.parse.quote(base64.b64encode(raw).decode(), safe=""))
