export const DEMO_FLAG = "studio:demo";

/** The demo account exists on local development builds only (import.meta.env.DEV is false in production). */
export const demoAvailable = (): boolean => import.meta.env.DEV;

export function startDemo() {
  sessionStorage.setItem(DEMO_FLAG, "1");
  window.location.assign("/today");
}
