import { AlertCircle, Mic, Plus } from "lucide-react";
import { useState } from "react";
import { DURATION_OPTIONS, FEMININE_VOICES, MASCULINE_VOICES } from "../constants";
import type { FileKind } from "../features/api/client";
import type { Mode } from "../features/api/types";
import { durationToValue, type SetupForm, valueToDuration } from "../hooks/useSetupForm";
import FileEditor from "./FileEditor";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

interface SetupScreenProps {
  form: SetupForm;
  /** Why the last start attempt failed */
  error: string | null;
  onStart: () => void;
}

const VOICE_GROUPS = [
  { label: "Feminine", voices: FEMININE_VOICES },
  { label: "Masculine", voices: MASCULINE_VOICES },
];

const LINK_CLASS =
  "text-xs text-emerald-400/70 hover:text-emerald-400 transition-colors underline underline-offset-2 decoration-emerald-400/30 hover:decoration-emerald-400/60";

export default function SetupScreen({ form, error, onStart }: SetupScreenProps) {
  const { options, config, positionMode } = form;
  const shownError = error ?? options.error;
  const [editing, setEditing] = useState<{ kind: FileKind; name: string | null } | null>(null);

  const fileLinks = (kind: FileKind, selected: string) => (
    <>
      {selected && (
        <button
          type="button"
          onClick={() => setEditing({ kind, name: selected })}
          className={LINK_CLASS}
        >
          edit
        </button>
      )}
      <button type="button" onClick={() => setEditing({ kind, name: null })} className={LINK_CLASS}>
        add new
      </button>
    </>
  );

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10 ring-1 ring-emerald-500/20">
            <Mic className="h-10 w-10 text-emerald-400" />
          </div>
          <h1 className="mb-2 text-3xl font-bold tracking-tight">AI Interview Coach</h1>
          <p className="text-muted-foreground">Configure your session and start practicing</p>
        </div>

        <div className="space-y-5 rounded-2xl border border-white/[0.08] bg-card p-6">
          {/* Candidate */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-muted-foreground">Candidate *</Label>
              {options.candidates.length > 0 && (
                <div className="flex gap-4">{fileLinks("resume", config.candidate)}</div>
              )}
            </div>
            {options.loaded && options.candidates.length === 0 ? (
              <Button
                variant="outline"
                onClick={() => setEditing({ kind: "resume", name: null })}
                className="w-full"
              >
                <Plus /> Add your resume to get started
              </Button>
            ) : (
              <Select value={config.candidate} onValueChange={form.setCandidate}>
                <SelectTrigger className="border-input bg-background text-card-foreground">
                  <SelectValue placeholder="Select candidate..." />
                </SelectTrigger>
                <SelectContent className="border-input bg-background">
                  {options.candidates.map((c) => (
                    <SelectItem key={c} value={c} className="text-card-foreground">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Interviewer */}
          <div className="space-y-2">
            <Label className="text-muted-foreground">Interviewer *</Label>
            <Select value={config.interviewer} onValueChange={form.setInterviewer}>
              <SelectTrigger className="border-input bg-background text-card-foreground">
                <SelectValue placeholder="Select interviewer..." />
              </SelectTrigger>
              <SelectContent className="border-input bg-background">
                {options.interviewers.map((i) => (
                  <SelectItem key={i} value={i} className="capitalize text-card-foreground">
                    {i}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Position */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-muted-foreground">Position (optional)</Label>
              <div className="flex gap-4">
                {positionMode === "select" && fileLinks("position", config.position)}
                <button type="button" onClick={form.togglePositionMode} className={LINK_CLASS}>
                  {positionMode === "text" ? "pick from saved" : "paste description"}
                </button>
              </div>
            </div>
            {positionMode === "select" ? (
              <Select
                value={config.position || "none"}
                onValueChange={(v) => form.setPosition(v === "none" ? "" : v)}
              >
                <SelectTrigger className="border-input bg-background text-card-foreground">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent className="border-input bg-background">
                  <SelectItem value="none" className="text-muted-foreground">
                    None
                  </SelectItem>
                  {options.positions.map((p) => (
                    <SelectItem key={p} value={p} className="text-card-foreground">
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <textarea
                value={config.positionDescription}
                onChange={(e) => form.setPositionDescription(e.target.value)}
                placeholder="Paste a job description here..."
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-card-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-emerald-500/50 resize-y custom-scrollbar"
              />
            )}
          </div>

          {/* Duration */}
          <div className="space-y-2">
            <Label className="text-muted-foreground">Duration</Label>
            <Select
              value={durationToValue(config.durationMinutes)}
              onValueChange={(v) => form.setDurationMinutes(valueToDuration(v))}
            >
              <SelectTrigger className="border-input bg-background text-card-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-input bg-background">
                {DURATION_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value} className="text-card-foreground">
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-[1fr_1.5fr] gap-4">
            {/* Mode */}
            <div className="space-y-2">
              <Label className="text-muted-foreground">Mode</Label>
              <Select value={config.mode} onValueChange={(v) => form.setMode(v as Mode)}>
                <SelectTrigger className="border-input bg-background text-card-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-input bg-background">
                  <SelectItem value="interview" className="text-card-foreground">
                    Interview
                  </SelectItem>
                  <SelectItem value="practice" className="text-card-foreground">
                    Practice
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Voice */}
            <div className="space-y-2">
              <Label className="text-muted-foreground">AI Voice</Label>
              <Select value={config.ttsVoice} onValueChange={form.setTtsVoice}>
                <SelectTrigger className="border-input bg-background text-card-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-64 border-input bg-background">
                  {VOICE_GROUPS.map((group) => (
                    <SelectGroup key={group.label}>
                      <SelectLabel className="text-muted-foreground">{group.label}</SelectLabel>
                      {group.voices.map((v) => (
                        <SelectItem key={v.value} value={v.value} className="text-card-foreground">
                          {v.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {shownError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{shownError}</span>
            </div>
          )}

          <div className="pt-1">
            <Button
              size="lg"
              onClick={onStart}
              disabled={!form.canStart}
              className="w-full rounded-xl bg-emerald-500 py-6 text-base font-semibold text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-600 hover:shadow-emerald-500/30 disabled:opacity-40 disabled:shadow-none transition-all"
            >
              <Mic className="mr-2 h-5 w-5" />
              Start Interview
            </Button>
          </div>
        </div>
      </div>

      {editing && (
        <FileEditor
          kind={editing.kind}
          name={editing.name}
          onSaved={(name) => form.onFileSaved(editing.kind, name)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
