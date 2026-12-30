interface Directory {
  ids: number[];
  canCreate: boolean;
}
export async function sidebar() {
  const add = document.querySelector<HTMLButtonElement>("#new")!;
  const toggle = document.querySelector<HTMLButtonElement>("#toggle")!;
  const list = document.getElementById("list")!;
  const error = document.getElementById("problem")!;
  const request = async (path: string) => {
    error.textContent = "";
    const response = await fetch(path, {
      method: "POST",
      headers: { "X-Desktop": "1" },
    });
    if (!response.ok) throw Error();
    const result: unknown = await response.json();
    return result;
  };
  function select(id: number) {
    sessionStorage.setItem("desktop", String(id));
    location.reload();
  }
  function collapse(value: boolean) {
    document.body.classList.toggle("collapsed", value);
    toggle.setAttribute("aria-expanded", String(!value));
    sessionStorage.setItem("collapsed", String(value));
  }
  collapse(sessionStorage.getItem("collapsed") === "true");
  toggle.onclick = () =>
    collapse(!document.body.classList.contains("collapsed"));
  const directory: Directory = await (await fetch("/desktops")).json();
  document.querySelector("aside")!.hidden = false;
  const saved = Number(sessionStorage.getItem("desktop"));
  const current = directory.ids.includes(saved) ? saved : 1;
  add.disabled = !directory.canCreate;
  add.title = directory.canCreate
    ? "Create an isolated desktop"
    : "No additional desktop slots available";
  add.onclick = async () => {
    add.disabled = true;
    add.querySelector("span")!.textContent = "Starting…";
    try {
      const id = await request("/desktops");
      if (typeof id !== "number") throw Error();
      select(id);
    } catch {
      error.textContent =
        "Couldn’t start a desktop. Check Docker and the local image.";
      add.disabled = false;
      add.querySelector("span")!.textContent = "New desktop";
    }
  };
  for (const id of directory.ids) {
    if (id !== 1 && list.children.length === 1) {
      const heading = document.createElement("h2");
      heading.textContent = "Desktops";
      list.append(heading);
    }
    const row = document.createElement("div");
    const item = document.createElement("button");
    item.textContent = id === 1 ? "Revenue report" : "Desktop " + id;
    if (id === current) item.setAttribute("aria-current", "page");
    item.onclick = () => {
      if (id !== current) select(id);
    };
    row.append(item);
    if (id !== 1 && id !== current) {
      const close = document.createElement("button");
      close.textContent = "×";
      close.setAttribute("aria-label", "Remove desktop " + id);
      close.onclick = async () => {
        if (!confirm("Remove Desktop " + id + " and discard its contents?"))
          return;
        close.disabled = true;
        try {
          await request("/desktops/" + id + "/close");
          row.remove();
          add.disabled = false;
          if (list.children.length === 2) list.querySelector("h2")?.remove();
        } catch {
          error.textContent =
            "Couldn’t remove this desktop. It may still be in use.";
          close.disabled = false;
        }
      };
      row.append(close);
    }
    list.append(row);
  }
  return current;
}
