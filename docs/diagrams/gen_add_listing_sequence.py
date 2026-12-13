"""Generates docs/diagrams/ezkey-add-listing-sequence.drawio (UML sequence diagram).

Flow traced from components/seller/ListingForm.tsx, next.config rewrite /api/seller/** to the
Spring Boot backend, SellerAuthInterceptor/SellerAuthService, SellerUploadController and
SellerListingController/SellerListingService.create.
Prints the mxGraphModel XML on stdout.
"""
import os
from xml.sax.saxutils import escape

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ezkey-add-listing-sequence.drawio")

BLUE = ("#dae8fc", "#6c8ebf")
GREEN = ("#d5e8d4", "#82b366")
PURPLE = ("#e1d5e7", "#9673a6")
ORANGE = ("#ffe6cc", "#d79b00")

PARTS = [
    ("seller", "Seller", None),
    ("ui", "Listing Form\n(ListingForm)", BLUE),
    ("api", "Spring Boot API\n(SellerListingController)", GREEN),
    ("svc", "Listing Service\n(SellerListingService)", GREEN),
    ("auth", "Supabase Auth", PURPLE),
    ("db", "Supabase DB", ORANGE),
]
# (from, to, text, kind) kind: call | reply | self ; fragments: ("FRAG", op, guard) / ("ELSE", guard) / ("END",)
STEPS = [
    ("seller", "ui", "Open Add Listing page", "call"),
    ("ui", "seller", "Display listing form", "reply"),
    ("FRAG", "opt", "[seller adds images]"),
    ("seller", "ui", "Select images", "call"),
    ("ui", "api", "POST /api/seller/upload (image file)", "call"),
    ("api", "api", "Save file to /uploads/listings", "self"),
    ("api", "ui", "Image URL", "reply"),
    ("END",),
    ("seller", "ui", "Fill details & keys, click Save", "call"),
    ("ui", "ui", "createListingSchema.safeParse(payload)", "self"),
    ("FRAG", "alt", "[validation fails]"),
    ("ui", "seller", "Show validation error (toast)", "reply"),
    ("ELSE", "[payload valid]"),
    ("ui", "api", "POST /api/seller/listings (JSON payload)", "call"),
    ("api", "auth", "Verify access token (getUser)", "call"),
    ("auth", "api", "Seller user id", "reply"),
    ("api", "db", "Read profiles.role + seller_verifications", "call"),
    ("db", "api", "Approved seller", "reply"),
    ("api", "svc", "create(sellerId, request)", "call"),
    ("svc", "db", "SELECT active category by slug", "call"),
    ("db", "svc", "Category", "reply"),
    ("svc", "db", "INSERT listings (status = active, stock)", "call"),
    ("db", "svc", "New listing id", "reply"),
    ("svc", "svc", "Encrypt game keys (if any)", "self"),
    ("svc", "db", "INSERT listing_keys (encrypted)", "call"),
    ("svc", "api", "Created listing", "reply"),
    ("api", "api", "Audit log: listing.create", "self"),
    ("api", "ui", "201 Created { listing }", "reply"),
    ("ui", "seller", "Success message, show My Listings", "reply"),
    ("END",),
]
# Activation bars: (participant, first message no., last message no.)
BARS = [("ui", 1, 25), ("api", 4, 6), ("api", 10, 24), ("svc", 15, 22), ("auth", 11, 12),
        ("db", 13, 14), ("db", 16, 17), ("db", 18, 19), ("db", 21, 21)]

GAP, LW, TOP, HEAD, ROW = 200, 170, 90, 50, 40
W = 40 + len(PARTS) * GAP
X = {k: 40 + i * GAP + LW / 2 for i, (k, _, _) in enumerate(PARTS)}
cells, n = [], [100]


def nid():
    n[0] += 1
    return f"a{n[0]}"


def attr(v):
    return escape(v, {'"': "&quot;", "\n": "&#xa;"})


