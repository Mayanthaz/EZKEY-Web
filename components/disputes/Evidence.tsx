"use client";

import { useEffect, useMemo, useRef } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FILE_TYPES, checkFile } from "@/lib/disputes";

/** Picks up to `max` screenshots, with previews. Files are uploaded by the caller on submit. */
export function EvidencePicker({
  files,
  onChange,
  onError,
  max,
  disabled,
  compact,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onError: (message: string) => void;
  max: number;
  disabled?: boolean;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const add = (picked: FileList | null) => {
    if (!picked) return;
    const next = [...files];
    for (const file of Array.from(picked)) {
      const problem = checkFile(file);
      if (problem) {
        onError(problem);
        continue;
      }
      if (next.length >= max) {
        onError(`You can attach at most ${max} screenshots.`);
        break;
      }
      next.push(file);
    }
    onChange(next);
    if (input.current) input.current.value = "";
  };

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept={FILE_TYPES.join(",")}
        multiple
        hidden
        onChange={(e) => add(e.target.files)}
      />
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map((file, i) => (
            <div key={previews[i]} className="relative h-16 w-16 overflow-hidden rounded-md border border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previews[i]} alt={file.name} className="h-full w-full object-cover" />
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white hover:bg-black"
                aria-label={`Remove ${file.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {files.length < max && (
        <Button
          type="button"
          variant="outline"
          size={compact ? "icon" : "sm"}
          disabled={disabled}
          onClick={() => input.current?.click()}
          className="border-white/10"
          aria-label="Attach screenshots"
        >
          <ImagePlus className="h-4 w-4" />
          {!compact && `Add screenshots (${files.length}/${max})`}
        </Button>
      )}
    </div>
  );
}

/** Thumbnails of stored evidence; `urls` maps storage path to a signed link. */
export function EvidenceGallery({ paths, urls }: { paths: string[]; urls: Record<string, string> }) {
  if (!paths.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {paths.map((path, i) => {
        const url = urls[path];
        return url ? (
          <a
            key={path}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="block h-20 w-20 overflow-hidden rounded-md border border-white/10 hover:border-neon-purple/60"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Screenshot ${i + 1}`} className="h-full w-full object-cover" />
          </a>
        ) : (
          <div
            key={path}
            className="flex h-20 w-20 items-center justify-center rounded-md border border-white/10 text-[10px] text-muted-foreground"
          >
            Screenshot {i + 1}
          </div>
        );
      })}
    </div>
  );
}
