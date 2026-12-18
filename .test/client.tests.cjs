// One entry per finding in REVIEW.md that has a browser-side part.
module.exports = {
  async C1_offline_edits_are_uploaded_later({ newDevice, ok, serverHas }) {
    const pg = await newDevice();
    await pg.evaluate(() => syncNow());
    await pg.evaluate(() => { S.dumps.unshift({ id: "plane", text: "pages written on a plane", created: Date.now(), words: 5 }); saveLocal(); });
    await pg.route("**/api/sync", (r) => r.abort());               // offline
    await pg.evaluate(() => syncNow());
    ok("C1 failed sync reports an error", !!(await pg.evaluate(() => SYNC.err)));
    await pg.unroute("**/api/sync");                               // back online
    await pg.evaluate(() => syncNow());
    ok("C1 offline pages reach the server once back online", !!(await serverHas("dumps", "plane")));
    await pg.evaluate(() => { S.dumps = S.dumps.filter((d) => d.id !== "plane"); saveLocal(); });
    await pg.route("**/api/sync", (r) => r.abort());
    await pg.evaluate(() => syncNow());
    await pg.unroute("**/api/sync");
    await pg.evaluate(() => syncNow());
    const it = await serverHas("dumps", "plane");
    ok("C1 an offline delete also reaches the server", it && it.item.deleted === true);
    await pg.context().close();
  },
};
module.exports.C3_big_library_uploads_completely = async ({ newDevice, ok, pull }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { for (let i = 0; i < 1300; i++) S.sessions.push({ id: "big" + i, notes: "x", startedAt: Date.now() - i, minutes: 10 }); saveLocal(); return syncNow(); });
  const n = (await pull()).items.filter((x) => x.item.id.startsWith("big")).length;
  ok("C3 all 1300 items reach the server", n === 1300, n);
  ok("C3 sync reports no error", !(await pg.evaluate(() => SYNC.err)), await pg.evaluate(() => SYNC.err));
  await pg.context().close();
};
module.exports.C2_wiped_device_does_not_delete_everything = async ({ newDevice, ok, pull }) => {
  const a = await newDevice();
  await a.evaluate(() => { for (let i = 0; i < 30; i++) S.sparks.push({ id: "keep" + i, text: "spark " + i, created: Date.now() - i }); saveLocal(); return syncNow(); });
  // the device loses its data but keeps its sync state (corrupt save, bug, partial clear)
  await a.evaluate(() => { S.sparks = []; saveLocal(); return syncNow(); });
  const live = (await pull()).items.filter((x) => x.item.id.startsWith("keep") && !x.item.deleted).length;
  ok("C2 the server still has all 30 sparks", live === 30, live);
  ok("C2 the wiped device gets them back", (await a.evaluate(() => S.sparks.filter((s) => s.id.startsWith("keep")).length)) === 30);
  ok("C2 the device warns about held-back deletions", /deletion/i.test(await a.evaluate(() => SYNC.warn || "")));
  // a normal, small delete still goes through
  await a.evaluate(() => { S.sparks = S.sparks.filter((s) => s.id !== "keep1"); saveLocal(); return syncNow(); });
  const k1 = (await pull()).items.find((x) => x.item.id === "keep1");
  ok("C2 a single delete still syncs", k1 && k1.item.deleted === true);
  await a.context().close();
};
module.exports.H1_device_with_wrong_clock_uses_server_time = async ({ newDevice, ok, pull }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { const real = Date.now; Date.now = () => real() + 86400000; }); // clock a day ahead
  await pg.evaluate(() => syncNow());                                                       // learns the server time
  await pg.evaluate(() => { S.sparks.unshift({ id: "skewed", text: "written with a bad clock", created: Date.now() }); saveLocal(); return syncNow(); });
  const it = (await pull()).items.find((x) => x.item.id === "skewed");
  ok("H1 the server copy is not stamped a day ahead", it && Math.abs(it.item.updated - Date.now()) < 60000, it && (it.item.updated - Date.now()));
  const local = await pg.evaluate(() => S.sparks.find((s) => s.id === "skewed").updated);
  ok("H1 the device's own copy is stamped with server time too", Math.abs(local - Date.now()) < 5000, local - Date.now());
  await pg.context().close();
};
const post = (body) => fetch("http://localhost:8800/api/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "secret-code", since: Date.now(), ...body }) }).then((r) => r.json());
module.exports.M3_rejected_push_adopts_the_server_version = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.sparks.unshift({ id: "contested", text: "v1", created: Date.now() }); saveLocal(); return syncNow(); });
  // another device writes a newer version that this device has already "seen past" (its since is later)
  await post({ push: [{ coll: "sparks", item: { id: "contested", text: "newer elsewhere", created: Date.now(), updated: Date.now() + 9000 } }] });
  await pg.evaluate(() => { SYNC.since = Date.now() + 60000; saveSync(); });
  await pg.evaluate(() => { S.sparks.find((s) => s.id === "contested").text = "older local edit"; saveLocal(); return syncNow(); });
  ok("M3 the device adopts the server's newer version", (await pg.evaluate(() => S.sparks.find((s) => s.id === "contested").text)) === "newer elsewhere");
  await pg.context().close();
};
module.exports.M2_typing_during_a_sync_is_not_overwritten = async ({ newDevice, ok, pull }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.sparks.unshift({ id: "typing", text: "first", created: Date.now() }); saveLocal(); return syncNow(); });
  await pg.route("**/api/sync", async (r) => { await new Promise((x) => setTimeout(x, 400)); r.continue(); }); // slow network
  await pg.evaluate(() => { S.sparks.find((s) => s.id === "typing").text = "second"; saveLocal(); window.__p = syncNow(); });
  await pg.evaluate(() => { S.sparks.find((s) => s.id === "typing").text = "third, typed while syncing"; saveLocal(); return window.__p; });
  await pg.unroute("**/api/sync");
  ok("M2 text typed during the sync survives the echo", (await pg.evaluate(() => S.sparks.find((s) => s.id === "typing").text)) === "third, typed while syncing");
  await pg.evaluate(() => syncNow());
  const it = (await pull()).items.find((x) => x.item.id === "typing");
  ok("M2 and it reaches the server on the next sync", it && it.item.text === "third, typed while syncing", it && it.item.text);
  await pg.context().close();
};
module.exports.M1_deleted_follow_up_stays_deleted = async ({ newDevice, ok, pull }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.sparks.unshift({ id: "fu", text: "root", created: Date.now(), thread: [{ id: "f1", text: "keep", created: 1 }, { id: "f2", text: "drop", created: 2 }] }); saveLocal(); return syncNow(); });
  await pg.evaluate(() => { S.ui.view = "sparks"; render(); openSpark("fu"); });
  await pg.click('[data-fudel="f2"]');
  await pg.evaluate(() => syncNow());
  const it = (await pull()).items.find((x) => x.item.id === "fu");
  ok("M1 a follow-up deleted in the app stays deleted after the server merge", it && it.item.thread.length === 1 && it.item.thread[0].id === "f1", it && it.item.thread.map((x) => x.id));
  await pg.context().close();
};
module.exports.M4_failing_classify_backs_off = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  let calls = 0;
  await pg.route("**/api/classify", (r) => { calls++; r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"server error"}' }); });
  await pg.evaluate(() => { S.sparks.unshift({ id: "uncl", text: "please sort me", created: Date.now() }); saveLocal(); SYNC.ai = true; classifyPending(); });
  await pg.waitForTimeout(5000);
  ok("M4 a failing classify is not retried every 1.5 s", calls <= 1, calls + " calls in 5 s");
  await pg.evaluate(() => classifyPending());                       // what every sync does
  ok("M4 the once-a-minute sync doesn't bypass the backoff", calls <= 1, calls);
  // after 3 failed attempts a spark is given up on
  await pg.evaluate(async () => { for (let i = 0; i < 3; i++) { CLASSIFY_NEXT = 0; clearTimeout(CLASSIFY_TIMER); await classifyPending(); } });
  ok("M4 a spark is given up after 3 failed attempts", await pg.evaluate(() => { const s = S.sparks.find((x) => x.id === "uncl"); return s.classified === true && s.classifyTries >= 3; }));
  await pg.unroute("**/api/classify");
  await pg.context().close();
};
module.exports.L2_only_web_links_are_rendered = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.sparks.unshift({ id: "lnk", text: "see this", created: Date.now(), links: ["javascript:alert(document.cookie)", " JaVaScRiPt:alert(1)", "data:text/html,x", "https://ok.example/page"] }); saveLocal(); S.ui.view = "sparks"; S.ui.sparkQ = ""; S.ui.shelf = "all"; render(); });
  const card = await pg.$$eval('.spark[data-id="lnk"] a', (a) => a.map((x) => x.getAttribute("href")));
  await pg.evaluate(() => openSpark("lnk"));
  const sheet = await pg.$$eval(".sdlinks a", (a) => a.map((x) => x.getAttribute("href")));
  ok("L2 a card renders only http(s) links", card.length === 1 && card[0] === "https://ok.example/page", JSON.stringify(card));
  ok("L2 the spark sheet renders only http(s) links", sheet.length === 1 && sheet[0] === "https://ok.example/page", JSON.stringify(sheet));
  await pg.context().close();
};
module.exports.capture_box_tags_and_project_filter = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.sparks = []; newProject("Naming"); S.ui.view = "sparks"; render(); });
  await pg.click("#cap"); await pg.keyboard.type("Pedicure for #hikers"); await pg.keyboard.press("Shift+Enter"); await pg.keyboard.type("#feet #ooh");
  await pg.click("#capkeep"); await pg.waitForTimeout(400);
  const sp = await pg.evaluate(() => S.sparks[0]);
  ok("capture: Keep button saves, #tags become tags, a tags-only line is dropped", sp && sp.text === "Pedicure for #hikers" && sp.tags.join() === "hikers,feet,ooh", JSON.stringify(sp && [sp.text, sp.tags]));
  await pg.click("#cap"); await pg.keyboard.type("Last child");
  await pg.click("#capproj"); await pg.click('.picktile:has-text("Naming")');
  ok("capture: draft survives the project picker", (await pg.inputValue("#cap")) === "Last child");
  await pg.click("#capkeep"); await pg.waitForTimeout(400);
  await pg.selectOption("#projsel", { label: "Naming" }); await pg.waitForTimeout(200);
  ok("project filter shows only that project's sparks", (await pg.$$("#sparkres .spark")).length === 1);
  await pg.evaluate(() => { S.ui.sparkProj = null; saveLocal(); });
  await pg.context().close();
};
module.exports.why_note_and_facets = async ({ newDevice, ok, pull }) => {
  const pg = await newDevice();
  let sent = null;
  await pg.route("**/api/classify", async (r) => {
    sent = JSON.parse(r.request().postData());
    const it = sent.items[0];
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ results: [{ id: it.id, kind: "idea", title: "Slowest man for time-lapse", tags: ["video"],
      facets: { tone: ["funny", "absurd"], brands: ["Apple"], categories: ["tech"], products: ["time-lapse"], themes: ["slowness"], formats: ["social video"] } }] }) });
  });
  await pg.evaluate(() => { S.sparks.unshift({ id: "slow", text: "Homem mais lento do mundo pra promover timelapse\nhttps://youtube.com/shorts/LLgiPER4ctk", created: Date.now(), tags: [], classified: true }); saveLocal(); SYNC.ai = true; saveSync(); S.ui.view = "sparks"; S.ui.sparkQ = ""; S.ui.sparkTag = null; S.ui.sparkProj = null; render(); });
  await pg.click('.spark[data-id="slow"] .t');
  ok("why: the sheet invites you to write why", !!(await pg.$(".sdnoteinvite")));
  await pg.click("#sdnotego");
  ok("why: opens the writing canvas with the spark as context", (await pg.textContent(".notectx")).includes("Homem mais lento"));
  ok("why: the writing fades and has the lock switch, like pages", await pg.$eval("#rtext", (t) => t.classList.contains("fading")) && !!(await pg.$("#clock")));
  await pg.click("#rtext");
  await pg.keyboard.type("a guy who is the slowest person on earth, so funny for time lapse. would work for apple #floors");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(1500);
  const s = await pg.evaluate(() => S.sparks.find((x) => x.id === "slow"));
  ok("why: the note is saved on the spark", s.note.startsWith("a guy who is the slowest"));
  ok("why: #tags in the note become tags", (s.tags || []).includes("floors"), JSON.stringify(s.tags));
  ok("why: the AI gets the note separately", sent && sent.items[0].note.includes("slowest person") && !sent.items[0].text.includes("slowest person"));
  ok("why: facets are stored", s.facets && s.facets.brands[0] === "Apple" && s.facets.tone.length === 2, JSON.stringify(s.facets));
  ok("why: back on the spark sheet, the note and facets show", (await pg.textContent(".sdnotet")).includes("slowest") && (await pg.$$(".fchip")).length === 7);
  await pg.click('.fchip:has-text("Apple")');
  ok("why: tapping a facet searches for it", (await pg.inputValue("#sq")) === "Apple" && (await pg.$$('#sparkres .spark[data-id="slow"]')).length === 1);
  ok("why: the card shows the note and facets", (await pg.textContent('.spark[data-id="slow"] .snote')).includes("slowest") && (await pg.$$('.spark[data-id="slow"] .sfacets span')).length >= 2);
  await pg.evaluate(() => syncNow());
  const srv = (await pull()).items.find((x) => x.item.id === "slow");
  ok("why: the note and facets sync", srv && srv.item.note.includes("slowest") && srv.item.facets.brands[0] === "Apple");
  await pg.screenshot({ path: "/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/why-card.png" });
  await pg.evaluate(() => { S.ui.sparkQ = ""; saveLocal(); });
  await pg.unroute("**/api/classify");
  await pg.context().close();
};
module.exports.backup_restore = async ({ newDevice, ok }) => {
  // the old address: a spark, a page, a draft and non-default settings, none of it synced
  const a = await newDevice();
  await a.evaluate(() => { SYNC.code = ""; saveSync();
    S.sparks.unshift({ id: "bk1", text: "old idea", created: 1000, updated: 1000 }, { id: "bk2", text: "edited here later", created: 1000, updated: 1000 });
    S.dumps.unshift({ id: "bkd", text: "an old page", created: 2000, words: 3 });
    S.dumpDraft = { text: "half a page", startedAt: 3000 }; S.settings.theme = "clean"; S.settings.typingVol = 0.2; saveLocal();
    S.ui.view = "sparks"; render(); });
  await a.click("#morebtn"); await a.click("#backupbtn");
  const [dl] = await Promise.all([a.waitForEvent("download"), a.click("#bkgo")]);
  const file = "/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/spark-backup-test.json";
  await dl.saveAs(file);
  ok("backup: the file is named spark-backup-<date>.json", /^spark-backup-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await a.context().close();
  // the new address: its own spark, a newer copy of bk2 and its own draft
  const b = await newDevice();
  await b.evaluate(() => { SYNC.code = ""; saveSync();
    S.sparks.unshift({ id: "new1", text: "written on the new address", created: 5000, updated: 5000 }, { id: "bk2", text: "edited on the new address", created: 1000, updated: 9000 });
    S.dumpDraft = { text: "today's draft", startedAt: 6000 }; saveLocal(); S.ui.view = "sparks"; render(); });
  await b.click("#morebtn"); await b.click("#backupbtn");
  await b.setInputFiles("#bkfile", file);
  await b.waitForTimeout(500);
  const s = await b.evaluate(() => ({ sparks: S.sparks.map((x) => x.id + ":" + x.text), dumps: S.dumps.map((d) => d.title || d.text), draft: S.dumpDraft.text, theme: S.settings.theme, vol: S.settings.typingVol,
    stored: JSON.parse(localStorage.getItem("spark_v1")).sparks.length }));
  ok("restore: sparks from the backup are added", s.sparks.includes("bk1:old idea"), JSON.stringify(s.sparks));
  ok("restore: sparks written here are kept", s.sparks.includes("new1:written on the new address"));
  ok("restore: the newer copy wins", s.sparks.includes("bk2:edited on the new address") && !s.sparks.includes("bk2:edited here later"));
  ok("restore: pages come back", s.dumps.includes("an old page"));
  ok("restore: the old draft is kept as a page, today's draft stays", s.dumps.includes("Recovered draft") && s.draft === "today's draft", JSON.stringify(s.dumps));
  ok("restore: settings come from the backup", s.theme === "clean" && s.vol === 0.2);
  ok("restore: saved to the device", s.stored === s.sparks.length);
  await b.click("#morebtn"); await b.click("#backupbtn"); await b.setInputFiles("#bkfile", file); await b.waitForTimeout(500);
  ok("restore: restoring twice adds nothing", (await b.evaluate(() => S.sparks.length)) === s.sparks.length && (await b.evaluate(() => S.dumps.filter((d) => d.title === "Recovered draft").length)) === 1);
  await b.context().close();
};
module.exports.restore_pages_txt = async ({ newDevice, ok }) => {
  for (const locale of ["en-US", "pt-BR"]) {
    // the old address's only export: morning pages as .txt, dates written in the device's own locale
    const a = await newDevice({ locale });
    await a.evaluate(() => { SYNC.code = ""; saveSync();
      S.dumps = [{ id: "t1", text: "first page\n\nwith a blank line", created: new Date(2026, 9, 3, 7, 5).getTime(), words: 6 },
        { id: "t2", text: "second page", created: new Date(2026, 9, 21, 19, 40).getTime(), words: 2 }]; saveLocal(); });
    const [dl] = await Promise.all([a.waitForEvent("download"), a.evaluate(() => exportDumps())]);
    const file = `/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/pages-${locale}.txt`;
    await dl.saveAs(file); await a.context().close();
    const b = await newDevice({ locale });
    await b.evaluate(() => { SYNC.code = ""; saveSync(); S.dumps = [{ id: "keep", text: "second page", created: 1, words: 2 }]; saveLocal(); S.ui.view = "sparks"; render(); });
    await b.click("#morebtn"); await b.click("#backupbtn"); await b.setInputFiles("#bkfile", file); await b.waitForTimeout(400);
    const d = await b.evaluate(() => S.dumps.map((x) => [x.text, new Date(x.created).toISOString().slice(0, 16)]));
    const first = d.find((x) => x[0].startsWith("first page"));
    ok(`restore .txt (${locale}): the missing page comes back with its text`, first && first[0] === "first page\n\nwith a blank line", JSON.stringify(d));
    ok(`restore .txt (${locale}): with its date`, first && first[1] === new Date(2026, 9, 3, 7, 5).toISOString().slice(0, 16), first && first[1]);
    ok(`restore .txt (${locale}): a page already here isn't doubled`, d.filter((x) => x[0] === "second page").length === 1);
    await b.click("#morebtn"); await b.click("#backupbtn"); await b.setInputFiles("#bkfile", file); await b.waitForTimeout(300);
    ok(`restore .txt (${locale}): restoring again says it's all here`, (await b.textContent("#bkres")).includes("already here"));
    await b.context().close();
  }
};
module.exports.template_energy_reset = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.evaluate(() => { S.ui.view = "desk"; render(); });
  await pg.click("#tplbtn");
  ok("template: the picker lists Energy reset", (await pg.textContent(".sheet")).includes("Energy reset"));
  await pg.click('[data-tpl="energy"]');
  const today = await pg.evaluate(() => new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }));
  ok("template: titled Energy Reset — <today>", (await pg.textContent("#sname")) === "Energy Reset — " + today, await pg.textContent("#sname"));
  ok("template: the four zones are buttons with their descriptions", (await pg.$$("[data-zone]")).length === 4 && (await pg.textContent('[data-zone="reacting"]')).includes("stressed, irritable"));
  ok("template: all 8 questions, each with its own answer box", (await pg.$$(".tplq")).length === 8 && (await pg.$$("textarea.tpla")).length === 8);
  ok("template: the questions can't be edited", await pg.$$eval(".tplq", (qs) => qs.every((q) => !q.isContentEditable && !q.closest("textarea"))));
  ok("template: the cursor waits on the first empty answer", await pg.evaluate(() => document.activeElement.dataset.a === "0"));
  ok("template: no lock switch", !(await pg.$("#clock")));
  await pg.click('[data-zone="reacting"]');
  ok("template: picking a zone fills the line", (await pg.textContent("#tplzline")).startsWith("I'm in the Reacting zone right now"));
  await pg.click('[data-zone="thriving"]');
  ok("template: only one zone at a time", (await pg.$$(".tplzone.on")).length === 1 && (await pg.textContent("#tplzline")).includes("Thriving"));
  await pg.click('textarea[data-a="2"]'); await pg.keyboard.type("Shrink it: one slide, not a deck.");
  await pg.screenshot({ path: "/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/tpl-desktop.png" });
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(300);
  ok("template: leaving doesn't ask for a title (it has one)", !(await pg.$("#titlein")));
  const e = await pg.evaluate(() => S.sessions.find((x) => x.template === "energy"));
  ok("template: saved as an entry with the zone and the answer", e && e.zone === "thriving" && e.answers[2] === "Shrink it: one slide, not a deck." && e.untimed);
  ok("template: its text reads as the zone and the answered questions", e.notes === "I'm in the Thriving zone right now, and it's normal to move through zones. It's information, not a grade.\n\nKill it, shrink it, or keep it?\nShrink it: one slide, not a deck.", JSON.stringify(e.notes));
  await pg.evaluate((id) => openReview("session", id), e.id);
  ok("template: opening it again shows the form with the answer", (await pg.inputValue('textarea[data-a="2"]')) === "Shrink it: one slide, not a deck." && (await pg.$$('.tplzone.on[data-zone="thriving"]')).length === 1);
  await pg.keyboard.press("Escape"); await pg.evaluate(() => closeSheet());
  const n = await pg.evaluate(() => S.sessions.length);
  await pg.evaluate(() => { S.ui.view = "desk"; render(); });
  await pg.click("#tplbtn"); await pg.click('[data-tpl="energy"]'); await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  ok("template: an untouched one is dropped, like an empty entry", (await pg.evaluate(() => S.sessions.length)) === n);
  await pg.evaluate(() => { S.projects.push({ id: "pt", name: "Deck", created: Date.now() }); S.ui.view = "project"; S.ui.projectId = "pt"; saveLocal(); render(); });
  await pg.click("#ptplbtn"); await pg.click('[data-tpl="energy"]');
  await pg.click('textarea[data-a="0"]'); await pg.keyboard.type("Because it's mine");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  ok("template: from a project page it lands in that project", (await pg.evaluate(() => S.sessions[0].projectId)) === "pt");
  await pg.context().close();
};
module.exports.desk_history_redesign = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  const shot = (n) => pg.screenshot({ path: `/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/${n}.png`, fullPage: true });
  await pg.setViewportSize({ width: 1360, height: 950 });
  await pg.evaluate(() => {
    const now = Date.now(), day = 86400000;
    S.motivators = [{ id: "m1", text: "Write the messy version first.", created: 1 }];
    S.projects = [{ id: "pj", name: "SOIP pitch deck", created: now - 40 * day }];
    S.dumps = [{ id: "d1", text: "yesterday's pages", created: now - day, words: 380 }];
    S.sessions = [{ id: "s1", sparkText: "SOIP intro", projectId: "pj", minutes: 25, startedAt: now - day + 60000, endedAt: now - day + 1600000, actualMs: 1500000, notes: "What if the first slide is just the question we ask clients", completed: true }];
    S.sparks = [{ id: "sp1", text: "Half Light\nfor the coffee brand that only opens at dawn", created: now - 2 * day, tags: [] }];
    S.ui.view = "desk"; S.ui.histQ = ""; S.ui.histF = "all"; saveLocal(); render();
  });
  ok("redesign: three tabs, Desk · History · Sparks", (await pg.$$eval(".navb", (b) => b.map((x) => x.textContent))).join() === "Desk,History,Sparks");
  ok("redesign: no pages yet → the writing block is plain", !(await pg.$(".startblock.done")) && (await pg.textContent(".sbstate")) === "No pages yet today");
  ok("redesign: your line for today is one of your motivators", (await pg.textContent(".sbq")) === "Write the messy version first.");
  ok("redesign: a spark idea marks its day with a dot", (await pg.$$(".heatgrid .hc.idea")).length === 1);
  ok("redesign: writing days count pages, sessions and ideas", (await pg.$$eval(".dcal .bigstat b", (b) => b.map((x) => x.textContent)))[3] === "2");
  ok("redesign: projects sit in one table", (await pg.textContent(".ptab")).includes("SOIP pitch deck"));
  await shot("desk-before");
  const yk = await pg.evaluate(() => dayKey(Date.now() - 86400000));
  await pg.click(`.hc[data-day="${yk}"]`);
  ok("redesign: clicking a day lists what was written", (await pg.textContent("#deskday")).includes("Yesterday") && (await pg.$$("#deskday .ditem")).length === 2);
  await pg.evaluate(() => { S.dumps.unshift({ id: "d0", text: "today's pages", created: Date.now(), words: 412 }); saveLocal(); render(); });
  ok("redesign: pages done → the writing block turns green", !!(await pg.$(".startblock.done")) && (await pg.textContent(".sbstate")).includes("412"));
  await shot("desk-done");
  await pg.click('[data-view="history"]');
  ok("redesign: History lists everything, grouped by day", (await pg.$$(".hrow")).length === 4 && (await pg.$$(".hday")).length === 3);
  ok("redesign: the newest one is open in the reading pane", (await pg.textContent(".hreader h2")) === "Morning pages" && (await pg.textContent(".htext")) === "today's pages");
  await pg.click('[data-hkey="s:s1"]');
  ok("redesign: clicking a row reads it on the right", (await pg.textContent(".hreader h2")).startsWith("SOIP intro"));
  await shot("history");
  await pg.click('[data-hf="sparks"]');
  ok("redesign: filter chips narrow the list", (await pg.$$(".hrow")).length === 1);
  await pg.click('[data-hf="all"]'); await pg.fill("#hq", "coffee");
  ok("redesign: search finds sparks too", (await pg.$$(".hrow")).length === 1);
  await pg.evaluate(() => { S.ui.histQ = ""; saveLocal(); });
  await pg.click('[data-view="sparks"]');
  ok("redesign: Sparks keeps capture, search and brief, without the old footer", !!(await pg.$("#cap")) && !!(await pg.$("#sq")) && !!(await pg.$("#briefbtn")) && !(await pg.$(".foot")) && !(await pg.$("#startbtn")));
  await pg.click("#morebtn");
  ok("redesign: ⋯ holds sync, backup, import, export, motivators (+ the look switch)", (await pg.$$("#topmenu.on button")).length === 7);
  await pg.click("#syncbtn");
  ok("redesign: ⋯ → Sync opens the sync sheet", (await pg.textContent(".sheet h3")).includes("Sync"));
  await pg.evaluate(() => closeSheet());
  await pg.setViewportSize({ width: 390, height: 844 });
  await pg.click('[data-view="desk"]');
  ok("redesign: on a phone the writing block comes first", await pg.evaluate(() => document.querySelector(".dright").getBoundingClientRect().top < document.querySelector(".dcal").getBoundingClientRect().top));
  await shot("desk-phone");
  await pg.context().close();
};
module.exports.claude_inbox_spar = async ({ newDevice, ok }) => {
  const SP = "/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad";
  // an iPhone-sized device; sparks saved in the old shape (no new fields) must still load
  const pg = await newDevice({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await pg.evaluate(() => {
    const old = JSON.parse(localStorage.getItem("spark_v1"));
    old.sparks = [
      { id: "o1", text: "Line one of the shower idea\nline two, with ação & 100% sure?", created: Date.now() - 5000, title: "Shower idea" },
      { id: "o2", text: "x".repeat(12000), created: Date.now() - 9000 },
      { id: "o3", text: "an old spark from before", created: 1600000000000, explored: false, projectId: null },
    ];
    localStorage.setItem("spark_v1", JSON.stringify(old));
  });
  await pg.reload();
  await pg.evaluate(() => { S.ui.view = "sparks"; S.ui.sparkQ = ""; S.ui.shelf = "all"; S.ui.sparkTag = null; S.ui.sparkProj = null; saveLocal(); render(); });
  ok("claude: existing sparks still load after the change", (await pg.$$(".spark")).length === 3 && (await pg.textContent('.spark[data-id="o3"]')).includes("an old spark from before"));
  ok("claude: every card has Inbox it and Spar on it", (await pg.$$('.spark [data-claude="inbox"]')).length === 3 && (await pg.$$('.spark [data-claude="spar"]')).length === 3);
  const box = await pg.$eval('.spark [data-claude="inbox"]', (b) => b.getBoundingClientRect().height);
  ok("claude: the buttons are easy to tap on an iPhone (≥ 44 px)", box >= 44, box);
  // capture what the buttons would open, and stand in for the browser's new tab
  await pg.evaluate(() => { window.__nav = []; window.__opened = []; window.__copied = []; claudeNav = (u) => window.__nav.push(u); window.open = (u) => { window.__opened.push(u); return {}; }; navigator.clipboard.writeText = (x) => { window.__copied.push(x); return Promise.resolve(); }; });
  await pg.click('.spark[data-id="o1"] [data-claude="inbox"]');
  const nav = await pg.evaluate(() => window.__nav[0]);
  ok("claude: Inbox it opens a new chat with /thought-inbox “Inbox this: ” + title + text", nav === "claude://claude.ai/new?q=" + encodeURIComponent("/thought-inbox Inbox this: Shower idea\nLine one of the shower idea\nline two, with ação & 100% sure?"), nav);
  ok("claude: line breaks are kept as %0A", nav.includes("%0A") && !nav.includes("\n"));
  ok("claude: the prompt is also copied, in case the box opens empty", (await pg.evaluate(() => window.__copied[0])) === decodeURIComponent(nav.split("?q=")[1]));
  ok("claude: tapping a button doesn't open the spark sheet", !(await pg.$(".sheet")));
  await pg.waitForTimeout(1700);
  ok("claude: no app after 1.5 s → claude.ai with the same text", (await pg.evaluate(() => window.__opened[0])) === nav.replace("claude://", "https://"));
  await pg.click('.spark[data-id="o2"] [data-claude="spar"]');
  const long = await pg.evaluate(() => decodeURIComponent(window.__nav[1].split("?q=")[1]));
  ok("claude: Spar on it uses “Spar with me on this: ” and cuts at 10,000 characters", long.startsWith("/thought-inbox Spar with me on this: xxx") && long.length === 10000, long.length);
  await pg.waitForTimeout(1700);
  // the app took over (page hidden): no fallback
  await pg.evaluate(() => { window.__opened = []; claudeNav = () => window.dispatchEvent(new Event("blur")); });
  await pg.click('.spark[data-id="o3"] [data-claude="inbox"]'); await pg.waitForTimeout(1700);
  ok("claude: when the app opens, claude.ai is not opened too", (await pg.evaluate(() => window.__opened.length)) === 0);
  // the browser blocks the delayed tab: a one-tap link instead
  await pg.evaluate(() => { claudeNav = () => {}; window.open = () => null; });
  await pg.click('.spark[data-id="o3"] [data-claude="spar"]'); await pg.waitForTimeout(1700);
  ok("claude: a blocked tab shows a one-tap “Open claude.ai” link", (await pg.getAttribute(".clfail a", "href")).startsWith("https://claude.ai/new?q=%2Fthought-inbox%20Spar%20with%20me%20on%20this%3A%20an%20old%20spark"));
  await pg.click(".clfail button");
  await pg.evaluate(() => { window.open = (u) => { window.__opened.push(u); return {}; }; window.__nav = []; claudeNav = (u) => window.__nav.push(u); });
  await pg.click('.spark[data-id="o1"] .t'); await pg.waitForSelector(".sheet .sdclaude");
  await pg.screenshot({ path: SP + "/claude-sheet-phone.png" });
  await pg.click('.sheet [data-claude="spar"]');
  ok("claude: the opened spark has both buttons too", (await pg.evaluate(() => window.__nav[0])).startsWith("claude://claude.ai/new?q=%2Fthought-inbox%20Spar%20with%20me%20on%20this%3A%20Shower%20idea%0ALine%20one"));
  await pg.waitForTimeout(1700); await pg.evaluate(() => closeSheet());
  const after = await pg.evaluate(() => JSON.stringify(S.sparks.filter((x) => /^o[123]$/.test(x.id)).sort((a, b) => a.id < b.id ? -1 : 1).map((x) => [x.id, x.text.length, x.title || null])));
  ok("claude: nothing about the sparks was changed by tapping", after === JSON.stringify([["o1", 60, "Shower idea"], ["o2", 12000, null], ["o3", 24, null]]), after);
  await pg.screenshot({ path: SP + "/claude-cards-phone.png" });
  ok("strip: the reminder line is gone", !(await pg.$(".nudge")));
  // template: only on request
  ok("template: the capture box starts empty", (await pg.inputValue("#cap")) === "" && (await pg.isVisible("#captpl")));
  await pg.click("#captpl");
  ok("template: Use template fills the four prompts", (await pg.inputValue("#cap")) === "What I saw: \nWhat I think is going on: \nWhat it pushes against: \nWho it's about: ");
  ok("template: the cursor waits after the first prompt", await pg.evaluate(() => document.getElementById("cap").selectionStart === "What I saw: ".length));
  ok("template: the button hides while there's text", !(await pg.isVisible("#captpl")));
  await pg.keyboard.type("a kid filming his grandma");
  await pg.click("#capkeep"); await pg.waitForTimeout(500);
  ok("template: kept as one spark, unanswered prompts dropped", (await pg.evaluate(() => S.sparks[0].text)) === "What I saw: a kid filming his grandma");
  ok("template: never inserted on its own", (await pg.inputValue("#cap")) === "" && (await pg.isVisible("#captpl")));
  await pg.click("#captpl"); await pg.click("#capkeep"); await pg.waitForTimeout(300);
  ok("template: keeping only empty prompts keeps nothing and resets the box", (await pg.inputValue("#cap")) === "" && (await pg.isVisible("#captpl")) && (await pg.isDisabled("#capkeep")));
  await pg.context().close();
};
module.exports.claude_review_fixes = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.evaluate(() => {
    S.sparks = [{ id: "e1", text: "y".repeat(9999 - CLAUDE_PREFIX.inbox.length) + "😀 tail", created: Date.now() }, { id: "t1", text: "body", created: Date.now(), title: "Old title" }];
    S.ui.view = "sparks"; S.ui.sparkQ = ""; S.ui.shelf = "all"; S.ui.sparkTag = null; S.ui.sparkProj = null; saveLocal(); render();
    window.__nav = []; window.__opened = []; claudeNav = (u) => window.__nav.push(u); window.open = (u) => { window.__opened.push(u); return {}; };
  });
  const cut = await pg.evaluate(() => claudeMessage(S.sparks.find((x) => x.id === "e1"), "inbox"));
  ok("review: an emoji at the 10,000 cut is dropped whole, and the link still builds", cut.length === 9999 && !/[\uD800-\uDBFF]$/.test(cut) && (() => { try { encodeURIComponent(cut); return true; } catch (e) { return false; } })());
  await pg.click('.spark[data-id="e1"] [data-claude="inbox"]'); await pg.click('.spark[data-id="e1"] [data-claude="inbox"]');
  await pg.waitForTimeout(1700);
  ok("review: a double click opens one chat, not two", (await pg.evaluate(() => window.__nav.length + "/" + window.__opened.length)) === "0/1");
  ok("computer: goes straight to claude.ai, no claude:// attempt", (await pg.evaluate(() => window.__opened[0])).startsWith("https://claude.ai/new?q=%2Fthought-inbox%20Inbox%20this%3A%20yyy"));
  await pg.click('.spark[data-id="t1"] .t'); await pg.waitForSelector(".sheet #sdtitle");
  await pg.fill("#sdtitle", "New title");
  await pg.click('.sheet [data-claude="spar"]');
  ok("review: edits in the open spark are saved before Claude opens", (await pg.evaluate(() => S.sparks.find((x) => x.id === "t1").title)) === "New title" && (await pg.evaluate(() => window.__opened[1])).includes("New%20title"));
  await pg.waitForTimeout(1700);
  await pg.context().close();
};
module.exports.desk_jot_and_offer = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.setViewportSize({ width: 1360, height: 950 });
  await pg.evaluate(() => { S.ui.view = "desk"; saveLocal(); render(); window.__opened = []; window.open = (u) => { window.__opened.push(u); return {}; }; navigator.clipboard.writeText = () => Promise.resolve(); });
  ok("desk: the writing block has a Jot a spark box", !!(await pg.$(".startblock .sbjot #cap")) && !(await pg.$(".nudge")));
  await pg.click(".sbjot #cap"); await pg.keyboard.type("Grandmas filming grandkids on 0.5x zoom");
  await pg.keyboard.press("Enter"); await pg.waitForTimeout(700);
  ok("desk: Enter keeps it as a spark", (await pg.evaluate(() => S.sparks[0].text)) === "Grandmas filming grandkids on 0.5x zoom");
  ok("desk: then a quiet offer: Kept · Inbox it · Spar on it", (await pg.textContent(".keptoffer")).includes("Kept.") && (await pg.$$(".keptoffer [data-claude]")).length === 2);
  await pg.screenshot({ path: "/tmp/claude-0/-home-user-Spark/4c9f90c7-4736-51ca-9905-9c48800840b5/scratchpad/desk-jot.png" });
  await pg.click('.keptoffer [data-claude="spar"]');
  ok("desk: tapping it opens the spar prompt for that spark", decodeURIComponent((await pg.evaluate(() => window.__opened[0])).split("?q=")[1]) === "/thought-inbox Spar with me on this: Grandmas filming grandkids on 0.5x zoom");
  ok("desk: the offer goes away once used", !(await pg.$(".keptoffer")));
  await pg.context().close();
};
module.exports.desk_find_for_brief = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.setViewportSize({ width: 1360, height: 950 });
  await pg.evaluate(() => {
    const now = Date.now();
    S.sparks = [{ id: "b1", text: "Grandmas filming grandkids on 0.5x zoom", created: now - 86400000 }, { id: "b2", text: "Half Light, a coffee brand name", created: now }];
    for (let i = 0; i < 7; i++) S.sparks.push({ id: "m" + i, text: "family memories on the phone " + i, created: now - i * 1000 });
    S.projects = [{ id: "old", name: "Old one", created: now - 20 * 86400000 }];
    S.sessions = [{ id: "os", sparkText: "x", projectId: "old", minutes: 0, startedAt: now - 15 * 86400000, endedAt: now - 15 * 86400000, actualMs: 0, notes: "two words", completed: true, untimed: true }];
    SYNC.code = ""; saveSync(); S.ui.view = "desk"; saveLocal(); render();
  });
  ok("brief: the Desk has a Find for a brief search bar between Your writing and Your work", await pg.evaluate(() => { const c = [...document.querySelectorAll(".dleft > *")].map((x) => x.className); return c.indexOf("dbbar") === c.indexOf("card dcal") + 1 && c.indexOf("card dwork") === c.indexOf("dbbar") + 1; }));
  ok("brief: it's just a search box, no list on the Desk", !(await pg.$(".dleft .dbpick, .dleft .briefpick")));
  await pg.fill("#dbq", "Mother's Day: grandmas, family memories and the phone");
  await pg.press("#dbq", "Enter"); await pg.waitForSelector(".sheet .briefpick");
  ok("brief: Enter opens the brief sheet with the brief in and the results found", (await pg.inputValue("#brieftext")).startsWith("Mother's Day") && (await pg.$$(".sheet .briefpick")).length === 8);
  await pg.evaluate(() => closeSheet());
  ok("brief: the Desk bar is clean again afterwards", (await pg.inputValue("#dbq")) === "");
  await pg.click("#dbgo");
  ok("brief: an empty search does nothing", !(await pg.$(".sheet")));
  ok("fix: “2 weeks ago”, not “2 week ago”", (await pg.textContent(".ptab tbody tr td:nth-child(2)")) === "2 weeks ago");
  await pg.context().close();
};
module.exports.writer_look = async ({ newDevice, ok }) => {
  const pg = await newDevice();
  await pg.setViewportSize({ width: 1360, height: 900 });
  await pg.evaluate(() => { delete S.settings.look; delete S.settings.lookToggle; delete S.settings.focus; S.settings.theme = "snow"; S.ui.view = "desk"; saveLocal(); });
  await pg.reload();
  ok("writer: older data without the setting opens in Classic", (await pg.evaluate(() => document.documentElement.dataset.look)) === "classic" && !!(await pg.$("#lookbtn")));
  await pg.click("#lookbtn");
  ok("writer: the iA switch turns the Writer look on and remembers it", (await pg.evaluate(() => document.documentElement.dataset.look + "|" + JSON.parse(localStorage.getItem("spark_v1")).settings.look)) === "writer|writer");
  ok("writer: the switch shows it's on", await pg.$eval("#lookbtn", (b) => b.classList.contains("on")));
  ok("writer: iA Writer fonts are served and used", await pg.evaluate(async () => { await document.fonts.ready; const r = await fetch("fonts/ia-writer-duo-latin-400-normal.woff2"); return r.ok && document.fonts.check('16px "iA Writer Duo"') && getComputedStyle(document.body).fontFamily.includes("iA Writer Duo"); }));
  ok("writer: flat off-white paper, no texture", await pg.evaluate(() => { const cs = getComputedStyle(document.body); return cs.backgroundImage === "none" && cs.backgroundColor === "rgb(245, 245, 245)"; }));
  await pg.evaluate(() => { S.settings.lockPages = false; beginFlow("full"); });
  await pg.waitForSelector("#dtext");
  ok("writer: no scene and no theme picker on the writing screen", !(await pg.$("#canvas .scene")) && !(await pg.isVisible("#ctheme")));
  ok("writer: a Focus switch instead", (await pg.textContent("#cfocus")) === "Focus · Sentence");
  ok("writer: an empty page shows only the caret, at the writing size (no hint text)", await pg.evaluate(() => { const ta = document.querySelector("#dtext"), cs = getComputedStyle(ta, "::placeholder"); return cs.color === "rgba(0, 0, 0, 0)" && !!document.querySelector(".iawrap.on .iacaret") && Math.abs(parseFloat(getComputedStyle(ta).fontSize) - WSIZES[S.settings.wsize] * .86) < .5; }));
  await pg.click("#dtext");
  await pg.keyboard.type("The first one ends here. Then a second sentence that keeps on going and going so it wraps over the line more than once, which is the point of it all");
  await pg.waitForTimeout(150);
  ok("writer: focus keeps only the sentence being typed dark", (await pg.textContent(".iafocus b")).startsWith("Then a second") && (await pg.evaluate(() => document.querySelector(".iawrap").classList.contains("on"))));
  ok("writer: the textarea's own text is clear so only the copy shows", await pg.$eval("#dtext", (t) => getComputedStyle(t).color === "rgba(0, 0, 0, 0)" && document.activeElement === t));
  ok("writer: iA's colours on the writing screen (paper #F1F1F1, ink #141414, faded #ABABAB)", await pg.evaluate(() => { const c = getComputedStyle(document.querySelector("#canvas")), m = document.querySelector(".iafocus"); return c.backgroundColor === "rgb(241, 241, 241)" && getComputedStyle(m).color === "rgb(171, 171, 171)" && getComputedStyle(m.querySelector("b")).color === "rgb(20, 20, 20)"; }));
  ok("writer: iA's caret: thick, tall, soft blue, at the end of the text; the browser's own caret is hidden", await pg.evaluate(() => {
    const ta = document.querySelector("#dtext"), c = document.querySelector(".iacaret"), a = getComputedStyle(c, "::after");
    const lh = parseFloat(getComputedStyle(ta).lineHeight), fs = parseFloat(getComputedStyle(ta).fontSize);
    const r = c.getBoundingClientRect(), top = r.top - ta.getBoundingClientRect().top;
    return a.backgroundColor === "rgb(148, 189, 243)" && parseFloat(a.width) >= 2.4 && parseFloat(a.height) > fs * 1.5 && parseFloat(a.height) < lh
      && getComputedStyle(ta).caretColor === "rgba(0, 0, 0, 0)" && Math.abs(top + r.height / 2 - (caretTop(ta) + lh / 2)) < 4 && document.querySelector(".iawrap").classList.contains("caret");
  }));
  ok("writer: the copy lines up with the caret line", await pg.evaluate(() => { const ta = document.querySelector("#dtext"), b = document.querySelector(".iafocus b"), r = [...b.getClientRects()].pop(); const top = r.top - ta.getBoundingClientRect().top; return Math.abs(top - caretTop(ta)) < 3; }));
  ok("writer: no top fade in Writer (focus replaces it)", !(await pg.$("#dtext.fading")));
  await pg.evaluate(() => document.querySelector("#cfocus").click());
  ok("writer: Focus · Paragraph lights the whole paragraph", (await pg.textContent("#cfocus")) === "Focus · Paragraph" && (await pg.textContent(".iafocus b")).startsWith("The first one"));
  await pg.evaluate(() => document.querySelector("#cfocus").click());
  ok("writer: Focus · Off shows all the text dark (the iA caret stays)", (await pg.textContent("#cfocus")) === "Focus · Off" && (await pg.textContent(".iafocus b")).startsWith("The first one") && !!(await pg.$(".iawrap.on .iacaret")));
  await pg.evaluate(() => document.querySelector("#cfocus").click());
  ok("writer: the text is saved as usual", (await pg.evaluate(() => S.dumpDraft && S.dumpDraft.text)).startsWith("The first one ends here."));
  ok("writer: sentence edges", await pg.evaluate(() => {
    const f = (v, p) => { const [a, e] = focusRange(v, p, "sentence"); return v.slice(a, e); };
    return f("One. Two", 8) === "Two" && f("One. ", 5) === "One. " && f("Pi is 3.14 ok", 13) === "Pi is 3.14 ok" && f("A.\nB c", 6) === "B c" && f("", 0) === "";
  }));
  await pg.evaluate(() => leaveCanvas(false));
  await pg.evaluate(() => { const t = document.getElementById("titlein"); if (t) finishTitle(); });
  await pg.click("#morebtn"); await pg.click("#looktog");
  ok("writer: the switch can be hidden from ⋯", !(await pg.$("#lookbtn")) && (await pg.evaluate(() => document.documentElement.dataset.look)) === "writer");
  await pg.click("#morebtn"); await pg.click("#lookmenu");
  ok("writer: ⋯ still switches back to Classic", (await pg.evaluate(() => document.documentElement.dataset.look)) === "classic");
  await pg.evaluate(() => beginFlow("full")); await pg.waitForSelector("#dtext");
  ok("writer: Classic writing screen is unchanged (scene, theme picker, no Focus)", !!(await pg.$("#canvas .scene")) && (await pg.isVisible("#ctheme")) && !(await pg.$("#cfocus")) && !(await pg.$(".iawrap")));
  await pg.evaluate(() => leaveCanvas(false));
  await pg.context().close();
};
