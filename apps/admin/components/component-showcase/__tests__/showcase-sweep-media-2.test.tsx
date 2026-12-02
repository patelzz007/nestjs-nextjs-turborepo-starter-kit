// @vitest-environment jsdom
// Shard 2 of the showcase's second sweep, with every media query matching: testing/showcase-sweep.tsx says why.
import { describeShowcaseSweep } from "@/testing/showcase-sweep";

describeShowcaseSweep(1, "every-query");
