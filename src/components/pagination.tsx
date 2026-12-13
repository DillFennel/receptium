type PaginationProps = {
  label: string;
  page: number;
  total: number;
  busy: boolean;
  onChange: (page: number) => void;
};

export function Pagination({
  label,
  page,
  total,
  busy,
  onChange,
}: PaginationProps) {
  if (total <= 1) return null;
  return (
    <nav className="pagination" aria-label={label}>
      <button
        type="button"
        className="button secondary"
        disabled={busy || page <= 1}
        onClick={() => onChange(page - 1)}
      >
        ← Назад
      </button>
      <span>
        {page} / {total}
      </span>
      <button
        type="button"
        className="button secondary"
        disabled={busy || page >= total}
        onClick={() => onChange(page + 1)}
      >
        Далее →
      </button>
    </nav>
  );
}