def vertex(value, style, x, y, w, h):
    i = nid()
    cells.append(f'<mxCell id="{i}" value="{attr(value)}" style="{style}" vertex="1" parent="1">'
                 f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')


def line(value, style, pts):
    i = nid()
    (sx, sy), (tx, ty), mid = pts[0], pts[-1], pts[1:-1]
    way = "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in mid)
    cells.append(f'<mxCell id="{i}" value="{attr(value)}" style="{style}" edge="1" parent="1">'
                 f'<mxGeometry relative="1" as="geometry"><mxPoint x="{sx}" y="{sy}" as="sourcePoint"/>'
                 f'<mxPoint x="{tx}" y="{ty}" as="targetPoint"/>'
                 + (f'<Array as="points">{way}</Array>' if way else "") + '</mxGeometry></mxCell>')


y, msgs, frags, cur = TOP + HEAD + 40, [], [], None
for s in STEPS:
    if s[0] == "FRAG":
        cur = {"op": s[1], "top": y - 8, "guards": [(y - 8, s[2])], "seps": []}; y += 26
    elif s[0] == "ELSE":
        cur["seps"].append(y - 6); cur["guards"].append((y - 6, s[1])); y += 26
    elif s[0] == "END":
        cur["bot"] = y - 10; frags.append(cur); cur = None; y += 14
    else:
        msgs.append((s, y)); y += ROW + (14 if s[3] == "self" else 0)
bottom = y + 20

vertex("EZKEY – ADD LISTING SEQUENCE DIAGRAM", "text;html=1;align=center;fontSize=22;fontStyle=1;", 0, 20, W, 32)
vertex("(seller creates a new marketplace listing)", "text;html=1;align=center;fontSize=14;", 0, 52, W, 22)

for key, label, col in PARTS:
    cx = X[key]
    if col is None:
        vertex(label, "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;fontStyle=1;",
               cx - 15, TOP - 20, 30, 50)
    else:
        vertex(label, f"rounded=0;whiteSpace=wrap;html=1;fillColor={col[0]};strokeColor={col[1]};fontStyle=1;",
               cx - LW / 2, TOP, LW, HEAD)
    line("", "endArrow=none;dashed=1;html=1;strokeColor=#808080;", [(cx, TOP + HEAD + 18), (cx, bottom)])

for key, a, b in BARS:
    y0 = msgs[a - 1][1] - 8
    y1 = msgs[b - 1][1] + (28 if msgs[b - 1][0][3] == "self" else 10)
    vertex("", "rounded=0;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#000000;", X[key] - 6, y0, 12, y1 - y0)

CALL = "html=1;endArrow=block;endFill=1;fontSize=11;verticalAlign=bottom;labelBackgroundColor=#ffffff;"
REPLY = "html=1;endArrow=open;dashed=1;fontSize=11;verticalAlign=bottom;labelBackgroundColor=#ffffff;"
for no, ((src, dst, text, kind), ry) in enumerate(msgs, 1):
    label = f"{no}. {text}"
    if kind == "self":
        x0 = X[src] + 6
        line(label, CALL + "align=left;spacingLeft=6;verticalAlign=middle;",
             [(x0, ry), (x0 + 40, ry), (x0 + 40, ry + 18), (x0, ry + 18)])
        continue
    d = 1 if X[dst] > X[src] else -1
    line(label, CALL if kind == "call" else REPLY, [(X[src] + 6 * d, ry), (X[dst] - 6 * d, ry)])

fx, fw = 50, W - 70
for f in frags:
    vertex(f["op"], "shape=umlFrame;whiteSpace=wrap;html=1;width=40;height=22;fillColor=none;fontStyle=1;",
           fx, f["top"], fw, f["bot"] - f["top"])
    for k, (gy, guard) in enumerate(f["guards"]):
        vertex(guard, "text;html=1;fontSize=11;fontStyle=2;align=left;", fx + (46 if k == 0 else 6), gy + (0 if k == 0 else 2), 200, 22)
    for sy in f["seps"]:
        line("", "endArrow=none;dashed=1;html=1;", [(fx, sy), (fx + fw, sy)])

vertex("Figure 3: Add listing sequence diagram of the EZKEY system",
       "text;html=1;align=center;fontSize=13;fontStyle=2;", 0, bottom + 15, W, 24)

xml = (f'<mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" page="1" pageWidth="{W + 60}" '
       f'pageHeight="{int(bottom + 80)}" background="#ffffff" math="0" shadow="0"><root><mxCell id="0"/>'
       '<mxCell id="1" parent="0"/>' + "".join(cells) + "</root></mxGraphModel>")
with open(OUT, "w", encoding="utf-8") as fh:
    fh.write(f'<mxfile><diagram name="Add listing sequence" id="ezkey-add-listing">{xml}</diagram></mxfile>')
print(xml)
