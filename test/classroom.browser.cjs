// Run after building. Use the same local Worker runtime as the installed Wrangler.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");

const { localWorker } = require("./local-worker.cjs");

async function check() {
  const browser = await (process.env.BROWSER === "webkit" ? webkit : chromium).launch({timeout: 120000});
  const worker = localWorker();
  const errors = [];
  try {
    const { origin } = await worker.ready;
    const open = async (width, colorScheme) => {
      const page = await browser.newPage({ viewport: { width, height: 860 }, colorScheme });
      page.setDefaultTimeout(90000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.goto(origin);
      return page;
    };
    const capture = async (page, name) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (process.env.SCREEN_DIR) await page.screenshot({ path: process.env.SCREEN_DIR + "/room-" + name + ".png" });
      assert.equal(overflow, 0, name);
    };
    const blocked = await open(390, "dark");
    await blocked.addInitScript(() => {
      for (const area of ["localStorage", "sessionStorage"]) {
        Object.defineProperty(window, area, { get() { throw new DOMException("Denied", "SecurityError"); } });
      }
    });
    await blocked.reload();
    await blocked.locator(".code-input").waitFor();
    await blocked.getByText("授業中はこのタブ", { exact: false }).waitFor();
    await blocked.getByRole("tab", { name: "ひとりで学ぶ" }).click();
    await blocked.getByLabel("あなたの表示名").fill("保存制限");
    await blocked.locator(".entry-submit").click();
    await blocked.locator(".room-footer").waitFor();
    await blocked.close();
    const host = await open(1280, "light");
    const learner = await open(390, "dark");
    await capture(host, "home");
    await capture(learner, "mobile");
    await learner.setViewportSize({ width: 320, height: 844 });
    await learner.locator(".code-input").waitFor();
    await capture(learner, "compact");
    for (const page of [learner, host]) {
      const submit = await page.locator(".entry-submit").boundingBox();
      assert.ok(submit && submit.y + submit.height <= 844);
      assert.equal(await page.locator(".quiz-group-selector").count(), 0);
    }
    await learner.locator('[data-device="DNS_SERVER"]').press("Enter");
    assert.match(await learner.locator(".device-reading").innerText(), /IPアドレス/);
    await learner.getByRole("tab", { name: "授業に参加" }).press("ArrowRight");
    assert.equal(await learner.getByRole("tab", {selected:true}).innerText(), "ひとりで学ぶ");
    await learner.getByRole("tab", { name: "ひとりで学ぶ" }).press("Home");
    await learner.locator(".code-input").fill("ＡＢＣ");
    assert.equal(await learner.locator(".code-input").inputValue(), "ABC");
    await learner.getByLabel("あなたの表示名").fill("テスト班");
    await learner.locator(".entry-submit").click();
    await learner.getByRole("alert").waitFor();
    await learner.locator(".code-input").fill("ZZZZZZ");
    await learner.locator(".entry-submit").click();
    await learner.getByRole("alert").filter({ hasText: /部屋.*(ありません|見つかりません|存在しません)/ }).waitFor();
    await learner.getByRole("tab", { name: "ひとりで学ぶ" }).click();
    assert.equal(await learner.getByRole("alert").count(), 0);
    await host.getByRole("tab", { name: "先生用" }).click();
    await host.locator("input[type=url]").fill("https://example.com/lesson");
    await host.getByLabel("作る部屋数").selectOption("1");
    await host.locator(".entry-submit").click();
    const code = await host.locator(".created-room-list b").first().innerText();
    await host.getByRole("button", { name: /先生として開く/ }).click();
    await host.locator(".connection-badge.online").waitFor();
    await learner.getByRole("tab", { name: "授業に参加" }).click();
    // A custom quiz number must never block entry after replacing the room code.
    await learner.locator(".group-toggle").press("Enter");
    await learner.locator(".quiz-group-custom input").fill("4");
    await learner.locator(".quiz-group-error").waitFor();
    await learner.locator(".code-input").fill(code.toLowerCase());
    assert.equal(await learner.locator(".quiz-group-selector").count(), 0);
    await learner.locator(".entry-submit").click();
    await learner.locator(".connection-badge.online").waitFor();
    await host.locator(".participant").filter({ hasText: "テスト班" }).first().waitFor();
    await host.locator(".teacher-message input").fill("機器を確認しましょう");
    await host.locator(".teacher-message button").click();
    await learner.getByText("機器を確認しましょう", {exact:true}).first().waitFor();
    await learner.locator(".waiting-room .wire-device").nth(5).waitFor();
    await capture(learner, "joined-compact");
    await learner.setViewportSize({ width: 390, height: 860 });
    await capture(host, "teacher");
    await host.setViewportSize({ width: 390, height: 860 });
    await host.locator("#teacher-panel").evaluate((node) => node.scrollIntoView({behavior:"instant"}));
    await capture(host, "teacher-mobile");
    await host.locator(".teacher-phase-buttons button").nth(1).click();
    await learner.locator(".role-practice-panel").waitFor();
    await capture(learner, "learner");
    await learner.locator(".role-guided-step .role-main-action").click();
    await learner.locator(".role-guided-step .primary-button").click();
    await learner.getByRole("button", { name: /自分のIPアドレスをWebサーバ/ }).click();
    await learner.locator(".role-choice-feedback.failure").waitFor();
    await learner.getByRole("button", { name: /このPC内のARP機能/ }).click();
    await learner.locator(".beginner-result-list").waitFor();
    await learner.locator(".beginner-result-list").scrollIntoViewIfNeeded();
    await capture(learner, "result");
    await host.locator(".teacher-phase-buttons button").nth(2).click();
    const terminal = learner.getByLabel("コマンドを自分で入力", { exact: true });
    await terminal.waitFor();
    await learner.locator(".practice-note-field textarea").fill("返事が来ると思う");
    // The room keeps just 12 results. Every request must still finish after rollover.
    for (let i = 0; i < 14; i++) {
      await terminal.fill("ping 192.168.10.1");
      await terminal.press("Enter");
      await learner.locator(".terminal-entry pre").nth(i + 1).waitFor();
      assert.equal(await terminal.evaluate((el) => el === document.activeElement), true, "repeat with keyboard");
      assert.match(await learner.locator(".terminal-entry pre").last().innerText(), /192\.168\.10\.1/);
    }
    await terminal.fill("clear");
    await terminal.press("Enter");
    await learner.locator(".terminal-entry").first().waitFor({ state: "detached" });
    await terminal.press("ArrowUp");
    await terminal.press("Enter");
    await learner.locator(".terminal-entry pre").waitFor();
    await learner.locator(".terminal-entry p b").filter({ hasText: "成功" }).waitFor();
    await capture(learner, "terminal");
    await learner.setViewportSize({ width: 1280, height: 860 });
    await learner.emulateMedia({ colorScheme: "light" });
    await terminal.fill("ping");
    await terminal.press("Enter");
    await learner.locator(".terminal-entry p b").filter({ hasText: "失敗" }).waitFor();
    await learner.locator(".practice-terminal").scrollIntoViewIfNeeded();
    await capture(learner, "terminal-desktop");
    await learner.setViewportSize({ width: 390, height: 860 });
    console.log("PASS diagnostic history rollover and keyboard retry");
    await learner.reload();
    await learner.locator(".connection-badge.online").waitFor();
    assert.equal(await learner.locator(".teacher-panel").count(), 0);
    await learner.getByLabel("部屋から退出").click();
    await learner.getByRole("tab", { name: "ひとりで学ぶ" }).click();
    await learner.getByLabel("あなたの表示名").fill("個人演習");
    await learner.locator("input[type=url]").fill("https://example.com/lesson");
    await learner.locator(".entry-submit").click();
    await learner.locator(".role-practice-panel").waitFor();
    await capture(learner, "solo");
    await learner.setViewportSize({ width: 1280, height: 860 });
    await learner.emulateMedia({ colorScheme: "light" });
    await capture(learner, "solo-desktop");
    await host.getByLabel("部屋から退出").click();
    await host.getByRole("tab", { name: "先生用" }).click();
    assert.equal(await host.locator(".created-room-list b").first().innerText(), code);
    const teacher = await open(1280, "light");
    const student = await open(390, "light");
    await teacher.getByRole("tab", { name: "先生用" }).click();
    await teacher.getByRole("tab", { name: "知識確認を作成" }).click();
    await teacher.locator(".entry-submit").click();
    const quizCode = await teacher.locator(".quiz-room-code strong").innerText();
    await student.goto(origin + "/?room=" + quizCode);
    assert.equal(await student.locator(".code-input").inputValue(), quizCode);
    await student.getByLabel("あなたの表示名").fill("参加例");
    await student.locator(".entry-submit").press("Enter");
    await student.getByRole("alert").filter({ hasText: "班を選んで" }).waitFor();
    assert.equal(await student.locator(".group-toggle").getAttribute("aria-expanded"), "true");
    await student.locator(".quiz-group-presets label").first().click();
    await student.locator(".entry-submit").click();
    await student.locator(".quiz-connection.online").waitFor();
    await teacher.locator(".quiz-class-status strong").first().filter({hasText: /^1\s*\//}).waitFor();
    await teacher.getByRole("button", {name: "45問の回答を開始"}).click();
    await student.locator("#quiz-question-heading").waitFor();
    await student.locator('input[name^="answer-"]').first().check({force:true});
    await student.getByRole("button", {name: "回答を確定する"}).click();
    await student.locator(".quiz-feedback").waitFor();
    await teacher.locator(".quiz-class-status").getByText(/延べ1件の回答/).waitFor();
    await capture(teacher, "quiz-teacher");
    await capture(student, "quiz-answer");
    await student.reload();
    await student.locator(".quiz-connection.online").waitFor();
    await student.getByText("問2 / 45", {exact:true}).waitFor();
    teacher.once("dialog", (dialog) => dialog.accept());
    await teacher.getByRole("button", {name:"回答の受付を終了"}).click();
    await teacher.getByText("回答の受付を終了しました。", {exact:true}).waitFor();
    console.log("PASS quiz host, group, answer, score sync, resume, end");
    assert.deepEqual(errors, []);
    console.log("PASS classroom, invalid code, synchronization, reload, exit, solo, teacher history");
  } finally {
    await browser.close();
    await worker.dispose();
  }
}
check().catch((error) => { console.error(error); process.exitCode = 1; });
