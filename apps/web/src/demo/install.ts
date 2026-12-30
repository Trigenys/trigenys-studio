import { mockAutomationRuns, mockAutomations } from "../../e2e/ai-ops-fixtures";
import { mockApi } from "../../e2e/api-mock";
import { mockDeliverables } from "../../e2e/deliverables-fixtures";
import { mockDirectory } from "../../e2e/directory-fixtures";
import { mockGovernance } from "../../e2e/governance-fixtures";
import { mockRndDossiers } from "../../e2e/rnd-fixtures";
import { mockRoadmaps } from "../../e2e/roadmap-fixtures";
import { createBrowserPage } from "./browser-page";
import { DEMO_FLAG } from "./flag";

/** Serves the e2e fixtures from the browser, with an operator session. Development only. */
export async function installDemo() {
  const { page, install } = createBrowserPage();
  await mockApi(page, { signedIn: true, admin: true });
  await mockRoadmaps(page);
  await mockDeliverables(page);
  await mockRndDossiers(page);
  await mockAutomations(page);
  await mockAutomationRuns(page);
  await mockDirectory(page);
  await mockGovernance(page);
  // Sign-out ends the demo; it is the only Better Auth route the screens call.
  await page.route("**/api/auth/sign-out", (route) => {
    sessionStorage.removeItem(DEMO_FLAG);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
  });
  install();
}
