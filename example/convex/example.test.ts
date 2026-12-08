import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { clampEraseBatch, levelForXp, MAX_ERASE_BATCH } from "../../src/shared";
import { register } from "../../src/test";

import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

function setup() {
  const t = convexTest(schema, modules);
  register(t);
  return t;
}

const thresholds = [10, 30, 60];

describe("progression — xp / level", () => {
  test("accrue crosses a threshold", async () => {
    const t = setup();
    const first = await t.mutation(api.mutations.accrue, {
      delta: 10,
      key: "solo",
      subjectRef: "u1",
      thresholds,
    });
    expect(first).toMatchObject({
      level: 1,
      leveledUp: true,
      previousLevel: 0,
      xp: 10,
    });
    const second = await t.mutation(api.mutations.accrue, {
      delta: 5,
      key: "solo",
      subjectRef: "u1",
      thresholds,
    });
    expect(second).toMatchObject({ level: 1, leveledUp: false, xp: 15 });
    const got = await t.query(api.queries.get, {
      key: "solo",
      subjectRef: "u1",
    });
    expect(got?.xp).toBe(15);
  });

  test("get missing is null", async () => {
    const t = setup();
    expect(
      await t.query(api.queries.get, { key: "solo", subjectRef: "no" }),
    ).toBeNull();
  });

  test("get recomputes level from host thresholds", async () => {
    const t = setup();
    await t.mutation(api.mutations.accrue, {
      delta: 10,
      key: "solo",
      subjectRef: "u1",
      thresholds: [10],
    });
    const got = await t.query(api.queries.get, {
      key: "solo",
      subjectRef: "u1",
      thresholds: [100],
    });
    expect(got?.xp).toBe(10);
    expect(got?.level).toBe(0);
  });

  test("reset deletes a row and is idempotent", async () => {
    const t = setup();
    await t.mutation(api.mutations.accrue, {
      delta: 10,
      key: "solo",
      subjectRef: "u1",
      thresholds,
    });
    expect(
      await t.mutation(api.mutations.reset, { key: "solo", subjectRef: "u1" }),
    ).toBeNull();
    expect(
      await t.query(api.queries.get, { key: "solo", subjectRef: "u1" }),
    ).toBeNull();
    expect(
      await t.mutation(api.mutations.reset, { key: "solo", subjectRef: "u1" }),
    ).toBeNull();
  });

  test("eraseSubject", async () => {
    const t = setup();
    await t.mutation(api.mutations.accrue, {
      delta: 1,
      key: "a",
      subjectRef: "u1",
      thresholds: [],
    });
    await t.mutation(api.mutations.accrue, {
      delta: 1,
      key: "b",
      subjectRef: "u1",
      thresholds: [],
    });
    expect(
      await t.mutation(api.mutations.eraseSubject, {
        batch: 1,
        subjectRef: "u1",
      }),
    ).toBe(1);
    expect(
      await t.mutation(api.mutations.eraseSubject, { subjectRef: "u1" }),
    ).toBe(1);
  });
});

describe("progression — eraseSubjectAllScopes", () => {
  test("erases the subject's rows in every scope and leaves other subjects", async () => {
    const t = setup();
    const award = { delta: 10, key: "lessons", thresholds: [] };
    for (const scope of ["global", "tenant-a"]) {
      await t.mutation(api.mutations.accrue, {
        ...award,
        scope,
        subjectRef: "leaver",
      });
    }
    await t.mutation(api.mutations.accrue, {
      ...award,
      scope: "tenant-a",
      subjectRef: "stayer",
    });
    // "leaver-2" sorts right after "leaver" in the index; erase must keep it.
    await t.mutation(api.mutations.accrue, {
      ...award,
      scope: "global",
      subjectRef: "leaver-2",
    });
    expect(
      await t.mutation(api.mutations.eraseSubjectAllScopes, {
        subjectRef: "leaver",
      }),
    ).toBe(2);
    for (const scope of ["global", "tenant-a"]) {
      expect(
        await t.query(api.queries.get, {
          key: "lessons",
          scope,
          subjectRef: "leaver",
        }),
      ).toBeNull();
    }
    expect(
      await t.query(api.queries.get, {
        key: "lessons",
        scope: "tenant-a",
        subjectRef: "stayer",
      }),
    ).not.toBeNull();
    expect(
      await t.query(api.queries.get, {
        key: "lessons",
        scope: "global",
        subjectRef: "leaver-2",
      }),
    ).not.toBeNull();
    expect(
      await t.mutation(api.mutations.eraseSubjectAllScopes, {
        batch: 2,
        subjectRef: "stayer",
      }),
    ).toBe(1);
  });
});

