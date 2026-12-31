type Directory = { ids: number[]; canCreate: boolean };
export async function fetchDirectory(): Promise<Directory> {
  let response = await fetch("/desktops");
  if (response.status === 401) {
    const dialog = document.createElement("dialog");
    dialog.style.cssText =
      "background:#171717;color:#eee;border:1px solid #333;border-radius:18px;padding:28px;width:min(350px,92vw)";
    dialog.innerHTML = `<style>dialog::backdrop{background:#0a0a0a}#unlock{display:grid;gap:14px;position:static;width:auto;height:auto;background:none;padding:0;border:none;box-shadow:none;transform:none}#unlock input,#unlock button{font:inherit;border-radius:8px;width:100%;height:40px;padding:0 12px}#unlock input{background:#222;border:1px solid #444;color:white}#unlock button{background:#fafafa;color:#111;cursor:pointer}#unlock p{margin:0;color:#ffaaa0}</style>
 <form id="unlock"><strong style="font-size:19px">Open your desktop</strong><label for="password">Demo password</label><input id="password" type="password" autocomplete="current-password" required autofocus><button>Continue</button><p role="alert"></p></form>`;
    document.body.append(dialog);
    dialog.oncancel = (e) => e.preventDefault();
    dialog.showModal();
    const form = dialog.querySelector("form")!;
    await new Promise<void>((resolve) => {
      form.onsubmit = (e) => {
        e.preventDefault();
        const button = form.querySelector("button")!;
        button.disabled = true;
        void fetch("/login", {
          method: "POST",
          headers: { "X-Desktop": "1" },
          body: form.querySelector("input")!.value,
        })
          .then((r) => {
            if (r.status === 204) resolve();
            else
              form.querySelector("p")!.textContent =
                "Couldn’t unlock. Check the demo password.";
          })
          .catch(() => {
            form.querySelector("p")!.textContent =
              "Connection failed. Try again.";
          })
          .finally(() => {
            button.disabled = false;
          });
      };
    });
    dialog.remove();
    response = await fetch("/desktops");
  }
  if (!response.ok) throw Error("Desktop host unavailable");
  return response.json();
}
