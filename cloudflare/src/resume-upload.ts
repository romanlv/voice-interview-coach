import { MAX_RESUME_FILE_BYTES } from "../../shared/file-params.ts";
import { createOpenRouterRunner } from "../../shared/openrouter.ts";
import { convertResume, ResumeFileError } from "../../shared/resume-file.ts";
import { RunError } from "../../shared/runner.ts";
import { fail, ok, readBytes, TOO_LARGE, tooLong } from "./http.ts";
import { parseInterviewSettings } from "./settings.ts";

/**
 * Turns the file in the body into markdown and saves nothing: the visitor checks the text first.
 * `refuse` runs just before the model is paid for; its answer, if any, is the response.
 */
export async function readResumeUpload(
  request: Request,
  env: Cloudflare.Env,
  refuse: () => Promise<Response | null>,
): Promise<Response> {
  const bytes = await readBytes(request, MAX_RESUME_FILE_BYTES);
  if (bytes === TOO_LARGE) return tooLong("This file is over 5 MB");
  if (bytes.length === 0) return fail(400, "bad_file", "This file is empty");
  const refusal = await refuse();
  if (refusal) return refusal;
  const { model, openRouter } = parseInterviewSettings(env);
  try {
    const run = createOpenRouterRunner(model, openRouter);
    return ok(await convertResume(bytes, run, request.signal));
  } catch (err) {
    if (err instanceof ResumeFileError) return fail(400, "bad_file", err.message);
    const code = err instanceof RunError ? err.code : "no resume in the answer";
    console.error(`Resume file failed (${code})`);
    return code === 402
      ? fail(503, "no_credit", "The demo has used up its credit")
      : fail(503, "model_down", "The model couldn't read it. Please try again");
  }
}