describe("progression — streaks", () => {
  test("first activity starts a streak of 1", async () => {
    const t = setup();
    const r = await t.mutation(api.mutations.recordActivity, {
      key: "solo",
      periodKey: "2026-06-15",
      subjectRef: "u1",
      thresholds: [],
    });
    expect(r).toMatchObject({ maxStreak: 1, streak: 1, streakDelta: 1 });
  });

  test("same period is a no-op", async () => {
    const t = setup();
    await t.mutation(api.mutations.recordActivity, {
      key: "solo",
      periodKey: "d1",
      subjectRef: "u1",
      thresholds: [],
    });
    const r = await t.mutation(api.mutations.recordActivity, {
      key: "solo",
      periodKey: "d1",
      subjectRef: "u1",
      thresholds: [],
    });
    expect(r.streakDelta).toBe(0);
    expect(r.streak).toBe(1);
  });

  test("consecutive period increments", async () => {
    const t = setup();
    await t.mutation(api.mutations.recordActivity, {
      key: "solo",
      periodKey: "d1",
      subjectRef: "u1",
      thresholds: [],
    });
    const r = await t.mutation(api.mutations.recordActivity, {
      expectedPrevious: "d1",
      key: "solo",
      periodKey: "d2",
      subjectRef: "u1",
      thresholds: [],
    });
    expect(r.streak).toBe(2);
    expect(r.maxStreak).toBe(2);
  });

  test("a gap resets the streak", async () => {
    const t = setup();
    await t.mutation(api.mutations.recordActivity, {
      key: "solo",
      periodKey: "d1",
      subjectRef: "u1",
      thresholds: [],
    });
    const r = await t.mutation(api.mutations.recordActivity, {
      expectedPrevious: "d4",
      key: "solo",
      periodKey: "d5",
      subjectRef: "u1",
      thresholds: [],
    });
    expect(r.streak).toBe(1);
  });
});

describe("progression — validation and scope", () => {
  test("rejects empty refs, non-positive delta, bad thresholds", async () => {
    const t = setup();
    await expect(
      t.mutation(api.mutations.accrue, {
        delta: 1,
        key: "solo",
        subjectRef: "",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.accrue, {
        delta: 1,
        key: "",
        subjectRef: "u1",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.accrue, {
        delta: 0,
        key: "solo",
        subjectRef: "u1",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.accrue, {
        delta: 1,
        key: "solo",
        subjectRef: "u1",
        thresholds: [10, 5],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.accrue, {
        delta: 1,
        key: "solo",
        subjectRef: "u1",
        thresholds: [-1],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.recordActivity, {
        key: "solo",
        periodKey: "",
        subjectRef: "u1",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.recordActivity, {
        key: "solo",
        periodKey: "d",
        subjectRef: "",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.recordActivity, {
        key: "",
        periodKey: "d",
        subjectRef: "u1",
        thresholds: [],
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.reset, { key: "solo", subjectRef: "" }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.reset, { key: "", subjectRef: "u1" }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.eraseSubject, { subjectRef: "" }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.mutations.eraseSubject, { batch: 0, subjectRef: "u1" }),
    ).rejects.toThrow("INVALID_BATCH");
    await expect(
      t.mutation(api.mutations.eraseSubject, { batch: 1.5, subjectRef: "u1" }),
    ).rejects.toThrow("INVALID_BATCH");
    expect(
      await t.mutation(api.mutations.eraseSubject, {
        batch: 10_000,
        subjectRef: "nobody",
      }),
    ).toBe(0);
    await expect(
      t.mutation(api.mutations.recordActivity, {
        key: "solo",
        periodKey: "d",
        subjectRef: "u1",
        thresholds: [1, 1],
      }),
    ).rejects.toThrow();
  });

  test("tenant scope is isolated", async () => {
    const t = setup();
    await t.mutation(api.mutations.accrueTenant, {
      delta: 10,
      key: "solo",
      subjectRef: "u1",
      thresholds,
    });
    expect(
      await t.query(api.queries.get, { key: "solo", subjectRef: "u1" }),
    ).toBeNull();
    expect(
      await t.query(api.queries.get, {
        key: "solo",
        scope: "tenant",
        subjectRef: "u1",
      }),
    ).toMatchObject({ level: 1, xp: 10 });
  });

  test("a second named mount keeps its own rows", async () => {
    const t = setup();
    register(t, "secondary");
    const ref = { key: "solo", subjectRef: "u1" };
    expect(await t.mutation(api.mutations.accrueSecondary, ref)).toMatchObject({
      xp: 7,
    });
    expect(await t.query(api.queries.get, ref)).toBeNull();
    await t.mutation(api.mutations.accrue, {
      ...ref,
      delta: 1,
      thresholds: [],
    });
    await t.mutation(api.mutations.eraseSubject, { subjectRef: "u1" });
    expect(await t.query(api.queries.get, ref)).toBeNull();
    expect(await t.query(api.queries.getSecondary, ref)).toMatchObject({
      xp: 7,
    });
  });
});

describe("levelForXp", () => {
  test("empty thresholds stay at 0", () => {
    expect(levelForXp(100, [])).toBe(0);
  });
  test("counts reached thresholds", () => {
    expect(levelForXp(30, [10, 30, 60])).toBe(2);
    expect(levelForXp(9, [10, 30])).toBe(0);
  });
});

describe("clampEraseBatch", () => {
  test("clamps and rejects", () => {
    expect(clampEraseBatch(10)).toBe(10);
    expect(clampEraseBatch(MAX_ERASE_BATCH + 1)).toBe(MAX_ERASE_BATCH);
    expect(() => clampEraseBatch(0)).toThrow();
  });
});
