// Run after building. Use the same local Worker runtime as the installed Wrangler.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");

const { localWorker } = require("./local-worker.cjs");

async function withLab(run) {
  const browser = await (process.env.BROWSER === "webkit" ? webkit : chromium).launch({ timeout: 120000 });
  const worker = localWorker();
  const errors = [];

  try {
    const origin = (await worker.ready).origin;
    const open = async (width = 390) => {
      const page = await browser.newPage({
        viewport: { width, height: 850 },
        colorScheme: width < 500 ? "dark" : "light",
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(120000);
      page.on("pageerror", (e) => {
        errors.push(e.message);
        console.log("pageerror", e.message);
      });
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      );
      await page.goto(origin);
      return page;
    };
    const shot = async (p, name, sel) => {
      if (sel)
        await p
          .locator(sel)
          .first()
          .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
      if (process.env.SCREEN_DIR) await p.screenshot({ path: process.env.SCREEN_DIR + "/" + name + ".png" });
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, name);
    };
    const share = async (p, text = "ルータからは返事があり、名前の問い合わせは時間切れ。") => {
      await p.locator(".practice-observation textarea").fill(text);
      await p.locator(".share-explanation-button").click();
      await p.locator(".shared-explanation-list .mine").waitFor();
    };
    const tryRole = async (p, i) => {
      await p.locator(".role-guided-step .role-main-action").click();
      await p.locator(".role-guided-step .primary-button").click();
      await p
        .locator(".role-choice-list button")
        .filter({
          hasText: [
            /このPC内のARP/,
            /Wi-Fiのリンク情報/,
            /ルータ側の2番/,
            /既定経路でWAN.*63/,
            /実DNS回答.*TTL/,
            /200 OKとページ/,
          ][i],
        })
        .click();
      await p.locator(".role-guided-step .role-main-action").click();
      await p
        .locator(".role-guided-step textarea")
        .fill(
          [
            "出口に渡すためにMACアドレスを調べた。",
            "無線のフレームを有線の形式に載せ替えた。",
            "宛先に対応する差込口へ転送した。",
            "経路表で外部への行き先を選んだ。",
            "問い合わせの名前に対応するIPアドレスを返した。",
            "要求されたページのデータを暗号化して返した。",
          ][i],
        );
      const btn = p.locator(".role-guided-step .primary-button");
      await btn.click();
      if (!(await p.locator(".solo-mode-badge").count())) await p.locator(".role-shared-explanations .mine").waitFor();
    };
    const advance = async (p, i) => {
      await p
        .locator(".step-counter span")
        .filter({ hasText: new RegExp(" " + (i + 1) + "$") })
        .waitFor();
      await p
        .locator(".decision-challenge button")
        .nth((3 - (i % 3)) % 3)
        .click();
      await p.locator(".packet-action").click();
    };
    const command = async (p, c) => {
      let input = p.getByLabel("コマンドを自分で入力", { exact: true });
      const n = await p.locator(".terminal-entry pre").count();
      await input.fill(c);
      await input.press("Enter");
      await p.locator(".terminal-entry pre").nth(n).waitFor();
    };
    const respond = async (p) => {
      for (let i = 0; i < 3; i++) {
        const item = p.locator(".reflection-item").nth(i);
        await item
          .locator("textarea")
          .fill(
            [
              "名前に対応するIPアドレスを調べた。",
              "ルータは経路表で送る先を決めていた。",
              "IPアドレス宛ての結果と名前宛ての結果を比べた。",
            ][i],
          );
        await item.locator("button").click();
        await p
          .locator(".reflection-form .inline-learning-lead b")
          .filter({ hasText: i === 2 ? /3つ/ : new RegExp("振り返り " + (i + 2)) })
          .waitFor();
      }
    };
    await run({origin, open, shot, share, tryRole, advance, command, respond});
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await worker.dispose();
  }
}

module.exports = { withLab };

