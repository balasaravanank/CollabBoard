/** Skeleton: the shape of content that is loading, so the page does not jump when it arrives. */
export function Skeleton({ width = "100%", height = 14, radius = "var(--radius-control)" }: { width?: string | number; height?: number; radius?: string }) {
  return <span className="ui-skeleton" style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="ui-skeleton-rows" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} height={16} />
      ))}
    </div>
  );
}
