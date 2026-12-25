// Every visit starts in dark mode. A switch to light lasts across the pages until the tab is closed.
// This file loads in the head, so the page never flashes the wrong colours.
{
  const root = document.documentElement;
  const isLight = () => root.dataset.theme === "light";
  try {
    if (sessionStorage.getItem("theme") === "light") root.dataset.theme = "light";
  } catch { /* storage is off, so every page starts in dark mode */ }

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.getElementById("theme");
    const update = () => button.setAttribute("aria-checked", !isLight());
    button.addEventListener("click", () => {
      root.dataset.theme = isLight() ? "dark" : "light";
      try { sessionStorage.setItem("theme", root.dataset.theme); } catch { /* as above */ }
      update();
    });
    update();
  });
}
