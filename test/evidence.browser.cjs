// Run after building. The browser and mock DNS only use the in-process Worker.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { localWorker } = require("./local-worker.cjs");
(async () => {
  const browser = await (process.env.BROWSER === "webkit" ? webkit : chromium).launch({ timeout: 120000 });
  const errors = [];
  const worker = localWorker();
  try {
    const origin = (await worker.ready).origin;
    const open = async (width = 390) => {
      const p = await browser.newPage({ viewport: { width, height: 890 }, reducedMotion: "reduce" });
      p.setDefaultTimeout(90000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/*", (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
      await p.goto(origin);
      return p;
    };
    const h = await open(1280);
    await h.getByRole("tab", { name: "先生用" }).click();
    await h.locator("input[type=url]").fill("https://library.example.org/unit");
    await h.getByLabel("作る部屋数").selectOption("1");
    await h.locator(".entry-submit").click();
    const code = await h.locator(".created-room-list b").first().innerText();
    await h.getByRole("button", { name: /先生として開く/ }).click();
    const join = async (name, width) => {
      const p = await open(width);
      await p.locator(".code-input").fill(code);
      await p.getByLabel("あなたの表示名").fill(name);
      await p.locator(".entry-submit").click();
      await h.locator(".participant").filter({ hasText: name }).locator(".online").waitFor();
      return p;
    };
    const pc = await join("赤班一"),
      ap = await join("赤班二", 1024),
      sw = await join("赤班三"),
      rt = await join("赤班四");
    const phase = async (i) => {
      await h.locator(".teacher-phase-buttons button").nth(i).click();
      await h
        .locator(".teacher-phase-buttons button.active")
        .filter({ hasText: i === 5 ? "診断" : "説明" })
        .waitFor();
    };
    const send = async (p, c) => {
      let box = p.getByLabel("コマンドを自分で入力", { exact: true });
      const n = await p.locator(".terminal-entry pre").count();
      await box.fill(c);
      await box.press("Enter");
      await p.locator(".terminal-entry pre").nth(n).waitFor();
    };
    const record = (p) => p.locator(".diagnosis-record");
    const note = (p) => p.locator(".practice-observation textarea");
    const save = async (p) => {
      await p.locator(".share-explanation-button").click();
      await p.locator(".shared-explanation-list .mine").waitFor();
    };
    const shot = async (p, n, sel = ".diagnosis-record") => {
      await p.locator(sel).evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, n);
      if (process.env.SCREEN_DIR) await p.screenshot({ path: process.env.SCREEN_DIR + "/" + n + ".png" });
    };
    const selected = (p) => record(p).locator("option:checked").innerText();
    const leaveRouter = async () => {
      await rt.getByLabel("部屋から退出").click();
      await sw.locator(".participant").filter({ hasText: "赤班四" }).locator(".offline").waitFor();
    };
    const resumeRouter = async () => {
      await rt.locator(".code-input").fill(code);
      await rt.locator(".resume-seat").click();
      await sw.locator(".participant").filter({ hasText: "赤班四" }).locator(".online").waitFor();
      await record(sw).locator("dl > div").nth(3).locator("dd span").waitFor();
    };
    const withheld = async (p) => {
      assert.equal(await record(p).locator("details").count(), 0);
      assert.equal(await record(p).locator("dd > span").count(), 3);
      assert.equal(await p.locator(".shared-explanation-list article").count(), 0);
    };
    await phase(5);
    const fault = async (str) => {
      await h.locator(".fault-controls button").filter({ hasText: str }).click();
      await h.locator(".fault-controls .active").filter({ hasText: str }).waitFor();
    };
    await fault("Webサーバが停止");
    await pc.locator(".diagnosis-mission").getByText("ページが開きません").waitFor();
    await send(pc, "curl https://library.example.org/unit");
    await record(sw).locator("select").waitFor();
    await record(sw).locator(".evidence-jump").click();
    await note(sw).fill("有線の入口で受信し、出口へ転送した。");
    await leaveRouter();
    await record(sw).locator("dl > div").nth(3).locator("dd span").waitFor({ state: "detached" });
    assert.match(await record(sw).locator("dl > div").nth(3).innerText(), /外部側へ転送/);
    await send(ap, "ping 192.168.10.1");
    await record(sw).locator("option").nth(1).waitFor({ state: "attached" });
    assert.match(await selected(sw), /第1回.*HTTPS/);
    assert.match(await note(sw).inputValue(), /出口へ転送/);
    await shot(sw, "draft");
    await resumeRouter();
    await record(sw).locator("select").selectOption({ index: 0 });
    assert.equal(await note(sw).inputValue(), "");
    assert.match(await record(sw).innerText(), /この通信の宛先外/);
    await record(sw).locator("select").selectOption({ index: 1 });
    await sw.reload();
    await sw.locator(".connection-badge.online").waitFor();
    await record(sw).locator("select").waitFor();
    assert.match(await selected(sw), /第1回.*HTTPS/);
    assert.match(await note(sw).inputValue(), /出口へ転送/);
    await save(sw);
    await h.locator(".shared-explanation-list article").first().waitFor();
    const link = h.locator(".shared-explanation-list article a").first();
    assert.match(await link.innerText(), /調査1・第1回.*HTTPS.*library.example.org/);
    await link.click();
    assert.match(await selected(h), /第1回.*HTTPS/);
    await withheld(rt);
    await note(rt).fill("前の調査で外部側へ転送した。");
    await shot(h, "linked", ".diagnosis-report");
    console.log("PASS pin, cover, return, draft, reload and teacher evidence link");
    await h.locator(".clear-faults").click();
    await record(rt).locator("select").waitFor({ state: "detached" });
    await fault("ルータの道案内");
    await rt.locator(".diagnosis-mission").getByText("ページが開きません").waitFor();
    await send(ap, "traceroute 93.184.216.34");
    await record(sw).locator("select").waitFor();
    await record(rt).locator("select").waitFor();
    assert.match(await record(rt).innerText(), /調査2/);
    assert.equal(await note(rt).inputValue(), "");
    assert.equal(await note(sw).inputValue(), "");
    await withheld(sw);
    await note(sw).fill("転送した先の受信記録も確かめる必要がある。");
    await note(ap).fill("入口までは届いたが、出口から先を確認したい。");
    await save(ap);
    await record(sw).locator(".evidence-jump").click();
    await shot(sw, "note", ".diagnosis-report");
    await phase(6);
    await sw.locator(".reflection-item").first().waitFor();
    await withheld(sw);
    assert.match(await note(sw).inputValue(), /転送した先/);
    await shot(sw, "reflection");
    await save(sw);
    assert.equal(await record(sw).locator("dd > span").count(), 0);
    assert.equal(await record(sw).locator("details").count(), 1);
    assert.equal(await sw.locator(".shared-explanation-list article").count(), 2);
    await shot(sw, "comparison", ".diagnosis-report");
    await sw.locator(".shared-explanation-list article a").first().click();
    await record(sw).locator(".record-caution").waitFor();
    await shot(sw, "facts");
    await withheld(rt);
    console.log("PASS changed fault, reflection, late submission and comparison");
    // The new investigation also starts at attempt 1, while the router is away.
    await note(rt).fill("転送先の候補がないという記録だった。");
    await leaveRouter();
    await phase(5);
    await h.locator(".clear-faults").click();
    await record(sw).locator("select").waitFor({ state: "detached" });
    await fault("PCの出口が誤設定");
    await pc.locator(".diagnosis-mission").getByText("ページが開きません").waitFor();
    await send(pc, "ping 93.184.216.34");
    await record(sw).locator(".record-status").filter({hasText: "調査3"}).waitFor();
    assert.match(await sw.locator(".diagnosis-report > .evidence-label").innerText(), /調査3・第1回.*PING/);
    assert.match(await selected(sw), /第1回.*PING/);
    assert.equal(await note(sw).inputValue(), "");
    assert.match(await record(sw).locator(".own-device").innerText(), /ルータ側へ転送/);
    assert.match(await record(sw).locator("dl > div").nth(3).innerText(), /受信記録なし/);
    await shot(sw, "cover");
    await resumeRouter();
    await record(rt).locator(".record-status").filter({hasText: "調査3"}).waitFor();
    assert.match(await rt.locator(".diagnosis-report > .evidence-label").innerText(), /調査3・第1回.*PING/);
    assert.equal(await note(rt).inputValue(), "");
    assert.match(await record(rt).locator(".own-device").innerText(), /受信記録なし/);
    await withheld(sw);
    await withheld(rt);
    await note(sw).fill("L2の転送からルータの受信までを調べる。記録漏れもあり得る。");
    await save(sw);
    await record(sw).locator(".record-caution").waitFor();
    assert.equal(await sw.locator(".shared-explanation-list article").count(), 1);
    await shot(sw, "interval");
    await withheld(rt);
    console.log("PASS fault changed during absence, correct interval and isolated return");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await worker.dispose();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
