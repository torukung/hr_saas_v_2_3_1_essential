/* Structural smoke test — renders every screen (web+mobile, all personas)
   without a browser and validates routing integrity. */
const fs = require("fs"), path = require("path");
const ROOT = process.argv[2];

global.window = global;
const code = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
eval(code("js/i18n.js"));
eval(code("js/ui.js"));
eval(code("js/data.js"));
for (const f of ["staff", "manager", "hr", "ceo", "sysadmin"]) eval(code("js/screens/" + f + ".js"));

const errors = [], warns = [];
const params = {
  "request-detail": "LV-0481", "payslip": "PS-2026-05", "request-new": "Claim",
  "approval": "EX-0210", "member": "EMP-0214", "person": "EMP-0214",
  "payroll-run": "PR-2026-06", "division": "Sales", "template": "TPL-023"
};
const screens = {}; // collect existing screen ids per persona/device

for (const [pk, P] of Object.entries(PERSONAS)) {
  screens[pk] = { web: new Set(Object.keys(P.web)), mobile: new Set(Object.keys(P.mobile)) };
}

let rendered = 0;
const allBodies = [];
for (const tier of ["essential", "professional"]) { // v2.3.1.essential — render every screen under both tier flags
  DATA.state.tier = tier;
  for (const [pk, P] of Object.entries(PERSONAS)) {
    for (const dev of ["web", "mobile"]) {
      for (const [sid, fn] of Object.entries(P[dev])) {
        try {
          const out = fn(params[sid]);
          if (!out || typeof out.body !== "string" || !out.body.length) { errors.push(`[${tier}] ${pk}/${dev}/${sid}: empty body`); continue; }
          if (dev === "web" && !out.title) errors.push(`[${tier}] ${pk}/${dev}/${sid}: missing title`);
          for (const bad of ["undefined", "[object Object]", "NaN"]) {
            if (out.body.includes(bad)) errors.push(`[${tier}] ${pk}/${dev}/${sid}: contains "${bad}"`);
            if (out.title && String(out.title).includes(bad)) errors.push(`[${tier}] ${pk}/${dev}/${sid}: title contains "${bad}"`);
          }
          allBodies.push([`[${tier}] ${pk}/${dev}/${sid}`, out.body + " " + (out.actions || "") + " " + JSON.stringify(out.crumbs || "")]);
          rendered++;
        } catch (e) { errors.push(`[${tier}] ${pk}/${dev}/${sid}: THROWS — ${e.message}`); }
      }
    }
  }
}
// tier-gate sanity
DATA.state.tier = "essential";
if (DATA.has("l2") || DATA.has("vault") || DATA.has("ceo")) errors.push("gates: essential should lock l2/vault/ceo");
DATA.state.tier = "professional";
if (!DATA.has("l2") || !DATA.has("sms") || DATA.has("webhook")) errors.push("gates: professional should open l2+sms, keep webhook enterprise-locked");

// validate every data-go target resolves
const goRe = /data-go="([^"]+)"/g;
for (const [where, html] of allBodies) {
  let m;
  while ((m = goRe.exec(html))) {
    const tgt = m[1];
    if (tgt === "launcher") continue;
    const [p, d, s] = tgt.split("/");
    if (!PERSONAS[p]) { errors.push(`${where}: data-go → unknown persona "${tgt}"`); continue; }
    if (d !== "web" && d !== "mobile") { errors.push(`${where}: data-go → bad device "${tgt}"`); continue; }
    if (!screens[p][d].has(s)) errors.push(`${where}: data-go → missing screen "${tgt}"`);
  }
}

// nav/tab targets + parents
for (const [pk, P] of Object.entries(PERSONAS)) {
  for (const g of P.nav) for (const it of g.items) if (!screens[pk].web.has(it.id)) errors.push(`${pk}: nav item "${it.id}" has no web screen`);
  for (const tb of P.tabs) if (!screens[pk].mobile.has(tb.id)) errors.push(`${pk}: tab "${tb.id}" has no mobile screen`);
  for (const [child, par] of Object.entries(P.parent || {})) if (!screens[pk].web.has(par)) errors.push(`${pk}: parent of ${child} → missing "${par}"`);
  for (const [child, par] of Object.entries(P.tabParent || {})) if (!screens[pk].mobile.has(par)) errors.push(`${pk}: tabParent of ${child} → missing "${par}"`);
}

// ledger demo integrity
DATA.approve("LV-0481");
const lv = DATA.requests.find(r => r.id === "LV-0481");
if (lv.status !== "approved") errors.push("ledger: approve(LV-0481) did not set approved");
if (DATA.audit[0].obj !== "LV-0481") warns.push("ledger: audit tail head is " + DATA.audit[0].obj);
DATA.approve("EX-0210"); // L1 claim → escalates? EX is already L2; settle
const ex = DATA.requests.find(r => r.id === "EX-0210");
if (ex.status !== "approved") errors.push("ledger: settle EX-0210 failed");
const id = DATA.submitRequest("Leave", "test");
if (!DATA.requests.find(r => r.id === id)) errors.push("ledger: submitRequest failed");

console.log(`rendered ${rendered} screens across ${Object.keys(PERSONAS).length} personas ×2 devices`);
if (warns.length) console.log("WARN:\n  " + warns.join("\n  "));
if (errors.length) { console.log("FAIL:\n  " + errors.join("\n  ")); process.exit(1); }
console.log("ALL CHECKS PASS");
