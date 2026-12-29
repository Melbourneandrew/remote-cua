"""Disposable test surface. The model receives only pixels and speech."""
import tkinter as tk
from pathlib import Path

root = tk.Tk()
root.attributes("-fullscreen", True)
root.configure(bg="#151515")
state = Path("/tmp/report-step")
pages = [
    ["Region", "Date filter", "Product"],
    ["Last week", "Last quarter", "Last month"],
    ["Europe", "Americas", "Asia Pacific"],
    ["By product", "By revenue", "By name"],
    ["Done"],
]
choices = [1, 2, 0, 1]
label = tk.Label(root, fg="white", bg="#151515", font=("Sans", 32))
label.pack(pady=110)
row = tk.Frame(root, bg="#151515")
row.pack()
def show(i):
    for b in row.winfo_children():
        b.destroy()
    state.write_text(str(i))
    label.config(text=["Revenue", "Date range", "Filter by region", "Sort transactions", "Europe · Last month · By revenue"][i])
    def choose(j):
        if i < len(choices):
            show(i + 1 if choices[i] == j else 0)
    for j, text in enumerate(pages[i]):
        tk.Button(row, text=text, font=("Sans", 22), bg="#303030", fg="white",
                  width=14, height=3, command=lambda j=j: choose(j)).pack(side="left", padx=22)
show(0)
root.mainloop()
