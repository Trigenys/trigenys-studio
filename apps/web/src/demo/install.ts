import { mockApi } from "../../e2e/api-mock";
import { createBrowserPage } from "./browser-page";
import { DEMO_FLAG } from "./flag";

/** Serves the e2e fixtures from the browser, with an operator session. Development only. */
export async function installDemo() {
  const { page, install } = createBrowserPage();
  await mockApi(page, { signedIn: true, admin: true });
  // Sign-out ends the demo; it is the only Better Auth route the screens call.
  await page.route("**/api/auth/sign-out", (route) => {
    sessionStorage.removeItem(DEMO_FLAG);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
  });
  install();
}