if (require.main === module) {
  withLab(async ({origin, open, shot, share, tryRole, advance, command, respond}) => {
    const h = await open(1280);
    await h.getByRole("tab", { name: "通信実験を作成" }).click();
    await h.locator("input[type=url]").fill("https://example.com/lesson");
    await h.getByLabel("作る部屋数").selectOption("1");
    await h.locator(".entry-submit").click();
    const code = await h.locator(".created-room-list b").first().innerText();
    await h.getByRole("button", { name: /先生として開く/ }).click();
    await h.locator(".connection-badge.online").waitFor();
    const phase = async (i) => {
      await h.locator(".teacher-phase-buttons button").nth(i).click();
      await h.locator(".teacher-phase-buttons button").nth(i).and(h.locator(".active")).waitFor();
    };
    const join = async (name, width) => {
      const p = await open(width);
      await p.locator(".code-input").fill(code);
      await p.getByLabel("あなたの表示名").fill(name);
      await p.locator(".entry-submit").click();
      await p.locator(".connection-badge.online").waitFor();
      await h.locator(".participant").filter({ hasText: name }).locator(".online").waitFor();
      return p;
    };
    const pc = await join("端末係");
    await phase(1);
    await tryRole(pc, 0);
    await pc.reload();
    await pc.locator(".role-shared-explanations .mine").waitFor();
    assert.match(await pc.locator(".role-guided-step textarea").inputValue(), /MACアドレス/);
    const ap = await join("中継係", 1024);
    await tryRole(ap, 1);
    await shot(h, "teacher", "#teacher-panel");
    await phase(2);
    await ap.locator(".topology-link.up").first().click();
    await pc.locator(".topology-link.down").first().waitFor();
    await command(pc, "ping 192.168.10.1");
    await ap.locator(".topology-link.down").first().click();
    await pc.locator(".topology-link.down").waitFor({ state: "detached" });
    await phase(3);
    await pc.locator(".address-form .primary-button").click();
    await pc.getByText("設定を保存できました", { exact: true }).waitFor();
    await phase(4);
    await advance(pc, 0);
    await ap.locator(".packet-action").waitFor();
    await ap.getByLabel("部屋から退出").click();
    await pc.locator(".participant").filter({ hasText: "中継係" }).locator(".offline").waitFor();
    await pc.locator(".packet-action").waitFor();
    await shot(pc, "cover", ".protocol-mission");
    await ap.locator(".code-input").fill(code);
    await ap.locator(".resume-seat").click();
    await ap.locator(".connection-badge.online").waitFor();
    await pc.locator(".packet-action").waitFor({ state: "detached" });
    assert.equal(await h.locator(".role-assignments select").count(), 2);
    await advance(ap, 1);
    console.log("AP resumed");
    for (let i = 2; i < 17; i++) await advance([7, 11, 12, 16].includes(i) ? pc : ap, i);
    await pc.locator(".mission-complete").waitFor();
    console.log("17/17");
    await phase(5);
    await h.locator(".fault-controls button").filter({ hasText: /DNS/ }).click();
    await h.locator(".fault-controls .active").waitFor();
    await pc.locator(".diagnosis-mission").getByText("ページが開きません").waitFor();
    await pc.locator(".hypothesis-choices button").first().click();
    assert.equal(await pc.locator(".diagnosis-record option").count(), 0);
    await command(pc, "nslookup example.com");
    await ap.locator(".own-device dd").filter({ hasText: "有線" }).waitFor();
    await pc.locator(".own-device dd").filter({ hasText: "時間切れ" }).waitFor();
    assert.equal(await pc.locator(".diagnosis-record").count(), 1);
    assert.match(await pc.locator(".record-target").innerText(), /端末係.*example.com/);
    await shot(pc, "pc", ".diagnosis-record");
    await shot(ap, "ap", ".diagnosis-record");
    await command(ap, "ping 93.184.216.34");
    await pc.locator(".diagnosis-record option").nth(1).waitFor({ state: "attached" });
    await pc.locator(".diagnosis-record select").selectOption({ index: 1 });
    await pc.locator(".own-device dd").filter({ hasText: "時間切れ" }).waitFor();
    await share(pc);
    await ap.locator(".diagnosis-record option").first().waitFor({ state: "attached" });
    assert.equal(await ap.locator(".shared-explanation-list article").count(), 0);
    await ap.locator(".diagnosis-record select").selectOption({ index: 1 });
    await share(ap, "有線側に転送した後で名前への応答がなかった。");
    await pc.locator(".shared-explanation-list article").nth(1).waitFor();
    await shot(h, "projector", ".diagnosis-record");
    await pc.reload();
    await pc.locator(".hypothesis-choices .active").waitFor();
    await pc.locator(".shared-explanation-list .mine").waitFor();
    await h.locator(".clear-faults").click();
    await pc.locator(".diagnosis-record select").waitFor({ state: "detached" });
    assert.equal(await pc.locator(".shared-explanation-list article").count(), 0);
    // Hold the original reply while a peer fills the entire 12-entry history.
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await pc.route(origin + "/api/rooms/" + code + "/actions", async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      await held;
      await route.fulfill({ response });
    }, { times: 1 });
    const original = pc.getByLabel("コマンドを自分で入力", { exact: true });
    await original.fill("nslookup example.com");
    await original.press("Enter");
    try {
      await pc.locator(".own-device dd").filter({ hasText: "回答を受信" }).waitFor();
      await ap.locator(".diagnosis-record select").waitFor();
      for (let i = 0; i < 12; i++) await command(ap, "ping 93.184.216.34");
      await pc.locator(".diagnosis-record option").filter({ hasText: "第13回" }).waitFor({ state: "attached" });
      assert.equal(await pc.locator(".diagnosis-record option").count(), 12);
      assert.equal(await pc.locator(".diagnosis-record option").filter({hasText: "NSLOOKUP"}).count(), 0);
    } finally {
      release();
    }
    await pc.locator(".terminal-entry pre").filter({hasText: "name: example.com"}).waitFor();
    await pc.locator(".diagnosis-record").getByText(/直近12回の記録から外れ/).waitFor({timeout:10000});
    assert.equal(await pc.locator(".share-explanation-button").count(), 0);
    await command(pc, "nslookup example.com");
    await pc.locator(".diagnosis-report .evidence-label").filter({hasText:/第14回.*NSLOOKUP/}).waitFor();
    console.log("PASS own result after 12 peer probes and retry with the correct evidence");
    await share(pc, "修復後は名前への問い合わせにも応答があった。");
    await phase(6);
    const draft = pc.locator(".reflection-item textarea").last();
    await draft.fill("書きかけの振り返り");
    await h.locator(".teacher-message input").fill("記録を比べましょう");
    await h.locator(".teacher-message button").click();
    await pc.locator(".teacher-message-banner").filter({ hasText: "記録を比べましょう" }).waitFor();
    assert.equal(await draft.inputValue(), "書きかけの振り返り");
    await respond(pc);
    console.log("class done");

    // Repeat the lesson in the same room, with a student at every device.
    await phase(1);
    const team = [pc, ap];
    for (const name of ["交換係", "出口係", "名前係", "ページ係"]) {
      const late = await join(name);
      await tryRole(late, team.length);
      team.push(late);
    }
    await h.locator(".role-assignments small").filter({ hasText: "説明済み" }).nth(5).waitFor();
    await phase(4);
    await h.getByRole("button", { name: "最初から再生" }).click();
    const speakers = [0, 1, 2, 3, 4, 3, 2, 0, 3, 5, 5, 0, 0, 5, 3, 2, 0];
    for (const [i, member] of speakers.entries()) await advance(team[member], i);
    await h.locator(".mission-complete").waitFor();
    await phase(5);
    await h.locator(".fault-controls button").filter({ hasText: /ケーブル/ }).click();
    await pc.locator(".diagnosis-mission").getByText("ページが開きません").waitFor();
    await command(pc, "nslookup example.com");
    const accounts = [
      "第1回、PCで目的の応答を受け取れなかった。",
      "第1回、無線で受け取って有線へ転送した。",
      "第1回、AP側で受信したがルータ側に送れなかった。",
      "第1回、スイッチから届かなかったので直前の接続を調べたい。",
      "第1回、DNSには問い合わせが届かなかった。",
      "第1回、Webには要求が届かなかった。",
    ];
    for (const [i, p] of team.entries()) {
      const fact = p.locator(".own-device dd");
      await fact.waitFor();
      assert.match(await fact.innerText(), [/目的の応答/, /有線側に転送/, /ルータ側の送信/, /受信記録なし/, /受信記録なし/, /宛先外/][i]);
      assert.equal(await p.locator(".record-content dd > span").count(), 5);
      assert.equal(await p.locator(".shared-explanation-list article").count(), 0);
    }
    await shot(team[2], "switch", ".diagnosis-record");
    await Promise.all(team.map((p, i) => share(p, accounts[i])));
    await h.locator(".shared-explanation-list article").nth(5).waitFor();
    await team[3].locator(".shared-explanation-list article").nth(5).waitFor();
    assert.equal(await team[3].locator(".record-content dd > span").count(), 0);
    await shot(team[3], "compare", ".diagnosis-record");
    await phase(6);
    await respond(team[3]);
    console.log("PASS replay with six devices, isolated observations and concurrent reports");
    await h.close();
    for (const p of team) await p.close();
    const s = await open(390);
    await s.getByRole("tab", { name: "ひとりで学ぶ" }).click();
    await s.getByLabel("あなたの表示名").fill("個人演習");
    await s.locator("input[type=url]").fill("https://example.com/lesson");
    await s.locator(".entry-submit").click();
    for (let i = 0; i < 6; i++) await tryRole(s, i);
    await s.locator(".role-all-complete button").click();
    const next = () => s.locator(".solo-progress .primary-button").click();
    await s.locator(".topology-link.up").first().click();
    await s.locator(".topology-link.down").first().waitFor();
    await command(s, "ping 192.168.10.1");
    await s.locator(".topology-link.down").first().click();
    await share(s, "Wi-Fiを切ると出口からの返事がなくなった。");
    await next();
    await s.locator(".address-form .primary-button").click();
    await s.getByText("設定を保存できました", { exact: true }).waitFor();
    assert.equal(await s.locator(".practice-tasks .done b").count(), 0);
    await command(s, "ipconfig");
    await command(s, "ping 192.168.10.1");
    await share(s, "外部へ出るときのルータから返事が届いた。");
    await next();
    for (let i = 0; i < 17; i++) await advance(s, i);
    await s.locator(".mission-complete").waitFor();
    for (let c of ["arp -a", "nslookup example.com", "ping 93.184.216.34"]) await command(s, c);
    await share(s, "DNSの応答で得たIPアドレスから返事が来た。");
    await next();
    await s.locator(".hypothesis-choices button").first().click();
    for (let c of ["traceroute 93.184.216.34", "curl https://example.com/lesson"]) await command(s, c);
    assert.match(await s.locator(".practice-heading span").innerText(), /2 \/ 2/);
    await shot(s, "solo", ".diagnosis-record");
    await share(s, "通過したルータの記録とページ取得の記録を比べた。");
    await next();
    await respond(s);
    await shot(s, "reflection", ".reflection-form");
    console.log("solo done");
  }).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
