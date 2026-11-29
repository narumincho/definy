import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  generateSeedBundle,
  generateStorySlides,
  SEED_FINGERPRINT_PATH,
  STAGE1_CONTENT_KEY,
  STORY_SLIDES_PATH,
} from "../scripts/generate_seed_bundle.ts";
import { bytesToBase64 } from "./base64.ts";
import { seedBundleFingerprint } from "./seed_fingerprint.ts";

describe("generateSeedBundle", () => {
  it("is deterministic and matches the committed fingerprint", async () => {
    const generated = await generateSeedBundle();
    expect(generated.fingerprint).toBe(
      await seedBundleFingerprint({
        events: generated.events,
        contents: generated.contents,
      }),
    );
    // 指紋は Worker が取り込むのでコミットしている. seeds/store を変えたら `npm run build:seeds` で更新する
    const fingerprintFile = JSON.parse(
      await readFile(resolve(SEED_FINGERPRINT_PATH), "utf-8"),
    ) as { readonly fingerprint: string };
    expect(fingerprintFile.fingerprint).toBe(generated.fingerprint);
    // デプロイするパーツの handler を stage1 で事前にコンパイルするので少し時間がかかる
  }, 30_000);

  it("CAS のキー stage1 に今の wasm/stage1.wasm を入れる (/virtual/wasm/stage1. html 版のブラウザ実行が使う)", async () => {
    const generated = await generateSeedBundle();
    const stage1 = generated.contents.filter(
      (content) => content.contentHash === STAGE1_CONTENT_KEY,
    );
    expect(stage1).toEqual([
      {
        contentHash: STAGE1_CONTENT_KEY,
        contentBytes: bytesToBase64(
          new Uint8Array(await readFile(resolve("wasm/stage1.wasm"))),
        ),
      },
    ]);
  }, 30_000);

  it("src/story/story_slides.generated.json は seeds/store の story.slides と同じ", async () => {
    // seeds/store を変えたら `npm run build:seeds` で更新する
    expect(await readFile(resolve(STORY_SLIDES_PATH), "utf-8")).toBe(
      await generateStorySlides(),
    );
  });
});
