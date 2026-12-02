// @vitest-environment jsdom
// Shard 1 of the showcase's second sweep, with every media query matching: testing/showcase-sweep.tsx says why.
import { describeShowcaseSweep } from "@/testing/showcase-sweep";

describeShowcaseSweep(0, "every-query");
