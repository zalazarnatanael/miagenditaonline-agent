"use client";

import type { EveToolPart } from "eve/react";
import { type Gallery, isGallery } from "@/agent/lib/gallery";

/**
 * The photos a `show_photos` call returned, once it finished with some. While it runs, or when the
 * API answered with an error, the call stays a line in the trace like any other.
 */
export function galleryOf(part: EveToolPart): Gallery | undefined {
  if (part.name !== "show_photos" || !isGallery(part.output) || part.output.photos.length === 0) {
    return undefined;
  }
  return part.output;
}

/**
 * The gallery, drawn from the tool's full output. The model only read a summary without these URLs
 * (`describeGallery`), so it can't break or invent them.
 */
export function PhotoGallery({ gallery }: { readonly gallery: Gallery }) {
  return (
    <figure className="w-full max-w-xl space-y-2">
      <figcaption className="text-muted-foreground text-sm">{gallery.title}</figcaption>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {gallery.photos.map((photo) => {
          const credit = [photo.caption, photo.professional].filter(Boolean).join(" · ");
          return (
            <a
              className="group block overflow-hidden rounded-md border bg-background/60"
              href={photo.url}
              key={photo.url}
              rel="noreferrer"
              target="_blank"
            >
              <img
                alt={photo.caption ?? gallery.title}
                className="aspect-square w-full object-cover transition-transform group-hover:scale-105"
                loading="lazy"
                src={photo.url}
              />
              {credit ? (
                <span className="block truncate px-2 py-1 text-muted-foreground text-xs">{credit}</span>
              ) : null}
            </a>
          );
        })}
      </div>
    </figure>
  );
}
