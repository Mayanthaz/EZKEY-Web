"""Generates docs/diagrams/ezkey-buyer-login-sequence.drawio (UML sequence diagram).

Flow traced from components/login-form.tsx, proxy.ts + lib/supabase/proxy.ts and
app/dashboard/page.tsx.
"""
import os
from xml.sax.saxutils import escape

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ezkey-buyer-login-sequence.drawio")

BLUE = ("#dae8fc", "#6c8ebf")
GREEN = ("#d5e8d4", "#82b366")
PURPLE = ("#e1d5e7", "#9673a6")
ORANGE = ("#ffe6cc", "#d79b00")

# key, label, colour (None = UML actor)
PARTS = [
    ("buyer", "Buyer", None),
    ("ui", "Login Page\n(LoginForm)", BLUE),
    ("auth", "Supabase Auth", PURPLE),
    ("proxy", "Next.js Proxy\n(auth guard)", GREEN),
    ("dash", "Dashboard\n(/dashboard)", GREEN),
    ("db", "Supabase DB\n(profiles)", ORANGE),
]
# (from, to, text, kind)  kind: call | reply | self
STEPS = [
    ("buyer", "ui", "1. Open /auth/login", "call"),
    ("ui", "buyer", "2. Display login form", "reply"),
    ("buyer", "ui", "3. Enter email & password, click \"Log In\"", "call"),
    ("ui", "ui", "4. Validate fields, trim email", "self"),
    ("ui", "auth", "5. signInWithPassword(email, password)", "call"),
    ("ALT", "[invalid credentials]"),
    ("auth", "ui", "6. AuthError: Invalid login credentials", "reply"),
    ("ui", "buyer", "7. Show error message", "reply"),
    ("ELSE", "[valid credentials]"),
    ("auth", "ui", "8. Session (access JWT + refresh token)", "reply"),
    ("ui", "ui", "9. Store session in cookies", "self"),
    ("ui", "proxy", "10. GET /dashboard", "call"),
    ("proxy", "auth", "11. getClaims() - verify JWT", "call"),
    ("auth", "proxy", "12. Claims (user id)", "reply"),
    ("proxy", "dash", "13. Forward request + refreshed cookies", "call"),
    ("dash", "db", "14. SELECT role FROM profiles WHERE id = user", "call"),
    ("db", "dash", "15. role = \"buyer\"", "reply"),
    ("dash", "buyer", "16. Redirect to /dashboard/buyer (buyer dashboard)", "reply"),
    ("END",),
]

GAP, LW, TOP, HEAD, ROW = 200, 160, 90, 50, 42
X = {k: 40 + i * GAP + LW / 2 for i, (k, _, _) in enumerate(PARTS)}
cells, n = [], [100]


def nid():
    n[0] += 1
    return f"s{n[0]}"


def attr(v):
    return escape(v, {'"': "&quot;", "\n": "&#xa;"})


