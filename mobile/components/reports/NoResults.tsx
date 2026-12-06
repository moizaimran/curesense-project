import { Button, EmptyState } from "@/components/ui";
import { space } from "@/constants/theme";

// Empty state when filters match nothing (the "no reports at all" state lives in the screen).
export default function NoResults({ onReset, noun = "reports" }: { onReset: () => void; noun?: string }) {
  return (
    <EmptyState
      icon="funnel-outline"
      title={`No ${noun} match these filters`}
      message="Try a wider date range, another status, or remove a filter."
      action={<Button label="Reset filters" variant="secondary" icon="refresh" onPress={onReset} style={{ marginTop: space.md }} />}
    />
  );
}
