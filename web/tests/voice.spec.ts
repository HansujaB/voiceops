import { test, expect } from "@playwright/test";

test("speech pauses submit a transcript and a new utterance interrupts playback", async ({
  page,
  context,
}) => {
  await context.request.post("/api/demo");
  await page.addInitScript(() => {
    let captures = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const audio = new AudioContext(),
          tone = audio.createOscillator(),
          output = audio.createMediaStreamDestination();
        tone.connect(output);
        tone.start();
        tone.stop(audio.currentTime + (++captures <= 2 ? 1.1 : 0.01));
        return output.stream;
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak() {
          document.body.dataset.playing = "yes";
        },
        cancel() {
          if (document.body.dataset.playing === "yes")
            document.body.dataset.interrupted = "yes";
          document.body.dataset.playing = "no";
        },
      },
    });
  });
  let count = 0;
  await page.route("**/api/transcribe", async (r) => {
    expect(r.request().postDataBuffer()?.subarray(0, 4).toString()).toBe(
      "RIFF",
    );
    await r.fulfill({
      json: { text: ++count === 1 ? "Compare revenue" : "Compare expenses" },
    });
  });
  await page.route("**/api/ask", async (r) => {
    await r.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          answer: r.request().postDataJSON().question + " result",
          facts: [],
        }) + "\n",
    });
  });
  await page.goto("/");
  await page
    .getByRole("checkbox", { name: /Listen for interruptions/ })
    .check();
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await expect(page.getByText("Compare expenses result")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator("body")).toHaveAttribute("data-interrupted", "yes");
});
