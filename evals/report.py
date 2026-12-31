"""Interactive revenue report for the isolated screen-relay desktop."""

import json
import random
import tkinter as tk
from pathlib import Path

root = tk.Tk()
root.attributes("-fullscreen", True)
bg, ink, muted, rule, green = "#101112", "#f6f6f6", "#a2a5aa", "#2b2d30", "#66e1b4"
c = tk.Canvas(root, bg=bg, highlightthickness=0)
c.pack(fill="both", expand=True)
periods = ["Last week", "Last month", "Last quarter"]
dates = ["Dec 21 – 27, 2026", "Nov 1 – 30, 2026", "Jul 1 – Sep 30, 2026"]
regions = ["All regions", "Europe", "Americas", "Asia Pacific"]
names = [
    "Acme Studio",
    "Linear Labs",
    "Northstar",
    "Forma Design",
    "Sundial",
    "Helix Systems",
    "Atlas Works",
    "Meridian",
    "Rivet",
    "Cascade",
    "Beacon",
    "Juniper",
    "Fieldwork",
    "Ember",
    "Orchard",
    "Cobalt",
    "Parallax",
    "Signal",
    "Harbor",
    "Evergreen",
    "Arcade",
    "Foundry",
    "Canvas",
    "Opal",
    "Vantage",
    "Rampart",
    "Finch",
    "Ridge",
    "Pine",
    "Delta",
]
state = dict(
    range=periods[0],
    region=regions[0],
    submitted="",
    scroll=0,
    selected="",
)
menu = False
descending = True
search = tk.Entry(
    root,
    bg="#191b1d",
    fg=ink,
    insertbackground=ink,
    insertofftime=0,
    highlightthickness=0,
    relief="flat",
    font=("DejaVu Sans", -18),
)
targets = []


def save():
    Path("/tmp/rc-state").write_text(json.dumps(state))


def text(x, y, value, size=18, color=ink, bold=False, anchor="w"):
    c.create_text(
        x,
        y,
        text=value,
        fill=color,
        anchor=anchor,
        font=("DejaVu Sans", -size, "bold" if bold else "normal"),
    )


def box(x, y, w, h, color, radius=9):
    r = radius
    c.create_polygon(
        x + r,
        y,
        x + w - r,
        y,
        x + w,
        y,
        x + w,
        y + r,
        x + w,
        y + h - r,
        x + w,
        y + h,
        x + w - r,
        y + h,
        x + r,
        y + h,
        x,
        y + h,
        x,
        y + h - r,
        x,
        y + r,
        x,
        y,
        fill=color,
        smooth=True,
        splinesteps=12,
    )


def target(x, y, w, h, fn):
    targets.append((x, y, x + w, y + h, fn))


def select(key, value):
    global menu
    menu = False
    state[key] = value
    state.update(scroll=0, selected="")
    draw()


def toggle():
    global menu
    menu = not menu
    draw()


def sort():
    global descending
    descending = not descending
    draw()


def search_key(value):
    return "".join(char for char in value.casefold() if char.isalnum()) or value.casefold()


def rows():
    p = periods.index(state["range"])
    rng = random.Random(p + 36)
    data = [
        (
            name,
            regions[i % 3 + 1],
            rng.randint(700, 8400) * [1, 4, 12][p],
            rng.randint(-95, 270) / 10,
        )
        for i, name in enumerate(names)
    ]
    return sorted(
        (
            r
            for r in data
            if state["region"] in (regions[0], r[1])
            and search_key(state["submitted"]) in search_key(r[0])
        ),
        key=lambda r: r[2],
        reverse=descending,
    )


