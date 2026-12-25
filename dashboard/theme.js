// Everyone starts in dark mode. A visitor who switches to light gets light again next time in the same browser.
// This file loads in the head, so the page never flashes the wrong colours.
{
  const root = document.documentElement;
  const isLight = () => root.dataset.theme === "light";
  try {
    if (localStorage.getItem("theme") === "light") root.dataset.theme = "light";
  } catch { /* storage is off, so the pick lasts until the page closes */ }

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.getElementById("theme");
    const update = () => button.setAttribute("aria-checked", !isLight());
    button.addEventListener("click", () => {
      root.dataset.theme = isLight() ? "dark" : "light";
      try { localStorage.setItem("theme", root.dataset.theme); } catch { /* as above */ }
      update();
    });
    update();
  });
}
