import { expect, test } from "bun:test";
import { DeepgramError } from "@deepgram/sdk";
import { describeTokenError } from "./token-error.ts";

test("explains a rejected key and a key without the Member role", () => {
  expect(describeTokenError(new DeepgramError({ statusCode: 401 }))).toContain("rejected");
  const malformed = new DeepgramError({
    statusCode: 400,
    body: { err_code: "BAD_REQUEST", err_msg: "Invalid credentials." },
  });
  expect(describeTokenError(malformed)).toContain("rejected");
  expect(describeTokenError(new DeepgramError({ statusCode: 403 }))).toContain("Member role");
});

test("doesn't blame the key for other failures", () => {
  expect(describeTokenError(new DeepgramError({ statusCode: 500 }))).not.toContain("key");
  expect(describeTokenError(new Error("socket hang up"))).not.toContain("key");
});