def draw():
    c.delete("all")
    targets.clear()
    p = periods.index(state["range"])
    data = rows()
    state["matches"] = [row[0] for row in data]
    total = sum(row[2] for row in data)
    text(48, 46, "Revenue", 31, bold=True)
    text(227, 48, dates[p], 17, muted)
    box(569, 22, 209, 48, rule)
    box(570, 23, 207, 46, "#191b1d")
    text(588, 46, state["region"], 18)
    c.create_line(743, 43, 749, 49, 755, 43, fill=muted, width=2)
    target(569, 22, 209, 48, toggle)
    box(798, 22, 434, 48, "#1c1e20")
    for i, period in enumerate(periods):
        x = 801 + i * 143
        if p == i:
            box(x, 25, 142, 42, "#383b3f")
        text(x + 71, 46, period, 18, ink if p == i else muted, anchor="center")
        target(x, 23, 143, 46, lambda v=period: select("range", v))
    c.create_line(48, 92, 1232, 92, fill=rule)
    text(48, 127, "Total revenue", 18, muted)
    text(48, 173, f"${total:,}", 39, bold=True)
    prior = sum(row[2] / (1 + row[3] / 100) for row in data)
    growth = 100 * (total / prior - 1) if prior else 0
    text(48, 219, f"{growth:+.1f}%", 19, green if growth >= 0 else "#ff9898")
    text(138, 219, "vs. prior period", 17, muted)
    text(48, 280, "Paying accounts", 18, muted)
    text(48, 322, str(len(data)), 30, bold=True)
    rng = random.Random(total)
    days = [7, 30, 92][p]
    points = [0.48 + 0.35 * i / days + rng.uniform(-0.17, 0.17) for i in range(days)]
    peak = max(1, round(total / sum(points)))
    for i in range(4):
        y = 125 + i * 64
        text(
            424,
            y,
            f"${round(peak * (3 - i) / 3):,}",
            15,
            muted,
            anchor="e",
        )
        c.create_line(444, y, 1230, y, fill=rule)
    coords = [
        (445 + i * 783 / (days - 1), 317 - 190 * v if total else 317)
        for i, v in enumerate(points)
    ]
    for (x, y), (xx, yy) in zip(coords, coords[1:]):
        c.create_polygon(x, y, xx, yy, xx, 317, x, 317, fill="#15322c")
    c.create_line(*coords, fill=green, width=3, joinstyle="round")
    x, y = coords[-1]
    c.create_oval(x - 5, y - 5, x + 5, y + 5, fill=green, outline=bg, width=2)
    ticks = [
        ["Dec 21", "Dec 22", "Dec 23", "Dec 24", "Dec 25", "Dec 26", "Dec 27"],
        ["Nov 1", "Nov 6", "Nov 11", "Nov 16", "Nov 21", "Nov 26", "Nov 30"],
        ["Jul 1", "Jul 16", "Jul 31", "Aug 15", "Aug 30", "Sep 14", "Sep 30"],
    ][p]
    for i, label in enumerate(ticks):
        text(461 + i * 124, 345, label, 15, muted, anchor="center")
    c.create_line(48, 379, 1232, 379, fill=rule)
    text(48, 424, "Accounts", 23, bold=True)
    text(202, 425, state["selected"] or f"{len(data)} results", 17, muted)
    box(896, 395, 336, 58, rule)
    box(897, 396, 334, 56, "#191b1d")
    c.create_oval(913, 416, 926, 429, outline=muted, width=2)
    c.create_line(925, 428, 931, 434, fill=muted, width=2)
    search.place(x=944, y=410, width=271, height=28)
    if not search.get() and root.focus_get() != search:
        search.place_forget()
        text(945, 424, "Search accounts", 17, muted)
    target(896, 395, 336, 58, focus)
    box(48, 465, 1184, 42, "#1b1d1f", 6)
    for x, title, anchor in [
        (65, "Account", "w"),
        (465, "Region", "w"),
        (923, "Revenue  ↓" if descending else "Revenue  ↑", "e"),
        (1214, "Change", "e"),
    ]:
        text(x, 486, title, 16, muted, anchor=anchor)
    target(750, 465, 200, 42, sort)
    offset = state["scroll"]
    for i, (name, region, amount, change) in enumerate(data[offset : offset + 4]):
        y = 533 + i * 51
        if state["selected"] == name:
            box(48, y - 24, 1184, 48, "#20332e")
        text(65, y, name, 18)
        text(465, y, region, 18, muted)
        text(923, y, f"${amount:,}", 18, anchor="e")
        text(
            1214,
            y,
            f"{change:+.1f}%",
            18,
            green if change >= 0 else "#ff9898",
            anchor="e",
        )
        c.create_line(48, y + 25, 1232, y + 25, fill=rule)
        target(48, y - 24, 1184, 48, lambda n=name: choose(n))
    if not data:
        text(
            65,
            548,
            "No matching accounts. Clear the search or change region.",
            18,
            muted,
        )
    if menu:
        box(569, 77, 209, 199, "#434649")
        box(570, 78, 207, 197, "#212326")
        for i, region in enumerate(regions):
            y = 104 + i * 48
            text(587, y, region, 18, green if state["region"] == region else ink)
            target(570, y - 23, 207, 47, lambda v=region: select("region", v))
    save()


def focus():
    search.place(x=944, y=410, width=271, height=28)
    search.focus_set()


def choose(name):
    state["selected"] = name
    draw()


def click(e):
    c.focus_set()
    for x, y, right, bottom, fn in reversed(targets):
        if x <= e.x < right and y <= e.y < bottom:
            fn()
            return
    if menu:
        toggle()
    else:
        draw()


def scroll(e):
    if e.y < 465:
        return
    state["scroll"] = max(
        0, min(len(rows()) - 4, state["scroll"] + (3 if e.num == 5 else -3))
    )
    draw()


def submit(e):
    select("submitted", search.get().strip())


def all_text(e):
    search.select_range(0, "end")
    return "break"


search.bind("<Control-a>", all_text)
search.bind("<Return>", submit)
c.bind("<Button-1>", click)
c.bind("<Button-4>", scroll)
c.bind("<Button-5>", scroll)
root.bind("<Escape>", lambda e: toggle() if menu else c.focus_set())
draw()
root.mainloop()
