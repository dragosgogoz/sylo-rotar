import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSite, templateDraft } from "./builder.ts";
import { checkSite } from "./site.ts";
import { checkTeams } from "./cases.ts";

test("the standard layout builds a site that passes every site rule", () => {
  const built = buildSite(templateDraft("Test Event", 800, 600, 25_000));
  assert.deepEqual(built.problems, []);
  assert.deepEqual(checkSite(built.site), []);
  assert.deepEqual(checkTeams(built.site, built.teams), []);
  assert.equal(built.people, 25_000);
  assert.ok(built.site.poles.length > 10);
  assert.ok(built.teams.some((t) => t.kind === "medic") && built.teams.some((t) => t.kind === "security") && built.teams.some((t) => t.kind === "steward"));
  assert.equal(built.site.walkable?.grid.length, 60);
});

test("a plan without a medical post is refused with a plain reason", () => {
  const draft = templateDraft("Test Event", 800, 600, 25_000);
  draft.places = draft.places.filter((p) => p.type !== "medical");
  assert.ok(buildSite(draft).problems.some((p) => p.includes("medical post")));
});

test("boxes outside the plot are pulled back in", () => {
  const built = buildSite({ name: "X", width: 400, height: 300, people: 1000, places: [{ name: "Far", type: "food", x: 900, y: 900, width: 80, height: 80 }] });
  const far = built.site.places[0];
  assert.ok(far.x + far.width <= 400 && far.y + far.height <= 300);
});
