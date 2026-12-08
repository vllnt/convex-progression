import { v } from "convex/values";

import { Progression } from "../../src/client";
import { progressState } from "../../src/component/validators";

import { components } from "./_generated/api";
import { query } from "./_generated/server";

const progression = new Progression(components.progression);
const secondary = new Progression(components.secondary);

export const getSecondary = query({
  args: { key: v.string(), subjectRef: v.string() },
  handler: (ctx, a) => secondary.get(ctx, a.subjectRef, a.key),
  returns: v.union(v.null(), progressState),
});

export const get = query({
  args: {
    key: v.string(),
    scope: v.optional(v.string()),
    subjectRef: v.string(),
    thresholds: v.optional(v.array(v.number())),
  },
  handler: (ctx, a) =>
    progression.get(ctx, a.subjectRef, a.key, a.scope, a.thresholds),
  returns: v.union(v.null(), progressState),
});
