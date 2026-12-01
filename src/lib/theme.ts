/** Colour theme. Light is the default; "dark" is opt-in and remembered in localStorage. */
export type Theme = "dark" | "light";
export const THEME_STORAGE_KEY = "theme";
export const THEME_COLORS: Record<Theme, string> = { dark: "#171013", light: "#fff8f6" };

/** Runs in <head> before first paint so a saved dark theme never flashes light. */
export const themeInitScript = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;
