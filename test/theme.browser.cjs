// Run against a local build. The mock Worker serves all scripts, CSS and images.
const assert = require("node:assert/strict");
const { withLab } = require("./lesson.browser.cjs");

withLab(async ({ open, shot, origin }) => {
  const toggle = p => p.getByRole("button", { name: "ダークモード" });
  async function check(p, theme, name) {
    assert.equal(await p.locator("html").getAttribute("data-theme"), theme, name);
    assert.equal(await toggle(p).getAttribute("aria-pressed"), String(theme === "dark"));
    assert.equal(await p.locator("[data-dit-logo]").count(), 1);
    assert.equal(await p.locator("[data-dit-credit]").count(), 2);
    assert.equal((await p.locator("body").innerText()).match(/Created by Dit-Lab/g)?.length, 2);
    for (const where of ["header", "footer"]) {
      const link = p.locator(where + " [data-dit-credit=" + where + "]");
      assert.equal(await link.innerText(), "Created by Dit-Lab,(Daiki ITO)");
      assert.equal(await link.getAttribute("href"), "https://dit-lab.jp/profile/");
    }
    const logo = p.locator("header [data-dit-logo]");
    assert.equal(await logo.getAttribute("href"), "https://dit-lab.jp/");
    assert.equal(await logo.locator("img").getAttribute("alt"), "Dit-Lab.");
    assert.equal(await p.locator("[data-dit-theme-toggle]").count(), 1);
    assert.equal(await p.locator("header h1").innerText(), "Network Room Lab");
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).colorScheme), theme);
    // An almost-zero global duration still animated all properties for a frame.
    // The quiz panel changed before its inherited text, making answers unreadable.
    assert.equal(await p.locator(".lab-header").evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    await logo.locator("img").evaluate(img => img.decode());
    const geometry = await p.locator("header:has([data-dit-logo])").evaluate(header => {
      const rect = selector => header.querySelector(selector).getBoundingClientRect();
      const logo = rect("[data-dit-logo]");
      const button = rect("[data-dit-theme-toggle]");
      const credit = rect("[data-dit-credit]");
      const title = rect("h1");
      const box = header.getBoundingClientRect();
      const tools = [...header.querySelectorAll("button:not([data-dit-theme-toggle]),summary")];
      return Math.abs(logo.left - box.left) <= 1 && Math.abs(button.right - box.right) <= 1 &&
        logo.width === 44 && button.width === 44 && button.height === 44 &&
        logo.right <= credit.left && credit.right <= button.left && button.bottom <= box.bottom &&
        title.left === credit.left && title.bottom <= credit.top && title.right <= button.left &&
        Math.abs(logo.top - button.top) < 1 &&
        tools.every(el => {
          const r = el.getBoundingClientRect();
          return !r.width || (r.height >= 44 && (r.top >= button.bottom || r.right <= button.left));
        });
    });
    assert.ok(geometry, name);
    await shot(p, name);
  }
  const p = await open(1280);
  for (const width of [1280, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await p.locator(".code-input").waitFor();
    await check(p, "light", "entry-light-" + width);
    await toggle(p).press("Space");
    assert.equal(await p.evaluate(() => localStorage.getItem("dit-lab-theme")), "dark");
    await p.reload();
    await p.locator(".code-input").waitFor();
    await check(p, "dark", "entry-dark-" + width);
    await toggle(p).press("Enter");
    await p.emulateMedia({ colorScheme: "dark" });
    await p.reload();
    await p.locator(".code-input").waitFor();
    assert.equal(await p.locator("html").getAttribute("data-theme"), "light");
  }
  console.log("PASS native toggle, stored preference over OS, layout at 1280/390/320");
  await p.emulateMedia({ media: "print" });
  for (const selector of ["[data-dit-logo]", "[data-dit-credit]", "[data-dit-theme-toggle]"]) {
    assert.equal(await p.locator(selector + ":visible").count(), 0);
  }
  await p.close();

  const host = await open(1280);
  await host.getByRole("tab", { name: "先生用" }).click();
  await host.locator("input[type=url]").fill("https://maple.example.org/forest");
  await host.getByLabel("作る部屋数").selectOption("1");
  await toggle(host).click();
  await check(host, "dark", "teacher-form");
  await host.locator(".entry-submit").click();
  const code = await host.locator(".created-room-list b").first().innerText();
  await host.getByRole("button", { name: /先生として開く/ }).click();
  await host.locator(".connection-badge.online").waitFor();
  const student = await open(390);
  await student.locator(".code-input").fill(code);
  await student.getByLabel("あなたの表示名").fill("紅葉");
  await student.locator(".entry-submit").click();
  await student.locator(".connection-badge.online").waitFor();
  await host.locator(".participant").filter({ hasText: "紅葉" }).first().waitFor();
  await check(host, "dark", "teacher-dark");
  await host.setViewportSize({ width: 320, height: 844 });
  await toggle(host).click();
  assert.equal(await host.locator(".room-code em").isVisible(), true);
  await check(host, "light", "teacher-compact");
  await check(student, "dark", "waiting-dark");
  await host.locator(".teacher-phase-buttons button").nth(1).click();
  await student.locator(".role-guided-step .role-main-action").waitFor();
  await check(student, "dark", "role-dark");
  await student.setViewportSize({ width: 320, height: 844 });
  await student.locator(".room-info summary").press("Enter");
  assert.match(await student.locator(".room-info strong").innerText(), /紅葉/);
  assert.equal(await student.locator(".room-code b").innerText(), code);
  await check(student, "dark", "role-info");
  await student.locator(".room-info summary").press("Enter");
  await student.locator(".role-guided-step .role-main-action").click();
  await toggle(student).press("Space");
  await student.locator(".role-guided-step .primary-button").click();
  await shot(student, "role-choices", ".role-choice-list");
  await student.reload();
  await student.locator(".room-info summary").waitFor();
  await check(student, "light", "role-light");
  await student.getByLabel("部屋から退出").click();
  await student.locator(".code-input").fill(code);
  await student.locator(".resume-seat").press("Enter");
  await student.locator(".room-info summary").press("Enter");
  assert.match(await student.locator(".room-info strong").innerText(), /紅葉/);
  assert.equal(await student.locator("html").getAttribute("data-theme"), "light");
  // Hold the socket locally so the failed snapshot remains visible until exit.
  await student.routeWebSocket(/\/socket\?/, () => {});
  await student.route("**/snapshot", route => route.fulfill({ status: 404, json: { error: "模擬の部屋が終了しました。" } }));
  await student.reload();
  await student.getByRole("alert").filter({ hasText: "模擬の部屋が終了しました。" }).waitFor();
  assert.equal(await student.locator(".loader").count(), 0);
  await toggle(student).click();
  await check(student, "dark", "room-ended");
  await student.getByRole("button", { name: "トップへ戻る" }).press("Enter");
  await student.locator(".code-input").waitFor();
  await student.close();
  await host.close();
  console.log("PASS host, waiting, role, keyboard, details, saved seat and theme");

  const teacher = await open(1280);
  await teacher.getByRole("tab", { name: "先生用" }).click();
  await teacher.getByRole("tab", { name: "知識確認を作成" }).click();
  await teacher.locator(".entry-submit").click();
  const quizCode = await teacher.locator(".quiz-room-code strong").innerText();
  await toggle(teacher).click();
  const q = await open(390);
  await q.goto(origin + "/?room=" + quizCode);
  await q.getByLabel("あなたの表示名").fill("銀杏");
  await q.locator(".entry-submit").press("Enter");
  await q.locator(".quiz-group-presets label").first().click();
  await check(q, "dark", "quiz-group");
  await q.locator(".entry-submit").click();
  await teacher.locator(".quiz-class-status strong").first().filter({ hasText: /^1\s*\// }).waitFor();
  await teacher.getByRole("button", { name: "45問の回答を開始" }).click();
  await q.locator("#quiz-question-heading").waitFor();
  await check(teacher, "dark", "quiz-host");
  await q.locator(".quiz-choices label").first().click();
  await toggle(q).press("Space");
  await check(q, "light", "quiz-selection");
  assert.equal(await q.locator(".quiz-choices label.selected").count(), 1);
  assert.equal(await q.locator(".quiz-choice-state, .quiz-choices .correct").count(), 0);
  await q.getByRole("button", { name: "回答を確定する" }).press("Enter");
  await q.locator(".quiz-feedback").waitFor();
  await toggle(q).press("Space");
  const states = q.locator(".quiz-choice-state");
  assert.equal(await states.count(), 2);
  assert.equal(new Set(await states.evaluateAll(els => els.map(el => getComputedStyle(el).color))).size, 2);
  const feedback = await q.locator(".quiz-feedback").evaluate(el => getComputedStyle(el).color);
  assert.equal(feedback, await q.locator(".quiz-shell").evaluate(el => getComputedStyle(el).color));
  await shot(q, "quiz-result", ".quiz-choices");
  await shot(teacher, "quiz-table", ".quiz-group-table");
  await shot(q, "quiz-footer", ".lab-footer");
  await q.setViewportSize({ width: 320, height: 844 });
  await check(q, "dark", "quiz-compact");
  await q.getByRole("button", { name: "次の問題へ" }).press("Enter");
  const question = q.locator("#quiz-question-heading:focus");
  await question.waitFor();
  assert.notEqual(await question.evaluate(el => getComputedStyle(el).outlineStyle), "none");
  await q.waitForFunction(() =>
    document.querySelector("#quiz-question-heading").getBoundingClientRect().top >=
    document.querySelector(".lab-header").getBoundingClientRect().bottom, undefined, { timeout: 4000 });
  await shot(q, "quiz-focus");
  await teacher.close();
  await q.close();
  console.log("PASS quiz host, selection, result and next question");

  const blocked = await open(320);
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
  });
  await blocked.reload();
  await blocked.locator(".storage-notice").waitFor();
  await check(blocked, "dark", "storage-denied");
  await blocked.emulateMedia({ colorScheme: "light" });
  await blocked.locator("html[data-theme=light]").waitFor();
  await toggle(blocked).press("Enter");
  await blocked.getByRole("tab", { name: "ひとりで学ぶ" }).click();
  await blocked.getByLabel("あなたの表示名").fill("練習");
  await blocked.locator(".entry-submit").click();
  await blocked.locator(".solo-mode-badge").waitFor();
  await check(blocked, "dark", "solo-dark");
  console.log("PASS OS changes and manual choice without storage");
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
