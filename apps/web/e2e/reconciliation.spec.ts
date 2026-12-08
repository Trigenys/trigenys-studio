import { expect, test } from "@playwright/test";
import { mockApi } from "./api-mock";
test("pilot audit shows candidate links, stale and incomplete status without closure controls",async({page})=>{
 await mockApi(page,{admin:true});
 await page.route("**/roadmaps",r=>r.request().resourceType()==="document"?r.continue():r.fulfill({json:[]}));
 await page.route("**/roadmaps/reconciliation",r=>r.fulfill({json:{state:"stale",repository:"Trigenys/trigenys-seo-monitor",report:{runId:42,finishedAt:"2026-12-03T12:00:00Z",issues:23,mergedPullRequests:38,candidateCount:1,incomplete:true,candidates:[{issue:5,uncheckedTasks:16,pullRequests:[19],reasons:["APPLY_DISABLED"]}]}}}));
 await page.goto("/roadmaps?tab=backlog");
 const panel=page.getByRole("region",{name:"Réconciliation du backlog — SEO Monitor"});
 await expect(panel.getByText("Dernier rapport connu — non actualisé")).toBeVisible();
 await expect(panel.getByText("Analyse partielle", {exact:false})).toBeVisible();
 await expect(panel.getByRole("link",{name:"Issue #5"})).toHaveAttribute("href","https://github.com/Trigenys/trigenys-seo-monitor/issues/5");
 await expect(panel.getByText("Écriture automatique désactivée",{exact:false})).toBeVisible();
});
