export function GridRunState({
  status,
  stuck = false,
  completed,
  total,
  error,
}: {
  status: string;
  stuck?: boolean;
  completed: number;
  total: number;
  error?: string | null;
}) {
  if (status === "completed")
    return completed ? null : <p>No cells were stored for this run.</p>;
  return (
    <p role="status" className="rounded-lg bg-base-200 p-3 text-sm">
      {stuck
        ? "This run looks stuck"
        : status === "failed"
          ? "Check failed"
          : "Checking Maps"}{" "}
      · {`${completed} of ${total} points saved`}. {error}
    </p>
  );
}
