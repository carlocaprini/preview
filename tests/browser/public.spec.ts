import { expect, test } from "@playwright/test";

test("homepage separates the live product journey from external referrals", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Preview — Share interactive HTML reports and demos");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index,follow");
  const description = "Self-hosted, open-source tool for sharing interactive HTML reports, demos and prototypes. Update content, control links and see aggregate engagement.";
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", description);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", description);
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute("content", description);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/$/u);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/assets\/preview-social\.png$/u);
  await expect(page.getByRole("heading", { name: "Keep the experience intact" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Work with your agent." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Share on your terms" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Measure without guessing" })).toBeVisible();
  const header = page.locator("header.top");
  await expect(header.getByRole("link", { name: "Preview" })).toHaveAttribute("href", "/");
  await expect(header.getByRole("link", { name: "About" })).toHaveCount(0);
  await expect(header.getByText("Carlo Caprini")).toHaveCount(0);
  const homeUtm = "utm_source=preview&utm_medium=referral&utm_campaign=public_pages&utm_content=home";
  await expect(page.getByRole("link", { name: "Explore work" })).toHaveAttribute("href", `https://carlocaprini.com/work/?${homeUtm}`);
  await expect(page.getByRole("link", { name: "Explore thinking" })).toHaveAttribute("href", `https://carlocaprini.com/thinking/?${homeUtm}`);
  await expect(page.getByRole("link", { name: "Get in touch" })).toHaveAttribute("href", `https://carlocaprini.com/?${homeUtm}#contact`);
  await expect(page.getByRole("link", { name: "See Preview in action" })).toHaveCount(0);
  const source = page.getByRole("link", { name: "View on GitHub" });
  await expect(source).toHaveAttribute("href", "https://github.com/carlocaprini/preview");
  await expect(source).toHaveAttribute("target", "_blank");
  await expect(source).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByRole("link", { name: "Read the self-hosting guide ↗" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute("href", "/privacy/");
  await page.keyboard.press("Tab");
  await expect(header.getByRole("link", { name: "Preview" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(header.getByRole("link", { name: "What's new" })).toBeFocused();
  await expect(header.getByRole("link", { name: "What's new" })).toHaveAttribute("href", "/whats-new/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "How it works" })).toBeFocused();
  if ((page.viewportSize()?.width ?? 0) <= 640) {
    for (const name of ["Explore work", "Explore thinking"]) {
      const box = await page.getByRole("link", { name }).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("homepage referral targets remain usable at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  for (const name of ["Explore work", "Explore thinking"]) {
    const box = await page.getByRole("link", { name }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("home presents the approved story and removes About navigation", async ({ page }) => {
  await page.goto("/?utm_source=test");
  await expect(page.locator(".home-hero .lede")).toHaveText("Preview is how I share interactive HTML reports, prototypes and demos without deploying a separate website or turning them into static attachments.");
  await expect(page.locator("#sharing > div:first-child > p")).toHaveText([
    "Reports, demos and prototypes stay interactive in the browser. Manage publications and links in the owner library, and attach an optional PDF companion when it helps.",
    "Anyone with a valid share link can open it until it expires or is revoked. Share links only with the people you want to have access.",
    "You can choose to show a document’s title and a short description in previews of its active share links. Otherwise, links use Preview’s generic card.",
    "When HTML changes, confirm the retained PDF for the new version or replace it before sharing it again.",
  ]);
  await expect(page.locator("#agents > div:first-child > p")).toHaveText([
    "I can publish and update HTML, manage share links and PDF companions, and inspect aggregate engagement through my AI assistant using Preview’s authenticated Model Context Protocol (MCP) interface.",
    "These are owner operations: a shared link does not grant MCP access.",
  ]);
  const story = page.locator(".home-block.home-split").filter({ hasText: "Why I built Preview" });
  await expect(story.locator("div:nth-child(2) > p")).toHaveText([
    "I wanted to share work in the browser as it was meant to be experienced. I also wanted publishing and updating documents to fit naturally into the way I work with my AI assistant, without having to manage a separate deployment for every deliverable.",
    "Preview is a personal, single-owner tool with MIT-licensed source. One Cloudflare Worker and D1 database serve separate application and content origins; uploaded HTML runs in a sandboxed iframe.",
    "I developed Preview specification-first, with AI-assisted implementation and review. Product decisions, deployment authority and final ownership remain mine.",
    "Fork it for an independent deployment. Preview is not a hosted service for third parties or a public directory, and there is no support SLA or guaranteed roadmap.",
  ]);
  await expect(story.locator("a")).toHaveText(["Read the self-hosting guide ↗", "Explore the source on GitHub"]);
  await expect(story.locator("a").nth(0)).toHaveAttribute("href", "https://github.com/carlocaprini/preview/blob/main/docs/self-hosting.md");
  await expect(story.locator("a").nth(1)).toHaveAttribute("href", "https://github.com/carlocaprini/preview");
  await expect(page.getByRole("link", { name: "Explore the MCP guide ↗" })).toHaveAttribute("href", "https://github.com/carlocaprini/preview/blob/main/docs/mcp.md");
  expect(await page.locator(".home-nav a").evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(["#how-it-works", "#sharing", "#analytics", "#agents"]);
  await expect(page.locator('a[href^="/about"]')).toHaveCount(0);
  await expect(page.locator(".home-nav a")).toHaveText(["How it works", "Sharing", "Analytics", "MCP"]);
  for (const path of ["/privacy/", "/whats-new/"]) {
    await page.goto(path);
    await expect(page.locator('a[href^="/about"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow,noarchive");
  }
});

test("the example runs through a genuine locally published share", async ({ page, context }) => {
  expect((await context.request.get("/test/example-home?share=invalid")).status()).toBe(404);
  const response = await context.request.post("/test/live-example-fixtures");
  expect(response.status()).toBe(201);
  const fixture = (await response.json()) as { linkUrl: string };
  await page.goto(`/test/example-home?share=${encodeURIComponent(fixture.linkUrl)}`);
  const action = page.getByRole("link", { name: "See Preview in action" });
  await expect(action).toHaveAttribute("href", fixture.linkUrl);
  await action.click();
  await expect(page).toHaveURL(fixture.linkUrl);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow,noarchive");
  const iframe = page.locator("iframe");
  await expect(iframe).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-modals allow-popups");
  await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
  const frame = page.frameLocator("iframe");
  const owner = frame.getByRole("button", { name: "For the owner" });
  await expect(owner).toHaveAttribute("aria-pressed", "false");
  await owner.click();
  await expect(owner).toHaveAttribute("aria-pressed", "true");
  await expect(frame.getByText("Publish from an AI client")).toBeVisible();
  await expect(frame.getByText("Connect a compatible AI client or agent through MCP to publish and update HTML, or use Preview’s owner interface.")).toBeVisible();
  await expect(frame.getByText("Open one clear link")).toBeHidden();
  expect(await frame.locator("html").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("privacy notice states aggregate measurement and retention boundaries", async ({ page }) => {
  await page.goto("/privacy/");
  await expect(page).toHaveTitle("Privacy — Preview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Small, aggregate signals—not reader profiles.");
  await expect(page.getByText("Receipts expire after 24 hours", { exact: false })).toBeVisible();
  await expect(page.getByText("no automatic time-based deletion", { exact: false })).toBeVisible();
  await expect(page.getByText("Readers do not receive an identity cookie", { exact: false })).toBeVisible();
  await expect(page.getByText("Last updated: 25 December 2026")).toBeVisible();
  await expect(page.locator("header.top").getByRole("link", { name: "About" })).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow,noarchive");
  await expect(page.getByRole("link", { name: "contact route on Carlo’s site" })).toHaveAttribute(
    "href",
    "https://carlocaprini.com/?utm_source=preview&utm_medium=referral&utm_campaign=public_pages&utm_content=privacy#contact",
  );
  await expect(page.getByRole("link", { name: /source|github/u })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("public shell keeps attribution and full-height light and dark content frames", async ({ page }, testInfo) => {
  await page.route("**/api/public/measure", (route) => route.fulfill({ json: { recorded: true } }));
  for (const { theme, pdf } of [{ theme: "light", pdf: false }, { theme: "dark", pdf: true }] as const) {
    await page.goto(`/viewer?theme=${theme}&pdf=${pdf ? "1" : "0"}`);
    const header = page.locator("header.top");
    const frame = page.locator("iframe");
    const attribution = page.locator(".viewer-attribution");
    await expect(header.getByRole("link", { name: "Preview" })).toBeVisible();
    await expect(header.getByRole("link", { name: "About" })).toHaveCount(0);
    await expect(header.getByText("Shared preview")).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Download PDF" })).toHaveCount(pdf ? 1 : 0);
    if (pdf) await expect(header.getByRole("link", { name: "Download PDF" })).not.toHaveAttribute("href", /utm_/u);
    await expect(attribution).toContainText(/Preview built by\s*Carlo Caprini\s*·\s*Explore work/u);
    await expect(attribution.getByText("Shared by Carlo Caprini")).toHaveCount(0);
    const builder = attribution.getByRole("link", { name: "Carlo Caprini" });
    const work = attribution.getByRole("link", { name: "Explore work" });
    const privacy = attribution.getByRole("link", { name: "Privacy" });
    await expect(attribution.getByRole("link", { name: /source|github/u })).toHaveCount(0);
    const documentUtm = "utm_source=preview&utm_medium=referral&utm_campaign=shared_content&utm_content=doc_550e8400e29b41d4a716446655440000";
    await expect(builder).toHaveAttribute("href", `https://carlocaprini.com/?${documentUtm}`);
    await expect(work).toHaveAttribute("href", `https://carlocaprini.com/work/?${documentUtm}`);
    for (const link of [builder, work]) {
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    await expect(privacy).toHaveAttribute("href", "/privacy/");
    await expect(privacy).toHaveAttribute("target", "_blank");
    await expect(privacy).toHaveAttribute("rel", "noopener noreferrer");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,nofollow,noarchive");
    await expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-modals allow-popups");
    await expect(frame).not.toHaveAttribute("sandbox", /allow-top-navigation/u);
    await expect(page.frameLocator("iframe").locator("html")).toHaveAttribute("data-theme", theme);
    const [headerBox, frameBox, attributionBox] = await Promise.all([
      header.boundingBox(),
      frame.boundingBox(),
      attribution.boundingBox(),
    ]);
    if (!headerBox || !frameBox || !attributionBox) throw new Error("Viewer regions must have measurable layout boxes");
    expect(headerBox.height).toBe(56);
    expect(frameBox.height).toBeGreaterThan(400);
    expect(frameBox.y).toBe(headerBox.y + headerBox.height);
    expect(attributionBox.y).toBe(frameBox.y + frameBox.height);
    expect(attributionBox.height).toBeGreaterThanOrEqual(44);
    const assertContainedInsetFocus = async (link: typeof builder) => {
      const focus = await link.evaluate((element) => {
        const linkBox = element.getBoundingClientRect();
        const footerBox = element.closest(".viewer-attribution")?.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          boxShadow: style.boxShadow,
          link: { left: linkBox.left, right: linkBox.right, top: linkBox.top, bottom: linkBox.bottom, height: linkBox.height },
          footer: footerBox ? { left: footerBox.left, right: footerBox.right, top: footerBox.top, bottom: footerBox.bottom } : null,
          viewport: { width: innerWidth, height: innerHeight },
        };
      });
      expect(focus.boxShadow).toContain("inset");
      expect(focus.link.height).toBeGreaterThanOrEqual(40);
      expect(focus.footer).not.toBeNull();
      if (!focus.footer) throw new Error("Focused footer link must belong to the viewer footer");
      expect(focus.link.left).toBeGreaterThanOrEqual(focus.footer.left);
      expect(focus.link.right).toBeLessThanOrEqual(focus.footer.right);
      expect(focus.link.top).toBeGreaterThanOrEqual(focus.footer.top);
      expect(focus.link.bottom).toBeLessThanOrEqual(focus.footer.bottom);
      expect(focus.link.left).toBeGreaterThanOrEqual(0);
      expect(focus.link.right).toBeLessThanOrEqual(focus.viewport.width);
      expect(focus.link.top).toBeGreaterThanOrEqual(0);
      expect(focus.link.bottom).toBeLessThanOrEqual(focus.viewport.height);
    };
    await work.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(builder).toBeFocused();
    await assertContainedInsetFocus(builder);
    await page.screenshot({ path: testInfo.outputPath(`viewer-${theme}-builder-focus.png`), fullPage: true });
    await page.keyboard.press("Tab");
    await expect(work).toBeFocused();
    await assertContainedInsetFocus(work);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`viewer-${theme}-work-focus.png`), fullPage: true });
  }
  await expect(page).toHaveTitle("Shared preview — Carlo Caprini");
});

test("an already-open shared link follows real owner login and logout for view and visible-time analytics", async ({
  page,
  context,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Playwright baseURL is required");
  const fixtureResponse = await context.request.post("/test/analytics-fixtures");
  expect(fixtureResponse.status()).toBe(201);
  const fixture = (await fixtureResponse.json()) as { linkUrl: string; linkId: string };
  const external = new URL(baseURL);
  external.hostname = "localhost";
  external.port = String(Number(external.port) + 1);

  let releaseContent: (() => void) | undefined;
  const contentGate = new Promise<void>((resolve) => {
    releaseContent = resolve;
  });
  await context.route(`${external.origin}/s/**`, async (route) => {
    await contentGate;
    await route.continue();
  });

  await page.goto(`${external.origin}/launch?target=${encodeURIComponent(fixture.linkUrl)}`);
  await page.getByRole("link", { name: "Open shared preview" }).evaluate((element) =>
    (element as HTMLAnchorElement).click(),
  );
  await page.waitForURL(fixture.linkUrl, { waitUntil: "domcontentloaded" });

  const admin = await context.newPage();
  await admin.goto(`${baseURL}/login?next=%2Fadmin`);
  await admin.getByLabel("Password").fill("test-owner-password");
  await admin.getByRole("button", { name: "Accedi" }).click();
  await admin.waitForURL(`${baseURL}/admin`);
  const ownerCookie = (await context.cookies(baseURL)).find((cookie) => cookie.name === "__Host-preview_owner");
  expect(ownerCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict" });

  const measurement = (kind: "view" | "visible") =>
    page.waitForResponse((response) => {
      if (!response.url().endsWith("/api/public/measure")) return false;
      const body = response.request().postDataJSON() as { kind?: string } | null;
      return body?.kind === kind;
    });
  const state = async () => {
    const response = await context.request.get(`/test/analytics-fixtures/${encodeURIComponent(fixture.linkId)}`);
    return (await response.json()) as {
      receiptCount: number;
      meaningfulViews: number;
      activeVisibleMs: number;
      lastViewAt: string | null;
    };
  };

  const ownerView = measurement("view");
  releaseContent?.();
  expect((await ownerView).status()).toBe(200);
  await page.waitForTimeout(1_100);
  const ownerVisible = measurement("visible");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect((await ownerVisible).status()).toBe(200);
  expect(await state()).toEqual({ receiptCount: 0, meaningfulViews: 0, activeVisibleMs: 0, lastViewAt: null });

  await admin.getByRole("button", { name: "Log out" }).click();
  await admin.waitForURL(`${baseURL}/login`);
  expect((await context.cookies(baseURL)).some((cookie) => cookie.name === "__Host-preview_owner")).toBe(false);

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1_100);
  await page.goto(`${external.origin}/launch?target=${encodeURIComponent(fixture.linkUrl)}`);
  await expect.poll(async () => (await state()).receiptCount).toBe(1);
  const afterPageHide = await state();
  expect(afterPageHide.receiptCount).toBe(1);
  expect(afterPageHide.meaningfulViews).toBe(0);
  expect(afterPageHide.activeVisibleMs).toBeGreaterThanOrEqual(1_000);
  expect(afterPageHide.lastViewAt).toBeNull();

  const loggedOutView = measurement("view");
  await page.goto(fixture.linkUrl);
  expect((await loggedOutView).status()).toBe(200);
  const afterLogout = await state();
  expect(afterLogout.receiptCount).toBe(2);
  expect(afterLogout.meaningfulViews).toBe(1);
  expect(afterLogout.activeVisibleMs).toBeGreaterThanOrEqual(1_000);
  expect(afterLogout.lastViewAt).toBeTruthy();
});

test("unavailable state never distinguishes expiry from revocation", async ({ page }) => {
  const response = await page.goto("/unavailable");
  expect(response?.status()).toBe(410);
  await expect(page.locator("header.top").getByRole("link", { name: "Preview" })).toBeVisible();
  await expect(page.locator("header.top").getByRole("link", { name: "About" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "This preview is no longer available." })).toBeVisible();
  await expect(page.getByText("expired or the content may no longer be shared")).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore work" })).toHaveAttribute(
    "href",
    "https://carlocaprini.com/work/?utm_source=preview&utm_medium=referral&utm_campaign=public_pages&utm_content=unavailable",
  );
  await expect(page.getByRole("link", { name: /source|github/u })).toHaveCount(0);
});
