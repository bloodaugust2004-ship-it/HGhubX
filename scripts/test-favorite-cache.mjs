import assert from "node:assert/strict";
import { access, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { installFixture } from "./fixtures/app-ui.mjs";

// #386 回归：「我的-收藏」详情快照。
// 场景 A：无快照冷启动仍按 6 条一批拉全量（旧代码 hydration 可能跑两轮，故按去重 id 覆盖断言），
//         并把紧凑详情落盘到 hghubx_favorite_details_v1。
// 场景 B：有快照热启动时扣住全部 api_video 响应（invoke 已发出但不 resolve），
//         6 张卡必须在「0 个响应已送达」时渲染——确定性证明画卡不依赖重验结果，无微任务竞态。
//         随后放行响应，后台重验须去重覆盖全部 6 个 id（hydration 可能跑两轮，按去重断言），快照保持完整。
// 场景 C：响应仍被扣住时筛选计数（不限/未看完/已看完/连载中/已完结）已全部就绪。
const SNAPSHOT_KEY = "hghubx_favorite_details_v1";
const FAV_IDS = [1, 2, 3, 4, 5, 6];
const root = fileURLToPath(new URL("../", import.meta.url));
const output = new URL("../test-results/favorite-cache/", import.meta.url);
await mkdir(output, { recursive: true });
const rows = [
  [1, "更新一", false, "2026-11-23T10:00:00Z"], [2, "完结二", true, "2026-11-22T10:00:00Z"],
  [3, "更新三", false, "2026-11-21T10:00:00Z"], [4, "完结四", true, "2026-11-20T10:00:00Z"],
  [5, "更新五", false, "2026-11-19T10:00:00Z"], [6, "完结六", true, "2026-11-18T10:00:00Z"],
].map(([id, title, is_finished, updated_at]) => {
  const total = id === 2 ? 10 : 12;
  return {
    id, title, is_finished, updated_at,
    cover: `https://fixture.invalid/poster/${id}`,
    cover_fallbacks: [`https://fixture.invalid/poster-alt/${id}`],
    tags: ["都市", "剧情"], score: 8.1,
    episode_count: total, total_episodes: total, hot: 1000,
    counts: { collect: 1, comment: 1, hot: 1, like: 1 },
    author: { id: 1, name: "作者" }, description: "fixture",
    video_url: `https://fixture.invalid/play/${id}.m3u8`,
    episodes: Array.from({ length: total }, (_, i) => ({ ep_num: i + 1, title: `第${i + 1}集`, duration: 180, status: 1 })),
  };
});
let vite, browser;
try {
  vite = await createServer({ root, server: { host: "127.0.0.1", port: 0, strictPort: false } });
  await vite.listen();
  const origin = vite.resolvedUrls.local[0];
  let executablePath = process.env.BROWSER_EXECUTABLE;
  for (const candidate of ["/opt/browser/chrome", "/usr/local/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"]) {
    if (!executablePath && await access(candidate).then(() => true, () => false)) executablePath = candidate;
  }
  browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36" });
  await context.addInitScript(installFixture, { theme: "dark", titles: rows.map(r => r.title) });
  // 与 test-favorite-status-counts.mjs 相同的可预测进度：未看完 2（id1/id2）、已看完 4。
  await context.addInitScript(() => {
    const raw = JSON.parse(localStorage.getItem("hghubx_app_v1") || "{}");
    raw.favEpCounts = { 1: 10, 3: 12, 5: 12 };
    raw.history = [
      { id: 1, ep: 3, t: 55, dur: 180, at: 1 }, { id: 2, ep: 2, t: 10, dur: 180, at: 2 },
      { id: 3, ep: 12, t: 180, dur: 180, at: 3 }, { id: 4, ep: 12, t: 180, dur: 180, at: 4 },
      { id: 5, ep: 12, t: 180, dur: 180, at: 5 }, { id: 6, ep: 12, t: 180, dur: 180, at: 6 },
    ];
    localStorage.setItem("hghubx_app_v1", JSON.stringify(raw));
  });
  await context.addInitScript((details) => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    // init script 每次页面加载重跑：计数天然按加载分桶，reload 后自动清零。
    window.__videoCalls = [];
    window.__videoResponses = 0;
    // 热启动阶段（localStorage 标记）扣住 api_video 响应：调用照常记录，
    // 但 promise 挂起直到测试显式放行。卡片若依赖重验结果就永远画不出来。
    const hold = localStorage.getItem("__test_hold_video_responses") === "1";
    let released = !hold;
    const pending = [];
    window.__releaseVideoResponses = () => {
      released = true;
      for (const resolve of pending.splice(0)) resolve();
    };
    window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === "api_video") {
        window.__videoCalls.push(args.id);
        const row = details.find(item => item.id === args.id);
        if (row) {
          if (!released) await new Promise(resolve => pending.push(resolve));
          window.__videoResponses += 1;
          return row;
        }
      }
      return invoke(command, args);
    };
  }, rows);
  const page = await context.newPage();
  await page.route("**/*", route => new URL(route.request().url()).origin === new URL(origin).origin ? route.continue() : route.abort());

  const normalize = async locator => (await locator.innerText()).replace(/\s+/g, " ").trim();
  const waitCards = count => page.waitForFunction(n => document.querySelectorAll(".ios-poster-title").length === n, count);
  const filterButton = page.locator("[data-favorite-filter-trigger]");
  const filterMenu = page.getByRole("menu", { name: "收藏筛选" });
  const filterOption = (axis, value) => page.locator(`[data-favorite-${axis}-filter-option="${value}"]`);
  const openFilter = async () => {
    if (!(await filterMenu.count())) await filterButton.click();
    await filterMenu.waitFor();
  };
  const closeFilter = async () => {
    await page.getByRole("button", { name: "完成" }).click();
    await filterMenu.waitFor({ state: "detached" });
  };
  const readSnapshot = () => page.evaluate(key => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, SNAPSHOT_KEY);
  const videoCallIds = () => page.evaluate(() => window.__videoCalls.slice());
  const assertCoversFavorites = (ids, stage) => {
    assert.ok(ids.length >= FAV_IDS.length, `${stage}: expected at least 6 api_video calls, got ${ids.length}`);
    assert.deepEqual([...new Set(ids)].sort((a, b) => a - b), FAV_IDS,
      `${stage}: api_video calls must cover exactly the favorite ids`);
  };
  const assertCompactBucket = (snapshot, stage) => {
    assert.ok(snapshot, `${stage}: localStorage ${SNAPSHOT_KEY} snapshot must exist (#386)`);
    assert.equal(snapshot.version, 1, `${stage}: snapshot version must be 1`);
    const bucket = snapshot.sources?.["fixture-source"];
    assert.ok(bucket, `${stage}: snapshot must bucket details under sources["fixture-source"]`);
    assert.deepEqual(Object.keys(bucket.videos).map(Number).sort((a, b) => a - b), FAV_IDS,
      `${stage}: snapshot must contain all 6 favorite ids`);
    for (const id of FAV_IDS) {
      const entry = bucket.videos[String(id)];
      assert.equal(entry.id, id);
      assert.equal(entry.title, rows[id - 1].title, `${stage}: snapshot entry ${id} keeps title`);
      for (const field of ["episode_count", "is_finished", "episodes"]) {
        assert.ok(field in entry, `${stage}: snapshot entry ${id} keeps ${field}`);
      }
      assert.ok(Array.isArray(entry.episodes), `${stage}: snapshot entry ${id} episodes is a list`);
      for (const ep of entry.episodes) {
        assert.ok(Number(ep.ep_num) >= 1, `${stage}: snapshot entry ${id} episodes keep ep_num`);
      }
      for (const field of ["video_url", "description", "author"]) {
        assert.ok(!(field in entry), `${stage}: snapshot entry ${id} must not persist ${field}`);
      }
    }
  };

  // 场景 A：冷启动无快照 —— 仍全量重验 6 条收藏，并落盘紧凑快照。
  await page.goto(new URL("/tests/ui-feedback.html", origin).href, { waitUntil: "networkidle" });
  await page.locator(".ios-page-body").waitFor();
  await waitCards(6);
  assertCoversFavorites(await videoCallIds(), "cold start");
  // 落盘有 ≤150ms 节流：等一个有界写入窗口后严格断言（不是失败重试）。
  await page.waitForFunction(key => localStorage.getItem(key) !== null, SNAPSHOT_KEY, { timeout: 5000 }).catch(() => {});
  assertCompactBucket(await readSnapshot(), "cold start");
  await page.screenshot({ path: fileURLToPath(new URL("01-cold-start.png", output)), animations: "disabled" });

  // 场景 B：热启动有快照（同一 context reload，localStorage 保留）。
  // 扣住全部 api_video 响应后，6 张卡仍须渲染：严格断言送达响应数 ===0。
  await page.evaluate(() => localStorage.setItem("__test_hold_video_responses", "1"));
  await page.reload({ waitUntil: "commit" });
  await page.waitForFunction(() => document.querySelectorAll(".ios-poster-title").length === 6, null, { timeout: 10000 })
    .catch(() => {});
  assert.equal(await page.locator(".ios-poster-title").count(), 6,
    "warm start must render all 6 snapshot cards while every api_video response is withheld");
  assert.equal(await page.evaluate(() => window.__videoResponses), 0,
    "snapshot cards must not depend on any api_video response");
  await page.screenshot({ path: fileURLToPath(new URL("02-warm-first-cards.png", output)), animations: "disabled" });

  // 场景 C：响应仍被扣住，筛选计数已全部来自快照（未看完 2 / 已看完 4，与 favorite-status 同一进度覆盖）。
  await openFilter();
  assert.equal(await normalize(filterOption("watch", "all")), "不限 6");
  assert.equal(await normalize(filterOption("watch", "watching")), "未看完 2");
  assert.equal(await normalize(filterOption("watch", "watched")), "已看完 4");
  assert.equal(await normalize(filterOption("series", "all")), "不限 6");
  assert.equal(await normalize(filterOption("series", "ongoing")), "连载中 3");
  assert.equal(await normalize(filterOption("series", "finished")), "已完结 3");
  await page.screenshot({ path: fileURLToPath(new URL("03-warm-filter-counts.png", output)), animations: "disabled" });
  await closeFilter();
  assert.equal(await page.evaluate(() => window.__videoResponses), 0,
    "filter counts must come from the snapshot, not from revalidation responses");

  // 场景 B 收尾：放行响应，后台重验须去重覆盖全部 6 条（两轮 hydration 共 12 个响应），快照保持完整。
  await page.evaluate(() => window.__releaseVideoResponses());
  await page.waitForFunction((n) => {
    const ids = new Set(window.__videoCalls);
    return ids.size === n && window.__videoResponses >= window.__videoCalls.length;
  }, FAV_IDS.length, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__videoResponses >= window.__videoCalls.length), true,
    "every issued api_video call must settle after release");
  assertCoversFavorites(await videoCallIds(), "warm start background revalidation");
  await waitCards(6);
  assertCompactBucket(await readSnapshot(), "after background revalidation");
  await page.screenshot({ path: fileURLToPath(new URL("04-revalidated.png", output)), animations: "disabled" });

  console.log("PASS: favorite details snapshot renders instantly on cold start and revalidates in background");
} catch (error) {
  console.error(error); process.exitCode = 1;
} finally {
  await browser?.close(); await vite?.close();
}
