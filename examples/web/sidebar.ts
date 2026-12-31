interface Viewer {
  readonly closed: boolean;
  close(): Promise<void>;
}

// Release the microphone and input immediately. Only wait for the WebSocket
// close handshake if reconnecting to (or deleting) that same desktop.
export function desktopSwitcher(open: (id: number) => Viewer) {
  let current: number | undefined;
  let viewer: Viewer | undefined;
  const closing = new Map<number, Promise<void>>();
  function close(id = current) {
    if (id === undefined) return;
    if (id === current) {
      if (viewer) {
        const finished = viewer.close().finally(() => closing.delete(id));
        closing.set(id, finished);
      }
      current = viewer = undefined;
    }
    return closing.get(id);
  }
  async function select(id: number) {
    if (current === id && !viewer?.closed) return;
    void close();
    current = id;
    if (closing.has(id)) await closing.get(id);
    if (current === id && !viewer) viewer = open(id);
  }
  return { close, select };
}

export async function sidebar(
  desktops: ReturnType<typeof desktopSwitcher>,
  fetchDirectory: () => Promise<{ ids: number[]; canCreate: boolean }>,
) {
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
    current = id;
    for (const [key, row] of rows) {
      const button = row.querySelector("button:first-child");
      if (key === id) button?.setAttribute("aria-current", "page");
      else button?.removeAttribute("aria-current");
    }
    void desktops.select(id);
  }
  function collapse(value: boolean) {
    document.body.classList.toggle("collapsed", value);
    toggle.setAttribute("aria-expanded", String(!value));
    sessionStorage.setItem("collapsed", String(value));
  }
  collapse(sessionStorage.getItem("collapsed") === "true");
  toggle.onclick = () =>
    collapse(!document.body.classList.contains("collapsed"));
  const directory = await fetchDirectory();
  document.querySelector("aside")!.hidden = false;
  const saved = Number(sessionStorage.getItem("desktop"));
  let current = directory.ids.includes(saved) ? saved : directory.ids[0]!;
  let updating = false;
  function allowCreation(canCreate: boolean) {
    add.disabled = !canCreate;
    add.title = canCreate
      ? "Create an isolated desktop"
      : "No additional desktop slots available";
  }
  allowCreation(directory.canCreate);
  add.onclick = async () => {
    updating = true;
    add.disabled = true;
    add.querySelector("span")!.textContent = "Starting…";
    try {
      const id = await request("/desktops");
      if (typeof id !== "number") throw Error();
      createRow(id);
      render();
      select(id);
      allowCreation((await fetchDirectory()).canCreate);
    } catch {
      error.textContent = "Couldn’t start a desktop. Check the desktop host.";
      add.disabled = false;
    } finally {
      updating = false;
      add.querySelector("span")!.textContent = "New desktop";
    }
  };
  const menu = document.getElementById("desktop-menu")!;
  const [pin, rename, remove] =
    menu.querySelectorAll<HTMLButtonElement>("button");
  if (!pin || !rename || !remove) throw Error("Missing desktop actions");
  const pins = new Set(
    directory.ids.filter(
      (id) =>
        (sessionStorage.getItem("pinned-" + id) ?? String(id === 1)) === "true",
    ),
  );
  const rows = new Map<number, HTMLElement>();
  function render() {
    list.replaceChildren();
    for (const pinned of [true, false]) {
      const group = [...rows].filter(([id]) => pins.has(id) === pinned);
      if (!group.length) continue;
      const heading = document.createElement("h2");
      heading.textContent = pinned ? "Pinned" : "Desktops";
      list.append(heading, ...group.map(([, row]) => row));
    }
    for (const button of list.querySelectorAll<HTMLButtonElement>(".remove"))
      button.hidden = rows.size === 1;
  }
  menu.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      menu.hidePopover();
      return;
    }
    if (event.key === "Tab") {
      menu.hidePopover();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = Array.from(
      menu.querySelectorAll<HTMLButtonElement>("button:enabled"),
    );
    const index = buttons.findIndex((b) => b === document.activeElement);
    buttons[
      (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
        buttons.length
    ]?.focus();
  };
  menu.onpointermove = (event) => {
    if (event.target instanceof Element)
      event.target.closest("button")?.focus({ preventScroll: true });
  };
  const createRow = (id: number) => {
    const row = document.createElement("div");
    const item = document.createElement("button");
    const key = "desktop-name-" + id;
    const label = document.createElement("span");
    label.textContent = sessionStorage.getItem(key) || "Desktop " + id;
    item.append(label);
    item.onclick = () => select(id);
    row.append(item);
    const action = (name: string, path: string) => {
      const button = document.createElement("button");
      button.className = "row-action";
      button.setAttribute("aria-label", name + " desktop " + id);
      button.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="' +
        path +
        '"/></svg>';
      row.append(button);
      return button;
    };
    const edit = action(
      "Rename",
      "M3 17l1-4L14 3a2.1 2.1 0 0 1 3 3L7 16z M12 5l3 3",
    );
    edit.onclick = () => {
      const field = document.createElement("input");
      field.setAttribute("aria-label", "Desktop name");
      field.value = label.textContent!;
      row.replaceChild(field, item);
      const finish = (save: boolean) => {
        field.onblur = null;
        if (save && field.value.trim()) {
          label.textContent = field.value.trim();
          sessionStorage.setItem(key, label.textContent);
        }
        row.replaceChild(item, field);
      };
      field.onblur = () => finish(true);
      field.onkeydown = (event) => {
        if (event.isComposing || !["Enter", "Escape"].includes(event.key))
          return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter");
        item.focus();
      };
      field.select();
    };

    const close = action("Remove", "M5 5l10 10M15 5L5 15");
    close.classList.add("remove");
    close.onclick = async () => {
      if (updating || rows.size === 1) return;
      if (
        !confirm("Remove " + label.textContent + " and discard its contents?")
      )
        return;
      updating = true;
      const canCreate = !add.disabled;
      row.inert = add.disabled = true;
      try {
        await desktops.close(id);
        await request("/desktops/" + id + "/close");
        sessionStorage.removeItem(key);
        sessionStorage.removeItem("pinned-" + id);
        rows.delete(id);
        pins.delete(id);
        render();
        if (id === current) select([...rows.keys()][0]!);
        allowCreation(true);
      } catch {
        row.inert = false;
        allowCreation(canCreate);
        if (id === current) select(id);
        error.textContent = "Couldn’t remove this desktop.";
      } finally {
        updating = false;
      }
    };
    item.setAttribute("aria-haspopup", "menu");
    row.oncontextmenu = (event) => {
      if (event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      const pinned = pins.has(id);
      pin.querySelector("span")!.textContent = pinned ? "Unpin" : "Pin";
      menu.querySelector("#slash")!.toggleAttribute("hidden", !pinned);
      pin.onclick = () => {
        menu.hidePopover();
        if (pinned) pins.delete(id);
        else pins.add(id);
        sessionStorage.setItem("pinned-" + id, String(!pinned));
        render();
        item.focus({ preventScroll: true });
      };
      rename.onclick = () => {
        menu.hidePopover();
        edit.click();
      };
      remove.disabled = rows.size === 1 || updating;
      remove.onclick = () => {
        menu.hidePopover();
        close.click();
      };
      menu.showPopover();
      const bounds = row.getBoundingClientRect();
      menu.style.left =
        Math.max(
          4,
          Math.min(
            event.clientX || bounds.left,
            innerWidth - menu.offsetWidth - 4,
          ),
        ) + "px";
      menu.style.top =
        Math.max(
          4,
          Math.min(
            event.clientY || bounds.bottom,
            innerHeight - menu.offsetHeight - 4,
          ),
        ) + "px";
      pin.focus({ preventScroll: true });
    };
    rows.set(id, row);
  };
  for (const id of directory.ids) createRow(id);
  render();
  select(current);
}
