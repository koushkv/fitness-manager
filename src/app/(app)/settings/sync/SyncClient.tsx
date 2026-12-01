"use client";

import { useActionState, useState } from "react";
import { Check, Copy } from "lucide-react";
import { createSyncToken, type TokenState } from "@/lib/actions/sync";
import { Button, Input } from "@/components/ui";

export function CopyField({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-2">
      {label ? <span className="w-24 shrink-0 text-xs text-muted">{label}</span> : null}
      <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-canvas px-2 py-1.5 text-xs">{value}</code>
      <button
        type="button"
        className="shrink-0 rounded-md border border-line bg-white p-1.5 hover:bg-canvas"
        aria-label={`Copy ${label ?? "value"}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            /* clipboard unavailable */
          }
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-brand-600" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

export function TokenCreator() {
  const [state, action, pending] = useActionState<TokenState, FormData>(createSyncToken, undefined);
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="text-xs">
          <span className="mb-1 block text-muted">Token name</span>
          <Input name="name" placeholder="e.g. My iPhone" maxLength={60} className="h-9 w-56 py-1" />
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create sync token"}
        </Button>
      </form>
      {state?.error ? <p className="text-sm text-red-600">{state.error}</p> : null}
      {state?.token ? (
        <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50 p-3">
          <p className="text-sm font-semibold text-brand-800">Copy this token now — it will not be shown again.</p>
          <CopyField value={state.token} label="Token" />
          <CopyField value={`Bearer ${state.token}`} label="Header value" />
        </div>
      ) : null}
    </div>
  );
}
