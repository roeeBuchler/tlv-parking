// preview only: ?do=test taps through every control and prints what failed
async function selftest() {
  const out = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
  const errs = [];
  addEventListener("error", (e) => errs.push(e.message));
  addEventListener("unhandledrejection", (e) => errs.push("rejection: " + (e.reason?.message ?? e.reason)));
  const t = async (name, act, check, ms = 350) => {
    try { await act(); await wait(ms); const r = await check(); out.push([r === true, name, r]); }
    catch (e) { out.push([false, name, "threw " + e.message]); }
  };
  const chip = (set, v) => $(`${set} m3e-filter-chip[value="${v}"]`), txt = (q) => $(q)?.textContent.trim() ?? "", url = () => location.search, eq = (a, b) => a === b || `${a} ≠ ${b}`;
  const saved = () => JSON.parse(localStorage.settings ?? "{}"), place0 = () => txt("[data-place='0']").replace("place", "");
  await t("time view", () => $("#whenBtn").click(), () => eq(txt("#vh h1"), "מתי חונים?"));
  await t("another time", () => $$("#mode m3e-button-segment")[1].click(), () => (!$("#at").hidden && url().includes("when=")) || url());
  const t0 = txt("#time");
  await t("+15", () => $("[data-step='1']").click(), () => txt("#time") !== t0 || txt("#time"));
  await t("slot 18:30", () => $("[data-time='18:30']").click(), () => eq(txt("#time"), "18:30"));
  await t("-15", () => $("[data-step='-1']").click(), () => eq(txt("#time"), "18:15"));
  await t("next month", () => $("[data-month='1']").click(), () => txt(".cal-head span").includes("ינואר") || txt(".cal-head span"));
  await t("day", () => $("[data-day='2027-01-09']").click(), () => txt("#whenTxt").includes("18:15, שעתיים") || txt("#whenTxt"));
  await t("4 hours", () => chip("#dur", 240).click(), () => (chip("#dur", 240).selected && !chip("#dur", 120).selected && url().includes("dur=240")) || url());
  await t("same length again", () => chip("#dur", 240).click(), () => (chip("#dur", 240).selected && url().includes("dur=240")) || "let go");
  await t("night pass", () => chip("#pass", "night").click(), () => (txt("#whenTxt") === "מנוי לילה" && $("#calBox").hidden && !chip("#dur", 240).selected) || txt("#whenTxt"));
  await t("pass list", () => $("#close").click(), () => (txt("#vh h1").includes("חניונים") && $$("#items [data-id]").length > 0) || txt("#vh h1"), 1200);
  await t("back to a stay", async () => { $("#whenBtn").click(); await wait(300); chip("#pass", "night").click(); }, () => txt("#whenTxt").endsWith("שעתיים") || txt("#whenTxt"));
  await t("now", () => $$("#mode m3e-button-segment")[0].click(), () => eq(txt("#whenTxt"), "עכשיו, שעתיים"));
  await t("settings", () => $("#setBtn").click(), () => eq(txt("#vh h1"), "ההגדרות שלי"));
  const res = () => $("m3e-switch[name=res]");
  await t("zone 6", () => chip("[data-pick=zone]", 6).click(), () => (saved().zone === "6" && res().checked && res().disabled) || localStorage.settings);
  await t("height", () => chip("[data-pick=h]", "2").click(), () => eq(saved().h, "2"));
  await t("walk near", () => chip("[data-pick=walk]", "near").click(), () => (saved().walk === "near" && !chip("[data-pick=walk]", "").selected) || localStorage.settings);
  await t("walk tap again", () => chip("[data-pick=walk]", "near").click(), () => (saved().walk === "" && chip("[data-pick=walk]", "").selected) || localStorage.settings);
  await t("app switch", () => $("m3e-switch[name=cp]").click(), () => (saved().cp === "1" && $("#setBtn").classList.contains("on")) || localStorage.settings);
  await t("chip text", () => 0, () => eq(txt("#setTxt"), "אזור 6, סנטרל פארק, עד 2.0 מ׳"));
  await t("moto", () => $("m3e-switch[name=moto]").click(), () => eq(saved().moto, "1"));
  await t("clear zone", () => chip("[data-pick=zone]", 6).click(), () => (saved().zone === "" && !res().disabled) || localStorage.settings);
  await t("ev filter", () => $("m3e-switch[name=ev]").click(), () => (url().includes("ev=1") && saved().ev === "1" && txt("#setTxt").startsWith("טעינה") && $("#setBtn").classList.contains("on")) || txt("#setTxt"), 1000);
  await t("covered", () => $("m3e-switch[name=cov]").click(), () => (url().includes("cov=1") && txt("#setTxt").startsWith("טעינה, מקורה")) || txt("#setTxt"), 1000);
  await t("filtered list", () => $("#close").click(), () => (+txt("#vh h1").match(/\d+/)?.[0] < 100) || txt("#vh h1"), 800);
  await t("filters off", async () => { $("#setBtn").click(); await wait(400); $("m3e-switch[name=ev]").click(); await wait(300); $("m3e-switch[name=cov]").click(); }, () => (!/ev=1|cov=1/.test(url()) && saved().ev === "" && !txt("#setTxt").includes("טעינה")) || url(), 1000);
  await t("bad search", () => { $("#q").value = "qqqxxzz"; $("#search").requestSubmit(); }, () => $("#toast").classList.contains("on") || "no toast", 3500);
  await t("search", () => { $("#q").value = "דיזנגוף"; $("#search").requestSubmit(); }, () => (txt("#vh h1").startsWith("חניה ליד") && !!$(".best") && !!$(".street")) || txt("#vh h1"), 3500);
  let alt;
  await t("alternative", () => { alt = $("[data-alt]")?.textContent; $("[data-alt]")?.click(); }, () => (alt ? eq(txt("#vh h1"), `חניה ליד ${alt}`) : "none offered"), 2500);
  await t("save place signed out", () => $("#savePlace").click(), () => eq(txt("#vh h1"), "החשבון שלי"));
  const signIn = () => $("#auth m3e-button[type=submit]").click();
  await t("empty form", signIn, () => eq(txt("#vh h1"), "החשבון שלי"));
  await t("wrong password", () => { $("#f-username").value = "roee"; $("#f-password").value = "wrongpass"; signIn(); }, () => txt("#err").includes("שגויים") || txt("#err"));
  await t("sign in", () => { $("#f-password").value = "rightpass"; signIn(); }, () => eq(txt("#vh h1"), "שלום, roee"));
  await t("add place", () => { $("#f-q").value = "דיזנגוף 50"; $("#addPlace m3e-button").click(); }, () => eq(place0(), "דיזנגוף 50"), 2500);
  await t("rename", async () => { $("[data-rename]").click(); await wait(500); $("#askI").value = "בית"; $("#askOk").click(); }, () => eq(place0(), "בית"), 1200);
  await t("go to place", () => $("[data-place]").click(), () => (txt("#vh h1").endsWith("בית") && txt("#vb").includes("שמור")) || txt("#vh h1"), 2500);
  await t("open lot", () => $("#items [data-id]").click(), () => (url().includes("lot=") && !!$(".hero .price") && !!$("#near m3e-filter-chip")) || url(), 1500);
  await t("tick favourite", () => $("#near m3e-filter-chip").click(), () => $("#near m3e-filter-chip").selected || "not on");
  await t("copy link", () => $("#share").click(), () => $("#toast").classList.contains("on") || "no toast");
  await t("time from lot", () => $("[data-when]").click(), () => eq(txt("#vh h1"), "מתי חונים?"));
  await t("account lots", () => $("#meBtn").click(), () => eq($$(".fav.lot").length, 1));
  await t("cancel delete", async () => { $("[data-del]").click(); await wait(500); $("#askNo").click(); }, () => eq($$("[data-place]").length, 1), 800);
  await t("unpin", () => $("[data-unpin]").click(), () => eq($$(".fav.lot").length, 0), 600);
  await t("delete", async () => { $("[data-del]").click(); await wait(500); $("#askOk").click(); }, () => eq($$("[data-place]").length, 0), 1000);
  await t("sign out", () => $("#logout").click(), () => eq(txt("#vh h1"), "החשבון שלי"));
  localStorage.removeItem("settings");
  const bad = out.filter((x) => !x[0]);
  document.title = `${out.length - bad.length} of ${out.length} ok`;
  document.body.innerHTML = '<pre id="r" dir="ltr" style="height:100vh;overflow:auto;margin:0;padding:12px;font:13px/1.5 monospace;white-space:pre-wrap"></pre>';
  document.getElementById("r").textContent = [document.title, ...bad.map((x) => `${x[1]}: ${x[2]}`), "errors: " + ([...new Set(errs)].join(" | ") || "none")].join("\n");
}
