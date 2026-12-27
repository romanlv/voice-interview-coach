/**
 * Makes the clip that plays next to each voice in the app. Run it again after adding a voice:
 *   cd backend && bun voice-samples.ts
 * It only makes the missing ones and costs a fraction of a cent each, with DEEPGRAM_API_KEY.
 */
import { FEMININE_VOICES, MASCULINE_VOICES } from "../shared/voices.ts";

const key = process.env.DEEPGRAM_API_KEY;
if (!key) throw new Error("DEEPGRAM_API_KEY is not set");

const folder = `${import.meta.dirname}/../frontend/src/public/voices`;
for (const { value, label } of [...FEMININE_VOICES, ...MASCULINE_VOICES]) {
  const clip = Bun.file(`${folder}/${value}.mp3`);
  if (await clip.exists()) continue;
  const name = label.split(" - ")[0];
  const response = await fetch(
    `https://api.deepgram.com/v1/speak?model=aura-2-${value}-en&encoding=mp3&bit_rate=48000`,
    {
      method: "POST",
      headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" },
      // The same line for all, so that they are easy to compare
      body: JSON.stringify({ text: `Hi, I'm ${name}. Tell me about a project you're proud of.` }),
    },
  );
  if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
  await Bun.write(clip, await response.arrayBuffer());
  console.log(name);
}
