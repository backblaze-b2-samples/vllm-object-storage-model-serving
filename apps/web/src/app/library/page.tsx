import { LibraryBrowser } from "@/components/library/library-browser";

export default function LibraryPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in border-b border-border pb-5">
        <h1 className="page-title">Library</h1>
        <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">
          Everything under the models root, grouped by model and revision. A revision
          without its manifest is incomplete and cannot be served. Open a revision to
          verify its checksums.
        </p>
      </div>
      <div className="animate-fade-in-up stagger-2">
        <LibraryBrowser />
      </div>
    </div>
  );
}
