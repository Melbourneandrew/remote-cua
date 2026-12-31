"""Synthetic desktop with independently observable input effects."""
import tkinter as tk
from pathlib import Path
import json
root=tk.Tk()
root.attributes("-fullscreen",True)
root.configure(bg="#111111")
ink="#eeeeee"
def label(text,x,y,size=15,color=ink):
    widget=tk.Label(root,text=text,fg=color,bg="#111111",font=("Sans",size),anchor="w")
    widget.place(x=x,y=y)
    return widget
def button(text,x,y,w,fn):
    b=tk.Button(root,text=text,font=("Sans",15),bg="#292929",fg=ink,activebackground="#424242",activeforeground=ink,relief="flat",command=fn)
    b.place(x=x,y=y,width=w,height=52)
    return b
state={"range":"Last 7 days","region":"All regions","submitted":"","drag":0,"scroll":0,"double":0,"hover":False}
def save():
    Path("/tmp/rc-state").write_text(json.dumps(state))
label("ACME    /    Reports",64,40,13,"#aaaaaa")
label("Revenue",64,88,30)
label("Filter accounts",64,188,13,"#aaaaaa")
entry=tk.Entry(root,font=("Sans",17),bg="#222222",fg=ink,insertbackground=ink,insertofftime=0,relief="flat",highlightthickness=1,highlightbackground="#444444")
entry.place(x=64,y=228,width=460,height=52)
def submit(event):
    state["submitted"]=entry.get()
    result.config(text="Filter applied   ·   "+entry.get())
    save()
entry.bind("<Return>",submit)
entry.bind("<Control-a>",lambda e:(entry.select_range(0,"end"),"break")[1])
result=label("Press Enter to apply",64,292,12,"#aaaaaa")
panel=tk.Listbox(root,bg="#1c1c1c",fg=ink,font=("Sans",16),relief="flat",highlightthickness=0,activestyle="none")
panel.place(x=64,y=360,width=620,height=282)
for i in range(1,65):panel.insert("end",f"    Account {i:02}                                     ${18470-i*119:,}")
def scrolled(first,last):
    state["scroll"]=float(first)
    save()
panel.configure(yscrollcommand=scrolled)
def detail(event):
    state["double"]+=1
    result.config(text="Account details   ·   "+str(panel.nearest(event.y)+1))
    save()
panel.bind("<Double-Button-1>",detail)
def hover(on):
    state["hover"]=on
    save()
panel.bind("<Enter>",lambda e:hover(True))
panel.bind("<Leave>",lambda e:hover(False))
label("Drag the handle to set the goal",767,458,14,"#aaaaaa")
bar=tk.Canvas(root,bg="#111111",highlightthickness=0)
bar.place(x=768,y=510,width=440,height=90)
bar.create_line(32,44,400,44,width=6,fill="#555555")
handle=bar.create_oval(10,22,54,66,fill="white")
def drag(event):
    x=max(32,min(400,event.x))
    bar.coords(handle,x-22,22,x+22,66)
    state["drag"]=x-32
    save()
bar.tag_bind(handle,"<B1-Motion>",drag)
options=[]
def menu(which,items,x):
    for b in options:b.destroy()
    options.clear()
    def pick(item):
        state[which]=item
        selectors[which].config(text=item)
        menu(which,[],x)
        save()
    for i,item in enumerate(items):
        options.append(button(item,x,154+i*56,214,lambda v=item:pick(v)))
selectors={"range":button("Date filter",994,90,214,lambda:menu("range",["Last week","Last month","Last quarter"],994)),
           "region":button("Region",754,90,214,lambda:menu("region",["Europe","Americas","Asia Pacific"],754))}
save()
root.mainloop()
