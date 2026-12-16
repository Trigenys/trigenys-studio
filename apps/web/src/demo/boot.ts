import { DEMO_FLAG } from "./flag";

// Imported first by api/client.ts (so it is awaited before any client exists): the fetch patch is in place before the API client is created.
// In production import.meta.env.DEV is false: this module compiles to nothing.
if (import.meta.env.DEV && sessionStorage.getItem(DEMO_FLAG) === "1") {
  const { installDemo } = await import("./install");
  await installDemo();
}