def vertex(value, style, x, y, w, h):
    i = nid()
    cells.append(f'<mxCell id="{i}" value="{attr(value)}" style="{style}" vertex="1" parent="1">'
                 f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
    return i


def line(value, style, pts):
    i = nid()
    (sx, sy), (tx, ty), mid = pts[0], pts[-1], pts[1:-1]
    way = "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in mid)
    cells.append(f'<mxCell id="{i}" value="{attr(value)}" style="{style}" edge="1" parent="1">'
                 f'<mxGeometry relative="1" as="geometry"><mxPoint x="{sx}" y="{sy}" as="sourcePoint"/>'
                 f'<mxPoint x="{tx}" y="{ty}" as="targetPoint"/>'
                 + (f'<Array as="points">{way}</Array>' if way else "") + '</mxGeometry></mxCell>')


# Row y positions
y, rows, alt = TOP + HEAD + 40, [], {}
for s in STEPS:
    if s[0] == "ALT":
        alt["top"] = y - 8; alt["g1"] = s[1]; y += 26
    elif s[0] == "ELSE":
        alt["mid"] = y - 6; alt["g2"] = s[1]; y += 26
    elif s[0] == "END":
        alt["bot"] = y - 10; y += 10
    else:
        rows.append((s, y)); y += ROW + (14 if s[3] == "self" else 0)
bottom = y + 20

vertex("EZKEY – BUYER LOGIN SEQUENCE DIAGRAM", "text;html=1;align=center;fontSize=22;fontStyle=1;",
       0, 20, 40 + len(PARTS) * GAP, 32)
vertex("(email & password sign-in)", "text;html=1;align=center;fontSize=14;", 0, 52, 40 + len(PARTS) * GAP, 22)

for key, label, col in PARTS:
    cx = X[key]
    if col is None:
        vertex(label, "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;fontStyle=1;",
               cx - 15, TOP - 20, 30, 50)
        head_bottom = TOP + HEAD
    else:
        vertex(label, f"rounded=0;whiteSpace=wrap;html=1;fillColor={col[0]};strokeColor={col[1]};fontStyle=1;",
               cx - LW / 2, TOP, LW, HEAD)
        head_bottom = TOP + HEAD
    line("", "endArrow=none;dashed=1;html=1;strokeColor=#808080;", [(cx, head_bottom + 18), (cx, bottom)])

# Activation bars: spans of rows each participant is busy
def span(key, first, last):
    y0, y1 = rows[first][1] - 8, rows[last][1] + 10
    vertex("", "rounded=0;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#000000;",
           X[key] - 6, y0, 12, y1 - y0)

span("ui", 0, 9)       # steps 1-10
span("auth", 4, 7)     # steps 5-8
span("auth", 10, 11)   # steps 11-12
span("proxy", 9, 12)   # steps 10-13
span("dash", 12, 15)   # steps 13-16
span("db", 13, 14)     # steps 14-15

CALL = "html=1;endArrow=block;endFill=1;fontSize=11;verticalAlign=bottom;labelBackgroundColor=#ffffff;"
REPLY = "html=1;endArrow=open;dashed=1;fontSize=11;verticalAlign=bottom;labelBackgroundColor=#ffffff;"
for (src, dst, text, kind), ry in rows:
    if kind == "self":
        x0 = X[src] + 6
        line(text, CALL + "align=left;spacingLeft=6;verticalAlign=middle;",
             [(x0, ry), (x0 + 40, ry), (x0 + 40, ry + 18), (x0, ry + 18)])
        continue
    dirn = 1 if X[dst] > X[src] else -1
    line(text, CALL if kind == "call" else REPLY,
         [(X[src] + 6 * dirn, ry), (X[dst] - 6 * dirn, ry)])

# alt combined fragment
fx, fw = X["buyer"] - 40, X["db"] + 70 - (X["buyer"] - 40)
vertex("alt", "shape=umlFrame;whiteSpace=wrap;html=1;width=40;height=22;fillColor=none;fontStyle=1;",
       fx, alt["top"], fw, alt["bot"] - alt["top"])
vertex(alt["g1"], "text;html=1;fontSize=11;fontStyle=2;align=left;", fx + 46, alt["top"], 160, 22)
line("", "endArrow=none;dashed=1;html=1;", [(fx, alt["mid"]), (fx + fw, alt["mid"])])
vertex(alt["g2"], "text;html=1;fontSize=11;fontStyle=2;align=left;", fx + 6, alt["mid"] + 2, 160, 22)

vertex("Figure 2: Buyer login sequence diagram of the EZKEY system",
       "text;html=1;align=center;fontSize=13;fontStyle=2;", 0, bottom + 15, 40 + len(PARTS) * GAP, 24)

xml = ('<mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" page="1" pageWidth="1300" '
       f'pageHeight="{int(bottom + 80)}" background="#ffffff" math="0" shadow="0"><root><mxCell id="0"/>'
       '<mxCell id="1" parent="0"/>' + "".join(cells) + "</root></mxGraphModel>")
with open(OUT, "w", encoding="utf-8") as f:
    f.write(f'<mxfile><diagram name="Buyer login sequence" id="ezkey-buyer-login">{xml}</diagram></mxfile>')
print(xml)
