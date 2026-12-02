// @vitest-environment jsdom
// Shard 4 of the showcase's second sweep, with every media query matching: testing/showcase-sweep.tsx says why.
import { describeShowcaseSweep } from "@/testing/showcase-sweep";

describeShowcaseSweep(3, "every-query");
