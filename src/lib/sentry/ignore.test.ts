import { describe, expect, it } from "vitest";
import { IGNORED_BROWSER_ERRORS } from "./ignore";

const ignored = (message: string) => IGNORED_BROWSER_ERRORS.some((re) => re.test(message));

describe("IGNORED_BROWSER_ERRORS", () => {
  it("drops the errors other apps' scripts throw on our page", () => {
    expect(ignored("ReferenceError: Can't find variable: CONFIG")).toBe(true);
    expect(ignored("ReferenceError: Can't find variable: __firefox__")).toBe(true);
    expect(ignored("TypeError: undefined is not an object (evaluating 'window.ethereum.emit')")).toBe(true);
    expect(ignored("TypeError: undefined is not an object (evaluating 'window.webkit.messageHandlers')")).toBe(true);
  });

  it("keeps our own errors", () => {
    expect(ignored("ReferenceError: Can't find variable: CONFIG_SOMETHING")).toBe(false);
    expect(ignored("TypeError: Failed to fetch")).toBe(false);
    expect(ignored("TypeError: undefined is not an object (evaluating 'answer.player')")).toBe(false);
  });
});
