import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_STEPS, type DemoActions, demoView, startDemo, tickDemo } from "./demo-run.ts";

function fake(options: { arrivesAt?: number; opens?: boolean; changes?: boolean } = {}) {
  const said: string[] = [];
  let now = 0;
  const actions: DemoActions = {
    reset: () => said.push("reset"),
    setStarts: () => said.push("set"),
    cameraReads: () => said.push("camera"),
    openCall: () => {
      said.push("call");
      return options.opens === false ? null : "c-001";
    },
    send: (id) => said.push(`send ${id}`),
    packTheWay: (id) => {
      said.push(`pack ${id}`);
    },
    wayChanged: () => options.changes === true,
    arrived: () => options.arrivesAt !== undefined && now >= options.arrivesAt * 1000,
    withPerson: (id) => said.push(`with ${id}`),
    close: (id) => said.push(`close ${id}`),
    another: (kind) => {
      said.push(`another ${kind}`);
      return `c-${kind}`;
    },
  };
  return { said, actions, at: (seconds: number) => (now = seconds * 1000) };
}

test("the story plays every step once, in order", () => {
  const { said, actions, at } = fake();
  const run = startDemo(0);
  let going = true;
  for (let s = 0; s <= 200; s++) going = tickDemo(run, at(s), actions);
  assert.deepEqual(said, ["reset", "set", "camera", "call", "send c-001", "pack c-001", "with c-001", "close c-001", "another danger", "pack c-danger", "another lost", "pack c-lost", "another report", "with c-danger", "close c-danger", "with c-lost", "close c-lost"]);
  assert.equal(going, false);
  assert.equal(demoView(run), null);
});

test("each step waits for its time", () => {
  const { said, actions, at } = fake();
  const run = startDemo(0);
  tickDemo(run, at(0), actions);
  assert.deepEqual(said, ["reset"]);
  assert.equal(demoView(run)?.step, "calm");
  tickDemo(run, at(4), actions);
  assert.deepEqual(said, ["reset"]);
  tickDemo(run, at(28), actions);
  assert.deepEqual(said, ["reset", "set", "camera", "call"]);
  assert.equal(demoView(run)?.label, "A fan taps one button.");
});

test("a team that arrives early brings the end forward", () => {
  const { said, actions, at } = fake({ arrivesAt: 60 });
  const run = startDemo(0);
  for (let s = 0; s <= 59; s++) tickDemo(run, at(s), actions);
  assert.ok(!said.includes("with c-001"));
  tickDemo(run, at(60), actions);
  assert.equal(said.at(-1), "with c-001");
  tickDemo(run, at(65), actions);
  assert.equal(said.at(-1), "with c-001");
  tickDemo(run, at(66), actions);
  assert.equal(said.at(-1), "close c-001");
  assert.equal(tickDemo(run, at(145), actions), false);
});

test("a way that did not change is not announced; one that did is", () => {
  const still = fake();
  const a = startDemo(0);
  for (let s = 0; s <= 90; s++) tickDemo(a, still.at(s), still.actions);
  assert.equal(demoView(a)?.step, "send");

  const moved = fake({ changes: true });
  const b = startDemo(0);
  for (let s = 0; s <= 90; s++) tickDemo(b, moved.at(s), moved.actions);
  assert.equal(demoView(b)?.label, "The crowd moved. Sylo changes the way.");
});

test("without a call the rest of the story does nothing to the app", () => {
  const { said, actions, at } = fake({ opens: false });
  const run = startDemo(0);
  for (let s = 0; s <= 200; s++) tickDemo(run, at(s), actions);
  assert.deepEqual(said, ["reset", "set", "camera", "call", "another danger", "pack c-danger", "another lost", "pack c-lost", "another report", "with c-danger", "close c-danger", "with c-lost", "close c-lost"]);
});

test("the steps are in the order of their times", () => {
  for (let i = 1; i < DEMO_STEPS.length; i++) assert.ok(DEMO_STEPS[i].at > DEMO_STEPS[i - 1].at);
});
