import { Badge } from "@/components/ui/badge";
import { servingBadge } from "@/lib/revision-format";

export function ServingBadge({ state }: { state: string | null | undefined }) {
  const { label, variant } = servingBadge(state);
  return (
    <Badge variant={variant} aria-label={`Serving state: ${label}`}>
      {label}
    </Badge>
  );
}
