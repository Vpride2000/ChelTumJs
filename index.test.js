import test from "node:test";
import assert from "node:assert/strict";
import { greet } from "./index.js";

test("greet uses the default name", () => {
  assert.equal(greet(), "Hello, world!");
});

test("greet includes the provided name", () => {
  assert.equal(greet("JavaScript"), "Hello, JavaScript!");
});
