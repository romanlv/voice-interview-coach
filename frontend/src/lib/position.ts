export interface PositionText {
  company: string;
  jobTitle: string;
  text: string;
}

const FIELDS = ["company", "jobTitle", "text"] as const;

/**
 * Puts an ad into the form without losing typed text: a field is only filled if it is empty or still
 * has what the ad before put there. `complete` is false if a field kept its own text.
 */
export function fillPosition(
  form: PositionText,
  ad: PositionText,
  previous: PositionText | null,
): { filled: PositionText; complete: boolean } {
  const filled = { company: form.company, jobTitle: form.jobTitle, text: form.text };
  let complete = true;
  for (const field of FIELDS) {
    const current = form[field];
    if (!current.trim() || current === previous?.[field]) filled[field] = ad[field];
    else if (ad[field] && current.trim() !== ad[field]) complete = false;
  }
  return { filled, complete };
}
